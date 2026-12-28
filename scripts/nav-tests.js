#!/usr/bin/env node
/**
 * Runs the real portal/js/auth.js (with a stub Firebase, no DOM) and checks the header menus:
 *  - every kind of person has exactly the links he had before the menus got headings (December 2026), on a laptop and
 *    in the phone Menu sheet that PortalAuth.navSheetHtml builds;
 *  - a heading shows only with a link under it; Officer tools and Admin are groups that fold open in the phone sheet,
 *    closed to start except the one holding the current page;
 *  - the Admin items only for role 'admin' (visibleNav('admin') has no filter of its own: on laptops the Admin
 *    dropdown stays hidden for everyone else), the name escaped, and no second #btn-signout id;
 *  - the wiring: the sheet, its folds and the laptop dropdowns open and close by click, Escape and leaving focus.
 * Invented names only. Never touches the live database.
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
function labels(html) { return all(/<div class="dd-section-label"[^>]*>([^<]*)<\/div>/g, html); }
/** The fold buttons of the phone sheet: [label, aria-expanded, the id it controls]. */
function folds(html) {
  var re = /<button type="button" class="nav-fold" aria-expanded="(true|false)" aria-controls="([^"]+)">([^<]*)<\/button>/g, out = [], m;
  while ((m = re.exec(html))) out.push([m[3], m[1], m[2]]);
  return out;
}
/** The panel a fold button controls: its opening tag, right after the button. */
function panelTag(html, id) { var m = new RegExp('</button>(<div [^>]*id="' + id + '"[^>]*>)').exec(html); return m ? m[1] : ''; }
/** One menu as text: headings as '# Week to week', then the labels of the links under each. */
function outline(group, profile) { return A.visibleNav(group, profile).map(function (it) { return it.section ? '# ' + it.section : it.label; }); }
function navHrefs(group, profile) {
  return A.visibleNav(group, profile).filter(function (it) { return it.href; }).map(function (it) { return it.href; });
}
var GUIDE = 'help';
var ME = ['tracker', 'excuse', 'log-service', 'log-pd'], CHAPTER = ['voting', 'minutes', 'service-board', 'brothers', 'family-tree', 'resume-bank'];
var ME_PLEDGE = ['pledge-week', 'tracker', 'log-service'], CHAPTER_PLEDGE = CHAPTER.filter(function (h) { return h !== 'minutes' && h !== 'voting'; });   // the weekly form; no excuses, no votes, no PD hours (pledges owe none) and no chapter minutes (chapter talks about pledges)
/** The phone sheet from top to bottom: Home, his own pages, Chapter, Officer tools, Admin, Back to site. */
function whole(ops, admin, me, chapter) { return ['/portal'].concat(me || ME, chapter || CHAPTER, ops || [], admin || [], ['/']); }
var OPS = ['attendance', 'minutes-edit', 'email', 'standards-board', 'treasurer', 'service', 'pd-hours', 'marshal', 'brother-updates', 'semester', 'settings', GUIDE];
var OPS_TIMER = OPS.slice(0, 7).concat('timer', OPS.slice(7));
var OPS_ADMIN = OPS_TIMER.slice(0, 8).concat('standards', 'regent', 'history', OPS_TIMER.slice(8));   // the voting pages: admins only, as the pages themselves
var ADMIN = ['admin', 'site-admin', 'newsletters-admin', 'portal-links'];

ok('PortalAuth.navSheetHtml exists', A && typeof A.navSheetHtml === 'function');
if (!A || typeof A.navSheetHtml !== 'function') {
  console.log('\n' + fail + ' of ' + (pass + fail) + ' checks FAILED.');
  process.exit(1);
}

// A plain active brother: his own pages only.
var brother = { role: 'member', name: 'Alex Example' };
var h = A.navSheetHtml(brother);
eq('brother: Home, his own pages and the chapter\'s', hrefs(h), whole());
eq('brother: two sections, headed by his name and Chapter', labels(h), ['Alex Example', 'Chapter']);
ok('brother: no Officer tools or Admin heading', folds(h).length === 0 && h.indexOf('Officer tools') === -1 && h.indexOf('>Admin<') === -1);
ok('brother: no Officer help', h.indexOf('href="help"') === -1);
ok('brother: a Sign out button without a second #btn-signout id',
  /<button type="button" class="dd-signout">Sign out<\/button>$/.test(h) && h.indexOf('btn-signout') === -1);

// The Semester update link: only while a window is open and he is asked (the takeover sets profile.updateTerm).
eq('brother with an open update window: Semester update first under his name',
  hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', status: 'active', updateTerm: 'S27' })), whole([], [], ['update'].concat(ME)));
ok('the link reads Semester update', A.navSheetHtml({ role: 'member', name: 'Alex Example', updateTerm: 'S27' }).indexOf('<a href="update">Semester update</a>') !== -1);
eq('no open window (no updateTerm): no Semester update link, for a brother or an admin',
  [hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', updateTerm: null })).indexOf('update'), navHrefs('me', { role: 'admin' }).indexOf('update')], [-1, -1]);
eq('admin with an open window: the link too, laptop menu and phone sheet alike',
  [navHrefs('me', { role: 'admin', updateTerm: 'S27' }).indexOf('update'), hrefs(A.navSheetHtml({ role: 'admin', name: 'Jordan Admin', updateTerm: 'S27' })).indexOf('update')], [0, 1]);

// The Resume bank: every approved member, pledges included (owner's decision, December 2026); never a pending sign-up.
ok('Resume bank: the link reads Resume bank, right after Family tree', A.navSheetHtml(brother).indexOf('<a href="family-tree">Family tree</a><a href="resume-bank">Resume bank</a>') !== -1);
eq('Resume bank: a pledge sees it too (status pnm, or the legacy role pnm), laptop menu and phone sheet alike',
  [navHrefs('chapter', { role: 'member', status: 'pnm' }).indexOf('resume-bank') !== -1, navHrefs('chapter', { role: 'pnm' }).indexOf('resume-bank') !== -1,
    hrefs(A.navSheetHtml({ role: 'member', name: 'Parker Pledge', status: 'pnm' })).indexOf('resume-bank') !== -1], [true, true, true]);
eq('a pledge has the weekly form, his Stats and hours, and no excuses, votes, minutes or PD hours', [navHrefs('me', { role: 'member', status: 'pnm' }), navHrefs('chapter', { role: 'member', status: 'pnm' })], [ME_PLEDGE, CHAPTER_PLEDGE]);
eq('Resume bank: active, co-op, abroad and alumni see it, and an admin',
  ['active', 'coop', 'abroad', 'alumnus'].map(function (st) { return navHrefs('chapter', { role: 'member', status: st }).indexOf('resume-bank') !== -1; })
    .concat([navHrefs('chapter', { role: 'admin', status: 'pnm' }).indexOf('resume-bank') !== -1]), [true, true, true, true, true]);
eq('Resume bank: never a pending sign-up (role or status pending)',
  [navHrefs('chapter', { role: 'pending', status: 'pending' }).indexOf('resume-bank'), navHrefs('chapter', { role: 'member', status: 'pending' }).indexOf('resume-bank')], [-1, -1]);
eq('Resume bank: PortalAuth.isMember is the same test the page uses (an approved account, pledges included; admins always)',
  [A.isMember({ role: 'member', status: 'active' }), A.isMember({ role: 'member', status: 'pnm' }), A.isMember({ role: 'pnm' }), A.isMember({ role: 'admin', status: 'pending' }), A.isMember(null),
    A.isMember({ role: 'pending', status: 'pending' }), A.isMember({ role: 'pending' }), A.isMember({ role: 'member', status: 'pending' })],
  [true, true, true, true, false, false, false, false]);
function coreCtxDues() { return require('../portal/js/ops-core.js').OpsCore.DEFAULTS.policy.dues; }
var linksCtx = { console: console };
linksCtx.window = linksCtx; linksCtx.PortalAuth = A;
vm.createContext(linksCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/portal-links-core.js'), 'utf8'), linksCtx);
var L = linksCtx.PortalLinks;

// Portal links hold only what leaves the portal. Its own pages come from NAV, on Home as in the menu.
eq('Portal links: the built-in ones, and none of them is a page of the portal', Object.keys(L.DEFAULT).map(function (s) { return [L.DEFAULT[s].title, L.sorted(L.DEFAULT[s].links).map(function (k) { return k.key; }).join(' ')]; }),
  [['Suggestions and reports', 'suggest concern report'], ['Resources', 'bylaws cmt']]);
eq('Portal links: none of the built-in ones is a page in the menu, and all of them are web addresses', Object.keys(L.DEFAULT).reduce(function (out, s) {
  return out.concat(L.sorted(L.DEFAULT[s].links).filter(function (l) { return L.isPortalPage(l.url) || !/^https:/.test(L.safeUrl(l.url)); })); }, []), []);
eq('Portal links: a page of the portal is known however it is typed, and named as in the menu',
  ['tracker', ' Tracker ', 'tracker.html', 'https://thetatauzd.org/portal/tracker', 'https://www.thetatauzd.org/portal/service.html', 'pd-board', 'semester', 'timer'].map(L.isPortalPage),
  ['Stats', 'Stats', 'Stats', 'Stats', 'Review service hours', 'Leaderboards', 'Semester setup', 'Event timer']);
eq('Portal links: anything else is not', ['', null, 'https://cmt.thetatau.org/', 'https://thetatauzd.org/rush', 'https://thetatauzd.org/portal/', 'https://example.org/portal/tracker', 'trackers'].map(L.isPortalPage), ['', '', '', '', '', '', '']);

// The buttons on Home that add the chapter calendar to a brother's own.
linksCtx.atob = atob;
var HOLIDAYS = 'ZW4udXNhI2hvbGlkYXlAZ3JvdXAudi5jYWxlbmRhci5nb29nbGUuY29t', EMBED = 'https://calendar.google.com/calendar/embed?height=600&ctz=America%2FNew_York&src=';
function calId(url) { var l = L.calendarLinks(url); return l && l.id; }
eq('calendar links: the three addresses', L.calendarLinks(EMBED + 'c_abc123%40group.calendar.google.com&src=' + HOLIDAYS + '&color=%238B0000'), {
  id: 'c_abc123@group.calendar.google.com', google: 'https://calendar.google.com/calendar/r?cid=c_abc123%40group.calendar.google.com',
  apple: 'webcal://calendar.google.com/calendar/ical/c_abc123%40group.calendar.google.com/public/basic.ics', address: 'https://calendar.google.com/calendar/ical/c_abc123%40group.calendar.google.com/public/basic.ics' });
eq('calendar links: an id in base64 with and without its padding, a holiday list first, and an embed code pasted with &amp;', [EMBED + 'Y19hYmMxQGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20', EMBED + 'Y19hYmMxQGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20%3D',
  EMBED + HOLIDAYS + '&src=c_abc1%40group.calendar.google.com', EMBED.replace(/&/g, '&amp;') + 'c_abc1%40group.calendar.google.com'].map(calId), ['c_abc1@group.calendar.google.com', 'c_abc1@group.calendar.google.com', 'c_abc1@group.calendar.google.com', 'c_abc1@group.calendar.google.com']);
eq('calendar links: the first of two calendars', calId(EMBED + 'c_abc1%40group.calendar.google.com&src=other%40gmail.com'), 'c_abc1@group.calendar.google.com');
eq('calendar links: a calendar kept in a Gmail account', calId(EMBED + 'example.chapter%40gmail.com'), 'example.chapter@gmail.com');
eq('calendar links: none without a calendar in the address', ['', null, 'https://calendar.google.com/calendar/u/0/r', EMBED, EMBED + HOLIDAYS, EMBED + '%E0%A4%A', EMBED + '!!!', EMBED + 'x%22%3E%3Cimg%3E%40a.com'].map(calId), [null, null, null, null, null, null, null, null]);

// Who may send an excuse or hours: Active brothers and pledges, as the database rules say, and admins.
var WHO = [{ role: 'member', status: 'active' }, { role: 'member' }, { role: 'member', status: 'pnm' }, { role: 'pnm' }, { role: 'admin', status: 'alumnus' },
  { role: 'member', status: 'coop' }, { role: 'member', status: 'abroad' }, { role: 'member', status: 'alumnus' }, { role: 'pending', status: 'pending' }, null];
eq('canSubmit: active, no status, pledges and admins; never co-op, abroad, alumni, a pending sign-up or nobody', WHO.map(function (p) { return A.canSubmit(p); }),
  [true, true, true, true, true, false, false, false, false, false]);
eq('canLogPd: the same people but for pledges, old role pnm included', WHO.map(function (p) { return A.canLogPd(p); }),
  [true, true, false, false, true, false, false, false, false, false]);
eq('the forms: the same people have them in their menu (no PD hours for pledges)', WHO.slice(0, 8).map(function (p) { return navHrefs('me', p).join(' '); }),
  WHO.slice(0, 8).map(function (p) { return A.canLogPd(p) ? 'tracker excuse log-service log-pd' : A.isPledge(p) ? 'pledge-week tracker log-service' : 'tracker'; }));
eq('isPledge: status or old role pnm; never an admin, a pending sign-up or nobody', [{ role: 'member', status: 'pnm' }, { role: 'pnm' }, { role: 'admin', status: 'pnm' }, { role: 'pending', requestedStatus: 'pnm' }, { role: 'member', status: 'active' }, null].map(A.isPledge), [true, true, false, false, false, false]);
eq('canReadMinutes: every approved member but a pledge, old role pnm included; admins always; never a pending sign-up or nobody',
  WHO.concat([{ role: 'admin', status: 'pnm' }]).map(function (p) { return A.canReadMinutes(p); }),
  WHO.concat([{ role: 'admin', status: 'pnm' }]).map(function (p) { return !!p && (p.role === 'admin' || (p.role !== 'pending' && p.status !== 'pending' && p.role !== 'pnm' && p.status !== 'pnm')); }));
var DUES = coreCtxDues(), site = fs.readFileSync(path.join(root, 'scripts/site-parts/rush-facts.html'), 'utf8');
ok('dues: the portal charges what the public Rush page says ($' + DUES.pnmAmount + ' new members, $' + DUES.amount + ' brothers)', site.indexOf('$' + DUES.pnmAmount + ' for new members, then $' + DUES.amount + ' a semester') !== -1);
ok('cannotSubmitText says the status and who to ask', A.cannotSubmitText('log service hours', 'Co-op') === 'Only Active brothers and pledges can log service hours. You are listed as Co-op. If that is wrong, ask an admin to change your status.' &&
  A.cannotSubmitText('log PD hours', 'Pledge', true) === 'Only Active brothers can log PD hours. You are listed as Pledge. If that is wrong, ask an admin to change your status.');
['excuse', 'log-service', 'log-pd'].forEach(function (p) {
  var gate = 'if (!PortalAuth.' + (p === 'log-pd' ? 'canLogPd' : 'canSubmit') + "(me)) { $('page-status')";
  ok('opened directly, ' + p + ' checks who may send before it shows the form', fs.readFileSync(path.join(root, 'portal/js', p + '.js'), 'utf8').indexOf(gate) !== -1);
});

// Empty perms and positions are still a plain brother.
eq('brother with empty perms and positions: same list',
  hrefs(A.navSheetHtml({ role: 'member', name: 'Alex Example', perms: { finance: false }, positions: {} })), whole());

// A finance officer: his pages, then Officer tools with Treasurer and the guide; never Admin.
var treasurer = { role: 'member', name: 'Sam Sample', perms: { finance: true } };
h = A.navSheetHtml(treasurer);
eq('treasurer: own pages, then Treasurer and the guide', hrefs(h), whole(['treasurer', GUIDE]));
eq('treasurer: his name, then only the headings that have a link for him', labels(h), ['Sam Sample', 'Chapter', 'Week to week', 'Help']);
eq('treasurer: Officer tools folds, no Admin', folds(h), [['Officer tools', 'false', 'nav-fold-ops']]);

// Brother updates: holders of members (and admins) only; finance alone does not open it.
h = A.navSheetHtml({ role: 'member', name: 'Morgan Records', perms: { members: true } });
eq('members holder: own pages, then Email the chapter, Brother updates and the guide', hrefs(h), whole(['email', 'brother-updates', GUIDE]));
ok('Brother updates: the menu label reads Brother updates', h.indexOf('<a href="brother-updates">Brother updates</a>') !== -1);
eq('Brother updates: not for a finance-only or a plain brother', [navHrefs('ops', treasurer).indexOf('brother-updates'), navHrefs('ops', brother).indexOf('brother-updates')], [-1, -1]);

// A position without capabilities: an officer, so the guide only.
h = A.navSheetHtml({ role: 'member', name: 'Pat Placeholder', positions: { historian: true } });
eq('position only: Officer tools holds the guide alone', hrefs(h), whole([GUIDE]));

// The legacy rush_chair role: the Event timer, nothing else extra.
h = A.navSheetHtml({ role: 'rush_chair', name: 'Rory Rush' });
eq('rush chair: the Event timer is his one officer tool', [hrefs(h), folds(h)], [whole(['timer']), [['Officer tools', 'false', 'nav-fold-ops']]]);

// A role that only looks like admin is not admin.
h = A.navSheetHtml({ role: 'Admin', name: 'Case Test' });
ok('role "Admin" (wrong case): no Admin items', ADMIN.every(function (x) { return hrefs(h).indexOf(x) === -1; }));
eq('the Admin group is empty for everyone else, so no page can draw it by mistake', [{ role: 'member' }, { role: 'Admin' }, { role: 'pending' }, null, undefined].map(function (p) { return A.visibleNav('admin', p).length; }), [0, 0, 0, 0, 0]);

// An admin: everything, in laptop order.
var admin = { role: 'admin', name: 'Jordan Admin' };
h = A.navSheetHtml(admin);
eq('admin: own pages, the chapter\'s, all Officer tools (with the timer and the voting pages), all of Admin', hrefs(h), whole(OPS_ADMIN, ADMIN));
eq('admin: headings in order', labels(h), ['Jordan Admin', 'Chapter', 'Week to week', 'Voting', 'Pledges and members', 'Semester', 'Help', 'People', 'Site']);
eq('admin: Officer tools and Admin fold, both closed to start', folds(h), [['Officer tools', 'false', 'nav-fold-ops'], ['Admin', 'false', 'nav-fold-admin']]);
ok('admin: a closed group is hidden (Tab skips it)', / hidden>$/.test(panelTag(h, 'nav-fold-ops')) && / hidden>$/.test(panelTag(h, 'nav-fold-admin')));
eq('Officer tools by heading', outline('ops', admin), ['# Week to week', 'Attendance', 'Write minutes', 'Email the chapter', 'Demerits', 'Treasurer', 'Review service hours', 'Review PD hours', 'Event timer',
  '# Voting', 'Session control', 'Regent display', 'Session history', '# Pledges and members', 'Pledge dashboard', 'Brother updates', '# Semester', 'Semester setup', 'Chapter settings', '# Help', 'Officer help']);
eq('Admin by heading', outline('admin', admin), ['# People', 'User management', '# Site', 'Website', 'Newsletters', 'Portal links']);
eq('his own menu and Chapter have no headings', outline('me', admin).concat(outline('chapter', admin)).filter(function (l) { return l.charAt(0) === '#'; }), []);
ok('admin: Officer help opens in the same tab', h.indexOf('<a href="help">Officer help</a>') !== -1);
eq('every portal page the menus name exists', ['me', 'chapter', 'ops', 'admin'].reduce(function (out, g) {
  return out.concat(navHrefs(g, { role: 'admin', name: 'Jordan Admin', updateTerm: 'S27' }));
}, []).filter(function (x) { return !/^(\/|https:)/.test(x) && !fs.existsSync(path.join(root, 'portal', x + '.html')); }), []);

// Parity with the laptop menus for every profile above.
[brother, treasurer, admin, { role: 'member', name: 'Lee Lab', perms: { attendance: true, service: true } }].forEach(function (p) {
  var want = whole(navHrefs('ops', p), navHrefs('admin', p), navHrefs('me', p), navHrefs('chapter', p));
  eq('parity with the laptop menus: ' + p.name, hrefs(A.navSheetHtml(p)), want);
});

// Every kind of person has exactly these links. Each list is written out, so a change to NAV that drops or adds one fails here.
var opsCtx = { console: console };
opsCtx.window = opsCtx;
vm.createContext(opsCtx);
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8'), opsCtx);
var POS = opsCtx.OpsCore.DEFAULTS.positions;
function holder(position, role, status) {
  var positions = {}; positions[position] = true;
  return { role: role || 'member', name: POS[position].label, status: status || 'active', positions: positions, perms: POS[position].perms };
}
var ME_AWAY = ['tracker'];   // co-op, abroad, alumni: no form they may not send
var NO_ADMIN = [];
[
  ['pledge', { role: 'member', name: 'Parker Pledge', status: 'pnm' }, ME_PLEDGE, [], NO_ADMIN, []],
  ['pledge (old role pnm)', { role: 'pnm', name: 'Parker Pledge' }, ME_PLEDGE, [], NO_ADMIN, []],
  ['active brother', { role: 'member', name: 'Alex Example', status: 'active' }, ME, [], NO_ADMIN, []],
  ['co-op brother', { role: 'member', name: 'Casey Coop', status: 'coop' }, ME_AWAY, [], NO_ADMIN, []],
  ['brother abroad', { role: 'member', name: 'Ari Abroad', status: 'abroad' }, ME_AWAY, [], NO_ADMIN, []],
  ['alumnus', { role: 'member', name: 'Al Umnus', status: 'alumnus' }, ME_AWAY, [], NO_ADMIN, []],
  ['chair with no capabilities', holder('social_chair'), ME, [GUIDE], NO_ADMIN, ['Help']],
  ['Recruitment Director', holder('recruitment_director'), ME, [GUIDE], NO_ADMIN, ['Help']],   // a title only: no Event timer, no page
  ['Recruitment Chair', holder('recruitment_chair', 'rush_chair'), ME, ['timer', GUIDE], NO_ADMIN, ['Week to week', 'Help']],
  ['Community Service Chair', holder('community_service_chair'), ME, ['service', GUIDE], NO_ADMIN, ['Week to week', 'Help']],
  ['Professional Development Chair', holder('professional_development_chair'), ME, ['pd-hours', GUIDE], NO_ADMIN, ['Week to week', 'Help']],
  ['settings holder, not an admin', holder('technology_chair'), ME, ['standards-board', 'semester', 'settings', GUIDE], NO_ADMIN, ['Week to week', 'Semester', 'Help']],
  ['exec, not an admin', holder('scribe'), ME, OPS, NO_ADMIN, ['Week to week', 'Pledges and members', 'Semester', 'Help']],
  ['admin', holder('regent', 'admin'), ME, OPS_ADMIN, ADMIN, ['Week to week', 'Voting', 'Pledges and members', 'Semester', 'Help']]
].forEach(function (c) {
  var p = c[1], isAdmin = p.role === 'admin', sheetHtml = A.navSheetHtml(p), chapter = c[2] === ME_PLEDGE ? CHAPTER_PLEDGE : CHAPTER;
  eq('links, ' + c[0] + ': his name, Chapter, Officer tools, Admin', [navHrefs('me', p), navHrefs('chapter', p), navHrefs('ops', p), navHrefs('admin', p)], [c[2], chapter, c[3], c[4]]);
  eq('links, ' + c[0] + ': the phone sheet has them all, once each', hrefs(sheetHtml), whole(c[3], c[4], c[2], chapter));
  eq('headings, ' + c[0] + ': only those with a link under them', labels(sheetHtml), [p.name, 'Chapter'].concat(c[5], isAdmin ? ['People', 'Site'] : []));
  eq('groups that fold, ' + c[0], folds(sheetHtml).map(function (f) { return f[0]; }), (c[3].length ? ['Officer tools'] : []).concat(isAdmin ? ['Admin'] : []));
});

// The big buttons at the top of Home. chairPages: the pages of someone who runs a part of the site. execPages: the exec positions with a job of their own there.
[['brother', { role: 'member', status: 'active' }, []], ['title only', holder('social_chair'), []], ['director', holder('recruitment_director'), []], ['service', holder('community_service_chair'), ['service']],
  ['pd', holder('professional_development_chair'), ['pd-hours']], ['recruitment', holder('recruitment_chair', 'rush_chair'), ['timer']], ['settings', holder('technology_chair'), ['standards-board', 'semester', 'settings']],
  ['exec', holder('scribe'), []], ['admin', holder('regent', 'admin'), []], ['an admin who is a chair', holder('community_service_chair', 'admin'), []], ['nobody', null, []]].forEach(function (c) {
  eq('chairPages, ' + c[0], A.chairPages(c[1]).map(function (it) { return it.href; }), c[2]);
});
['pd', 'members', 'settings', 'attendance', 'finance'].forEach(function (p) {
  var almost = holder('treasurer'); almost.perms = Object.assign({}, almost.perms); delete almost.perms[p];
  eq('chairPages: an exec member without ' + p + ' keeps the list, not a wall of buttons', A.chairPages(almost).length, 0);
});
var STD_PAGES = ['standards-board#excuses', 'standards-board'];
[['brother', { role: 'member', status: 'active' }, []], ['title only', holder('social_chair'), []], ['service: his own card', holder('community_service_chair'), []], ['nobody', null, []],
  ['a Service Chair who is an admin', holder('community_service_chair', 'admin'), ['service']], ['a PD Chair who is an admin', holder('professional_development_chair', 'admin'), ['pd-hours']], ['a Recruitment Chair who is an admin', holder('recruitment_chair', 'admin'), ['timer']],
  ['Regent', holder('regent', 'admin'), STD_PAGES], ['Vice-Regent', holder('vice_regent', 'admin'), STD_PAGES], ['Standards Chair', holder('standards_chair', 'admin'), STD_PAGES],
  ['Scribe', holder('scribe'), ['attendance']], ['Treasurer', holder('treasurer'), ['treasurer']],
  ['Corresponding Secretary', holder('corresponding_secretary'), []], ['Marshal', holder('marshal'), []],
  ['an admin without one of these jobs', holder('technology_chair', 'admin'), []], ['an admin with no position', { role: 'admin', status: 'active' }, []]].forEach(function (c) {
  eq('execPages, ' + c[0], A.execPages(c[1]).map(function (it) { return it.href; }), c[2]);
});
(function () {
  function without(key, perm) { var p = holder(key); p.perms = Object.assign({}, p.perms); delete p.perms[perm]; return A.execPages(p).map(function (it) { return it.href; }); }
  eq('execPages: no excuses button without standards (the rules refuse the reasons), Demerits only with a capability it takes', without('regent', 'standards'), ['standards-board']);
  eq('execPages: no Payment dashboard without finance', without('treasurer', 'finance'), []);
  var both = holder('scribe'); both.positions = { scribe: true, treasurer: true, regent: false };
  eq('execPages: two of these jobs, both buttons; a position switched off gives none', A.execPages(both).map(function (it) { return it.home || it.label; }), ['Take attendance', 'Payment dashboard']);
})();
ok('execPages: the excuses button is not in any menu, and the place it opens exists', navHrefs('ops', holder('scribe')).indexOf('standards-board#excuses') === -1 && /id="excuses"/.test(require('fs').readFileSync(require('path').join(__dirname, '../portal/standards-board.html'), 'utf8')));
eq('chairPages: every one is a page he may open from the menu too', A.chairPages(holder('technology_chair')).every(function (it) { return navHrefs('ops', holder('technology_chair')).indexOf(it.href) !== -1; }), true);

// The current page: marked in the menu, and its group starts open in the phone sheet.
function sheetAt(pathname, profile) { ctx.location = { pathname: pathname }; var out = A.navSheetHtml(profile); delete ctx.location; return out; }
function openFolds(html) { return folds(html).filter(function (f) { return f[1] === 'true'; }).map(function (f) { return f[0]; }); }
function current(html) { return all(/<a href="([^"]+)" aria-current="page"/g, html); }
h = sheetAt('/portal/treasurer', admin);
eq('on Treasurer: Officer tools starts open, Admin closed, Treasurer marked', [openFolds(h), current(h)], [['Officer tools'], ['treasurer']]);
ok('on Treasurer: the open group is not hidden, the closed one is', panelTag(h, 'nav-fold-ops') && !/ hidden/.test(panelTag(h, 'nav-fold-ops')) && / hidden>$/.test(panelTag(h, 'nav-fold-admin')));
h = sheetAt('/portal/standards.html', admin);
eq('on Session control: Officer tools starts open, and Demerits (standards-board) is not marked', [openFolds(h), current(h)], [['Officer tools'], ['standards']]);
eq('the PD leaderboard is reached from the service one, and marks the same entry', current(sheetAt('/portal/pd-board', admin)), ['service-board']);
eq('on one of his own pages: both groups closed, the page marked', [openFolds(sheetAt('/portal/tracker', admin)), current(sheetAt('/portal/tracker', admin))], [[], ['tracker']]);
eq('on Home (/portal, /portal/ and index.html): Home marked, never Back to site',
  ['/portal', '/portal/', '/portal/index.html'].map(function (u) { return current(sheetAt(u, admin)).join(); }), ['/portal', '/portal', '/portal']);
eq('on a page with no menu entry (Member Record): nothing marked, both groups closed', [openFolds(sheetAt('/portal/member', admin)), current(sheetAt('/portal/member', admin))], [[], []]);

// Each heading names its links (role group), with an id used once on the page: the laptop menus and the sheet are both on it.
var groupIds = all(/<div class="dd-group" role="group" aria-labelledby="([^"]+)"/g, A.navSheetHtml(admin));
eq('every group is labelled by its own heading', groupIds, all(/<div class="dd-section-label" id="([^"]+)"/g, A.navSheetHtml(admin)));
eq('eight groups, eight ids', groupIds.filter(function (x, i) { return groupIds.indexOf(x) === i; }).length, 8);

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
    toggle: function (c, on) { if (on === undefined ? !n.cls[c] : on) n.cls[c] = true; else delete n.cls[c]; },
    add: function (c) { n.cls[c] = true; },
    remove: function (c) { delete n.cls[c]; },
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
  n.closest = function (sel) { return sel === n.tag || sel === '.' + n.className ? n : null; };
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

// A group in the sheet folds open and closed in place, by its button (click, or Enter and Space, which click it).
var fold = stubNode('button'), panel = stubNode('div'), byId = { 'nav-fold-ops': panel };
stubDoc.getElementById = function (id) { return byId[id] || null; };
fold.className = 'nav-fold'; fold.parent = sheet; panel.hidden = true;
fold.setAttribute('aria-expanded', 'false'); fold.setAttribute('aria-controls', 'nav-fold-ops');
menuBtn.fire('click');
sheet.fire('click', { target: fold });
eq('tapping a closed group opens it and keeps the sheet open', [fold.getAttribute('aria-expanded'), panel.hidden, sheet.classList.contains('open')], ['true', false, true]);
sheet.fire('click', { target: fold });
eq('tapping it again closes it', [fold.getAttribute('aria-expanded'), panel.hidden, sheet.classList.contains('open')], ['false', true, true]);
pressEscape();

// The laptop dropdowns, wired by initNav on every page (the voting pages included): the same manners as the sheet.
function stubDropdown(name) {
  var dd = stubNode('div'), toggle = stubNode('button'), menu = stubNode('div');
  toggle.parent = dd; menu.parent = dd; menu.id = name + '-menu';
  dd.byClass = { 'nav-dropdown-toggle': toggle, 'nav-dropdown-menu': menu };
  return { dd: dd, toggle: toggle, menu: menu };
}
var d1 = stubDropdown('ops'), d2 = stubDropdown('me');
stubDoc.body = stubNode('body');
stubDoc.querySelectorAll = function (sel) { return sel === '.nav-dropdown' ? [d1.dd, d2.dd] : []; };
byId['nav-sheet'] = sheet;
A.initNav(brother);
function ddState() { return [d1, d2].map(function (d) { return [d.dd.classList.contains('open'), d.toggle.getAttribute('aria-expanded')]; }); }
var SHUT = [[false, 'false'], [false, 'false']], FIRST = [[true, 'true'], [false, 'false']];
eq('laptop: closed to start, each button names its menu', [ddState(), d1.toggle.getAttribute('aria-controls'), d2.toggle.getAttribute('aria-controls')], [SHUT, 'ops-menu', 'me-menu']);
var noStop = { stopPropagation: function () {} };
d1.toggle.fire('click', { stopPropagation: noStop.stopPropagation });
eq('laptop: a click opens it and says so', ddState(), FIRST);
d2.toggle.fire('click', { stopPropagation: noStop.stopPropagation });
eq('laptop: opening another closes the first', ddState(), [[false, 'false'], [true, 'true']]);
stubDoc.activeElement = null;
pressEscape();
eq('laptop: Escape closes it and puts focus back on its button', [ddState(), stubDoc.activeElement === d2.toggle], [SHUT, true]);
stubDoc.activeElement = null;
pressEscape();
ok('laptop: Escape with everything closed moves nothing', stubDoc.activeElement === null);
d1.toggle.fire('click', { stopPropagation: noStop.stopPropagation });
var inMenu = stubNode('a'); inMenu.parent = d1.menu;
d1.dd.fire('focusout', { relatedTarget: inMenu });
eq('laptop: focus moving into the menu keeps it open', ddState(), FIRST);
d1.dd.fire('focusout', { relatedTarget: null });
eq('laptop: a click that takes focus nowhere keeps it open (a click outside closes it)', ddState(), FIRST);
d1.dd.fire('focusout', { relatedTarget: stubNode('a') });
eq('laptop: focus leaving the menu closes it', ddState(), SHUT);
d1.toggle.fire('click', { stopPropagation: noStop.stopPropagation });
stubDoc.handlers.click.forEach(function (f) { f({ target: stubNode('main') }); });
eq('laptop: a click outside closes it', ddState(), SHUT);

// The Help link beside the title: on the officer pages, for officers, once.
function helpAt(pathname, profile, times, what) {
  var head = stubNode('div'), old = stubDoc.querySelector;
  head.querySelector = function () { return head.children[0] || null; };
  stubDoc.querySelector = function (sel) { return sel === '.page-head' ? head : old(sel); };
  ctx.location = { pathname: pathname };
  for (var i = 0; i < (times || 1); i++) A.initNav(profile);
  delete ctx.location; stubDoc.querySelector = old;
  return head.children.map(function (a) { return a[what || 'href']; });
}
eq('Help link: on Treasurer and User management, about that page', [helpAt('/portal/treasurer', admin), helpAt('/portal/admin.html', admin)], [['help?for=treasurer'], ['help?for=admin']]);
eq('Help link: in a new tab, so what is typed on the page stays', helpAt('/portal/semester', admin, 1, 'target'), ['_blank']);
eq('Help link: once, also when the menu is made again', helpAt('/portal/treasurer', admin, 2), ['help?for=treasurer']);
eq('Help link: not on a page of everybody, nor on the help itself', [helpAt('/portal/tracker', admin), helpAt('/portal/help', admin), helpAt('/portal/', admin)], [[], [], []]);
eq('Help link: not for a brother who is no officer', helpAt('/portal/service', brother), []);

// PortalAuth.loadFailed: the one message the officer pages show when their first load fails.
var statusLine = stubNode('p');
statusLine.cls.hidden = true;
byId['page-status'] = statusLine;
var logged = [], realConsole = ctx.console;
ctx.console = { error: function (a, b) { logged.push([a, b]); } };
A.loadFailed('no network');
delete byId['page-status'];
A.loadFailed('no line to show it on');
ctx.console = realConsole;
eq('loadFailed: shows the message at the top of the page and logs the details; a page without the line is left alone',
  [statusLine.textContent, statusLine.classList.contains('hidden'), logged],
  ['Could not load this page. Reload, or check that you are signed in.', false, [['Page load failed', 'no network'], ['Page load failed', 'no line to show it on']]]);
eq('every page whose script uses loadFailed has the status line and loads auth.js',
  ['attendance', 'marshal', 'pd-hours', 'service', 'settings', 'standards-board', 'treasurer'].map(function (p) {
    var html = fs.readFileSync(path.join(root, 'portal', p + '.html'), 'utf8'), js = fs.readFileSync(path.join(root, 'portal/js', p + '.js'), 'utf8');
    return /\.catch\(PortalAuth\.loadFailed\)/.test(js) && !/function loadFailed/.test(js) && html.indexOf('id="page-status"') !== -1 && /src="js\/auth\.js/.test(html);
  }), [true, true, true, true, true, true, true]);

// Every page ships its menus empty: auth.js fills them from NAV, so no page can hold an old list.
eq('no page holds a hand-written menu', fs.readdirSync(path.join(root, 'portal')).filter(function (f) {
  if (!/\.html$/.test(f)) return false;
  return all(/<div class="nav-dropdown-menu"[^>]*>([\s\S]*?)<\/div>/g, fs.readFileSync(path.join(root, 'portal', f), 'utf8')).join('') !== '';
}), []);

// buildMenus fills #nav-sheet with navSheetHtml(profile) (source text only: no page here to run it on).
var build = src.slice(src.indexOf('function buildMenus'), src.indexOf('function makeNavSheet'));
ok('buildMenus source assigns navSheetHtml(profile) to #nav-sheet', /getElementById\('nav-sheet'\)/.test(build) && /navSheetHtml\(profile\)/.test(build));
var added = src.slice(src.indexOf('function escHtml'), src.indexOf('global.PortalAuth'));
ok('the new menu code is plain ES5', added.length > 0 && !/=>|`|^\s*(let|const|class)\s/m.test(added));

ok('the laptop menus and the sheet take their ids from different menus', /navItemsHtml\(visibleNav\(m\[0\], profile\), 'dd-' \+ m\[0\]\)/.test(build) && /navItemsHtml\(ops, 'sheet-ops'\)/.test(src));

// Timeline header (Stats, member page): 13px label, wraps at spaces only, narrower number columns under 360px.
var css = require('fs').readFileSync(require('path').join(__dirname, '..', 'portal', 'css', 'portal.css'), 'utf8');
var tlPhone = css.slice(css.indexOf('@media (max-width: 600px) {\n  .ops-section .timeline li'), css.indexOf('/* Roll call'));
ok('timeline header keeps the 13px label size on phones', !/tl-head[^}]*font-size/.test(tlPhone));
ok('timeline header never breaks inside a word', !/overflow-wrap:\s*anywhere/.test(tlPhone));
ok('timeline columns are narrowed at 360px and under', /@media \(max-width: 360px\) \{\s*\.ops-section \.timeline li \{ grid-template-columns: 3\.6rem minmax\(0, 1fr\) 3\.2rem 2\.8rem/.test(tlPhone));

// Menu rows: 44px on laptops and iPads, 48px in the phone sheet; a tall menu scrolls on a short screen; the current page is
// marked by a bar and weight, not color alone; a closed group stays hidden (no display on its panel).
ok('laptop menu rows are 44px', /\.portal-header \.nav-sheet button \{[^}]*min-height: 44px/.test(css));
ok('phone sheet rows are 48px', /  \.portal-header \.nav-sheet button \{[^}]*min-height: 48px/.test(css));
ok('a laptop menu never runs past the screen: it scrolls', /\n\.portal-header \.nav-dropdown-menu \{[^}]*max-height: calc\(100vh[^}]*overflow-y: auto/.test(css));
ok('the current page is marked by weight and a bar', /\[aria-current="page"\] \{[^}]*font-weight: 600[^}]*box-shadow: inset/.test(css));
ok('a folded group is hidden by its hidden attribute: the panel sets no display', css.indexOf('.nav-fold-panel') !== -1 && !/\.nav-fold-panel \{[^}]*display/.test(css));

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
var NAMES = ['Stats', 'Demerits', 'Voting', 'Treasurer', 'Attendance', 'Newsletters', 'Website'];
var titleCase = navLabels.filter(function (l) { return NAMES.indexOf(l) === -1 && /\s[A-Z]/.test(l.replace(/\bPD\b/, 'pd')); });
eq('menu labels are sentence case (names aside)', titleCase, []);
ok('menu labels include the sentence-case ones', ['Family tree', 'Event timer', 'Review service hours', 'Semester setup', 'Chapter settings', 'User management', 'Portal links'].every(function (l) { return navLabels.indexOf(l) !== -1; }));
var trHtml = fs.readFileSync(path.join(root, 'portal/tracker.html'), 'utf8');
ok('Stats: the menu label, tab title and page heading say Stats', /href: 'tracker', label: 'Stats'/.test(src) && /<title>Stats<\/title>/.test(trHtml) && /<h1 class="page-title">Stats<\/h1>/.test(trHtml) && !/Theta Tau Tracker/.test(trHtml + src));

// A page is called the same in the menu, on Home and in its heading, so nobody wonders whether he is in the right place.
var OTHER_HEADING = { 'service-board': 'Service leaderboard' };   // Leaderboards opens on the service one
eq('the heading of every page in the menu is its name there', ['me', 'chapter', 'ops', 'admin'].reduce(function (out, g) {
  return out.concat(A.NAV[g].filter(function (it) { return it.href; }).filter(function (it) {
    var html = fs.readFileSync(path.join(root, 'portal', it.href + '.html'), 'utf8'), want = (OTHER_HEADING[it.href] || it.label).toLowerCase();
    return !all(/<h1[^>]*>([^<]*)<\/h1>/g, html).some(function (h1) { h1 = h1.trim().toLowerCase(); return h1 === want || h1 === 'standards: ' + want; });
  }).map(function (it) { return it.href; }));
}, []), []);
// A page in no menu is reached another way. A new page goes into NAV or, with its reason, in here.
var NO_MENU = { 'index': 'Home', 'login': 'sign-in', 'join': 'sign-in, for a pledge', 'pending': 'waiting for approval', 'member': 'opened from a name', 'pd-board': 'the other half of Leaderboards', 'chapter-results': 'opened from the vote',
  'tracker-preview': 'an old address', 'ops-tests': 'for whoever changes the code' };
eq('every page of the portal is in the menu, or on the list of those that are not', fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f); }).map(function (f) { return f.slice(0, -5); }).filter(function (f) {
  return !NO_MENU[f] && !['me', 'chapter', 'ops', 'admin'].some(function (g) { return A.NAV[g].some(function (it) { return it.href === f; }); });
}), []);
eq('the old names are gone from the pages, the menu and the help', fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f); }).concat('js/auth.js', 'js/help-guides.js', 'js/help.js', 'js/portal-links-core.js').filter(function (f) {
  return f !== 'ops-tests.html' && /Chapter Ops (menu|\\u2192|page)|>Chapter Ops<|Regent [Vv]iew|Portal home/.test(fs.readFileSync(path.join(root, 'portal', f), 'utf8').replace(/<!--[\s\S]*?-->/g, ''));
}), []);
eq('every page with the header has the same three menus in it (auth.js adds Home and Chapter)', fs.readdirSync(path.join(root, 'portal')).filter(function (f) {
  if (!/\.html$/.test(f)) return false;
  var html = fs.readFileSync(path.join(root, 'portal', f), 'utf8');
  return /id="nav-dropdown"/.test(html) && !/id="ops-dropdown"[\s\S]*>Officer tools<[\s\S]*id="ops-dd-menu"[\s\S]*id="admin-dropdown"[\s\S]*id="nav-dropdown"/.test(html);
}), []);

console.log('');
console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
