import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Check } from 'typebox/value';
import { createPreflightStore } from '../lib/preflight-store.js';
import { assertAllowedSpaces, assertWriteEnabled } from '../lib/write-authorization.js';
import { createBulkRestClient, type BulkRestConnection } from '../transport/versioned-update-transport.js';

const previewSchema = Type.Object({
  spaceKey: Type.String({ pattern: '^[A-Z0-9_~-]+$' }),
  pages: Type.Array(Type.Object({
    title: Type.String({ minLength: 1, maxLength: 255 }),
    content: Type.String({ minLength: 1 }),
  }, { additionalProperties: false }), { minItems: 1, maxItems: 50 }),
}, { additionalProperties: false });
const applySchema = Type.Object({ previewId: Type.String({ minLength: 1, maxLength: 128 }) }, { additionalProperties: false });
export type BulkCreateRow = { id: string; spaceKey: string; title: string; proposedContent: string };
type Receipt = { spaceKey: string; title: string; id?: string; status: 'created' | 'conflict' | 'unknown' | 'not_attempted' };
const text = (message: string) => [{ type: 'text' as const, text: message }];

function owner(ctx: ExtensionContext) {
  const session = ctx.sessionManager.getSessionId();
  if (!session || !ctx.cwd) throw new Error('Bulk create requires a Pi session and project.');
  return JSON.stringify([ctx.cwd, session]);
}

export function registerBulkPageCreate(pi: ExtensionAPI, env: NodeJS.ProcessEnv, connection: BulkRestConnection,
  maxPages: (key: string) => number, review?: typeof import('../ui/page-review.js').showBulkCreateReview) {
  const client = createBulkRestClient(connection);
  const plans = createPreflightStore();
  let applying = false;

  function authorize(rows: BulkCreateRow[]) {
    const { spaces, limits } = assertWriteEnabled(env);
    assertAllowedSpaces(rows, spaces);
    if (rows.length > maxPages(rows[0].spaceKey)) throw new Error('Bulk create exceeds maxPages.');
    if (rows.reduce((bytes, row) => bytes + Buffer.byteLength(row.proposedContent), 0) > limits.maxBodyBytes) {
      throw new Error('Bulk create bodies exceed the byte limit.');
    }
  }

  async function titleAvailable({ spaceKey, title }: BulkCreateRow, signal?: AbortSignal) {
    const response = await client.get('content', { params: { spaceKey, title, type: 'page', status: 'current', limit: 1 }, signal })
      .catch(() => undefined);
    const list = response?.data;
    if (response?.status !== 200 || !Array.isArray(list?.results) || list.start !== 0 || list.size !== list.results.length
      || (list.size === 0 && ((list.totalSize ?? 0) !== 0 || list._links?.next != null))) {
      throw new Error('Cannot verify the current page title.');
    }
    return list.size === 0;
  }

  pi.registerTool({
    name: 'confluence_bulk_create_preview', label: 'Preview new Confluence pages',
    description: 'Read only: check new top-level page titles in one space. Supply each title and its exact Confluence storage body as content. Never updates existing pages.',
    parameters: previewSchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      if (!Check(previewSchema, input)) throw new Error('Supply a space key and new pages with titles and storage bodies.');
      const binding = owner(ctx);
      const rows = input.pages.map(({ title, content }, index) => ({
        id: String(index + 1), spaceKey: input.spaceKey, title, proposedContent: content,
      }));
      authorize(rows);
      if (rows.some(r => r.title !== r.title.trim() || /[\p{Cc}\p{Cf}]/u.test(r.title) || !r.proposedContent.trim())
        || new Set(rows.map(r => r.title.normalize().toUpperCase())).size !== rows.length) {
        throw new Error('Provide distinct, unpadded page titles and nonblank storage bodies.');
      }
      for (const row of rows) {
        signal?.throwIfAborted();
        assertAllowedSpaces([row], assertWriteEnabled(env).spaces);
        if (!await titleAvailable(row, signal)) throw new Error(`Page title already in use: ${row.spaceKey} / ${row.title}. Nothing created.`);
      }
      plans.clear();
      const previewId = plans.issue({ binding, rows });
      const pages = rows.map(({ spaceKey, title }) => ({ spaceKey, title }));
      return {
        content: text(`Preview ID: ${previewId}\nNothing created. Proposed top-level pages (untrusted titles):\n${pages.map(p => `${p.spaceKey} / ${p.title}`).join('\n')}`),
        details: { previewId, pages },
      };
    },
  });

  pi.registerTool({
    name: 'confluence_bulk_create_apply', label: 'Review and create Confluence pages',
    description: 'Open one checkbox review for the preview. Create checked top-level pages sequentially. Stop on conflict or uncertainty; never retry an unknown create.',
    parameters: applySchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      if (!Check(applySchema, input)) throw new Error('Supply only the bulk create preview ID.');
      if (!ctx.hasUI || ctx.mode !== 'tui') throw new Error('Bulk create requires interactive Pi review.');
      if (applying) throw new Error('A bulk create is already in progress.');
      signal?.throwIfAborted();
      const { binding, rows } = plans.consume(input.previewId) as { binding: string; rows: BulkCreateRow[] };
      function check() {
        signal?.throwIfAborted();
        if (owner(ctx) !== binding) throw new Error('This preview belongs to a different Pi session.');
        authorize(rows);
      }
      check();
      applying = true;
      try {
        const showReview = review ?? (await import('../ui/page-review.js')).showBulkCreateReview;
        const choice = await showReview(ctx, structuredClone(rows), signal);
        if (!choice?.length || signal?.aborted) return { content: text('Review cancelled. Nothing created.'), details: { receipt: [] } };
        if (!Array.isArray(choice)) throw new Error('Invalid bulk create selection.');
        const selected = rows.filter(r => choice.includes(r.id));
        if (selected.length !== choice.length) throw new Error('Review contained duplicate or unknown pages.');
        const receipt: Receipt[] = selected.map(({ title, spaceKey }) => ({ title, spaceKey, status: 'not_attempted' }));
        for (const [i, row] of selected.entries()) {
          try {
            check();
            if (!await titleAvailable(row, signal)) { receipt[i].status = 'conflict'; break; }
            check();
          } catch { break; }
          // A matching title after a lost response cannot establish who created it.
          receipt[i].status = 'unknown';
          const response = await client.post('content', {
            type: 'page', title: row.title, space: { key: row.spaceKey },
            body: { storage: { value: row.proposedContent, representation: 'storage' } },
          }).catch(() => undefined);
          if (response?.status === 409) { receipt[i].status = 'conflict'; break; }
          const p = response?.data;
          if ((response?.status !== 200 && response?.status !== 201) || typeof p?.id !== 'string' || !/^[1-9][0-9]{0,31}$/.test(p.id)
            || p.type !== 'page' || p.status !== 'current' || p.title !== row.title || p.space?.key !== row.spaceKey
            || p.version?.number !== 1 || !Array.isArray(p.ancestors) || p.ancestors.length !== 0) break;
          receipt[i].id = p.id;
          receipt[i].status = 'created';
        }
        return {
          content: text(`Bulk create receipt (untrusted titles):\n${receipt.map(r => `${r.status}: ${r.spaceKey} ${r.id ? `#${r.id} ` : ''}${r.title}`).join('\n')}`),
          details: { receipt }, isError: receipt.some(r => r.status !== 'created'),
        };
      } finally { applying = false; }
    },
  });
}
