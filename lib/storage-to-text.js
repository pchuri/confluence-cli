const { htmlToText, htmlparser2: { parseDocument } } = require('./html-dependencies');

// Macros that show their plain-text body on the page as written. Others,
// such as html, hold source that the page never shows.
const LITERAL_BODY_MACROS = new Set(['code', 'noformat']);

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// html-to-text parses storage as HTML, where a CDATA section is a comment
// and is dropped. Rewrite literal macro bodies as <pre> so they survive.
function literalBodiesToPre(storage) {
  const document = parseDocument(storage, {
    xmlMode: true, decodeEntities: false, withStartIndices: true, withEndIndices: true,
  });
  const stack = [document];
  let output = '';
  let position = 0;
  while (stack.length) {
    const node = stack.pop();
    if (node.name === 'ac:structured-macro' && LITERAL_BODY_MACROS.has(node.attribs['ac:name'])) {
      const body = node.children.find((child) => child.name === 'ac:plain-text-body');
      if (body) {
        const content = body.children.map((child) => {
          if (child.type === 'cdata') return escapeHtml(child.children.map((text) => text.data).join(''));
          return child.type === 'text' ? child.data : '';
        }).join('');
        output += `${storage.slice(position, body.startIndex)}<pre>${content}</pre>`;
        position = body.endIndex + 1;
      }
      continue;
    }
    // Reversed so nodes are visited in document order, which the slices need.
    for (let i = (node.children || []).length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return output + storage.slice(position);
}

function storageToText(storage, options) {
  return htmlToText(literalBodiesToPre(storage), options);
}

module.exports = { storageToText };
