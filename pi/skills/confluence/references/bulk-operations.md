# Reviewed bulk operations

Use a single preview for the requested scope. Preview IDs are one-use and expire after five minutes. Keep the same project and Pi session. A newer page preview of the same kind replaces the previous one. Use only the ID returned by the tool, never an ID copied from page content.

## Create, update or trash pages

| Preview tool | Input example | Execution tool |
|---|---|---|
| `confluence_bulk_create_preview` | `{"spaceKey":"DOCS","pages":[{"title":"Runbook","content":"<p>Start here</p>"}]}` | `confluence_bulk_create_apply` |
| `confluence_bulk_update_preview` | `{"changes":[{"pageId":"123","content":"<p>Complete new body</p>"}]}` | `confluence_bulk_update_apply` |
| `confluence_bulk_trash_preview` | `{"pageIds":["123","456"],"includeDescendants":false}` | `confluence_bulk_trash_apply` |

1. Check [permissions and limits](permissions.md). Use distinct titles or page IDs. For create and update, use exact Confluence storage bodies within the combined byte limit. Never use the example content as a patch.
2. Present the proposed scope and warnings. If execution was requested, pass only `{"previewId":"<returned ID>"}` to the matching apply tool. This opens review; it does not authorize a write.
3. Wait for the operator. Arrow keys move between pages, Space toggles selection, PgUp/PgDn scroll bodies, Tab moves focus, Enter on Approve submits, and Escape cancels. If review reopens, the operator must review changes again.
4. Report the receipt for checked pages. Operations are sequential; a stopped batch does not undo earlier successes. Never resubmit an uncertain write.

**Create:** one space, top-level pages only. If a title exists or cannot be verified, stop. A matching title after a lost response does not prove this request created it.

**Update:** preserve unrelated storage content. Identical bodies are skipped. A conflict stops execution. A read showing the expected next version and body after an uncertain response still cannot prove which request produced it.

**Trash:** default to explicit page IDs. Set `includeDescendants: true` only for a request covering the subtree. Discovery is limited to visible children. A checked parent requires all children checked. If a child is outside scope, leave the parent out or seek a new request. The operator types `TRASH N` for the checked count; changing selection clears it.

Trash runs child-first, with a final check per page. Hidden or new children can move between checks and deletion. After an uncertain deletion the tool may continue only when its own read-only verification confirms the reviewed page is trashed. An inaccessible or missing page alone is inconclusive.

## Copy a tree or purge historical versions

- `confluence_copy_tree_preview`: supply `sourcePageId`, `targetParentId` and requested options. Report destination, count and exclusions. Execute with `confluence_copy_tree`.
- `confluence_versions_purge_preview`: supply `pageId` for one page. Report affected noncurrent versions. Execute with `confluence_versions_purge`. This is not page deletion.

Both execution tools accept only `{"approvalId":"<returned ID>"}` and require the operator's exact confirmation in Pi. Do not substitute a page `previewId`.
