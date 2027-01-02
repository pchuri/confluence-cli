const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const grants = { singleRead: true, singleWrite: true, bulkRead: true, bulkWrite: true, maxPages: 2 };
const scoped = (TEST, extra = {}) => ({ spaces: { TEST, ...extra } });
const profile = { domain: 'fixture.invalid', authType: 'bearer', apiPath: '/confluence/rest/api', token: 'fictional',
  readOnly: false, pi: scoped(grants) };
let home;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-profile-')); });
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
function register(selected, env, check) {
  const dir = path.join(home, '.config/confluence-cli');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ activeProfile: 'fixture', profiles: { fixture: selected, default: { ...profile, pi: {} } } }));
  return JSON.parse(execFileSync(process.execPath, ['-e', check], { cwd: root, encoding: 'utf8', env: {
    HOME: home, PATH: process.env.PATH, CONFLUENCE_KEYCHAIN: 'off', ...env,
  } }));
}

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
