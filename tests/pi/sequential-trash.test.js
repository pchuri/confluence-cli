const path = require('node:path');
const jiti = require('jiti').createJiti(__filename, { fsCache: false });
const { createConfluenceExtension } = jiti(path.join(__dirname, '../../pi/extensions/confluence-cli.ts'));
const { createSequentialTrash } = jiti(path.join(__dirname, '../../pi/transport/sequential-trash-transport.ts'));

const baseUrl = 'https://fixture.invalid/wiki/rest/api';
const page = id => ({ id, title: `Page ${id}`, type: 'page', status: 'current', space: { key: 'TEST' },
  version: { number: 3 }, ancestors: id === '2' ? [{ id: '1' }] : [] });

async function batch({ pageIds = ['1', '3'], selectedIds = ['1', '2', '3'], beforeDelete, onDelete, verify } = {}) {
  const env = { CONFLUENCE_PI_WRITES: 'true', CONFLUENCE_PI_WRITE_SPACES: 'TEST', CONFLUENCE_PI_BULK_TRASH: 'true' };
  const requests = [], removed = new Set(), tools = new Map();
  const controller = new AbortController();
  const approve = jest.fn(async () => ({ selectedIds, typedPhrase: `TRASH ${selectedIds.length}` }));
  const rest = createSequentialTrash({ baseUrl, adapter: async config => {
    requests.push(config);
    const [, id, child] = config.url.split('/');
    const reply = (status, data) => ({ config, status, data, headers: {}, statusText: '' });
    if (config.method === 'delete') {
      removed.add(id);
      if (onDelete) return onDelete(reply, id);
      return reply(200, { ...page(id), status: 'trashed' });
    }
    if (config.params.status === 'trashed') return verify(reply, id);
    const results = id === '1' && !removed.has('2') ? [{ id: '2' }] : [];
    const data = child ? { results, size: results.length, start: 0, _links: {} } : page(id);
    if (removed.size) beforeDelete?.({ id, child, data, env, controller });
    return reply(200, data);
  } });
  createConfluenceExtension({ env, bulkPageTrash: { ...rest, approve } })({ registerTool(t) { tools.set(t.name, t); } });
  const ctx = { cwd: '/fixture', hasUI: true, mode: 'tui', sessionManager: { getSessionId: () => 'fixture' } };
  const run = (op, input) => tools.get(`confluence_bulk_trash_${op}`).execute(op, input, controller.signal, undefined, ctx);
  const { details } = await run('preview', { pageIds, includeDescendants: true });
  expect(requests.every(r => r.method === 'get')).toBe(true);
  const result = await run('apply', { previewId: details.previewId });
  expect(approve).toHaveBeenCalledTimes(1);
  return { requests, deletes: requests.filter(r => r.method === 'delete'), receipt: result.details.receipt };
}

test('one review, full batch recheck, then a fresh page and visible child check before each child-first trash', async () => {
  const { requests, deletes, receipt } = await batch();
  expect(receipt.map(r => [r.id, r.status])).toEqual([['2', 'trashed'], ['1', 'trashed'], ['3', 'trashed']]);
  expect(requests).toHaveLength(21);
  expect(deletes.map(r => r.url)).toEqual(['content/2', 'content/1', 'content/3']);
  for (const request of deletes) {
    expect(request).toMatchObject({ baseURL: `${baseUrl}/`, params: { status: 'current' }, maxRedirects: 0 });
    const i = requests.indexOf(request);
    expect(requests.slice(i - 2, i).map(r => [r.method, r.url])).toEqual([
      ['get', request.url], ['get', `${request.url}/child/page`],
    ]);
  }
});

test('accepts a 200 JSON acknowledgement without a response body, but stops at a 409', async () => {
  const { requests, deletes, receipt } = await batch({ onDelete: (reply, id) => id === '2'
    ? { ...reply(200, ''), headers: { 'content-type': 'application/json; charset=UTF-8' } } : reply(409, {}) });
  expect(deletes.map(r => r.url)).toEqual(['content/2', 'content/1']);
  expect(requests.at(-1).method).toBe('delete');
  expect(receipt.map(r => r.status)).toEqual(['trashed', 'conflict', 'not_attempted']);
});

test.each([
  ['new child', 'child', ({ data }) => { data.results = [{ id: '4' }]; data.size = 1; }],
  ['incomplete children', 'child', ({ data }) => { data._links.next = '?start=1'; }],
  ['inconsistent count', 'child', ({ data }) => { data.totalSize = 1; }],
  ['malformed pagination', 'child', ({ data }) => { data._links = 'bad'; }],
  ['aborted', 'child', ({ controller }) => controller.abort()],
  ['revoked', 'child', ({ env }) => { env.CONFLUENCE_PI_WRITES = 'false'; }],
  ['renamed', 'page', ({ data }) => { data.title = 'other'; }],
  ['moved', 'page', ({ data }) => { data.ancestors = [{ id: '7' }]; }],
  ['edited', 'page', ({ data }) => { data.version.number++; }],
  ['other space', 'page', ({ data }) => { data.space.key = 'DEV'; }],
  ['already trashed', 'page', ({ data }) => { data.status = 'trashed'; }],
  ['not a page', 'page', ({ data }) => { data.type = 'attachment'; }],
])('stops before sending the second request: %s', async (_name, endpoint, change) => {
  const { deletes, receipt } = await batch({ beforeDelete: args => { if ((args.child ?? 'page') === endpoint) change(args); } });
  expect(deletes.map(r => r.url)).toEqual(['content/2']);
  expect(receipt[0].status).toBe('trashed');
  expect(['not_attempted', 'conflict']).toContain(receipt[1].status);
  expect(receipt[2].status).toBe('not_attempted');
});

test('verified trash skips an unchecked middle page and rechecks the next selection without retrying', async () => {
  const { requests, deletes, receipt } = await batch({
    pageIds: ['4', '5', '6'], selectedIds: ['4', '6'],
    onDelete(reply, id) {
      if (id === '4') throw new Error('response lost');
      return reply(200, { ...page(id), status: 'trashed' });
    },
    verify: (reply, id) => reply(200, { ...page(id), status: 'trashed' }),
  });
  expect(requests.slice(requests.indexOf(deletes[0]))).toMatchObject([
    { method: 'delete', url: 'content/4' },
    { method: 'get', url: 'content/4', params: { status: 'trashed' } },
    { method: 'get', url: 'content/6' },
    { method: 'get', url: 'content/6/child/page' },
    { method: 'delete', url: 'content/6' },
  ]);
  expect(receipt).toMatchObject([{ id: '4', status: 'trashed', verification: 'checked' }, { id: '6', status: 'trashed' }]);
});

test.each([
  [204, 404], [302, 403], [200, 404], [500, 200], ['timeout', 404],
])('DELETE %s, inconclusive verification %s: one read, no retry, no next page', async (status, checkStatus) => {
  const { requests, deletes, receipt } = await batch({
    onDelete(reply) { if (status === 'timeout') throw new Error('socket hang up'); return reply(status, '<html>login</html>'); },
    verify: (reply, id) => reply(checkStatus, { ...page(status === 500 ? '9' : id), status: 'trashed' }),
  });
  expect(deletes).toHaveLength(1);
  expect(requests.slice(requests.indexOf(deletes[0]) + 1)).toMatchObject([
    { method: 'get', url: 'content/2', params: { status: 'trashed' } },
  ]);
  expect(receipt.map(r => r.status)).toEqual(['unknown', 'not_attempted', 'not_attempted']);
});
