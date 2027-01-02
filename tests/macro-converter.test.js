const MacroConverter = require('../lib/macro-converter');
const { decodePlantuml, encodePlantuml } = require('../lib/plantuml-codec');
const { HARD_BREAK } = require('../lib/markdown-cleanup');

describe('MacroConverter', () => {
  describe('linkStyle defaulting', () => {
    test('defaults to "smart" when isCloud is true and no linkStyle is passed', () => {
      const converter = new MacroConverter({ isCloud: true });
      expect(converter.linkStyle).toBe('smart');
    });

    test('defaults to "plain" when isCloud is false and no linkStyle is passed', () => {
      const converter = new MacroConverter({ isCloud: false });
      expect(converter.linkStyle).toBe('plain');
    });

    test('explicit "smart" is used even when isCloud is false', () => {
      const converter = new MacroConverter({ isCloud: false, linkStyle: 'smart' });
      expect(converter.linkStyle).toBe('smart');
    });

    test('explicit "plain" is used regardless of isCloud', () => {
      const cloudConverter = new MacroConverter({ isCloud: true, linkStyle: 'plain' });
      const serverConverter = new MacroConverter({ isCloud: false, linkStyle: 'plain' });
      expect(cloudConverter.linkStyle).toBe('plain');
      expect(serverConverter.linkStyle).toBe('plain');
    });

    test('invalid linkStyle silently falls back to the isCloud-based default', () => {
      // Config-level validation is the user-facing guardrail; the converter is
      // lenient so direct library consumers cannot break the pipeline.
      const cloudConverter = new MacroConverter({ isCloud: true, linkStyle: 'garbage' });
      const serverConverter = new MacroConverter({ isCloud: false, linkStyle: 'garbage' });
      expect(cloudConverter.linkStyle).toBe('smart');
      expect(serverConverter.linkStyle).toBe('plain');
    });
  });

  describe('link conversion by linkStyle', () => {
    const markdown = '[Example](https://example.com)';

    test('"smart" emits a smart link with data-card-appearance="inline"', () => {
      const converter = new MacroConverter({ isCloud: true, linkStyle: 'smart' });
      const result = converter.markdownToStorage(markdown);
      expect(result).toContain('<a href="https://example.com" data-card-appearance="inline">Example</a>');
      expect(result).not.toContain('<ac:link>');
    });

    test('"plain" emits an unadorned <a href> tag', () => {
      const converter = new MacroConverter({ isCloud: true, linkStyle: 'plain' });
      const result = converter.markdownToStorage(markdown);
      expect(result).toContain('<a href="https://example.com">Example</a>');
      expect(result).not.toContain('data-card-appearance');
      expect(result).not.toContain('<ac:link>');
    });

    test('explicit legacy "wiki" emits the ac:link + ri:url storage macro', () => {
      const converter = new MacroConverter({ isCloud: false, linkStyle: 'wiki' });
      const result = converter.markdownToStorage(markdown);
      expect(result).toContain('<ac:link>');
      expect(result).toContain('ri:value="https://example.com"');
      expect(result).toContain('<![CDATA[Example]]>');
      expect(result).not.toContain('data-card-appearance');
    });

    test('Server/DC default emits a standard anchor for external Markdown links', () => {
      const converter = new MacroConverter({ isCloud: false });
      const result = converter.markdownToStorage('**My external link:** [My Link Text](https://test.com)');
      expect(result).toBe('<p><strong>My external link:</strong> <a href="https://test.com">My Link Text</a></p>\n');
      expect(result).not.toContain('<ac:link>');
    });
  });

  describe('linkStyle "auto"', () => {
    const buildUrl = (p) => `https://example.atlassian.net${p.startsWith('/') ? p : `/${p}`}`;
    const siteOptions = { isCloud: true, linkStyle: 'auto', webUrlPrefix: '/wiki', buildUrl };
    const internal = 'https://example.atlassian.net/wiki/spaces/DEVOPS/pages/1346144034/acme';
    const external = 'https://letsencrypt.org/docs/faq/';

    test('renders internal links as smart links and external links as plain links', () => {
      const converter = new MacroConverter(siteOptions);
      const result = converter.markdownToStorage(
        `See [ACME](${internal}) and [Let's Encrypt – FAQ](${external}).`
      );
      expect(result).toContain(`<a href="${internal}" data-card-appearance="inline">ACME</a>`);
      expect(result).toContain(`<a href="${external}">Let's Encrypt – FAQ</a>`);
      expect(result).not.toContain('<ac:link>');
    });

    test('a look-alike host is not treated as internal', () => {
      const converter = new MacroConverter(siteOptions);
      const lookalike = 'https://example.atlassian.net.evil.test/wiki/spaces/A/overview';
      const result = converter.markdownToStorage(`[x](${lookalike})`);
      expect(result).toContain(`<a href="${lookalike}">x</a>`);
      expect(result).not.toContain('data-card-appearance');
    });

    test('anchor links still short-circuit the style', () => {
      const converter = new MacroConverter(siteOptions);
      expect(converter.markdownToStorage('[top](#top)')).toContain('<ac:link ac:anchor="top">');
    });

    test('without a configured site every link is plain, even on Cloud', () => {
      const converter = new MacroConverter({ isCloud: true, linkStyle: 'auto' });
      const result = converter.markdownToStorage(`[ACME](${internal})`);
      expect(result).toContain(`<a href="${internal}">ACME</a>`);
      expect(result).not.toContain('data-card-appearance');
    });

    test('storage → markdown is unchanged by the link style', () => {
      const converter = new MacroConverter(siteOptions);
      const storage = converter.markdownToStorage(`[ACME](${internal}) and [FAQ](${external})`);
      expect(converter.storageToMarkdown(storage)).toBe(`[ACME](${internal}) and [FAQ](${external})`);
    });
  });

  describe('VALID_LINK_STYLES', () => {
    test('is exported alongside the class', () => {
      expect(MacroConverter.VALID_LINK_STYLES).toEqual(['smart', 'plain', 'wiki', 'auto']);
    });
  });
});

describe('MacroConverter markdownToStorage marker conventions', () => {
  // isCloud: true so link output matches the smart-link branch in mixed tests.
  const converter = new MacroConverter({ isCloud: true });

  describe('TOC', () => {
    test('**TOC** becomes Table of Contents macro', () => {
      const result = converter.markdownToStorage('**TOC**');
      expect(result).toContain('<ac:structured-macro ac:name="toc" ac:schema-version="1" />');
      expect(result).not.toContain('**TOC**');
    });

    test('[[_TOC_]] becomes Table of Contents macro', () => {
      const result = converter.markdownToStorage('[[_TOC_]]');
      expect(result).toContain('<ac:structured-macro ac:name="toc" ac:schema-version="1" />');
      expect(result).not.toContain('[[_TOC_]]');
    });

    test('HTML comment TOC placeholders become Table of Contents macro', () => {
      expect(converter.markdownToStorage('<!-- _TOC_ -->'))
        .toContain('<ac:structured-macro ac:name="toc" ac:schema-version="1" />');
      expect(converter.markdownToStorage('<!-- [[_TOC_]] -->'))
        .toContain('<ac:structured-macro ac:name="toc" ac:schema-version="1" />');
    });
  });

  describe('LISTING', () => {
    test('[[_LISTING_]] becomes Children Display macro', () => {
      const result = converter.markdownToStorage('[[_LISTING_]]');
      expect(result).toContain('<ac:structured-macro ac:name="children" ac:schema-version="2" />');
      expect(result).not.toContain('[[_LISTING_]]');
    });

    test('HTML comment LISTING placeholders become Children Display macro', () => {
      expect(converter.markdownToStorage('<!-- _LISTING_ -->'))
        .toContain('<ac:structured-macro ac:name="children" ac:schema-version="2" />');
      expect(converter.markdownToStorage('<!-- [[_LISTING_]] -->'))
        .toContain('<ac:structured-macro ac:name="children" ac:schema-version="2" />');
    });

    test('macro placeholders inside code stay literal', () => {
      const inline = converter.markdownToStorage('`[[_TOC_]]`');
      const fenced = converter.markdownToStorage('```\n<!-- _LISTING_ -->\n```');

      expect(inline).toContain('<code>[[_TOC_]]</code>');
      expect(inline).not.toContain('ac:name="toc"');
      expect(fenced).toContain('<!-- _LISTING_ -->');
      expect(fenced).not.toContain('ac:name="children"');
    });

    test('macro placeholders inside prose do not become macros', () => {
      const toc = converter.markdownToStorage('Use [[_TOC_]] as a marker.');
      const listing = converter.markdownToStorage('Keep <!-- _LISTING_ --> in prose.');

      expect(toc).toContain('<em>TOC</em>');
      expect(toc).not.toContain('ac:name="toc"');
      expect(listing).toContain('<em>LISTING</em>');
      expect(listing).not.toContain('ac:name="children"');
    });
  });

  describe('ANCHOR', () => {
    test('**ANCHOR: id** becomes anchor macro with given id', () => {
      const result = converter.markdownToStorage('**ANCHOR: my-section**');
      expect(result).toContain('<ac:structured-macro ac:name="anchor">');
      expect(result).toContain('<ac:parameter ac:name="">my-section</ac:parameter>');
      expect(result).not.toContain('**ANCHOR');
    });
  });

  describe('EXPAND', () => {
    test('**EXPAND: title** / **EXPAND_END** wraps content in an expand macro', () => {
      const markdown = '**EXPAND: Show details**\n\nHidden content here.\n\n**EXPAND_END**';
      const result = converter.markdownToStorage(markdown);
      expect(result).toContain('<ac:structured-macro ac:name="expand">');
      expect(result).toContain('<ac:parameter ac:name="title">Show details</ac:parameter>');
      expect(result).toContain('<ac:rich-text-body>');
      expect(result).toContain('Hidden content here.');
      expect(result).not.toContain('**EXPAND');
    });

    test('inline italic in title is stripped (would otherwise be silently truncated by Confluence)', () => {
      const result = converter.markdownToStorage('**EXPAND: foo *bar* baz**\n\nbody\n\n**EXPAND_END**');
      expect(result).toContain('<ac:parameter ac:name="title">foo bar baz</ac:parameter>');
      expect(result).not.toContain('<em>');
    });

    test('inline code span in title is stripped', () => {
      const result = converter.markdownToStorage('**EXPAND: use `getUser()` here**\n\nbody\n\n**EXPAND_END**');
      expect(result).toContain('<ac:parameter ac:name="title">use getUser() here</ac:parameter>');
      expect(result).not.toContain('<code>');
    });

    test('inline link in title is stripped (URL is dropped — macro titles cannot hold links)', () => {
      const result = converter.markdownToStorage('**EXPAND: see [docs](https://example.com)**\n\nbody\n\n**EXPAND_END**');
      expect(result).toContain('<ac:parameter ac:name="title">see docs</ac:parameter>');
      expect(result).not.toContain('<a ');
      expect(result).not.toContain('data-card-appearance');
    });

    test('inline strikethrough in title is stripped (would otherwise cause Confluence to reject the page with HTTP 500)', () => {
      const result = converter.markdownToStorage('**EXPAND: ~~old~~ new**\n\nbody\n\n**EXPAND_END**');
      expect(result).toContain('<ac:parameter ac:name="title">old new</ac:parameter>');
      expect(result).not.toContain('<s>');
    });

    test('XML entities in title are preserved (the fix only strips literal tags)', () => {
      const result = converter.markdownToStorage('**EXPAND: A & B**\n\nbody\n\n**EXPAND_END**');
      expect(result).toContain('<ac:parameter ac:name="title">A &amp; B</ac:parameter>');
    });

    test('multiple EXPAND blocks in one document each get their own macro', () => {
      const markdown = [
        '**EXPAND: First**',
        '',
        'one',
        '',
        '**EXPAND_END**',
        '',
        '**EXPAND: Second**',
        '',
        'two',
        '',
        '**EXPAND_END**'
      ].join('\n');
      const result = converter.markdownToStorage(markdown);
      const matches = result.match(/<ac:structured-macro ac:name="expand">/g) || [];
      expect(matches).toHaveLength(2);
      expect(result).toContain('<ac:parameter ac:name="title">First</ac:parameter>');
      expect(result).toContain('<ac:parameter ac:name="title">Second</ac:parameter>');
    });
  });

  describe('same-page anchor links', () => {
    test('[text](#id) becomes ac:link with ac:anchor', () => {
      const result = converter.markdownToStorage('[Jump](#my-section)');
      expect(result).toContain('<ac:link ac:anchor="my-section">');
      expect(result).toContain('<![CDATA[Jump]]>');
    });

    test('anchor-link conversion runs before general link conversion on Cloud', () => {
      const result = converter.markdownToStorage(
        '[Jump](#my-section) and [External](https://example.com)'
      );
      expect(result).toContain('ac:anchor="my-section"');
      expect(result).toContain('data-card-appearance="inline"');
    });

    test('anchor-link conversion runs before general link conversion on Server/DC', () => {
      const serverConverter = new MacroConverter({ isCloud: false });
      const result = serverConverter.markdownToStorage(
        '[Jump](#my-section) and [External](https://example.com)'
      );
      expect(result).toContain('ac:anchor="my-section"');
      expect(result).toContain('<a href="https://example.com">External</a>');
      expect(result).not.toContain('ac:anchor="https');
    });
  });

  describe('blockquote default', () => {
    test('unmarked blockquote becomes a plain <blockquote> (not an info macro)', () => {
      const result = converter.markdownToStorage('> Just a quote');
      expect(result).toContain('<blockquote>');
      expect(result).toContain('Just a quote');
      expect(result).not.toContain('ac:name="info"');
    });

    test('multi-line unmarked blockquote stays plain', () => {
      const result = converter.markdownToStorage('> first line\n> second line');
      expect(result).toContain('<blockquote>');
      expect(result).toContain('first line');
      expect(result).toContain('second line');
      expect(result).not.toContain('ac:structured-macro');
    });

    test('> **INFO** marker still produces an info macro', () => {
      const result = converter.markdownToStorage('> **INFO**\n> Heads up.');
      expect(result).toContain('<ac:structured-macro ac:name="info">');
      expect(result).toContain('Heads up.');
    });

    test('> **WARNING** marker still produces a warning macro', () => {
      const result = converter.markdownToStorage('> **WARNING**\n> Be careful.');
      expect(result).toContain('<ac:structured-macro ac:name="warning">');
      expect(result).toContain('Be careful.');
    });

    test('> **NOTE** marker still produces a note macro', () => {
      const result = converter.markdownToStorage('> **NOTE**\n> Side note.');
      expect(result).toContain('<ac:structured-macro ac:name="note">');
      expect(result).toContain('Side note.');
    });
  });

  describe('nested blockquote balanced parsing', () => {
    test('nested blockquote with INFO marker on inner level keeps outer balanced', () => {
      const result = converter.markdownToStorage('> > **INFO**\n> > body');
      // outer blockquote wraps the inner info macro; nothing dangles outside
      expect(result).toMatch(/<blockquote>[\s\S]*<ac:structured-macro ac:name="info">[\s\S]*<\/ac:structured-macro>[\s\S]*<\/blockquote>/);
      expect(result).not.toMatch(/<\/ac:structured-macro>\s*<\/blockquote>\s*<\/blockquote>/);
    });

    test('plain nested blockquote without any marker preserves both levels', () => {
      const result = converter.markdownToStorage('> > nested quote');
      expect(result).toMatch(/<blockquote>\s*<blockquote>[\s\S]*<\/blockquote>\s*<\/blockquote>/);
      expect(result).not.toContain('ac:structured-macro');
    });

    test('INFO marker on outer with plain nested blockquote inside body', () => {
      const result = converter.markdownToStorage('> **INFO**\n>\n> > nested inside info');
      // info macro contains the inner plain blockquote — no stray outer </blockquote> outside the macro
      expect(result).toMatch(/<ac:structured-macro ac:name="info">[\s\S]*<blockquote>[\s\S]*<\/blockquote>[\s\S]*<\/ac:structured-macro>/);
      const macroEnd = result.indexOf('</ac:structured-macro>');
      expect(result.slice(macroEnd)).not.toContain('</blockquote>');
    });

    test('three-level nesting with INFO marker at deepest level keeps both outer levels balanced', () => {
      const result = converter.markdownToStorage('> > > **INFO**\n> > > body');
      // two outer blockquotes wrap the innermost info macro
      expect(result).toMatch(
        /<blockquote>[\s\S]*<blockquote>[\s\S]*<ac:structured-macro ac:name="info">[\s\S]*<\/ac:structured-macro>[\s\S]*<\/blockquote>[\s\S]*<\/blockquote>/
      );
      // depth tracking past two: no inner close should leak past the outer pair
      expect(result).not.toMatch(/<\/ac:structured-macro>\s*<\/blockquote>\s*<\/blockquote>\s*<\/blockquote>/);
    });

    test('two sibling top-level blockquotes with different markers each become their own macro', () => {
      const result = converter.markdownToStorage('> **INFO**\n> info body\n\n> **WARNING**\n> warning body');
      // both macros are emitted as siblings; the walker advances past the first match cleanly
      expect(result).toMatch(
        /<ac:structured-macro ac:name="info">[\s\S]*<\/ac:structured-macro>[\s\S]*<ac:structured-macro ac:name="warning">[\s\S]*<\/ac:structured-macro>/
      );
      // neither sibling leaks a plain <blockquote> wrapper
      expect(result).not.toContain('<blockquote>');
    });
  });

  describe('admonition preprocessor respects markdown context', () => {
    // The previous raw-text preprocessor would transform any `[!info]`
    // anywhere in the source — including inside fenced code blocks, inline
    // code, and heading text — and break the surrounding markdown. Inline
    // code and fenced code are now stashed before rewriting, and the
    // admonition pattern is anchored to a line start so it cannot match
    // mid-paragraph or after a `>` blockquote prefix.
    test('[!info] inside inline code is left intact', () => {
      const result = converter.markdownToStorage('use the `[!info]` marker for callouts');
      expect(result).toContain('<code>[!info]</code>');
      expect(result).not.toContain('ac:name="info"');
    });

    test('[!info] inside a heading\'s inline code is left intact', () => {
      const result = converter.markdownToStorage('## 5. `[!info]` round-trip marker');
      expect(result).toContain('<h2>');
      expect(result).toContain('<code>[!info]</code>');
      expect(result).not.toContain('ac:name="info"');
    });

    test('[!info] inside a fenced code block is left intact', () => {
      const result = converter.markdownToStorage('```\n[!info]\nbody\n```');
      expect(result).toContain('ac:name="code"');
      expect(result).toContain('[!info]');
      expect(result).not.toContain('ac:name="info"');
    });

    test('[!info] mentioned in heading text stays a heading', () => {
      const result = converter.markdownToStorage('## [!info] is a section title');
      expect(result).toContain('<h2>');
      expect(result).toContain('[!info]');
      expect(result).not.toContain('ac:name="info"');
    });

    test('[!info] mid-paragraph stays inline text', () => {
      const result = converter.markdownToStorage('This text mentions [!info] in passing.');
      expect(result).toContain('<p>');
      expect(result).toContain('[!info]');
      expect(result).not.toContain('ac:name="info"');
    });

    test('GitHub-style `> [!info]` defers to plain blockquote', () => {
      const result = converter.markdownToStorage('> [!info]\n> body');
      expect(result).toContain('<blockquote>');
      expect(result).toContain('[!info]');
      expect(result).not.toContain('ac:name="info"');
    });

    // Guard against the placeholder/restore step accidentally swallowing
    // user-authored numbers. The stash uses Unicode private-use delimiters
    // so the restore regex only matches the placeholder shape, never bare
    // digits in prose, headings, or list markers.
    test('plain digits in prose are preserved', () => {
      const result = converter.markdownToStorage('Version 5 released. 1.0 milestone in 2026.');
      expect(result).toContain('Version 5 released');
      expect(result).toContain('1.0 milestone');
      expect(result).toContain('2026');
      expect(result).not.toContain('undefined');
    });

    test('digits in a heading next to inline code are preserved', () => {
      const result = converter.markdownToStorage('## 5. `[!info]` round-trip marker');
      expect(result).toContain('<h2>5.');
      expect(result).toContain('<code>[!info]</code>');
      expect(result).not.toContain('undefined');
    });

    test('ordered list markers and inline code coexist', () => {
      const result = converter.markdownToStorage('1. first\n2. `code` item\n3. third');
      expect(result).toContain('<ol>');
      expect(result).toContain('first');
      expect(result).toContain('<code>code</code> item');
      expect(result).toContain('third');
      expect(result).not.toContain('undefined');
    });

    test('[!info] inside a tilde-fenced code block is left intact', () => {
      const result = converter.markdownToStorage('~~~\n[!info]\nbody\n~~~');
      expect(result).toContain('ac:name="code"');
      expect(result).toContain('[!info]');
      expect(result).not.toContain('ac:name="info"');
    });

    test('[!warning] at line start becomes a warning macro', () => {
      const result = converter.markdownToStorage('[!warning]\nheads up');
      expect(result).toContain('ac:name="warning"');
      expect(result).toContain('heads up');
    });

    test('[!note] at line start becomes a note macro', () => {
      const result = converter.markdownToStorage('[!note]\nside note');
      expect(result).toContain('ac:name="note"');
      expect(result).toContain('side note');
    });
  });

  describe('marker text is stripped from macro body', () => {
    // README's recommended form: `> **INFO**\n> body` (no blank `>` line).
    // markdown-it parses this as a single paragraph, which the original
    // cleanup regex did not handle — leaking `<strong>INFO</strong>` into
    // the rendered macro body. These tests guard the README-documented form.
    test('INFO marker is stripped (single-paragraph form)', () => {
      const result = converter.markdownToStorage('> **INFO**\n> body line');
      expect(result).toContain('ac:name="info"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>INFO</strong>');
    });

    test('INFO marker is stripped (paragraph-separated form)', () => {
      const result = converter.markdownToStorage('> **INFO**\n>\n> body line');
      expect(result).toContain('ac:name="info"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>INFO</strong>');
    });

    test('WARNING marker is stripped (single-paragraph form)', () => {
      const result = converter.markdownToStorage('> **WARNING**\n> body line');
      expect(result).toContain('ac:name="warning"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>WARNING</strong>');
    });

    test('WARNING marker is stripped (paragraph-separated form)', () => {
      const result = converter.markdownToStorage('> **WARNING**\n>\n> body line');
      expect(result).toContain('ac:name="warning"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>WARNING</strong>');
    });

    test('NOTE marker is stripped (single-paragraph form)', () => {
      const result = converter.markdownToStorage('> **NOTE**\n> body line');
      expect(result).toContain('ac:name="note"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>NOTE</strong>');
    });

    test('NOTE marker is stripped (paragraph-separated form)', () => {
      const result = converter.markdownToStorage('> **NOTE**\n>\n> body line');
      expect(result).toContain('ac:name="note"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>NOTE</strong>');
    });

    // The pre-processor expands `[!info]\nbody` → `> **INFO**\n> body`
    // (single-paragraph form), so the round-trip path hits the same bug as
    // the README form. Guard that round-trip here.
    test('[!info] round-trip strips the marker', () => {
      const result = converter.markdownToStorage('[!info]\nbody line');
      expect(result).toContain('ac:name="info"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>INFO</strong>');
    });

    test('[!warning] round-trip strips the marker', () => {
      const result = converter.markdownToStorage('[!warning]\nbody line');
      expect(result).toContain('ac:name="warning"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>WARNING</strong>');
    });

    test('[!note] round-trip strips the marker', () => {
      const result = converter.markdownToStorage('[!note]\nbody line');
      expect(result).toContain('ac:name="note"');
      expect(result).toContain('body line');
      expect(result).not.toContain('<strong>NOTE</strong>');
    });

    // Negative cases: a quotation that merely *mentions* `**INFO**` (or any
    // marker keyword) as part of prose must stay a plain blockquote — the
    // marker is only honored when it sits at the very start of the first
    // paragraph, immediately followed by `</p>` or `\n`. Both detection and
    // stripping use this same anchor, so prose `**INFO**` survives untouched.
    test('mid-sentence **INFO** stays a plain blockquote (no false-positive macro)', () => {
      const result = converter.markdownToStorage('> Use **INFO** at the start of a callout.');
      expect(result).toContain('<blockquote>');
      expect(result).not.toContain('ac:name="info"');
      expect(result).toContain('<strong>INFO</strong>');
    });

    test('**INFO** followed by trailing same-line text stays a plain blockquote', () => {
      const result = converter.markdownToStorage('> **INFO** is an acronym\n> for Information.');
      expect(result).toContain('<blockquote>');
      expect(result).not.toContain('ac:name="info"');
      expect(result).toContain('<strong>INFO</strong>');
      expect(result).toContain('is an acronym');
    });

    test('**INFO** as the second word stays a plain blockquote', () => {
      const result = converter.markdownToStorage('> Some **INFO** text here\n> next line.');
      expect(result).toContain('<blockquote>');
      expect(result).not.toContain('ac:name="info"');
      expect(result).toContain('<strong>INFO</strong>');
    });
  });

});

describe('MacroConverter storageToMarkdown EXPAND round-trip', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('titled expand macro converts back to **EXPAND: title** / **EXPAND_END** markers', () => {
    const storage = '<ac:structured-macro ac:name="expand" ac:schema-version="1" ac:macro-id="abc-123"><ac:parameter ac:name="title">My title</ac:parameter><ac:rich-text-body><p>body content</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**EXPAND: My title**');
    expect(result).toContain('body content');
    expect(result).toContain('**EXPAND_END**');
    expect(result).not.toContain('<details>');
  });

  test('title-less expand macro still falls back to <details>/<summary> (preserves existing UI-created behavior)', () => {
    const storage = '<ac:structured-macro ac:name="expand" ac:schema-version="1"><ac:rich-text-body><p>untitled body</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('<details>');
    expect(result).toContain('<summary>');
    expect(result).toContain('untitled body');
    expect(result).not.toContain('**EXPAND:');
  });

  test('full round-trip: markdown → storage → markdown preserves title and body', () => {
    const original = '**EXPAND: Show details**\n\nHidden content here.\n\n**EXPAND_END**';
    const storage = converter.markdownToStorage(original);
    const back = converter.storageToMarkdown(storage);
    expect(back).toContain('**EXPAND: Show details**');
    expect(back).toContain('Hidden content here.');
    expect(back).toContain('**EXPAND_END**');
  });
});

describe('MacroConverter storageToMarkdown callout round-trip', () => {
  // Storage → markdown emits the `> **MARKER**` blockquote form (matching
  // README) rather than the bare `[!marker]` shorthand, because the bare form
  // has no body terminator — a blank line inside a multi-paragraph body is
  // indistinguishable from the body ending, so re-uploading the bare form
  // silently drops every paragraph after the first. The blockquote form's
  // `>` prefix gives the body an explicit boundary.
  const converter = new MacroConverter({ isCloud: true });

  test('info macro emits the > **INFO** blockquote form', () => {
    const storage = '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>heads up</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **INFO**');
    expect(result).toContain('> heads up');
    expect(result).not.toMatch(/^\[!info\]/m);
  });

  test('warning macro emits the > **WARNING** blockquote form', () => {
    const storage = '<ac:structured-macro ac:name="warning"><ac:rich-text-body><p>be careful</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **WARNING**');
    expect(result).toContain('> be careful');
    expect(result).not.toMatch(/^\[!warning\]/m);
  });

  test('note macro emits the > **NOTE** blockquote form', () => {
    const storage = '<ac:structured-macro ac:name="note"><ac:rich-text-body><p>side note</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **NOTE**');
    expect(result).toContain('> side note');
    expect(result).not.toMatch(/^\[!note\]/m);
  });

  test('multi-paragraph body separates paragraphs with `>` (issue #135)', () => {
    // Regression guard for the round-trip body-bounds bug: a blank line
    // between paragraphs must round-trip as a `>` line, not a bare blank
    // line, so re-upload preserves both paragraphs inside the macro.
    const storage = '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>foo</p><p>bar</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **INFO**\n> foo\n>\n> bar');
  });

  test('full round-trip preserves multi-paragraph body inside the macro (issue #135)', () => {
    const original = '> **INFO**\n> foo\n>\n> bar';
    const storage1 = converter.markdownToStorage(original);
    const downloaded = converter.storageToMarkdown(storage1);
    const storage2 = converter.markdownToStorage(downloaded);
    // Both paragraphs must remain inside the rich-text-body after re-upload.
    // Previously, the second paragraph escaped the macro because the bare
    // `[!info]` output form had ambiguous body bounds.
    expect(storage2).toMatch(/<ac:rich-text-body>[\s\S]*<p>foo<\/p>[\s\S]*<p>bar<\/p>[\s\S]*<\/ac:rich-text-body>/);
    expect(storage2).not.toMatch(/<\/ac:structured-macro>\s*<p>bar<\/p>/);
  });

  test('full round-trip preserves single-paragraph body', () => {
    const original = '> **WARNING**\n> single line body';
    const storage1 = converter.markdownToStorage(original);
    const downloaded = converter.storageToMarkdown(storage1);
    const storage2 = converter.markdownToStorage(downloaded);
    expect(storage2).toContain('<ac:structured-macro ac:name="warning">');
    expect(storage2).toContain('single line body');
    expect(storage2).not.toContain('**WARNING**');
  });

  test('adjacent paragraphs stay outside the macro on round-trip', () => {
    // Without leading + trailing `\n` around the emitted blockquote, an
    // adjacent following paragraph lazy-continues into the blockquote body
    // and lands inside the macro on re-upload. Markdown blockquotes have no
    // closing delimiter — only a blank line ends them — so the separator
    // newlines are load-bearing.
    const storage = '<p>before content</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>foo</p><p>bar</p></ac:rich-text-body></ac:structured-macro><p>after content</p>';
    const downloaded = converter.storageToMarkdown(storage);
    const restored = converter.markdownToStorage(downloaded);
    expect(restored).toMatch(/<p>foo<\/p>[\s\S]*<p>bar<\/p>[\s\S]*<\/ac:rich-text-body>/);
    expect(restored).toMatch(/<\/ac:structured-macro>\s*<p>after content<\/p>/);
    expect(restored).toMatch(/<p>before content<\/p>\s*<ac:structured-macro/);
  });

  test('downloaded markdown has blank-line separation around the callout', () => {
    const storage = '<p>before</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro><p>after</p>';
    const result = converter.storageToMarkdown(storage);
    // Blank line between surrounding prose and the callout — same convention
    // as `code` and `mermaid` macros (see confluence-client.test.js).
    expect(result).toMatch(/before\n\n> \*\*INFO\*\*/);
    expect(result).toMatch(/> body\n\nafter/);
  });
});

describe('MacroConverter storageToMarkdown anchor round-trip', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('anchor macro converts back to **ANCHOR: id** marker', () => {
    const storage = '<ac:structured-macro ac:name="anchor"><ac:parameter ac:name="">my-section</ac:parameter></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**ANCHOR: my-section**');
  });

  test('anchor macro with extra attributes (e.g. ac:macro-id) still converts', () => {
    const storage = '<ac:structured-macro ac:name="anchor" ac:macro-id="abc-123"><ac:parameter ac:name="">section-2</ac:parameter></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**ANCHOR: section-2**');
  });

  test('ac:link with ac:anchor converts back to [text](#id)', () => {
    const storage = '<ac:link ac:anchor="my-section"><ac:plain-text-link-body><![CDATA[Jump]]></ac:plain-text-link-body></ac:link>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('[Jump](#my-section)');
  });

  test('anchor link is not consumed by the generic <ac:link> catch-all', () => {
    const storage = '<p><ac:link ac:anchor="x"><ac:plain-text-link-body><![CDATA[A]]></ac:plain-text-link-body></ac:link> and <ac:link><ri:url ri:value="https://example.com" /><ac:plain-text-link-body><![CDATA[Ext]]></ac:plain-text-link-body></ac:link></p>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('[A](#x)');
    expect(result).toContain('[Ext](https://example.com)');
  });

  test('full round-trip: markdown → storage → markdown preserves anchor and link', () => {
    const original = '**ANCHOR: section-a**\n\nSee [details](#section-a) below.';
    const storage = converter.markdownToStorage(original);
    const back = converter.storageToMarkdown(storage);
    expect(back).toContain('**ANCHOR: section-a**');
    expect(back).toContain('[details](#section-a)');
  });
});

describe('MacroConverter storageToMarkdown TOC round-trip', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('self-closing toc macro converts back to a **TOC** marker', () => {
    const storage = '<p>Intro</p><ac:structured-macro ac:name="toc" ac:schema-version="1" ac:macro-id="abc-123" /><h2>Section</h2>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toBe('Intro\n\n**TOC**\n\n## Section');
  });

  test('full round-trip: markdown → storage → markdown preserves the TOC position', () => {
    const original = 'Intro\n\n**TOC**\n\n## Section';
    const storage = converter.markdownToStorage(original);
    expect(storage).toContain('ac:name="toc"');
    expect(converter.storageToMarkdown(storage)).toBe(original);
  });
});

describe('MacroConverter storageToMarkdown nested macros (regex pipeline could not express these)', () => {
  // The previous regex-based pipeline used non-greedy `[\s\S]*?` matchers
  // that landed on the first closing tag they saw, so nesting any rich-text
  // body macro inside another would mis-pair tags and silently drop content.
  // The parser-based walker handles nesting via the parse tree itself.
  const converter = new MacroConverter({ isCloud: true });

  test('triple-nested callouts (info > warning > note) preserve every level', () => {
    const storage = [
      '<ac:structured-macro ac:name="info"><ac:rich-text-body>',
      '<p>outer</p>',
      '<ac:structured-macro ac:name="warning"><ac:rich-text-body>',
      '<p>middle</p>',
      '<ac:structured-macro ac:name="note"><ac:rich-text-body>',
      '<p>inner</p>',
      '</ac:rich-text-body></ac:structured-macro>',
      '</ac:rich-text-body></ac:structured-macro>',
      '</ac:rich-text-body></ac:structured-macro>',
    ].join('');
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **INFO**');
    expect(result).toContain('outer');
    expect(result).toContain('**WARNING**');
    expect(result).toContain('middle');
    expect(result).toContain('**NOTE**');
    expect(result).toContain('inner');
  });

  test('expand inside an info macro preserves both wrappers and the body', () => {
    const storage = [
      '<ac:structured-macro ac:name="info"><ac:rich-text-body>',
      '<p>heads up</p>',
      '<ac:structured-macro ac:name="expand">',
      '<ac:parameter ac:name="title">Show details</ac:parameter>',
      '<ac:rich-text-body><p>hidden body</p></ac:rich-text-body>',
      '</ac:structured-macro>',
      '</ac:rich-text-body></ac:structured-macro>',
    ].join('');
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **INFO**');
    expect(result).toContain('heads up');
    expect(result).toContain('**EXPAND: Show details**');
    expect(result).toContain('hidden body');
    expect(result).toContain('**EXPAND_END**');
  });

  test('panel inside an expand preserves both titles and the body', () => {
    const storage = [
      '<ac:structured-macro ac:name="expand">',
      '<ac:parameter ac:name="title">Outer</ac:parameter>',
      '<ac:rich-text-body>',
      '<ac:structured-macro ac:name="panel">',
      '<ac:parameter ac:name="title">Inner</ac:parameter>',
      '<ac:rich-text-body><p>panel body</p></ac:rich-text-body>',
      '</ac:structured-macro>',
      '</ac:rich-text-body>',
      '</ac:structured-macro>',
    ].join('');
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**EXPAND: Outer**');
    expect(result).toContain('**Inner**');
    expect(result).toContain('panel body');
    expect(result).toContain('**EXPAND_END**');
  });

  test('macro with reordered attributes (ac:macro-id before ac:name) is recognized', () => {
    const storage = '<ac:structured-macro ac:macro-id="abc" ac:schema-version="1" ac:name="info"><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('> **INFO**');
    expect(result).toContain('body');
  });
});

describe('MacroConverter storageToMarkdown depth guard', () => {
  const { StorageDepthExceededError } = require('../lib/storage-walker');

  test('throws StorageDepthExceededError on pathologically deep nesting rather than crashing the process', () => {
    // Build a 1000-deep chain of <p> wrappers — well past the default cap of
    // 256. A native stack overflow would abort any caller mid-export; a
    // typed error lets the caller skip the page and continue.
    const open = '<p>'.repeat(1000);
    const close = '</p>'.repeat(1000);
    const storage = `${open}content${close}`;
    const converter = new MacroConverter({ isCloud: true });
    expect(() => converter.storageToMarkdown(storage)).toThrow(StorageDepthExceededError);
  });

  test('within-limit nesting (50 levels) walks without error', () => {
    // 50 levels comfortably exceeds the deepest realistic Confluence layout
    // (a few layout sections + nested macros rarely top 30) but stays well
    // under the 256 cap, so it must succeed.
    const open = '<p>'.repeat(50);
    const close = '</p>'.repeat(50);
    const storage = `${open}content${close}`;
    const converter = new MacroConverter({ isCloud: true });
    expect(() => converter.storageToMarkdown(storage)).not.toThrow();
  });
});

describe('MacroConverter storageToMarkdown HTML named entity decoding', () => {
  // htmlparser2 in xmlMode decodes only the five XML entities
  // (&amp; &lt; &gt; &quot; &apos;). Confluence storage prose still ships
  // HTML named entities (&nbsp;, &eacute;, &ndash;, …) and they must be
  // decoded before reaching markdown — otherwise an exported page renders
  // with literal `&nbsp;` strings to the user.
  const converter = new MacroConverter({ isCloud: true });

  test('decodes &nbsp; to a (non-breaking) space', () => {
    expect(converter.storageToMarkdown('<p>foo&nbsp;bar</p>')).toBe('foo bar');
  });

  test('decodes accented Latin named entities', () => {
    expect(converter.storageToMarkdown('<p>caf&eacute; na&iuml;ve &ntilde;</p>'))
      .toBe('café naïve ñ');
  });

  test('decodes typographic punctuation entities and normalizes the same subset the original ASCII-mapped', () => {
    // Smart quotes, single quotes, and ellipsis are normalized to ASCII to
    // preserve the original htmlToMarkdown final-pass behavior. Em-dash and
    // en-dash stay as Unicode (the original mapped them to Unicode too).
    expect(converter.storageToMarkdown('<p>&ldquo;hi&rdquo; &lsquo;a&rsquo; &mdash; &ndash; &hellip;</p>'))
      .toBe('"hi" \'a\' — – ...');
  });

  test('literal Unicode codepoints already in source pass through untouched', () => {
    // Earlier versions applied a blanket Unicode → ASCII pass that mangled
    // pages where the author typed “…” or … directly. Only `&…;` entity
    // sequences should be normalized; literal codepoints must survive.
    expect(converter.storageToMarkdown('<p>“hi” ‘a’ …</p>'))
      .toBe('“hi” ‘a’ …');
  });

  test('decodes numeric character references', () => {
    expect(converter.storageToMarkdown('<p>&#65;&#66;&#67; &#x41;&#x42;</p>')).toBe('ABC AB');
  });

  test('decodes entities inside macro parameter text (titles, ids, keys)', () => {
    // getTextContent reads parameter children; without decoding, an expand
    // title containing &eacute; would export verbatim as `caf&eacute;`.
    const expand = '<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">caf&eacute; details</ac:parameter><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(expand)).toContain('**EXPAND: café details**');

    const anchor = '<ac:structured-macro ac:name="anchor"><ac:parameter ac:name="">id&#45;a</ac:parameter></ac:structured-macro>';
    expect(converter.storageToMarkdown(anchor)).toContain('**ANCHOR: id-a**');
  });

  test('decodes entities inside ri:content-title and ri:filename attributes', () => {
    // Attribute values bypass walkNode's text-node decode path; without an
    // explicit decode at the read site, internal-link text would still leak
    // the entity verbatim.
    const link = '<ac:link><ri:page ri:content-title="caf&eacute; page" /></ac:link>';
    expect(converter.storageToMarkdown(link)).toContain('[café page]');

    const image = '<ac:image><ri:attachment ri:filename="r&eacute;sum&eacute;.png" /></ac:image>';
    expect(converter.storageToMarkdown(image)).toContain('résumé.png');
  });

  test('decodes entities inside CDATA bodies (link bodies, code, mermaid)', () => {
    // getRawText reads CDATA verbatim — without a decode pass at the
    // boundary, link text and code blocks would leak the entity. Confluence
    // sometimes encodes `<` / `>` inside `<ac:plain-text-body>` as
    // `&lt;` / `&gt;` even though CDATA does not require it; the previous
    // implementation's final htmlToMarkdown pass decoded these.
    const link = '<ac:link><ri:url ri:value="https://x.com" /><ac:plain-text-link-body><![CDATA[caf&eacute;]]></ac:plain-text-link-body></ac:link>';
    expect(converter.storageToMarkdown(link)).toContain('[café](https://x.com)');

    const code = '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">html</ac:parameter><ac:plain-text-body><![CDATA[&lt;div&gt;]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(code)).toContain('<div>');
  });

  test('decodes entities inside ac:anchor and ri:value URL attributes', () => {
    // ac:anchor gets used as a URL fragment, ri:value as the link target.
    // Both still need named-entity decoding even though they look URL-y.
    const anchorLink = '<ac:link ac:anchor="caf&eacute;"><ac:plain-text-link-body><![CDATA[Jump]]></ac:plain-text-link-body></ac:link>';
    expect(converter.storageToMarkdown(anchorLink)).toContain('[Jump](#café)');

    const urlLink = '<ac:link><ri:url ri:value="https://example.com?q=caf&eacute;" /><ac:plain-text-link-body><![CDATA[Ex]]></ac:plain-text-link-body></ac:link>';
    expect(converter.storageToMarkdown(urlLink)).toContain('[Ex](https://example.com?q=café)');
  });

  test('decodes entities inside generic <a href> URLs', () => {
    // The generic HTML link path also reads href directly. Less common in
    // Confluence storage than ac:link, but still a parity gap if untouched.
    const html = '<p><a href="https://example.com?q=caf&eacute;">Ex</a></p>';
    expect(converter.storageToMarkdown(html)).toContain('[Ex](https://example.com?q=café)');
  });
});

describe('MacroConverter storageToMarkdown ac:link without body', () => {
  // The original regex pipeline dropped <ac:link> nodes that lacked an
  // explicit text body — the catch-all swept them away. The walker must
  // match that, otherwise malformed exports show visible `[](url)` /
  // `[](#anchor)` markers instead of clean prose.
  const converter = new MacroConverter({ isCloud: true });

  test('ac:link with ac:anchor but no plain-text-link-body is dropped (no empty marker)', () => {
    const storage = '<p>Before</p><ac:link ac:anchor="section"><ri:page ri:content-title="Page" /></ac:link><p>After</p>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toContain('[]');
    expect(result).not.toContain('(#section)');
    expect(result).toContain('Before');
    expect(result).toContain('After');
  });

  test('ac:link with ri:url but no plain-text-link-body is dropped', () => {
    const storage = '<p>Before</p><ac:link><ri:url ri:value="https://example.com" /></ac:link><p>After</p>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toContain('[]');
    expect(result).not.toContain('(https://example.com)');
    expect(result).toContain('Before');
    expect(result).toContain('After');
  });
});

describe('MacroConverter storageToMarkdown ri:content-title escaping', () => {
  // Page titles routinely contain `()` (e.g. "Release notes (v2.0)") and
  // could in theory contain `[]` or `\`. Interpolating raw into markdown link
  // syntax breaks downstream parsers and — for adversarially-crafted titles —
  // allows a sibling link to be injected. Escape the four structural chars
  // plus backslash at every site that splices a title into `[…](…)`.
  const converter = new MacroConverter({ isCloud: true });

  test('ri:page title with parentheses is escaped in [title] form', () => {
    const storage = '<ac:link><ri:page ri:content-title="Release notes (v2.0)" /></ac:link>';
    expect(converter.storageToMarkdown(storage)).toContain('[Release notes \\(v2.0\\)]');
  });

  test('ri:page title with brackets is escaped in [title] form', () => {
    const storage = '<ac:link><ri:page ri:content-title="Plan [Q4]" /></ac:link>';
    expect(converter.storageToMarkdown(storage)).toContain('[Plan \\[Q4\\]]');
  });

  test('ri:page title with backslash is escaped in [title] form', () => {
    const storage = '<ac:link><ri:page ri:content-title="path\\\\name" /></ac:link>';
    expect(converter.storageToMarkdown(storage)).toContain('[path\\\\\\\\name]');
  });

  test('include-page macro escapes title in markdown link text but not in URL', () => {
    const storage = '<ac:structured-macro ac:name="include"><ac:parameter ac:name=""><ac:link><ri:page ri:space-key="~user" ri:content-title="Notes (draft)" /></ac:link></ac:parameter></ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('[Notes \\(draft\\)]');
    expect(result).toContain('Notes%20(draft)');
  });

  test('include-shared-block escapes pageTitle interpolated into prose', () => {
    const storage = '<ac:structured-macro ac:name="include-shared-block"><ac:parameter ac:name="shared-block-key">B1</ac:parameter><ac:parameter ac:name="page"><ac:link><ri:page ri:content-title="Specs (v3)" /></ac:link></ac:parameter></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toContain('Specs \\(v3\\)');
  });

  test('adversarial title cannot inject a sibling markdown link', () => {
    const storage = '<ac:link><ri:page ri:content-title="evil) [pwn](http://attacker.com" /></ac:link>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toMatch(/\]\(http:\/\/attacker\.com/);
    expect(result).toContain('\\(');
    expect(result).toContain('\\[');
    expect(result).toContain('\\]');
  });
});

describe('MacroConverter storageToMarkdown ac:image external URL', () => {
  // <ac:image> wraps either <ri:attachment> (uploaded asset) or <ri:url>
  // (external image). The walker originally only handled the attachment
  // branch; external images were silently dropped from the export.
  const converter = new MacroConverter({ isCloud: true });

  test('<ri:url> image renders with empty alt and the external URL', () => {
    const storage = '<ac:image><ri:url ri:value="https://example.com/diagram.png" /></ac:image>';
    expect(converter.storageToMarkdown(storage)).toBe('![](https://example.com/diagram.png)');
  });

  test('<ri:url> image decodes entities in the URL value', () => {
    const storage = '<ac:image><ri:url ri:value="https://example.com/path?q=caf&eacute;" /></ac:image>';
    expect(converter.storageToMarkdown(storage)).toBe('![](https://example.com/path?q=café)');
  });

  test('<ac:image> with neither ri:attachment nor ri:url emits nothing', () => {
    const storage = '<p>Before</p><ac:image></ac:image><p>After</p>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toContain('![]');
    expect(result).toContain('Before');
    expect(result).toContain('After');
  });
});

describe('MacroConverter storageToMarkdown <s>/<del> strikethrough', () => {
  // markdownToStorage enables markdown-it's strikethrough plugin, but the
  // walker had no <s>/<del> handler — both fell through to the default
  // branch and the wrapper was dropped, losing strikethrough on round-trip.
  const converter = new MacroConverter({ isCloud: true });

  test('<s> renders as ~~text~~', () => {
    const storage = '<p><s>old</s> new</p>';
    expect(converter.storageToMarkdown(storage)).toBe('~~old~~ new');
  });

  test('<del> renders as ~~text~~ (HTML5 alias)', () => {
    const storage = '<p><del>removed</del> kept</p>';
    expect(converter.storageToMarkdown(storage)).toBe('~~removed~~ kept');
  });

  test('round-trip: ~~old~~ new survives markdown → storage → markdown', () => {
    const storage = converter.markdownToStorage('~~old~~ new');
    expect(converter.storageToMarkdown(storage)).toBe('~~old~~ new');
  });
});

describe('MacroConverter <u>/<sub>/<sup>/<mark> passthrough', () => {
  // Markdown has no native syntax for these inline tags, so the walker emits
  // them as raw HTML and markdownToStorage stashes them around MarkdownIt's
  // html: false escape so they round-trip end-to-end.
  const converter = new MacroConverter({ isCloud: true });

  test('walker preserves <sub> in storage → markdown', () => {
    expect(converter.storageToMarkdown('<p>H<sub>2</sub>O</p>')).toBe('H<sub>2</sub>O');
  });

  test('walker preserves <sup> in storage → markdown', () => {
    expect(converter.storageToMarkdown('<p>x<sup>2</sup></p>')).toBe('x<sup>2</sup>');
  });

  test('walker preserves <u> in storage → markdown', () => {
    expect(converter.storageToMarkdown('<p><u>under</u></p>')).toBe('<u>under</u>');
  });

  test('walker preserves <mark> in storage → markdown', () => {
    expect(converter.storageToMarkdown('<p><mark>hi</mark></p>')).toBe('<mark>hi</mark>');
  });

  test('round-trip: H<sub>2</sub>O survives markdown → storage → markdown', () => {
    const md = 'H<sub>2</sub>O';
    expect(converter.storageToMarkdown(converter.markdownToStorage(md)).trim()).toBe(md);
  });

  test('round-trip: <mark>highlight</mark> survives markdown → storage → markdown', () => {
    const md = '<mark>highlight</mark>';
    expect(converter.storageToMarkdown(converter.markdownToStorage(md)).trim()).toBe(md);
  });

  test('round-trip: <u>under</u> survives markdown → storage → markdown', () => {
    const md = '<u>under</u>';
    expect(converter.storageToMarkdown(converter.markdownToStorage(md)).trim()).toBe(md);
  });

  test('round-trip: x<sup>2</sup> survives markdown → storage → markdown', () => {
    const md = 'x<sup>2</sup>';
    expect(converter.storageToMarkdown(converter.markdownToStorage(md)).trim()).toBe(md);
  });

  test('walker drops attributes on whitelisted tags (matches <details>/<summary> precedent)', () => {
    // Asymmetric with markdown→storage which preserves attributes; documenting
    // here so any future change is intentional rather than incidental.
    expect(converter.storageToMarkdown('<p><sub class="chem">2</sub></p>')).toBe('<sub>2</sub>');
  });

  test('attributes on whitelisted tags pass through markdown → storage', () => {
    const result = converter.markdownToStorage('<mark class="lit">x</mark>');
    expect(result).toContain('<mark class="lit">x</mark>');
  });

  test('whitelist does not allow non-listed tags through (e.g., <script> is escaped)', () => {
    const result = converter.markdownToStorage('<script>alert(1)</script>');
    expect(result).not.toContain('<script>');
    expect(result).toContain('&lt;script&gt;');
  });

  test('literal <u> inside inline code is escaped, not passed through', () => {
    const result = converter.markdownToStorage('`<u>x</u>`');
    expect(result).toContain('&lt;u&gt;x&lt;/u&gt;');
    expect(result).not.toMatch(/<u>x<\/u>/);
  });

  test('literal <u> inside fenced code is preserved as code body, not passthrough', () => {
    const result = converter.markdownToStorage('```\n<u>x</u>\n```');
    // Fenced code becomes a code macro with the literal source as plain-text-body.
    expect(result).toContain('<![CDATA[<u>x</u>]]>');
  });

  test('literal <u> inside 4-space indented code is preserved as code body', () => {
    // Regression guard: an earlier draft pre-stashed <u> with a regex that
    // ignored indented code blocks. The placeholder ended up inside the
    // rendered <pre><code>, the restored raw <u> was re-parsed as a real tag,
    // and convertCodeBlock's text-only collection silently emptied the body.
    const result = converter.markdownToStorage('    <u>x</u>');
    expect(result).toContain('<![CDATA[<u>x</u>]]>');
    expect(result).not.toContain('<![CDATA[]]>');
  });

  test('list-item continuation aligned to 4 spaces is NOT treated as code', () => {
    // Tokenizer-based detection must distinguish indented code blocks from
    // list-item continuations that happen to align to four spaces; otherwise
    // <u> in continuations would be wrongly stashed-and-escaped.
    const result = converter.markdownToStorage('- item1\n    <u>x</u>');
    expect(result).toContain('<u>x</u>');
    expect(result).not.toContain('&lt;u&gt;');
  });

  test('quoted attribute containing > is preserved verbatim', () => {
    // Regression guard: a `[^>]*` body in the whitelist regex stopped at the
    // first `>` inside the quoted value, leaving an incomplete tag that
    // collapsed to `<p></p>` and silently dropped the user content.
    const result = converter.markdownToStorage('<mark title="1>0">x</mark>');
    expect(result).toContain('<mark title="1>0">x</mark>');
  });

  test('single-quoted attribute is accepted (htmlToStorage normalizes to double-quote on output)', () => {
    const result = converter.markdownToStorage('<mark class=\'lit\'>y</mark>');
    expect(result).toContain('<mark class="lit">y</mark>');
  });

  test('angle-bracket autolinks are not mistaken for whitelisted tags', () => {
    // Regression guard: a plain `\b` boundary after the tag name allowed
    // markdown autolinks like `<u@example.com>` and `<sub:foo>` to be stashed
    // as if they were HTML tags, bypassing markdown-it's linkify path and
    // emitting bogus `<u@example.com></u@example.com>` pairs.
    const email = converter.markdownToStorage('<u@example.com>');
    expect(email).toContain('href="mailto:u@example.com"');
    expect(email).not.toMatch(/<u@example\.com>/);

    const uri = converter.markdownToStorage('<sub:foo>');
    expect(uri).toContain('href="sub:foo"');
    expect(uri).not.toMatch(/<sub:foo>/);
  });

  test('hyphenated custom-element-like names are NOT passed through (e.g., <u-foo>)', () => {
    // Tightened from the original `\b` behaviour: a custom element whose name
    // starts with `u`/`sub`/etc. is not really a `<u>` tag, so we let
    // markdown-it escape it like any other HTML.
    const result = converter.markdownToStorage('<u-foo>x</u-foo>');
    expect(result).toContain('&lt;u-foo&gt;');
    expect(result).not.toMatch(/<u-foo>/);
  });

  test('markdownToNativeStorage applies the same passthrough policy', () => {
    const result = converter.markdownToNativeStorage('H<sub>2</sub>O');
    expect(result).toContain('<sub>2</sub>');
  });
});

describe('MacroConverter <br> passthrough', () => {
  // `<br>` is the practical way to get a line break inside a table cell via
  // markdown, since markdown table grammar allows only inline text per cell.
  const converter = new MacroConverter({ isCloud: true });

  test('<br> in a table cell becomes self-closing storage XHTML instead of being escaped', () => {
    const md = '| 버전 | 변경 |\n| --- | --- |\n| v1 | 가<br>나<br>다 |';
    const result = converter.markdownToStorage(md);
    expect(result).toContain('<td><p>가<br />나<br />다</p></td>');
    expect(result).not.toContain('&lt;br&gt;');
  });

  test('<br/> and <br /> variants normalize to self-closing storage XHTML', () => {
    const result = converter.markdownToStorage('a<br/>b and c<br />d');
    expect(result).toContain('a<br />b and c<br />d');
    expect(result).not.toContain('&lt;br');
  });

  test('markdown hard breaks normalize to self-closing storage XHTML', () => {
    const markdown = [
      '# Lines paragraph',
      '**Test Line 1:** line 1  ',
      '**Test Line 2:** `line 2`  ',
      '**Test Line 3:** line 3'
    ].join('\n');

    const result = converter.markdownToStorage(markdown);

    expect(result).toContain('<strong>Test Line 1:</strong> line 1<br />');
    expect(result).toContain('<strong>Test Line 2:</strong> <code>line 2</code><br />');
    expect(result).not.toContain('<br>');
  });

  test('literal <br> inside inline code stays escaped, not passed through', () => {
    const result = converter.markdownToStorage('`<br>`');
    expect(result).toContain('&lt;br&gt;');
    expect(result).not.toMatch(/<br>/);
  });
});

describe('MacroConverter passthrough tags in link/image title attributes', () => {
  // Whitelisted inline tags (br|u|sub|sup|mark|details|summary) are stashed as
  // placeholders before rendering and restored across the whole HTML string.
  // When a placeholder lands inside an attribute value (a link/image `title`),
  // restoring the raw tag would inject unescaped `<>"&` and produce storage XML
  // that Confluence rejects. The restore step must XML-escape those, while
  // leaving body-text passthrough byte-identical (see the <br> passthrough suite
  // above, which must stay green).
  const converter = new MacroConverter({ isCloud: true });

  // Focused well-formedness check for this defect class: every attribute value
  // must be free of raw `<`/`>`. htmlparser2 (xmlMode) is too lenient to flag
  // these, so we scan attribute values directly.
  const assertAttrsWellFormed = (xml) => {
    const attrRe = /\b[\w:-]+\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = attrRe.exec(xml)) !== null) {
      expect(m[1]).not.toMatch(/[<>]/);
    }
  };

  test('link title with <br> is XML-escaped, not restored raw', () => {
    const result = converter.markdownToStorage('[x](https://example.com "<br>")');
    expect(result).toContain('title="&lt;br&gt;"');
    expect(result).not.toContain('title="<br>"');
    assertAttrsWellFormed(result);
  });

  test('image title with <sub>...</sub> is XML-escaped, not restored raw', () => {
    const result = converter.markdownToStorage('![img](https://example.com/i.png "cap<sub>x</sub>")');
    expect(result).toContain('title="cap&lt;sub&gt;x&lt;/sub&gt;"');
    expect(result).not.toContain('title="cap<sub>');
    assertAttrsWellFormed(result);
  });

  test('same tag in body AND title: body stays raw XHTML, title gets escaped', () => {
    const result = converter.markdownToStorage('Line a<br>b then [x](https://example.com "<br>")');
    // body passthrough unchanged (self-closed by markdown/storage pipeline)
    expect(result).toContain('a<br />b');
    // attribute context escaped
    expect(result).toContain('title="&lt;br&gt;"');
    assertAttrsWellFormed(result);
  });

  test('all seven whitelisted tags in a title attribute are escaped', () => {
    const tags = ['br', 'u', 'sub', 'sup', 'mark', 'details', 'summary'];
    for (const tag of tags) {
      const result = converter.markdownToStorage(`[x](https://example.com "a<${tag}>b")`);
      expect(result).toContain(`title="a&lt;${tag}&gt;b"`);
      assertAttrsWellFormed(result);
    }
  });

  test('output with escaped title parses as well-formed XML', () => {
    const htmlparser2 = require('../lib/html-dependencies').htmlparser2;
    const result = converter.markdownToStorage('![img](https://example.com/i.png "cap<sub>x</sub>") and text a<br>b');
    let error = null;
    const parser = new htmlparser2.Parser(
      { onerror: (e) => { error = e; } },
      { xmlMode: true, recognizeSelfClosing: true }
    );
    parser.write(`<root>${result}</root>`);
    parser.end();
    expect(error).toBeNull();
    // xmlMode is lenient about attribute contents, so also assert no raw
    // angle brackets survive inside any attribute value.
    assertAttrsWellFormed(result);
  });
});

describe('MacroConverter storageToMarkdown panel formatting', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('panel body does not produce extra `>` blank lines bracketing the content', () => {
    const storage = '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title">T</ac:parameter><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **T**\n>\n> body');
  });

  test('multi-paragraph panel body keeps inter-paragraph `>` separators', () => {
    const storage = '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title">T</ac:parameter><ac:rich-text-body><p>foo</p><p>bar</p></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **T**\n>\n> foo\n>\n> bar');
  });
});

describe('MacroConverter storageToMarkdown empty/missing macro parameters', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('anchor with no ac:parameter is dropped entirely', () => {
    const storage = '<ac:structured-macro ac:name="anchor"></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('');
  });

  test('anchor with empty ac:parameter is dropped entirely', () => {
    const storage = '<ac:structured-macro ac:name="anchor"><ac:parameter ac:name=""></ac:parameter></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('');
  });

  test('anchor with whitespace-only id is dropped entirely', () => {
    const storage = '<ac:structured-macro ac:name="anchor"><ac:parameter ac:name="">   </ac:parameter></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('');
  });

  test('panel without title parameter emits body-only blockquote (no empty bold line)', () => {
    const storage = '<ac:structured-macro ac:name="panel"><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> body');
  });

  test('panel with empty title parameter emits body-only blockquote', () => {
    const storage = '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title"></ac:parameter><ac:rich-text-body><p>body</p></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> body');
  });

  test('panel with title but no body emits header-only blockquote', () => {
    const storage = '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title">T</ac:parameter></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **T**');
  });

  test('panel with neither title nor body is dropped entirely', () => {
    const storage = '<ac:structured-macro ac:name="panel"></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('');
  });

  test('expand with empty title parameter falls through to <details> block', () => {
    const storage = '<ac:structured-macro ac:name="expand">'
      + '<ac:parameter ac:name="title"></ac:parameter>'
      + '<ac:rich-text-body><p>Body</p></ac:rich-text-body>'
      + '</ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toContain('**EXPAND:');
    expect(result).toContain('<details>');
    expect(result).toContain('<summary>Expand Details</summary>');
    expect(result).toContain('Body');
  });

  test('expand with whitespace-only title parameter falls through to <details> block', () => {
    const storage = '<ac:structured-macro ac:name="expand">'
      + '<ac:parameter ac:name="title">   </ac:parameter>'
      + '<ac:rich-text-body><p>Body</p></ac:rich-text-body>'
      + '</ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).not.toContain('**EXPAND:');
    expect(result).toContain('<details>');
  });

  test('shared-block with empty key emits header without colon suffix', () => {
    const storage = '<ac:structured-macro ac:name="shared-block">'
      + '<ac:parameter ac:name="shared-block-key"></ac:parameter>'
      + '<ac:rich-text-body><p>Inside</p></ac:rich-text-body>'
      + '</ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **Shared Block**\n>\n> Inside');
  });

  test('shared-block with whitespace-only key emits header without colon suffix', () => {
    const storage = '<ac:structured-macro ac:name="shared-block">'
      + '<ac:parameter ac:name="shared-block-key">   </ac:parameter>'
      + '<ac:rich-text-body><p>Inside</p></ac:rich-text-body>'
      + '</ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **Shared Block**\n>\n> Inside');
  });

  test('shared-block with neither key nor body is dropped entirely', () => {
    const storage = '<ac:structured-macro ac:name="shared-block">'
      + '<ac:parameter ac:name="shared-block-key"></ac:parameter>'
      + '</ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('');
  });

  test('shared-block with key but no body emits header-only blockquote', () => {
    const storage = '<ac:structured-macro ac:name="shared-block">'
      + '<ac:parameter ac:name="shared-block-key">K</ac:parameter>'
      + '</ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **Shared Block: K**');
  });

  test('include-shared-block with empty key drops the colon-key suffix before page note', () => {
    const storage = '<ac:structured-macro ac:name="include-shared-block">'
      + '<ac:parameter ac:name="shared-block-key"></ac:parameter>'
      + '<ac:parameter ac:name="page">'
      + '<ac:link><ri:page ri:content-title="SomePage"/></ac:link>'
      + '</ac:parameter>'
      + '</ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**Include Shared Block** (from page: SomePage');
    expect(result).not.toContain('**: ');
  });

  test('include-shared-block with key keeps the colon-key suffix', () => {
    const storage = '<ac:structured-macro ac:name="include-shared-block">'
      + '<ac:parameter ac:name="shared-block-key">K</ac:parameter>'
      + '<ac:parameter ac:name="page">'
      + '<ac:link><ri:page ri:content-title="SomePage"/></ac:link>'
      + '</ac:parameter>'
      + '</ac:structured-macro>';
    const result = converter.storageToMarkdown(storage);
    expect(result).toContain('**Include Shared Block**: K (from page: SomePage');
  });
});

describe('MacroConverter storageToMarkdown fenced code preserves indentation', () => {
  const converter = new MacroConverter({ isCloud: true });
  const codeMacro = (lang, body) =>
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">${lang}</ac:parameter><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;

  test('leading 4-space indent in fenced code is preserved', () => {
    const storage = codeMacro('python', 'def foo():\n    return 1');
    expect(converter.storageToMarkdown(storage)).toBe('```python\ndef foo():\n    return 1\n```');
  });

  test('nested 8-space indent in fenced code is preserved', () => {
    const storage = codeMacro('python', 'def foo():\n    if x:\n        return 1');
    expect(converter.storageToMarkdown(storage)).toBe('```python\ndef foo():\n    if x:\n        return 1\n```');
  });

  test('tab indent in fenced code is preserved', () => {
    const storage = codeMacro('go', 'func f() {\n\treturn 1\n}');
    expect(converter.storageToMarkdown(storage)).toBe('```go\nfunc f() {\n\treturn 1\n}\n```');
  });

  test('inline multi-space inside fenced code is preserved', () => {
    const storage = codeMacro('text', 'a    b    c');
    expect(converter.storageToMarkdown(storage)).toBe('```text\na    b    c\n```');
  });

  test('mermaid macro indent is preserved', () => {
    const storage = '<ac:structured-macro ac:name="mermaid-macro"><ac:plain-text-body><![CDATA[graph TD\n    A --> B\n    A --> C]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('```mermaid\ngraph TD\n    A --> B\n    A --> C\n```');
  });

  test('plantuml macro basic conversion', () => {
    const storage = '<ac:structured-macro ac:name="plantuml"><ac:plain-text-body><![CDATA[@startuml\nAlice -> Bob: Hello\nBob --> Alice: Hi\n@enduml]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('```plantuml\n@startuml\nAlice -> Bob: Hello\nBob --> Alice: Hi\n@enduml\n```');
  });

  test('plantuml macro with backticks in content uses adequate fence', () => {
    const storage = '<ac:structured-macro ac:name="plantuml"><ac:plain-text-body><![CDATA[@startuml\n:``Main Process``;\n@enduml]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('```plantuml\n@startuml\n:``Main Process``;\n@enduml\n```');
  });

  test('plantuml macro with surrounding content is separated by blank lines', () => {
    const storage = '<p>Before</p><ac:structured-macro ac:name="plantuml"><ac:plain-text-body><![CDATA[@startuml\nA -> B\n@enduml]]></ac:plain-text-body></ac:structured-macro><p>After</p>';
    expect(converter.storageToMarkdown(storage)).toBe('Before\n\n```plantuml\n@startuml\nA -> B\n@enduml\n```\n\nAfter');
  });

  test('non-fence content still has leading whitespace stripped', () => {
    const storage = '<p>    hello world</p>';
    expect(converter.storageToMarkdown(storage)).toBe('hello world');
  });

  test('cleanup still applies between fenced blocks', () => {
    const storage = `<p>    para</p>${codeMacro('py', 'x = 1')}<p>    para2</p>`;
    expect(converter.storageToMarkdown(storage)).toBe('para\n\n```py\nx = 1\n```\n\npara2');
  });

  test('# comment lines inside fenced code do not trigger header blank-line rule', () => {
    const storage = codeMacro('python', '# comment\nx = 1');
    expect(converter.storageToMarkdown(storage)).toBe('```python\n# comment\nx = 1\n```');
  });

  test('trailing whitespace inside fenced code is preserved', () => {
    const storage = codeMacro('py', 'x = 1   \ny = 2   ');
    expect(converter.storageToMarkdown(storage)).toBe('```py\nx = 1   \ny = 2   \n```');
  });

  test('consecutive blank lines inside fenced code are preserved (no 3+ collapse)', () => {
    const storage = codeMacro('text', 'a\n\n\n\nb');
    expect(converter.storageToMarkdown(storage)).toBe('```text\na\n\n\n\nb\n```');
  });
});

describe('MacroConverter storageToMarkdown dynamic fence sizing', () => {
  const converter = new MacroConverter({ isCloud: true });
  const codeMacro = (lang, body) =>
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">${lang}</ac:parameter><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;

  test('payload containing ``` uses a 4-backtick fence (CommonMark-safe)', () => {
    const storage = codeMacro('md', 'before\n```\nafter');
    expect(converter.storageToMarkdown(storage)).toBe('````md\nbefore\n```\nafter\n````');
  });

  test('payload containing a 4-backtick run uses a 5-backtick fence', () => {
    const storage = codeMacro('md', 'x ```` y');
    expect(converter.storageToMarkdown(storage)).toBe('`````md\nx ```` y\n`````');
  });

  test('payload with &#96; decimal entities for backticks sizes fence after decode', () => {
    const storage = codeMacro('md', 'before\n&#96;&#96;&#96;\nafter');
    expect(converter.storageToMarkdown(storage)).toBe('````md\nbefore\n```\nafter\n````');
  });

  test('payload with &#x60; hex entities for backticks sizes fence after decode', () => {
    const storage = codeMacro('md', 'before\n&#x60;&#x60;&#x60;\nafter');
    expect(converter.storageToMarkdown(storage)).toBe('````md\nbefore\n```\nafter\n````');
  });

  test('mermaid payload containing ``` uses a 4-backtick fence', () => {
    const storage = '<ac:structured-macro ac:name="mermaid-macro"><ac:plain-text-body><![CDATA[graph TD\n    A["literal ```"] --> B]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('````mermaid\ngraph TD\n    A["literal ```"] --> B\n````');
  });

  test('plantuml payload containing ``` uses a 4-backtick fence', () => {
    const storage = '<ac:structured-macro ac:name="plantuml"><ac:plain-text-body><![CDATA[@startuml\n:```Main Process```;\n@enduml]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('````plantuml\n@startuml\n:```Main Process```;\n@enduml\n````');
  });

  test('prose with mid-line ``` before a code macro does not steal fence boundary', () => {
    const storage = `<p>literal \`\`\` marker</p>${codeMacro('js', 'const x = 1;')}<p>tail</p>`;
    expect(converter.storageToMarkdown(storage)).toBe('literal ``` marker\n\n```js\nconst x = 1;\n```\n\ntail');
  });

  test('prose with mid-line ``` before a code macro preserves the code body indent', () => {
    const storage = `<p>before \`\`\` after</p>${codeMacro('py', 'def foo():\n    return 1')}`;
    expect(converter.storageToMarkdown(storage)).toBe('before ``` after\n\n```py\ndef foo():\n    return 1\n```');
  });
});

describe('MacroConverter integration smoke tests', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('code fence with literal HTML adjacent to an INFO marker does not corrupt either', () => {
    // Regression for the CDATA-confused-by-blockquote-literal class: a code
    // block whose body contains `<blockquote>` literal text used to derail
    // the regex blockquote walker for any real blockquote that followed.
    const result = converter.markdownToStorage(
      '```html\n<blockquote>code</blockquote>\n```\n\n> **INFO**\n> after code'
    );
    expect(result).toContain('<![CDATA[<blockquote>code</blockquote>]]>');
    expect(result).toContain('<ac:structured-macro ac:name="info">');
    expect(result).toContain('after code');
  });

  test('htmlToConfluenceStorage transforms raw HTML directly (public CLI/API path)', () => {
    // `confluence convert --input-format html` and `--format html` go through
    // this method without first rendering markdown-it, so it must convert
    // structural HTML on its own.
    const html = '<blockquote>\n<p><strong>WARNING</strong></p>\n<p>raw html input</p>\n</blockquote>';
    const result = converter.htmlToConfluenceStorage(html);
    expect(result).toContain('<ac:structured-macro ac:name="warning">');
    expect(result).toContain('raw html input');
    expect(result).not.toContain('<strong>WARNING</strong>');
  });

  test('task list checkboxes survive as literal text — push-side write is not implemented', () => {
    // Locks the current limitation. If/when a future change adds proper
    // ac:task-list emission, this test will fail and signal the change.
    const result = converter.markdownToStorage('- [ ] open\n- [x] done');
    expect(result).toContain('<li><p>[ ] open</p></li>');
    expect(result).toContain('<li><p>[x] done</p></li>');
    expect(result).not.toContain('ac:task-list');
  });

  test('table cells receive `<p>` wrap for single-line content', () => {
    // V1's `<td>(.*?)</td>` non-greedy regex wrapped single-line cells in
    // `<p>`; the walker reproduces that for byte parity.
    const result = converter.markdownToStorage('| h |\n|---|\n| c |');
    expect(result).toContain('<th><p>h</p></th>');
    expect(result).toContain('<td><p>c</p></td>');
  });
});

describe('markdown with details/summary', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('details in markdown converts to expand macro', () => {
    const md = `<details>
<summary>Show more</summary>

Hidden paragraph

</details>`;
    const out = converter.markdownToStorage(md);
    expect(out).toContain('<ac:structured-macro ac:name="expand">');
    expect(out).toContain('<ac:parameter ac:name="title">Show more</ac:parameter>');
    expect(out).toContain('Hidden paragraph');
  });

  test('details with code block inside', () => {
    const md = `<details>
<summary>View code</summary>

\`\`\`javascript
console.log("test");
\`\`\`

</details>`;
    const out = converter.markdownToStorage(md);
    expect(out).toContain('<ac:structured-macro ac:name="expand">');
    expect(out).toContain('<ac:structured-macro ac:name="code">');
    expect(out).toContain('console.log');
  });
});

describe('MacroConverter markdownToStorage plantuml code blocks', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('basic plantuml fenced code block produces plantuml macro', () => {
    const result = converter.markdownToStorage('```plantuml\n@startuml\nA -> B\n@enduml\n```');
    expect(result).toContain('<ac:structured-macro ac:name="plantuml">');
    expect(result).toContain('<![CDATA[@startuml\nA -> B\n@enduml]]>');
    expect(result).not.toContain('ac:parameter ac:name="language"');
  });

  test('plantuml block surrounded by content is separated correctly', () => {
    const result = converter.markdownToStorage('Before\n\n```plantuml\nA -> B\n```\n\nAfter');
    expect(result).toContain('<ac:structured-macro ac:name="plantuml">');
    expect(result).toContain('<![CDATA[A -> B]]>');
    expect(result).toContain('Before');
    expect(result).toContain('After');
  });

  test('other languages still produce code macro with language param', () => {
    const result = converter.markdownToStorage('```python\nx = 1\n```');
    expect(result).toContain('<ac:structured-macro ac:name="code">');
    expect(result).toContain('<ac:parameter ac:name="language">python</ac:parameter>');
    expect(result).not.toContain('ac:name="plantuml"');
  });
});

describe('MacroConverter markdownToStorage plantuml format selection', () => {
  const source = '@startuml\nA -> B: hello\n@enduml';

  const paramValue = (storage, name) => {
    const match = storage.match(new RegExp(`<ac:parameter ac:name="${name}">([\\s\\S]*?)</ac:parameter>`));
    return match ? match[1] : null;
  };

  test('default format emits the plain-text plantuml macro', () => {
    const converter = new MacroConverter({ isCloud: true });
    const result = converter.markdownToStorage(`\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060`);
    expect(result).toContain('<ac:structured-macro ac:name="plantuml">');
    expect(result).toContain(`<![CDATA[${source}]]>`);
    expect(result).not.toContain('plantumlcloud');
  });

  test('plantumlcloud format emits the parameter-based macro with decodable data', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    const result = converter.markdownToStorage(`\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060`);
    expect(result).toContain('<ac:structured-macro ac:name="plantumlcloud">');
    expect(result).not.toContain('ac:plain-text-body');
    expect(paramValue(result, 'data')).toBeTruthy();
    expect(decodePlantuml(paramValue(result, 'data'))).toBe(source);
  });

  test('plantumlcloud macro carries the documented parameter set', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    const result = converter.markdownToStorage('\u0060\u0060\u0060plantuml\nA -> B\n\u0060\u0060\u0060');
    expect(paramValue(result, 'toolbar')).toBe('bottom');
    expect(paramValue(result, 'filename')).toBe('plantuml-diagram-1.svg');
    expect(paramValue(result, 'compressed')).toBe('true');
    expect(paramValue(result, 'revision')).toBe('1');
    expect(result).not.toContain('ac:name="originalWidth"');
    expect(result).not.toContain('ac:name="originalHeight"');
  });

  test('diagram filenames increment per conversion', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    const result = converter.markdownToStorage(
      '\u0060\u0060\u0060plantuml\nA -> B\n\u0060\u0060\u0060\n\ntext\n\n\u0060\u0060\u0060plantuml\nC -> D\n\u0060\u0060\u0060'
    );
    expect(result).toContain('>plantuml-diagram-1.svg<');
    expect(result).toContain('>plantuml-diagram-2.svg<');
  });

  test('filenames restart at 1 for a new conversion', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    converter.markdownToStorage('\u0060\u0060\u0060plantuml\nA -> B\n\u0060\u0060\u0060');
    const result = converter.markdownToStorage('\u0060\u0060\u0060plantuml\nA -> B\n\u0060\u0060\u0060');
    expect(result).toContain('>plantuml-diagram-1.svg<');
    expect(result).not.toContain('>plantuml-diagram-2.svg<');
  });

  test('surrounding content is preserved in plantumlcloud mode', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    const result = converter.markdownToStorage('Before\n\n\u0060\u0060\u0060plantuml\nA -> B\n\u0060\u0060\u0060\n\nAfter');
    expect(result).toContain('Before');
    expect(result).toContain('After');
    expect(result).toContain('<ac:structured-macro ac:name="plantumlcloud">');
  });

  test('non-plantuml fences are unaffected by the plantumlcloud format', () => {
    const converter = new MacroConverter({ isCloud: true, plantumlFormat: 'plantumlcloud' });
    const result = converter.markdownToStorage('\u0060\u0060\u0060python\nx = 1\n\u0060\u0060\u0060');
    expect(result).toContain('<ac:structured-macro ac:name="code">');
    expect(result).toContain('<ac:parameter ac:name="language">python</ac:parameter>');
  });
});

describe('MacroConverter storageToMarkdown plantumlcloud macros', () => {
  const converter = new MacroConverter({ isCloud: true });

  const cloudMacro = (data) => `<ac:structured-macro ac:name="plantumlcloud"><ac:parameter ac:name="toolbar">bottom</ac:parameter><ac:parameter ac:name="filename">plantuml-diagram-1.svg</ac:parameter><ac:parameter ac:name="data">${data}</ac:parameter><ac:parameter ac:name="compressed">true</ac:parameter><ac:parameter ac:name="revision">1</ac:parameter></ac:structured-macro>`;

  test('compressed payload is inflated back into a plantuml fence', () => {
    const source = '@startuml\nAlice -> Bob: Authentication Request\n@enduml';
    expect(converter.storageToMarkdown(cloudMacro(encodePlantuml(source))))
      .toBe(`\n\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060\n`.trim());
  });

  test('uncompressed-looking payload is preserved verbatim', () => {
    const source = '@startuml\nX -> Y: plain\n@enduml';
    expect(converter.storageToMarkdown(cloudMacro(source)))
      .toBe(`\n\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060\n`.trim());
  });

  test('optional vendor parameters are ignored', () => {
    const source = '@startuml\nA -> B\n@enduml';
    const storage = `<ac:structured-macro ac:name="plantumlcloud"><ac:parameter ac:name="toolbar">none</ac:parameter><ac:parameter ac:name="filename">My FSM diagram.svg</ac:parameter><ac:parameter ac:name="originalHeight">913</ac:parameter><ac:parameter ac:name="data">${encodePlantuml(source)}</ac:parameter><ac:parameter ac:name="compressed">true</ac:parameter><ac:parameter ac:name="originalWidth">942</ac:parameter><ac:parameter ac:name="revision">1</ac:parameter></ac:structured-macro>`;
    expect(converter.storageToMarkdown(storage))
      .toBe(`\n\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060\n`.trim());
  });

  test('undecodable payload falls back to the raw value', () => {
    expect(converter.storageToMarkdown(cloudMacro('not-a-valid-payload')))
      .toBe('\n\u0060\u0060\u0060plantuml\nnot-a-valid-payload\n\u0060\u0060\u0060\n'.trim());
  });

  test('backtick-heavy content gets a longer fence', () => {
    const source = '@startuml\n:``\u0060\u0060\u0060deep``;\n@enduml';
    const result = converter.storageToMarkdown(cloudMacro(encodePlantuml(source)));
    expect(result).toContain('\u0060\u0060\u0060\u0060plantuml');
    expect(result).toContain(source);
  });

  test('surrounding content is preserved', () => {
    const source = '@startuml\nA -> B\n@enduml';
    const storage = `<p>Before</p>${cloudMacro(encodePlantuml(source))}<p>After</p>`;
    expect(converter.storageToMarkdown(storage))
      .toBe(`Before\n\n\u0060\u0060\u0060plantuml\n${source}\n\u0060\u0060\u0060\n\nAfter`.trim());
  });
});

describe('markdown with HTML blocks', () => {
  const converter = new MacroConverter({ isCloud: true });

  test('SVG in markdown wraps in HTML macro', () => {
    const md = `<svg width="50" height="50">
  <circle cx="25" cy="25" r="20"/>
</svg>`;
    const out = converter.markdownToStorage(md);
    expect(out).toContain('<ac:structured-macro ac:name="html"');
    expect(out).toContain('<![CDATA[<svg');
  });
});

describe('MacroConverter storageToMarkdown nested lists (#238)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const codeMacro = (lang, body) =>
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">${lang}</ac:parameter><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;

  test('issue repro: mixed ol/ul nesting from markdownToStorage output', () => {
    const storage = '<ol>\n<li>Parent 1\n<ol>\n<li><p>Child 1.1</p></li>\n<li><p>Child 1.2</p></li>\n</ol>\n</li>\n'
      + '<li>Parent 2\n<ul>\n<li><p>Child 2.1</p></li>\n<li><p>Child 2.2</p></li>\n</ul>\n</li>\n</ol>';
    expect(converter.storageToMarkdown(storage)).toBe(
      '1. Parent 1\n   1. Child 1.1\n   2. Child 1.2\n2. Parent 2\n   - Child 2.1\n   - Child 2.2',
    );
  });

  test('Confluence editor shape: <li><p>Parent</p><ul>…</ul></li>', () => {
    const storage = '<ul><li><p>Parent</p><ul><li><p>Child</p></li></ul></li><li><p>Next</p></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Parent\n  - Child\n- Next');
  });

  test('three levels indent to each content column', () => {
    const storage = '<ul><li>L1<ul><li>L2<ol><li>L3</li></ol></li></ul></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- L1\n  - L2\n    1. L3');
  });

  test('ordered marker width sets child indent (10. → 4 spaces)', () => {
    const items = Array.from({ length: 9 }, (_, i) => `<li>i${i + 1}</li>`).join('');
    const storage = `<ol>${items}<li>ten<ul><li>sub</li></ul></li></ol>`;
    const head = Array.from({ length: 9 }, (_, i) => `${i + 1}. i${i + 1}`).join('\n');
    expect(converter.storageToMarkdown(storage)).toBe(`${head}\n10. ten\n    - sub`);
  });

  test('pretty-printed storage whitespace does not leak into items', () => {
    const storage = '<ul>\n  <li>\n    <p>Parent</p>\n    <ul>\n      <li><p>Child</p></li>\n    </ul>\n  </li>\n</ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Parent\n  - Child');
  });

  test('paragraph after a nested list stays in the parent item', () => {
    const storage = '<ul><li><p>Parent</p><ul><li>Child</li></ul><p>After</p></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Parent\n  - Child\n\n  After');
  });

  test('multiple paragraphs in one item become a loose item', () => {
    const storage = '<ul><li><p>Para 1</p><p>Para 2</p></li><li><p>Next</p></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Para 1\n\n  Para 2\n- Next');
  });

  test('code macro inside a nested item keeps its body verbatim', () => {
    const storage = `<ul><li>L1<ul><li><p>L2</p>${codeMacro('js', 'x  =  1\n    y')}</li></ul></li></ul>`;
    expect(converter.storageToMarkdown(storage)).toBe(
      '- L1\n  - L2\n\n    ```js\n    x  =  1\n        y\n    ```',
    );
  });

  test('callout inside an item is indented as a block', () => {
    const storage = '<ul><li><p>Step</p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Note</p></ac:rich-text-body></ac:structured-macro></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Step\n\n  > **INFO**\n  > Note');
  });

  test('nested list inside a callout keeps quote prefix and indent', () => {
    const storage = '<ac:structured-macro ac:name="info"><ac:rich-text-body><ul><li>a<ul><li>b</li></ul></li></ul></ac:rich-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(storage)).toBe('> **INFO**\n> - a\n>   - b');
  });

  test('flat items keep inline whitespace collapse', () => {
    expect(converter.storageToMarkdown('<ul><li>a\n  b <strong>c</strong></li></ul>')).toBe('- a b **c**');
  });

  test('list inside a table cell is still flattened to one line', () => {
    const storage = '<table><tbody><tr><th>h</th></tr><tr><td><ul><li>a<ul><li>b</li></ul></li></ul></td></tr></tbody></table>';
    expect(converter.storageToMarkdown(storage)).toBe('| h |\n| --- |\n| - a - b |');
  });

  test('markdown → storage → markdown round-trip preserves nesting', () => {
    const md = '1. Parent 1\n   1. Child 1.1\n   2. Child 1.2\n2. Parent 2\n   - Child 2.1\n   - Child 2.2';
    const storage1 = converter.markdownToStorage(md);
    const md2 = converter.storageToMarkdown(storage1);
    expect(md2).toBe(md);
    expect(converter.markdownToStorage(md2)).toBe(storage1);
  });

  describe('code macro as the first block of an item', () => {
    const roundTrip = (storage) => {
      const md = converter.storageToMarkdown(storage);
      const storage1 = converter.markdownToStorage(md);
      const md2 = converter.storageToMarkdown(storage1);
      expect(md2).toBe(md);
      expect(converter.markdownToStorage(md2)).toBe(storage1);
      return md;
    };

    test('flat item keeps the body byte-exact', () => {
      const md = roundTrip(`<ul><li>${codeMacro('js', 'a  =  1\n\tb')}</li></ul>`);
      expect(md).toBe('- ```js\n  a  =  1\n  \tb\n  ```');
    });

    test('nested item keeps the body byte-exact', () => {
      const md = roundTrip(`<ul><li><p>P</p><ul><li>${codeMacro('js', 'a  =  1')}</li></ul></li></ul>`);
      expect(md).toBe('- P\n  - ```js\n    a  =  1\n    ```');
    });

    test('10. marker indents the body by 4', () => {
      const items = Array.from({ length: 9 }, (_, i) => `<li>i${i + 1}</li>`).join('');
      const md = roundTrip(`<ol>${items}<li>${codeMacro('js', 'a  =  1')}</li></ol>`);
      expect(md.split('\n').slice(-3).join('\n')).toBe('10. ```js\n    a  =  1\n    ```');
    });
  });

  test('code in a nested item keeps blank, whitespace-only and tab lines', () => {
    const storage = `<ul><li>P<ul><li><p>Q</p>${codeMacro('py', 'a\n\n   \n\tb  c')}</li></ul></li></ul>`;
    expect(converter.storageToMarkdown(storage)).toBe(
      '- P\n  - Q\n\n    ```py\n    a\n\n       \n    \tb  c\n    ```',
    );
  });

  describe('literal U+E000 / U+E001 in content survive the list-indent sentinel', () => {
    const E0 = '\uE000';
    const E1 = '\uE001';

    test('prose text, including an escape-lookalike sequence', () => {
      expect(converter.storageToMarkdown(`<p>a${E0}b${E1}c${E1}s</p>`)).toBe(`a${E0}b${E1}c${E1}s`);
    });

    test('numeric entity references', () => {
      expect(converter.storageToMarkdown('<p>&#xE000;&#57345;</p>')).toBe(`${E0}${E1}`);
    });

    test('code body', () => {
      expect(converter.storageToMarkdown(codeMacro('', `x${E0}y${E1}e`))).toBe(`\`\`\`\nx${E0}y${E1}e\n\`\`\``);
    });

    test('table cell', () => {
      expect(converter.storageToMarkdown(`<table><tr><td>t${E0}d</td></tr></table>`)).toBe(`| t${E0}d |\n| --- |`);
    });

    test('task body', () => {
      const storage = `<ac:task-list><ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>k${E0}${E1}</ac:task-body></ac:task></ac:task-list>`;
      expect(converter.storageToMarkdown(storage)).toBe(`- [ ] k${E0}${E1}`);
    });

    test('nested list items', () => {
      expect(converter.storageToMarkdown(`<ul><li>l${E0}i<ul><li>n${E1}</li></ul></li></ul>`))
        .toBe(`- l${E0}i\n  - n${E1}`);
    });

    test('include page title in the URL is percent-encoded from the raw title', () => {
      const storage = `<ac:structured-macro ac:name="include"><ac:parameter ac:name=""><ac:link><ri:page ri:space-key="~u" ri:content-title="T${E0}"/></ac:link></ac:parameter></ac:structured-macro>`;
      expect(converter.storageToMarkdown(storage)).toContain(`[T${E0}](/display/~u/T%EE%80%80)`);
    });

    test('inflated plantumlcloud source', () => {
      const data = encodePlantuml(`@startuml\nA${E0}B\n@enduml`);
      const storage = `<ac:structured-macro ac:name="plantumlcloud"><ac:parameter ac:name="data">${data}</ac:parameter></ac:structured-macro>`;
      expect(converter.storageToMarkdown(storage)).toBe(`\`\`\`plantuml\n@startuml\nA${E0}B\n@enduml\n\`\`\``);
    });
  });

  test('inline anchor / status macros stay on the lead-in line', () => {
    const storage = '<ul><li>Before <ac:structured-macro ac:name="anchor"><ac:parameter ac:name="">id1</ac:parameter></ac:structured-macro> mid '
      + '<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">OK</ac:parameter></ac:structured-macro> after</li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- Before **ANCHOR: id1** mid **OK** after');
  });

  test('item containing only a nested list', () => {
    expect(converter.storageToMarkdown('<ul><li><ul><li>inner</li></ul></li></ul>')).toBe('- - inner');
  });

  test('ac:task-list nested in a list item', () => {
    const storage = '<ul><li>P<ac:task-list><ac:task><ac:task-status>complete</ac:task-status><ac:task-body>T</ac:task-body></ac:task></ac:task-list></li></ul>';
    expect(converter.storageToMarkdown(storage)).toBe('- P\n  - [x] T');
  });

  describe('nested task lists', () => {
    const task = (status, body) => `<ac:task><ac:task-status>${status}</ac:task-status><ac:task-body>${body}</ac:task-body></ac:task>`;
    const taskList = (...children) => `<ac:task-list>${children.join('')}</ac:task-list>`;
    const code = '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">js</ac:parameter>'
      + '<ac:plain-text-body><![CDATA[a  =  1]]></ac:plain-text-body></ac:structured-macro>';

    test('task list inside a task body', () => {
      const storage = taskList(task('incomplete', `Parent${taskList(task('complete', 'Child'))}`));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] Parent\n  - [x] Child');
    });

    test('sibling task list nests under the preceding task (Cloud editor form)', () => {
      const storage = taskList(
        task('incomplete', '<span class="placeholder-inline-tasks">A</span>'),
        '\n',
        taskList(task('complete', 'B'), taskList(task('incomplete', 'B1'))),
        task('incomplete', 'C'),
      );
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] A\n  - [x] B\n    - [ ] B1\n- [ ] C');
    });

    test('sibling task list with no preceding task stays at the same level', () => {
      const storage = taskList(taskList(task('complete', 'orphan'), taskList(task('incomplete', 'sub'))), task('incomplete', 'A'));
      expect(converter.storageToMarkdown(storage)).toBe('- [x] orphan\n  - [ ] sub\n- [ ] A');
    });

    test('nested lists in the body and as siblings stay one tight list', () => {
      const storage = taskList(
        task('incomplete', `A${taskList(task('complete', 'B'))}`),
        taskList(task('complete', 'C')),
        taskList(task('incomplete', 'D')),
      );
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] A\n  - [x] B\n  - [x] C\n  - [ ] D');
    });

    test('empty parent with nested tasks keeps the checkbox on its own line', () => {
      const storage = taskList(task('incomplete', ''), taskList(task('complete', 'B')));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ]\n  - [x] B');
    });

    test('body starting with a code macro puts the fence right under the checkbox', () => {
      const storage = taskList(task('incomplete', code));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ]\n  ```js\n  a  =  1\n  ```');
    });

    test('body starting with a callout puts the quote right under the checkbox', () => {
      const info = '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>n</p></ac:rich-text-body></ac:structured-macro>';
      expect(converter.storageToMarkdown(taskList(task('incomplete', info)))).toBe('- [ ]\n  > **INFO**\n  > n');
    });

    test('body starting with <hr/> uses *** so `[ ]` is not a setext heading', () => {
      const storage = taskList(task('incomplete', '<hr/>x'));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ]\n  ***\n\n  x');
    });

    test('body starting with a block that cannot interrupt a paragraph keeps the checkbox inline', () => {
      expect(converter.storageToMarkdown(taskList(task('incomplete', '<pre>raw</pre>')))).toBe('- [ ] raw');
      const expand = '<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">T</ac:parameter>'
        + '<ac:rich-text-body><p>in</p></ac:rich-text-body></ac:structured-macro>';
      expect(converter.storageToMarkdown(taskList(task('incomplete', expand))))
        .toBe('- [ ] **EXPAND: T**\n\n  in\n\n  **EXPAND_END**');
    });

    describe('round-trip is stable for every kind of first block', () => {
      const firstBlocks = {
        code,
        pre: '<pre>raw</pre>',
        heading: '<h2>H</h2>',
        table: '<table><tr><th>h</th></tr><tr><td>c</td></tr></table>',
        blockquote: '<blockquote><p>q</p></blockquote>',
        info: '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>n</p></ac:rich-text-body></ac:structured-macro>',
        hr: '<hr/>',
        list: '<ul><li>b</li></ul>',
        taskList: taskList(task('complete', 'B')),
      };
      for (const [kind, block] of Object.entries(firstBlocks)) {
        for (const [shape, rest] of [['tight', ''], ['loose', '<p>after</p>']]) {
          test(`${kind} (${shape})`, () => {
            const md1 = converter.storageToMarkdown(taskList(task('incomplete', block + rest)));
            const storage1 = converter.markdownToStorage(md1);
            const md2 = converter.storageToMarkdown(storage1);
            expect(md2).toBe(md1);
            expect(converter.markdownToStorage(md2)).toBe(storage1);
          });
        }
      }
    });

    test('bare `[ ]` paragraph before ordinary text in a plain list item is left alone', () => {
      expect(converter.storageToMarkdown('<ul><li><p>[ ]</p><p>para</p></li></ul>')).toBe('- [ ]\n\n  para');
    });

    test('multi-paragraph body becomes a loose item', () => {
      const storage = taskList(task('incomplete', '<p>Para  1</p><p>Para 2</p>'), task('complete', 'Next'));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] Para 1\n\n  Para 2\n- [x] Next');
    });

    test('empty task without nested content is still skipped', () => {
      const storage = taskList(task('incomplete', ' '), task('complete', 'x'));
      expect(converter.storageToMarkdown(storage)).toBe('- [x] x');
    });

    test('inline body whitespace is still collapsed', () => {
      const storage = taskList(task('incomplete', 'a\n   b <strong>c</strong>'));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] a b **c**');
    });

    test('code macro in a task body becomes an indented fence', () => {
      const storage = taskList(task('incomplete', `Run${code}`));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] Run\n\n  ```js\n  a  =  1\n  ```');
    });

    test('regular list inside a task body', () => {
      const storage = taskList(task('incomplete', 'A<ul><li>b</li></ul>'));
      expect(converter.storageToMarkdown(storage)).toBe('- [ ] A\n  - b');
    });

    test('nested task list inside a list item', () => {
      const storage = `<ul><li>P${taskList(task('incomplete', `T${taskList(task('complete', 'U'))}`))}</li></ul>`;
      expect(converter.storageToMarkdown(storage)).toBe('- P\n  - [ ] T\n    - [x] U');
    });

    test('nested task list inside a callout keeps quote prefix and indent', () => {
      const storage = '<ac:structured-macro ac:name="info"><ac:rich-text-body>'
        + `${taskList(task('incomplete', `A${taskList(task('complete', 'B'))}`))}</ac:rich-text-body></ac:structured-macro>`;
      expect(converter.storageToMarkdown(storage)).toBe('> **INFO**\n> - [ ] A\n>   - [x] B');
    });

    test('nested task lists inside a table cell are flattened to one line', () => {
      const inBody = taskList(task('incomplete', `A${taskList(task('complete', 'B'))}`));
      const sibling = taskList(task('incomplete', 'C'), taskList(task('complete', 'D')));
      const storage = `<table><tr><td>${inBody}</td><td>${sibling}</td></tr></table>`;
      expect(converter.storageToMarkdown(storage)).toBe('| - [ ] A - [x] B | - [ ] C - [x] D |\n| --- | --- |');
    });

    test('task list inside a paragraph in a list item is flattened without leaking indent', () => {
      const storage = `<ul><li><p>x${taskList(task('incomplete', `A${taskList(task('complete', 'B'))}`))}</p></li></ul>`;
      expect(converter.storageToMarkdown(storage)).toBe('- x - [ ] A - [x] B');
    });

    test('storage → markdown → storage → markdown round-trip preserves nesting', () => {
      const storage = taskList(
        task('incomplete', 'Parent'),
        taskList(task('complete', 'Child'), taskList(task('incomplete', 'Grandchild')), task('complete', 'Sibling')),
        task('complete', 'Next'),
      );
      const md = converter.storageToMarkdown(storage);
      expect(md).toBe('- [ ] Parent\n  - [x] Child\n    - [ ] Grandchild\n  - [x] Sibling\n- [x] Next');
      const storage1 = converter.markdownToStorage(md);
      const md2 = converter.storageToMarkdown(storage1);
      expect(md2).toBe(md);
      expect(converter.markdownToStorage(md2)).toBe(storage1);
    });
  });

  test('two lists in one item join as one tight list', () => {
    expect(converter.storageToMarkdown('<ul><li>A<ul><li>b</li></ul><ul><li>c</li></ul></li></ul>'))
      .toBe('- A\n  - b\n  - c');
  });

  test('list inside a paragraph in a list item is flattened without leaking indent', () => {
    expect(converter.storageToMarkdown('<ul><li><p>x<ul><li>a<ul><li>b</li></ul></li></ul></p></li></ul>'))
      .toBe('- x - a - b');
  });

  test('<hr/> as the first block uses *** so it stays inside the item', () => {
    const md = converter.storageToMarkdown('<ul><li><hr/>x</li></ul>');
    expect(md).toBe('- ***\n\n  x');
    expect(converter.markdownToStorage(md)).toBe('<ul>\n<li>\n<hr />\n<p>x</p>\n</li>\n</ul>\n');
  });

  test('list wrapped in a non-block element is flattened without leaking indent', () => {
    expect(converter.storageToMarkdown('<ul><li>A<div><ul><li>B<ul><li>C</li></ul></li></ul></div></li></ul>'))
      .toBe('- A - B - C');
  });
});

describe('MacroConverter storageToMarkdown code inside quotes and callouts (#244)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const codeMacro = (lang, body) =>
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">${lang}</ac:parameter><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;
  const macro = (name, body, params = '') =>
    `<ac:structured-macro ac:name="${name}">${params}<ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
  const roundTrip = (storage) => {
    const md = converter.storageToMarkdown(storage);
    const storage1 = converter.markdownToStorage(md);
    const md2 = converter.storageToMarkdown(storage1);
    expect(md2).toBe(md);
    expect(converter.markdownToStorage(md2)).toBe(storage1);
    return md;
  };

  test('issue repro: code in an info callout keeps the body byte-exact', () => {
    const md = roundTrip(macro('info', codeMacro('py', 'x   y\n  z')));
    expect(md).toBe('> **INFO**\n> ```py\n> x   y\n>   z\n> ```');
  });

  test.each(['warning', 'note'])('%s callout keeps the body byte-exact', (name) => {
    const md = roundTrip(macro(name, `<p>Lead</p>${codeMacro('js', 'a  =  1\n\tb')}`));
    expect(md).toBe(`> **${name.toUpperCase()}**\n> Lead\n>\n> \`\`\`js\n> a  =  1\n> \tb\n> \`\`\``);
  });

  test('plain blockquote keeps the body byte-exact', () => {
    const md = roundTrip(`<blockquote>${codeMacro('js', 'a  =  1\n    b')}</blockquote>`);
    expect(md).toBe('> ```js\n> a  =  1\n>     b\n> ```');
  });

  test('blank, whitespace-only and tab lines in a quoted body survive', () => {
    expect(converter.storageToMarkdown(`<blockquote>${codeMacro('py', 'a\n\n   \n\tb  c')}</blockquote>`))
      .toBe('> ```py\n> a\n>\n>    \n> \tb  c\n> ```');
  });

  test('nested blockquote keeps the body byte-exact', () => {
    expect(converter.storageToMarkdown(`<blockquote><p>hi</p><blockquote>${codeMacro('js', 'a   b\n\n  c')}</blockquote></blockquote>`))
      .toBe('> hi\n>\n> > ```js\n> > a   b\n> >\n> >   c\n> > ```');
  });

  test('list inside a callout: code on the marker line', () => {
    const md = roundTrip(macro('info', `<ul><li>${codeMacro('js', 'x   y\n  z')}</li></ul>`));
    expect(md).toBe('> **INFO**\n> - ```js\n>   x   y\n>     z\n>   ```');
  });

  test('list inside a callout: code after a paragraph', () => {
    const md = roundTrip(macro('note', `<ul><li><p>t</p>${codeMacro('js', 'p   q')}</li></ul>`));
    expect(md).toBe('> **NOTE**\n> - t\n>\n>   ```js\n>   p   q\n>   ```');
  });

  test('blockquote as the first block of a list item', () => {
    const md = roundTrip(`<ul><li><blockquote>${codeMacro('js', 'm   n')}</blockquote></li></ul>`);
    expect(md).toBe('- > ```js\n  > m   n\n  > ```');
  });

  test('callout inside a list item', () => {
    const md = roundTrip(`<ul><li><p>Step</p>${macro('info', codeMacro('js', 'a  =  1'))}</li></ul>`);
    expect(md).toBe('- Step\n\n  > **INFO**\n  > ```js\n  > a  =  1\n  > ```');
  });

  test('nested list as the first block of an item with code on its marker line', () => {
    const md = roundTrip(`<ul><li><ul><li>${codeMacro('js', 'a   b')}</li></ul></li></ul>`);
    expect(md).toBe('- - ```js\n    a   b\n    ```');
  });

  test('panel and shared-block bodies keep code byte-exact', () => {
    const title = '<ac:parameter ac:name="title">T</ac:parameter>';
    expect(converter.storageToMarkdown(macro('panel', codeMacro('js', 'k   v'), title)))
      .toBe('> **T**\n>\n> ```js\n> k   v\n> ```');
    const key = '<ac:parameter ac:name="shared-block-key">B1</ac:parameter>';
    expect(converter.storageToMarkdown(macro('shared-block', codeMacro('js', 'k   v'), key)))
      .toBe('> **Shared Block: B1**\n>\n> ```js\n> k   v\n> ```');
  });

  test('blank lines between quoted blocks collapse, blank lines inside quoted code do not', () => {
    const storage = macro('info', `<p>a</p>\n\n<p>b</p>\n\n${codeMacro('js', 'x\n\n\n\ny')}\n`);
    expect(converter.storageToMarkdown(storage)).toBe('> **INFO**\n> a\n>\n> b\n>\n> ```js\n> x\n>\n>\n>\n> y\n> ```');
  });

  test('inline ``` in quoted prose does not pair with a later top-level fence', () => {
    const storage = macro('info', '<p><code>``</code> is two backticks</p>')
      + `<p>a     b</p>${codeMacro('', 'keep    this')}`;
    expect(converter.storageToMarkdown(storage))
      .toBe('> **INFO**\n> ``` `` ``` is two backticks\n\na b\n\n```\nkeep    this\n```');
  });

  test('a bare ``` paragraph in a callout does not swallow the code blocks after it', () => {
    const storage = macro('info', '<p>```</p>') + codeMacro('', 'one   1') + '<p>x     y</p>' + codeMacro('', 'two   2');
    expect(converter.storageToMarkdown(storage))
      .toBe('> **INFO**\n> \\`\\`\\`\n\n```\none   1\n```\n\nx y\n\n```\ntwo   2\n```');
  });

  test('a bare ``` paragraph in a callout does not pair with a fence in a later callout', () => {
    const storage = macro('info', '<p>```</p>') + '<p>mid     text</p>' + macro('note', codeMacro('js', 'keep   1'));
    expect(converter.storageToMarkdown(storage))
      .toBe('> **INFO**\n> \\`\\`\\`\n\nmid text\n\n> **NOTE**\n> ```js\n> keep   1\n> ```');
  });

  test('indented loose text between callouts is cleaned, not turned into code on write-back', () => {
    const storage = macro('info', '<p>```</p>') + 'loose\n        indented    text\n' + macro('note', codeMacro('js', 'keep   1'));
    const md = converter.storageToMarkdown(storage);
    expect(md).toBe('> **INFO**\n> \\`\\`\\`\nloose\nindented text\n\n> **NOTE**\n> ```js\n> keep   1\n> ```');
    const storage1 = converter.markdownToStorage(md);
    // The escaped literal stays prose; the loose text continues that paragraph
    // (no blank line separates them) and is not turned into code.
    expect(storage1).toContain('<p>```\nloose\nindented text</p>');
    expect(storage1).toContain('<![CDATA[keep   1]]>');
  });

  test('consecutive blank paragraphs inside a callout collapse to one blank quote line', () => {
    expect(converter.storageToMarkdown(macro('info', '<p>a</p><p>&nbsp;</p><p>b</p>')))
      .toBe('> **INFO**\n> a\n>\n> b');
  });

  test('prose inside a quote keeps the historical whitespace collapse', () => {
    expect(converter.storageToMarkdown('<blockquote><p>foo    bar</p><p>baz</p></blockquote>'))
      .toBe('> foo bar\n>\n> baz');
  });

  test('literal U+E002 in quoted content survives the quote sentinel', () => {
    const E2 = '\uE002';
    expect(converter.storageToMarkdown(`<blockquote><p>a${E2}b</p>${codeMacro('js', `${E2} \`\`\``)}</blockquote>`))
      .toBe(`> a${E2}b\n>\n> \`\`\`\`js\n> ${E2} \`\`\`\n> \`\`\`\``);
  });
});

describe('MacroConverter ordered list start (#241)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const roundTrip = (storage) => {
    const md = converter.storageToMarkdown(storage);
    const storage1 = converter.markdownToStorage(md);
    const md2 = converter.storageToMarkdown(storage1);
    expect(md2).toBe(md);
    expect(converter.markdownToStorage(md2)).toBe(storage1);
    return { md, storage1 };
  };

  test('issue repro: numbering starts at the start attribute', () => {
    expect(converter.storageToMarkdown('<ol start="3"><li>three</li><li>four</li></ol>'))
      .toBe('3. three\n4. four');
  });

  test('start="0" is a valid CommonMark start', () => {
    expect(converter.storageToMarkdown('<ol start="0"><li>zero</li><li>one</li></ol>'))
      .toBe('0. zero\n1. one');
  });

  test('surrounding whitespace and leading zeros are ignored', () => {
    expect(converter.storageToMarkdown('<ol start=" 5 "><li>x</li></ol>')).toBe('5. x');
    expect(converter.storageToMarkdown('<ol start="03"><li>x</li></ol>')).toBe('3. x');
  });

  test.each([
    ['negative', '-2'],
    ['signed', '+3'],
    ['non-numeric', 'abc'],
    ['decimal', '3.5'],
    ['empty', ''],
    ['over nine digits', '1000000000'],
  ])('%s start falls back to 1', (_, start) => {
    expect(converter.storageToMarkdown(`<ol start="${start}"><li>a</li><li>b</li></ol>`))
      .toBe('1. a\n2. b');
  });

  test('a run that would outgrow a nine-digit marker falls back to 1', () => {
    expect(converter.storageToMarkdown('<ol start="999999999"><li>a</li></ol>')).toBe('999999999. a');
    expect(converter.storageToMarkdown('<ol start="999999999"><li>a</li><li>b</li></ol>'))
      .toBe('1. a\n2. b');
  });

  test('empty items are not counted toward the nine-digit limit', () => {
    expect(converter.storageToMarkdown('<ol start="999999998"><li>a</li><li></li><li>b</li></ol>'))
      .toBe('999999998. a\n999999999. b');
    expect(converter.storageToMarkdown('<ol start="999999998"><li>a</li><li>b</li><li>c</li></ol>'))
      .toBe('1. a\n2. b\n3. c');
  });

  test('empty items do not consume a number', () => {
    expect(converter.storageToMarkdown('<ol start="3"><li></li><li>a</li><li>b</li></ol>'))
      .toBe('3. a\n4. b');
  });

  test('start is ignored on <ul>', () => {
    expect(converter.storageToMarkdown('<ul start="3"><li>a</li></ul>')).toBe('- a');
  });

  test('marker widening past 9 indents nested content', () => {
    expect(converter.storageToMarkdown('<ol start="9"><li>nine</li><li>ten<ul><li>sub</li></ul></li></ol>'))
      .toBe('9. nine\n10. ten\n    - sub');
  });

  test('nested list not starting at 1 is separated from the lead-in by a blank line', () => {
    expect(converter.storageToMarkdown('<ul><li>Parent<ol start="3"><li>Child</li></ol></li></ul>'))
      .toBe('- Parent\n\n  3. Child');
  });

  test('nested list starting at 1 stays tight', () => {
    expect(converter.storageToMarkdown('<ul><li>Parent<ol start="1"><li>Child</li></ol></li></ul>'))
      .toBe('- Parent\n  1. Child');
  });

  test('nested list not starting at 1 stays tight after a heading or code fence', () => {
    expect(converter.storageToMarkdown('<ul><li><h2>h</h2><ol start="3"><li>c</li></ol></li><li>other</li></ul>'))
      .toBe('- ## h\n  3. c\n- other');
    const code = '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(`<ul><li>${code}<ol start="3"><li>c</li></ol></li><li>other</li></ul>`))
      .toBe('- ```\n  x\n  ```\n  3. c\n- other');
  });

  test('nested list not starting at 1 is separated after a <pre> rendered as text', () => {
    expect(converter.storageToMarkdown('<ul><li><pre>x</pre><ol start="3"><li>c</li></ol></li></ul>'))
      .toBe('- x\n\n  3. c');
  });

  test('callout body opening with a list not starting at 1 is separated from the header', () => {
    const callout = (body) => `<ac:structured-macro ac:name="info"><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
    expect(converter.storageToMarkdown(callout('\n  <ol start="3"><li>a</li></ol>'))).toBe('> **INFO**\n>\n> 3. a');
    expect(converter.storageToMarkdown(callout('<!-- c --><p/><p>&nbsp;</p><br/><ol start="3"><li>a</li></ol>')))
      .toBe('> **INFO**\n>\n> 3. a');
    expect(converter.storageToMarkdown(callout('<div><ol start="3"><li>a</li></ol></div>'))).toBe('> **INFO**\n>\n> 3. a');
    expect(converter.storageToMarkdown(callout('<p><ol start="3"><li>a</li></ol></p>'))).toBe('> **INFO**\n>\n> 3. a');
    expect(converter.storageToMarkdown(callout('<span><ol start="3"><li>a</li></ol></span>'))).toBe('> **INFO**\n>\n> 3. a');
    expect(converter.storageToMarkdown(callout('<ol><li>a</li></ol>'))).toBe('> **INFO**\n> 1. a');
    expect(converter.storageToMarkdown(callout('<p>3. a</p>'))).toBe('> **INFO**\n> 3. a');
  });

  test('list not starting at 1 after inline text is separated by a blank line', () => {
    expect(converter.storageToMarkdown('<div>Steps:<ol start="3"><li>a</li></ol></div>'))
      .toBe('Steps:\n\n3. a');
  });

  test('markdown → storage emits start for lists not beginning at 1', () => {
    expect(converter.markdownToStorage('3. three\n4. four'))
      .toBe('<ol start="3">\n<li><p>three</p></li>\n<li><p>four</p></li>\n</ol>\n');
    expect(converter.markdownToStorage('1. one')).toBe('<ol>\n<li><p>one</p></li>\n</ol>\n');
  });

  test('markdown → storage → markdown round-trip keeps the start', () => {
    const md = '3. three\n4. four\n\n   7. seven\n   8. eight';
    const storage1 = converter.markdownToStorage(md);
    expect(storage1).toContain('<ol start="3">');
    expect(storage1).toContain('<ol start="7">');
    const md2 = converter.storageToMarkdown(storage1);
    expect(md2).toBe(md);
    expect(converter.markdownToStorage(md2)).toBe(storage1);
  });

  test.each([
    [
      'top-level list',
      '<ol start="3"><li>three</li><li>four</li></ol>',
      '3. three\n4. four',
      '<ol start="3">\n<li><p>three</p></li>\n<li><p>four</p></li>\n</ol>\n',
    ],
    [
      'nested list',
      '<ul><li>Parent<ol start="3"><li>Child</li></ol></li></ul>',
      '- Parent\n\n  3. Child',
      '<ul>\n<li>\n<p>Parent</p>\n<ol start="3">\n<li><p>Child</p></li>\n</ol>\n</li>\n</ul>\n',
    ],
    [
      'list after inline text',
      '<div>Steps:<ol start="3"><li>a</li></ol></div>',
      'Steps:\n\n3. a',
      '<p>Steps:</p>\n<ol start="3">\n<li><p>a</p></li>\n</ol>\n',
    ],
    [
      'widened marker',
      '<ol start="9"><li>a</li><li>b<ul><li>s</li></ul></li></ol>',
      '9. a\n10. b\n    - s',
      '<ol start="9">\n<li><p>a</p></li>\n<li>b\n<ul>\n<li><p>s</p></li>\n</ul>\n</li>\n</ol>\n',
    ],
  ])('storage → markdown → storage is stable: %s', (_, storage, expectedMd, expectedStorage) => {
    const { md, storage1 } = roundTrip(storage);
    expect(md).toBe(expectedMd);
    expect(storage1).toBe(expectedStorage);
  });

  describe('code macro as the first block of an item', () => {
    const codeMacro = '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">js</ac:parameter>'
      + '<ac:plain-text-body><![CDATA[a  =  1]]></ac:plain-text-body></ac:structured-macro>';

    test('non-1 start keeps the body byte-exact', () => {
      const { md, storage1 } = roundTrip(`<ol start="3"><li>${codeMacro}</li></ol>`);
      expect(md).toBe('3. ```js\n   a  =  1\n   ```');
      expect(storage1).toBe(`<ol start="3">\n<li>\n${codeMacro}\n</li>\n</ol>\n`);
    });

    test('nine-digit marker indents the body by 11', () => {
      const { md, storage1 } = roundTrip(`<ol start="999999999"><li>${codeMacro}</li></ol>`);
      expect(md).toBe('999999999. ```js\n           a  =  1\n           ```');
      expect(storage1).toBe(`<ol start="999999999">\n<li>\n${codeMacro}\n</li>\n</ol>\n`);
    });
  });

  test('storage → markdown → storage is stable: tight list after a heading', () => {
    const { md, storage1 } = roundTrip('<ul><li><h2>h</h2><ol start="3"><li>c</li></ol></li><li>other</li></ul>');
    expect(md).toBe('- ## h\n  3. c\n- other');
    expect(storage1).toBe(
      '<ul>\n<li>\n<h2>h</h2>\n<ol start="3">\n<li><p>c</p></li>\n</ol>\n</li>\n<li><p>other</p></li>\n</ul>\n',
    );
  });

  test('storage → markdown → storage is stable: tight list after a code fence', () => {
    const code = '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">js</ac:parameter>'
      + '<ac:plain-text-body><![CDATA[x]]></ac:plain-text-body></ac:structured-macro>';
    const { md, storage1 } = roundTrip(`<ul><li>${code}<ol start="3"><li>c</li></ol></li><li>other</li></ul>`);
    expect(md).toBe('- ```js\n  x\n  ```\n  3. c\n- other');
    expect(storage1).toBe(
      `<ul>\n<li>\n${code}\n<ol start="3">\n<li><p>c</p></li>\n</ol>\n</li>\n<li><p>other</p></li>\n</ul>\n`,
    );
  });

  test('storage → markdown → storage is stable: start="0"', () => {
    const { md, storage1 } = roundTrip('<ol start="0"><li>zero</li><li>one<ul><li>s</li></ul></li></ol>');
    expect(md).toBe('0. zero\n1. one\n   - s');
    expect(storage1).toBe(
      '<ol start="0">\n<li><p>zero</p></li>\n<li>one\n<ul>\n<li><p>s</p></li>\n</ul>\n</li>\n</ol>\n',
    );
  });

  test('storage → markdown → storage is stable: callout list inside a <p> wrapper', () => {
    const { md } = roundTrip('<ac:structured-macro ac:name="info"><ac:rich-text-body><p><ol start="3"><li>a</li></ol></p></ac:rich-text-body></ac:structured-macro>');
    expect(md).toBe('> **INFO**\n>\n> 3. a');
  });

  test('storage → markdown → storage is stable: callout opening with prose before a list', () => {
    const { md } = roundTrip('<ac:structured-macro ac:name="info"><ac:rich-text-body>3. fake<ol start="5"><li>a</li></ol></ac:rich-text-body></ac:structured-macro>');
    expect(md).toBe('> **INFO**\n> 3. fake\n>\n> 5. a');
  });

  test('storage → markdown → storage is stable: callout opening with the list', () => {
    const { md } = roundTrip('<ac:structured-macro ac:name="info"><ac:rich-text-body><ol start="3"><li>a</li></ol></ac:rich-text-body></ac:structured-macro>');
    expect(md).toBe('> **INFO**\n>\n> 3. a');
  });
});

describe('MacroConverter storageToMarkdown <br/> in flattened contexts (#242)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const task = (body, status = 'incomplete') =>
    `<ac:task-list><ac:task><ac:task-status>${status}</ac:task-status><ac:task-body>${body}</ac:task-body></ac:task></ac:task-list>`;
  const roundTrip = (storage) => {
    const md = converter.storageToMarkdown(storage);
    const storage1 = converter.markdownToStorage(md);
    const md2 = converter.storageToMarkdown(storage1);
    expect(md2).toBe(md);
    expect(converter.markdownToStorage(md2)).toBe(storage1);
    return { md, storage1 };
  };

  test('issue repro: <br/> in a list item is a backslash hard break', () => {
    expect(converter.storageToMarkdown('<ul><li>line1<br/>line2</li></ul>')).toBe('- line1\\\n  line2');
  });

  test('round-trips back to <br /> in storage', () => {
    const { storage1 } = roundTrip('<ul><li>line1<br/>line2</li></ul>');
    expect(storage1).toBe('<ul>\n<li>line1<br />\nline2</li>\n</ul>\n');
  });

  test('continuation is indented to the ordered-marker content column', () => {
    expect(converter.storageToMarkdown('<ol><li>a<br/>b</li><li>c</li></ol>')).toBe('1. a\\\n   b\n2. c');
  });

  test('10. marker indents the continuation by 4', () => {
    const items = Array.from({ length: 9 }, (_, i) => `<li>i${i + 1}</li>`).join('');
    const { md } = roundTrip(`<ol>${items}<li>ten<br/>more</li></ol>`);
    expect(md.split('\n').slice(-2).join('\n')).toBe('10. ten\\\n    more');
  });

  test('trailing backslash before a break is doubled so the break survives', () => {
    const { md, storage1 } = roundTrip('<ul><li>C:\\temp\\<br/>next</li></ul>');
    expect(md).toBe('- C:\\temp\\\\\\\n  next');
    expect(storage1).toBe('<ul>\n<li>C:\\temp\\<br />\nnext</li>\n</ul>\n');
    // An even run is already literal and needs no extra backslash.
    expect(roundTrip('<ul><li>a\\\\<br/>b</li></ul>').md).toBe('- a\\\\\\\n  b');
    expect(roundTrip(task('C:\\temp\\<br/>next')).md).toBe('- [ ] C:\\temp\\\\\\\n  next');
  });

  test('<br/> inside <li><p> (Confluence editor shape)', () => {
    expect(converter.storageToMarkdown('<ul><li><p>a<br/>b</p><ul><li>c</li></ul></li></ul>'))
      .toBe('- a\\\n  b\n  - c');
  });

  test('nested item continuation is indented to the nested content column', () => {
    expect(converter.storageToMarkdown('<ul><li>P<ul><li>a<br/>b</li></ul></li></ul>')).toBe('- P\n  - a\\\n    b');
  });

  test('surrounding whitespace is dropped and consecutive breaks are kept', () => {
    expect(converter.storageToMarkdown('<ul><li>a \n <br /> b<br/><br/>c</li></ul>')).toBe('- a\\\n  b\\\n  \\\n  c');
  });

  test('leading and trailing breaks are dropped', () => {
    expect(converter.storageToMarkdown('<ul><li><br/>a<br/> </li><li><br/></li></ul>')).toBe('- a');
  });

  test('inline formatting spanning a break survives', () => {
    const { md } = roundTrip('<ul><li><strong>a<br/>b</strong></li></ul>');
    expect(md).toBe('- **a\\\n  b**');
  });

  test('break inside a link label and inline HTML tags', () => {
    const { md, storage1 } = roundTrip('<ul><li><a href="https://e.com">x<br/>y</a> <u>p<br/>q</u> <sup>r<br/>s</sup></li></ul>');
    expect(md).toBe('- [x\\\n  y](https://e.com) <u>p\\\n  q</u> <sup>r\\\n  s</sup>');
    expect(storage1).toBe('<ul>\n<li><p><a href="https://e.com" data-card-appearance="inline">x<br />\ny</a> '
      + '<u>p<br />\nq</u> <sup>r<br />\ns</sup></p></li>\n</ul>\n');
  });

  test('break inside an ac:link-body', () => {
    const { md } = roundTrip('<ul><li><ac:link><ri:page ri:content-title="T"/><ac:link-body>l1<br/>l2</ac:link-body></ac:link></li></ul>');
    expect(md).toBe('- l1\\\n  l2');
  });

  test('list inside a callout or blockquote keeps the quote prefix on the continuation', () => {
    const info = '<ac:structured-macro ac:name="info"><ac:rich-text-body><ul><li>a<br/>b</li></ul></ac:rich-text-body></ac:structured-macro>';
    expect(roundTrip(info).md).toBe('> **INFO**\n> - a\\\n>   b');
    expect(roundTrip('<blockquote><ul><li>a<br/>b</li></ul></blockquote>').md).toBe('> - a\\\n>   b');
  });

  describe('continuation lines that would start a block are escaped', () => {
    const cases = [
      ['- b', '\\- b'],
      ['* b', '\\* b'],
      ['+ b', '\\+ b'],
      ['1. b', '1\\. b'],
      ['2) b', '2\\) b'],
      ['# b', '\\# b'],
      ['&gt; b', '\\> b'],
      ['---', '\\---'],
      ['-', '\\-'],
      ['===', '\\==='],
      ['* * *', '\\* * *'],
      ['```js', '\\`\\`\\`js'],
      ['~~~', '\\~~~'],
      ['--- | ---', '\\--- | ---'],
      ['|:---|---:|', '\\|:---|---:|'],
    ];
    test.each(cases)('%s', (text, escaped) => {
      const { md, storage1 } = roundTrip(`<ul><li>a<br/>${text}</li></ul>`);
      expect(md).toBe(`- a\\\n  ${escaped}`);
      expect(storage1).toBe(`<ul>\n<li>a<br />\n${text}</li>\n</ul>\n`);
    });

    test('a GFM delimiter row after a header-like line does not become a table', () => {
      const { md, storage1 } = roundTrip('<ul><li>x<br/>a | b<br/>--- | ---</li></ul>');
      expect(md).toBe('- x\\\n  a | b\\\n  \\--- | ---');
      expect(storage1).toBe('<ul>\n<li>x<br />\na | b<br />\n--- | ---</li>\n</ul>\n');
    });

    test('inline syntax at line start is left alone', () => {
      expect(converter.storageToMarkdown('<ul><li>a<br/><strong>b</strong><br/><code>```x</code><br/>10 items</li></ul>'))
        .toBe('- a\\\n  **b**\\\n  ```` ```x ````\\\n  10 items');
    });
  });

  test('table cell renders <br/> as inline <br> and round-trips', () => {
    const { md, storage1 } = roundTrip('<table><tr><th>h</th></tr><tr><td>a <br/> b<br/></td></tr></table>');
    expect(md).toBe('| h |\n| --- |\n| a<br>b |');
    expect(storage1).toBe('<table>\n<thead>\n<tr>\n<th><p>h</p></th>\n</tr>\n</thead>\n'
      + '<tbody>\n<tr>\n<td><p>a<br />b</p></td>\n</tr>\n</tbody>\n</table>\n');
  });

  test('header cell and multi-cell rows', () => {
    const { md } = roundTrip('<table><tr><th>h1<br/>h2</th><th>k</th></tr><tr><td>a<br/>b</td><td>c<br/>d</td></tr></table>');
    expect(md).toBe('| h1<br>h2 | k |\n| --- | --- |\n| a<br>b | c<br>d |');
  });

  test('<pre> inside a cell is flattened with <br>', () => {
    expect(converter.storageToMarkdown('<table><tr><td><pre>x<br/>y</pre></td></tr></table>')).toBe('| x<br>y |\n| --- |');
  });

  test('list inside a table cell stays on one line with <br>', () => {
    expect(converter.storageToMarkdown('<table><tr><td><ul><li>a<br/>b<ul><li>c<br/>d</li></ul></li></ul></td></tr></table>'))
      .toBe('| - a<br>b - c<br>d |\n| --- |');
  });

  test('task body uses a hard break indented to the content column', () => {
    const { md } = roundTrip(task('a<br/>- b', 'complete'));
    expect(md).toBe('- [x] a\\\n  \\- b');
  });

  test('task list nested in a list item indents both levels', () => {
    expect(converter.storageToMarkdown(`<ul><li>P${task('a<br/>b')}</li></ul>`)).toBe('- P\n  - [ ] a\\\n    b');
  });

  test('task body inside a table cell uses <br>', () => {
    expect(converter.storageToMarkdown(`<table><tr><td>${task('a<br/>b')}</td></tr></table>`))
      .toBe('| - [ ] a<br>b |\n| --- |');
  });

  test('<br/> inside a code span stays a space', () => {
    expect(converter.storageToMarkdown('<ul><li>a<code>x<br/>- y</code></li></ul>')).toBe('- a`x - y`');
    expect(converter.storageToMarkdown(task('<code>a<br/>b</code>'))).toBe('- [ ] `a b`');
    expect(converter.storageToMarkdown('<table><tr><td><code>a<br/>b</code></td></tr></table>')).toBe('| `a b` |\n| --- |');
  });

  test('list nested in inline content is resolved once by the outer item', () => {
    expect(converter.storageToMarkdown('<ul><li><span>x<ul><li>a<br/>b</li></ul></span></li></ul>')).toBe('- x - a\\\n  b');
    expect(converter.storageToMarkdown('<ul><li><p>x<ul><li>a<br/>b</li></ul></p></li></ul>')).toBe('- x - a\\\n  b');
    expect(converter.storageToMarkdown(`<ul><li><span>x${task('a<br/>b')}</span></li></ul>`)).toBe('- x - [ ] a\\\n  b');
  });

  test('top-level <br/> and blocks inside list items keep emitting a newline', () => {
    expect(converter.storageToMarkdown('<p>a<br/>b</p>')).toBe('a\nb');
    expect(converter.storageToMarkdown('<ul><li><blockquote><p>a<br/>b</p></blockquote></li></ul>')).toBe('- > a\n  > b');
  });

  test('literal U+E002 / U+E003 in content survive the quote and hard-break sentinels', () => {
    const E2 = '\uE002';
    const E3 = HARD_BREAK;
    expect(converter.storageToMarkdown(`<ul><li>a${E3}b<br/>c</li></ul>`)).toBe(`- a${E3}b\\\n  c`);
    expect(converter.storageToMarkdown('<p>&#xE002;&#xE003;</p>')).toBe(`${E2}${E3}`);
    expect(converter.storageToMarkdown('<ul><li>&#xE002;<br/>&#xE003;</li></ul>')).toBe(`- ${E2}\\\n  ${E3}`);
    expect(converter.storageToMarkdown('<table><tr><td>&#xE002;<br/>&#xE003;</td></tr></table>'))
      .toBe(`| ${E2}<br>${E3} |\n| --- |`);
    expect(converter.storageToMarkdown('<blockquote><p>&#xE002;&#xE003;</p></blockquote>')).toBe(`> ${E2}${E3}`);
    const code = '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x&#xE002;y&#xE003;z]]></ac:plain-text-body></ac:structured-macro>';
    expect(converter.storageToMarkdown(code)).toBe(`\`\`\`\nx${E2}y${E3}z\n\`\`\``);
  });

  describe('task checkbox stays on the item across hard breaks', () => {
    test.each([
      ['a<br/>b', '- [ ] a\\\n  b'],
      ['<br/>a', '- [ ] a'],
      ['<br/>- a<br/>b', '- [ ] - a\\\n  b'],
      ['a<br/>- b<br/>1. c', '- [ ] a\\\n  \\- b\\\n  1\\. c'],
      ['<p>a<br/>---</p>', '- [ ] a\\\n  \\---'],
    ])('%s', (body, expected) => {
      expect(roundTrip(task(body)).md).toBe(expected);
    });

    test('nested task continuation is indented to the nested content column', () => {
      const nested = task('c<br/># d', 'complete');
      expect(roundTrip(task(`a<br/>b${nested}`)).md).toBe('- [ ] a\\\n  b\n  - [x] c\\\n    \\# d');
    });

    test('plain <li> with a leading [ ] keeps the break', () => {
      expect(roundTrip('<ul><li>[ ] a<br/>b</li></ul>').md).toBe('- [ ] a\\\n  b');
    });
  });
});

describe('MacroConverter storageToMarkdown literal fence-like text (#254)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const codeMacro = (lang, body) =>
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">${lang}</ac:parameter><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;
  const macro = (name, body) =>
    `<ac:structured-macro ac:name="${name}"><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
  const code = codeMacro('', '  indented\n    code   here');
  const FENCED = '```\n  indented\n    code   here\n```';

  test('a <p>```</p> does not capture the next code macro', () => {
    expect(converter.storageToMarkdown(`<p>\`\`\`</p>${code}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
  });

  test('a literal ``` after a nested list does not capture the next code macro', () => {
    const storage = `<ul><li>a<ul><li>b</li></ul>\`\`\`</li></ul>${code}`;
    expect(converter.storageToMarkdown(storage)).toBe(`- a\n  - b\n\n  \\\`\\\`\\\`\n\n${FENCED}`);
  });

  test('a literal fence line after a <br/> is escaped', () => {
    expect(converter.storageToMarkdown(`<p>x<br/>\`\`\`</p>${code}`)).toBe(`x\n\\\`\\\`\\\`\n\n${FENCED}`);
  });

  test('backticks written as entities or CDATA are treated the same way', () => {
    expect(converter.storageToMarkdown(`<p>&#96;&#96;&#96;</p>${code}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
    expect(converter.storageToMarkdown(`<p><![CDATA[\`\`\`]]></p>${code}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
  });

  test('a literal NBSP before the fence-like run does not hide it', () => {
    expect(converter.storageToMarkdown(`<p>\u00a0\`\`\`</p>${code}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
    expect(converter.storageToMarkdown(`<p>&nbsp;\`\`\`</p>${code}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
  });

  test.each([
    ['four backticks then a matching run', '<p>````<br/>b ``` c</p>', '<p>````\nb ``` c</p>'],
    ['a run followed by a shorter one', '<p>```<br/>use `` here</p>', '<p>```\nuse `` here</p>'],
    ['a run and a code-span-like pair', '<p>``` ``</p>', '<p>``` ``</p>'],
  ])('every backtick of the run is escaped, so %s stays literal on write-back', (_label, storage, expected) => {
    const md = converter.storageToMarkdown(storage);
    expect(converter.markdownToStorage(md)).toBe(`${expected}\n`);
  });

  test('a literal ``` inside a callout stays escaped and the code after it is untouched', () => {
    expect(converter.storageToMarkdown(macro('info', '<p>```</p>') + code))
      .toBe(`> **INFO**\n> \\\`\\\`\\\`\n\n${FENCED}`);
  });

  test('the code macro body is never escaped', () => {
    expect(converter.storageToMarkdown(codeMacro('', '```\n  inner\n```')))
      .toBe('````\n```\n  inner\n```\n````');
  });

  test('code spans and mid-line backticks are left as written', () => {
    expect(converter.storageToMarkdown('<p><code>```</code></p>')).toBe('```` ``` ````');
    expect(converter.storageToMarkdown('<p>use ```js fences</p>')).toBe('use ```js fences');
  });

  test('round-trip keeps the literal text as prose and the code body byte-exact', () => {
    const md = converter.storageToMarkdown(`<p>\`\`\`</p>${code}`);
    const storage1 = converter.markdownToStorage(md);
    expect(storage1).toContain('<p>```</p>');
    expect(storage1).toContain('<![CDATA[  indented\n    code   here]]>');
    // Writing back labels a language-less fence `text`; that is unrelated here.
    expect(converter.storageToMarkdown(storage1))
      .toBe('\\`\\`\\`\n\n```text\n  indented\n    code   here\n```');
  });
});

describe('storage → markdown keeps content of unhandled elements (#304)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const md = (storage) => converter.storageToMarkdown(storage);

  test('status macro renders its title', () => {
    const out = md('<p>1 status: <ac:structured-macro ac:name="status" ac:schema-version="1"><ac:parameter ac:name="title">DONE</ac:parameter><ac:parameter ac:name="colour">Green</ac:parameter></ac:structured-macro> end</p>');
    expect(out).toBe('1 status: **DONE** end');
  });

  test('jira macro renders its issue key', () => {
    const out = md('<p>2 jira: <ac:structured-macro ac:name="jira" ac:schema-version="1"><ac:parameter ac:name="key">ABC-123</ac:parameter><ac:parameter ac:name="server">Jira</ac:parameter></ac:structured-macro> end</p>');
    expect(out).toBe('2 jira: ABC-123 end');
  });

  test('jira macro without a key leaves a marker', () => {
    const out = md('<p>q: <ac:structured-macro ac:name="jira"><ac:parameter ac:name="jqlQuery">project = ABC</ac:parameter></ac:structured-macro></p>');
    expect(out).toContain('**MACRO: jira**');
  });

  test('Cloud @mention falls back to the account id', () => {
    const out = md('<p>3 mention: <ac:link><ri:user ri:account-id="557058:abc"/></ac:link> end</p>');
    expect(out).toBe('3 mention: @557058:abc end');
  });

  test('emoticon renders its fallback character, then shortname', () => {
    expect(md('<p>a <ac:emoticon ac:name="bulb" ac:emoji-shortname=":bulb:" ac:emoji-fallback="💡"/> b</p>')).toBe('a 💡 b');
    expect(md('<p>a <ac:emoticon ac:name="bulb" ac:emoji-shortname=":bulb:"/> b</p>')).toBe('a :bulb: b');
    expect(md('<p>a <ac:emoticon ac:name="smile"/> b</p>')).toBe('a :smile: b');
  });

  test('tip renders as a callout like info', () => {
    const out = md('<ac:structured-macro ac:name="tip"><ac:rich-text-body><p>6 tip body</p></ac:rich-text-body></ac:structured-macro>');
    expect(out).toBe('> **TIP**\n> 6 tip body');
  });

  test('details and excerpt render their body', () => {
    const details = md('<ac:structured-macro ac:name="details"><ac:rich-text-body><table><tbody><tr><th><p>Owner</p></th><td><p>7 details body</p></td></tr></tbody></table></ac:rich-text-body></ac:structured-macro>');
    expect(details).toContain('7 details body');
    expect(md('<ac:structured-macro ac:name="excerpt"><ac:rich-text-body><p>8 excerpt body</p></ac:rich-text-body></ac:structured-macro>')).toBe('8 excerpt body');
    expect(md('<ac:structured-macro ac:name="excerpt"><ac:parameter ac:name="hidden">true</ac:parameter><ac:rich-text-body><p>hidden</p></ac:rich-text-body></ac:structured-macro>')).toBe('');
  });

  test('excerpt-include names its source page', () => {
    const out = md('<ac:structured-macro ac:name="excerpt-include"><ac:parameter ac:name=""><ac:link><ri:page ri:content-title="Team Charter"/></ac:link></ac:parameter></ac:structured-macro>');
    expect(out).toBe('**MACRO: excerpt-include (Team Charter)**');
  });

  test('adf-extension shows a marker with its extension key, not attribute values', () => {
    const out = md('<p>9 adf-extension follows:</p><ac:adf-extension><ac:adf-node type="extension"><ac:adf-attribute key="extension-type">com.atlassian.confluence.project-linker</ac:adf-attribute><ac:adf-attribute key="extension-key">project-linker</ac:adf-attribute><ac:adf-attribute key="local-id">00000000</ac:adf-attribute></ac:adf-node></ac:adf-extension>');
    expect(out).toContain('**MACRO: project-linker**');
    expect(out).not.toContain('com.atlassian.confluence.project-linker');
    expect(out).not.toContain('00000000');
  });

  test('any other unhandled macro leaves a visible marker', () => {
    expect(md('<p>x <ac:structured-macro ac:name="roadmap"/> y</p>')).toBe('x **MACRO: roadmap** y');
  });
});

describe('storage → markdown Cloud panel and image caption (#306)', () => {
  const converter = new MacroConverter({ isCloud: true });
  const md = (storage) => converter.storageToMarkdown(storage);

  test('Cloud panel renders once as a callout labeled from panel-type', () => {
    const out = md('<p>1 panel follows:</p>'
      + '<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-attribute key="local-id">000000000000</ac:adf-attribute><ac:adf-content><p>Panel body</p></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel conf-macro output-block"><div class="panelContent"><p>Panel body</p></div></div></ac:adf-fallback></ac:adf-extension>');
    expect(out).toBe('1 panel follows:\n\n> **NOTE**\n> Panel body');
  });

  test('Cloud panel falls back to the HTML copy when content is empty', () => {
    const out = md('<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">warning</ac:adf-attribute><ac:adf-content></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel conf-macro output-block"><div class="panelContent"><p>Fallback body</p></div></div></ac:adf-fallback></ac:adf-extension>');
    expect(out).toBe('> **WARNING**\n> Fallback body');
  });

  test('adf-extension with content does not also render its fallback', () => {
    const out = md('<ac:adf-extension><ac:adf-node type="extension"><ac:adf-attribute key="extension-key">some-app</ac:adf-attribute><ac:adf-content><p>Real body</p></ac:adf-content></ac:adf-node><ac:adf-fallback><div><p>Real body</p></div></ac:adf-fallback></ac:adf-extension>');
    expect(out).toBe('Real body');
  });

  test('inline extension content stays inside its paragraph', () => {
    const out = md('<p>before <ac:adf-extension><ac:adf-node type="inlineExtension"><ac:adf-attribute key="extension-key">some-app</ac:adf-attribute><ac:adf-content>Rendered</ac:adf-content></ac:adf-node><ac:adf-fallback><span>Rendered</span></ac:adf-fallback></ac:adf-extension> after</p>');
    expect(out).toBe('before Rendered after');
  });

  test('image caption is kept as an italic line under the image', () => {
    const out = md('<p>2 image with caption follows:</p>'
      + '<ac:image ac:align="center"><ri:attachment ri:filename="diagram.png" /><ac:caption><p>Figure 1: request flow</p></ac:caption></ac:image>');
    expect(out).toBe('2 image with caption follows:\n\n![diagram.png](attachments/diagram.png)\n\n*Figure 1: request flow*');
  });

  test('image without a caption is unchanged', () => {
    expect(md('<ac:image><ri:attachment ri:filename="diagram.png" /></ac:image>'))
      .toBe('![diagram.png](attachments/diagram.png)');
  });
});

describe('storage → markdown keeps noformat bodies', () => {
  const converter = new MacroConverter({ isCloud: true });
  const noformat = (body) =>
    `<ac:structured-macro ac:macro-id="b4e6bda4-892c-4a20-a7bf-8a4f30e808ce" ac:name="noformat" ac:schema-version="1"><ac:plain-text-body><![CDATA[${body}]]></ac:plain-text-body></ac:structured-macro>`;

  test('renders the body as a fence without a language', () => {
    const tree = 'repository\n+- org\n|  +- myproj\n|  |  \\- myproj-1.0.jar';
    expect(converter.storageToMarkdown(`<p>Layout:</p>${noformat(tree)}<p>end</p>`))
      .toBe(`Layout:\n\n\`\`\`\n${tree}\n\`\`\`\n\nend`);
  });

  test('stays a block inside a list item', () => {
    const storage = `<ol><li>Invoke a lifecycle phase, e.g.${noformat('mvn install')}This runs <code>install</code>.</li></ol>`;
    expect(converter.storageToMarkdown(storage)).toBe(
      '1. Invoke a lifecycle phase, e.g.\n\n   ```\n   mvn install\n   ```\n\n   This runs `install`.',
    );
  });

  test('a list after the block stays tight, as after a code macro', () => {
    const storage = `<ul><li>${noformat('mvn install')}<ol start="3"><li>next</li></ol></li></ul>`;
    expect(converter.storageToMarkdown(storage)).toBe('- ```\n  mvn install\n  ```\n  3. next');
  });

  // The cases below come from the review of #309.
  const cellTable = (cell) =>
    `<table><tbody><tr><th>Step</th><th>Owner</th></tr><tr><td>${cell}</td><td>ops team</td></tr></tbody></table>`;
  const roundTrip = (storage) => converter.markdownToStorage(converter.storageToMarkdown(storage));

  test.each([
    ['a noformat pipe', noformat('cat file | grep WARN'), '<code>cat file | grep WARN</code>'],
    ['a noformat backslash before a pipe', noformat('grep \'a\\|b\' log'), '<code>grep \'a\\|b\' log</code>'],
    ['a code macro pipe', noformat('cat file | grep WARN').replace('noformat', 'code'), '<code>cat file | grep WARN</code>'],
    ['a prose pipe', '<p>read | write</p>', 'read | write'],
  ])('%s in a table cell keeps the next cell on a round trip', (_, cell, expected) => {
    expect(roundTrip(cellTable(cell)))
      .toContain(`<td><p>${expected}</p></td>\n<td><p>ops team</p></td>`);
  });

  test('a pipe in a link label is escaped once in a table cell', () => {
    expect(converter.storageToMarkdown(cellTable('<a href="https://example.com/">read|write</a>')))
      .toContain('| [read\\|write](https://example.com/) | ops team |');
  });

  test('entities in the body stay literal, also after write-back', () => {
    const body = 'echo \'&lt;\' &amp;&nbsp;&#169;';
    expect(converter.storageToMarkdown(noformat(body))).toBe(`\`\`\`\n${body}\n\`\`\``);
    expect(roundTrip(noformat(body))).toContain(`<![CDATA[${body}]]>`);
  });

  test('a code macro still decodes entities in its body', () => {
    expect(converter.storageToMarkdown(noformat('echo \'&lt;\'').replace('noformat', 'code')))
      .toBe('```\necho \'<\'\n```');
  });

  test('a language parameter does not label the fence', () => {
    const storage = noformat('mvn install')
      .replace('<ac:plain-text-body>', '<ac:parameter ac:name="language">bash</ac:parameter>$&');
    expect(converter.storageToMarkdown(storage)).toBe('```\nmvn install\n```');
  });

  test('is written back as a code macro with the same body', () => {
    const tree = 'repository\n+- org\n|  \\- myproj-1.0.jar';
    const written = roundTrip(noformat(tree));
    expect(written).toMatch(/^<ac:structured-macro ac:name="code">/);
    expect(written).toContain(`<ac:plain-text-body><![CDATA[${tree}]]></ac:plain-text-body>`);
    expect(written).not.toContain('noformat');
  });
});
