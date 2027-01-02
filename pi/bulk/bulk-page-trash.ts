import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type, type Static } from 'typebox';
import { Check } from 'typebox/value';
import { createPreflightStore } from '../lib/preflight-store.js';
import { assertAllowedSpaces, assertWriteEnabled, readWriteConfig } from '../lib/write-authorization.js';

export const MAX_TRASH_PAGES = 50;
const PAGE_ID = /^[1-9][0-9]{0,31}$/;
const flag = 'CONFLUENCE_PI_BULK_TRASH';
const inputSchema = Type.Object({
  pageIds: Type.Array(Type.String({ pattern: PAGE_ID.source }), { minItems: 1, maxItems: MAX_TRASH_PAGES }),
  includeDescendants: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });
const reviewSchema = Type.Object({ previewId: Type.String({ minLength: 1, maxLength: 128 }) }, { additionalProperties: false });
type PreviewInput = Static<typeof inputSchema>;
export interface TrashPage {
  id: string;
  title: string;
  spaceKey: string;
  version: number;
  parentId: string | null;
  childIds: string[];
}
export type TrashCandidate = TrashPage & { requested: boolean };
type TrashLeaf = Omit<TrashPage, 'childIds'>;
type TrashStatus = 'trashed' | 'conflict' | 'unknown' | 'not_attempted';
const trashStatuses: Record<TrashStatus, string> = {
  trashed: 'Trashed', conflict: 'Conflict', unknown: 'Unknown', not_attempted: 'Not attempted',
};
export interface BulkPageTrashDependencies {
  transport: { readPage(id: string, signal?: AbortSignal): Promise<TrashPage> };
  review?(ctx: ExtensionContext, rows: readonly TrashCandidate[], options: {
    signal?: AbortSignal;
    readOnly: boolean;
    changedIds?: readonly string[];
  }): Promise<readonly string[] | undefined>;
  approve?(ctx: ExtensionContext, rows: readonly TrashCandidate[], options: {
    signal?: AbortSignal;
    changedIds: readonly string[];
  }): Promise<{ selectedIds: readonly string[]; typedPhrase: string } | undefined>;
  // After any asynchronous prechecks, revalidate the session and grants before sending.
  dispatch?: {
    trashLeaf(page: TrashLeaf, assertCurrent: () => void, signal?: AbortSignal): Promise<TrashStatus>;
    verifyTrashed(page: TrashLeaf): Promise<boolean>;
  };
}
const plain = (s: string) => s.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ');
const text = (message: string) => [{ type: 'text' as const, text: message }];
const label = (page: TrashCandidate) => ({ id: page.id, title: plain(page.title), spaceKey: plain(page.spaceKey), parentId: page.parentId, requested: page.requested });

function owner(ctx: ExtensionContext) {
  const id = ctx.sessionManager.getSessionId();
  if (!id || !ctx.cwd) throw new Error('Bulk trash requires a Pi session and project. Nothing sent.');
  return JSON.stringify([ctx.cwd, id]);
}

function checkedRows(rows: readonly TrashCandidate[], choice: readonly string[] | undefined) {
  if (choice === undefined) return [];
  if (!Array.isArray(choice)) throw new Error('Review did not return a page selection.');
  const ids = new Set(choice);
  const selected = rows.filter(row => row.requested && ids.has(row.id));
  if (selected.length !== ids.size || ids.size !== choice.length) throw new Error('Review included pages outside the requested scope.');
  if (selected.some(row => row.childIds.some(id => !ids.has(id)))) {
    throw new Error('A checked parent has an unchecked child. Nothing sent.');
  }
  return selected;
}

function childFirst(rows: readonly TrashCandidate[]) {
  const pending = new Map(rows.map(row => [row.id, row]));
  const ordered: TrashCandidate[] = [];
  function visit(id: string) {
    const row = pending.get(id);
    if (!row) return;
    pending.delete(id);
    row.childIds.forEach(visit);
    ordered.push(row);
  }
  rows.forEach(row => visit(row.id));
  return ordered;
}

export function registerBulkPageTrash(pi: ExtensionAPI, env: NodeJS.ProcessEnv, deps: BulkPageTrashDependencies, maxPages?: (key: string) => number) {
  if (env[flag] !== 'true' || !readWriteConfig(env).enabled) return;
  const plans = createPreflightStore();
  let reviewing = false;

  function gate() {
    if (env[flag] !== 'true') throw new Error('Pi bulk trash is disabled.');
    return assertWriteEnabled(env);
  }

  async function snapshot(input: PreviewInput, signal?: AbortSignal) {
    const pages = new Map<string, TrashPage>();
    const active = new Set<string>();
    const requested = new Set(input.pageIds);
    let limit = MAX_TRASH_PAGES;
    async function visit(id: string) {
      signal?.throwIfAborted();
      if (active.has(id)) throw new Error('Cannot establish the descendant tree: cycle detected.');
      if (pages.has(id)) return;
      if (pages.size >= limit) throw new Error('Bulk trash preview exceeds the page limit (maxPages). Nothing sent.');
      gate();
      const p = await deps.transport.readPage(id, signal).catch(() => undefined);
      signal?.throwIfAborted();
      if (p?.id !== id || typeof p.title !== 'string' || typeof p.spaceKey !== 'string'
        || !Number.isSafeInteger(p.version) || p.version < 1
        || (p.parentId !== null && (typeof p.parentId !== 'string' || !PAGE_ID.test(p.parentId)))
        || !Array.isArray(p.childIds) || p.childIds.length > MAX_TRASH_PAGES || new Set(p.childIds).size !== p.childIds.length
        || p.childIds.some(child => typeof child !== 'string' || !PAGE_ID.test(child))) {
        throw new Error(`Cannot establish the descendant scope for page #${id}. Nothing sent.`);
      }
      assertAllowedSpaces([p], gate().spaces);
      if (maxPages) limit = Math.min(limit, maxPages(p.spaceKey));
      if (pages.size >= limit || requested.size > limit) throw new Error('Bulk trash preview exceeds maxPages. Nothing sent.');
      const childIds = [...p.childIds].sort();
      pages.set(id, { id, title: p.title, spaceKey: p.spaceKey, version: p.version, parentId: p.parentId, childIds });
      active.add(id);
      for (const child of childIds) {
        await visit(child);
        if (pages.get(child)?.parentId !== id) throw new Error('Page relationships changed during preview. Nothing sent.');
      }
      active.delete(id);
    }
    for (const id of input.pageIds) await visit(id);
    return Array.from(pages.values(), page => ({ ...page, requested: requested.has(page.id) || input.includeDescendants === true }));
  }

  pi.registerTool({
    name: 'confluence_bulk_trash_preview', label: 'Preview Confluence bulk trash',
    description: 'Read-only list of exact page IDs and their visible descendants. Descendants are not requested unless explicitly included.',
    parameters: inputSchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      gate();
      if (!Check(inputSchema, input) || new Set(input.pageIds).size !== input.pageIds.length) throw new Error('Provide distinct page IDs.');
      const binding = owner(ctx);
      const rows = await snapshot(input, signal);
      plans.clear();
      const previewId = plans.issue({ binding, input, rows });
      const pages = rows.map(label);
      return { content: text(`Nothing sent. Untrusted Confluence page labels:\n${pages.map(p => `${p.requested ? 'Requested' : 'Not requested'}: ${p.spaceKey} #${p.id} ${p.title}${p.parentId ? ` (under #${p.parentId})` : ''}`).join('\n')}`), details: { previewId, pages } };
    },
  });

  const dispatch = deps.dispatch;
  async function approveCurrent(ctx: ExtensionContext, binding: string, input: PreviewInput, rows: TrashCandidate[], signal?: AbortSignal) {
    const approve = deps.approve ?? (await import('../ui/page-review.js')).showGuardedTrashReview;
    let changedIds: string[] = [];
    for (;;) {
      if (signal?.aborted || owner(ctx) !== binding) return [];
      assertAllowedSpaces(rows, gate().spaces);
      const choice = await approve(ctx, structuredClone(rows), { signal, changedIds: [...changedIds] });
      if (!choice || signal?.aborted || owner(ctx) !== binding) return [];
      const selected = checkedRows(rows, choice.selectedIds);
      if (!selected.length) return [];
      if (choice.typedPhrase !== `TRASH ${selected.length}`) throw new Error('Trash confirmation did not match the checked pages. Nothing sent.');
      const current = await snapshot(input, signal);
      const before = new Map(rows.map(row => [row.id, row]));
      const after = new Map(current.map(row => [row.id, row]));
      const changed = (a: TrashCandidate, b?: TrashCandidate) => !b || a.version !== b.version || a.title !== b.title
        || a.spaceKey !== b.spaceKey || a.parentId !== b.parentId || a.childIds.join(',') !== b.childIds.join(',');
      if (!selected.some(row => changed(row, after.get(row.id)))) return childFirst(selected);
      const approvedIds = new Set(selected.map(row => row.id));
      changedIds = current.filter(row => changed(row, before.get(row.id))).map(row => row.id);
      rows = current.map(row => ({ ...row, requested: row.requested && approvedIds.has(row.id) }));
    }
  }

  pi.registerTool({
    name: dispatch ? 'confluence_bulk_trash_apply' : 'confluence_bulk_trash_review',
    label: dispatch ? 'Review and trash Confluence pages one at a time' : 'Review Confluence trash selection (no writes)',
    description: dispatch ? 'One interactive TRASH N approval. Recheck and trash checked pages child-first. Not atomic: hidden or new children may move. Never retry uncertain writes.'
      : 'Open checkbox review for a read-only trash preview. Does not grant permission or send writes.',
    parameters: reviewSchema,
    async execute(_id, input, signal, _onUpdate, ctx) {
      gate();
      if (!Check(reviewSchema, input)) throw new Error('Supply only the bulk trash preview ID.');
      if (!ctx.hasUI || ctx.mode !== 'tui') throw new Error('Trash review requires Pi’s interactive UI.');
      signal?.throwIfAborted();
      if (reviewing) throw new Error('A bulk trash review is already in progress.');
      const { binding, input: request, rows } = plans.consume(input.previewId) as { binding: string; input: PreviewInput; rows: TrashCandidate[] };
      if (owner(ctx) !== binding) throw new Error('This preview belongs to a different Pi session.');
      assertAllowedSpaces(rows, gate().spaces);
      reviewing = true;
      try {
        if (dispatch) {
          const selected = await approveCurrent(ctx, binding, request, rows, signal);
          if (!selected.length) return { content: text('Trash review cancelled. Nothing sent.'), details: { receipt: [] } };
          const receipt: Array<ReturnType<typeof label> & { status: TrashStatus; verification?: 'checked' }> = selected.map(row => ({ ...label(row), status: 'not_attempted' }));
          for (const [i, row] of selected.entries()) {
            const assertCurrent = () => {
              signal?.throwIfAborted();
              if (owner(ctx) !== binding) throw new Error('Pi session changed.');
              assertAllowedSpaces([row], gate().spaces);
            };
            try { assertCurrent(); } catch { break; }
            const leaf = { id: row.id, title: row.title, spaceKey: row.spaceKey, version: row.version, parentId: row.parentId };
            try {
              const status = await dispatch.trashLeaf({ ...leaf }, assertCurrent, signal);
              receipt[i].status = Object.hasOwn(trashStatuses, status) ? status : 'unknown';
            } catch { receipt[i].status = 'unknown'; }
            if (receipt[i].status === 'unknown') {
              try {
                if (owner(ctx) === binding) {
                  assertAllowedSpaces([row], gate().spaces);
                  const confirmed = await dispatch.verifyTrashed({ ...leaf });
                  receipt[i].verification = 'checked';
                  if (confirmed === true) receipt[i].status = 'trashed';
                }
              } catch { /* An inconclusive read cannot resolve the unknown. */ }
            }
            if (receipt[i].status !== 'trashed') break;
          }
          return {
            content: text(`Bulk trash receipt (untrusted page labels):\n${receipt.map(row => `${trashStatuses[row.status]}: ${row.spaceKey} #${row.id} ${row.title}${row.verification ? ' (read-only check)' : ''}`).join('\n')}`),
            details: { receipt },
            isError: receipt.some(row => row.status !== 'trashed'),
          };
        }
        const review = deps.review ?? (async (context, candidates, options) =>
          (await import('../ui/page-review.js')).showTrashReview(context, candidates, options.signal, options));
        const choice = await review(ctx, structuredClone(rows), { signal, readOnly: true });
        const selectedIds = signal?.aborted || owner(ctx) !== binding ? [] : checkedRows(rows, choice).map(row => row.id);
        return { content: text(`Reviewed selection: ${selectedIds.length} pages. Nothing sent; no trash dispatch is available.`), details: { selectedIds } };
      } finally { reviewing = false; }
    },
  });
}
