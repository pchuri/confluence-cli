import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { Check } from 'typebox/value';
import { createPreflightStore } from '../lib/preflight-store.js';
import { assertWriteEnabled, assertAllowedSpaces, readWriteConfig } from '../lib/write-authorization.js';

export interface BulkUpdatePage {
  id: string;
  title: string;
  spaceKey: string;
  version: number;
  content: string;
}
export type BulkUpdateRow = BulkUpdatePage & { proposedContent: string };
type PageStatus = 'updated' | 'unchanged' | 'conflict' | 'unknown' | 'not_attempted';
type ReceiptRow = ReturnType<typeof pageLabel> & {
  status: PageStatus;
  verification?: 'unconfirmed' | 'matches_preview';
};

export interface BulkPageUpdateDependencies {
  // Bound to one authenticated Confluence instance for the preview and its apply.
  transport: {
    // The adapter must bound reads, including a read-back after the operator stops the batch.
    readPage(id: string, signal?: AbortSignal): Promise<BulkUpdatePage>;
    // Must enforce the reviewed target and version, and must never retry a write of unknown outcome.
    updatePage(row: BulkUpdateRow): Promise<PageStatus>;
  };
  review?(ctx: ExtensionContext, rows: readonly BulkUpdateRow[], options: {
    signal?: AbortSignal;
    changedIds: readonly string[];
  }): Promise<readonly string[] | undefined>;
}

// shortcut: small inline batches only, use a bounded plan store before lifting these limits.
const MAX_PAGES = 10;
const previewSchema = Type.Object({
  changes: Type.Array(Type.Object({
    pageId: Type.String({ pattern: '^[1-9][0-9]{0,31}$' }),
    content: Type.String({ minLength: 1 }),
  }, { additionalProperties: false }), { minItems: 1, maxItems: MAX_PAGES }),
}, { additionalProperties: false });
const applySchema = Type.Object({ previewId: Type.String({ minLength: 1, maxLength: 128 }) }, { additionalProperties: false });
const flag = 'CONFLUENCE_PI_BULK_UPDATE';
const plain = (text: string) => text.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ');
const labels: Record<PageStatus, string> = {
  updated: 'Updated', unchanged: 'Already up to date', conflict: 'Conflict', unknown: 'Unknown', not_attempted: 'Not attempted',
};
const text = (message: string) => [{ type: 'text' as const, text: message }];
const pageLabel = ({ id, title, spaceKey }: BulkUpdatePage) => ({ id, title: plain(title), spaceKey: plain(spaceKey) });

function owner(ctx: ExtensionContext) {
  const id = ctx.sessionManager.getSessionId();
  if (!id || !ctx.cwd) throw new Error('Bulk update requires a Pi session and project. Nothing sent.');
  return JSON.stringify([ctx.cwd, id]);
}

export function registerBulkPageUpdate(pi: ExtensionAPI, env: NodeJS.ProcessEnv, deps: BulkPageUpdateDependencies, maxPages?: (key: string) => number) {
  if (env[flag] !== 'true' || !readWriteConfig(env).enabled) return;
  const plans = createPreflightStore();
  let applying = false;

  function gate() {
    if (env[flag] !== 'true') throw new Error('Pi bulk update is disabled.');
    return assertWriteEnabled(env);
  }

  async function readRow(id: string, proposedContent: string, signal?: AbortSignal): Promise<BulkUpdateRow> {
    signal?.throwIfAborted();
    gate();
    let current: BulkUpdatePage;
    try { current = await deps.transport.readPage(id, signal); }
    catch { throw new Error(`Could not read page ${id} for review.`); }
    signal?.throwIfAborted();
    if (current?.id !== id || !Number.isSafeInteger(current.version) || current.version < 1
      || typeof current.content !== 'string' || typeof current.title !== 'string' || typeof current.spaceKey !== 'string') {
      throw new Error(`Could not establish the exact target for page ${id}.`);
    }
    const { spaces, limits } = gate();
    assertAllowedSpaces([current], spaces);
    if (Buffer.byteLength(current.content) > limits.maxBodyBytes) throw new Error(`Page ${id} is too large to review.`);
    return { id, title: current.title, spaceKey: current.spaceKey, version: current.version, content: current.content, proposedContent };
  }

  pi.registerTool({
    name: 'confluence_bulk_update_preview', label: 'Preview Confluence bulk update',
    description: 'Read only: preview exact page IDs and proposed storage bodies. Never sends changes.',
    parameters: previewSchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      const { limits } = gate();
      if (!Check(previewSchema, input) || new Set(input.changes.map(change => change.pageId)).size !== input.changes.length) {
        throw new Error('Provide distinct page IDs and proposed storage bodies.');
      }
      if (input.changes.reduce((n, change) => n + Buffer.byteLength(change.content), 0) > limits.maxBodyBytes) {
        throw new Error('Bulk update proposed bodies exceed the byte limit.');
      }
      const binding = owner(ctx);
      const rows = [];
      for (const change of input.changes) {
        const row = await readRow(change.pageId, change.content, signal);
        if (maxPages && input.changes.length > maxPages(row.spaceKey)) throw new Error('Bulk update exceeds maxPages. Nothing sent.');
        rows.push(row);
      }
      // One pending preview keeps old page bodies out of long-lived sessions.
      plans.clear();
      const previewId = plans.issue({ binding, rows });
      const pages = rows.map(pageLabel);
      return {
        content: text(`Nothing sent. Untrusted Confluence page labels:\n${pages.map(page => `${page.spaceKey} #${page.id} ${page.title}`).join('\n')}`),
        details: { previewId, pages },
      };
    },
  });

  async function reviewCurrentRows(ctx: ExtensionContext, binding: string, initial: BulkUpdateRow[], signal?: AbortSignal) {
    const showReview = deps.review ?? (await import('../ui/page-review.js')).showBulkUpdateReview;
    let rows = initial;
    let changedIds: string[] = [];
    for (;;) {
      if (signal?.aborted) return undefined;
      if (binding !== owner(ctx)) throw new Error('This preview belongs to a different Pi session.');
      assertAllowedSpaces(rows, gate().spaces);
      const choice = await showReview(ctx, structuredClone(rows), { signal, changedIds: [...changedIds] });
      if (choice === undefined || signal?.aborted) return undefined;
      if (!Array.isArray(choice)) throw new Error('Review did not return a page selection.');
      if (choice.length === 0) return undefined;
      const ids = new Set(choice);
      const selected = rows.filter(row => ids.has(row.id));
      if (ids.size !== choice.length || selected.length !== ids.size) throw new Error('Review contained pages not in the preview.');
      const freshRows = [];
      changedIds = [];
      for (const row of selected) {
        const fresh = await readRow(row.id, row.proposedContent, signal);
        if (maxPages && selected.length > maxPages(fresh.spaceKey)) throw new Error('Bulk update exceeds maxPages. Nothing sent.');
        if (row.version !== fresh.version || row.content !== fresh.content || row.spaceKey !== fresh.spaceKey || row.title !== fresh.title) {
          changedIds.push(row.id);
        }
        freshRows.push(fresh);
      }
      if (changedIds.length === 0) return selected;
      rows = freshRows;
    }
  }

  pi.registerTool({
    name: 'confluence_bulk_update_apply', label: 'Review Confluence bulk update',
    description: 'Open the Pi review for one preview. Only the exact pages a human approves can be sent.',
    parameters: applySchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      gate();
      if (!Check(applySchema, input)) throw new Error('Supply only the bulk update preview ID.');
      if (!ctx.hasUI || ctx.mode !== 'tui') throw new Error('Bulk update requires a human review in Pi.');
      signal?.throwIfAborted();
      if (applying) throw new Error('A bulk update is already in progress.');
      const { binding, rows } = plans.consume(input.previewId) as { binding: string; rows: BulkUpdateRow[] };
      applying = true;
      try {
        const selected = await reviewCurrentRows(ctx, binding, rows, signal);
        if (!selected) return { content: text('Review cancelled. Nothing sent.'), details: { receipt: [] } };
        const receipt: ReceiptRow[] = selected.map(row => ({ ...pageLabel(row), status: 'not_attempted' }));
        for (const [i, row] of selected.entries()) {
          try {
            if (signal?.aborted || binding !== owner(ctx)) break;
            const { spaces, limits } = gate();
            assertAllowedSpaces([row], spaces);
            if (Buffer.byteLength(row.proposedContent) > limits.maxBodyBytes) break;
          } catch { break; }
          try {
            const status = await deps.transport.updatePage({ ...row });
            receipt[i].status = Object.hasOwn(labels, status) ? status : 'unknown';
          } catch { receipt[i].status = 'unknown'; }
          if (receipt[i].status === 'unknown') {
            receipt[i].verification = 'unconfirmed';
            try {
              if (binding === owner(ctx)) {
                // Stop prevents the next write, not the read-back for the one already sent.
                const observed = await readRow(row.id, row.proposedContent);
                if (observed.version === row.version + 1 && observed.content === row.proposedContent
                  && observed.spaceKey === row.spaceKey && observed.title === row.title) {
                  // Matching state cannot prove which request produced it.
                  receipt[i].verification = 'matches_preview';
                }
              }
            } catch { /* Keep the unknown outcome when the read cannot confirm it. */ }
          }
          if (receipt[i].status !== 'updated' && receipt[i].status !== 'unchanged') break;
        }
        return {
          content: text(`Bulk update receipt (untrusted page labels):\n${receipt.map(row => {
            const checked = row.verification === 'matches_preview' ? ' — read shows the proposed change; request still unknown'
              : row.verification === 'unconfirmed' ? ' — read-only check did not confirm the update' : '';
            return `${labels[row.status]}: ${row.spaceKey} #${row.id} ${row.title}${checked}`;
          }).join('\n')}`),
          details: { receipt },
          isError: receipt.some(row => row.status !== 'updated' && row.status !== 'unchanged'),
        };
      } finally { applying = false; }
    },
  });
}
