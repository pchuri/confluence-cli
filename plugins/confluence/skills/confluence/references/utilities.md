# CLI utilities

### `api <endpoint>`

Make an authenticated request to a Confluence REST endpoint that the CLI does not wrap directly.

```sh
confluence api <endpoint> [-X <method>] [-f <key=value>] [-H <key:value>] [--input <file>] [--jq <expression>] [-i] [--silent]
```

Endpoint resolution:
- Relative paths use the configured `apiPath`.
- Absolute paths starting with `/` bypass `apiPath` and resolve against the configured host.
- Full `http://` or `https://` URLs are allowed only when they are same-origin with the configured host; cross-origin URLs and `http://` downgrades from an `https` profile are refused before credentials are sent.

```sh
confluence api content/123456789/label
confluence api /wiki/api/v2/pages -f spaceKey=DEV -f limit=10 -X GET
confluence api content/123456789/label --jq '.results[].name'
```

Read-only profiles block write methods (`POST`, `PUT`, `PATCH`, `DELETE`) while allowing `GET` and `HEAD`.

---

### `stats`

Show local usage statistics.

```sh
confluence stats
```

---

### `convert`

Convert between content formats locally without a Confluence server connection.

```sh
confluence convert [--input-file <path>] [--output-file <path>] --input-format <format> --output-format <format>
```

| Option | Default | Description |
|---|---|---|
| `--input-file`, `-i` | stdin | Input file path |
| `--output-file`, `-o` | stdout | Output file path |
| `--input-format` | — | Input format: `markdown`, `storage`, `html` (required) |
| `--output-format` | — | Output format: `markdown`, `storage`, `html`, `text` (required) |

Supported conversions: markdown→storage, markdown→html, markdown→text, html→storage, html→text, html→markdown, storage→markdown, storage→html, storage→text.

```sh
# Markdown to Confluence storage format
confluence convert -i doc.md -o doc.xml --input-format markdown --output-format storage

# Pipe via stdin/stdout
echo "# Hello" | confluence convert --input-format markdown --output-format storage

# Storage format back to markdown
confluence convert -i page.xml --input-format storage --output-format markdown
```

---

### `install-skill`

Copy the Claude Code skill documentation into your project's `.claude/skills/` directory so Claude Code can learn confluence-cli automatically.

```sh
confluence install-skill [--dest <directory>] [--yes]
```

| Option | Default | Description |
|---|---|---|
| `--dest` | `./.claude/skills/confluence` | Target directory |
| `--yes` | false | Skip overwrite confirmation |

```sh
confluence install-skill
```
