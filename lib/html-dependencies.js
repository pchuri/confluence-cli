// htmlparser2 12 is ESM-only. Keep the synchronous conversion API on Node
// versions without require(esm), including Node 20.0–20.18 and Jest.
const load = require('jiti').createJiti(__filename, { tryNative: true });

module.exports = {
  htmlparser2: load('htmlparser2'),
  htmlToText: load('html-to-text').convert
};
