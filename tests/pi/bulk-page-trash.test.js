const path = require('node:path');
const { createJiti } = require('jiti');
const jiti = createJiti(__filename, { fsCache: false });
const { createConfluenceExtension } = jiti(path.join(__dirname, '../../pi/extensions/confluence-cli.ts'));

const env = { CONFLUENCE_PI_WRITES: 'true', CONFLUENCE_PI_WRITE_SPACES: 'TEST', CONFLUENCE_PI_BULK_TRASH: 'true' };
const pages = {
  210: { id: '210', title: 'Parent', spaceKey: 'TEST', version: 1, parentId: null, childIds: ['211'] },
  211: { id: '211', title: 'Child', spaceKey: 'TEST', version: 3, parentId: '210', childIds: ['212'] },
  212: { id: '212', title: 'Grandchild', spaceKey: 'TEST', version: 1, parentId: '211', childIds: [] },
  230: { id: '230', title: 'Other', spaceKey: 'TEST', version: 2, parentId: null, childIds: [] },
};
function harness({ review, approve, transport = {}, settings = env, dispatch } = {}) {
  const events = [];
  const tools = new Map();
  const ctx = { cwd: '/fixture', hasUI: true, mode: 'tui', sessionManager: { getSessionId: () => 'fictional' } };
  createConfluenceExtension({ env: settings, bulkPageTrash: {
    transport: { async readPage(id) { events.push(`read:${id}`); return structuredClone(pages[id]); }, ...transport },
    review, approve, dispatch,
  } })({ registerTool(tool) { tools.set(tool.name, tool); } });
  return { events, tools, async run(name, input, signal) {
    return tools.get(`confluence_bulk_trash_${name}`).execute(name, input, signal, undefined, ctx);
  } };
}

test('shows descendants without selecting them unless asked, and offers only read-only review', async () => {
  const app = harness({ review: async (_ctx, rows) => {
    expect(rows.map(({ id, requested }) => [id, requested])).toEqual([['210', true], ['211', false], ['212', false], ['230', true]]);
    return ['230'];
  } });
  const { details } = await app.run('preview', { pageIds: ['210', '230'] });
  expect(details.pages.map(({ id, parentId }) => [id, parentId])).toEqual([
    ['210', null], ['211', '210'], ['212', '211'], ['230', null],
  ]);
  expect(app.events).toEqual(['read:210', 'read:211', 'read:212', 'read:230']);
  expect((await app.run('review', { previewId: details.previewId })).details.selectedIds).toEqual(['230']);
  expect(app.tools.has('confluence_bulk_trash_apply')).toBe(false);
});

test('trash is separately enabled, blocks unchecked children, and supports explicit descendants', async () => {
  const off = harness({ settings: { ...env, CONFLUENCE_PI_BULK_TRASH: undefined, CONFLUENCE_PI_BULK_UPDATE: 'true' } });
  expect(off.tools.has('confluence_bulk_trash_preview')).toBe(false);
  const app = harness({ review: async () => ['210'] });
  const { details } = await app.run('preview', { pageIds: ['210'], includeDescendants: true });
  expect(details.pages.map(p => [p.id, p.requested])).toEqual([['210', true], ['211', true], ['212', true]]);
  await expect(app.run('review', { previewId: details.previewId })).rejects.toThrow('unchecked child');
});

test('the stock package offers preview and interactive apply for an opted-in REST v1 trash connection', () => {
  const app = harness({ settings: { ...env, CONFLUENCE_PI_BULK_TRASH: undefined } });
  expect(app.tools.has('confluence_bulk_trash_preview')).toBe(false);
  const names = [];
  createConfluenceExtension({ env: { ...env, CONFLUENCE_AUTH_TYPE: 'bearer', CONFLUENCE_API_TOKEN: 'fixture',
    CONFLUENCE_PI_BULK_API_BASE: 'https://confluence.example.invalid/rest/api' } })({ registerTool: t => names.push(t.name) });
  expect(names.filter(name => name.startsWith('confluence_bulk_trash_'))).toEqual([
    'confluence_bulk_trash_preview', 'confluence_bulk_trash_apply',
  ]);
});

test('the REST reader refuses an incomplete child listing rather than implying a leaf', async () => {
  const { createTrashPreviewTransport } = jiti(path.join(__dirname, '../../pi/transport/trash-preview-transport.ts'));
  const transport = createTrashPreviewTransport({ baseUrl: 'https://confluence.example.invalid/rest/api', adapter: async config => ({
    config, status: 200, statusText: '', headers: {},
    data: config.url.endsWith('/child/page') ? { start: 0, size: 0, results: [], _links: { next: '?start=25' } }
      : { id: '210', type: 'page', status: 'current', title: 'Parent', ancestors: [], space: { key: 'TEST' }, version: { number: 1 } },
  }) });
  await expect(transport.readPage('210')).rejects.toThrow('Cannot verify all visible children');
});

test('guarded trash sends children first and stops at a conflict before the next page', async () => {
  const writes = [];
  const app = harness({
    approve: async () => ({ selectedIds: ['210', '211', '212', '230'], typedPhrase: 'TRASH 4' }),
    dispatch: {
      async trashLeaf(page) { writes.push([page.id, page.version]); return page.id === '211' ? 'conflict' : 'trashed'; },
      async verifyTrashed() { throw new Error('No unknown outcome to check'); },
    },
  });
  const { details } = await app.run('preview', { pageIds: ['210', '230'], includeDescendants: true });
  expect(writes).toEqual([]);
  const result = await app.run('apply', { previewId: details.previewId });
  expect(writes).toEqual([['212', 1], ['211', 3]]);
  expect(result.details.receipt.map(row => [row.id, row.status])).toEqual([
    ['212', 'trashed'], ['211', 'conflict'], ['210', 'not_attempted'], ['230', 'not_attempted'],
  ]);
});

test('a new descendant reopens review unchecked and cannot silently extend the approved scope', async () => {
  let changed = false;
  const writes = [];
  const app = harness({
    transport: { async readPage(id) {
      if (changed && id === '210') return { ...pages[210], childIds: ['211', '231'] };
      if (changed && id === '231') return { ...pages[230], id, parentId: '210' };
      return pages[id];
    } },
    async approve(_ctx, rows, { changedIds }) {
      expect(writes).toEqual([]);
      if (!changed) {
        changed = true;
        return { selectedIds: ['210', '211', '212', '230'], typedPhrase: 'TRASH 4' };
      }
      expect(changedIds).toEqual(['210', '231']);
      expect(rows.find(row => row.id === '231').requested).toBe(false);
      return { selectedIds: ['230'], typedPhrase: 'TRASH 1' };
    },
    dispatch: { async trashLeaf(page) { writes.push(page.id); return 'trashed'; }, async verifyTrashed() { return false; } },
  });
  const { details } = await app.run('preview', { pageIds: ['210', '230'], includeDescendants: true });
  await app.run('apply', { previewId: details.previewId });
  expect(writes).toEqual(['230']);
});

test('an unknown trash outcome gets one read-only check and no retry or further sends', async () => {
  const calls = [];
  const app = harness({
    approve: async () => ({ selectedIds: ['210', '211', '212', '230'], typedPhrase: 'TRASH 4' }),
    dispatch: {
      async trashLeaf(page) { calls.push(`trash:${page.id}`); throw new Error('fixture timeout'); },
      async verifyTrashed(page) { calls.push(`verify:${page.id}`); return false; },
    },
  });
  const { details } = await app.run('preview', { pageIds: ['210', '230'], includeDescendants: true });
  const result = await app.run('apply', { previewId: details.previewId });
  expect(calls).toEqual(['trash:212', 'verify:212']);
  expect(result.details.receipt.map(row => row.status)).toEqual(['unknown', 'not_attempted', 'not_attempted', 'not_attempted']);
  await expect(app.run('apply', { previewId: details.previewId })).rejects.toMatchObject({ code: 'UNKNOWN_APPROVAL' });
});

test('an incorrect typed count never dispatches trash', async () => {
  const trashLeaf = jest.fn();
  const app = harness({
    approve: async () => ({ selectedIds: ['230'], typedPhrase: 'TRASH 2' }),
    dispatch: { trashLeaf, async verifyTrashed() { return false; } },
  });
  const { details } = await app.run('preview', { pageIds: ['230'] });
  await expect(app.run('apply', { previewId: details.previewId })).rejects.toThrow('Trash confirmation did not match');
  expect(trashLeaf).not.toHaveBeenCalled();
});
