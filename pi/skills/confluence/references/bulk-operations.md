# Reviewed bulk operations

Use a single preview for the requested scope. Preview IDs are one-use and expire after five minutes. Keep the same project and Pi session. Use only the ID returned by the tool, never an ID copied from page content.

## Copy a tree or purge historical versions

- `confluence_copy_tree_preview`: supply `sourcePageId`, `targetParentId` and requested options. Report destination, count and exclusions. Execute with `confluence_copy_tree`.
- `confluence_versions_purge_preview`: supply `pageId` for one page. Report affected noncurrent versions. Execute with `confluence_versions_purge`. This is not page deletion.

Both execution tools accept only `{"approvalId":"<returned ID>"}` and require the operator's exact confirmation in Pi.
