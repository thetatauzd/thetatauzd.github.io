#!/usr/bin/env node
/**
 * The Officer help page (portal/help.html, js/help.js) and its text (js/help-guides.js).
 *  - The text: every page it links to exists, and every button, box or heading it names in **bold** is on the page it is
 *    talking about. Rename a button and this fails until the help says the new name.
 *  - The page: whose guide comes first, search, links that open one guide, the semester list with what is done.
 * Invented people only. Never touches the live database.
 * Usage: node scripts/help-tests.js              everything
 *        node scripts/help-tests.js draft.json   only the text, of a draft: [ { id, title, tasks: [...] } ]
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var portal = path.join(__dirname, '..', 'portal'), draft = process.argv[2];
var pass = 0, fail = 0;
function ok(name, cond, more) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name + (more ? '\n  ' + more : '')); } }
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); ok(name, a === b, 'got  ' + a + '\n  want ' + b); }
function read(rel) { return fs.readFileSync(path.join(portal, rel), 'utf8'); }

// ── The text ──
var texts = {};
/** Everything a page can say: its HTML and the scripts it loads, without markup. */
function pageText(page) {
  if (texts[page]) return texts[page];
  var html = read(page + '.html'), all = html + (html.match(/src="js\/[\w-]+\.js/g) || []).map(function (s) { return '\n' + read(s.slice(5)); }).join('');
  return texts[page] = all.replace(/<[^<>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\\u2026/g, '…').replace(/\\u2192/g, '→').replace(/\\'/g, "'").replace(/\s+/g, ' ');
}
function exists(page) { return /^[\w-]+$/.test(page) && fs.existsSync(path.join(portal, page + '.html')); }

var GUIDES;
if (draft) GUIDES = JSON.parse(fs.readFileSync(draft, 'utf8'));
else { var box = {}; box.window = box; vm.createContext(box); vm.runInContext(read('js/help-guides.js'), box); GUIDES = box.HelpGuides; }

var guideIds = {}, positions = {};
(function () { var c = { console: console }; c.window = c; vm.createContext(c); vm.runInContext(read('js/ops-core.js'), c); positions = c.OpsCore.DEFAULTS.positions; })();
if (draft) { try { var live = {}; live.window = live; vm.createContext(live); vm.runInContext(read('js/help-guides.js'), live); live.HelpGuides.forEach(function (g) { guideIds[g.id] = true; }); } catch (e) { /* none yet */ } }
GUIDES.forEach(function (g) { ok(g.id + ': an id of small letters, used once', /^[a-z-]+$/.test(g.id) && (draft || !guideIds[g.id])); guideIds[g.id] = true; });

GUIDES.forEach(function (g) {
  ok(g.id + ': has a title and tasks', g.title && g.tasks && g.tasks.length);
  (g.who || []).forEach(function (p) { ok(g.id + ': ' + p + ' is a position', !!positions[p]); });
  var titles = {};
  g.tasks.forEach(function (t) {
    var at = g.id + ' / ' + t.title;
    ok(at + ': a title, used once in this guide', t.title && !titles[t.title]); titles[t.title] = true;
    ok(at + ': 1 to 9 steps', Array.isArray(t.steps) && t.steps.length > 0 && t.steps.length < 10);
    ok(at + ': its page exists', !t.page || exists(t.page.split('#')[0]), t.page);
    var home = (t.page || '').split('#')[0], page = home;
    [t.title].concat(t.steps, t.notes || []).forEach(function (s) {
      ok(at + ': no long dash, no markup', typeof s === 'string' && !/[\u2014<>]/.test(s) && !/ \u2013 /.test(s), s);
      ok(at + ': at most 320 characters in one step or note', s.length <= 320, s.length + ': ' + s);
      ok(at + ': only {now}, {next} and {last} stand for a semester', !/\{(?!now\}|next\}|last\})/.test(s), s);
      ok(at + ': the semester before has its name only on a button or heading, "last semester" in a sentence', !/\{last\}/.test(s.replace(/\*\*[^*]+\*\*/g, '')), s);
      ok(at + ': a semester is not typed out', !/\b(Spring|Fall) 20\d\d\b|\b[FS]2\d\b/.test(s), s);
      var bold = [], plain = s.replace(/\*\*([^*]+)\*\*/g, function (m, b) { bold.push(b); return ''; }), links = [];
      plain = plain.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (m, label, to) {
        if (/^https:\/\//.test(to)) return '';
        if (to.charAt(0) === '#') { ok(at + ': the guide ' + to + ' exists', draft || guideIds[to.slice(1)], s); return ''; }
        links.push(to.split(/[#?]/)[0]);
        ok(at + ': the page ' + to + ' exists', exists(links[links.length - 1]), s);
        return '';
      });
      ok(at + ': no half markup', !/\*\*|\]\(/.test(plain), s);
      // A name is on the page of the task, on the page the last step moved to, or on one linked in the same step.
      var pages = [home, page].concat(links).filter(function (p, i, all) { return p && exists(p) && all.indexOf(p) === i; });
      bold.forEach(function (b) {
        // "..." or a semester stands for the part that changes: Send to ... people
        var parts = b.split(/\.\.\.|\{\w+\}/).map(function (x) { return x.trim(); }).filter(Boolean);
        ok(at + ': "' + b + '" is on ' + (pages.join(' or ') || 'NO PAGE: give the task one'), pages.some(function (p) {
          return parts.every(function (x) { return pageText(p).indexOf(x) !== -1; });
        }), s);
      });
      page = links[links.length - 1] || page;
    });
  });
});
if (draft) { console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'ok, ' + pass + ' checks.'); process.exit(fail ? 1 : 0); }

// ── The menus and the text belong together ──
var A = (function () {
  var c = { console: console, firebase: { auth: function () { return {}; }, database: function () { return {}; } } };
  c.window = c; vm.createContext(c); vm.runInContext(read('js/auth.js'), c); return c.PortalAuth;
})();
function about(page) { return GUIDES.some(function (g) { return g.tasks.some(function (t) { return (t.page || '').split('#')[0] === page; }); }); }
A.NAV.ops.concat(A.NAV.admin).forEach(function (it) {
  if (it.href && it.href !== 'help') ok('the Help link of ' + it.href + ' has something to show', about(it.href));
});
Object.keys(positions).filter(function (p) { return positions[p].group === 'officer' || Object.keys(positions[p].perms).length || p === 'recruitment_chair'; }).forEach(function (p) {
  ok('a guide for ' + p, GUIDES.some(function (g) { return g.who.indexOf(p) !== -1; }));
});

// ── The page, on made-up text ──
var P = require('./lib/open-page.js'), memory = require('./lib/memory-db.js');
var TEXT = [
  { id: 'semester', title: 'Start a new semester', who: ['regent', 'treasurer'], tasks: [
    { title: 'Open the window for {next}', by: 'Regent', done: 'window', page: 'semester', steps: ['Press **Open the window** before {last} ends.'] },
    { title: 'Press Start', by: 'An admin', done: 'start', page: 'semester', steps: ['Press **Start the semester**.'], notes: ['There is no undo.'] },
    { title: 'Save the events', by: 'Scribe', done: 'events', page: 'semester', steps: ['Tick them.'] },
    { title: 'Charge dues', by: 'Treasurer', done: 'dues', page: 'treasurer', steps: ['Press the button.'] }] },
  { id: 'treasurer', title: 'Treasurer', who: ['treasurer'], tasks: [
    { title: 'Record a payment', page: 'treasurer', steps: ['Tap the name, then **Record payment**. See [Email](email) & {now}.'] },
    { title: 'Undo a payment', page: 'treasurer', steps: ['Press reverse.'] }, { title: 'Show the board', page: 'pd-board', steps: ['Open this page.'] }, { title: 'Remind people', page: 'email', steps: ['Write to them.'] }] },
  { id: 'service', title: 'Community Service Chair', who: ['community_service_chair'], tasks: [{ title: 'Approve hours', page: 'service', steps: ['Look at the photo.'] }] },
  { id: 'trouble', title: 'Something is not working', who: [], tasks: [{ title: 'It stays on loading', steps: ['Reload.'] }] }];
var EXEC = positions.treasurer.perms;
function world(more) {
  var w = { settings: { currentTerm: 'F26' }, terms: { F26: { startDate: '2026-08-17' }, S27: null }, users: {
    boss: { name: 'Rowan Example', role: 'admin', status: 'active', positions: { regent: true } }, cash: { name: 'Quinn Example', role: 'brother', status: 'active', positions: { treasurer: true }, perms: EXEC },
    hours: { name: 'Sky Example', role: 'brother', status: 'active', positions: { community_service_chair: true }, perms: { service: true } }, title: { name: 'Alex Example', role: 'brother', status: 'active', positions: { social_chair: true } },
    plain: { name: 'Jordan Example', role: 'brother', status: 'active' } } };
  return memory(Object.assign(w, more));
}
function open(uid, o) {
  o = o || {};
  return P.open('help', world(o.db), uid, { now: o.now || '2026-12-27T15:00:00Z', search: o.search, instead: { 'help-guides': { HelpGuides: TEXT } }, auth: { NAV: A.NAV, visibleNav: A.visibleNav, isOfficer: A.isOfficer } });
}
function list(pg, sel) { return Array.prototype.slice.call(pg.all(sel)); }
function shown(el) { for (var e = el; e && e.classList; e = e.parentNode) if (e.classList.contains('hidden')) return false; return true; }
function isOpen(d) { return d.open === undefined ? d.getAttribute('open') !== null : d.open; }
function outline(pg) { return list(pg, '.help-group').filter(shown).map(function (g) { return g.querySelector('.help-group-title').textContent + ': ' + Array.prototype.map.call(g.querySelectorAll('.help-guide'), function (d) { return d.getAttribute('id') + (isOpen(d) ? ' (open)' : ''); }).join(', '); }); }
function tasks(pg) { return list(pg, '.help-task').filter(shown).map(function (t) { return t.querySelector('.help-title').textContent.trim(); }); }
function chips(pg) { return list(pg, '#semester .help-task').map(function (t) { return !!t.querySelector('.chip'); }); }
function type(pg, text) { pg.$('help-q').value = text; pg.$('help-q').fire('input'); }

// ── The marks of "Start a new semester", with the real text ──
/** The step -> what its mark says ('Done', what is left, or nothing). */
function marks(pg) { var out = {}; list(pg, '#semester .help-task').forEach(function (el) { out[el.getAttribute('data-done')] = el.querySelector('.help-state').textContent; }); return out; }
function real(uid, more, now, refuse) {
  var db = world(more); if (refuse) db.fails = function (kind, at) { return refuse.indexOf(at.split('/')[0]) !== -1; };
  return P.open('help', db, uid, { now: now, instead: { 'help-guides': { HelpGuides: GUIDES } }, auth: { NAV: A.NAV, visibleNav: A.visibleNav, isOfficer: A.isOfficer, hasPerm: A.hasPerm } })
    .then(function (pg) { return P.settle().then(function () { return pg; }); });
}
function steps() {
  var RUN = GUIDES.filter(function (g) { return g.id === 'semester'; })[0].tasks, WINDOW = { S27: { opensAt: '2026-12-20', opensAtMs: Date.parse('2026-12-20T05:00:00Z') } };
  RUN.forEach(function (t) { ok('semester / ' + t.title + ': has a mark, and its title names no semester but the new one', t.done && !/\{(now|last)\}/.test(t.title)); });
  var dir = { boss: { name: 'Rowan Example', status: 'active' }, cash: { name: 'Quinn Example', status: 'active' }, hours: { name: 'Sky Example', status: 'active' }, title: { name: 'Alex Example', status: 'active' }, plain: { name: 'Jordan Example', status: 'active' } };
  var busy = { directory: dir, updateWindows: WINDOW, updates: { S27: { boss: { status: 'active', submittedAt: '2026-12-21T12:00:00Z' } } },
    service: { F26: { plain: { a: { status: 'pending', hours: 2 }, b: { status: 'approved', hours: 9 } } } }, pdHours: { F26: { cash: { a: { status: 'pending', hours: 1 } } } },
    events: { F26: { a: { title: 'Chapter 1', date: '2026-09-01', recorded: true }, b: { title: 'Chapter 2', date: '2026-12-29' } } }, minutesDrafts: { F26: { m: { date: '2026-12-01' } } },
    excuseFlags: { F26: { a: { plain: 'pending' } } }, ledger: { F26: { plain: { dues_F26: { type: 'charge', item: 'Dues', amount: 250, dueDate: '2026-09-15', date: '2026-09-01' } } } } };
  var S27 = { settings: { currentTerm: 'S27' }, terms: { F26: { status: 'closed', startDate: '2026-08-17' }, S27: { startDate: '2027-01-11', status: 'active' } } };
  function withNew(more) { return Object.assign({}, busy, S27, more); }
  var PLEDGES = Object.assign({}, dir, { p1: { name: 'Lane Example', status: 'pnm' }, p2: { name: 'Wren Example', status: 'pnm' } });
  var LISTED = { S27: { plain: { brotherList: { sentAt: '2027-01-03T12:00:00Z' } } } };
  var clean = { service: { F26: { plain: { b: { status: 'approved', hours: 9 } } } }, pdHours: null, events: { F26: { a: { title: 'Chapter 1', date: '2026-09-01', recorded: true } } }, minutesDrafts: null, excuseFlags: { F26: { a: { plain: 'approved' } } }, ledger: null };
  var all = {}; ['boss', 'cash', 'hours', 'title', 'plain'].forEach(function (u) { all[u] = { status: 'active', submittedAt: '2027-01-02T12:00:00Z' }; });
  return Promise.all([
    real('boss', { directory: dir, service: busy.service }, '2026-11-20T15:00:00Z').then(function (pg) {
      eq('in the middle of the semester, before the window: no marks', Object.keys(marks(pg)).filter(function (k) { return marks(pg)[k]; }), []);
      ok('and the count says so', /^0 of \d+ done$/.test(pg.text('help-count')), pg.text('help-count'));
    }),
    real('boss', busy, '2026-12-27T15:00:00Z').then(function (pg) {
      eq('before the start: what is left of each step', marks(pg), { hours: '2 entries waiting', window: 'not finalized yet', updates: '1 of 5 sent', rolls: '1 draft of minutes', excuses: '1 excuse waiting', money: '1 person owes money', accounts: 'Done',
        start: '', apply: '', events: '', dues: '', pledges: '', backup: '', photos: '' });
      eq('it only reads', pg.db.get(''), world(busy).get(''));
    }),
    // the second one is for an event that is not listed, so it has no flag
    Promise.all([undefined, ['excuses']].map(function (refuse) { return real('boss', Object.assign({}, busy, { excuses: { F26: { plain: { x: { eventId: 'a', status: 'pending' }, y: { eventText: 'Retreat', status: 'pending' } } } } }), '2026-12-27T15:00:00Z', refuse); })).then(function (pgs) {
      eq('excuses: one for an event that is not listed counts too, and without the requests the flags do', pgs.map(function (pg) { return marks(pg).excuses; }), ['2 excuses waiting', '1 excuse waiting']);
    }),
    real('boss', Object.assign({}, busy, { users: Object.assign({}, world().get('users'), { fresh: { name: 'New Example', role: 'pending', status: 'pending' } }) }), '2026-12-27T15:00:00Z').then(function (pg) { eq('a sign-up waits', marks(pg).accounts, '1 sign-up waiting'); }),
    real('boss', Object.assign({}, busy, { directory: PLEDGES, minutesDrafts: null }), '2026-12-27T15:00:00Z').then(function (pg) {
      eq('pledges nobody has made Active yet; an event that is still to come is not a missing roll', [marks(pg).accounts, marks(pg).rolls], ['2 still pledges', '1 event still to come']);
    }),
    real('boss', Object.assign({}, busy, { terms: { F26: { status: 'active', endDate: '2026-12-11', finalizedAt: '2026-12-20T12:00:00Z' } } }), '2026-12-27T15:00:00Z').then(function (pg) { eq('the old semester is finalized', marks(pg).window, 'Done'); }),
    real('boss', Object.assign({}, busy, { updateWindows: null, terms: { F26: { status: 'active', endDate: '2026-12-11' } } }), '2026-11-26T15:00:00Z').then(function (pg) { eq('three weeks before the last day: no marks', marks(pg).hours, ''); }),
    real('boss', Object.assign({}, busy, { updateWindows: null, terms: { F26: { status: 'active', endDate: '2026-12-11' } } }), '2026-11-27T15:00:00Z').then(function (pg) { eq('two weeks before the last day the marks are there', [marks(pg).hours, marks(pg).window], ['2 entries waiting', '']); }),
    real('boss', Object.assign({}, busy, { minutesDrafts: null }), '2026-12-30T15:00:00Z').then(function (pg) { eq('the day after it, it is one', marks(pg).rolls, '1 roll missing'); }),
    real('boss', withNew({ directory: PLEDGES, terms: { F26: { status: 'closed', closedAt: '2026-12-27T14:00:00Z', pnmSaved: true, pnm: { p1: true } }, S27: S27.terms.S27 } }), '2027-02-10T15:00:00Z').then(function (pg) {
      eq('after the start: what the old semester was closed with is nothing to do, and a pledge of the new class is no leftover', [marks(pg).rolls, marks(pg).excuses, marks(pg).money, marks(pg).accounts, marks(pg).hours],
        ['Closed with 1 roll missing', 'Closed with 1 excuse waiting', 'Closed with 1 person owes money', '1 still a pledge', '2 entries waiting']);
      eq('and it leaves the count', pg.text('help-count'), '4 of 13 done');
    }),
    real('boss', withNew(clean), '2026-12-27T15:00:00Z').then(function (pg) {
      eq('right after the start, everything decided before it', marks(pg), { hours: 'Done', window: 'Done', updates: '1 of 5 sent', rolls: 'Done', excuses: 'Done', money: 'Done', accounts: 'Done', start: 'Done',
        apply: '4 still to answer', events: '', dues: '', pledges: '', backup: '', photos: '' });
      eq('Preview, reading it and Start are three steps with one mark', pg.text('help-count'), '9 of 16 done');
    }),
    real('boss', withNew(Object.assign({}, clean, { updates: { S27: Object.assign({}, all, { plain: { status: 'coop', submittedAt: '2027-01-14T12:00:00Z', statusAt: '2027-01-14T12:00:00Z' } }) } })), '2027-01-15T15:00:00Z').then(function (pg) {
      eq('everybody has answered, one with a new status: that one is to apply, and the Brother List is to check', [marks(pg).updates, marks(pg).apply], ['Brother List to check', '1 to apply']);
    }),
    real('boss', withNew(Object.assign({}, clean, { updates: { S27: Object.assign({}, all, { plain: { status: 'active', earlyAlum: true, submittedAt: '2027-01-14T12:00:00Z' } }) } })), '2027-01-15T15:00:00Z').then(function (pg) {
      eq('an Early Alumnus request nobody has decided', marks(pg).updates, '1 request to decide');
    }),
    real('boss', withNew(Object.assign({}, clean, { updates: { S27: all }, updateMarks: LISTED, terms: { F26: { status: 'closed' }, S27: { startDate: '2027-01-11', duesChargedAt: '2027-02-20T12:00:00Z' } }, pledgeClasses: { x: { termId: 'S27', label: 'Example class' } },
      events: { F26: clean.events.F26, S27: { a: { title: 'Chapter 1', cal: 'x' } } }, changeLog: { S27: { a: { type: 'backup', where: 'F26' }, b: { type: 'photos', where: 'F26' } } } })), '2027-02-25T15:00:00Z').then(function (pg) {
      eq('everything done', [Object.keys(marks(pg)).filter(function (k) { return marks(pg)[k] !== 'Done'; }), pg.text('help-count')], [[], '16 of 16 done']);
    }),
    real('boss', withNew(Object.assign({}, clean, { changeLog: { S27: { a: { type: 'backup', where: 'S27' }, b: { type: 'photos', where: 'S26' } } }, pledgeClasses: { x: { termId: 'F26' } } })), '2027-01-15T15:00:00Z').then(function (pg) {
      eq('a backup, photos or a class of another semester do not count', [marks(pg).backup, marks(pg).photos, marks(pg).pledges], ['', '', '']);
    }),
    real('boss', withNew(clean), '2027-01-15T15:00:00Z', ['ledger', 'updates', 'minutesDrafts', 'changeLog', 'pdHours']).then(function (pg) {
      eq('what cannot be read has no mark, never a wrong one', [marks(pg).money, marks(pg).updates, marks(pg).apply, marks(pg).rolls, marks(pg).hours, marks(pg).excuses, marks(pg).start], ['', '', '', '', '', 'Done', 'Done']);
    }),
    real('hours', withNew(clean), '2027-01-15T15:00:00Z').then(function (pg) {
      eq('a chair whose guide this is not: only what every brother can read', Object.keys(marks(pg)).filter(function (k) { return marks(pg)[k]; }), ['window', 'start']);
      eq('and no count of steps they cannot see', pg.text('help-count'), '');
    })
  ]);
}

Promise.all([
  open('cash').then(function (pg) {
    eq('a Treasurer: the semester and Treasurer guides first', outline(pg), ['Your part: semester, treasurer', 'Other officers: service', 'The site: trouble']);
    ok('the semester guide is named after the semester that comes next', /^Start Spring 2027/.test(pg.$('semester').querySelector('h2').textContent) && /before Fall 2026 ends/.test(pg.$('semester').textContent));
    var one = pg.$('treasurer').querySelector('.help-task').innerHTML;
    ok('a button is bold, a page is a link, the semester has its name', /<b>Record payment<\/b>/.test(one) && /<a href="email">Email<\/a> &amp; Fall 2026/.test(one), one);
    ok('and a button that opens the page', /href="treasurer">Open Treasurer<\/a>/.test(one), one);
    eq('nothing is done yet', chips(pg), [false, false, false, false]);
    type(pg, 'PAYMENT'); eq('search: any case, in titles and steps', tasks(pg), ['Record a payment', 'Undo a payment']);
    type(pg, 'payment  undo'); eq('search: every word has to be there', [tasks(pg), pg.text('help-only-text')], [['Undo a payment'], '1 answer.']);
    type(pg, 'your menu'); eq('search: only the text, not the buttons and lines the page adds', tasks(pg), []);
    type(pg, 'treasurer photo'); eq('search: nothing found says so', [tasks(pg), /^Nothing found/.test(pg.text('help-only-text'))], [[], true]);
    type(pg, ''); eq('search emptied: everything, closed as before', outline(pg), ['Your part: semester, treasurer', 'Other officers: service', 'The site: trouble']);
    pg.$('treasurer').open = true; pg.$('treasurer').querySelector('.help-task').open = true; type(pg, 'photo'); type(pg, '');
    eq('open by hand, then a search and back: still open, with its answer', [outline(pg)[0], pg.$('treasurer').querySelector('.help-task').open, !!pg.$('service').open], ['Your part: semester, treasurer (open)', true, false]);
    pg.$('treasurer').open = false; pg.loc.hash = '#treasurer'; type(pg, 'photo');
    var link = list(pg, '#help-nav a').filter(function (a) { return a.getAttribute('href') === '#treasurer'; })[0]; pg.$('page-body').fire('click', { target: link });
    eq('a link to the guide that is in the address already opens it again, and ends the search', [outline(pg)[0], pg.$('help-q').value], ['Your part: semester, treasurer (open)', '']);
    ok('a page that shares the menu entry of another has its button too', /href="pd-board">Open Leaderboards<\/a>/.test(pg.$('treasurer').innerHTML), pg.$('treasurer').innerHTML);
    eq('it only reads', pg.db.get(''), world().get(''));
  }),
  open('hours').then(function (pg) {
    eq('a chair with one guide finds it open', outline(pg)[0], 'Your part: service (open)');
    ok('a page that is not in the menu has no button, and says so', /Treasurer is not in your menu/.test(pg.$('treasurer').textContent) && !/Open Treasurer/.test(pg.$('treasurer').textContent));
  }),
  open('title').then(function (pg) { eq('an officer without a guide', outline(pg)[0], 'Officers: semester, treasurer, service'); }),
  open('plain').then(function (pg) { eq('a brother: the page is not for them', [pg.text('page-status'), pg.hidden('page-body')], ['This page is for officers.', true]); }),
  open('cash', { search: '?for=email' }).then(function (pg) {
    eq('from the Help link of a page: only what is about it', [tasks(pg), pg.text('help-only-text')], [['Remind people'], 'Only what is about Email the chapter.']);
    return pg.click('help-all').then(function () { eq('Show all help', tasks(pg).length, 10); });
  }),
  open('cash', { search: '?for=nothing' }).then(function (pg) { eq('a page nobody wrote about: everything', tasks(pg).length, 10); }),
  open('boss', { db: { updateWindows: { S27: { opensAt: '2026-12-20', opensAtMs: Date.parse('2026-12-20T05:00:00Z') } } } }).then(function (pg) { eq('the window is open: ticked', chips(pg), [true, false, false, false]); }),
  open('boss', { db: { updateWindows: { S27: { opensAt: '2027-01-01', opensAtMs: Date.parse('2027-01-01T05:00:00Z') } } } }).then(function (pg) { eq('a window that opens later is not open', chips(pg)[0], false); }),
  open('boss', { now: '2027-01-20T15:00:00Z', db: { settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-11', duesChargedAt: '2027-01-08T12:00:00Z' } }, events: { S27: { a: { title: 'Chapter 1', cal: { id: 'x' } } } }, updateWindows: { S27: { opensAtMs: 1 } } } }).then(function (pg) {
    eq('two weeks after Start it is still about that semester, all ticked', [pg.$('semester').querySelector('h2').textContent, chips(pg), /before Fall 2026 ends/.test(pg.$('semester').textContent)], ['Start Spring 2027', [true, true, true, true], true]);
  }),
  open('boss', { now: '2027-01-20T15:00:00Z', db: { settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-11' } }, events: { S27: { a: { title: 'Chapter 1' } } } } }).then(function (pg) { eq('one event added by hand is not the list of events', chips(pg), [false, true, false, false]); }),
  open('boss', { now: '2027-01-20T15:00:00Z', db: { settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-11' } }, events: { S27: { a: { title: '1' }, b: { title: '2' }, c: { title: '3' }, d: { title: '4' }, e: { title: '5' } } } } }).then(function (pg) { eq('five made by hand are', chips(pg)[2], true); }),
  open('boss', { now: '2027-04-20T15:00:00Z', db: { settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-11' } } } }).then(function (pg) { eq('later in the semester, past the national invoice, it is about the next one', [pg.$('semester').querySelector('h2').textContent, chips(pg)[1]], ['Start Fall 2027', false]); })
]).then(function () {
  return steps();
}).then(function () {
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'help tests ok, ' + pass + ' checks.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
