#!/usr/bin/env node
/**
 * Runs the real portal/js/auth.js (with a stub Firebase, no DOM) and checks the phone Menu sheet that
 * PortalAuth.navSheetHtml builds: it lists the same visibleNav sets as the laptop menus, the Admin items only
 * for role 'admin' (visibleNav('admin') has no filter of its own: on laptops the Admin dropdown stays hidden
 * for everyone else), Chapter Ops only when the person can open a page in it, the name escaped, and no second
 * #btn-signout id. Invented names only. Never touches the live database.
 * Usage: node scripts/nav-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var src = fs.readFileSync(path.join(root, 'portal/js/auth.js'), 'utf8');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function ok(name, cond) { eq(name, !!cond, true); }

var ctx = { console: console, firebase: { auth: function () { return {}; }, database: function () { return {}; } } };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(src, ctx);
var A = ctx.PortalAuth;

function all(re, s) { var out = [], m; while ((m = re.exec(s))) out.push(m[1]); return out; }
function hrefs(html) { return all(/<a href="([^"]+)"/g, html); }
function labels(html) { return all(/<div class="dd-section-label">([^<]*)<\/div>/g, html); }
function navHrefs(group, profile) {
  return A.visibleNav(group, profile).filter(function (it) { return it.href; }).map(function (it) { return it.href; });
}
var GUIDE = 'https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/docs/officer-guide.md';
var ME = ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', '/'];
var OPS = ['attendance', 'standards-board', 'treasurer', 'service', 'marshal', 'semester', 'settings', GUIDE];
var ADMIN = ['admin', 'portal-links', 'newsletters-admin', 'site-admin', 'standards', 'regent', 'history'];

ok('PortalAuth.navSheetHtml exists', A && typeof A.navSheetHtml === 'function');
if (!A || typeof A.navSheetHtml !== 'function') {
  console.log('\n' + fail + ' of ' + (pass + fail) + ' checks FAILED.');
  process.exit(1);
}

// A plain active brother: his own pages only.
var brother = { role: 'member', name: 'Alex Example' };
var h = A.navSheetHtml(brother);
eq('brother: only his own pages', hrefs(h), ME);
eq('brother: one section, headed by his name', labels(h), ['Alex Example']);
ok('brother: no Chapter Ops or Admin heading', h.indexOf('Chapter Ops') === -1 && h.indexOf('>Admin<') === -1);
ok('brother: no Officer guide', h.indexOf('officer-guide') === -1);
ok('brother: a Sign out button without a second #btn-signout id',
  /<button type="button" class="dd-signout">Sign out<\/button>$/.test(h) && h.indexOf('btn-signout') === -1);

// Empty perms and positions are still a plain brother.
eq('brother with empty perms and positions: same list',
  hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', perms: { finance: false }, positions: {} })), ME);

// A finance officer: his pages, then Chapter Ops with Treasurer and the guide; never Admin.
var treasurer = { role: 'member', name: 'Sam Sample', perms: { finance: true } };
h = A.navSheetHtml(treasurer);
eq('treasurer: own pages, then Treasurer and the guide', hrefs(h), ME.concat(['treasurer', GUIDE]));
eq('treasurer: name and Chapter Ops headings, no Admin', labels(h), ['Sam Sample', 'Chapter Ops']);

// A position without capabilities: an officer, so the guide only.
h = A.navSheetHtml({ role: 'member', name: 'Pat Placeholder', positions: { historian: true } });
eq('position only: Chapter Ops holds the guide alone', hrefs(h), ME.concat([GUIDE]));

// The legacy rush_chair role: the Event Timer, nothing else extra.
h = A.navSheetHtml({ role: 'rush_chair', name: 'Rory Rush' });
eq('rush chair: own pages plus the Event Timer', hrefs(h), ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', 'timer', '/']);
ok('rush chair: no Admin heading', labels(h).indexOf('Admin') === -1);

// A role that only looks like admin is not admin.
h = A.navSheetHtml({ role: 'Admin', name: 'Case Test' });
ok('role "Admin" (wrong case): no Admin items', ADMIN.every(function (x) { return hrefs(h).indexOf(x) === -1; }));

// An admin: everything, in laptop order.
var admin = { role: 'admin', name: 'Jordan Admin' };
h = A.navSheetHtml(admin);
eq('admin: own pages (with timer), all of Chapter Ops, all of Admin', hrefs(h),
  ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', 'timer', '/'].concat(OPS, ADMIN));
eq('admin: headings in order, Voting inside Admin', labels(h), ['Jordan Admin', 'Chapter Ops', 'Admin', 'Voting']);
ok('admin: the Officer guide opens in a new tab', h.indexOf('<a href="' + GUIDE + '" target="_blank" rel="noopener">Officer guide</a>') !== -1);

// Parity with the laptop menus for every profile above.
[brother, treasurer, admin, { role: 'member', name: 'Lee Lab', perms: { attendance: true, service: true } }].forEach(function (p) {
  var want = navHrefs('me', p).concat(navHrefs('ops', p), p.role === 'admin' ? navHrefs('admin', p) : []);
  eq('parity with the laptop menus: ' + p.name, hrefs(A.navSheetHtml(p)), want);
});

// The name is escaped (brothers type it at registration) and falls back like the laptop toggle.
h = A.navSheetHtml({ role: 'member', name: '<img src=x onerror=alert(1)> & "Q"' });
eq('name escaped', labels(h)[0], '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Q&quot;');
eq('no name: the email heads the list', labels(A.navSheetHtml({ role: 'member', email: 'someone@example.com' }))[0], 'someone@example.com');
eq('no name or email: Brother', labels(A.navSheetHtml({ role: 'member' }))[0], 'Brother');

// The page wiring: buildMenus fills #nav-sheet with navSheetHtml; initNav makes the button and the sheet.
var build = src.slice(src.indexOf('function buildMenus'), src.indexOf('function initNav'));
ok('buildMenus fills #nav-sheet from navSheetHtml(profile)', /getElementById\('nav-sheet'\)/.test(build) && /navSheetHtml\(profile\)/.test(build));
ok('the Menu button is button#nav-menu-btn', /\.id = 'nav-menu-btn'/.test(src) && /createElement\('button'\)/.test(src));
ok('the sheet is div#nav-sheet', /\.id = 'nav-sheet'/.test(src) && /createElement\('div'\)/.test(src));
ok('Escape closes the sheet', /'Escape'/.test(src));
var added = src.slice(src.indexOf('function escHtml'), src.indexOf('global.PortalAuth'));
ok('the new menu code is plain ES5', added.length > 0 && !/=>|`|^\s*(let|const|class)\s/m.test(added));

console.log('');
console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
