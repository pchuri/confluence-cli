import type { SpacePolicy } from './pi-profile.js';

interface Result { stdout: string; stderr: string; truncated: boolean }
type Input = Record<string, unknown>;
type Run = (tool: string, input: Input, exportLimit?: number) => Promise<Result>;

function json(result: Result) {
  if (result.truncated) throw new Error('Cannot verify truncated Confluence results.');
  return JSON.parse(result.stdout);
}
function output(value: unknown): Result {
  return { stdout: JSON.stringify(value), stderr: '', truncated: false };
}
function spaceOf(page: { spaceKey?: string; space?: { key?: string } }) {
  const key = page?.spaceKey ?? page?.space?.key;
  if (typeof key !== 'string' || !key || (page.space?.key && page.space.key !== key)) throw new Error('Cannot verify page space.');
  return key.toUpperCase();
}

export async function scopedRead(policy: SpacePolicy, tool: string, input: Input, run: Run): Promise<Result> {
  const { singleRead, bulkRead, maxPages, assertCurrent } = policy;
  assertCurrent();
  const denied = () => new Error('Read not allowed by this Confluence space policy.');
  async function info(pageId: unknown) {
    const page = json(await run('confluence_info', { pageId }));
    if (!/^[1-9]\d*$/.test(String(page.id)) || (!/^https?:\/\//i.test(String(pageId)) && String(page.id) !== String(pageId))) throw denied();
    return page;
  }
  if (tool === 'confluence_spaces') {
    const spaces = json(await run(tool, input)).spaces.filter(({ key }: { key: string }) =>
      typeof key === 'string' && (singleRead.has(key.toUpperCase()) || bulkRead.has(key.toUpperCase())));
    return output({ spaceCount: spaces.length, spaces });
  }
  if (tool === 'confluence_find') {
    const space = typeof input.space === 'string' ? input.space.toUpperCase() : singleRead.size === 1 ? [...singleRead][0] : '';
    if (!singleRead.has(space)) throw denied();
    const page = json(await run(tool, { ...input, space }));
    if (spaceOf(page) !== space) throw denied();
    return output(page);
  }
  if (tool === 'confluence_search') {
    if (!bulkRead.size || typeof input.query !== 'string') throw denied();
    const limit = Math.min(Number(input.limit ?? 10), ...Array.from(bulkRead, maxPages));
    const clause = input.cql ? input.query : `text ~ ${JSON.stringify(input.query)}`;
    const query = `space in (${Array.from(bulkRead, key => `"${key}"`).join(',')}) AND (${clause})`;
    const hits = json(await run(tool, { ...input, query, cql: true, limit })).results;
    if (!Array.isArray(hits) || hits.length > limit) throw denied();
    // CLI search rows lack space keys. Verify each ID rather than trusting a caller's CQL.
    const results = [];
    for (const hit of hits) {
      if (hit.type !== 'page' || !/^[1-9]\d*$/.test(String(hit.id))) continue;
      if (bulkRead.has(spaceOf(await info(String(hit.id))))) results.push(hit);
    }
    return output({ query: input.query, start: input.start ?? 0, resultCount: results.length, results });
  }
  const bulk = tool === 'confluence_children' || (tool === 'confluence_export' && input.recursive === true);
  const allowed = bulk ? bulkRead : singleRead;
  if (!allowed.size) throw denied();
  const page = await info(input.pageId);
  const key = spaceOf(page);
  if (!allowed.has(key)) throw denied();
  if (tool === 'confluence_info') return output(page);
  const target = { ...input, pageId: String(page.id) };
  const result = await run(tool, target, bulk && tool === 'confluence_export' ? maxPages(key) : undefined);
  if (tool === 'confluence_children') {
    const data = json(result);
    if (String(data.pageId) !== target.pageId || !Array.isArray(data.children)) throw denied();
    if (data.children.length > maxPages(key)) throw new Error('Child listing exceeds maxPages.');
    for (const child of data.children) {
      if (spaceOf(child.spaceKey ? child : await info(child.id)) !== key) throw denied();
    }
    return output(data);
  }
  return result;
}
