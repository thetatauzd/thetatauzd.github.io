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
var ME = ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', 'resume-bank', '/'];
var OPS = ['attendance', 'standards-board', 'treasurer', 'service', 'marshal', 'brother-updates', 'semester', 'settings', GUIDE];
var ADMIN = ['admin', 'portal-links', 'newsletters-admin', 'site-admin', 'import-updates', 'standards', 'regent', 'history'];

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

// The Semester update link: only while a window is open and he is asked (the takeover sets profile.updateTerm).
eq('brother with an open update window: Semester update right after Portal home',
  hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', status: 'active', updateTerm: 'S27' })), ['/portal', 'update'].concat(ME.slice(1)));
ok('the link reads Semester update', A.navSheetHtml({ role: 'member', name: 'Alex Example', updateTerm: 'S27' }).indexOf('<a href="update">Semester update</a>') !== -1);
eq('no open window (no updateTerm): no Semester update link, for a brother or an admin',
  [hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', updateTerm: null })).indexOf('update'), navHrefs('me', { role: 'admin' }).indexOf('update')], [-1, -1]);
eq('admin with an open window: the link too, laptop menu and phone sheet alike',
  [navHrefs('me', { role: 'admin', updateTerm: 'S27' }).indexOf('update'), hrefs(A.navSheetHtml({ role: 'admin', name: 'Jordan Admin', updateTerm: 'S27' })).indexOf('update')], [1, 1]);

// The Resume bank: every approved member, pledges included (owner's decision, December 2026); never a pending sign-up.
ok('Resume bank: the link reads Resume bank, right after Family tree', A.navSheetHtml(brother).indexOf('<a href="family-tree">Family tree</a><a href="resume-bank">Resume bank</a>') !== -1);
eq('Resume bank: a pledge sees it too (status pnm, or the legacy role pnm), laptop menu and phone sheet alike',
  [navHrefs('me', { role: 'member', status: 'pnm' }).indexOf('resume-bank') !== -1, navHrefs('me', { role: 'pnm' }).indexOf('resume-bank') !== -1,
    hrefs(A.navSheetHtml({ role: 'member', name: 'Parker Pledge', status: 'pnm' })).indexOf('resume-bank') !== -1], [true, true, true]);
eq('Resume bank: a pledge has the same pages of his own as a brother', navHrefs('me', { role: 'member', status: 'pnm' }), ME);
eq('Resume bank: active, co-op, abroad and alumni see it, and an admin',
  ['active', 'coop', 'abroad', 'alumnus'].map(function (st) { return navHrefs('me', { role: 'member', status: st }).indexOf('resume-bank') !== -1; })
    .concat([navHrefs('me', { role: 'admin', status: 'pnm' }).indexOf('resume-bank') !== -1]), [true, true, true, true, true]);
eq('Resume bank: never a pending sign-up (role or status pending)',
  [navHrefs('me', { role: 'pending', status: 'pending' }).indexOf('resume-bank'), navHrefs('me', { role: 'member', status: 'pending' }).indexOf('resume-bank')], [-1, -1]);
eq('Resume bank: PortalAuth.isMember is the same test the page uses (an approved account, pledges included; admins always)',
  [A.isMember({ role: 'member', status: 'active' }), A.isMember({ role: 'member', status: 'pnm' }), A.isMember({ role: 'pnm' }), A.isMember({ role: 'admin', status: 'pending' }), A.isMember(null),
    A.isMember({ role: 'pending', status: 'pending' }), A.isMember({ role: 'pending' }), A.isMember({ role: 'member', status: 'pending' })],
  [true, true, true, true, false, false, false, false]);
var linksCtx = { console: console };
linksCtx.window = linksCtx;
vm.createContext(linksCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/portal-links-core.js'), 'utf8'), linksCtx);
var L = linksCtx.PortalLinks, rbTile = null;
Object.keys(L.DEFAULT).forEach(function (sec) { var links = L.DEFAULT[sec].links || {}; if (links['resume-bank']) rbTile = links['resume-bank']; });
eq('Resume bank: the default Portal Links tile is for everyone, so a pledge sees it on Home',
  [rbTile && rbTile.audience, rbTile && L.canSee(rbTile, { role: 'member', status: 'pnm' })], ['all', true]);

// Empty perms and positions are still a plain brother.
eq('brother with empty perms and positions: same list',
  hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', perms: { finance: false }, positions: {} })), ME);

// A finance officer: his pages, then Chapter Ops with Treasurer and the guide; never Admin.
var treasurer = { role: 'member', name: 'Sam Sample', perms: { finance: true } };
h = A.navSheetHtml(treasurer);
eq('treasurer: own pages, then Treasurer and the guide', hrefs(h), ME.concat(['treasurer', GUIDE]));
eq('treasurer: name and Chapter Ops headings, no Admin', labels(h), ['Sam Sample', 'Chapter Ops']);

// Brother updates: holders of members (and admins) only; finance alone does not open it.
h = A.navSheetHtml({ role: 'member', name: 'Morgan Records', perms: { members: true } });
eq('members holder: own pages, then Brother updates and the guide', hrefs(h), ME.concat(['brother-updates', GUIDE]));
ok('Brother updates: the menu label reads Brother updates', h.indexOf('<a href="brother-updates">Brother updates</a>') !== -1);
eq('Brother updates: not for a finance-only or a plain brother', [navHrefs('ops', treasurer).indexOf('brother-updates'), navHrefs('ops', brother).indexOf('brother-updates')], [-1, -1]);

// A position without capabilities: an officer, so the guide only.
h = A.navSheetHtml({ role: 'member', name: 'Pat Placeholder', positions: { historian: true } });
eq('position only: Chapter Ops holds the guide alone', hrefs(h), ME.concat([GUIDE]));

// The legacy rush_chair role: the Event Timer, nothing else extra.
h = A.navSheetHtml({ role: 'rush_chair', name: 'Rory Rush' });
eq('rush chair: own pages plus the Event Timer', hrefs(h), ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', 'resume-bank', 'timer', '/']);
ok('rush chair: no Admin heading', labels(h).indexOf('Admin') === -1);

// A role that only looks like admin is not admin.
h = A.navSheetHtml({ role: 'Admin', name: 'Case Test' });
ok('role "Admin" (wrong case): no Admin items', ADMIN.every(function (x) { return hrefs(h).indexOf(x) === -1; }));

// An admin: everything, in laptop order.
var admin = { role: 'admin', name: 'Jordan Admin' };
h = A.navSheetHtml(admin);
eq('admin: own pages (with timer), all of Chapter Ops, all of Admin', hrefs(h),
  ['/portal', 'voting', 'tracker', 'excuse', 'log-service', 'family-tree', 'resume-bank', 'timer', '/'].concat(OPS, ADMIN));
eq('admin: headings in order, Voting inside Admin', labels(h), ['Jordan Admin', 'Chapter Ops', 'Admin', 'Voting']);
ok('admin: the Officer guide opens in a new tab', h.indexOf('<a href="' + GUIDE + '" target="_blank" rel="noopener">Officer guide</a>') !== -1);
eq('Fall 2026 import: in the Admin menu, after Website; an exec with every capability who is not an admin never sees it',
  [h.indexOf('<a href="import-updates">Fall 2026 import</a>') !== -1,
    hrefs(A.navSheetHtml({ role: 'member', name: 'Exec Example', perms: { members: true, settings: true, finance: true, standards: true, tree: true } })).indexOf('import-updates')],
  [true, -1]);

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

// The page wiring, driven against a small stub document (no browser): makeNavSheet builds the Menu button and
// the sheet, the click and Escape and focus handlers toggle them.
function stubNode(tag) {
  var n = { tag: tag, children: [], attrs: {}, handlers: {}, cls: {}, parent: null, id: '', className: '', hasFocus: false };
  n.classList = {
    toggle: function (c, on) { if (on) n.cls[c] = true; else delete n.cls[c]; },
    contains: function (c) { return !!n.cls[c]; }
  };
  n.setAttribute = function (k, v) { n.attrs[k] = String(v); };
  n.getAttribute = function (k) { return n.attrs.hasOwnProperty(k) ? n.attrs[k] : null; };
  n.appendChild = function (c) { c.parent = n; n.children.push(c); return c; };
  n.addEventListener = function (t, f) { (n.handlers[t] = n.handlers[t] || []).push(f); };
  n.fire = function (t, e) { e = e || {}; e.target = e.target || n; (n.handlers[t] || []).forEach(function (f) { f(e); }); };
  n.contains = function (o) { for (; o; o = o.parent) if (o === n) return true; return false; };
  n.querySelector = function (sel) { return sel === 'a, button' ? n.firstFocusable || null : (n.byClass && n.byClass[sel.replace('.', '')]) || null; };
  n.focus = function () { stubDoc.activeElement = n; };
  n.closest = function (sel) { return sel === 'a' && n.tag === 'a' ? n : null; };
  return n;
}
var stubDoc = { handlers: {}, activeElement: null };
stubDoc.createElement = stubNode;
stubDoc.addEventListener = function (t, f) { (stubDoc.handlers[t] = stubDoc.handlers[t] || []).push(f); };
var header = stubNode('header'), info = stubNode('div');
header.byClass = { 'user-info': info };
stubDoc.querySelector = function (sel) { return sel === '.portal-header' ? header : null; };
var mqHandlers = [];
// auth.js reads the globals document and matchMedia at call time, so give its context those two.
ctx.document = stubDoc;
ctx.matchMedia = function (q) {
  return { media: q, addEventListener: function (t, f) { if (t === 'change') mqHandlers.push(f); } };
};
A.makeNavSheet();
var menuBtn = info.children[0];
var sheet = header.children.filter(function (c) { return c.id === 'nav-sheet'; })[0];
var backdrop = header.children.filter(function (c) { return c.className === 'nav-sheet-backdrop'; })[0];
ok('the Menu button is a button#nav-menu-btn inside .user-info, closed to start',
  menuBtn && menuBtn.tag === 'button' && menuBtn.id === 'nav-menu-btn' && menuBtn.getAttribute('aria-expanded') === 'false');
ok('the sheet is div#nav-sheet inside the header, labelled, with a backdrop', sheet && sheet.tag === 'div' && sheet.getAttribute('aria-label') === 'Portal menu' && backdrop);
var firstLink = stubNode('a');
firstLink.parent = sheet;
sheet.firstFocusable = firstLink;
function pressEscape() { (stubDoc.handlers.keydown || []).forEach(function (f) { f({ key: 'Escape' }); }); }
menuBtn.fire('click');
ok('click opens: sheet and backdrop get class open, aria-expanded true', sheet.classList.contains('open') && backdrop.classList.contains('open') && menuBtn.getAttribute('aria-expanded') === 'true');
ok('open: focus moves to the first link in the sheet', stubDoc.activeElement === firstLink);
pressEscape();
ok('Escape closes: class open gone, aria-expanded false', !sheet.classList.contains('open') && !backdrop.classList.contains('open') && menuBtn.getAttribute('aria-expanded') === 'false');
ok('Escape: focus goes back to the Menu button', stubDoc.activeElement === menuBtn);

menuBtn.fire('click');
var outside = stubNode('a');
sheet.fire('focusout', { relatedTarget: firstLink });
ok('focus moving inside the sheet keeps it open', sheet.classList.contains('open'));
sheet.fire('focusout', { relatedTarget: menuBtn });
ok('focus moving to the Menu button keeps it open', sheet.classList.contains('open'));
sheet.fire('focusout', { relatedTarget: outside });
ok('focus leaving for an element outside the sheet closes it', !sheet.classList.contains('open') && menuBtn.getAttribute('aria-expanded') === 'false');

menuBtn.fire('click');
var blank = stubNode('a'); blank.parent = sheet; blank.attrs.target = '_blank';
sheet.fire('click', { target: blank });
ok('a target=_blank link closes the sheet and returns focus to the Menu button', !sheet.classList.contains('open') && stubDoc.activeElement === menuBtn);
menuBtn.fire('click');
stubDoc.activeElement = null;
var same = stubNode('a'); same.parent = sheet;
sheet.fire('click', { target: same });
ok('a same-tab link closes the sheet and leaves focus alone (the page is changing)', !sheet.classList.contains('open') && stubDoc.activeElement === null);

menuBtn.fire('click');
ok('a (max-width: 768px) media query is watched', mqHandlers.length === 1);
mqHandlers[0]({ matches: false });
ok('crossing 768px closes the sheet and resets aria-expanded', !sheet.classList.contains('open') && !backdrop.classList.contains('open') && menuBtn.getAttribute('aria-expanded') === 'false');

// buildMenus fills #nav-sheet with navSheetHtml(profile) (source text only: no page here to run it on).
var build = src.slice(src.indexOf('function buildMenus'), src.indexOf('function makeNavSheet'));
ok('buildMenus source assigns navSheetHtml(profile) to #nav-sheet', /getElementById\('nav-sheet'\)/.test(build) && /navSheetHtml\(profile\)/.test(build));
var added = src.slice(src.indexOf('function escHtml'), src.indexOf('global.PortalAuth'));
ok('the new menu code is plain ES5', added.length > 0 && !/=>|`|^\s*(let|const|class)\s/m.test(added));

// Timeline header (Stats, member page): 13px label, wraps at spaces only, narrower number columns under 360px.
var css = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'css', 'portal.css'), 'utf8');
var tlPhone = css.slice(css.indexOf('@media (max-width: 600px) {\n  .ops-section .timeline li'), css.indexOf('/* Roll call'));
ok('timeline header keeps the 13px label size on phones', !/tl-head[^}]*font-size/.test(tlPhone));
ok('timeline header never breaks inside a word', !/overflow-wrap:\s*anywhere/.test(tlPhone));
ok('timeline columns are narrowed at 360px and under', /@media \(max-width: 360px\) \{\s*\.ops-section \.timeline li \{ grid-template-columns: 3\.6rem minmax\(0, 1fr\) 3\.2rem 2\.8rem/.test(tlPhone));

// Shared heritage patterns (Task 3 hand-offs, first used by Stats).
function rule(sel) { var i = css.indexOf('\n' + sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i) + 1); }
var statValue = rule('.stat-tile .stat-value');
var plain = /font-size:\s*([\d.]+)rem;(?:\s*\/\*[^*]*\*\/)?\s*font-size:\s*clamp\([^)]*cqi/.exec(statValue);
ok('stat tile values: a narrow plain size (1.25rem or less) comes before the cqi size, for Safari without container units', plain && Number(plain[1]) <= 1.25);
ok('stat tile values never break inside a number', statValue && !/overflow-wrap:\s*(break-word|anywhere)|word-break/.test(statValue));
ok('the page title grows to 34px from 769px (768px is still a phone)', /@media \(min-width: 769px\) \{\s*\.page-title \{ font-size: 2\.125rem; \}/.test(css) && !/@media \(min-width: 768px\) \{\s*\.page-title/.test(css));
var stackPhone = css.slice(css.indexOf('@media (max-width: 768px) {\n  .stack-table'), css.indexOf('/* Heritage base'));
ok('stacked tables: td.stack-key keeps the key number on the name line', /\.stack-table td\.stack-key \{[^}]*order: 1/.test(stackPhone));
ok('stacked tables: td.stack-meta cells share one line under the title', /\.stack-table td\.stack-meta \{[^}]*order: 3/.test(stackPhone));

// Standards Board (Task 6): no inline styles, the old table rule is gone, open rows survive a re-render.
var sbHtml = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'standards-board.html'), 'utf8');
var sbJs = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'js', 'standards-board.js'), 'utf8');
ok('Standards Board: no inline style attributes in the page or its templates', !/\sstyle=/.test(sbHtml) && !/style=/.test(sbJs));
ok('Standards Board: the retired #db-table phone rule is gone', css.indexOf('#db-table') === -1);
ok('Standards Board: a brother row re-renders open when it was open (openRows by uid, kept on toggle)', /openRows\[r\.uid\] \? ' open'/.test(sbJs) && /addEventListener\('toggle', function \(\) \{ openRows\[this\.getAttribute\('data-uid'\)\] = this\.open;/.test(sbJs));
ok('Standards Board: the bulk bar sits after the list, inside the excuse card', sbHtml.indexOf('id="exc-list"') < sbHtml.indexOf('id="exc-bulk"') && sbHtml.indexOf('id="exc-bulk"') < sbHtml.indexOf('class="live-side"'));

// Treasurer (Task 7): no inline styles; the money wiring keeps its structure; the new looks stay off other pages.
var trHtml = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'treasurer.html'), 'utf8');
var trJs = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'js', 'treasurer.js'), 'utf8');
ok('Treasurer: no inline style attributes in the page or its templates', !/\sstyle=/.test(trHtml) && !/style=/.test(trJs));
ok('Treasurer: the retired .bal-stats and #bal-list .cand-name rules are gone', css.indexOf('bal-stats') === -1 && css.indexOf('#bal-list .cand-name') === -1);
var payForm = trJs.slice(trJs.indexOf("var acts = c.settled ? '' :"), trJs.indexOf("var status = "));
var chargeBox = trJs.slice(trJs.indexOf("return '<div class=\"rd\">'"), trJs.indexOf("}).join('');", trJs.indexOf("return '<div class=\"rd\">'")));
ok('Treasurer: each charge is its own .rd box holding its payment form (Record payment reads .pay-amt and .pay-method with closest(\'.rd\'))', /this\.closest\('\.rd'\)/.test(trJs) && /\+\s*hist \+ acts \+ '<\/div>'/.test(chargeBox) && /class="field pay-amt"[^>]*placeholder="' \+ c\.owed \+ '"/.test(payForm) && /class="field pay-method"/.test(payForm) && /data-a="payment" data-uid="' \+ esc\(r\.uid\) \+ '" data-key="' \+ esc\(c\.key\) \+ '"/.test(payForm));
ok('Treasurer: payment methods are stored lower case', /<option value="venmo">Venmo<\/option><option value="cash">Cash<\/option><option value="check">Check<\/option><option value="zelle">Zelle<\/option><option value="other">Other<\/option>/.test(payForm));
ok('Treasurer: a brother row stays a details.cand with data-uid (reverse charge finds the uid with closest)', /closest\('details\.cand'\)\.getAttribute\('data-uid'\)/.test(trJs) && /'<details class="cand[^"]*" data-uid="' \+ esc\(r\.uid\) \+ '">/.test(trJs));
var trStart = css.indexOf('/* ── Treasurer (treasurer.html) ──'), trEnd = trStart < 0 ? -1 : css.indexOf('/* ── ', trStart + 10);
var trCss = trStart < 0 ? '' : css.slice(trStart, trEnd < 0 ? css.length : trEnd);
var trSelectors = trCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}').split(/[{},]/).map(function (s) { return s.trim(); }).filter(function (s) { return /\.(cand|rd|rchip)\b/.test(s); });
ok('Treasurer: the .cand / .rd looks are scoped to #bal-list (settings, service and the voting History page keep theirs)', trCss.length > 0 && trSelectors.length > 0 && trSelectors.every(function (s) { return s.indexOf('#bal-list ') === 0; }));
ok('Treasurer: no .rchip left in its templates (the voting History page owns that look)', trJs.indexOf('rchip') === -1);
// The amount box shows the amount owed as its placeholder (Record payment records it when the box is blank). At 320px a
// third of the pay form (68px) cuts off "15240.5", so at 360px and under the amount gets at least half the form.
var payPhoneAt = trCss.indexOf('@media (max-width: 360px) {\n  #bal-list .pay-');
var payPhone = payPhoneAt < 0 ? '' : trCss.slice(payPhoneAt, trCss.indexOf('\n}', payPhoneAt));
function paySpan(cls) { var m = new RegExp('#bal-list \\.' + cls + '\\b[^{]*\\{ grid-column: span (\\d)').exec(payPhone); return m ? Number(m[1]) : 0; }
ok('Treasurer: at 360px and under the amount box gets half the pay form or more (the owed amount stays readable)', paySpan('pay-amt') >= 3 && paySpan('pay-method') >= 3 && (paySpan('pay-amt') + paySpan('pay-method') === 6 || paySpan('pay-amt') === 6));

// The page is called Demerits (the address stays standards-board); "Standards Board" stays for the chapter body.
ok('Demerits: the menu label, page title and header say Demerits', /href: 'standards-board', label: 'Demerits'/.test(src) && /<title>Brother Portal \u2013 Demerits<\/title>/.test(sbHtml) && /<h1 class="page-title">Demerits<\/h1>/.test(sbHtml));

// Menu labels are sentence case; "Stats" and "Demerits" are names. Stats says the same in the menu, tab and header.
var navLabels = all(/label: '([^']*)'/g, src.slice(src.indexOf('var NAV = {'), src.indexOf('function visibleNav')));
var NAMES = ['Stats', 'Demerits', 'Chapter Ops', 'Voting', 'Standards', 'Treasurer', 'Marshal', 'Attendance', 'Newsletters', 'Website'];
var titleCase = navLabels.filter(function (l) { return NAMES.indexOf(l) === -1 && /\s[A-Z]/.test(l.replace(/\bPortal home\b/, '')); });
eq('menu labels are sentence case (names aside)', titleCase, []);
ok('menu labels include the sentence-case ones', ['Family tree', 'Event timer', 'Service hours', 'Semester setup', 'Chapter settings', 'User management', 'Portal links'].every(function (l) { return navLabels.indexOf(l) !== -1; }));
var trHtml = fs.readFileSync(path.join(root, 'portal/tracker.html'), 'utf8');
ok('Stats: the menu label, tab title and header say Stats', /href: 'tracker', label: 'Stats'/.test(src) && /<title>Stats<\/title>/.test(trHtml) && /<h1>Stats<\/h1>/.test(trHtml) && !/Theta Tau Tracker/.test(trHtml + src));

console.log('');
console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
