const path = require('node:path');
const { createJiti } = require('jiti');

const jiti = createJiti(__filename, { fsCache: false });
const { createConfluenceExtension } = jiti(path.join(__dirname, '../../pi/extensions/confluence-cli.ts'));

const enabled = { CONFLUENCE_PI_WRITES: 'true', CONFLUENCE_PI_WRITE_SPACES: 'DEMO', CONFLUENCE_PI_BULK_UPDATE: 'true' };
const pages = ['101', '102', '103'].map((id, i) => ({
  id, title: `Runbook ${i + 1}`, spaceKey: 'DEMO', version: i + 2, content: `<p>Before ${i + 1}</p>`,
}));
const changes = pages.map((page, i) => ({ pageId: page.id, content: `<p>After ${i + 1}</p>` }));

function harness({ env = { ...enabled }, transport = {}, review = async (_ctx, rows) => rows.map(row => row.id) } = {}) {
  const tools = new Map();
  const events = [];
  const ctx = { cwd: '/demo', mode: 'tui', hasUI: true, sessionManager: { getSessionId: () => 'fixture' } };
  createConfluenceExtension({
    env,
    bulkPageUpdate: {
      transport: {
        async readPage(id) { events.push(`read:${id}`); return pages.find(page => page.id === id); },
        async updatePage(row) { events.push(`write:${row.id}`); return row.id === '102' ? 'conflict' : 'updated'; },
        ...transport,
      },
      async review(ctx, rows, options) { events.push('review'); return review(ctx, rows, options); },
    },
  })({ registerTool(tool) { tools.set(tool.name, tool); } });
  return {
    tools,
    events,
    ctx,
    preview: (input = { changes }) => tools.get('confluence_bulk_update_preview').execute('preview', input, undefined, undefined, ctx),
    apply: (details, signal) => tools.get('confluence_bulk_update_apply').execute('apply', { previewId: details.previewId }, signal, undefined, ctx),
  };
}

test('bulk update previews exact pages and stops before C when B conflicts', async () => {
  const app = harness({ review: async (_ctx, rows) => {
    expect(rows).toEqual(pages.map((page, i) => ({ ...page, proposedContent: changes[i].content })));
    return ['101', '102', '103'];
  } });
  const { details } = await app.preview();
  expect(details.pages.map(page => page.id)).toEqual(['101', '102', '103']);
  expect(app.events).toEqual(['read:101', 'read:102', 'read:103']);

  const result = await app.apply(details);
  expect(app.events.slice(3)).toEqual(['review', 'read:101', 'read:102', 'read:103', 'write:101', 'write:102']);
  expect(result.details.receipt).toEqual([
    expect.objectContaining({ id: '101', status: 'updated' }),
    expect.objectContaining({ id: '102', status: 'conflict' }),
    expect.objectContaining({ id: '103', status: 'not_attempted' }),
  ]);
});

test('target drift opens a new review and sends only the newly checked version', async () => {
  let moved = false;
  const writes = [];
  const app = harness({
    transport: {
      async readPage(id) {
        const page = pages.find(row => row.id === id);
        return id === '102' && moved ? { ...page, version: 4, content: '<p>Someone else edited this</p>' } : page;
      },
      async updatePage(row) { writes.push(row); return 'updated'; },
    },
    async review(_ctx, rows, { changedIds }) {
      expect(writes).toEqual([]);
      if (!moved) {
        moved = true;
        return ['101', '102'];
      }
      expect(changedIds).toEqual(['102']);
      expect(rows).toEqual([
        expect.objectContaining({ id: '101' }),
        expect.objectContaining({ id: '102', version: 4, content: '<p>Someone else edited this</p>' }),
      ]);
      return ['102'];
    },
  });
  const { details } = await app.preview();
  await app.apply(details);
  expect(app.events).toEqual(['review', 'review']);
  expect(writes).toEqual([expect.objectContaining({ id: '102', version: 4, proposedContent: '<p>After 2</p>' })]);
});

test('an unknown update gets one read-only check without retrying or sending the next page', async () => {
  const calls = [];
  const app = harness({ transport: {
    async readPage(id) { calls.push(`read:${id}`); return pages.find(row => row.id === id); },
    async updatePage(row) { calls.push(`write:${row.id}`); throw new Error('unknown remote response'); },
  } });
  const { details } = await app.preview();
  const result = await app.apply(details);
  expect(calls.slice(3)).toEqual(['read:101', 'read:102', 'read:103', 'write:101', 'read:101']);
  expect(result.details.receipt).toMatchObject([
    { id: '101', status: 'unknown', verification: 'unconfirmed' },
    { id: '102', status: 'not_attempted' },
    { id: '103', status: 'not_attempted' },
  ]);
  await expect(app.apply(details)).rejects.toMatchObject({ code: 'UNKNOWN_APPROVAL' });
  expect(calls.filter(call => call.startsWith('write:'))).toEqual(['write:101']);
});

test('stopping during an unknown write still checks that page without sending another write', async () => {
  const stop = new AbortController();
  const calls = [];
  const app = harness({ transport: {
    async readPage(id, signal) {
      expect(signal?.aborted).not.toBe(true);
      calls.push(`read:${id}`);
      return pages.find(row => row.id === id);
    },
    async updatePage(row) { calls.push(`write:${row.id}`); stop.abort(); return 'unknown'; },
  } });
  const { details } = await app.preview();
  const result = await app.apply(details, stop.signal);
  expect(calls.slice(3)).toEqual(['read:101', 'read:102', 'read:103', 'write:101', 'read:101']);
  expect(result.details.receipt.map(row => row.status)).toEqual(['unknown', 'not_attempted', 'not_attempted']);
});

test('an unchanged page does not make the batch fail or stop later updates', async () => {
  const app = harness({ transport: { async updatePage(row) { return row.id === '101' ? 'unchanged' : 'updated'; } } });
  const { details } = await app.preview();
  const result = await app.apply(details);
  expect(result.details.receipt.map(row => row.status)).toEqual(['unchanged', 'updated', 'updated']);
  expect(result.isError).toBe(false);
});

test('the new tools are opt-in and never register bulk trash', () => {
  const env = { ...enabled, CONFLUENCE_PI_BULK_UPDATE: undefined };
  expect(harness({ env }).tools.has('confluence_bulk_update_preview')).toBe(false);
  const { tools } = harness();
  expect([...tools.keys()].filter(name => name.startsWith('confluence_bulk_'))).toEqual([
    'confluence_bulk_update_preview', 'confluence_bulk_update_apply',
  ]);
});

test('a disabled opt-in at approval prevents dispatch', async () => {
  const env = { ...enabled };
  const app = harness({ env, review: async () => {
    delete env.CONFLUENCE_PI_BULK_UPDATE;
    return ['101'];
  } });
  const { details } = await app.preview();
  await expect(app.apply(details)).rejects.toThrow('disabled');
  expect(app.events.filter(event => event.startsWith('write:'))).toEqual([]);
});

test('a second preview cannot open a review while one is already in progress', async () => {
  let finish;
  const app = harness({ review: async () => finish ? undefined : new Promise(resolve => { finish = resolve; }) });
  const first = await app.preview();
  const firstApply = app.apply(first.details);
  await Promise.resolve();
  const second = await app.preview();
  try {
    await expect(app.apply(second.details)).rejects.toThrow('already in progress');
  } finally {
    finish?.(undefined);
    await firstApply;
  }
});
