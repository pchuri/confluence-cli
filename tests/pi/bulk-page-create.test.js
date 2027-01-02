const path = require('node:path');
const jiti = require('jiti').createJiti(__filename, { fsCache: false });
const { registerBulkPageCreate } = jiti(path.join(__dirname, '../../pi/bulk/bulk-page-create.ts'));

const pages = ['A', 'B', 'C'].map(title => ({ title, content: `<p>Hello ${title}</p>` }));
const input = { spaceKey: 'TEST', pages };
const empty = { start: 0, size: 0, results: [], _links: {} };
const baseUrl = 'https://fixture.invalid/wiki/rest/api';
function fixture({ review = async (_ctx, rows) => rows.map(row => row.id), lookup, post, limit = 3 } = {}) {
  const env = { CONFLUENCE_PI_WRITES: 'true', CONFLUENCE_PI_WRITE_SPACES: 'TEST' };
  const ctx = { cwd: '/fixture', hasUI: true, mode: 'tui', sessionManager: { getSessionId: () => 'fixture' } };
  const tools = new Map(), calls = [];
  const adapter = async config => {
    calls.push(config);
    const reply = (status, data) => ({ config, status, data, headers: {}, statusText: '' });
    if (config.method === 'get') return lookup ? lookup(reply, config.params.title) : reply(200, empty);
    const body = JSON.parse(config.data);
    if (post) return post(reply, body);
    return reply(200, { ...body, id: String(body.title.charCodeAt(0)), status: 'current', ancestors: [], version: { number: 1 } });
  };
  registerBulkPageCreate({ registerTool(t) { tools.set(t.name, t); } }, env, { baseUrl, adapter }, () => limit, review);
  const run = (name, args, signal) => tools.get('confluence_bulk_create_' + name).execute(name, args, signal, undefined, ctx);
  return {
    env, ctx, calls,
    async preview(args = input) {
      const result = await run('preview', args);
      expect(result.content[0].text).toContain(`Preview ID: ${result.details.previewId}`);
      return result.details;
    },
    apply: (args, signal) => run('apply', args, signal),
  };
}

test('one review creates only checked top-level pages and returns the new IDs', async () => {
  const review = jest.fn(async (_ctx, rows) => [rows[0].id, rows[2].id]);
  const app = fixture({ review });
  const { previewId } = await app.preview();
  expect(app.calls.map(c => [c.method, c.params.title])).toEqual([['get', 'A'], ['get', 'B'], ['get', 'C']]);
  expect(app.calls[0]).toMatchObject({ url: 'content', params: { type: 'page', status: 'current', spaceKey: 'TEST' } });
  const result = await app.apply({ previewId });
  expect(review).toHaveBeenCalledTimes(1);
  expect(review.mock.calls[0][1].map(r => r.proposedContent)).toEqual(pages.map(p => p.content));
  expect(app.calls.slice(3).map(c => c.method)).toEqual(['get', 'post', 'get', 'post']);
  for (const [index, title] of [[4, 'A'], [6, 'C']]) {
    expect(app.calls[index - 1].params.title).toBe(title);
    expect(app.calls[index]).toMatchObject({ url: 'content', baseURL: baseUrl + '/', maxRedirects: 0 });
    expect(JSON.parse(app.calls[index].data)).toEqual({ type: 'page', title, space: { key: 'TEST' },
      body: { storage: { value: `<p>Hello ${title}</p>`, representation: 'storage' } } });
  }
  expect(result.details.receipt).toMatchObject([{ id: '65', title: 'A', status: 'created' }, { id: '67', title: 'C', status: 'created' }]);
  await expect(app.apply({ previewId })).rejects.toMatchObject({ code: 'UNKNOWN_APPROVAL' });
});

test('rejects unauthorized, oversized, duplicate and non-top-level plans before any request', async () => {
  const app = fixture({ limit: 2 });
  await expect(app.preview()).rejects.toThrow('maxPages');
  const one = { spaceKey: 'TEST', pages: [pages[0]] };
  await expect(app.preview({ ...one, spaceKey: 'DEV' })).rejects.toThrow('not allowed');
  await expect(app.preview({ ...one, pages: [pages[0], { ...pages[0], title: 'a' }] })).rejects.toThrow('distinct');
  await expect(app.preview({ ...one, parentId: '1' })).rejects.toThrow();
  app.env.CONFLUENCE_PI_MAX_BODY_BYTES = '4';
  await expect(app.preview(one)).rejects.toThrow('byte limit');
  expect(app.calls).toEqual([]);
});

test.each([
  [200, { ...empty, results: [{ id: '1' }], size: 1 }], [403, empty], [200, { ...empty, totalSize: 1 }],
  [200, { ...empty, _links: { next: '?start=1' } }], [200, '<html>Login</html>'],
])('existing or unverifiable titles block preview (%s, %#)', async (status, data) => {
  const app = fixture({ lookup: reply => reply(status, data) });
  await expect(app.preview()).rejects.toThrow();
  expect(app.calls.map(c => c.method)).toEqual(['get']);
});

test('cancel, a forged selection, session drift and a headless caller cannot send a POST', async () => {
  const app = fixture({ review: async () => undefined });
  const { previewId } = await app.preview();
  await expect(app.apply({ previewId, pages })).rejects.toThrow('only');
  app.ctx.hasUI = false;
  await expect(app.apply({ previewId })).rejects.toThrow('interactive');
  app.ctx.hasUI = true;
  expect((await app.apply({ previewId })).details.receipt).toEqual([]);
  const next = await app.preview();
  app.ctx.cwd = '/other';
  await expect(app.apply({ previewId: next.previewId })).rejects.toThrow('session');
  const forged = fixture({ review: async () => ['999'] });
  await expect(forged.apply({ previewId: (await forged.preview()).previewId })).rejects.toThrow('unknown pages');
  expect([...app.calls, ...forged.calls].every(c => c.method === 'get')).toBe(true);
});

test('checks grants again after the last title lookup and before sending', async () => {
  let reads = 0;
  const app = fixture({ lookup(reply) {
    if (++reads === 4) app.env.CONFLUENCE_PI_WRITES = 'false';
    return reply(200, empty);
  } });
  const { previewId } = await app.preview();
  const result = await app.apply({ previewId });
  expect(result.details.receipt.every(row => row.status === 'not_attempted')).toBe(true);
  expect(app.calls.every(c => c.method === 'get')).toBe(true);
});

test('a title taken during review stops the batch without overwriting it', async () => {
  let taken = false;
  const app = fixture({ lookup(reply, title) {
    return reply(200, taken && title === 'B' ? { ...empty, size: 1, results: [{ id: '9' }] } : empty);
  } });
  const { previewId } = await app.preview();
  taken = true;
  const result = await app.apply({ previewId });
  expect(result.details.receipt.map(r => r.status)).toEqual(['created', 'conflict', 'not_attempted']);
  expect(app.calls.filter(c => c.method !== 'get').map(c => c.method)).toEqual(['post']);
});

test.each(['timeout', 'redirect', 'wrong space', 'conflict'])('a %s stops after a single POST and never retries', async problem => {
  const app = fixture({ post(reply, body) {
    if (problem === 'timeout') throw new Error('socket hang up');
    if (problem === 'redirect') return reply(302, '');
    if (problem === 'conflict') return reply(409, {});
    return reply(200, { ...body, id: '44', status: 'current', space: { key: 'DEV' }, ancestors: [], version: { number: 1 } });
  } });
  const { previewId } = await app.preview();
  const result = await app.apply({ previewId });
  expect(result.isError).toBe(true);
  expect(result.details.receipt.map(r => r.status)).toEqual([problem === 'conflict' ? 'conflict' : 'unknown', 'not_attempted', 'not_attempted']);
  expect(app.calls.slice(3).map(c => c.method)).toEqual(['get', 'post']);
});
