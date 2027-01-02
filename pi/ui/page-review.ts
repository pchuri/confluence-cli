import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Input, matchesKey, truncateToWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import { createPageReview } from './review-state.js';
type BulkCreateRow = { id: string; title: string; spaceKey: string; proposedContent: string };
type BulkUpdateRow = BulkCreateRow & { version: number; content: string };

type TrashReviewRow = Parameters<typeof createPageReview>[0][number];
const plain = (text: string) => text.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ');

/** Return the operator's selection, without sending or authorizing a Confluence write. */
export async function showTrashReview(ctx: ExtensionContext, rows: readonly TrashReviewRow[], signal?: AbortSignal, options?: { readOnly?: boolean; changedIds?: readonly string[] }) {
  return (await showPageReview(ctx, rows, signal, undefined, options))?.selectedIds;
}

export function showGuardedTrashReview(ctx: ExtensionContext, rows: readonly TrashReviewRow[], options: {
  signal?: AbortSignal;
  changedIds: readonly string[];
}) {
  return showPageReview(ctx, rows, options.signal, undefined, options);
}

export async function showBulkCreateReview(ctx: ExtensionContext, rows: readonly BulkCreateRow[], signal?: AbortSignal) {
  const candidates = rows.map(row => ({ ...row, parentId: null, requested: true }));
  return (await showPageReview(ctx, candidates, signal, { action: 'create', rows }))?.selectedIds;
}

export async function showBulkUpdateReview(ctx: ExtensionContext, rows: readonly BulkUpdateRow[], options: {
  signal?: AbortSignal;
  changedIds: readonly string[];
}) {
  const candidates = rows.map(row => ({ ...row, parentId: null, requested: true }));
  return (await showPageReview(ctx, candidates, options.signal, { action: 'update', rows, changedIds: new Set(options.changedIds) }))?.selectedIds;
}

async function showPageReview(ctx: ExtensionContext, rows: readonly TrashReviewRow[], signal?: AbortSignal, bodies?: {
  action: 'create' | 'update';
  rows: readonly (BulkCreateRow | BulkUpdateRow)[];
  changedIds?: ReadonlySet<string>;
}, options?: { readOnly?: boolean; changedIds?: readonly string[] }) {
  if (ctx.mode !== 'tui' || signal?.aborted || rows.length === 0) return undefined;
  const action = bodies?.action ?? 'trash';
  const needsPhrase = !bodies && !options?.readOnly;
  const changed = bodies?.changedIds ?? new Set(options?.changedIds);
  const review = createPageReview(rows, needsPhrase);
  const ids = review.view().rows.map(row => row.id);
  const focusStops = needsPhrase ? ['pages', 'confirmation', 'approve'] as const : ['pages', 'approve'] as const;

  return ctx.ui.custom<{ selectedIds: string[]; typedPhrase: string } | undefined>((tui, theme, keys, done) => {
    let cursor = 0;
    let scroll = 0;
    let stop = 0;
    let input = new Input();
    let detailScroll = 0;
    let detailMax = 0;
    let diff: { id: string; width: number; lines: string[] } | undefined;
    const cancel = () => done(undefined);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) queueMicrotask(cancel);

    const component = {
      focused: false,
      dispose() { signal?.removeEventListener('abort', cancel); },
      invalidate() { input.invalidate(); },
      handleInput(data: string) {
        const key = (name: Parameters<typeof matchesKey>[1]) => matchesKey(data, name);
        const focus = focusStops[stop];
        if (signal?.aborted || keys.matches(data, 'tui.select.cancel') || key('escape') || key('ctrl+c')) {
          cancel();
          return;
        }
        if (key('tab') || key('shift+tab')) {
          stop = (stop + (key('tab') ? 1 : focusStops.length - 1)) % focusStops.length;
        } else if (key('up') || key('down')) {
          cursor = Math.max(0, Math.min(ids.length - 1, cursor + (key('down') ? 1 : -1)));
          detailScroll = 0;
          stop = 0;
        } else if (bodies && (key('pageUp') || key('pageDown'))) {
          detailScroll = Math.max(0, Math.min(detailMax, detailScroll + (key('pageDown') ? 1 : -1)));
        } else if (focus === 'pages' && key('space')) {
          if (review.toggle(ids[cursor])) input = new Input();
        } else if (key('enter') || keys.matches(data, 'tui.select.confirm')) {
          const selected = focus === 'approve' ? review.approve() : undefined;
          if (selected) { done({ selectedIds: selected, typedPhrase: input.getValue() }); return; }
        } else if (focus === 'confirmation') {
          input.handleInput(data);
          review.setConfirmation(input.getValue());
        }
        tui.requestRender();
      },
      render(width: number): string[] {
        const { rows: visible, selectedCount, blocked, phrase, canApprove } = review.view();
        const warning = needsPhrase ? wrapTextWithAnsi('Not atomic. Pages may change after checks. Confluence may move hidden or new children. Earlier pages stay trashed if the batch stops.', width) : [];
        const window = Math.max(1, Math.min(bodies ? 5 : 10, tui.terminal.rows - 12 - warning.length));
        scroll = Math.max(0, Math.min(scroll, cursor), cursor - window + 1);
        const focus = focusStops[stop];
        const marker = (active: boolean) => active && this.focused ? '> ' : '  ';
        input.focused = focus === 'confirmation' && this.focused;
        const label = (id: string) => `${plain(id)} ${plain(visible.find(row => row.id === id)?.title ?? '')}`;
        const wrap = (text: string) => wrapTextWithAnsi(text, width);
        const page = bodies?.rows[cursor];
        const rowLabel = (id: string) => action === 'create' ? `New ${id}` : `#${plain(id)}`;
        const diffWindow = Math.max(1, Math.min(6, tui.terminal.rows - window - 10));
        if (page && (diff?.id !== page.id || diff.width !== width)) {
          // Keep whitespace changes reviewable, without passing terminal controls through.
          const bodyLines = (body: string, prefix: string) => body.split('\n').flatMap(line => {
            const escaped = JSON.stringify(line).replace(/[\p{Cc}\p{Cf}]/gu, c => `\\u{${c.codePointAt(0)!.toString(16)}}`);
            return wrap(`${prefix} ${escaped}`);
          });
          diff = { id: page.id, width, lines: [
            ...('version' in page
              ? [...wrap(`Before (version ${page.version})`), ...bodyLines(page.content, '-'), ...wrap('After (proposed)')]
              : [...wrap(`New top-level page: ${plain(page.title)}`), ...wrap('Proposed storage body')]),
            ...bodyLines(page.proposedContent, '+'),
          ] };
        }
        const diffLines = diff?.lines ?? [];
        detailMax = Math.max(0, diffLines.length - diffWindow);
        detailScroll = Math.min(detailMax, detailScroll);
        return [
          theme.fg('accent', `PI REVIEW / ${action.toUpperCase()}`),
          ...(options?.readOnly ? wrap('Selection only. This review cannot send trash requests.') : []),
          ...(changed.size ? wrap('Review reopened: pages marked [changed] differ from the last review. Nothing sent.') : []),
          `${selectedCount} ${selectedCount === 1 ? 'page' : 'pages'} checked · Nothing sent · Rows ${scroll + 1}–${Math.min(visible.length, scroll + window)}/${visible.length}`,
          ...visible.slice(scroll, scroll + window).map((row, i) =>
            `${marker(focus === 'pages' && i + scroll === cursor)}[${row.checked ? 'x' : ' '}] ${plain(row.spaceKey)} ${rowLabel(row.id)}`
            + (row.parentId ? ` (under #${plain(row.parentId)})` : '')
            + (changed.has(row.id) ? ' [changed]' : '') + (row.requested ? ' ' : ' (not requested) ') + plain(row.title),
          ),
          ...(blocked ? wrap(`Cannot trash ${label(blocked.parentId)} without also trashing ${label(blocked.childId)}. Uncheck the parent or include the child if requested.`) : []),
          ...(page ? [...wrap(`${rowLabel(page.id)} · Change lines ${detailScroll + 1}–${Math.min(diffLines.length, detailScroll + diffWindow)}/${diffLines.length}`),
            ...diffLines.slice(detailScroll, detailScroll + diffWindow)] : []),
          ...warning.map(line => theme.fg('warning', line)),
          ...(!selectedCount ? ['Select at least one page.'] : needsPhrase ? wrap(`${marker(focus === 'confirmation')}Type ${phrase} to confirm the checked pages:`) : []),
          ...(needsPhrase && selectedCount && width > 2 ? input.render(width) : []),
          `${marker(focus === 'approve')}[${options?.readOnly ? 'Confirm selection' : `Approve ${action}`}]${canApprove ? '' : ' (locked)'}`,
          ...wrap('↑↓ Move · Space Check/uncheck · Tab Move focus · Enter Approve · Esc Cancel' + (bodies ? ' · PgUp/PgDn Read change' : '')),
        ].map(line => truncateToWidth(line, width));
      },
    };
    return component;
  }, { blocked: { kind: 'permission', message: `Review Confluence ${action}` } });
}
