// npm applies overrides only at the project root. Bundle the tested parser
// with html-to-text and carry the override into its packaged manifest so a
// consumer's npm ci won't resolve htmlparser2 10 and domutils 3 again.
// Remove this adapter once html-to-text supports htmlparser2 12.
const fs = require('node:fs');
const path = require('node:path');
const { dependencies } = require('../package.json');

const manifest = path.join(__dirname, '../node_modules/html-to-text/package.json');
const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
const range = dependencies.htmlparser2;
if (pkg.dependencies.htmlparser2 !== range) {
  if (pkg.dependencies.htmlparser2 !== '^10.1.0') {
    throw new Error('Review the htmlparser2 override for this version of html-to-text');
  }
  pkg.dependencies.htmlparser2 = range;
  fs.writeFileSync(manifest + '.tmp', JSON.stringify(pkg, null, 2) + '\n');
  fs.renameSync(manifest + '.tmp', manifest);
}
