const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const generateShrinkwrap = path.resolve(__dirname, '../scripts/generate-prod-shrinkwrap.sh');

function createTempDirectory() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'confluence-shrinkwrap-'));
}

describe('production shrinkwrap generation', () => {
  const tempDirectories = [];

  afterEach(() => {
    for (const directory of tempDirectories) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test('declares TypeBox as the only optional Pi runtime peer', () => {
    const manifest = require('../package.json');

    expect(manifest.peerDependencies).toEqual({ typebox: '*' });
    expect(manifest.peerDependenciesMeta).toEqual({ typebox: { optional: true } });
  });

  test('installs TypeBox for Pi extension tests as a development dependency', () => {
    const manifest = require('../package.json');

    expect(manifest.devDependencies.typebox).toBe('^1.3.18');
  });

  test('ships the same patched parser for both HTML conversion paths', () => {
    const directory = createTempDirectory();
    tempDirectories.push(directory);
    fs.copyFileSync(path.join(__dirname, '../package-lock.json'), path.join(directory, 'package-lock.json'));
    execFileSync('bash', [generateShrinkwrap], { cwd: directory });
    const { packages } = JSON.parse(fs.readFileSync(path.join(directory, 'npm-shrinkwrap.json'), 'utf8'));
    const parser = packages[''].dependencies.htmlparser2;
    const manifest = require('../package.json');
    expect(manifest.bundleDependencies).toContain('html-to-text');
    expect(manifest.overrides['html-to-text'].htmlparser2).toBe(parser);
    expect(packages['node_modules/html-to-text'].dependencies.htmlparser2).toBe(parser);
    expect(Object.keys(packages).filter(key => key.endsWith('/htmlparser2'))).toEqual(['node_modules/htmlparser2']);
    expect(Object.keys(packages).filter(key => key.endsWith('/domutils'))).toEqual(['node_modules/domutils']);
    const [major, minor] = packages['node_modules/domutils'].version.split('.').map(Number);
    expect(major > 4 || (major === 4 && minor >= 1)).toBe(true);
  });

  test('excludes peer packages from the production shrinkwrap', () => {
    const directory = createTempDirectory();
    tempDirectories.push(directory);
    fs.writeFileSync(path.join(directory, 'package-lock.json'), JSON.stringify({
      name: 'fixture',
      lockfileVersion: 3,
      packages: {
        '': { name: 'fixture', devDependencies: { devOnly: '1.0.0' } },
        'node_modules/production': { version: '1.0.0' },
        'node_modules/devOnly': { version: '1.0.0', dev: true },
        'node_modules/piPeer': { version: '1.0.0', peer: true }
      }
    }));

    execFileSync('bash', [generateShrinkwrap], { cwd: directory, stdio: 'pipe' });

    const shrinkwrap = JSON.parse(fs.readFileSync(path.join(directory, 'npm-shrinkwrap.json'), 'utf8'));
    expect(shrinkwrap.packages).toEqual({
      '': { name: 'fixture' },
      'node_modules/production': { version: '1.0.0' }
    });
  });
});
