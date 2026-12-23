/**
 * The officer part of Portal home (portal/js/home-officer.js) on the small test DOM, with the real auth.js, ops-core.js
 * and index.html: a chair who runs one part of the site gets the maroon card at the top with a big button and what is
 * waiting for him; exec and admins get excuses, attendance and demerits there and keep the whole list; a brother gets
 * neither. Invented names. Never touches the live database.
 * Usage: node scripts/home-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 25) ok(); else setImmediate(go); })(); }); }

/** Portal home for one person. o: positions, status, term, data (path -> value), refuse (paths that may not be read), settings, settingsFail, role. */
function home(o) {
  var html = src('index.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {}), reads = [];
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { var e = new DOM.El(doc, t, {}); ['href', 'target', 'rel'].forEach(function (a) { Object.defineProperty(e, a, { set: function (v) { e.setAttribute(a, v); }, get: function () { return e.getAttribute(a); } }); }); return e; };
  var box = { console: { error: function () {}, log: console.log }, document: doc, setTimeout: setTimeout, clearTimeout: clearTimeout, firebase: { auth: function () { return {}; }, database: function () { return {}; } } };
  box.window = box; vm.createContext(box);
  ['ops-core', 'auth'].forEach(function (f) { vm.runInContext(src('js/' + f + '.js'), box, { filename: f + '.js' }); });
  var C = box.OpsCore, settings = C.withDefaults(o.settings || {}), positions = {};
  (o.positions || []).forEach(function (k) { positions[k] = true; });
  box.PortalOps = {
    loadSettings: function () { return o.settingsFail ? Promise.reject(new Error('offline')) : Promise.resolve(settings); }, currentTerm: function () { return o.term || 'S27'; },
    db: { ref: function (p) { return { once: function () { reads.push(p); return (o.refuse || []).indexOf(p) !== -1 ? Promise.reject(new Error('PERMISSION_DENIED')) : Promise.resolve({ val: function () { return (o.data || {})[p] || null; } }); } }; } }
  };
  vm.runInContext(src('js/home-officer.js'), box, { filename: 'home-officer.js' });
  var user = { status: o.status || 'active', positions: positions }, me = Object.assign({ uid: 'ME', name: 'Riley Sample', perms: C.permsFor(positions, settings) }, user, { role: o.role || C.roleFor({}, user).role });
  box.PortalHomeOfficer.render(me);
  function look() {
    function shown(id) { return !doc.getElementById(id).classList.contains('hidden'); }
    return { chair: shown('chair-card'), list: shown('officer-card'), title: doc.getElementById('chair-title').textContent, reads: reads,
      buttons: DOM.queryAll(doc.getElementById('chair-pages'), 'a').map(function (a) { var s = a.children; return [a.getAttribute('href'), s[0].textContent, s[1].textContent, s[1].classList.contains('waiting')]; }),
      guide: shown('chair-guide') ? doc.getElementById('chair-guide').getAttribute('href') || 'NO ADDRESS' : '', rows: DOM.queryAll(doc.getElementById('officer-links'), 'a').map(function (a) { return a.getAttribute('href'); }) };
  }
  var first = look();
  return settle().then(function () { var l = look(); l.first = first; return l; });
}

/** The Demerits page opened with this hash, one excuse waiting: where it scrolled to (and what the queue said by then), and the address it left. */
function board(hash) {
  var html = src('standards-board.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {}), out = { jumps: [], address: [] };
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  doc.getElementById('adj-uid').options = [{}];   // the small DOM has no select.options; one there means the list is filled
  doc.getElementById('excuses').scrollIntoView = function () { out.jumps.push('excuses: ' + doc.getElementById('exc-count').textContent); };
  var box = { console: console, document: doc, location: { pathname: '/portal/standards-board', search: '', hash: hash }, history: { replaceState: function (a, b, url) { out.address.push(url); } }, setTimeout: setTimeout };
  box.window = box; vm.createContext(box);
  vm.runInContext(src('js/ops-core.js'), box, { filename: 'ops-core.js' });
  var S = box.OpsCore.withDefaults({}), none = function () {};
  box.PortalAuth = { requirePerm: function () { return Promise.resolve({ uid: 'ME', name: 'Riley Sample' }); }, initNav: none, loadFailed: function (e) { fail++; console.log('FAIL: the Demerits page did not load: ' + (e && e.stack || e)); } };
  box.PortalPhotos = { wire: none, loadAll: none, buttonsHtml: function () { return ''; }, photoIdList: function () { return []; } };
  box.PortalOps = { loadSettings: function () { return Promise.resolve(S); }, hasPerm: function () { return true; }, currentTerm: function () { return 'S27'; }, factsFor: function () { return {}; },
    loadTermFacts: function () { return new Promise(function (ok) { setImmediate(function () { ok({ settings: S, termRecord: { label: 'Spring 2027' }, directory: { A: { name: 'Avery Example', status: 'active', rollNumber: '900' } }, events: {}, excuses: { A: { e1: { status: 'pending', kind: 'absent', eventText: 'Road clean up', reason: 'Invented' } } } }); }); }); } };
  vm.runInContext(src('js/standards-board.js'), box, { filename: 'standards-board.js' });
  return settle().then(function () { return out; });
}
var W = { status: 'pending' }, OK = { status: 'approved' }, NO = { status: 'denied' };

(async function () {
  var h = await home({ positions: ['community_service_chair'], data: { 'service/S27': { A: { e1: W, e2: OK }, B: { e3: W, e4: NO } }, 'service/F26': { C: { e5: W } } } });
  eq('Service Chair: the card, named after the position, with one button', [h.chair, h.title, h.buttons], [true, 'Community Service Chair', [['service', 'Review service hours', '3 to review', true]]]);
  eq('it is there before anything is read, so it does not push the page down later', [h.first.chair, h.first.title, h.first.buttons], [true, 'Community Service Chair', [['service', 'Review service hours', 'Checking\u2026', false]]]);
  eq('this semester and the one before are counted, and nothing he may not read is asked for', h.reads.slice().sort(), ['service/F26', 'service/S27']);
  eq('one card, not two: the guide is on it and the list is not shown', [h.list, /officer-guide/.test(h.guide)], [false, true]);
  eq('nothing waiting', (await home({ positions: ['community_service_chair'] })).buttons, [['service', 'Review service hours', 'Nothing waiting', false]]);
  eq('last semester refused: this semester still counts', (await home({ positions: ['community_service_chair'], refuse: ['service/F26'], data: { 'service/S27': { A: { e1: W } } } })).buttons[0][2], '1 to review');
  eq('this semester could not be read: the button stays and claims nothing', (await home({ positions: ['community_service_chair'], refuse: ['service/S27'], data: { 'service/F26': { A: { e1: W } } } })).buttons, [['service', 'Review service hours', '', false]]);
  h = await home({ positions: ['community_service_chair'], settingsFail: true });
  eq('settings could not be read: the button still works', [h.chair, h.title, h.buttons], [true, 'Community Service Chair', [['service', 'Review service hours', '', false]]]);

  h = await home({ positions: ['professional_development_chair'], data: { 'pdHours/S27': { A: { e1: W } } } });
  eq('PD Chair', [h.title, h.buttons], ['Professional Development Chair', [['pd-hours', 'Review PD hours', '1 to review', true]]]);
  h = await home({ positions: ['professional_development_chair'], term: 'F26' });
  eq('PD Chair before Spring 2027: when it starts, and nothing is read', [h.buttons, h.reads], [[['pd-hours', 'Review PD hours', 'Starts in Spring 2027', false]], []]);
  h = await home({ positions: ['professional_development_chair'], settings: { policy: { pd: { fromTerm: 'off' } } } });
  eq('PD hours switched off: no made-up start', [h.buttons, h.reads], [[['pd-hours', 'Review PD hours', '', false]], []]);

  h = await home({ positions: ['community_service_chair', 'professional_development_chair', 'social_chair'] });
  eq('two jobs: both buttons, and only the positions that open a page are named', [h.title, h.buttons.map(function (b) { return b[0]; })], ['Community Service Chair and Professional Development Chair', ['service', 'pd-hours']]);
  h = await home({ positions: ['recruitment_chair', 'public_relations_chair'] });
  eq('Recruitment Chair: the Event timer', [h.chair, h.title, h.buttons, h.reads], [true, 'Recruitment Chair', [['timer', 'Event timer', '', false]], []]);
  h = await home({ positions: ['technology_chair'] });
  eq('a chair who holds settings: his pages, not a list of everything', [h.chair, h.title, h.buttons.map(function (b) { return b[1]; })], [true, 'Technology Chair', ['Demerits', 'Semester setup', 'Chapter settings']]);
  h = await home({ positions: ['community_service_chair'], settings: { positions: { community_service_chair: { label: '<b>Service</b> Chair', group: 'chair', order: 22, perms: { service: true } } } } });
  eq('the name comes from Chapter Settings and is text, never markup', h.title, '<b>Service</b> Chair');
  h = await home({ positions: ['community_service_chair'], status: 'coop' });
  eq('a chair away on co-op keeps the button', h.buttons.length, 1);

  h = await home({ positions: ['social_chair', 'yearbook_director'] });
  eq('a chair or director with no page of their own: the guide on the list, no card', [h.chair, h.list, h.rows.length, h.reads], [false, true, 1, []]);
  var DAY = 86400000, C = require('../portal/js/ops-core.js').OpsCore, today = C.ymd(new Date()), past = C.ymd(new Date(Date.now() - 3 * DAY)), later = C.ymd(new Date(Date.now() + 3 * DAY));
  h = await home({ positions: ['standards_chair'], role: 'brother', data: { 'excuses/S27': { A: { e1: W, e2: OK }, B: { e3: W, e4: NO } }, 'excuses/F26': { C: { e5: W } },
    'events/S27': { a: { title: 'Chapter 1', date: past, recorded: true }, b: { title: 'Chapter 2', date: past }, c: { title: 'Chapter 3', date: today, recorded: false }, d: { title: 'Chapter 4', date: later }, e: { title: 'No date' } } } });
  var STD = 'Standards and attendance';
  eq('exec: excuses, attendance and demerits at the top, with what waits', [h.chair, h.title, h.buttons], [true, STD, [['standards-board#excuses', 'Review excuses', '2 to review', true], ['attendance', 'Take attendance', '2 to take', true], ['standards-board', 'Demerits', '', false]]]);
  eq('exec: only this semester is read, excuses never carry over', h.reads.slice().sort(), ['events/S27', 'excuses/S27']);
  eq('exec: the whole list is still there, and the guide is on it once', [h.list, h.rows.length, h.rows.indexOf('treasurer') !== -1, h.guide], [true, 11, true, '']);
  eq('exec: the buttons are there before anything is read', [h.first.chair, h.first.title, h.first.buttons.map(function (b) { return b[2]; })], [true, STD, ['Checking\u2026', 'Checking\u2026', '']]);
  h = await home({ positions: ['scribe'] });
  eq('exec with nothing open', h.buttons.map(function (b) { return b.slice(2); }), [['Nothing waiting', false], ['Nothing waiting', false], ['', false]]);
  h = await home({ positions: ['scribe'], refuse: ['excuses/S27'], data: { 'events/S27': { b: { date: past } } } });
  eq('exec: one count that cannot be read claims nothing, the other still shows', h.buttons.map(function (b) { return b[2]; }), ['', '1 to take', '']);
  h = await home({ positions: ['scribe'], data: { 'events/S27': { a: { date: past, recorded: true }, e: { title: 'No date' } } } });
  eq('exec: an event without a date may have happened, so attendance does not say nothing is waiting', h.buttons.map(function (b) { return b[2]; }), ['Nothing waiting', '', '']);
  h = await home({ positions: ['regent'], settingsFail: true });
  eq('exec: settings could not be read: the buttons still work', [h.title, h.buttons.map(function (b) { return b[0] + b[2]; })], [STD, ['standards-board#excuses', 'attendance', 'standards-board']]);
  h = await home({ positions: ['community_service_chair'], role: 'admin' });
  eq('an admin too', [h.chair, h.title, h.buttons.length, h.list, h.rows.length], [true, STD, 3, true, 11]);
  h = await home({});
  eq('a brother: neither', [h.chair, h.list, h.buttons.length, h.rows.length], [false, false, 0, 0]);
  h = await home({ status: 'pnm' });
  eq('a pledge: neither', [h.chair, h.list], [false, false]);

  h = await home({ positions: ['treasurer'], settings: { positions: { treasurer: { label: 'Treasurer', group: 'officer', order: 3, perms: { pd: false, finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, members: true } } } } });
  eq('exec without one capability: still the three buttons and the list', [h.title, h.buttons.length, h.list, h.rows.length], [STD, 3, true, 10]);
  h = await home({ positions: ['dei_chair'], settings: { positions: { dei_chair: { label: 'DEI Chair', group: 'chair', order: 1, perms: { standards: true } } } } });
  eq('someone given standards alone gets the excuses button, not only Demerits', [h.title, h.buttons.map(function (b) { return b[0]; }), h.list], [STD, ['standards-board#excuses', 'attendance', 'standards-board'], true]);
  h = await home({ positions: ['dei_chair'], settings: { positions: { dei_chair: { label: 'DEI Chair', group: 'chair', order: 1, perms: { attendance: true } } } }, data: { 'events/S27': { b: { date: past } } } });
  eq('someone who only takes attendance: his own card, with what is left to take', [h.title, h.buttons[0], h.list], ['DEI Chair', ['attendance', 'Take attendance', '1 to take', true], false]);
  h = await home({ positions: ['community_service_chair', 'alumni_chair'], settings: { positions: { alumni_chair: { label: 'Alumni Chair', group: 'chair', order: 1, perms: { tree: true } } } } });
  eq('a position that opens none of the buttons is not in the title', h.title, 'Community Service Chair');

  // Review excuses opens Demerits at the excuse queue, once, after the roster above it is drawn.
  var jump = await board('#excuses');
  eq('the excuses button lands at the queue, after it is filled', [jump.jumps, jump.address], [['excuses: 1 to decide'], ['/portal/standards-board']]);
  eq('Demerits opened from anywhere else stays at the top', await board(''), { jumps: [], address: [] });

  // It comes last in the page's script, so if it fails or its file does not load, the name, links and standing are there already.
  var script = src('index.html'), at = script.indexOf('PortalHomeOfficer.render(profile)');
  eq('the rest of Home does not wait for it', ["getElementById('greeting')", 'PortalLinks.load()', 'renderHomeStats(profile)', 'updateSiteNumbers(profile)'].map(function (s) { var i = script.indexOf(s); return i !== -1 && i < at; }), [true, true, true, true]);

  // Where it is: the first thing on the page, above Your standing.
  var html = src('index.html');
  eq('the card comes before Your standing and the list after the quick actions', [html.indexOf('id="chair-card"') !== -1 && html.indexOf('id="chair-card"') < html.indexOf('id="greeting-card"'), html.indexOf('id="officer-card"') > html.indexOf('id="qa-pd"')], [true, true]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
