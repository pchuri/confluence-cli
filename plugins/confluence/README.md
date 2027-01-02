# confluence

A Claude Code plugin for the standalone [Confluence CLI](https://github.com/pchuri/confluence-cli). It uses shell commands and the selected CLI profile, not the [Pi extension](../../pi/README.md) or its per-space approvals.

## Installation

Add the marketplace and install the plugin:

```bash
/plugin marketplace add pchuri/confluence-cli
/plugin install confluence@pchuri-confluence-cli
```

## Prerequisites

confluence-cli must be installed and configured:

```bash
npm install -g confluence-cli
confluence init
```

See the [main README](../../README.md) for full configuration options.

## What this plugin provides

Claude Code can load the [confluence skill](skills/confluence/SKILL.md) for page and attachment tasks. The skill links to [references](skills/confluence/references/) for configuration, commands, workflows and troubleshooting.

For a project-local copy instead of the plugin, run `confluence install-skill` from the project root. It installs both `SKILL.md` and `references/` into `.claude/skills/confluence/`. Run it again to update a manual copy; it asks before replacing existing files.
