# Confluence tools in Pi

The session's registered tools and argument schemas are authoritative. This is the full inventory with all grants and a supported connection, not a promise of access.

| Task | Tools | Selection rule |
|---|---|---|
| Resolve one page | `confluence_info`, `confluence_find` | ID or URL for metadata; title and space for lookup |
| Discover pages | `confluence_spaces`, `confluence_search`, `confluence_children` | Allowed spaces, text or CQL search, or children of a parent |
| Read or export | `confluence_read`, `confluence_export` | Read one body or export to a project directory; recursive export needs bulk read |
| Convert a local file | `confluence_convert` | Give input file, input format and output format; no space grant needed |
| Inspect related data | `confluence_versions`, `confluence_comments`, `confluence_attachments` | Use the owning page ID; download only requested attachments |
| Inspect properties | `confluence_property_list`, `confluence_property_get` | List keys or fetch a known key |
| Create one page | `confluence_create`, `confluence_create_child` | Space key or parent ID, respectively |
| Modify one page | `confluence_update`, `confluence_move`, `confluence_delete` | Change body/title, move within a space, or trash a page |
| Comments | `confluence_comment_create`, `confluence_comment_delete` | Specify the owning page; verify the comment ID before deletion |
| Properties | `confluence_property_set`, `confluence_property_delete` | Verify the page and key |
| Attachments | `confluence_attachment_upload`, `confluence_attachment_delete` | Confirm replacement explicitly; delete by attachment ID |
| Remove one historical version | `confluence_version_delete` | Verify page and version number |
| Create pages | `confluence_bulk_create_preview`, `confluence_bulk_create_apply` | New top-level pages only |
| Update pages | `confluence_bulk_update_preview`, `confluence_bulk_update_apply` | Replace bodies, not titles or parents |
| Trash pages | `confluence_bulk_trash_preview`, `confluence_bulk_trash_apply` | Reviewed pages, child-first |
| Copy a tree | `confluence_copy_tree_preview`, `confluence_copy_tree` | One source tree and destination parent |
| Remove noncurrent versions | `confluence_versions_purge_preview`, `confluence_versions_purge` | Historical versions of one page, not pages |
