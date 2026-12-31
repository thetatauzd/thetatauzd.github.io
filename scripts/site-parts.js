/**
 * The pieces pages share, kept once in scripts/site-parts/ and copied into every page between its part comments:
 *   node scripts/site-parts.js          writes them into the pages
 *   node scripts/site-parts.js --check  changes nothing; fails if a page is out of step
 * The site still has no build step: the pages in the repository are the finished pages.
 *
 * Public pages: head links, header, footer (officer names) and the rush facts.
 * Portal pages: what stands after the name in the comment is the page's own.
 *   part:portal-head TITLE        everything the head of a page with the wall needs, js/wall.js first
 *   part:portal-header HEADING    spinner, header and the three menus (no HEADING: the portal's name)
 *   part:portal-scripts A B C     Firebase, firebase-config, auth, then js/A.js js/B.js js/C.js in that order
 *                                 (jszip comes from its CDN; ../js/x is a file of the public site)
 * site-parts/portal-version.txt holds the cache number (?v=) of every portal page and a fingerprint of the files it stands
 * for. When a script or style changed, writing raises the number by one, and --check fails until that is done.
 */
var fs = require('fs'), path = require('path'), crypto = require('crypto');
var root = path.join(__dirname, '..'), check = process.argv.indexOf('--check') !== -1, bad = 0;
var PUBLIC = ['index', 'rush', 'profession', 'brotherhood', 'service', 'sponsors', 'newsletter', '404'];
var NEEDED = ['head', 'header', 'footer'], PORTAL_NEEDED = ['portal-head', 'portal-header', 'portal-scripts'];
/** Portal pages without all three parts: sign-in has no wall and no menus, pending no menus, the others are no pages of the portal. */
var FEWER = { login: ['portal-scripts'], pending: ['portal-head', 'portal-scripts'], join: [], 'tracker-preview': [], 'ops-tests': [] };
var FIREBASE = 'https://www.gstatic.com/firebasejs/9.22.0/firebase-';
// The same file and hash as in portal/js/auth.js, TOOLS.
var CDN = { jszip: 'src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js" integrity="sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG" crossorigin="anonymous"' };

function read(f) { return fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n'); }   // Windows may keep the files with \r\n
function partFile(name) { return read('scripts/site-parts/' + name + '.html').replace(/\s+$/, ''); }
function names(dir, end) { return fs.readdirSync(path.join(root, dir)).filter(function (f) { return f.slice(-end.length) === end; }).sort(); }

/** A fingerprint of every file a portal page loads with ?v=. */
function fingerprint() {
  var sum = crypto.createHash('sha1');
  names('portal/js', '.js').map(function (f) { return 'portal/js/' + f; }).concat(names('portal/css', '.css').map(function (f) { return 'portal/css/' + f; }), ['js/newsletter-config.js', 'js/rush-config.js'])
    .forEach(function (f) { sum.update(f + '\n' + read(f)); });
  return sum.digest('hex');
}
var VERSION = 'scripts/site-parts/portal-version.txt', kept = read(VERSION).trim().split(/\s+/), number = +kept[0], now = fingerprint();
if (kept[1] !== now) {
  if (check) { bad++; console.log('a portal script or style changed and the cache number is still ' + number + ': run node scripts/site-parts.js'); }
  else { number++; fs.writeFileSync(path.join(root, VERSION), number + ' ' + now + '\n'); console.log('cache number is now ' + number); }
}

function publicPart(name, page) {
  var html = partFile(name), href = page === 'index' ? '/' : '/' + page;
  if (name !== 'header' || page === '404') return html;
  return html.replace(/<nav[\s\S]*?<\/nav>/g, function (nav) {
    return nav.replace('href="' + href + '"', 'href="' + href + '" aria-current="page"');
  });
}
function script(attrs) { return '  <script ' + attrs + '></script>'; }
function own(name) { return script('src="' + (name.indexOf('../') === 0 ? '' : 'js/') + name + '.js?v=' + number + '"'); }
function portalPart(name, text) {
  if (name !== 'portal-scripts') return partFile(name).replace('{text}', function () { return text || 'ΘΤ ΖΔ Brother Portal'; });
  var list = text ? text.split(' ') : [];
  return ['app', 'auth', 'database'].map(function (n) { return script('src="' + FIREBASE + n + '-compat.js"'); })
    .concat(list.filter(function (n) { return CDN[n]; }).map(function (n) { return script(CDN[n]); }),
      ['firebase-config', 'auth'].map(own), list.filter(function (n) { return !CDN[n]; }).map(own)).join('\n');
}

function write(page, needed, part) {
  var before = read(page + '.html'), seen = {};
  var after = before.replace(/(<!-- part:([a-z-]+)(?: (.+?))? -->\n)[\s\S]*?([ \t]*<!-- \/part:\2 -->)/g, function (_, open, name, text, close) {
    seen[name] = true;
    return open + part(name, text) + '\n' + close;
  });
  if (page.indexOf('portal/') === 0) after = after.replace(/\?v=\d+/g, '?v=' + number);
  needed.forEach(function (n) { if (!seen[n]) { bad++; console.log(page + '.html has no part:' + n); } });
  if (after === before) return;
  if (check) { bad++; console.log(page + '.html is out of step: run node scripts/site-parts.js'); }
  else { fs.writeFileSync(path.join(root, page + '.html'), after); console.log('updated ' + page + '.html'); }
}

PUBLIC.forEach(function (page) { write(page, NEEDED, function (name) { return publicPart(name, page); }); });
var portal = names('portal', '.html').map(function (f) { return f.slice(0, -5); });
portal.forEach(function (page) { write('portal/' + page, FEWER[page] || PORTAL_NEEDED, portalPart); });
console.log(bad ? bad + ' problem(s)' : 'site parts ok, ' + (PUBLIC.length + portal.length) + ' pages');
process.exit(bad ? 1 : 0);
