# Permissions

The operator manages the selected CLI profile in `~/.config/confluence-cli/config.json` by default. `CONFLUENCE_PROFILE` overrides `activeProfile`, then `default` is used. Ask for the intended profile and space, not the config file or secrets.

Writes require `CONFLUENCE_PI_WRITES=true` and a non-empty `CONFLUENCE_PI_WRITE_SPACES` allowlist. Read-only mode blocks execution. The operator must approve each write in interactive Pi.
