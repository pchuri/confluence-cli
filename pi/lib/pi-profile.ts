import { configuredBulkConnection, type BulkRestConnection } from '../transport/versioned-update-transport.js';

// Never combine permissions from one profile with a separately configured target or token.
const environmentMode = /^(?:CONFLUENCE_(?:DOMAIN|HOST|PROTOCOL|API_PATH|AUTH_TYPE|API_TOKEN|PASSWORD|EMAIL|USERNAME|COOKIE|TLS_.*)|CONFLUENCE_PI_(?:WRITES|WRITE_SPACES|BULK_.*))$/;
const hasOverrides = () => Object.keys(process.env).some(key => environmentMode.test(key));

export interface SpacePolicy {
  singleRead: Set<string>;
  bulkRead: Set<string>;
  maxPages: (key: string) => number;
  assertCurrent: () => void;
}

export function loadPiProfile() {
  const { readConfigFile, getConfig, CONFIG_DIR, DEFAULT_PROFILE } = require('../../lib/config.js');
  const selected = (file: any) => process.env.CONFLUENCE_PROFILE || file?.activeProfile || DEFAULT_PROFILE;
  let file;
  try { file = readConfigFile({ throwOnError: true }); }
  catch { throw new Error('Cannot read Confluence profile. Check config.json and reload Pi.'); }
  const name = selected(file);
  const profile = file?.profiles?.[name];
  if (!profile?.pi || !Object.hasOwn(profile.pi, 'spaces')) return;
  const rules = profile.pi.spaces;
  const singleRead = new Set<string>();
  const bulkRead = new Set<string>();
  const singleWrite: string[] = [];
  const bulkWrite: string[] = [];
  const trash: string[] = [];
  const limits = new Map<string, number>();
  const writable = profile.readOnly === false && (profile.pi.writes === undefined || profile.pi.writes === true);
  if (!hasOverrides() && rules && typeof rules === 'object' && !Array.isArray(rules)) {
    for (const [key, rule] of Object.entries(rules) as [string, Record<string, unknown>][]) {
      if (!/^[A-Z0-9_~-]+$/.test(key) || !rule || typeof rule !== 'object') continue;
      if (rule.singleRead === true) singleRead.add(key);
      if (writable && rule.singleWrite === true) singleWrite.push(key);
      const max = rule.maxPages === undefined ? 10 : rule.maxPages;
      if (typeof max !== 'number' || !Number.isSafeInteger(max) || max < 1 || max > 50) continue;
      limits.set(key, max);
      if (rule.bulkRead === true) bulkRead.add(key);
      if (writable && rule.bulkWrite === true) {
        bulkWrite.push(key);
        if (rule.bulkTrash === true) trash.push(key);
      }
    }
  }

  const snapshot = JSON.stringify(profile);
  function current() {
    try {
      const fresh = readConfigFile({ throwOnError: true });
      return !hasOverrides() && selected(fresh) === name && JSON.stringify(fresh?.profiles?.[name]) === snapshot;
    } catch { return false; }
  }
  const policy: SpacePolicy = {
    singleRead, bulkRead, maxPages: key => limits.get(key.toUpperCase()) ?? 0,
    assertCurrent() {
      if (!current()) throw new Error('Confluence profile changed or conflicts with environment settings. Reload Pi.');
    },
  };
  // Give each operation only its own space list, including during post-confirmation rechecks.
  function scopedEnv(spaces: string[]): NodeJS.ProcessEnv {
    const env = Object.create(process.env);
    env.CONFLUENCE_CONFIG_DIR = CONFIG_DIR;
    env.CONFLUENCE_PROFILE = name;
    env.CONFLUENCE_PI_WRITE_SPACES = spaces.join(',');
    Object.defineProperty(env, 'CONFLUENCE_PI_WRITES', { get: () => String(spaces.length > 0 && current()) });
    return env;
  }
  const env = scopedEnv(singleWrite);
  const bulkEnv = scopedEnv(bulkWrite);
  const trashEnv = scopedEnv(trash);
  bulkEnv.CONFLUENCE_PI_BULK_UPDATE = String(bulkWrite.length > 0);
  trashEnv.CONFLUENCE_PI_BULK_TRASH = String(trash.length > 0);
  let connection: BulkRestConnection | undefined;
  if (bulkWrite.length && (profile.authType ?? (profile.email ? 'basic' : 'bearer')) === 'bearer'
    && (profile.protocol ?? 'https') === 'https' && typeof profile.domain === 'string'
    && /^(?:https:\/\/)?[\w.:[\]-]+(?:\/[\w./~-]*)?$/.test(profile.domain)) {
    try {
      const config = getConfig(name, { throwOnError: true, profileFile: file });
      connection = configuredBulkConnection({ CONFLUENCE_AUTH_TYPE: config.authType, CONFLUENCE_API_TOKEN: config.token,
        CONFLUENCE_PI_BULK_API_BASE: `${config.protocol}://${config.domain}${config.apiPath}` });
    } catch { /* An unresolved credential must not enable the REST tools. */ }
  }
  return { env, bulkEnv, trashEnv, policy, connection };
}
