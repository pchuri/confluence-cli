const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const packageJson = require('../../package.json');
const packageRoot = path.resolve(__dirname, '../..');

test('declares the bundled Confluence skill and Pi extension', () => {
  expect(packageJson.pi).toEqual({
    skills: ['./pi/skills'],
    extensions: ['./pi/extensions/confluence-cli.ts'],
  });
});

test('publishes the Pi extension and declares only its runtime peer', () => {
  expect(packageJson.files).toContain('pi/');
  expect(packageJson.peerDependencies['@earendil-works/pi-coding-agent']).toBeUndefined();
  expect(packageJson.peerDependencies.typebox).toBe('*');
  expect(packageJson.peerDependenciesMeta.typebox).toEqual({ optional: true });
  expect(fs.existsSync(path.join(packageRoot, packageJson.pi.extensions[0]))).toBe(true);
});

test('README documents Pi write registration separately from read-only execution blocking', () => {
  const readme = fs.readFileSync(path.join(packageRoot, 'README.md'), 'utf8');

  expect(readme).toContain('The protected tools listed below register with `CONFLUENCE_PI_WRITES=true` plus a valid non-empty `CONFLUENCE_PI_WRITE_SPACES` allowlist.');
  expect(readme).toContain('CONFLUENCE_PI_BULK_UPDATE=true');
  expect(readme).toContain('CONFLUENCE_PI_BULK_TRASH=true');
  expect(readme).toContain('`CONFLUENCE_READ_ONLY=true` does not hide registered write tools; it blocks every write execution even if those tools remain visible.');
  expect(readme).toContain('Changing registration variables (`CONFLUENCE_PI_WRITES` or `CONFLUENCE_PI_WRITE_SPACES`) after Pi starts requires `/reload`');
  expect(readme).not.toContain('and `CONFLUENCE_READ_ONLY` is false, Pi also registers');
});

test('includes Pi resources in the npm package tarball', () => {
  const packed = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: packageRoot,
    encoding: 'utf8',
  }));
  const names = packed[0].files.map((file) => file.path);
  expect(names).toEqual(expect.arrayContaining([
    'pi/README.md',
    'pi/skills/confluence/SKILL.md',
    'pi/skills/confluence/references/permissions.md',
    'pi/skills/confluence/references/capabilities.md',
    'pi/skills/confluence/references/bulk-operations.md',
    'pi/skills/confluence/references/troubleshooting.md',
    'pi/extensions/confluence-cli.ts',
    'pi/lib/pi-profile.ts',
    'pi/lib/scoped-read.ts',
    'pi/bulk/bulk-page-create.ts',
    'pi/bulk/bulk-page-update.ts',
    'pi/bulk/bulk-page-trash.ts',
    'pi/transport/versioned-update-transport.ts',
    'pi/transport/trash-preview-transport.ts',
    'pi/transport/sequential-trash-transport.ts',
    'pi/ui/page-review.ts',
    'pi/ui/review-state.js',
    'plugins/confluence/skills/confluence/SKILL.md',
    'plugins/confluence/skills/confluence/references/configuration.md',
    'plugins/confluence/skills/confluence/references/pages.md',
    'plugins/confluence/skills/confluence/references/collaboration.md',
    'plugins/confluence/skills/confluence/references/utilities.md',
    'plugins/confluence/skills/confluence/references/workflows.md',
    'bin/index.js',
    'lib/copy-plan.js',
    'pi/lib/command-runner.js',
    'pi/lib/operation-policy.js',
    'pi/lib/write-authorization.js',
    'pi/lib/preflight.js',
    'pi/lib/preflight-store.js',
  ]));
  expect(names.filter(name => name.startsWith('.pi/') || name.startsWith('lib/pi/'))).toEqual([]);
});
