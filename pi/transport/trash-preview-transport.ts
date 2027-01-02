import { MAX_TRASH_PAGES, type BulkPageTrashDependencies } from '../bulk/bulk-page-trash.js';
import { createBulkRestClient, type BulkRestConnection } from './versioned-update-transport.js';

/** REST v1 exposes visible children but no atomic leaf-trash precondition. Read only. */
export function createTrashPreviewTransport(connection: BulkRestConnection): BulkPageTrashDependencies['transport'] {
  const client = createBulkRestClient(connection);
  return {
    async readPage(id, signal) {
      if (!/^[1-9][0-9]{0,31}$/.test(id)) throw new Error('Bulk trash requires a canonical page ID.');
      const path = `content/${id}`;
      const page = await client.get(path, { params: { expand: 'space,version,ancestors' }, signal }).catch(() => undefined);
      const p = page?.data;
      if (page?.status !== 200 || p?.id !== id || p.type !== 'page' || p.status !== 'current' || !Array.isArray(p.ancestors)
        || p.ancestors.some((a: { id?: unknown }) => typeof a?.id !== 'string' || !/^[1-9][0-9]{0,31}$/.test(a.id))) {
        throw new Error(`Cannot verify current page #${id}.`);
      }
      const children = await client.get(`${path}/child/page`, { params: { start: 0, limit: MAX_TRASH_PAGES + 1 }, signal }).catch(() => undefined);
      const list = children?.data;
      if (children?.status !== 200 || !Array.isArray(list?.results) || list.start !== 0 || list.size !== list.results.length
        || (list.totalSize !== undefined && list.totalSize !== list.size) || list.results.length > MAX_TRASH_PAGES
        || !list._links || typeof list._links !== 'object' || Array.isArray(list._links) || list._links.next != null) {
        throw new Error(`Cannot verify all visible children of page #${id}.`);
      }
      return { id, title: p.title, spaceKey: p.space?.key, version: p.version?.number,
        parentId: p.ancestors.at(-1)?.id ?? null, childIds: list.results.map((child: { id: string }) => child?.id) };
    },
  };
}
