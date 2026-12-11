const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', 'src');
const pairs = [['AdminJS', 'Admin'], ['PublicJS', 'Index'], ['ScreenJS', 'Screen']];
let ok = true;
for (const [js, html] of pairs) {
  const jsSrc = fs.readFileSync(path.join(SRC, js + '.html'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(SRC, html + '.html'), 'utf8');
  const ids = new Set();
  const re = /\$\(\s*'([^']+)'\s*\)|getElementById\(\s*'([^']+)'\s*\)/g;
  let m;
  while ((m = re.exec(jsSrc))) ids.add(m[1] || m[2]);
  const missing = [...ids].filter((id) => htmlSrc.indexOf('id="' + id + '"') === -1);
  if (missing.length) {
    ok = false;
    console.log('MISSING in ' + html + '.html referenced by ' + js + ': ' + missing.join(', '));
  } else {
    console.log('OK ' + js + ' -> ' + html + '.html (' + ids.size + ' ids)');
  }
}
process.exit(ok ? 0 : 1);
