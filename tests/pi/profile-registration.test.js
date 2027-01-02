const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const script = `
  const jiti = require('jiti').createJiti(process.cwd() + '/profile-test.js');
  const entry = jiti('./pi/extensions/confluence-cli.ts');
  const tools = new Map();
  entry.default({ registerTool(t) { tools.set(t.name, t); } });
  process.stdout.write(JSON.stringify([...tools.keys()]));
`;
const grants = { singleRead: true, singleWrite: true, bulkRead: true, bulkWrite: true, maxPages: 2 };
const scoped = (TEST, extra = {}) => ({ spaces: { TEST, ...extra } });
const profile = { domain: 'fixture.invalid', authType: 'bearer', apiPath: '/confluence/rest/api', token: 'fictional',
  readOnly: false, pi: scoped(grants) };
let home;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-profile-')); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
function register(selected, env = {}, check = script) {
  const dir = path.join(home, '.config/confluence-cli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ activeProfile: 'fixture', profiles: { fixture: selected, default: { ...profile, pi: {} } } }));
  return JSON.parse(execFileSync(process.execPath, ['-e', check], { cwd: root, encoding: 'utf8', env: {
    HOME: home, PATH: process.env.PATH, CONFLUENCE_KEYCHAIN: 'off', ...env,
  } }));
}

test('bulk write never grants trash without a separate opt-in in the same space', () => {
  const names = register(profile);
  expect(names).toContain('confluence_create');
  expect(names.filter(n => n.startsWith('confluence_bulk_'))).toEqual([
    'confluence_bulk_update_preview', 'confluence_bulk_update_apply',
    'confluence_bulk_create_preview', 'confluence_bulk_create_apply',
  ]);
  const trash = register({ ...profile, pi: scoped({ ...grants, bulkTrash: true }) });
  expect(trash).toHaveLength(35);
  expect(trash).not.toContain('confluence_api');
  const reference = fs.readFileSync(path.join(root, 'pi/skills/confluence/references/capabilities.md'), 'utf8');
  expect(reference.match(/confluence_[a-z_]+/g).sort()).toEqual([...trash].sort());
  expect(trash.filter(n => n.startsWith('confluence_bulk_trash_'))).toEqual([
    'confluence_bulk_trash_preview', 'confluence_bulk_trash_apply',
  ]);
  expect(register({ ...profile, pi: scoped(grants, { DEV: { bulkTrash: true } }) })).not.toContain('confluence_bulk_trash_preview');
});

test.each([
  ['single only', { singleWrite: true }, false, true, false],
  ['bulk only', { bulkWrite: true }, false, false, true],
  ['missing readOnly', grants, undefined, false, false],
  ['string readOnly', grants, 'false', false, false],
  ['not booleans', { singleWrite: 'true', bulkWrite: 1 }, false, false, false],
  ['no grants', {}, false, false, false],
  ['invalid limit', { ...grants, maxPages: 0 }, false, true, false],
])('%s', (_label, permissions, readOnly, single, bulk) => {
  const names = register({ ...profile, readOnly, pi: scoped(permissions) });
  expect(names.includes('confluence_create')).toBe(single);
  expect(names.includes('confluence_copy_tree_preview')).toBe(bulk);
  expect(names.includes('confluence_bulk_update_apply')).toBe(bulk);
  expect(names.includes('confluence_bulk_create_apply')).toBe(bulk);
});

test('absent or invalid permission, read-only profiles, and explicit connection overrides cannot inherit grants', () => {
  for (const [p, env] of [[{ ...profile, pi: undefined }], [{ ...profile, pi: { spaces: { '*': grants } } }],
    [{ ...profile, readOnly: true }, { CONFLUENCE_READ_ONLY: 'false' }], [profile, { CONFLUENCE_PROFILE: 'default' }],
    [profile, { CONFLUENCE_PI_WRITES: 'false' }], [profile, { CONFLUENCE_PI_BULK_API_BASE: 'https://other.invalid/rest/api' }]]) {
    const tools = register(p, env);
    expect(tools).not.toContain('confluence_create');
    expect(tools).not.toContain('confluence_bulk_update_apply');
    expect(tools).not.toContain('confluence_bulk_create_apply');
  }
});

test('binds the profile URL and credential together and revokes authorization on profile drift', () => {
  const netrc = path.join(home, '.netrc');
  fs.writeFileSync(netrc, 'machine fixture.invalid login bearer password netrc-fixture\n', { mode: 0o600 });
  const result = register({ ...profile, token: undefined }, { NETRC: netrc }, `
    const jiti = require('jiti').createJiti(process.cwd() + '/profile-test.js');
    const { env, connection } = jiti('./pi/lib/pi-profile.ts').loadPiProfile();
    const before = env.CONFLUENCE_PI_WRITES;
    const fs = require('node:fs');
    const file = env.CONFLUENCE_CONFIG_DIR + '/config.json';
    const settings = JSON.parse(fs.readFileSync(file));
    settings.profiles.fixture.pi.spaces.TEST.singleWrite = false;
    fs.writeFileSync(file, JSON.stringify(settings));
    console.log(JSON.stringify([before, env.CONFLUENCE_PI_WRITES, connection.baseUrl,
      connection.headers.Authorization === 'Bearer netrc-fixture', process.env.CONFLUENCE_API_TOKEN === undefined]));
  `);
  expect(result).toEqual(['true', 'false', 'https://fixture.invalid/confluence/rest/api', true, true]);
});

test('scopes read results and independent write grants to the actual target, including descendants', () => {
  const pi = scoped({ ...grants, bulkTrash: true }, {
    DEV: { singleRead: true, bulkWrite: true, maxPages: 1 },
    DOC: { bulkRead: true, maxPages: 3 },
  });
  const result = register({ ...profile, pi }, {}, `
    const assert = require('node:assert/strict');
    const jiti = require('jiti').createJiti(process.cwd() + '/profile-test.js');
    const { createConfluenceExtension } = jiti('./pi/extensions/confluence-cli.ts');
    const ctx = { cwd: process.cwd(), mode: 'tui', hasUI: true, sessionManager: { getSessionId: () => 'fixture' } };
    const tools = new Map(), bodyReads = [];
    const page = id => ({ id, title: 'page ' + id, spaceKey: ({ 1: 'TEST', 2: 'DEV', 3: 'DOC', 4: 'OTHER' })[id] || 'TEST',
      version: 1, content: 'before', parentId: null, childIds: [] });
    async function runCommand({ args, mutation }) {
      assert.equal(mutation, false);
      const [, command, id] = args;
      let json;
      if (command === 'info') json = page(id);
      else if (command === 'spaces') json = { spaces: ['TEST', 'DEV', 'DOC', 'OTHER'].map(key => ({key})) };
      else if (command === 'search') {
        assert.equal(args[0], '--json'); assert.equal(args[args.indexOf('--limit') + 1], '2');
        assert.match(id, /space in .*TEST.*DOC/);
        json = { results: [{id: '1', type: 'page'}, {id: '4', type: 'page', title: 'hidden'}] };
      } else if (command === 'children') json = { pageId: id, children: [page('5'), page('6'), page('7')] };
      else if (args[0] === 'read') { bodyReads.push(args[1]); return { stdout: 'body', stderr: '', truncated: false }; }
      else throw new Error('Unexpected command: ' + args[0]);
      return { stdout: JSON.stringify(json), json, stderr: 'hidden', truncated: false };
    }
    createConfluenceExtension({ runCommand,
      bulkPageUpdate: { transport: { readPage: async id => page(id) } },
      bulkPageTrash: { transport: { readPage: async id => ({ ...page(id), parentId: id === '5' ? '1' : null,
        childIds: id === '1' ? ['5','6'] : [] }) } },
    })({ registerTool(t) { tools.set(t.name, t); } });
    const run = (name, input) => tools.get('confluence_' + name).execute('call',input,undefined,undefined,ctx);
    const update = (...ids) => run('bulk_update_preview', { changes: ids.map(pageId => ({pageId,content:'after'})) });
    (async () => {
      await run('read', {pageId:'2'});
      await assert.rejects(run('read', {pageId:'3'}), /not allowed/);
      await assert.rejects(run('info', {pageId:'4'}), /not allowed/);
      assert.deepEqual(bodyReads, ['2']);
      await assert.rejects(run('children', {pageId:'2'}), /not allowed/);
      await assert.rejects(run('children', {pageId:'1'}), /maxPages/);
      assert.doesNotMatch(JSON.stringify(await run('search',{query:'body'})), /hidden/);
      assert.doesNotMatch(JSON.stringify(await run('spaces',{})), /OTHER/);
      await assert.rejects(run('update', {pageId:'2',content:'new'}), /not allowed/);
      await update('2');
      await assert.rejects(update('3'), /not allowed/);
      await assert.rejects(update('1','2'), /maxPages/);
      await assert.rejects(run('bulk_trash_preview', {pageIds:['2']}), /not allowed/);
      await assert.rejects(run('bulk_trash_preview', {pageIds:['1']}), /maxPages/);
      console.log('true');
    })().catch(err => { console.error(err); process.exitCode = 1; });
  `);
  expect(result).toBe(true);
});

test('unsupported profile connections do not register REST bulk tools', () => {
  for (const p of [{ ...profile, protocol: 'http' }, { ...profile, authType: 'basic', email: 'fake@example.invalid' },
    { ...profile, apiPath: '/api/v2' }, { ...profile, token: '' }]) {
    expect(register(p).filter(n => n.startsWith('confluence_bulk_'))).toEqual([]);
  }
});
