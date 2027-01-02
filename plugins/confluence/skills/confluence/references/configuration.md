# Installation and profiles

The operator can install with `npm install -g confluence-cli` and run `confluence init` interactively. Use `confluence init --keychain` on macOS to keep the token out of the profile file. Never pass credentials on a command line: arguments may be recorded in history and visible to other processes.

## Select a connection

- With both `CONFLUENCE_DOMAIN` and `CONFLUENCE_API_TOKEN` configured, direct environment configuration takes precedence over profiles. Check the intended target without printing secrets.
- Otherwise selection is `--profile <name>` → `CONFLUENCE_PROFILE` → `activeProfile` → `default`. Prefer per-command selection. `confluence profile list` shows profiles and read-only badges.
- Default configuration: `~/.config/confluence-cli/config.json`. `CONFLUENCE_CONFIG_DIR`, XDG settings or an existing legacy `~/.confluence-cli/` may change the location.
- For basic or bearer profiles without a stored token the CLI can use macOS Keychain, then a matching `.netrc` entry. `CONFLUENCE_KEYCHAIN=off` disables Keychain lookup; `NETRC` overrides the netrc path.
- `confluence profile add <name>` accepts `init` options including `--read-only`. `profile use <name>` changes the active profile. `profile remove <name>` requires confirmation and cannot remove the only profile. Change configuration only at the operator's request.

## Instance settings

| Instance | Domain and API path | Authentication |
|---|---|---|
| Cloud | Site hostname and `/wiki/rest/api` | Basic, email and API token |
| Cloud with scoped token | `api.atlassian.com` and `/ex/confluence/<cloud-id>/wiki/rest/api` | Basic, email and scoped token |
| Server or Data Center | Instance hostname and `/rest/api`, prefixed with the site context path if needed | Bearer personal access token |

For Cloud with a custom domain, `forceCloud: true` or `CONFLUENCE_FORCE_CLOUD=true` selects Cloud link rendering. The site exposes its Cloud ID at `https://<site>/_edge/tenant_info`.

For CI, the operator can inject `CONFLUENCE_DOMAIN`, `CONFLUENCE_API_PATH`, `CONFLUENCE_AUTH_TYPE`, `CONFLUENCE_EMAIL` (basic only) and `CONFLUENCE_API_TOKEN` through a secret manager. `CONFLUENCE_READ_ONLY` accepts `1`, `true`, `yes` or `on` to block writes and `0`, `false`, `no` or `off` to override a read-only profile (case-insensitive). Other values are ignored. Respect a read-only profile; ask the operator about missing permissions instead of changing them.

`CONFLUENCE_LINK_STYLE` selects `smart`, `plain`, `auto` or legacy `wiki` links. `CONFLUENCE_PLANTUML_FORMAT` selects `plantuml` or `plantumlcloud`.

## Cloud token scopes

Request only the scopes the task needs. Common classic scopes:

- Read: `read:confluence-content.all`, `read:confluence-content.summary`, `read:confluence-space.summary`, `search:confluence`.
- Write: `write:confluence-content`, `write:confluence-file`, `write:confluence-space` as applicable.
- Attachment download: `readonly:content.attachment:confluence`.
- Folder listing with `children --type folders` or `all` additionally needs the granular `read:hierarchical-content:confluence` scope.
