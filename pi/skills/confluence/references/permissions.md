# Space permissions

The operator manages the selected CLI profile in `~/.config/confluence-cli/config.json` by default. `CONFLUENCE_PROFILE` overrides `activeProfile`, then `default` is used. Ask for the intended profile and space, not the config file or secrets.

Under `profiles.<name>.pi.spaces`, keys are uppercase space keys, not names or wildcards. With this block present, unlisted spaces and omitted grants are denied. Only JSON `true` grants an action.

| Grant | Scope |
|---|---|
| `singleRead` | One page, title lookup, metadata, related data or nonrecursive export |
| `bulkRead` | Search, children or recursive export |
| `singleWrite` | One protected write, including single-page deletion |
| `bulkWrite` | Replace bodies, copy a tree or purge historical versions |

Grants are independent. Writes require explicit `readOnly: false`; `pi.writes: false` or `CONFLUENCE_READ_ONLY=true` blocks execution. A write preflight may inspect its targets without granting independent reads. The server can still deny access.

`maxPages` defaults to 10 per space (integer 1–50). Invalid limits disable bulk access there. Use the strictest applicable limit including descendants. Bulk updates allow at most 10 pages. Search limits apply per results page. Version purge counts one page, not one page per version.

Bulk page updates require an HTTPS Data Center REST v1 bearer connection. Do not combine scoped profiles with separate connection or Pi write/bulk environment overrides. Without `pi.spaces`, reads use server visibility and legacy environment opt-ins may apply. Have the operator run `/reload` after settings change and start a new preview.
