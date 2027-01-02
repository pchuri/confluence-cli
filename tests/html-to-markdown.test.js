const { htmlToMarkdown, NAMED_ENTITIES } = require('../lib/html-to-markdown');
const MacroConverter = require('../lib/macro-converter');

describe('htmlToMarkdown', () => {
  describe('inline formatting', () => {
    test('converts <strong> to **bold**', () => {
      expect(htmlToMarkdown('<p><strong>hello</strong></p>')).toBe('**hello**');
    });

    test('converts <em> to *italic*', () => {
      expect(htmlToMarkdown('<p><em>hi</em></p>')).toBe('*hi*');
    });

    test('converts <code> to backticks', () => {
      expect(htmlToMarkdown('<p>use <code>npm install</code> first</p>'))
        .toBe('use `npm install` first');
    });

    test('preserves attributes-laden tags via stripped wrappers', () => {
      expect(htmlToMarkdown('<p><strong class="x">bold</strong></p>'))
        .toBe('**bold**');
    });
  });

  describe('anchor links', () => {
    test('converts plain <a href> to markdown link', () => {
      expect(htmlToMarkdown('<p><a href="https://example.com">Example</a></p>'))
        .toBe('[Example](https://example.com)');
    });

    test('preserves URL on smart-link / inline-card anchors (data-card-appearance)', () => {
      const html = '<p><a href="https://example.atlassian.net/wiki/spaces/X/pages/123" data-card-appearance="inline">Linked Page</a></p>';
      expect(htmlToMarkdown(html))
        .toBe('[Linked Page](https://example.atlassian.net/wiki/spaces/X/pages/123)');
    });

    test('preserves URL on anchors carrying smart-link metadata attributes', () => {
      const html = '<p><a data-linked-resource-id="123" href="https://example.com/page" data-linked-resource-type="page">Title</a></p>';
      expect(htmlToMarkdown(html))
        .toBe('[Title](https://example.com/page)');
    });

    test('preserves anchor links inside table cells', () => {
      const html = '<table><tr><th>Doc</th></tr><tr><td><a href="https://example.com/a" data-card-appearance="inline">A</a></td></tr></table>';
      expect(htmlToMarkdown(html))
        .toContain('[A](https://example.com/a)');
    });

    test('preserves anchor links inside list items', () => {
      const html = '<ul><li><a href="https://example.com/x" data-card-appearance="inline">X</a></li></ul>';
      expect(htmlToMarkdown(html))
        .toBe('- [X](https://example.com/x)');
    });
  });

  describe('headings', () => {
    test.each([1, 2, 3, 4, 5, 6])('converts <h%i> to # heading', (level) => {
      const html = `<h${level}>Title</h${level}>`;
      expect(htmlToMarkdown(html)).toBe(`${'#'.repeat(level)} Title`);
    });

    test('ensures a blank line follows headings', () => {
      const result = htmlToMarkdown('<h2>Heading</h2><p>body</p>');
      expect(result).toBe('## Heading\n\nbody');
    });
  });

  describe('lists', () => {
    test('converts <ul> to a bullet list', () => {
      const html = '<ul><li>one</li><li>two</li><li>three</li></ul>';
      expect(htmlToMarkdown(html)).toBe('- one\n- two\n- three');
    });

    test('converts <ol> to a numbered list', () => {
      const html = '<ol><li>first</li><li>second</li></ol>';
      expect(htmlToMarkdown(html)).toBe('1. first\n2. second');
    });

    test('skips empty <li> entries', () => {
      const html = '<ul><li>kept</li><li>   </li><li>also kept</li></ul>';
      expect(htmlToMarkdown(html)).toBe('- kept\n- also kept');
    });

    describe('nested lists (#243)', () => {
      test('nested <ul> keeps structure and the following sibling marker', () => {
        const html = '<ul><li>A<ul><li>A1</li><li>A2</li></ul></li><li>B</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- A\n  - A1\n  - A2\n- B');
      });

      test('nested <ol> indents to the content column and numbers per level', () => {
        const html = '<ol><li>one<ol><li>x</li><li>y</li></ol></li><li>two</li></ol>';
        expect(htmlToMarkdown(html)).toBe('1. one\n   1. x\n   2. y\n2. two');
      });

      test('mixed <ol>/<ul> nesting three levels deep', () => {
        const html = '<ul><li>a<ol><li>b<ul><li>c</li></ul></li></ol></li><li>d</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\n  1. b\n     - c\n- d');
      });

      test('continuation indent follows a multi-digit ordered marker', () => {
        const items = Array.from({ length: 9 }, (_, i) => `<li>${i + 1}</li>`).join('');
        const html = `<ol>${items}<li>ten<ul><li>sub</li></ul></li></ol>`;
        expect(htmlToMarkdown(html)).toBe(
          '1. 1\n2. 2\n3. 3\n4. 4\n5. 5\n6. 6\n7. 7\n8. 8\n9. 9\n10. ten\n    - sub'
        );
      });

      test('text after a nested list becomes a separate continuation paragraph', () => {
        const html = '<ul><li>A<ul><li>A1</li></ul>tail</li><li>B</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- A\n  - A1\n\n  tail\n- B');
      });

      test('item containing only a nested list', () => {
        expect(htmlToMarkdown('<ul><li><ul><li>x</li></ul></li></ul>')).toBe('- - x');
      });

      test('nested items keep inline formatting and <p> flattening', () => {
        const html = '<ul class="x"><li><p>Top <strong>bold</strong></p>'
          + '<ul><li><p>child <code>c</code></p></li></ul></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- Top **bold**\n  - child `c`');
      });

      test('list placed directly inside a list attaches to the preceding item', () => {
        const html = '<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\n  - b\n- c');
      });

      test('omitted </li> is implicitly closed by the next <li>', () => {
        expect(htmlToMarkdown('<ul><li>a<li>b</ul>')).toBe('- a\n- b');
      });

      test('an unclosed outer list is left to tag stripping; complete inner lists still convert', () => {
        expect(htmlToMarkdown('<ul><li>a<ul><li>inner</li></ul>')).toBe('a\n- inner');
      });

      test('many unclosed lists are handled without quadratic rescans', () => {
        // Runs in ~10 ms; the rescanning scanner this replaced took ~30 s,
        // so the generous bound only trips on a real complexity regression.
        const start = Date.now();
        const out = htmlToMarkdown('<ul><li>x</li>'.repeat(20000));
        expect(Date.now() - start).toBeLessThan(10000);
        expect(out).toBe(Array(20000).fill('x').join(' '));
      }, 30000);

      test('a </ol> closes the innermost open list regardless of type', () => {
        expect(htmlToMarkdown('<ul><li>a</li></ol><ol><li>b</li></ul>')).toBe('- a\n\n1. b');
      });

      test('nested items that are all empty are dropped', () => {
        expect(htmlToMarkdown('<ul><li>a<ul><li> </li></ul></li><li>b</li></ul>')).toBe('- a\n- b');
      });

      test('empty nested <ol> items do not consume a number', () => {
        const html = '<ol><li>a<ol><li>x</li><li></li><li>y</li></ol></li></ol>';
        expect(htmlToMarkdown(html)).toBe('1. a\n   1. x\n   2. y');
      });

      test('multi-line <pre> inside a nested item stays a fenced block on the marker line', () => {
        const html = '<ul><li>a<ul><li><pre><code class="language-js">x = 1;\n  y = 2;</code></pre></li></ul></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\n  - ```js\n    x = 1;\n      y = 2;\n    ```');
      });

      test('<pre> after a nested list keeps its whitespace byte-exact', () => {
        const html = '<ul><li>a<ul><li>b</li></ul><pre><code>x   y\n  z</code></pre></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\n  - b\n\n  ```\n  x   y\n    z\n  ```');
      });

      test('<pre> after a nested list does not pair with a later top-level fence', () => {
        const html = '<ul><li>a<ul><li>b</li></ul><pre><code>x</code></pre></li></ul>'
          + '<p>para   with   spaces</p><pre><code>  indented\n    code   here</code></pre>';
        expect(htmlToMarkdown(html)).toBe(
          '- a\n  - b\n\n  ```\n  x\n  ```\n\npara with spaces\n\n```\n  indented\n    code   here\n```'
        );
      });

      test('prose around a <pre> in an item becomes separate paragraphs', () => {
        const html = '<ul><li>see <pre><code class="language-py">def f():\n    return 1</code></pre> more</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- see\n\n  ```py\n  def f():\n      return 1\n  ```\n\n  more');
      });

      test('literal backticks leading an item keep a plain-space marker', () => {
        // The literal is escaped, and joining the marker with LIST_INDENT
        // would make splitOnFences pair it with the following real fence.
        const html = '<ul><li>```</li></ul><p>x   y</p><pre><code>  c</code></pre>';
        expect(htmlToMarkdown(html)).toBe('- \\`\\`\\`\n\nx y\n\n```\n  c\n```');
      });

      test('pretty-printed HTML with whitespace between tags', () => {
        const html = [
          '<ul>',
          '  <li>A',
          '    <ul>',
          '      <li>A1</li>',
          '      <li>A2</li>',
          '    </ul>',
          '  </li>',
          '  <li>B</li>',
          '</ul>',
        ].join('\n');
        expect(htmlToMarkdown(html)).toBe('- A\n  - A1\n  - A2\n- B');
      });

      test('attributes on nested <ul>/<li> are ignored', () => {
        const html = '<ul class="a"><li data-x="1">A<ul style="margin:0"><li class="b">A1</li></ul></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- A\n  - A1');
      });

      test('a self-closing <ul/> inside an item does not steal the outer close tag', () => {
        expect(htmlToMarkdown('<ul><li>a<ul/></li><li>b</li></ul>')).toBe('- a\n- b');
        expect(htmlToMarkdown('<ol><li>a<ol class="x" /></li></ol>')).toBe('1. a');
      });

      test('<ul> directly inside <ul> with no preceding item', () => {
        expect(htmlToMarkdown('<ul><ul><li>x</li></ul></ul>')).toBe('- - x');
      });

      test('a nested list inside a table cell is flattened into the cell', () => {
        const html = '<table><tr><td><ul><li>a<ul><li>b</li></ul></li></ul></td></tr></table>';
        expect(htmlToMarkdown(html)).toBe('| a b |\n| --- |');
      });

      test('a table inside an item is flattened onto the item line', () => {
        const html = '<ul><li>x<table><tr><th>h</th></tr><tr><td>1</td></tr></table><ul><li>y</li></ul></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- x | h | | --- | | 1 |\n  - y');
      });

      test('nesting beyond 256 levels is flattened instead of overflowing the stack', () => {
        const depth = 5000;
        const html = '<ul><li>x'.repeat(depth) + '</li></ul>'.repeat(depth);
        const lines = htmlToMarkdown(html).split('\n');
        expect(lines).toHaveLength(256);
        expect(lines[1]).toBe('  - x');
        expect(lines[255]).toBe(' '.repeat(255 * 2) + '- ' + Array(depth - 255).fill('x').join(' '));
      });

      test('numeric entities for sentinel codepoints are not turned into indentation', () => {
        const html = '<ul><li>a<ul><li>b</li></ul>&#57344;&#xE001;tail</li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\n  - b\n\n  \uE000\uE001tail');
        expect(htmlToMarkdown('<p>&#57344;x &#57345;s</p>')).toBe('\uE000x \uE001s');
      });

      test('nested list is separated from surrounding paragraphs', () => {
        const html = '<p>Intro</p><ul><li>A<ul><li>A1</li></ul></li></ul><p>Outro</p>';
        expect(htmlToMarkdown(html)).toBe('Intro\n\n- A\n  - A1\n\nOutro');
      });

      test('literal sentinel codepoints in the input are preserved', () => {
        const html = '<ul><li>a\uE000b\uE001c<ul><li>d</li></ul></li></ul>';
        expect(htmlToMarkdown(html)).toBe('- a\uE000b\uE001c\n  - d');
      });
    });
  });

  describe('tables', () => {
    test('converts a simple table to GFM markdown with header separator', () => {
      const html = '<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>';
      const result = htmlToMarkdown(html);
      expect(result).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
    });

    test('replaces empty cells with a placeholder so the row stays well-formed', () => {
      const html = '<table><tr><td>x</td><td></td></tr></table>';
      const result = htmlToMarkdown(html);
      // Empty cells collapse to a single space, so the joined row becomes "| x | |"
      expect(result).toContain('| x | |');
    });

    test('a `&gt;` in a cell does not close a stray `<` before the table', () => {
      expect(htmlToMarkdown('<p>x < y</p><table><tr><td>a &gt; b</td></tr></table>'))
        .toBe('x < y\n\n| a > b |\n| --- |');
    });

    describe('a pipe in a cell keeps the next cell on a round trip', () => {
      const converter = new MacroConverter({ isCloud: true });
      const roundTrip = (rows) => converter.markdownToStorage(htmlToMarkdown(
        `<table><tr><th>Cell</th><th>Next</th></tr>${rows.join('')}</table>`,
      ));
      const row = (cell) => `<tr><td>${cell}</td><td>next</td></tr>`;

      test.each([
        ['in prose', 'read | write', 'read | write'],
        ['in a code span', '<code>cat log | grep WARN</code>', '<code>cat log | grep WARN</code>'],
        ['after a backslash in a code span', '<code>grep \'a\\|b\' log</code>', '<code>grep \'a\\|b\' log</code>'],
        ['in a link label', '<a href="https://example.com/" data-card-appearance="inline">read|write</a>', '<a href="https://example.com/" data-card-appearance="inline">read|write</a>'],
        ['as a decimal reference', 'read &#124; write', 'read | write'],
        ['as a hex reference', 'read &#x7C; write', 'read | write'],
        ['as an escaped reference', 'read &amp;#124; write', 'read | write'],
        ['next to a line-break reference', 'read&#10;| write', 'read | write'],
      ])('%s', (_, cell, expected) => {
        expect(roundTrip([row(cell)])).toContain(`<td><p>${expected}</p></td>\n<td><p>next</p></td>`);
      });

      // Every cell of up to three pieces, so that pipes, backslashes and
      // partial references meet in every order.
      test('however the pipe is written', () => {
        const pieces = ['|', '\\', '`', 'a', ' ', '<br/>', '&', '&amp;', '&#38;', '&#x26;', '#124;', '#x7c;', '&lt;', '&gt;', '&#10;'];
        let cells = [''];
        const rows = [];
        for (let length = 1; length <= 3; length++) {
          cells = cells.flatMap((cell) => pieces.map((piece) => cell + piece));
          rows.push(...cells.map(row));
        }
        const written = roundTrip(rows).match(/<tr>[\s\S]*?<\/tr>/g).slice(1);
        expect(written).toHaveLength(rows.length);
        const broken = rows.filter((_, i) => !/^<tr>\s*<td>(?:(?!<td>)[\s\S])*<\/td>\s*<td><p>next<\/p><\/td>\s*<\/tr>$/.test(written[i]));
        expect(broken).toEqual([]);
      });
    });
  });

  describe('block elements', () => {
    test('converts <br> to a newline', () => {
      expect(htmlToMarkdown('line1<br>line2')).toBe('line1\nline2');
      expect(htmlToMarkdown('line1<br/>line2')).toBe('line1\nline2');
      expect(htmlToMarkdown('line1<br />line2')).toBe('line1\nline2');
    });

    test('converts <hr> to a markdown rule', () => {
      expect(htmlToMarkdown('above<hr>below')).toBe('above\n---\nbelow');
    });

    test('keeps <details>/<summary> tags', () => {
      const html = '<details><summary>Click</summary><p>hidden</p></details>';
      const result = htmlToMarkdown(html);
      expect(result).toContain('<details>');
      expect(result).toContain('<summary>');
      expect(result).toContain('Click');
      expect(result).toContain('hidden');
    });

    test('extracts datetime from <time> elements', () => {
      expect(htmlToMarkdown('<p>at <time datetime="2024-05-01T12:00:00Z"></time> sharp</p>'))
        .toBe('at 2024-05-01T12:00:00Z sharp');
    });
  });

  describe('numeric and named HTML entities', () => {
    test('decodes decimal entities like &#65;', () => {
      expect(htmlToMarkdown('<p>&#65;&#66;&#67;</p>')).toBe('ABC');
    });

    test('decodes hexadecimal entities like &#x41;', () => {
      expect(htmlToMarkdown('<p>&#x41;&#x42;</p>')).toBe('AB');
    });

    test('decodes the basic XML entities', () => {
      expect(htmlToMarkdown('<p>&lt;tag&gt; &amp; &quot;q&quot; &apos;a&apos;</p>'))
        .toBe('<tag> & "q" \'a\'');
    });

    test('decodes typographic punctuation entities', () => {
      const html = '<p>&ldquo;hi&rdquo; &lsquo;a&rsquo; &mdash; &ndash; &hellip;</p>';
      expect(htmlToMarkdown(html)).toBe('"hi" \'a\' — – ...');
    });

    test('decodes non-breaking space and bullet entities', () => {
      expect(htmlToMarkdown('<p>a&nbsp;b &bull; c</p>')).toBe('a b • c');
    });

    test('decodes accented Latin named entities from the table', () => {
      expect(htmlToMarkdown('<p>caf&eacute; na&iuml;ve &ntilde;</p>'))
        .toBe('café naïve ñ');
    });

    test('preserves unknown named entities verbatim', () => {
      expect(htmlToMarkdown('<p>&unknownentity;</p>')).toBe('&unknownentity;');
    });

    test('NAMED_ENTITIES exports a non-empty mapping for all uppercase variants', () => {
      expect(typeof NAMED_ENTITIES).toBe('object');
      expect(NAMED_ENTITIES.eacute).toBe('é');
      expect(NAMED_ENTITIES.Eacute).toBe('É');
    });
  });

  describe('whitespace cleanup', () => {
    test('collapses three or more consecutive newlines to a blank line', () => {
      expect(htmlToMarkdown('<p>a</p>\n\n\n\n<p>b</p>')).toBe('a\n\nb');
    });

    test('strips trailing whitespace on each line', () => {
      expect(htmlToMarkdown('<p>hello   </p>')).toBe('hello');
    });

    test('collapses runs of spaces to a single space', () => {
      expect(htmlToMarkdown('<p>a    b</p>')).toBe('a b');
    });
  });

  describe('regression: unknown tags are dropped', () => {
    test('removes generic unknown elements but keeps text content', () => {
      expect(htmlToMarkdown('<p><span class="x">visible</span></p>')).toBe('visible');
    });
  });

  describe('fenced code from <pre><code> preserves indentation', () => {
    const preCode = (lang, body) =>
      `<pre><code class="language-${lang}">${body}</code></pre>`;

    test('leading 4-space indent in fenced code is preserved', () => {
      const html = preCode('python', 'def foo():\n    return 1');
      expect(htmlToMarkdown(html)).toBe('```python\ndef foo():\n    return 1\n```');
    });

    test('nested 8-space indent in fenced code is preserved', () => {
      const html = preCode('python', 'def foo():\n    if x:\n        return 1');
      expect(htmlToMarkdown(html)).toBe('```python\ndef foo():\n    if x:\n        return 1\n```');
    });

    test('tab indent in fenced code is preserved', () => {
      const html = preCode('go', 'func f() {\n\treturn 1\n}');
      expect(htmlToMarkdown(html)).toBe('```go\nfunc f() {\n\treturn 1\n}\n```');
    });

    test('inline multi-space inside fenced code is preserved', () => {
      const html = preCode('text', 'a    b    c');
      expect(htmlToMarkdown(html)).toBe('```text\na    b    c\n```');
    });

    test('<pre><code> without language class emits a bare fence', () => {
      const html = '<pre><code>raw line\n    indented</code></pre>';
      expect(htmlToMarkdown(html)).toBe('```\nraw line\n    indented\n```');
    });

    test('non-fence content still has leading whitespace stripped', () => {
      expect(htmlToMarkdown('<p>    hello world</p>')).toBe('hello world');
    });

    test('cleanup still applies between fenced blocks', () => {
      const html = `<p>    para</p>${preCode('py', 'x = 1')}<p>    para2</p>`;
      expect(htmlToMarkdown(html)).toBe('para\n\n```py\nx = 1\n```\n\npara2');
    });

    test('# comment lines inside fenced code do not trigger header blank-line rule', () => {
      const html = preCode('python', '# comment\nx = 1');
      expect(htmlToMarkdown(html)).toBe('```python\n# comment\nx = 1\n```');
    });

    test('trailing whitespace inside fenced code is preserved', () => {
      const html = preCode('py', 'x = 1   \ny = 2   ');
      expect(htmlToMarkdown(html)).toBe('```py\nx = 1   \ny = 2   \n```');
    });

    test('consecutive blank lines inside fenced code are preserved (no 3+ collapse)', () => {
      const html = preCode('text', 'a\n\n\n\nb');
      expect(htmlToMarkdown(html)).toBe('```text\na\n\n\n\nb\n```');
    });

    test('HTML entities inside fenced code are decoded', () => {
      const html = preCode('go', 'if x &lt; 10 &amp;&amp; y &gt; 0 {}');
      expect(htmlToMarkdown(html)).toBe('```go\nif x < 10 && y > 0 {}\n```');
    });

    test('inline <code> still becomes single backticks (no regression)', () => {
      expect(htmlToMarkdown('<p>use <code>npm install</code> first</p>'))
        .toBe('use `npm install` first');
    });

    test('empty <pre><code> body produces an empty fenced block', () => {
      expect(htmlToMarkdown('<pre><code class="language-py"></code></pre>'))
        .toBe('```py\n\n```');
    });

    test('two adjacent <pre><code> blocks each emit their own fence', () => {
      const html = '<pre><code class="language-js">a</code></pre><pre><code class="language-py">b</code></pre>';
      expect(htmlToMarkdown(html)).toBe('```js\na\n```\n\n```py\nb\n```');
    });

    test('payload containing ``` uses a 4-backtick fence (CommonMark-safe)', () => {
      const html = '<pre><code class="language-md">before\n```\nafter</code></pre>';
      expect(htmlToMarkdown(html)).toBe('````md\nbefore\n```\nafter\n````');
    });

    test('payload containing a 4-backtick run uses a 5-backtick fence', () => {
      const html = '<pre><code class="language-md">x ```` y</code></pre>';
      expect(htmlToMarkdown(html)).toBe('`````md\nx ```` y\n`````');
    });

    test('payload with &#96; decimal entities for backticks sizes fence after decode', () => {
      const html = '<pre><code class="language-md">before\n&#96;&#96;&#96;\nafter</code></pre>';
      expect(htmlToMarkdown(html)).toBe('````md\nbefore\n```\nafter\n````');
    });

    test('payload with &#x60; hex entities for backticks sizes fence after decode', () => {
      const html = '<pre><code class="language-md">before\n&#x60;&#x60;&#x60;\nafter</code></pre>';
      expect(htmlToMarkdown(html)).toBe('````md\nbefore\n```\nafter\n````');
    });

    test('payload mixing literal backtick and &#96; entity totals correctly for fence sizing', () => {
      const html = '<pre><code class="language-md">a`&#96;&#96;b</code></pre>';
      expect(htmlToMarkdown(html)).toBe('````md\na```b\n````');
    });

    test('prose with mid-line ``` before a code block does not steal fence boundary', () => {
      const html = '<p>literal ``` marker</p><pre><code class="language-js">const x = 1;</code></pre><p>tail</p>';
      expect(htmlToMarkdown(html)).toBe('literal ``` marker\n\n```js\nconst x = 1;\n```\n\ntail');
    });

    test('prose with mid-line ``` before a code block preserves the code body indent', () => {
      const html = '<p>before ``` after</p><pre><code class="language-py">def foo():\n    return 1</code></pre>';
      expect(htmlToMarkdown(html)).toBe('before ``` after\n\n```py\ndef foo():\n    return 1\n```');
    });

    test('multi-class language attribute (Prism / highlight.js) extracts only the language token', () => {
      const html = '<pre><code class="language-js hljs">x = 1</code></pre>';
      expect(htmlToMarkdown(html)).toBe('```js\nx = 1\n```');
    });

    test('multi-class with sibling class after language- emits a clean info string', () => {
      const html = '<pre><code class="language-python prism">x = 1</code></pre>';
      expect(htmlToMarkdown(html)).toBe('```python\nx = 1\n```');
    });

    test('hyphenated language identifier (e.g. objective-c) is preserved verbatim', () => {
      const html = '<pre><code class="language-objective-c">int x;</code></pre>';
      expect(htmlToMarkdown(html)).toBe('```objective-c\nint x;\n```');
    });
  });

  test('a line whose info string contains a backtick does not open a fence (#244)', () => {
    const out = htmlToMarkdown('<p>```js `x`</p><p>a    b</p><pre><code>c    d</code></pre>');
    expect(out).toBe('\\`\\`\\`js `x`\n\na b\n\n```\nc    d\n```');
  });

  test('a fence in a list item does not disturb a later top-level fence (#238, #243)', () => {
    const out = htmlToMarkdown('<ul><li><pre><code>a  b</code></pre></li></ul><p>x</p><pre><code>q   r</code></pre>');
    expect(out).toContain('```\nq   r\n```');
    expect(out).toBe('- ```\n  a  b\n  ```\n\nx\n\n```\nq   r\n```');
  });
  describe('literal fence-like text (#254)', () => {
    const PRE = '<pre><code>  indented\n    code   here</code></pre>';
    const FENCED = '```\n  indented\n    code   here\n```';

    test('a literal ``` after a nested list does not capture the next code block', () => {
      const html = `<ul><li>a<ul><li>b</li></ul>\`\`\`</li></ul>${PRE}`;
      expect(htmlToMarkdown(html)).toBe(`- a\n  - b\n\n  \\\`\\\`\\\`\n\n${FENCED}`);
    });

    test('a top-level <p>```</p> does not capture the next code block', () => {
      expect(htmlToMarkdown(`<p>\`\`\`</p>${PRE}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
    });

    test('backticks written as entities are treated the same way', () => {
      expect(htmlToMarkdown(`<p>&#96;&#96;&#96;</p>${PRE}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
      expect(htmlToMarkdown(`<p>&#x60;&#x60;&#x60;</p>${PRE}`)).toBe(`\\\`\\\`\\\`\n\n${FENCED}`);
    });

    test('a literal fence line after a <br> is escaped', () => {
      expect(htmlToMarkdown(`<p>x<br/>\`\`\`</p>${PRE}`)).toBe(`x\n\\\`\\\`\\\`\n\n${FENCED}`);
    });

    test.each([
      ['&nbsp;', '<p>x<br>&nbsp;```</p>', 'x\n'],
      ['&#160;', '<p>&#160;```</p>', ''],
      ['&#xA0;', '<p>&#xA0;```</p>', ''],
    ])('a literal fence line indented by %s is escaped', (_label, prose, lead) => {
      const out = htmlToMarkdown(`${prose}${PRE}`);
      expect(out).toBe(`${lead}\\\`\\\`\\\`\n\n${FENCED}`);
    });

    test('a bare < in prose is not mistaken for a tag that hides a literal fence', () => {
      expect(htmlToMarkdown(`<p>a < b\n\`\`\`\nc</p>${PRE}`)).toBe(`a < b\n\\\`\\\`\\\`\nc\n\n${FENCED}`);
    });

    test('unclosed <pre> tags do not make the escape pass quadratic', () => {
      const start = Date.now();
      htmlToMarkdown('<pre>x'.repeat(40000));
      expect(Date.now() - start).toBeLessThan(1000);
    });

    test('backticks inside a code block body are left untouched', () => {
      const html = '<pre><code>```\n  inner\n```</code></pre>';
      expect(htmlToMarkdown(html)).toBe('````\n```\n  inner\n```\n````');
    });

    test('backticks in prose that cannot open a fence are left as written', () => {
      expect(htmlToMarkdown('<p>use ```js fences</p>')).toBe('use ```js fences');
    });

    test('backticks inside an attribute value are not touched', () => {
      expect(htmlToMarkdown('<p><a href="https://example.com/a```b">x</a></p>')).toBe('[x](https://example.com/a```b)');
    });
  });
  describe('<ol start> (#252)', () => {
    test('issue repro: numbering starts at the start attribute', () => {
      expect(htmlToMarkdown('<ol start="3"><li>a</li><li>b</li></ol>')).toBe('3. a\n4. b');
    });

    test('start="0" is a valid CommonMark start', () => {
      expect(htmlToMarkdown('<ol start="0"><li>zero</li><li>one</li></ol>')).toBe('0. zero\n1. one');
    });

    test('surrounding whitespace and leading zeros are ignored', () => {
      expect(htmlToMarkdown('<ol start=" 5 "><li>x</li></ol>')).toBe('5. x');
      expect(htmlToMarkdown('<ol start="03"><li>x</li></ol>')).toBe('3. x');
    });

    test('single-quoted, unquoted and mixed-attribute forms are read', () => {
      expect(htmlToMarkdown('<ol start=\'4\'><li>a</li></ol>')).toBe('4. a');
      expect(htmlToMarkdown('<ol start=7><li>a</li></ol>')).toBe('7. a');
      expect(htmlToMarkdown('<ol type="a" start="6" class="x"><li>a</li></ol>')).toBe('6. a');
      expect(htmlToMarkdown('<ol data-start="9"><li>a</li></ol>')).toBe('1. a');
    });

    test.each([
      ['negative', '-2'],
      ['signed', '+3'],
      ['non-numeric', 'abc'],
      ['decimal', '3.5'],
      ['empty', ''],
      ['over nine digits', '1000000000'],
    ])('%s start falls back to 1', (_, start) => {
      expect(htmlToMarkdown(`<ol start="${start}"><li>a</li><li>b</li></ol>`)).toBe('1. a\n2. b');
    });

    test('a run that would outgrow a nine-digit marker falls back to 1', () => {
      expect(htmlToMarkdown('<ol start="999999999"><li>a</li></ol>')).toBe('999999999. a');
      expect(htmlToMarkdown('<ol start="999999999"><li>a</li><li>b</li></ol>')).toBe('1. a\n2. b');
    });

    test('empty items neither consume a number nor count toward the limit', () => {
      expect(htmlToMarkdown('<ol start="3"><li></li><li>a</li><li>b</li></ol>')).toBe('3. a\n4. b');
      expect(htmlToMarkdown('<ol start="999999998"><li>a</li><li></li><li>b</li></ol>'))
        .toBe('999999998. a\n999999999. b');
    });

    test('only the first start attribute counts, and its name is case-insensitive', () => {
      expect(htmlToMarkdown('<ol start="5" start="3"><li>a</li></ol>')).toBe('5. a');
      expect(htmlToMarkdown('<ol START="5" start="3"><li>a</li></ol>')).toBe('5. a');
      expect(htmlToMarkdown('<ol START=3><li>a</li></ol>')).toBe('3. a');
      expect(htmlToMarkdown('<ol start><li>a</li></ol>')).toBe('1. a');
    });

    test('start= inside another attribute value is not read', () => {
      expect(htmlToMarkdown('<ol data-x="a start=7"><li>a</li></ol>')).toBe('1. a');
      expect(htmlToMarkdown('<ol title=" start=7 "><li>a</li></ol>')).toBe('1. a');
      expect(htmlToMarkdown('<ol title=" start=7 " start="4"><li>a</li></ol>')).toBe('4. a');
    });

    test('numeric character references in the start value are decoded', () => {
      expect(htmlToMarkdown('<ol start="&#51;"><li>a</li></ol>')).toBe('3. a');
      expect(htmlToMarkdown('<ol start="&#x33;"><li>a</li></ol>')).toBe('3. a');
      expect(htmlToMarkdown('<ol start="&#51;&#52;"><li>a</li></ol>')).toBe('34. a');
      expect(htmlToMarkdown('<ol start="&#99999999;"><li>a</li></ol>')).toBe('1. a');
    });

    test.each([
      '<ol-foo><li>a</li></ol-foo>',
      '<ol:x><li>a</li></ol:x>',
      '<ol/start=3><li>a</li></ol>',
    ])('odd tag name or separator %s is still a plain ordered list', (html) => {
      expect(htmlToMarkdown(html)).toBe('1. a');
    });

    test('start is ignored on <ul> and unquoted attributes on other tags are still stripped', () => {
      expect(htmlToMarkdown('<ul start="3"><li>a</li></ul>')).toBe('- a');
      expect(htmlToMarkdown('<p class=x start=3>hello</p>')).toBe('hello');
    });

    test('marker widening past 9 indents nested content', () => {
      expect(htmlToMarkdown('<ol start="9"><li>nine</li><li>ten<ul><li>sub</li></ul></li></ol>'))
        .toBe('9. nine\n10. ten\n    - sub');
    });

    test('each list in a document keeps its own start', () => {
      const html = '<ol start="3"><li>a</li></ol><p>x</p><ol><li>b</li></ol><ol start="7"><li>c</li></ol>';
      expect(htmlToMarkdown(html)).toBe('3. a\n\nx\n\n1. b\n\n7. c');
    });

    test('a list inside a table cell does not shift later lists', () => {
      const html = '<table><tr><td><ol start="3"><li>a</li></ol></td></tr></table><ol start="7"><li>b</li></ol>';
      expect(htmlToMarkdown(html)).toBe('| a |\n| --- |\n\n7. b');
    });

    test('nested list not starting at 1 is separated from the lead-in by a blank line', () => {
      expect(htmlToMarkdown('<ul><li>Parent<ol start="3"><li>Child</li></ol></li></ul>'))
        .toBe('- Parent\n\n  3. Child');
    });

    test('nested list starting at 1 stays tight', () => {
      expect(htmlToMarkdown('<ul><li>Parent<ol start="1"><li>Child</li></ol></li></ul>'))
        .toBe('- Parent\n  1. Child');
      expect(htmlToMarkdown('<ul><li>Parent<ol><li>Child</li></ol></li></ul>'))
        .toBe('- Parent\n  1. Child');
    });

    test('a list not starting at 1 after inline text is separated by a blank line', () => {
      expect(htmlToMarkdown('Steps:<ol start="3"><li>a</li></ol>')).toBe('Steps:\n\n3. a');
    });

    test('an unpaired <ol start> is stripped like any other stray tag', () => {
      expect(htmlToMarkdown('<ol start="3"><li>a</li>')).not.toContain('start');
    });

    describe('matches storage → markdown for the same markup', () => {
      const converter = new MacroConverter({ isCloud: true });
      test.each([
        '<ol start="3"><li>a</li><li>b</li></ol>',
        '<ol start="0"><li>a</li></ol>',
        '<ol start="-2"><li>a</li></ol>',
        '<ol start="999999999"><li>a</li><li>b</li></ol>',
        '<ol start="9"><li>nine</li><li>ten<ul><li>sub</li></ul></li></ol>',
        '<ul><li>Parent<ol start="3"><li>Child</li></ol></li></ul>',
        '<ul><li>Parent<ol start="1"><li>Child</li></ol></li></ul>',
        '<ol start="3"><li></li><li>a</li></ol>',
      ])('%s', (html) => {
        expect(htmlToMarkdown(html)).toBe(converter.storageToMarkdown(html));
      });
    });
  });
  describe('<br> in list items and table cells (#253)', () => {
    const converter = new MacroConverter({ isCloud: true });

    test('issue repro: <br/> in a list item is a backslash hard break', () => {
      expect(htmlToMarkdown('<ul><li>line1<br/>line2</li></ul>')).toBe('- line1\\\n  line2');
    });

    test('issue repro: <br/> in a table cell stays an inline <br>', () => {
      expect(htmlToMarkdown('<table><tbody><tr><td>line one<br/>line two</td></tr></tbody></table>'))
        .toBe('| line one<br>line two |\n| --- |');
    });

    test('continuation is indented to the content column of the marker', () => {
      expect(htmlToMarkdown('<ol><li>a<br/>b</li><li>c</li></ol>')).toBe('1. a\\\n   b\n2. c');
      const items = Array.from({ length: 9 }, (_, i) => `<li>i${i + 1}</li>`).join('');
      expect(htmlToMarkdown(`<ol>${items}<li>ten<br/>more</li></ol>`).split('\n').slice(-2).join('\n'))
        .toBe('10. ten\\\n    more');
    });

    test('nested item continuation is indented to the nested content column', () => {
      expect(htmlToMarkdown('<ul><li>P<ul><li>a<br/>b</li></ul></li></ul>')).toBe('- P\n  - a\\\n    b');
    });

    test('surrounding whitespace is dropped and consecutive breaks are kept', () => {
      expect(htmlToMarkdown('<ul><li>a \n <br /> b<br/><br/>c</li></ul>')).toBe('- a\\\n  b\\\n  \\\n  c');
    });

    test('leading and trailing breaks are dropped', () => {
      expect(htmlToMarkdown('<ul><li><br/>a<br/> </li></ul>')).toBe('- a');
    });

    test('a trailing backslash before a break is doubled so the break survives', () => {
      expect(htmlToMarkdown('<ul><li>C:\\temp\\<br/>next</li></ul>')).toBe('- C:\\temp\\\\\\\n  next');
      expect(htmlToMarkdown('<ul><li>a\\\\<br/>b</li></ul>')).toBe('- a\\\\\\\n  b');
    });

    test('a backslash written as a character reference is counted too', () => {
      expect(htmlToMarkdown('<ul><li>C:&#92;temp&#92;<br/>next</li></ul>')).toBe('- C:\\temp\\\\\\\n  next');
      expect(htmlToMarkdown('<ul><li>C:&#x5C;temp&#x5c;<br/>next</li></ul>')).toBe('- C:\\temp\\\\\\\n  next');
    });

    test('paragraphs in an item are merged as before and keep their breaks', () => {
      expect(htmlToMarkdown('<ul><li><p>a<br/>b</p><p>c</p></li></ul>')).toBe('- a\\\n  b c');
    });

    test('a break inside a code span stays a space', () => {
      expect(htmlToMarkdown('<ul><li><code>a<br/>b</code> x<br/>y</li></ul>')).toBe('- `a b` x\\\n  y');
      expect(htmlToMarkdown('<table><tr><td><code>a<br/>b</code></td></tr></table>')).toBe('| `a b` |\n| --- |');
    });

    test('top-level <br> is still a soft break', () => {
      expect(htmlToMarkdown('<p>a<br/>b</p>')).toBe('a\nb');
    });

    describe('continuation lines that would start a block are escaped', () => {
      test.each([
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
        ['~~~', '\\~~~'],
        ['--- | ---', '\\--- | ---'],
        ['|:---|---:|', '\\|:---|---:|'],
        // written as character references, which are decoded later
        ['&#35; b', '\\# b'],
        ['&#x2D; b', '\\- b'],
        ['&#45;&#45;&#45;', '\\---'],
      ])('%s', (text, escaped) => {
        expect(htmlToMarkdown(`<ul><li>a<br/>${text}</li></ul>`)).toBe(`- a\\\n  ${escaped}`);
      });

      test('a literal ``` line is escaped and cannot capture a later code block', () => {
        const html = '<ul><li>a<br/>```js</li></ul><pre><code>  x\n    y</code></pre>';
        expect(htmlToMarkdown(html)).toBe('- a\\\n  \\`\\`\\`js\n\n```\n  x\n    y\n```');
      });

      test('a decoded < or & is left encoded until the final pass', () => {
        expect(htmlToMarkdown('<ul><li>a<br/>&#60;b&#62; c</li></ul>')).toBe('- a\\\n  <b> c');
        expect(htmlToMarkdown('<ul><li>a<br/>&#38;amp; c</li></ul>')).toBe('- a\\\n  &amp; c');
      });

      test('inline syntax at line start is left alone', () => {
        expect(htmlToMarkdown('<ul><li>a<br/><strong>b</strong><br/>10 items</li></ul>'))
          .toBe('- a\\\n  **b**\\\n  10 items');
      });
    });

    describe('character references around a break', () => {
      test('&nbsp; lines next to a break are dropped as whitespace', () => {
        expect(htmlToMarkdown('<ul><li>a<br/>&nbsp;</li><li>b</li></ul>')).toBe('- a\n- b');
        expect(htmlToMarkdown('<ul><li>&nbsp;<br/>a</li></ul>')).toBe('- a');
        expect(htmlToMarkdown('<ul><li>a<br/>&nbsp;<br/>&nbsp;</li></ul>')).toBe('- a');
        expect(htmlToMarkdown('<ul><li>a<br/>&#160;</li></ul>')).toBe('- a');
        expect(htmlToMarkdown('<table><tr><td>a<br/>&nbsp;</td></tr></table>')).toBe('| a |\n| --- |');
        expect(htmlToMarkdown('<table><tr><td>&nbsp;<br/>&nbsp;</td></tr></table>')).toBe('| |\n| --- |');
      });

      test('&nbsp; in an item without a break is left exactly as before', () => {
        expect(htmlToMarkdown('<ul><li>a&nbsp;&nbsp;b</li></ul>')).toBe('- a b');
        expect(htmlToMarkdown('<ul><li>&nbsp;a</li></ul>')).toBe('- a');
      });

      test.each([
        // an opener built from a mix of literal text and references
        ['&#45;&nbsp;b', '\\- b'],
        ['-&#32;b', '\\- b'],
        ['---&#45;', '\\----'],
        ['#&#32;b', '\\# b'],
        ['*&#32;b', '\\* b'],
        ['1&#46; b', '1\\. b'],
        ['&#124;---&#124;', '\\|---|'],
        // a reference to a reference (the entity pass decodes `&amp;` first)
        ['&amp;#35; b', '\\# b'],
        ['&amp;#45; b', '\\- b'],
      ])('a continuation line that only decodes to a block opener is escaped: %s', (text, escaped) => {
        expect(htmlToMarkdown(`<ul><li>a<br/>${text}</li></ul>`)).toBe(`- a\\\n  ${escaped}`);
      });

      test('a backslash produced by a double-decoded reference is counted before the break', () => {
        expect(htmlToMarkdown('<ul><li>a&amp;#92;<br/>b</li></ul>')).toBe('- a\\\\\\\n  b');
      });

      test('a reference to a sentinel codepoint stays literal text on a continuation line', () => {
        const out = htmlToMarkdown('<ul><li>a<br/>&#xE002;x<br/>&#xE003;y<br/>&#xE000;z</li></ul>');
        expect(out).toBe('- a\\\n  \uE002x\\\n  \uE003y\\\n  \uE000z');
      });

      test('< and & written as references survive on an escaped line', () => {
        expect(htmlToMarkdown('<ul><li>a<br/>- &lt;b&gt; &amp;amp; c</li></ul>')).toBe('- a\\\n  \\- <b> &amp; c');
      });
    });

    test('<BR> is a break too, since HTML tag names are case-insensitive', () => {
      expect(htmlToMarkdown('<ul><li>a<BR>b</li></ul>')).toBe('- a\\\n  b');
    });

    test('a break in a cell holding a list is flattened with the list', () => {
      expect(htmlToMarkdown('<table><tr><td><ul><li>a<br/>b</li></ul></td></tr></table>'))
        .toBe('| a<br>b |\n| --- |');
    });

    test('table cells: header, several cells and surrounding whitespace', () => {
      expect(htmlToMarkdown('<table><tr><th>h1<br/>h2</th><th>k</th></tr><tr><td>a <br/> b<br/></td><td>c<br/>d</td></tr></table>'))
        .toBe('| h1<br>h2 | k |\n| --- | --- |\n| a<br>b | c<br>d |');
    });

    test('a table cell break does not leak into a following list', () => {
      expect(htmlToMarkdown('<table><tr><td>a<br/>b</td></tr></table><ul><li>c<br/>d</li></ul>'))
        .toBe('| a<br>b |\n| --- |\n\n- c\\\n  d');
    });

    test('literal U+E003 in content survives next to a real break', () => {
      expect(htmlToMarkdown('<ul><li>a\uE003b<br/>c</li></ul>')).toBe('- a\uE003b\\\n  c');
    });

    describe('matches storage → markdown for the same markup', () => {
      const BLOCK_STARTS = ['- b', '* b', '+ b', '1. b', '2) b', '# b', '&gt; b', '---', '-', '===', '* * *', '```js', '~~~', '--- | ---', '|:---|---:|'];
      test.each([
        '<ul><li>line1<br/>line2</li></ul>',
        '<ol><li>a<br/>b</li><li>c</li></ol>',
        '<ul><li>C:\\temp\\<br/>next</li></ul>',
        '<ul><li>a\\\\<br/>b</li></ul>',
        '<ul><li><p>a<br/>b</p><ul><li>c</li></ul></li></ul>',
        '<ul><li>P<ul><li>a<br/>b</li></ul></li></ul>',
        '<ul><li>a \n <br /> b<br/><br/>c</li></ul>',
        '<ul><li><br/>a<br/> </li><li><br/></li></ul>',
        '<ul><li><strong>a<br/>b</strong></li></ul>',
        '<ul><li><a href="https://e.com">x<br/>y</a></li></ul>',
        '<ul><li>x<br/>a | b<br/>--- | ---</li></ul>',
        '<ul><li>a<code>x<br/>- y</code></li></ul>',
        '<table><tr><th>h</th></tr><tr><td>a <br/> b<br/></td></tr></table>',
        '<table><tr><th>h1<br/>h2</th><th>k</th></tr><tr><td>a<br/>b</td><td>c<br/>d</td></tr></table>',
        '<table><tr><td><code>a<br/>b</code></td></tr></table>',
        '<p>a<br/>b</p>',
        '<ul><li>x<br/>&#35; y</li></ul>',
        '<ul><li>x<br/>&#45;&#45;&#45;</li></ul>',
        '<ul><li>a&#92;<br/>b</li></ul>',
        '<ul><li>a&amp;#92;<br/>b</li></ul>',
        '<ul><li>a<br/>&nbsp;</li><li>b</li></ul>',
        '<ul><li>&nbsp;<br/>a</li></ul>',
        '<table><tr><td>a<br/>&nbsp;</td></tr></table>',
        '<ul><li>a<br/>-&#32;b</li></ul>',
        '<ul><li>a<br/>---&#45;</li></ul>',
        '<ul><li>a<br/>&amp;#35; b</li></ul>',
        '<ul><li>a<br/>1&#46; b</li></ul>',
        '<ul><li>a<br/>&#124;---&#124;</li></ul>',
        ...BLOCK_STARTS.map((text) => `<ul><li>a<br/>${text}</li></ul>`),
      ])('%s', (html) => {
        expect(htmlToMarkdown(html)).toBe(converter.storageToMarkdown(html));
      });
    });
  });
});
