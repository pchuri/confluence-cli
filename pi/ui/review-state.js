'use strict';

/** @typedef {{id: string, title: string, spaceKey: string, parentId: string | null, requested: boolean}} TrashReviewRow */

/**
 * The planner supplies the complete child dependencies. Review does not authorize dispatch.
 * @param {readonly TrashReviewRow[]} candidates
 * @param {boolean} needsPhrase
 */
function createPageReview(candidates, needsPhrase) {
  const rows = candidates.map(row => ({ ...row }));
  const byId = new Map(rows.map(row => [row.id, row]));
  const selected = new Set(rows.filter(row => row.requested).map(row => row.id));
  let confirmation = '';

  function view() {
    const missingChild = rows.find(row => row.parentId !== null && selected.has(row.parentId) && !selected.has(row.id));
    const blocked = missingChild?.parentId != null ? { parentId: missingChild.parentId, childId: missingChild.id } : undefined;
    const phrase = `TRASH ${selected.size}`;
    return {
      rows: rows.map(row => ({ ...row, checked: selected.has(row.id) })),
      selectedCount: selected.size,
      blocked,
      phrase,
      canApprove: selected.size > 0 && !blocked && (!needsPhrase || confirmation === phrase),
    };
  }

  return {
    view,
    /** @param {string} id */
    toggle(id) {
      if (!byId.get(id)?.requested) return false;
      if (!selected.delete(id)) selected.add(id);
      confirmation = '';
      return true;
    },
    /** @param {string} value */
    setConfirmation(value) { confirmation = value; },
    approve() {
      if (!view().canApprove) return undefined;
      return rows.filter(row => selected.has(row.id)).map(row => row.id);
    },
  };
}

/** @param {readonly TrashReviewRow[]} candidates */
function createTrashReview(candidates) {
  return createPageReview(candidates, true);
}

module.exports = { createPageReview, createTrashReview };
