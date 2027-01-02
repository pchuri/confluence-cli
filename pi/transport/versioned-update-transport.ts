import type { AxiosAdapter, AxiosRequestConfig } from 'axios';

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
