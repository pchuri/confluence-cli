# Confluence for Pi

Pi loads the typed Confluence tools and [their skill](skills/confluence/SKILL.md) from the same npm package as the standalone CLI. Both use the CLI configuration file. Only Pi enforces `pi.spaces` and interactive review.

## Install and verify

1. Run `pi install npm:confluence-cli` for the published version. To test a checkout instead, run `npm ci` in its root, then `pi install /absolute/path/to/confluence-cli`.
2. For project-only registration, use `pi install --local /absolute/path/to/confluence-cli` from the trusted project instead. Register only one source. The root [package.json](../package.json) points Pi to `pi/extensions/confluence-cli.ts` and `pi/skills/`. The `pi/` directory is not a separate package. `.pi/` is for local settings and development resources.
3. Check `pi list`, then use `/reload` in an open session. Ask Pi to list its registered `confluence_*` tools **without calling them**. Expect 13 read/local tools by default, up to [35 tools](skills/confluence/references/capabilities.md) with all grants and a supported connection.
4. Follow the [shared profile example](../README.md#pi-coding-agent-protected-confluence-tools). Add grants only to the intended profile, then `/reload`. See [permissions](skills/confluence/references/permissions.md) and [troubleshooting](skills/confluence/references/troubleshooting.md).

## Review writes

Only the operator can approve in interactive Pi. For [batch operations](skills/confluence/references/bulk-operations.md), check the preview before execution. In page review, use arrows to navigate, Space to toggle, Tab to change focus, Enter on Approve to submit, or Escape to cancel. Trash also requires `TRASH N` for the checked count.

Page batches run sequentially. Successful changes are not rolled back. Hidden or newly added children can move during trash. Check the receipt and never automatically repeat an uncertain write.

## Development

- `extensions/` registers tools. `lib/` checks permissions, prepares and runs approved CLI operations, and stores one-use previews.
- `bulk/` coordinates page operations, `transport/` handles Data Center REST v1, and `ui/` owns keyboard review and selection state.
- The shared CLI engine and copy-plan fingerprint stay outside Pi in `bin/` and `lib/`. The [standalone skill](../plugins/confluence/skills/confluence/SKILL.md) is for shell agents, not a fallback for missing tools.

From the package root, run `npm test -- --runInBand tests/pi` and `node tests/pi/install-registration-smoke.js` (requires Pi on `PATH`). The smoke test uses temporary Pi settings and checks registration without contacting Confluence.
