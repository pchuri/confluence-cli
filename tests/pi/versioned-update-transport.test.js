const path = require('node:path');
const { createJiti } = require('jiti');
const jiti = createJiti(__filename, { fsCache: false });
const { createVersionedUpdateTransport } = jiti(path.join(__dirname, '../../pi/transport/versioned-update-transport.ts'));
const { createConfluenceExtension } = jiti(path.join(__dirname, '../../pi/extensions/confluence-cli.ts'));

const baseUrl = 'https://confluence.example.invalid/confluence/rest/api';
const page = {
  id: '101', type: 'page', status: 'current', title: 'Runbook', space: { key: 'DEMO' },
  version: { number: 7 }, body: { storage: { value: '<p>Before</p>' } },
};
const reviewed = {
  id: '101', title: 'Runbook', spaceKey: 'DEMO', version: 7,
  content: '<p>Before</p>', proposedContent: '<p>After</p>',
};
const reply = (config, status, data) => ({ config, status, data, statusText: '', headers: {} });

test('sends one versioned update for the exact reviewed page, even when the server reports a conflict', async () => {
  const requests = [];
  const transport = createVersionedUpdateTransport({ baseUrl, adapter: async config => {
    requests.push(config);
    return config.method === 'get' ? reply(config, 200, page) : reply(config, 409, {});
  } });
  expect(await transport.updatePage(reviewed)).toBe('conflict');
  expect(requests.map(({ method, url }) => [method, url])).toEqual([
    ['get', 'content/101'], ['put', 'content/101'],
  ]);
  expect(requests[1]).toMatchObject({ baseURL: `${baseUrl}/`, maxRedirects: 0 });
  expect(JSON.parse(requests[1].data)).toEqual({
    id: '101', type: 'page', status: 'current', title: 'Runbook',
    version: { number: 8 }, body: { storage: { value: '<p>After</p>', representation: 'storage' } },
  });
});

test('late changes to the reviewed version or space prevent any PUT', async () => {
  for (const changed of [{ ...page, version: { number: 8 } }, { ...page, space: { key: 'OTHER' } }]) {
    const adapter = jest.fn(async config => reply(config, 200, changed));
    const transport = createVersionedUpdateTransport({ baseUrl, adapter });
    expect(await transport.updatePage(reviewed)).toBe('not_attempted');
    expect(adapter.mock.calls.map(([config]) => config.method)).toEqual(['get']);
  }
});

test('a write timeout is unknown and never causes a second PUT', async () => {
  const adapter = jest.fn(async config => {
    if (config.method === 'get') return reply(config, 200, page);
    throw new Error('simulated write timeout');
  });
  const transport = createVersionedUpdateTransport({ baseUrl, adapter });
  expect(await transport.updatePage(reviewed)).toBe('unknown');
  expect(adapter.mock.calls.map(([config]) => config.method)).toEqual(['get', 'put']);
});

test('requires a matching page and version in the server acknowledgement', async () => {
  const make = data => createVersionedUpdateTransport({ baseUrl, adapter: async config =>
    reply(config, 200, config.method === 'get' ? page : data),
  });
  expect(await make({ id: '101', version: { number: 8 } }).updatePage(reviewed)).toBe('updated');
  expect(await make({ id: '999', version: { number: 8 } }).updatePage(reviewed)).toBe('unknown');
});

test('an identical storage body is unchanged and does not increment its version', async () => {
  const adapter = jest.fn(async config => reply(config, 200, page));
  const transport = createVersionedUpdateTransport({ baseUrl, adapter });
  expect(await transport.updatePage({ ...reviewed, proposedContent: reviewed.content })).toBe('unchanged');
  expect(adapter.mock.calls.map(([config]) => config.method)).toEqual(['get']);
});

test('the package exposes REST v1 bulk update only with the separate opt-in and a pinned bearer connection', () => {
  const base = { CONFLUENCE_PI_WRITES: 'true', CONFLUENCE_PI_WRITE_SPACES: 'DEMO' };
  const connection = { CONFLUENCE_PI_BULK_API_BASE: baseUrl, CONFLUENCE_AUTH_TYPE: 'bearer', CONFLUENCE_API_TOKEN: 'fixture-only' };
  const names = env => {
    const tools = [];
    createConfluenceExtension({ env })({ registerTool(tool) { tools.push(tool.name); } });
    return tools.filter(name => name.startsWith('confluence_bulk_'));
  };
  expect(names({ ...base, ...connection })).toEqual([]);
  expect(names({ ...base, CONFLUENCE_PI_BULK_UPDATE: 'true' })).toEqual([]);
  expect(names({ ...base, ...connection, CONFLUENCE_PI_BULK_UPDATE: 'true' })).toEqual([
    'confluence_bulk_update_preview', 'confluence_bulk_update_apply',
  ]);
});
