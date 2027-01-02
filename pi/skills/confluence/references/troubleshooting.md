# When a Confluence tool cannot proceed

| Symptom | Next step |
|---|---|
| No Confluence tools | Ask the operator to check the installed package and extension diagnostics and run `/reload`. A skill alone does not register tools. |
| Reads work, writes missing or denied | Check the intended space and [grants](permissions.md). Registration is not authorization. Ask the operator to check the profile, read-only settings and connection without sharing credentials. |
| No interactive review | Writes require Pi's interactive terminal. Stop in print, JSON or headless mode. Do not simulate input. |
| HTTP 400 on scoped search | Check the CQL expression, not just the space. For a known title and authorized space use `confluence_find`; this cannot establish a complete listing. |
| Missing, truncated or inaccessible data | Report what was verified and what was not. A 403 or 404 does not prove absence. Do not mutate based on incomplete data. |
| Too many pages or bytes | Explain the limit. Ask the user to narrow the intended scope rather than splitting it automatically. |
| Preview ID unavailable | Stop. Do not guess it, reuse an older ID or substitute individual operations. |
| Stale, consumed or expired preview | Discard it. If the user still wants the operation, preview the current scope again and require fresh approval. |
| Conflict, connection loss or unknown result | Report the receipt, including pages not attempted. Reconcile only with permitted reads. Never assume rollback or retry a write automatically. |
