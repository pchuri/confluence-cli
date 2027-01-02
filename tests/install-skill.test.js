const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

let dest;
beforeEach(() => { dest = fs.mkdtempSync(path.join(os.tmpdir(), 'confluence-skill-')); });
afterEach(() => fs.rmSync(dest, { recursive: true, force: true }));

function install(...args) {
  return execFileSync(process.execPath, [require.resolve('../bin/index.js'), 'install-skill', '--dest', dest, ...args],
    { encoding: 'utf8', input: 'n\n', stdio: 'pipe', env: { HOME: dest, PATH: process.env.PATH } });
}

test('installs the standalone skill with all linked references and preserves unrelated files', () => {
  fs.writeFileSync(path.join(dest, 'notes.md'), 'keep');
  install();
  const skill = fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8');
  expect(skill).toContain('confluence --version');
  expect(skill).not.toContain('confluence_bulk_');
  const links = [...skill.matchAll(/\]\((references\/[^)]+\.md)\)/g)];
  expect(links.length).toBeGreaterThan(0);
  for (const [, file] of links) expect(fs.statSync(path.join(dest, file)).size).toBeGreaterThan(0);
  expect(fs.readFileSync(path.join(dest, 'notes.md'), 'utf8')).toBe('keep');
});

test('does not follow a linked references directory even with --yes', () => {
  fs.symlinkSync(dest, path.join(dest, 'references'), 'dir');
  expect(() => install('--yes')).toThrow(/symbolic links/);
  expect(fs.existsSync(path.join(dest, 'pages.md'))).toBe(false);
});

test('a reference collision alone requires confirmation before any files are installed', () => {
  fs.mkdirSync(path.join(dest, 'references'));
  const file = path.join(dest, 'references/pages.md');
  fs.writeFileSync(file, 'local');
  expect(install()).toContain('Cancelled');
  expect(fs.readFileSync(file, 'utf8')).toBe('local');
  expect(fs.existsSync(path.join(dest, 'SKILL.md'))).toBe(false);
  install('--yes');
  expect(fs.readFileSync(file, 'utf8')).toContain('confluence read');
});
