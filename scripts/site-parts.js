/**
 * The pieces every public page shares: head links, header, footer (officer names) and the rush facts.
 * Edit the files in scripts/site-parts/, then run:
 *   node scripts/site-parts.js          writes them into the pages, between the part comments
 *   node scripts/site-parts.js --check  changes nothing; fails if a page is out of step
 * The site still has no build step: the pages in the repository are the finished pages.
 */
var fs = require('fs'), path = require('path');
var root = path.join(__dirname, '..'), check = process.argv.indexOf('--check') !== -1;
var PAGES = ['index', 'rush', 'profession', 'brotherhood', 'service', 'sponsors', 'newsletter', '404'];
var NEEDED = ['head', 'header', 'footer'], bad = 0;

function part(name, page) {
  var html = fs.readFileSync(path.join(__dirname, 'site-parts', name + '.html'), 'utf8').replace(/\s+$/, '');
  if (name !== 'header' || page === '404') return html;
  var href = page === 'index' ? '/' : '/' + page;
  return html.replace(/<nav[\s\S]*?<\/nav>/g, function (nav) {
    return nav.replace('href="' + href + '"', 'href="' + href + '" aria-current="page"');
  });
}

PAGES.forEach(function (page) {
  var file = path.join(root, page + '.html'), before = fs.readFileSync(file, 'utf8'), seen = {};
  var after = before.replace(/(<!-- part:([a-z-]+) -->\n)[\s\S]*?([ \t]*<!-- \/part:\2 -->)/g, function (_, open, name, close) {
    seen[name] = true;
    return open + part(name, page) + '\n' + close;
  });
  NEEDED.forEach(function (n) { if (!seen[n]) { bad++; console.log(page + '.html has no part:' + n); } });
  if (after === before) return;
  if (check) { bad++; console.log(page + '.html is out of step: run node scripts/site-parts.js'); }
  else { fs.writeFileSync(file, after); console.log('updated ' + page + '.html'); }
});
console.log(bad ? bad + ' problem(s)' : 'site parts ok, ' + PAGES.length + ' pages');
process.exit(bad ? 1 : 0);
