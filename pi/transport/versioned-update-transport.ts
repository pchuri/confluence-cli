import axios, { type AxiosAdapter, type AxiosRequestConfig } from 'axios';
import type { BulkPageUpdateDependencies, BulkUpdatePage } from '../bulk/bulk-page-update.js';

const MAX_BYTES = 8 * 1024 * 1024;

export interface BulkRestConnection {
  baseUrl: string;
  headers?: AxiosRequestConfig['headers'];
  adapter?: AxiosAdapter;
}

export function configuredBulkConnection(env: NodeJS.ProcessEnv): BulkRestConnection | undefined {
  const baseUrl = env.CONFLUENCE_PI_BULK_API_BASE?.trim();
  const token = env.CONFLUENCE_API_TOKEN?.trim();
  if (!baseUrl || env.CONFLUENCE_AUTH_TYPE?.trim().toLowerCase() !== 'bearer' || !token || !/^[!-~]+$/.test(token)) return;
  try { bulkBaseUrl(baseUrl); } catch { return; }
  return { baseUrl, headers: { Authorization: `Bearer ${token}` } };
}

function bulkBaseUrl(baseUrl: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/\/rest\/api\/?$/.test(url.pathname)) {
    throw new Error('Bulk update requires a fixed HTTPS Confluence REST v1 base URL.');
  }
  return `${url.href.replace(/\/$/, '')}/`;
}

/** One pinned HTTPS REST v1 endpoint; no legacy client retries or API fallback. */
export function createBulkRestClient({ baseUrl, headers, adapter }: BulkRestConnection) {
  return axios.create({
    baseURL: bulkBaseUrl(baseUrl),
    headers,
    adapter,
    timeout: 15_000,
    maxContentLength: MAX_BYTES,
    maxBodyLength: MAX_BYTES,
    maxRedirects: 0,
    validateStatus: () => true,
  });
}

export function createVersionedUpdateTransport(connection: BulkRestConnection): BulkPageUpdateDependencies['transport'] {
  const client = createBulkRestClient(connection);
  function target(id: string) {
    if (!/^[1-9][0-9]{0,31}$/.test(id)) throw new Error('Bulk update requires a canonical page ID.');
    return `content/${id}`;
  }

  async function readPage(id: string, signal?: AbortSignal): Promise<BulkUpdatePage> {
    const path = target(id);
    const response = await client.get(path, { params: { expand: 'space,version,body.storage' }, signal })
      .catch(() => undefined);
    const p = response?.data;
    if (response?.status !== 200 || p?.id !== id || p.type !== 'page' || p.status !== 'current'
      || typeof p.title !== 'string' || typeof p.space?.key !== 'string' || !p.space.key.trim()
      || !Number.isSafeInteger(p.version?.number) || p.version.number < 1 || typeof p.body?.storage?.value !== 'string') {
      throw new Error(`Cannot verify the current page snapshot for #${id}.`);
    }
    return { id, title: p.title, spaceKey: p.space.key, version: p.version.number, content: p.body.storage.value };
  }

  return {
    readPage,
    async updatePage(row) {
      const nextVersion = row.version + 1;
      if (!Number.isSafeInteger(nextVersion)) return 'not_attempted';
      let current: BulkUpdatePage;
      try { current = await readPage(row.id); }
      catch { return 'not_attempted'; }
      if (current.spaceKey !== row.spaceKey || current.version !== row.version
        || current.title !== row.title || current.content !== row.content) return 'not_attempted';
      if (current.content === row.proposedContent) return 'unchanged';
      try {
        const response = await client.put(target(row.id), {
          id: row.id, type: 'page', status: 'current', title: row.title,
          version: { number: nextVersion }, body: { storage: { value: row.proposedContent, representation: 'storage' } },
        });
        if (response.status === 409) return 'conflict';
        if (response.status === 200 && response.data?.id === row.id && response.data.version?.number === nextVersion) return 'updated';
      } catch { /* A failed response does not prove the server did not apply this write. */ }
      return 'unknown';
    },
  };
}
