# Pages, trees and formats

## Page ID Resolution

Most commands accept `<pageId>` — a numeric ID or any of the supported URL formats below.

**Supported formats:**

| Format | Example |
|---|---|
| Numeric ID | `123456789` |
| `?pageId=` URL | `https://company.atlassian.net/wiki/viewpage.action?pageId=123456789` |
| Pretty `/pages/<id>` URL | `https://company.atlassian.net/wiki/spaces/SPACE/pages/123456789/Page+Title` |
| Display `/display/<space>/<title>` URL | `https://company.atlassian.net/wiki/display/SPACE/Page+Title` |

```sh
confluence read 123456789
confluence read "https://company.atlassian.net/wiki/viewpage.action?pageId=123456789"
confluence read "https://company.atlassian.net/wiki/spaces/MYSPACE/pages/123456789/My+Page"
```

> **Note:** Display-style URLs (`/display/<space>/<title>`) perform a title-based lookup, so the page title in the URL must match exactly. When possible, prefer numeric IDs or `/pages/<id>` URLs for reliability.

## Content Formats

| Format | Notes |
|---|---|
| `markdown` | Recommended for agent-generated content. Automatically converted by the CLI. |
| `storage` | Confluence XML storage format (default for create/update). Use for programmatic round-trips. |
| `html` | Raw HTML. |
| `text` | Plain text — for read/export output only, not for creation. |

---

### `read <pageId>`

Read page content. Outputs to stdout.

```sh
confluence read <pageId> [--format html|text|storage|markdown] [--front-matter <keys>]
```

| Option | Default | Description |
|---|---|---|
| `--format` | `text` | Output format: `html`, `text`, `storage`, or `markdown` |
| `--front-matter` | — | Comma-separated content property keys to prepend as YAML front matter (`--format markdown` only). Missing keys are omitted. |

```sh
confluence read 123456789
confluence read 123456789 --format storage
confluence read 123456789 --format markdown
confluence read 123456789 --format markdown --front-matter content-appearance-published
```

Markdown output resolves accessible Confluence page links, including links to pages in the same space, to absolute URLs while preserving custom link text and inline formatting.

Requires content with a storage body. Folders and other bodyless content return `Page <id> has no readable body (it may be a folder or an unsupported content type).`; use `confluence info <id>` to inspect their metadata.

---

### `info <pageId>`

Get page metadata. Use `--json` for machine-readable output.

```sh
confluence info <pageId> [--format text|json]
```

```sh
confluence info 123456789
confluence --json info 123456789
```

Works for folders and other bodyless content because it only reads metadata.

---

### `find <title>`

Find a page by exact title. Returns the first match; specify the space and verify the ID.

```sh
confluence find <title> [--space <spaceKey>]
```

| Option | Description |
|---|---|
| `--space` | Restrict search to a specific space key |

```sh
confluence find "Architecture Overview"
confluence find "API Reference" --space MYSPACE
```

---

### `search <query>`

Search pages using a keyword or CQL expression.

```sh
confluence search <query> [--limit <number>] [--start <index>] [--cql]
```

| Option | Default | Description |
|---|---|---|
| `--limit` | `10` | Maximum number of results |
| `--cql` | false | Pass query as raw CQL instead of text search |

```sh
confluence search "deployment pipeline"
confluence search --cql 'siteSearch ~ "deployment pipeline" and space = "MYSPACE"' --limit 50
```

---

### `spaces`

List accessible Confluence spaces (key and name).

```sh
confluence spaces
```

---

### `children <pageId>`

List child pages and Confluence Cloud folders of a page.

```sh
confluence children <pageId> [--recursive] [--max-depth <number>] [--type pages|folders|all] [--format list|tree] [--json] [--show-id] [--show-url]
```

| Option | Default | Description |
|---|---|---|
| `--recursive` | false | Recurse through descendant pages; folders remain limited to direct children |
| `--max-depth` | `10` | Maximum page recursion depth |
| `--type` | `pages` | Content type to list: `pages`, `folders`, or `all` (folders are Confluence Cloud only) |
| `--format` | `list` | Human-readable output format: `list` or `tree` |
| `--json` | false | Emit structured JSON |
| `--show-id` | false | Show child IDs |
| `--show-url` | false | Show available child URLs |

```sh
confluence children 123456789
confluence children 123456789 --recursive --json
confluence children 123456789 --recursive --format tree --show-id
confluence children 123456789 --type all
```

The default `pages` mode preserves the existing output. In `folders` and `all` modes, list output tags every item as `[page]` or `[folder]`, and tree output uses distinct page and folder icons. On Server/Data Center, folder modes warn instead of failing; `folders` produces an empty result, while `all` still lists pages.

---

### `create <title> <spaceKey>`

Create a new top-level page or folder in a space.

```sh
confluence create <title> <spaceKey> [--content <string>] [--file <path>] [--format storage|html|markdown] [--type page|folder]
```

| Option | Default | Description |
|---|---|---|
| `--content` | — | Inline content string |
| `--file` | — | Path to content file |
| `--format` | `storage` | Content format |
| `--type` | `page` | Content type — `page` (default) or `folder`. Folders have no body. |
| `--front-matter` | off | Strip YAML front matter from the body and apply its `properties` map as content properties after saving (`--format markdown` only). See [Front matter properties](#front-matter-properties). |

Either `--content` or `--file` is required for pages. Folders take no content — passing `--content` or `--file` with `--type folder` is rejected.

```sh
confluence create "Project Overview" MYSPACE --content "# Hello" --format markdown
confluence create "Release Notes" MYSPACE --file ./notes.md --format markdown
confluence create "Engineering Docs" MYSPACE --type folder
```

Outputs the new page (or folder) ID and URL on success.

---

### `create-child <title> <parentId>`

Create a child page or folder under an existing page. Inherits the parent's space automatically.

```sh
confluence create-child <title> <parentId> [--content <string>] [--file <path>] [--format storage|html|markdown] [--type page|folder]
```

Options are identical to `create`. Either `--content` or `--file` is required for pages; folders take no content.

```sh
confluence create-child "Chapter 1" 123456789 --content "Content here" --format markdown
confluence create-child "API Guide" 123456789 --file ./api.md --format markdown
confluence create-child "Sub-folder" 123456789 --type folder
```

---

### `update <pageId>`

Update an existing page's title and/or content. At least one of `--title`, `--content`, or `--file` is required.

```sh
confluence update <pageId> [--title <title>] [--content <string>] [--file <path>] [--format storage|html|markdown]
```

| Option | Default | Description |
|---|---|---|
| `--title` | — | New title |
| `--content` | — | Inline content string |
| `--file` | — | Path to content file |
| `--format` | `storage` | Content format |
| `--front-matter` | off | Strip YAML front matter from the body and apply its `properties` map as content properties after saving (`--format markdown` only). |

```sh
confluence update 123456789 --title "New Title"
confluence update 123456789 --file ./updated.md --format markdown
confluence update 123456789 --file ./page.md --format markdown --front-matter
confluence update 123456789 --title "New Title" --file ./updated.xml --format storage
```

Title-only updates reuse the target's existing storage body. Folders and other bodyless content cannot be updated this way and return `Page <id> has no readable body (it may be a folder or an unsupported content type).`.

#### Front matter properties

With `--front-matter`, `create`, `create-child`, and `update` read content properties from YAML front matter:

```markdown
---
properties:
  content-appearance-published: full-width
---
```

- Without the flag, a leading `---` is treated as Markdown (a thematic break).
- Only `properties` is used; other top-level keys are ignored (with a warning if `properties` is missing). Unlisted properties are left untouched; matching values are not rewritten. Not allowed with `--type folder`.
- On Cloud, set `content-appearance-draft` alongside `content-appearance-published` so page width survives the next browser edit.
- Invalid front matter fails before anything is uploaded.
- The body is saved first. If a property then fails, the command exits 1 and names the failed keys; with `--json`, stdout has `properties: { applied, unchanged, failed }` and stderr has a `PARTIAL_FAILURE` error. Re-running `update` is safe; after a `create`/`create-child` partial failure, run the `update ... --front-matter` command the error suggests instead of re-running `create`.

---

### `move <pageId_or_url> <newParentId_or_url>`

Move a page to a new parent. Both pages must be in the same space.

```sh
confluence move <pageId_or_url> <newParentId_or_url> [--title <newTitle>]
```

| Option | Description |
|---|---|
| `--title` | Rename the page during the move |

```sh
confluence move 123456789 987654321
confluence move 123456789 987654321 --title "Renamed After Move"
```

---

### `delete <pageIdOrUrl>`

Delete (trash) a page by ID or URL.

```sh
confluence delete <pageIdOrUrl> [--yes]
```

| Option | Description |
|---|---|
| `--yes` | Skip confirmation prompt (required for non-interactive/agent use) |

```sh
confluence delete 123456789 --yes
```

---

### `edit <pageId>`

Fetch a page's raw storage-format content for editing locally.

```sh
confluence edit <pageId> [--output <file>]
```

| Option | Description |
|---|---|
| `--output` | Save content to a file (instead of printing to stdout) |

```sh
confluence edit 123456789 --output ./page.xml
# Edit page.xml, then:
confluence update 123456789 --file ./page.xml --format storage
```

Only content with a storage body can be exported for editing. Folders and other bodyless content return `Page <id> has no readable body (it may be a folder or an unsupported content type).`.

---

### `export <pageId>`

Export a page and its attachments to a local directory.

```sh
confluence export <pageId> [--format html|text|markdown] [--dest <directory>] [--file <filename>] [--attachments-dir <name>] [--pattern <glob>] [--exclude-attachments <patterns>] [--referenced-only] [--skip-attachments]
```

| Option | Default | Description |
|---|---|---|
| `--format` | `markdown` | Content format for the exported file |
| `--dest` | `.` | Base directory to export into |
| `--file` | `page.<ext>` | Filename for the content file |
| `--attachments-dir` | `attachments` | Subdirectory name for attachments |
| `--pattern` | — | Glob filter for attachments (e.g. `*.png`) |
| `--exclude-attachments` | — | Comma-separated attachment filename globs to skip (e.g. `*.mp4,*.mov`) |
| `--referenced-only` | false | Only download attachments referenced in the page content |
| `--skip-attachments` | false | Do not download attachments |

When combined with `--pattern` or `--referenced-only`, `--exclude-attachments` is applied last.

```sh
confluence export 123456789 --format markdown --dest ./docs
confluence export 123456789 --format markdown --dest ./docs --skip-attachments
confluence export 123456789 --pattern "*.png" --dest ./output
confluence export 123456789 --exclude-attachments "*.mp4,*.mov" --dest ./output
```

Creates a subdirectory named after the page title under `--dest`.

### `copy-tree <sourcePageId> <targetParentId> [newTitle]`

Copy a page and all its children to a new location.

```sh
confluence copy-tree <sourcePageId> <targetParentId> [newTitle] [--max-depth <depth>] [--exclude <patterns>] [--delay-ms <ms>] [--copy-suffix <suffix>] [--dry-run] [--fail-on-error] [--quiet]
```

| Option | Default | Description |
|---|---|---|
| `--max-depth` | `10` | Maximum depth to copy |
| `--exclude` | — | Comma-separated title patterns to exclude (supports wildcards) |
| `--delay-ms` | `100` | Delay between sibling creations in ms |
| `--copy-suffix` | `" (Copy)"` | Suffix appended to the root page title |
| `--dry-run` | false | Preview operations without creating pages |
| `--fail-on-error` | false | Exit with non-zero code if any page fails |
| `--quiet` | false | Suppress progress output |

```sh
# Preview the exact title and exclusions
confluence copy-tree 123456789 987654321 "Backup Copy" --exclude "Draft*,Archive*" --dry-run

# Only after approval
confluence copy-tree 123456789 987654321 "Backup Copy" --exclude "Draft*,Archive*"
```
