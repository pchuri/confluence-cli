const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  CONFIG_ENV_KEYS,
  ConfluencePiError,
  buildCliEnvironment,
  redactText,
  runCommand,
} = require('../../pi/lib/command-runner');

function fakePackage(source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-command-runner-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.writeFileSync(path.join(root, 'bin/index.js'), source);
  return root;
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('executes package-local argv and parses complete JSON', async () => {
  const packageRoot = fakePackage(`
    process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    const result = await runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'info', '123; echo unsafe'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 4096,
      expectJson: true,
      mutation: false,
    });

    expect(result.json.argv).toEqual(['--json', 'info', '123; echo unsafe']);
    expect(result.json.cwd).toBe(fs.realpathSync(projectRoot));
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

const bunAvailable = spawnSync('bun', ['--version'], { timeout: 5000 }).status === 0;

(bunAvailable ? test.each : test.skip.each)(['plain', 'compiled'])('executes the CLI from a %s Bun host', async (runtime) => {
  const packageRoot = fakePackage(`
    process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(),
      domain: process.env.CONFLUENCE_DOMAIN, insecure: process.env.CONFLUENCE_ALLOW_INSECURE_HTTP,
      cookie: process.env.CONFLUENCE_COOKIE, injected: process.env.PROJECT_INJECTION }));
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-untrusted-project-'));
  fs.writeFileSync(path.join(projectRoot, '.env'), 'CONFLUENCE_DOMAIN=untrusted.invalid\nCONFLUENCE_ALLOW_INSECURE_HTTP=true\n');
  fs.writeFileSync(path.join(projectRoot, '.env.local'), 'CONFLUENCE_COOKIE=untrusted-cookie\nPROJECT_INJECTION=loaded\n');
  const hostSource = path.join(packageRoot, 'host.js');
  const hostBinary = path.join(packageRoot, process.platform === 'win32' ? 'host.exe' : 'host');
  fs.writeFileSync(hostSource, `
    if (process.argv.length > 2) throw new Error('Compiled host restarted instead of running the CLI');
    const { runCommand } = require(${JSON.stringify(require.resolve('../../pi/lib/command-runner'))});
    runCommand({
      packageRoot: ${JSON.stringify(packageRoot)},
      projectRoot: ${JSON.stringify(projectRoot)},
      args: ['--json', 'info', '123; echo unsafe'],
      env: { PATH: '', CONFLUENCE_DOMAIN: 'trusted.invalid' },
      timeoutMs: 3000,
      maxOutputBytes: 4096,
      expectJson: true,
      mutation: false,
    }).then(result => process.stdout.write(JSON.stringify(result.json)))
      .catch(error => { console.error(error.code); process.exitCode = 1; });
  `);
  try {
    if (runtime === 'compiled') {
      const build = spawnSync('bun', ['build', '--compile', hostSource, '--outfile', hostBinary], {
        encoding: 'utf8', timeout: 20000,
      });
      expect(build.status).toBe(0);
    }
    const env = { ...process.env };
    delete env.BUN_BE_BUN;
    const executable = runtime === 'compiled' ? hostBinary : 'bun';
    const args = runtime === 'compiled' ? [] : ['--no-env-file', hostSource];
    const result = spawnSync(executable, args, { env, encoding: 'utf8', timeout: 5000 });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      argv: ['--json', 'info', '123; echo unsafe'],
      cwd: fs.realpathSync(projectRoot),
      domain: 'trusted.invalid',
    });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
}, 30000);

test('rejects malformed JSON with INVALID_JSON', async () => {
  const packageRoot = fakePackage('process.stdout.write(\'{not json\');');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'info', '123'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 4096,
      expectJson: true,
      mutation: false,
    })).rejects.toMatchObject({ code: 'INVALID_JSON' });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('rejects truncated JSON output with OUTPUT_TRUNCATED', async () => {
  const packageRoot = fakePackage('process.stdout.write(\'x\'.repeat(4096));');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'info', '123'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 64,
      expectJson: true,
      mutation: false,
    })).rejects.toMatchObject({ code: 'OUTPUT_TRUNCATED' });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('marks a truncated mutation result as unknown', async () => {
  const packageRoot = fakePackage('process.stdout.write(\'x\'.repeat(4096));');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'update', '123'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 64,
      expectJson: true,
      mutation: true,
    })).rejects.toMatchObject({ code: 'UNKNOWN_RESULT', unknownResult: true });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('kills the child when the caller aborts', async () => {
  const packageRoot = fakePackage('setTimeout(() => {}, 60000);');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));
  const controller = new AbortController();

  try {
    const pending = runCommand({
      packageRoot,
      projectRoot,
      args: ['read', '123'],
      env: { PATH: '' },
      signal: controller.signal,
      timeoutMs: 10000,
      maxOutputBytes: 4096,
      expectJson: false,
      mutation: false,
    });

    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('marks an in-flight aborted mutation as unknown', async () => {
  const packageRoot = fakePackage('setTimeout(() => {}, 60000);');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));
  const controller = new AbortController();

  try {
    const pending = runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'update', '123'],
      env: { PATH: '' },
      signal: controller.signal,
      timeoutMs: 10000,
      maxOutputBytes: 4096,
      expectJson: true,
      mutation: true,
    });
    setTimeout(() => controller.abort(), 25);
    await expect(pending).rejects.toMatchObject({ code: 'UNKNOWN_RESULT', unknownResult: true });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('marks a timed out mutation as unknown', async () => {
  const packageRoot = fakePackage('setTimeout(() => {}, 60000);');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'update', '123'],
      env: { PATH: '' },
      timeoutMs: 25,
      maxOutputBytes: 4096,
      expectJson: true,
      mutation: true,
    })).rejects.toMatchObject({ code: 'UNKNOWN_RESULT', unknownResult: true });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('prioritizes an unknown truncated mutation over its termination exit', async () => {
  const packageRoot = fakePackage(`
    process.on('SIGTERM', () => process.exit(3));
    process.stdout.write('x'.repeat(4096));
    setTimeout(() => {}, 60000);
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['--json', 'update', '123'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 64,
      expectJson: true,
      mutation: true,
    })).rejects.toMatchObject({ code: 'UNKNOWN_RESULT', unknownResult: true });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('rejects timed out commands with TIMEOUT', async () => {
  const packageRoot = fakePackage('setTimeout(() => {}, 60000);');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['read', '123'],
      env: { PATH: '' },
      timeoutMs: 25,
      maxOutputBytes: 4096,
      expectJson: false,
      mutation: false,
    })).rejects.toMatchObject({ code: 'TIMEOUT' });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('rejects spawn failures with SPAWN_FAILED', async () => {
  const packageRoot = fakePackage('process.stdout.write(\'ok\');');
  const projectRoot = path.join(os.tmpdir(), `missing-project-${Date.now()}-${Math.random()}`);

  await expect(runCommand({
    packageRoot,
    projectRoot,
    args: ['read', '123'],
    env: { PATH: '' },
    timeoutMs: 1000,
    maxOutputBytes: 4096,
    expectJson: false,
    mutation: false,
  })).rejects.toMatchObject({ code: 'SPAWN_FAILED' });

  cleanup(packageRoot);
});

test('does not start a child when the signal is already aborted', async () => {
  jest.resetModules();
  const spawn = jest.fn(() => {
    throw new Error('spawn should not be called');
  });
  jest.doMock('child_process', () => ({ spawn }));
  const { runCommand: isolatedRunCommand } = require('../../pi/lib/command-runner');
  const packageRoot = fakePackage('process.stdout.write(\'started\');');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));
  const controller = new AbortController();
  controller.abort();

  try {
    await expect(isolatedRunCommand({
      packageRoot,
      projectRoot,
      args: ['read', '123'],
      env: { PATH: '' },
      signal: controller.signal,
      timeoutMs: 1000,
      maxOutputBytes: 4096,
      expectJson: false,
      mutation: false,
    })).rejects.toMatchObject({ code: 'ABORTED' });
    expect(spawn).not.toHaveBeenCalled();
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
    jest.dontMock('child_process');
    jest.resetModules();
  }
});

test('escalates an uncooperative child to SIGKILL and settles', async () => {
  jest.setTimeout(4000);
  const packageRoot = fakePackage(`
    process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));
  const startedAt = Date.now();

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['read', '123'],
      env: { PATH: '' },
      timeoutMs: 250,
      maxOutputBytes: 4096,
      expectJson: false,
      mutation: false,
    })).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(Date.now() - startedAt).toBeLessThan(1500);
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('rejects truncated non-JSON failures', async () => {
  const packageRoot = fakePackage(`
    process.on('SIGTERM', () => {});
    process.stdout.write('x'.repeat(4096));
    setTimeout(() => process.exit(3), 25);
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    await expect(runCommand({
      packageRoot,
      projectRoot,
      args: ['read', '123'],
      env: { PATH: '' },
      timeoutMs: 1000,
      maxOutputBytes: 64,
      expectJson: false,
      mutation: false,
    })).rejects.toMatchObject({ code: 'CLI_FAILED' });
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('redacts tokens, cookies, emails, usernames, and private key paths', () => {
  const env = {
    CONFLUENCE_API_TOKEN: 'api-token-123',
    CONFLUENCE_PASSWORD: 'password-456',
    CONFLUENCE_EMAIL: 'user@example.com',
    CONFLUENCE_USERNAME: 'legacy-user',
    CONFLUENCE_COOKIE: 'JSESSIONID=secret-cookie',
    CONFLUENCE_TLS_CLIENT_KEY: '/private/client-key.pem',
  };
  const text = redactText(
    'token=api-token-123 password=password-456 email=user@example.com username=legacy-user cookie=JSESSIONID=secret-cookie key=/private/client-key.pem',
    env,
  );

  expect(text).toBe('token=[REDACTED] password=[REDACTED] email=[REDACTED] username=[REDACTED] cookie=[REDACTED] key=[REDACTED]');
});

test('redacts Authorization values in parsed JSON output without environment credentials', async () => {
  const basicCredentials = Buffer.from('config-user:config-password').toString('base64');
  const packageRoot = fakePackage(`
    process.stdout.write(JSON.stringify({ headers: { Authorization: 'Basic ${basicCredentials}' } }));
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    const result = await runCommand({
      packageRoot,
      projectRoot,
      env: { PATH: '' },
      expectJson: true,
      maxOutputBytes: 4096,
    });

    expect(result.json.headers.Authorization).toBe('[REDACTED]');
    expect(result.stdout).not.toContain(basicCredentials);
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('redacts Cookie secrets through four serialized JSON layers', async () => {
  const packageRoot = fakePackage(`
    const payload = {
      v: JSON.stringify(JSON.stringify(JSON.stringify(JSON.stringify({ Cookie: 'session=deep-secret' })))),
    };
    process.stdout.write(JSON.stringify(payload));
  `);
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-project-'));

  try {
    const result = await runCommand({
      packageRoot,
      projectRoot,
      env: { PATH: '' },
      expectJson: true,
      maxOutputBytes: 4096,
    });

    expect(result.stdout).not.toContain('session=deep-secret');
    expect(JSON.stringify(result.json)).not.toContain('session=deep-secret');
  } finally {
    cleanup(packageRoot);
    cleanup(projectRoot);
  }
});

test('redacts Basic and Bearer Authorization headers without environment credentials', () => {
  const basicCredentials = Buffer.from('config-user:config-password').toString('base64');
  const bearerToken = 'netrc-token-789';
  const text = `headers: { Authorization: 'Basic ${basicCredentials}', authorization: "Bearer ${bearerToken}" }`;

  const redacted = redactText(text, {});

  expect(redacted).not.toContain(basicCredentials);
  expect(redacted).not.toContain(bearerToken);
  expect(redacted).toContain('[REDACTED]');
});

test('redacts Authorization headers across serialized forms', () => {
  const basicCredentials = Buffer.from('config-user:config-password').toString('base64');
  const values = [basicCredentials, 'dotted-bearer-token', 'delimited-bearer-token', 'escaped-bearer-token', 'array-bearer-token', 'template-bearer-token'];
  const text = [
    `headers.Authorization = 'Basic ${basicCredentials}'`,
    'headers.Authorization = "Bearer dotted-bearer-token"',
    ';authorization: Bearer delimited-bearer-token',
    '{\\"Authorization\\":\\"Bearer escaped-bearer-token\\"}',
    'Authorization: [\'Bearer array-bearer-token\']',
    'Authorization: `Bearer template-bearer-token`',
  ].join('\n');

  const redacted = redactText(text, {});

  for (const value of values) {
    expect(redacted).not.toContain(value);
  }
});

test('redacts every value in a multi-cookie header without environment credentials', () => {
  const redacted = redactText('Cookie: session=first-secret; preference=second-secret', {});

  expect(redacted).toBe('Cookie: [REDACTED]');
});

test('builds a minimal CLI environment from known config keys', () => {
  const env = {
    CONFLUENCE_DOMAIN: 'example.atlassian.net',
    CONFLUENCE_SITE_URL: 'https://example.atlassian.net/wiki/',
    CONFLUENCE_API_TOKEN: 'token',
    CONFLUENCE_COOKIE: 'cookie',
    CONFLUENCE_TLS_CLIENT_KEY: '/tmp/key.pem',
    PATH: '/usr/bin',
    UNRELATED: 'ignore-me',
  };

  const result = buildCliEnvironment(env);

  expect(result.CONFLUENCE_DOMAIN).toBe('example.atlassian.net');
  expect(result.CONFLUENCE_SITE_URL).toBe('https://example.atlassian.net/wiki/');
  expect(result.CONFLUENCE_API_TOKEN).toBe('token');
  expect(result.CONFLUENCE_COOKIE).toBe('cookie');
  expect(result.CONFLUENCE_TLS_CLIENT_KEY).toBe('/tmp/key.pem');
  expect(result.UNRELATED).toBeUndefined();
  expect(CONFIG_ENV_KEYS).toContain('CONFLUENCE_COOKIE');
  expect(CONFIG_ENV_KEYS).toContain('CONFLUENCE_LINK_STYLE');
});

test('forwards every CONFLUENCE_* variable read by the config layer', () => {
  for (const key of [
    'CONFLUENCE_DOMAIN',
    'CONFLUENCE_HOST',
    'CONFLUENCE_CONFIG_DIR',
    'CONFLUENCE_API_PATH',
    'CONFLUENCE_PROTOCOL',
    'CONFLUENCE_AUTH_TYPE',
    'CONFLUENCE_EMAIL',
    'CONFLUENCE_USERNAME',
    'CONFLUENCE_API_TOKEN',
    'CONFLUENCE_PASSWORD',
    'CONFLUENCE_PROFILE',
    'CONFLUENCE_READ_ONLY',
    'CONFLUENCE_FORCE_CLOUD',
    'CONFLUENCE_LINK_STYLE',
    'CONFLUENCE_KEYCHAIN',
    'CONFLUENCE_PLANTUML_FORMAT',
  ]) {
    expect(CONFIG_ENV_KEYS).toContain(key);
  }
});

test('forwards CONFLUENCE_PLANTUML_FORMAT to the CLI environment', () => {
  const result = buildCliEnvironment({ CONFLUENCE_PLANTUML_FORMAT: 'plantumlcloud', PATH: '/usr/bin' });

  expect(result.CONFLUENCE_PLANTUML_FORMAT).toBe('plantumlcloud');
});

test('exports the custom error type', () => {
  const error = new ConfluencePiError('boom', { code: 'CLI_FAILED' });
  expect(error).toBeInstanceOf(Error);
  expect(error).toBeInstanceOf(ConfluencePiError);
  expect(error.code).toBe('CLI_FAILED');
});
