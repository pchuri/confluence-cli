import type { BulkPageTrashDependencies } from '../bulk/bulk-page-trash.js';
import { createTrashPreviewTransport } from './trash-preview-transport.js';
import { createBulkRestClient, type BulkRestConnection } from './versioned-update-transport.js';

/** Data Center REST v1 has no conditional DELETE. Recheck each visible leaf immediately before sending. */
export function createSequentialTrash(connection: BulkRestConnection): BulkPageTrashDependencies {
  const transport = createTrashPreviewTransport(connection);
  const client = createBulkRestClient(connection);
  return {
    transport,
    dispatch: {
      async trashLeaf(page, assertCurrent, signal) {
        const current = await transport.readPage(page.id, signal).catch(() => undefined);
        if (!current) return 'not_attempted';
        if (current.title !== page.title || current.version !== page.version || current.spaceKey !== page.spaceKey
          || current.parentId !== page.parentId || current.childIds.length !== 0) return 'conflict';
        try { assertCurrent(); } catch { return 'not_attempted'; }

        // Never request status=trashed on DELETE: that would authorize permanent removal.
        const { status, data, headers } = await client.delete(`content/${page.id}`, { params: { status: 'current' } });
        if (status === 409) return 'conflict';
        if (status !== 200) return 'unknown';
        const contentType = headers['content-type'];
        if (data === '' && typeof contentType === 'string' && /^application\/json(?:;|$)/i.test(contentType)) return 'trashed';
        return data?.id === page.id && data.type === 'page' && data.status === 'trashed' ? 'trashed' : 'unknown';
      },
      async verifyTrashed(page) {
        const { status, data } = await client.get(`content/${page.id}`, { params: { status: 'trashed', expand: 'space,version' } });
        return status === 200 && data?.id === page.id && data.type === 'page' && data.status === 'trashed'
          && data.title === page.title && data.space?.key === page.spaceKey && data.version?.number === page.version;
      },
    },
  };
}
