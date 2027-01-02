#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { program } = require('commander');
const chalk = require('chalk');
const inquirer = require('inquirer');
const ConfluenceClient = require('../lib/confluence-client');
const { htmlToText } = require('../lib/html-dependencies');
const { storageToText } = require('../lib/storage-to-text');
const { getConfig, initConfig } = require('../lib/config');
const Analytics = require('../lib/analytics');
const pkg = require('../package.json');
const registerProfileCommands = require('./commands/profile');
const registerVersionCommands = require('./commands/versions');
const registerAttachmentCommands = require('./commands/attachments');
const registerPropertyCommands = require('./commands/properties');
const registerCommentCommands = require('./commands/comment');
const registerExportCommand = require('./commands/export');
const registerApiCommand = require('./commands/api');
const { readStdin } = require('../lib/stdin-utils');
const { emitJson, emitJsonError, jsonRequested, setJsonMode } = require('../lib/output');
const { fingerprintCopyPlan } = require('../lib/copy-plan');
const { VALID_PLANTUML_FORMATS, normalizePlantumlFormat } = require('../lib/plantuml-format');
const { parseFrontMatter, prependFrontMatter, parsePropertyKeys } = require('../lib/front-matter');

const READ_ONLY_MESSAGE = 'This profile is in read-only mode. Write operations are not allowed.';
const READ_ONLY_TIP = 'Tip: Use "confluence profile add <name>" without --read-only, or set readOnly to false in config.';

class ReadOnlyError extends Error {}

function assertWritable(config) {
  if (config.readOnly) {
    throw new ReadOnlyError(READ_ONLY_MESSAGE);
  }
}

function assertNonEmpty(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required and cannot be empty.`);
  }
}

// `--plantuml-format` wins over CONFLUENCE_PLANTUML_FORMAT. The flag is
// validated here (hard error). The env var is only read for commands that run
// without a profile (`convert`, via `readEnv`); `create`/`update` already get
// env > profile from getConfig(), through the same normalizer, so reading it
// again here would only duplicate warnings.
function resolveCliPlantumlFormat(options, { readEnv = false } = {}) {
  if (options.plantumlFormat !== undefined) {
    const value = String(options.plantumlFormat).trim().toLowerCase();
    if (!VALID_PLANTUML_FORMATS.includes(value)) {
      throw new Error(`Invalid --plantuml-format "${options.plantumlFormat}". Valid: ${VALID_PLANTUML_FORMATS.join(', ')}`);
    }
    return value;
  }
  if (!readEnv) {
    return undefined;
  }
  return normalizePlantumlFormat(process.env.CONFLUENCE_PLANTUML_FORMAT, 'from CONFLUENCE_PLANTUML_FORMAT');
}

const PLANTUML_FORMAT_OPTION = ['--plantuml-format <format>', `PlantUML macro format (${VALID_PLANTUML_FORMATS.join(', ')})`];

const FRONT_MATTER_WRITE_OPTION = ['--front-matter', 'Apply the "properties" map from YAML front matter as content properties (requires --format markdown)'];

class PropertySyncError extends Error {
  constructor(message, syncResult) {
    super(message);
    this.syncResult = syncResult;
  }
}

// With --front-matter, strip the front matter from the body and return its
// properties. Runs before any network call so invalid YAML uploads nothing.
// Without the flag, content is passed through untouched (a leading `---` stays
// a thematic break).
function extractFrontMatter(content, options) {
  if (!options.frontMatter) {
    return { content, properties: null, present: false };
  }
  if (options.type === 'folder') {
    throw new Error('--front-matter is not allowed with --type folder (folders have no body).');
  }
  if (String(options.format).trim().toLowerCase() !== 'markdown') {
    throw new Error('--front-matter requires --format markdown.');
  }
  if (content === null || content === undefined) {
    throw new Error('--front-matter requires --file or --content.');
  }
  const { properties, body, present } = parseFrontMatter(content);
  if (present && !properties) {
    console.error(chalk.yellow('Warning: front matter has no "properties" map; no content properties will be set.'));
  }
  return { content: body, properties: properties || {}, present };
}

async function applyFrontMatterProperties(client, pageId, properties) {
  if (!properties) {
    return null;
  }
  if (Object.keys(properties).length === 0) {
    return { applied: [], unchanged: [], failed: [] };
  }
  return client.syncProperties(pageId, properties);
}

function printPropertySummary(syncResult) {
  if (!syncResult) return;
  if (syncResult.applied.length > 0) {
    console.log(`Properties set: ${chalk.blue(syncResult.applied.join(', '))}`);
  }
  if (syncResult.unchanged.length > 0) {
    console.log(`Properties unchanged: ${chalk.gray(syncResult.unchanged.join(', '))}`);
  }
}

// Re-running create would make another page, so point at update instead.
function createRetryHint(pageId, options) {
  const source = options.file ? `--file ${options.file}` : '--file <file>';
  return `Retry the properties with "confluence update ${pageId} ${source} --format markdown --front-matter"; ` +
    'properties that already match are skipped.';
}

const UPDATE_RETRY_HINT = 'Re-run the same command to retry; properties that already match are skipped.';

// The body is saved before properties, so a property failure is a partial
// result: report it after the success output and exit non-zero.
function assertPropertiesSynced(syncResult, pageId, retryHint) {
  if (!syncResult || syncResult.failed.length === 0) return;
  const failures = syncResult.failed
    .map(({ key, status, error }) => `${key} (${status ? `${status}: ` : ''}${error})`)
    .join(', ');
  const count = syncResult.failed.length;
  throw new PropertySyncError(
    `Page ${pageId} was saved, but ${count} content ${count === 1 ? 'property' : 'properties'} failed: ${failures}. ${retryHint}`,
    syncResult
  );
}

const VALID_TYPES = ['page', 'folder'];

function assertValidType(type) {
  if (!VALID_TYPES.includes(type)) {
    throw new Error(`Invalid type "${type}". Valid: ${VALID_TYPES.join(', ')}`);
  }
}

function assertNoBodyForFolder(type, options) {
  if (type === 'folder' && (options.file || options.content)) {
    throw new Error('--file/--content is not allowed with --type folder (folders have no body).');
  }
}

function formatApiErrorBody(data) {
  if (data === undefined || data === null || data === '') {
    return null;
  }
  if (typeof data === 'string') {
    return data;
  }
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

function handleCommandError(analytics, commandName, error, onExtra = null) {
  analytics.track(commandName, false);
  // In --json mode, emit a single structured error object (on stderr, preserving
  // the stdout=data / stderr=diagnostics contract) so agents/scripts can parse
  // failures. Non-JSON callers keep the exact human-readable prose below.
  if (program.opts().json) {
    if (error instanceof PropertySyncError) {
      emitJsonError(error, { code: 'PARTIAL_FAILURE', status: null, details: { properties: error.syncResult } });
    } else {
      emitJsonError(error);
    }
    process.exit(1);
  }
  if (error instanceof ReadOnlyError) {
    console.error(chalk.red(`Error: ${error.message}`));
    console.error(chalk.yellow(READ_ONLY_TIP));
    process.exit(1);
  }
  console.error(chalk.red('Error:'), error.message);
  const apiDetail = formatApiErrorBody(error.response?.data);
  if (apiDetail && !onExtra) {
    console.error(chalk.red('API response:'), apiDetail);
  }
  if (onExtra) {
    try { onExtra(error); } catch { /* keep error path robust if hint code throws */ }
  }
  process.exit(1);
}

// Wraps a command action with the standard analytics + client + error pipeline.
// The handler still calls analytics.track(name, true) on success so it can opt
// into alternative tracking keys (e.g. *_cancel, *_dry_run).
// `onError(error, ...actionArgs)` runs between the "Error:" log line and
// process.exit, for commands that need to print extra diagnostics.
function withClient(commandName, handler, { writable = false, onError = null } = {}) {
  return async (...actionArgs) => {
    const analytics = new Analytics();
    try {
      const config = getConfig(getProfileName(), { throwOnError: Boolean(program.opts().json) });
      if (writable) assertWritable(config);
      const client = new ConfluenceClient(config);
      await handler({ client, config, analytics, emitJson, wantsJson }, ...actionArgs);
    } catch (error) {
      const extra = onError ? (err) => onError(err, ...actionArgs) : null;
      handleCommandError(analytics, commandName, error, extra);
    }
  };
}

// Same analytics + error pipeline as withClient, but without loading config or
// constructing a ConfluenceClient. For commands that work entirely locally
// (convert, stats, …).
function withLocal(commandName, handler) {
  return async (...actionArgs) => {
    const analytics = new Analytics();
    try {
      await handler({ analytics }, ...actionArgs);
    } catch (error) {
      handleCommandError(analytics, commandName, error);
    }
  };
}

program
  .name('confluence')
  .description('CLI tool for Atlassian Confluence')
  .version(pkg.version)
  .option('--profile <name>', 'Use a specific configuration profile')
  .option('--json', 'Output raw JSON to stdout (for scripting / piping to jq)');

program.configureOutput({
  outputError: (message, write) => {
    if (program.opts().json) {
      emitJsonError(null, { message: message.trim(), code: 'VALIDATION' });
      return;
    }
    write(message);
  },
});

// Helper: resolve profile name from global --profile flag
function getProfileName() {
  return program.opts().profile || undefined;
}

// Helper: resolve JSON output mode from the global --json flag, falling back to
// the deprecated per-command "--format json" (which warns once on stderr).
function wantsJson(options) {
  return jsonRequested(program.opts().json, options);
}

// Commands that honor the global --json flag. Passing --json to anything else is
// a usage error — fail loud instead of silently emitting human-readable output.
const JSON_COMMANDS = new Set([
  // read / query
  'info', 'search', 'spaces', 'space-lookup', 'find', 'children',
  'versions', 'comments', 'comment-lookup', 'attachments', 'attachment-lookup',
  'property-list', 'property-get', 'property-set',
  'api', // already emits raw JSON
  // mutations
  'create', 'create-child', 'update', 'move', 'delete', 'copy-tree',
  'comment', 'comment-resolve', 'comment-delete', 'property-delete',
  'attachment-upload', 'attachment-delete',
  'version-delete', 'versions-purge',
]);

program.hook('preAction', (thisCommand, actionCommand) => {
  setJsonMode(program.opts().json);
  if (program.opts().json && !JSON_COMMANDS.has(actionCommand.name())) {
    const message = `--json is not supported by "${actionCommand.name()}". ` +
      `Supported commands: ${[...JSON_COMMANDS].join(', ')}.`;
    emitJsonError(null, { message, code: 'VALIDATION' });
    process.exit(1);
  }
});

// Init command
program
  .command('init')
  .description('Initialize Confluence CLI configuration')
  .option('-d, --domain <domain>', 'Confluence domain')
  .option('--site-url <url>', 'Confluence site URL for internal link detection')
  .option('--protocol <protocol>', 'Protocol (http or https)')
  .option('--allow-insecure-http', 'Allow HTTP for this profile; credentials are sent in plaintext (not recommended)')
  .option('-p, --api-path <path>', 'REST API path')
  .option('-a, --auth-type <type>', 'Authentication type (basic, bearer, mtls, cookie, or none)')
  .option('-e, --email <email>', 'Email or username for basic auth')
  .option('-t, --token <token>', 'API token')
  .option('-c, --cookie <cookie>', 'Cookie for Enterprise SSO authentication (e.g., "JSESSIONID=...")')
  .option('--tls-ca-cert <path>', 'CA certificate for mTLS connections')
  .option('--tls-client-cert <path>', 'Client certificate for mTLS connections')
  .option('--tls-client-key <path>', 'Client private key for mTLS connections')
  .option('--read-only', 'Set profile to read-only mode (blocks write operations)')
  .option('--keychain', 'Store the API token in the macOS Keychain instead of config.json (macOS only)')
  .action(async (options) => {
    const profile = getProfileName();
    await initConfig({ ...options, profile });
  });

// Read command
program
  .command('read <pageId>')
  .description('Read a Confluence page by ID or URL')
  .option('-f, --format <format>', 'Output format (html, text, storage, markdown)', 'text')
  .option('--front-matter <keys>', 'Prepend YAML front matter with these comma-separated content property keys (requires --format markdown)')
  .action(withClient('read', async ({ client, analytics }, pageId, options) => {
    if (options.frontMatter === undefined) {
      const content = await client.readPage(pageId, options.format);
      console.log(content);
      analytics.track('read', true);
      return;
    }

    if (String(options.format).trim().toLowerCase() !== 'markdown') {
      throw new Error('--front-matter requires --format markdown.');
    }
    const keys = parsePropertyKeys(options.frontMatter);
    const resolvedId = await client.extractPageId(pageId);
    const content = await client.readPage(resolvedId, 'markdown');
    const properties = await client.getPropertyValues(resolvedId, keys);
    console.log(prependFrontMatter(properties, content));
    analytics.track('read', true);
  }));

// Info command
program
  .command('info <pageId>')
  .description('Get information about a Confluence page')
  .option('-f, --format <format>', 'Output format (text). "json" is deprecated — use --json', 'text')
  .action(withClient('info', async ({ client, analytics, wantsJson, emitJson }, pageId, options) => {
    const info = await client.getPageInfo(pageId);

    if (wantsJson(options)) {
      emitJson(info);
    } else {
      console.log(chalk.blue('Page Information:'));
      console.log(`Title: ${chalk.green(info.title)}`);
      console.log(`ID: ${chalk.green(info.id)}`);
      console.log(`Type: ${chalk.green(info.type)}`);
      console.log(`Status: ${chalk.green(info.status)}`);
      if (info.space) {
        console.log(`Space: ${chalk.green(info.space.name)} (${info.space.key})`);
      }
    }
    analytics.track('info', true);
  }));

// Search command
program
  .command('search <query>')
  .description('Search for Confluence pages')
  .option('-l, --limit <limit>', 'Limit number of results', '10')
  .option('--start <start>', 'Start index for results', '0')
  .option('--cql', 'Pass query as raw CQL instead of text search')
  .action(withClient('search', async ({ client, analytics, wantsJson, emitJson }, query, options) => {
    const start = parseInt(options.start, 10);
    if (Number.isNaN(start) || start < 0) {
      throw new Error('Start must be a non-negative number.');
    }

    const results = await client.search(query, parseInt(options.limit), options.cql, start);

    if (wantsJson(options)) {
      emitJson({ query, start, resultCount: results.length, results });
      analytics.track('search', true);
      return;
    }

    if (results.length === 0) {
      console.log(chalk.yellow('No results found.'));
      analytics.track('search', true);
      return;
    }

    console.log(chalk.blue(`Found ${results.length} results:`));
    results.forEach((result, index) => {
      console.log(`${start + index + 1}. ${chalk.green(result.title)} (ID: ${result.id})`);
      if (result.excerpt) {
        console.log(`   ${chalk.gray(result.excerpt)}`);
      }
    });
    analytics.track('search', true);
  }));

// List spaces command
program
  .command('spaces')
  .description('List Confluence spaces')
  .option('-l, --limit <limit>', 'Maximum total spaces to return across paginated requests', '500')
  .option('--all', 'Fetch every space, paginating through all results (overrides --limit)')
  .action(withClient('spaces', async ({ client, analytics, wantsJson, emitJson }, options) => {
    const maxResults = options.all ? null : parseInt(options.limit);
    const spaces = await client.getSpaces(maxResults);

    if (wantsJson(options)) {
      emitJson({ spaceCount: spaces.length, spaces });
      analytics.track('spaces', true);
      return;
    }

    console.log(chalk.blue(`Available spaces (${spaces.length}):`));
    spaces.forEach(space => {
      console.log(`${chalk.green(space.key)} - ${space.name}`);
    });
    analytics.track('spaces', true);
  }));

// Look up one space command
program
  .command('space-lookup <spaceKey>')
  .description('Look up one Confluence space')
  .action(withClient('space_lookup', async ({ client, analytics, emitJson }, spaceKey) => {
    const space = await client.getSpaceMetadata(spaceKey);
    emitJson(space === null ? { found: false, key: String(spaceKey) } : space);
    analytics.track('space_lookup', true);
  }));

// Stats command
program
  .command('stats')
  .description('Show usage statistics')
  .action(withLocal('stats', async ({ analytics }) => {
    analytics.showStats();
  }));

// Install skill command
program
  .command('install-skill')
  .description('Copy Claude Code skill files into your project\'s .claude/skills/ directory')
  .option('--dest <directory>', 'Target directory', './.claude/skills/confluence')
  .option('-y, --yes', 'Skip confirmation prompt')
  .action(async (options) => {

    const source = path.join(__dirname, '..', 'plugins', 'confluence', 'skills', 'confluence');
    const references = path.join(source, 'references');
    if (!fs.existsSync(path.join(source, 'SKILL.md')) || !fs.existsSync(references)) {
      console.error(chalk.red('Error: skill file not found in package. Try reinstalling confluence-cli.'));
      process.exit(1);
    }

    const destDir = path.resolve(options.dest);
    const files = fs.readdirSync(references).filter(name => name.endsWith('.md')).map(name => path.join('references', name));
    files.push('SKILL.md');
    const existing = files.filter(file => fs.lstatSync(path.join(destDir, file), { throwIfNoEntry: false }));
    if (fs.lstatSync(path.join(destDir, 'references'), { throwIfNoEntry: false })?.isSymbolicLink()
        || existing.some(file => !fs.lstatSync(path.join(destDir, file)).isFile())) {
      throw new Error('Cannot install skill over symbolic links or non-regular files.');
    }
    if (existing.length && !options.yes) {
      const { confirmed } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'confirmed',
          default: false,
          message: `Overwrite ${existing.join(', ')} in ${destDir}?`
        }
      ]);

      if (!confirmed) {
        console.log(chalk.yellow('Cancelled.'));
        return;
      }
    }

    fs.mkdirSync(path.join(destDir, 'references'), { recursive: true });
    for (const file of files) fs.copyFileSync(path.join(source, file), path.join(destDir, file));

    console.log(chalk.green('✅ Skill installed successfully!'));
    console.log(`Location: ${chalk.gray(path.join(destDir, 'SKILL.md'))}`);
  });

// Create command
program
  .command('create <title> <spaceKey>')
  .description('Create a new Confluence page or folder')
  .option('-f, --file <file>', 'Read content from file')
  .option('-c, --content <content>', 'Page content as string')
  .option('--format <format>', 'Content format (auto, storage, html, markdown)', 'storage')
  .option('--type <type>', 'Content type (page, folder)', 'page')
  .option(...PLANTUML_FORMAT_OPTION)
  .option(...FRONT_MATTER_WRITE_OPTION)
  .action(withClient('create', async ({ client, analytics, wantsJson, emitJson }, title, spaceKey, options) => {
    assertNonEmpty(title, 'title');
    assertNonEmpty(spaceKey, 'spaceKey');
    assertValidType(options.type);
    assertNoBodyForFolder(options.type, options);
    const plantumlFormat = resolveCliPlantumlFormat(options);
    if (plantumlFormat) client.setPlantumlFormat(plantumlFormat);

    let content = '';

    if (options.file) {
      if (!fs.existsSync(options.file)) {
        throw new Error(`File not found: ${options.file}`);
      }
      content = fs.readFileSync(options.file, 'utf8');
    } else if (options.content) {
      content = options.content;
    } else if (options.type !== 'folder') {
      throw new Error('Either --file or --content option is required');
    }
    const { content: body, properties } = extractFrontMatter(content, options);

    const result = await client.createPage(title, spaceKey, body, options.format, options.type);
    const syncResult = await applyFrontMatterProperties(client, result.id, properties);

    if (wantsJson()) {
      emitJson({
        id: result.id,
        title: result.title,
        type: options.type,
        spaceKey: result.space.key,
        url: client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`),
        ...(syncResult && { properties: syncResult }),
      });
      assertPropertiesSynced(syncResult, result.id, createRetryHint(result.id, options));
      analytics.track('create', true);
      return;
    }

    const label = options.type === 'folder' ? 'Folder' : 'Page';
    console.log(chalk.green(`✅ ${label} created successfully!`));
    console.log(`Title: ${chalk.blue(result.title)}`);
    console.log(`ID: ${chalk.blue(result.id)}`);
    console.log(`Space: ${chalk.blue(result.space.name)} (${result.space.key})`);
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`)}`)}`);
    printPropertySummary(syncResult);
    assertPropertiesSynced(syncResult, result.id, createRetryHint(result.id, options));

    analytics.track('create', true);
  }, { writable: true }));

// Create child page command
program
  .command('create-child <title> <parentId>')
  .description('Create a new Confluence page or folder as a child of another page')
  .option('-f, --file <file>', 'Read content from file')
  .option('-c, --content <content>', 'Page content as string')
  .option('--format <format>', 'Content format (auto, storage, html, markdown)', 'storage')
  .option('--type <type>', 'Content type (page, folder)', 'page')
  .option(...PLANTUML_FORMAT_OPTION)
  .option(...FRONT_MATTER_WRITE_OPTION)
  .action(withClient('create_child', async ({ client, analytics, wantsJson, emitJson }, title, parentId, options) => {
    assertNonEmpty(title, 'title');
    assertNonEmpty(parentId, 'parentId');
    assertValidType(options.type);
    assertNoBodyForFolder(options.type, options);
    const plantumlFormat = resolveCliPlantumlFormat(options);
    if (plantumlFormat) client.setPlantumlFormat(plantumlFormat);

    let content = '';

    if (options.file) {
      if (!fs.existsSync(options.file)) {
        throw new Error(`File not found: ${options.file}`);
      }
      content = fs.readFileSync(options.file, 'utf8');
    } else if (options.content) {
      content = options.content;
    } else if (options.type !== 'folder') {
      throw new Error('Either --file or --content option is required');
    }
    const { content: body, properties } = extractFrontMatter(content, options);

    // Get parent page info to get space key
    const parentInfo = await client.getPageInfo(parentId);
    const spaceKey = parentInfo.space.key;

    const result = await client.createChildPage(title, spaceKey, parentId, body, options.format, options.type);
    const syncResult = await applyFrontMatterProperties(client, result.id, properties);

    if (wantsJson()) {
      emitJson({
        id: result.id,
        title: result.title,
        type: options.type,
        parentId,
        spaceKey: result.space.key,
        url: client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`),
        ...(syncResult && { properties: syncResult }),
      });
      assertPropertiesSynced(syncResult, result.id, createRetryHint(result.id, options));
      analytics.track('create_child', true);
      return;
    }

    const label = options.type === 'folder' ? 'Folder' : 'Child page';
    console.log(chalk.green(`✅ ${label} created successfully!`));
    console.log(`Title: ${chalk.blue(result.title)}`);
    console.log(`ID: ${chalk.blue(result.id)}`);
    console.log(`Parent: ${chalk.blue(parentInfo.title)} (${parentId})`);
    console.log(`Space: ${chalk.blue(result.space.name)} (${result.space.key})`);
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`)}`)}`);
    printPropertySummary(syncResult);
    assertPropertiesSynced(syncResult, result.id, createRetryHint(result.id, options));

    analytics.track('create_child', true);
  }, { writable: true }));

// Update command
program
  .command('update <pageId>')
  .description('Update an existing Confluence page')
  .option('-t, --title <title>', 'New page title (optional)')
  .option('-f, --file <file>', 'Read content from file')
  .option('-c, --content <content>', 'Page content as string')
  .option('--format <format>', 'Content format (auto, storage, html, markdown)', 'storage')
  .option(...PLANTUML_FORMAT_OPTION)
  .option(...FRONT_MATTER_WRITE_OPTION)
  .action(withClient('update', async ({ client, analytics, wantsJson, emitJson }, pageId, options) => {
    // Check if at least one option is provided
    if (!options.title && !options.file && !options.content) {
      throw new Error('At least one of --title, --file, or --content must be provided.');
    }

    if (options.title !== undefined) {
      assertNonEmpty(options.title, '--title');
    }

    const plantumlFormat = resolveCliPlantumlFormat(options);
    if (plantumlFormat) client.setPlantumlFormat(plantumlFormat);

    let content = null; // Use null to indicate no content change

    if (options.file) {
      if (!fs.existsSync(options.file)) {
        throw new Error(`File not found: ${options.file}`);
      }
      content = fs.readFileSync(options.file, 'utf8');
    } else if (options.content) {
      content = options.content;
    }
    const { content: body, properties, present } = extractFrontMatter(content, options);
    if (present && !body.trim()) {
      throw new Error('The document has front matter but no body; refusing to replace the page content with an empty body. Use "confluence property-set" to change only properties.');
    }

    const result = await client.updatePage(pageId, options.title, body, options.format);
    const syncResult = await applyFrontMatterProperties(client, result.id, properties);

    if (wantsJson()) {
      emitJson({
        id: result.id,
        title: result.title,
        version: result.version.number,
        url: client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`),
        ...(syncResult && { properties: syncResult }),
      });
      assertPropertiesSynced(syncResult, result.id, UPDATE_RETRY_HINT);
      analytics.track('update', true);
      return;
    }

    console.log(chalk.green('✅ Page updated successfully!'));
    console.log(`Title: ${chalk.blue(result.title)}`);
    console.log(`ID: ${chalk.blue(result.id)}`);
    console.log(`Version: ${chalk.blue(result.version.number)}`);
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`)}`)}`);
    printPropertySummary(syncResult);
    assertPropertiesSynced(syncResult, result.id, UPDATE_RETRY_HINT);

    analytics.track('update', true);
  }, { writable: true }));

// Move command
program
  .command('move <pageId_or_url> <newParentId_or_url>')
  .description('Move a page to a new parent location (within same space)')
  .option('-t, --title <title>', 'New page title (optional)')
  .action(withClient('move', async ({ client, analytics, wantsJson, emitJson }, pageId, newParentId, options) => {
    const result = await client.movePage(pageId, newParentId, options.title);

    if (wantsJson()) {
      emitJson({
        id: result.id,
        title: result.title,
        newParentId,
        version: result.version.number,
        url: client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`),
      });
      analytics.track('move', true);
      return;
    }

    console.log(chalk.green('✅ Page moved successfully!'));
    console.log(`Title: ${chalk.blue(result.title)}`);
    console.log(`ID: ${chalk.blue(result.id)}`);
    console.log(`New Parent: ${chalk.blue(newParentId)}`);
    console.log(`Version: ${chalk.blue(result.version.number)}`);
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${result._links.webui}`)}`)}`);

    analytics.track('move', true);
  }, { writable: true }));

// Delete command
program
  .command('delete <pageIdOrUrl>')
  .description('Delete a Confluence page by ID or URL')
  .option('-y, --yes', 'Skip confirmation prompt')
  .action(withClient('delete', async ({ client, analytics, wantsJson, emitJson }, pageIdOrUrl, options) => {
    const jsonMode = wantsJson();
    const pageInfo = await client.getPageInfo(pageIdOrUrl);

    if (!options.yes) {
      if (jsonMode) {
        throw new Error('Refusing to delete without confirmation in --json mode. Pass --yes to proceed.');
      }
      const spaceLabel = pageInfo.space?.key ? ` (${pageInfo.space.key})` : '';
      const { confirmed } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'confirmed',
          default: false,
          message: `Delete "${pageInfo.title}" (ID: ${pageInfo.id})${spaceLabel}?`
        }
      ]);

      if (!confirmed) {
        console.log(chalk.yellow('Cancelled.'));
        analytics.track('delete_cancel', true);
        return;
      }
    }

    const result = await client.deletePage(pageInfo.id);

    if (jsonMode) {
      emitJson({ id: result.id, title: pageInfo.title, deleted: true });
      analytics.track('delete', true);
      return;
    }

    console.log(chalk.green('✅ Page deleted successfully!'));
    console.log(`Title: ${chalk.blue(pageInfo.title)}`);
    console.log(`ID: ${chalk.blue(result.id)}`);
    analytics.track('delete', true);
  }, { writable: true }));

registerVersionCommands(program, { withClient });

// Edit command - opens page content for editing
program
  .command('edit <pageId>')
  .description('Get page content for editing')
  .option('-o, --output <file>', 'Save content to file')
  .action(withClient('edit', async ({ client, analytics }, pageId, options) => {
    const pageData = await client.getPageForEdit(pageId);

    console.log(chalk.blue('Page Information:'));
    console.log(`Title: ${chalk.green(pageData.title)}`);
    console.log(`ID: ${chalk.green(pageData.id)}`);
    console.log(`Version: ${chalk.green(pageData.version)}`);
    console.log(`Space: ${chalk.green(pageData.space.name)} (${pageData.space.key})`);
    console.log('');

    if (options.output) {
      fs.writeFileSync(options.output, pageData.content);
      console.log(chalk.green(`✅ Content saved to: ${options.output}`));
      console.log(chalk.yellow('💡 Edit the file and use "confluence update" to save changes'));
    } else {
      console.log(chalk.blue('Page Content:'));
      console.log(pageData.content);
    }

    analytics.track('edit', true);
  }, { writable: true }));

// Find page by title command
program
  .command('find <title>')
  .description('Find a page by title')
  .option('-s, --space <spaceKey>', 'Limit search to specific space')
  .action(withClient('find', async ({ client, analytics, wantsJson, emitJson }, title, options) => {
    const pageInfo = await client.findPageByTitle(title, options.space);

    if (wantsJson(options)) {
      emitJson(pageInfo);
      analytics.track('find', true);
      return;
    }

    console.log(chalk.blue('Page found:'));
    console.log(`Title: ${chalk.green(pageInfo.title)}`);
    console.log(`ID: ${chalk.green(pageInfo.id)}`);
    console.log(`Space: ${chalk.green(pageInfo.space.name)} (${pageInfo.space.key})`);
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${pageInfo.url}`)}`)}`);

    analytics.track('find', true);
  }));

registerAttachmentCommands(program, { withClient });

registerPropertyCommands(program, { withClient });

registerCommentCommands(program, { withClient });

registerExportCommand(program, { withClient });

registerApiCommand(program, { getProfileName, readStdin });

// Copy page tree command
program
  .command('copy-tree <sourcePageId> <targetParentId> [newTitle]')
  .description('Copy a page and all its children to a new location')
  .option('--max-depth <depth>', 'Maximum depth to copy (default: 10)', '10')
  .option('--exclude <patterns>', 'Comma-separated patterns to exclude (supports wildcards)')
  .option('--delay-ms <ms>', 'Delay between sibling creations in ms (default: 100)', '100')
  .option('--copy-suffix <suffix>', 'Suffix for new root title (default: " (Copy)")', ' (Copy)')
  .option('-n, --dry-run', 'Preview operations without creating pages')
  .option('--fail-on-error', 'Exit with non-zero code if any page fails')
  .option('-q, --quiet', 'Suppress progress output')
  .action(withClient('copy_tree', async ({ client, analytics, wantsJson, emitJson }, sourcePageId, targetParentId, newTitle, options) => {
    const jsonMode = wantsJson();
    // Parse numeric flags with safe fallbacks
    const parsedDepth = parseInt(options.maxDepth, 10);
    const maxDepth = Number.isNaN(parsedDepth) ? 10 : parsedDepth;
    const parsedDelay = parseInt(options.delayMs, 10);
    const delayMs = Number.isNaN(parsedDelay) ? 100 : parsedDelay;
    const copySuffix = options.copySuffix ?? ' (Copy)';

    if (!jsonMode) {
      console.log(chalk.blue('🚀 Starting page tree copy...'));
      console.log(`Source: ${sourcePageId}`);
      console.log(`Target parent: ${targetParentId}`);
      if (newTitle) console.log(`New root title: ${newTitle}`);
      console.log(`Max depth: ${maxDepth}`);
      console.log(`Delay: ${delayMs} ms`);
      if (copySuffix) console.log(`Root suffix: ${copySuffix}`);
      console.log('');
    }

    // Parse exclude patterns
    let excludePatterns = [];
    if (options.exclude) {
      excludePatterns = options.exclude.split(',').map(p => p.trim()).filter(Boolean);
      if (excludePatterns.length > 0 && !jsonMode) {
        console.log(chalk.yellow(`Exclude patterns: ${excludePatterns.join(', ')}`));
      }
    }

    // Progress callback
    const onProgress = (message) => {
      console.log(message);
    };

    // Dry-run: compute plan without creating anything
    if (options.dryRun) {
      const info = await client.getPageInfo(sourcePageId);
      const targetInfo = await client.getPageInfo(targetParentId);
      const canonicalSourceId = String(info.id);
      const canonicalTargetId = String(targetInfo.id);
      const versionNumber = (value) => Number(value && typeof value === 'object' ? value.number : value);
      const rootTitle = newTitle || `${info.title}${copySuffix}`;
      const descendants = await client.getAllDescendantPages(canonicalSourceId, maxDepth, { withVersions: jsonMode });
      const includedPageIds = new Set([canonicalSourceId]);
      const filtered = descendants.filter((page) => {
        if (!includedPageIds.has(String(page.parentId)) || client.shouldExcludePage(page.title, excludePatterns)) {
          return false;
        }
        includedPageIds.add(String(page.id));
        return true;
      });
      if (jsonMode) {
        emitJson({
          dryRun: true,
          rootTitle,
          sourcePageId: canonicalSourceId,
          sourceVersion: versionNumber(info.version),
          targetParentId: canonicalTargetId,
          targetParentVersion: versionNumber(targetInfo.version),
          childCount: filtered.length,
          plannedTreeFingerprint: fingerprintCopyPlan(filtered.map(page => ({
            id: String(page.id),
            parentId: String(page.parentId),
            title: page.title,
            version: versionNumber(page.version),
          }))),
        });
        analytics.track('copy_tree_dry_run', true);
        return;
      }
      console.log(chalk.yellow('Dry run: no changes will be made.'));
      console.log(`Would create root: ${chalk.blue(rootTitle)} (under parent ${targetParentId})`);
      console.log(`Would create ${filtered.length} child page(s)`);
      // Show a preview list (first 50)
      const tree = client.buildPageTree(filtered, sourcePageId);
      const lines = [];
      const walk = (nodes, depth = 0) => {
        for (const n of nodes) {
          if (lines.length >= 50) return; // limit output
          lines.push(`${'  '.repeat(depth)}- ${n.title}`);
          if (n.children && n.children.length) walk(n.children, depth + 1);
        }
      };
      walk(tree);
      if (lines.length) {
        console.log('Planned children:');
        lines.forEach(l => console.log(l));
        if (filtered.length > lines.length) {
          console.log(`...and ${filtered.length - lines.length} more`);
        }
      }
      analytics.track('copy_tree_dry_run', true);
      return;
    }

    // Copy the page tree
    const result = await client.copyPageTree(
      sourcePageId,
      targetParentId,
      newTitle,
      {
        maxDepth,
        excludePatterns,
        onProgress: options.quiet || jsonMode ? null : onProgress,
        maxPages: process.env.CONFLUENCE_PI_PAGE_LIMIT === undefined ? undefined : Number(process.env.CONFLUENCE_PI_PAGE_LIMIT),
        quiet: options.quiet,
        delayMs,
        copySuffix
      }
    );

    if (jsonMode) {
      emitJson({
        rootPage: {
          id: result.rootPage.id,
          title: result.rootPage.title,
          url: client.buildUrl(`${client.webUrlPrefix}${result.rootPage._links.webui}`),
        },
        totalCopied: result.totalCopied,
        failures: result.failures || [],
      });
      if (options.failOnError && result.failures?.length) {
        analytics.track('copy_tree', false);
        // Use exitCode (not process.exit) so the JSON write to a pipe flushes
        // before the process exits — process.exit() can truncate piped stdout.
        process.exitCode = 1;
        return;
      }
      analytics.track('copy_tree', true);
      return;
    }

    console.log('');
    console.log(chalk.green('✅ Page tree copy completed'));
    console.log(`Root page: ${chalk.blue(result.rootPage.title)} (ID: ${result.rootPage.id})`);
    console.log(`Total copied pages: ${chalk.blue(result.totalCopied)}`);
    if (result.failures?.length) {
      console.log(chalk.yellow(`Failures: ${result.failures.length}`));
      result.failures.slice(0, 10).forEach(f => {
        const reason = f.status ? `${f.status}` : '';
        console.log(` - ${f.title} (ID: ${f.id})${reason ? `: ${reason}` : ''}`);
      });
      if (result.failures.length > 10) {
        console.log(` - ...and ${result.failures.length - 10} more`);
      }
    }
    console.log(`URL: ${chalk.gray(`${client.buildUrl(`${client.webUrlPrefix}${result.rootPage._links.webui}`)}`)}`);
    if (options.failOnError && result.failures?.length) {
      analytics.track('copy_tree', false);
      console.error(chalk.red('Completed with failures and --fail-on-error is set.'));
      process.exit(1);
    }

    analytics.track('copy_tree', true);
  }, { writable: true }));

// List children command
program
  .command('children <pageId>')
  .description('List child pages and folders of a Confluence page')
  .option('-r, --recursive', 'Recurse through descendant pages; folders remain direct children', false)
  .option('--max-depth <number>', 'Maximum page recursion depth', '10')
  .option('--type <type>', 'Content type to list: pages, folders, all (folders are Cloud-only)', 'pages')
  .option('--format <format>', 'Output format (list, tree). "json" is deprecated — use --json', 'list')
  .option('--show-url', 'Show available child URLs', false)
  .option('--show-id', 'Show child IDs', false)
  .action(withClient('children', async ({ client, config, analytics, wantsJson, emitJson }, pageId, options) => {
    const format = (options.format || 'list').toLowerCase();
    const jsonMode = wantsJson(options);

    const type = (options.type || 'pages').toLowerCase();
    if (!['pages', 'folders', 'all'].includes(type)) {
      throw new Error(`Invalid --type "${options.type}". Valid values are: pages, folders, all.`);
    }
    const includePages = type === 'pages' || type === 'all';
    const includeFolders = type === 'folders' || type === 'all';

    // Extract page ID from URL if needed
    const resolvedPageId = await client.extractPageId(pageId);

    // Get child pages
    let children = [];
    if (includePages) {
      if (options.recursive) {
        const maxDepth = parseInt(options.maxDepth) || 10;
        children = await client.getAllDescendantPages(
          resolvedPageId,
          maxDepth,
          { includeAncestors: jsonMode }
        );
      } else {
        children = await client.getChildPages(resolvedPageId);
      }
    }

    // Get child folders (Confluence Cloud only). On Server/DC there is no
    // folder content type, so degrade gracefully instead of crashing.
    if (includeFolders) {
      if (client.isCloud()) {
        const folders = await client.getChildFolders(resolvedPageId);
        children = children.concat(folders);
      } else {
        console.error(chalk.yellow('Folders are only supported on Confluence Cloud; none were listed.'));
      }
    }

    if (children.length === 0) {
      if (jsonMode) {
        emitJson({
          pageId: String(resolvedPageId),
          childCount: 0,
          children: []
        });
      } else {
        const emptyNoun = type === 'folders' ? 'child folders' : type === 'all' ? 'children' : 'child pages';
        console.log(chalk.yellow(`No ${emptyNoun} found.`));
      }
      analytics.track('children', true);
      return;
    }

    if (jsonMode) {
      // JSON output
      const output = {
        pageId: String(resolvedPageId),
        childCount: children.length,
        children: children.map(page => {
          const record = {
            id: page.id,
            title: page.title,
            type: page.type,
            status: page.status,
            spaceKey: page.spaceKey || page.space?.key || null,
            parentId: page.parentId || String(resolvedPageId),
            version: page.version ?? null,
            url: page.url || null
          };

          if (options.recursive && page.depth !== undefined) {
            record.depth = page.depth;
          }

          if (options.recursive && Array.isArray(page.ancestors) && page.ancestors.length > 0) {
            record.ancestors = page.ancestors;
          }

          return record;
        })
      };
      emitJson(output);
    } else if (format === 'tree' && options.recursive) {
      // Tree format (only for recursive mode)
      const pageInfo = await client.getPageInfo(resolvedPageId);
      console.log(chalk.blue(`📁 ${pageInfo.title}`));

      // Build tree structure
      const tree = buildTree(children, resolvedPageId);
      printTree(tree, client, config, options, 1);

      console.log('');
      console.log(chalk.gray(`Total: ${children.length} ${totalLabel(type, children.length)}`));
    } else {
      // List format (default)
      console.log(chalk.blue(type === 'pages' ? 'Child pages:' : 'Children:'));
      console.log('');

      children.forEach((page, index) => {
        let output = `${index + 1}. ${chalk.green(page.title)}`;

        // Indicate the content type whenever folders may appear in the output.
        if (includeFolders) {
          output += ` ${chalk.cyan(`[${page.type === 'folder' ? 'folder' : 'page'}]`)}`;
        }

        if (options.showId) {
          output += ` ${chalk.gray(`(ID: ${page.id})`)}`;
        }

        const url = options.showUrl ? childUrl(page, client) : null;
        if (url) {
          output += `\n   ${chalk.gray(url)}`;
        }

        if (options.recursive && page.parentId && page.parentId !== resolvedPageId) {
          output += ` ${chalk.dim('(nested)')}`;
        }

        console.log(output);
      });

      console.log('');
      console.log(chalk.gray(`Total: ${children.length} ${totalLabel(type, children.length)}`));
    }

    analytics.track('children', true);
  }));

// Pluralized noun for the "Total: N ..." summary line. Keeps the historical
// "child page(s)" wording for the default (pages) type for byte-compatibility.
function totalLabel(type, count) {
  const noun = type === 'pages' ? 'child page' : 'item';
  return `${noun}${count === 1 ? '' : 's'}`;
}

function childUrl(child, client) {
  if (child.type === 'folder') {
    return child.url || null;
  }

  return client.buildUrl(`${client.webUrlPrefix}/spaces/${child.space?.key}/pages/${child.id}`);
}

// Helper function to build tree structure
function buildTree(pages, rootId) {
  const tree = [];
  const pageMap = new Map();
  
  // Create a map of all pages
  pages.forEach(page => {
    pageMap.set(page.id, { ...page, children: [] });
  });
  
  // Build tree structure
  pages.forEach(page => {
    const node = pageMap.get(page.id);
    const parentId = page.parentId || rootId;
    
    if (parentId === rootId) {
      tree.push(node);
    } else {
      const parent = pageMap.get(parentId);
      if (parent) {
        parent.children.push(node);
      }
    }
  });
  
  return tree;
}

// Helper function to print tree
function printTree(nodes, client, config, options, depth = 1) {
  nodes.forEach((node, index) => {
    const isLast = index === nodes.length - 1;
    const indent = '  '.repeat(depth - 1);
    const prefix = isLast ? '└── ' : '├── ';
    
    const icon = node.type === 'folder' ? '📁' : '📄';
    let output = `${indent}${prefix}${icon} ${chalk.green(node.title)}`;
    
    if (options.showId) {
      output += ` ${chalk.gray(`(ID: ${node.id})`)}`;
    }
    
    const url = options.showUrl ? childUrl(node, client) : null;
    if (url) {
      output += `\n${indent}${isLast ? '    ' : '│   '}${chalk.gray(url)}`;
    }
    
    console.log(output);

    if (node.children && node.children.length > 0) {
      printTree(node.children, client, config, options, depth + 1);
    }
  });
}

registerProfileCommands(program, { withLocal });

// Convert command (local format conversion, no server connection required)
const VALID_INPUT_FORMATS = ['markdown', 'storage', 'html'];
const VALID_OUTPUT_FORMATS = ['markdown', 'storage', 'html', 'text'];

program
  .command('convert')
  .description('Convert between content formats locally (no server connection required)')
  .option('-i, --input-file <file>', 'Input file path (reads from stdin if omitted)')
  .option('-o, --output-file <file>', 'Output file path (writes to stdout if omitted)')
  .option('--input-format <format>', `Input format (${VALID_INPUT_FORMATS.join(', ')})`)
  .option('--output-format <format>', `Output format (${VALID_OUTPUT_FORMATS.join(', ')})`)
  .option(...PLANTUML_FORMAT_OPTION)
  .action(withLocal('convert', async ({ analytics }, options) => {
    if (!options.inputFormat) {
      console.error(chalk.red('Error: --input-format is required.'));
      process.exit(1);
    }
    if (!options.outputFormat) {
      console.error(chalk.red('Error: --output-format is required.'));
      process.exit(1);
    }
    if (!VALID_INPUT_FORMATS.includes(options.inputFormat)) {
      console.error(chalk.red(`Error: Invalid input format "${options.inputFormat}". Valid: ${VALID_INPUT_FORMATS.join(', ')}`));
      process.exit(1);
    }
    if (!VALID_OUTPUT_FORMATS.includes(options.outputFormat)) {
      console.error(chalk.red(`Error: Invalid output format "${options.outputFormat}". Valid: ${VALID_OUTPUT_FORMATS.join(', ')}`));
      process.exit(1);
    }
    if (options.inputFormat === options.outputFormat) {
      console.error(chalk.red('Error: Input and output formats must be different.'));
      process.exit(1);
    }

    let input;
    if (options.inputFile) {
      input = fs.readFileSync(options.inputFile, 'utf-8');
    } else {
      if (process.stdin.isTTY) {
        console.error(chalk.red('Error: No input provided. Use --input-file <path> or pipe content via stdin.'));
        process.exit(1);
      }
      input = await readStdin();
    }

    const converter = ConfluenceClient.createLocalConverter({
      plantumlFormat: resolveCliPlantumlFormat(options, { readEnv: true }),
    });
    let output;

    if (options.inputFormat === 'markdown' && options.outputFormat === 'storage') {
      output = converter.markdownToStorage(input);
    } else if (options.inputFormat === 'markdown' && options.outputFormat === 'html') {
      output = converter.markdown.render(input);
    } else if (options.inputFormat === 'html' && options.outputFormat === 'storage') {
      output = converter.htmlToConfluenceStorage(input);
    } else if (options.inputFormat === 'storage' && options.outputFormat === 'markdown') {
      output = converter.storageToMarkdown(input);
    } else if (options.inputFormat === 'storage' && options.outputFormat === 'text') {
      output = storageToText(input, { wordwrap: 130 });
    } else if (options.inputFormat === 'storage' && options.outputFormat === 'html') {
      output = input; // storage format is already HTML-based
    } else if (options.inputFormat === 'html' && options.outputFormat === 'text') {
      output = htmlToText(input, { wordwrap: 130 });
    } else if (options.inputFormat === 'html' && options.outputFormat === 'markdown') {
      output = converter.htmlToMarkdown(input);
    } else if (options.inputFormat === 'markdown' && options.outputFormat === 'text') {
      const html = converter.markdown.render(input);
      output = htmlToText(html, { wordwrap: 130 });
    } else {
      console.error(chalk.red(`Error: Conversion from "${options.inputFormat}" to "${options.outputFormat}" is not supported.`));
      process.exit(1);
    }

    if (options.outputFile) {
      fs.writeFileSync(options.outputFile, output, 'utf-8');
      console.error(chalk.green(`Converted ${options.inputFormat} → ${options.outputFormat}: ${options.outputFile}`));
    } else {
      process.stdout.write(output);
    }
    analytics.track('convert', true);
  }));

// Exported for testing
module.exports = {
  program,
  _test: {
    assertWritable,
    assertNonEmpty,
    assertValidType,
    assertNoBodyForFolder,
    formatApiErrorBody,
    handleCommandError,
    withClient,
    withLocal,
  },
};

if (require.main === module) {
  if (process.argv.length <= 2) {
    program.help({ error: false });
  }
  program.parse(process.argv);
}
