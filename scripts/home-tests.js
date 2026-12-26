/**
 * The officer part of Portal home (portal/js/home-officer.js) on the small test DOM, with the real auth.js, ops-core.js
 * and index.html: a chair who runs one part of the site gets the maroon card at the top with a big button and what is
 * waiting for him; exec and admins have the whole list, and the Regent, Vice-Regent, Standards Chair, Scribe and Treasurer
 * also a button to their own job at the top; a brother gets neither. Invented names. Never touches the live database.
 * Usage: node scripts/home-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 25) ok(); else setImmediate(go); })(); }); }

/** Portal home for one person. o: positions, off (positions stored as false), status, term, day (the date it is there, else today), data (path -> value), refuse (paths that may not be read), settings, settingsFail, role. */
function home(o) {
  var html = src('index.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {}), reads = [];
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { var e = new DOM.El(doc, t, {}); ['href', 'target', 'rel'].forEach(function (a) { Object.defineProperty(e, a, { set: function (v) { e.setAttribute(a, v); }, get: function () { return e.getAttribute(a); } }); }); return e; };
  var box = { console: { error: function () {}, log: console.log }, document: doc, setTimeout: setTimeout, clearTimeout: clearTimeout, firebase: { auth: function () { return {}; }, database: function () { return {}; } } };
  box.window = box; vm.createContext(box);
  if (o.day) vm.runInContext('Date = (function (R) { function D(a, b, c) { return arguments.length > 1 ? new R(a, b, c) : arguments.length ? new R(a) : new R("' + o.day + 'T12:00:00"); } D.prototype = R.prototype; D.parse = R.parse; return D; })(Date);', box);
  ['ops-core', 'auth'].forEach(function (f) { vm.runInContext(src('js/' + f + '.js'), box, { filename: f + '.js' }); });
  var C = box.OpsCore, settings = C.withDefaults(o.settings || {}), positions = {};
  (o.positions || []).forEach(function (k) { positions[k] = true; });
  (o.off || []).forEach(function (k) { positions[k] = false; });
  box.PortalOps = {
    loadSettings: function () { return o.settingsFail ? Promise.reject(new Error('offline')) : Promise.resolve(settings); }, currentTerm: function () { return o.term || 'S27'; },
    db: { ref: function (p) { return { once: function () { reads.push(p); return (o.refuse || []).indexOf(p) !== -1 ? Promise.reject(new Error('PERMISSION_DENIED')) : Promise.resolve({ val: function () { return (o.data || {})[p] || null; } }); } }; } }
  };
  vm.runInContext(src('js/home-officer.js'), box, { filename: 'home-officer.js' });
  var user = { status: o.status || 'active', positions: positions }, me = Object.assign({ uid: 'ME', name: 'Riley Sample', perms: C.permsFor(positions, settings) }, user, { role: o.role || C.roleFor({}, user).role });
  box.PortalHomeOfficer.render(me);
  function look() {
    function shown(id) { return !doc.getElementById(id).classList.contains('hidden'); }
    return { due: shown('term-due') ? doc.getElementById('term-due-text').textContent : '', chair: shown('chair-card'), list: shown('officer-card'), title: doc.getElementById('chair-title').textContent, reads: reads,
      buttons: DOM.queryAll(doc.getElementById('chair-pages'), 'a').map(function (a) { var s = a.children; return [a.getAttribute('href'), s[0].textContent, s[1].textContent, s[1].classList.contains('waiting')]; }),
      guide: shown('chair-guide') ? doc.getElementById('chair-guide').getAttribute('href') || 'NO ADDRESS' : '', rows: DOM.queryAll(doc.getElementById('officer-links'), 'a').map(function (a) { return a.getAttribute('href'); }) };
  }
  var first = look();
  return settle().then(function () { var l = look(); l.first = first; return l; });
}

/** The quick buttons a person sees on Home: the page's own script, with the real auth.js, ops-core.js and ops-tracker.js. o: term, settings. */
function quick(me, o) {
  var html = src('index.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {});
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  var none = function () {}, box = { console: { error: none, log: console.log }, document: doc, setTimeout: setTimeout, clearTimeout: clearTimeout, matchMedia: function () { return { matches: false }; }, firebase: { auth: function () { return {}; }, database: function () { return {}; } } };
  box.window = box; vm.createContext(box);
  ['ops-core', 'auth'].forEach(function (f) { vm.runInContext(src('js/' + f + '.js'), box, { filename: f + '.js' }); });
  var S = box.OpsCore.withDefaults(o.settings || {});
  box.PortalOps = { loadSettings: function () { return Promise.resolve(S); }, currentTerm: function () { return o.term; }, termSettings: function (s) { return s; }, updateSiteNumbers: function () { return Promise.resolve(); },
    loadMyFacts: function () { return Promise.resolve({ settings: S, events: {}, attendance: {}, excuses: {}, service: {}, pdHours: {}, adjustments: {}, ledger: {} }); } };
  box.PortalLinks = { load: function () { return Promise.resolve({ sections: {}, calendarUrl: '' }); }, calendarUrl: none, calendarLinks: none, render: none };
  box.PortalHomeOfficer = { render: none }; box.PortalHomeNext = { render: function () { return Promise.resolve(); } };
  vm.runInContext(src('js/ops-tracker.js'), box, { filename: 'ops-tracker.js' });
  box.PortalAuth.requireAuth = function () { return Promise.resolve(me); }; box.PortalAuth.initNav = none;
  vm.runInContext(html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>')), box, { filename: 'index.html' });
  return settle().then(function () {
    if (doc.getElementById('stat-grid').classList.contains('hidden')) { fail++; console.log('FAIL: Home did not load for ' + JSON.stringify(me) + ': ' + doc.getElementById('stat-status').textContent); }
    return DOM.queryAll(root, '.quick-actions a').filter(function (a) { return !a.classList.contains('hidden'); }).map(function (a) { return a.getAttribute('href'); });
  });
}

/** The calendar card, after its Copy button was pressed. o: saved (the address on Portal Links), phone, refuse (copying is refused), old (a browser that cannot copy). */
function calendar(o) {
  var html = src('index.html'), doc = { readyState: 'complete', addEventListener: function () {} }, root = new DOM.El(doc, 'html', {}), none = function () {}, copied = [];
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  var box = { console: console, document: doc, atob: atob, matchMedia: function () { return { matches: !!o.phone }; },
    navigator: o.old ? {} : { clipboard: { writeText: function (t) { copied.push(t); return o.refuse ? Promise.reject(new Error('no')) : Promise.resolve(); } } } };
  box.window = box; vm.createContext(box);
  vm.runInContext(src('js/portal-links-core.js'), box, { filename: 'portal-links-core.js' });
  box.PortalLinks.load = function () { return Promise.resolve({ sections: {}, calendarUrl: o.saved || '' }); }; box.PortalLinks.render = none;
  box.PortalAuth = { requireAuth: function () { return Promise.resolve({ uid: 'ME', name: 'Riley Sample' }); }, initNav: none, canSubmit: none, canLogPd: none };
  box.PortalOpsTracker = { renderHomeStats: none }; box.PortalOps = { updateSiteNumbers: function () { return Promise.resolve(); } }; box.PortalHomeOfficer = { render: none }; box.PortalHomeNext = { render: function () { return Promise.resolve(); } };
  var officers = 0, recounts = 0;
  box.PortalHomeOfficer.render = function () { officers++; }; box.PortalOps.updateSiteNumbers = function () { recounts++; return Promise.resolve(); };
  if (o.noNext) delete box.PortalHomeNext;
  vm.runInContext(html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>')), box, { filename: 'index.html' });
  function el(id) { return doc.getElementById(id); }
  return settle().then(function () { el('cal-copy').fire('click'); return settle(); }).then(function () {
    var links = box.PortalLinks.calendarLinks(box.PortalLinks.calendarUrl({ calendarUrl: o.saved || '' })) || {};
    if (copied.length && copied[0] !== links.address) { fail++; console.log('FAIL: copied ' + copied[0]); }
    return { officers: officers, recounts: recounts, shown: !el('cal-add').classList.contains('hidden'), frame: el('chapter-calendar').src, google: el('cal-google').href, apple: el('cal-apple').href, id: links.id, said: el('cal-status').textContent };
  });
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
  var EXC = { 'excuses/S27': { A: { e1: W, e2: OK }, B: { e3: W, e4: NO } }, 'excuses/F26': { C: { e5: W } }, 'events/S27': { b: { title: 'Chapter 2', date: '2020-01-01' } } };
  for (var ex of [['regent', 'Regent'], ['vice_regent', 'Vice-Regent'], ['standards_chair', 'Standards Chair']]) {
    h = await home({ positions: [ex[0]], data: EXC });
    eq(ex[1] + ': excuses with what waits, and demerits', [h.chair, h.title, h.buttons], [true, ex[1], [['standards-board#excuses', 'Review excuses', '2 to review', true], ['standards-board', 'Demerits', '', false]]]);
    eq(ex[1] + ': only this semester is read, excuses never carry over', h.reads, ['excuses/S27']);
    eq(ex[1] + ': the whole list is still there, and the guide is on it once', [h.list, h.rows.length, h.rows.indexOf('treasurer') !== -1, h.guide], [true, 12, true, '']);
  }
  eq('exec: the buttons are there before anything is read', [h.first.chair, h.first.title, h.first.buttons.map(function (b) { return b[2]; })], [true, 'Standards Chair', ['Checking\u2026', '']]);
  eq('exec with nothing open', (await home({ positions: ['regent'] })).buttons.map(function (b) { return b.slice(2); }), [['Nothing waiting', false], ['', false]]);
  eq('exec: a count that cannot be read claims nothing', (await home({ positions: ['regent'], refuse: ['excuses/S27'], data: EXC })).buttons.map(function (b) { return b[2]; }), ['', '']);
  h = await home({ positions: ['scribe'], data: EXC });
  eq('Scribe: attendance alone, with no number and nothing read for one', [h.chair, h.title, h.first.buttons, h.buttons, h.reads, h.list, h.rows.length], [true, 'Scribe', [['attendance', 'Take attendance', '', false]], [['attendance', 'Take attendance', '', false]], [], true, 12]);
  h = await home({ positions: ['treasurer'], data: EXC });
  eq('Treasurer: the payment dashboard', [h.chair, h.title, h.buttons, h.reads, h.list, h.rows.length], [true, 'Treasurer', [['treasurer', 'Payment dashboard', '', false]], [], true, 12]);
  for (var none of ['corresponding_secretary', 'marshal']) {
    h = await home({ positions: [none], data: EXC });
    eq(none + ': the list alone', [h.chair, h.buttons.length, h.list, h.rows.length, h.reads], [false, 0, true, 12, []]);
  }
  h = await home({ positions: ['technology_chair'], role: 'admin' });
  eq('an admin without one of those positions: the list alone', [h.chair, h.buttons.length, h.list, h.rows.length], [false, 0, true, 12]);
  h = await home({ positions: ['scribe', 'treasurer', 'marshal', 'community_service_chair'] });
  eq('two of those jobs: both buttons, and only those two positions are named though every exec position opens both pages', [h.title, h.buttons.map(function (b) { return b[1]; })], ['Scribe and Treasurer', ['Take attendance', 'Payment dashboard']]);
  h = await home({ positions: ['regent'], settingsFail: true });
  eq('exec: settings could not be read: the buttons still work', [h.title, h.buttons.map(function (b) { return b[0] + b[2]; })], ['Regent', ['standards-board#excuses', 'standards-board']]);
  h = await home({});
  eq('a brother: neither', [h.chair, h.list, h.buttons.length, h.rows.length], [false, false, 0, 0]);
  h = await home({ status: 'pnm' });
  eq('a pledge: neither', [h.chair, h.list], [false, false]);

  var CAPS = require('../portal/js/ops-core.js').OpsCore.PERMS;
  /** One position, named Money, that opens only these capabilities (the rest switched off, since a missing one keeps its default). */
  function only(key, perms) { var o = { positions: [key], settings: { positions: {} } }, all = {}; CAPS.forEach(function (p) { all[p] = perms.indexOf(p) !== -1; }); o.settings.positions[key] = { label: 'Money', group: 'officer', order: 3, perms: all }; return o; }
  function but(p) { return CAPS.filter(function (x) { return x !== p; }); }
  h = await home(only('treasurer', but('pd')));
  eq('exec without one capability, renamed in Chapter Settings: still his button and the list', [h.title, h.buttons.length, h.list, h.rows.length], ['Money', 1, true, 11]);
  h = await home(only('treasurer', but('finance')));
  eq('no button to a page he may not open', [h.chair, h.list, h.rows.indexOf('treasurer')], [false, true, -1]);
  h = await home({ positions: ['regent'], off: ['vice_regent', 'scribe'] });
  eq('a position switched off is not in the title and gives no button', [h.title, h.buttons.map(function (b) { return b[1]; })], ['Regent', ['Review excuses', 'Demerits']]);
  var noMoney = only('treasurer', but('finance')); noMoney.positions = ['scribe', 'treasurer'];
  noMoney.settings.positions.scribe = { label: 'Notes', group: 'officer', order: 4, perms: noMoney.settings.positions.treasurer.perms };
  h = await home(noMoney);
  eq('a position whose button is not shown is not in the title', [h.title, h.buttons.map(function (b) { return b[1]; })], ['Notes', ['Take attendance']]);
  h = await home(only('treasurer', ['finance']));
  eq('a Treasurer with finance alone: his own card, once', [h.title, h.buttons, h.list], ['Money', [['treasurer', 'Payment dashboard', '', false]], false]);
  h = await home(only('dei_chair', ['standards']));
  eq('someone given standards alone: the list of what it opens', [h.chair, h.list, h.rows.length], [false, true, 5]);
  h = await home(only('dei_chair', ['attendance']));
  eq('someone who only takes attendance: his own card, and no number on it', [h.title, h.buttons[0], h.list, h.reads], ['Money', ['attendance', 'Take attendance', '', false], false, []]);
  h = await home({ positions: ['community_service_chair', 'alumni_chair'], settings: { positions: { alumni_chair: { label: 'Alumni Chair', group: 'chair', order: 1, perms: { tree: true } } } } });
  eq('a position that opens none of the buttons is not in the title', h.title, 'Community Service Chair');

  // A new semester that is due and not started: one line, for whoever may start it.
  var DUE = 'Spring 2027 has not been started yet.';
  async function due(o) { return (await home(o)).due; }
  eq('the reminder: from January 1 on, not a day sooner', [await due({ positions: ['regent'], term: 'F26', day: '2026-12-31' }), await due({ positions: ['regent'], term: 'F26', day: '2027-01-01' }), await due({ positions: ['regent'], term: 'F26', day: '2027-02-20' })], ['', DUE, DUE]);
  eq('the reminder: gone once the semester is started', await due({ positions: ['regent'], term: 'S27', day: '2027-01-10' }), '');
  eq('the reminder: August 1 for the fall', [await due({ positions: ['regent'], term: 'S27', day: '2027-07-31' }), await due({ positions: ['regent'], term: 'S27', day: '2027-08-01' })], ['', 'Fall 2027 has not been started yet.']);
  eq('the reminder: for those who may start a semester: an admin, exec, a chair with settings', [await due({ role: 'admin', term: 'F26', day: '2027-01-05' }), await due({ positions: ['treasurer'], term: 'F26', day: '2027-01-05' }), await due({ positions: ['technology_chair'], term: 'F26', day: '2027-01-05' })], [DUE, DUE, DUE]);
  eq('the reminder: for nobody else: a chair, someone who only takes attendance, a brother, a pledge', [await due({ positions: ['community_service_chair'], term: 'F26', day: '2027-01-05' }), await due(Object.assign(only('dei_chair', ['attendance']), { term: 'F26', day: '2027-01-05' })), await due({ term: 'F26', day: '2027-01-05' }), await due({ status: 'pnm', term: 'F26', day: '2027-01-05' })], ['', '', '', '']);
  eq('the reminder: nothing on a guess when the settings cannot be read', await due({ positions: ['regent'], term: 'F26', day: '2027-01-05', settingsFail: true }), '');
  eq('the reminder leads to Semester setup', /id="term-due"[^>]*>.*<a href="semester">Open Semester setup<\/a><\/p>/.test(src('index.html')), true);

  // Review excuses opens Demerits at the excuse queue, once, after the roster above it is drawn.
  var jump = await board('#excuses');
  eq('the excuses button lands at the queue, after it is filled', [jump.jumps, jump.address], [['excuses: 1 to decide'], ['/portal/standards-board']]);
  eq('Demerits opened from anywhere else stays at the top', await board(''), { jumps: [], address: [] });

  // It comes after the brothers' cards in the page's script, so if it fails or its file does not load, the name, links and
  // standing are there already, and its counts (whole lists) never hold up what a brother reads.
  var script = src('index.html'), at = script.indexOf('PortalHomeOfficer.render(profile)');
  eq('the rest of Home does not wait for it', ["getElementById('greeting')", 'PortalLinks.load()', 'renderHomeStats(profile)', 'PortalHomeNext.render(profile)'].map(function (s) { var i = script.indexOf(s); return i !== -1 && i < at; }), [true, true, true, true]);

  // Quick buttons: Log PD hours is there for every Active brother, also before the first PD term.
  var ACTIVE = { uid: 'ME', name: 'Riley Sample', status: 'active', role: 'member' }, pd = function (p, s) { return quick(Object.assign({}, ACTIVE, p), s); };
  eq('quick buttons: an Active brother has all of them', await pd({}, { term: 'S27' }), ['excuse', 'log-service', 'log-pd', 'voting']);
  eq('quick buttons: Log PD hours is there before the first PD term too', await pd({}, { term: 'F26' }), ['excuse', 'log-service', 'log-pd', 'voting']);
  eq('quick buttons: no PD hours for a pledge, nor for a new brother in the term he pledged', [await pd({ status: 'pnm' }, { term: 'S27' }), await pd({ pledgedIn: 'S27' }, { term: 'S27' })], [['excuse', 'log-service', 'voting'], ['excuse', 'log-service', 'voting']]);
  eq('quick buttons: he has it the term after', await pd({ pledgedIn: 'S27' }, { term: 'F27' }), ['excuse', 'log-service', 'log-pd', 'voting']);
  eq('quick buttons: no PD hours when they are switched off', await pd({}, { term: 'S27', settings: { policy: { pd: { fromTerm: '' } } } }), ['excuse', 'log-service', 'voting']);
  eq('quick buttons: Co-op has only Voting', await pd({ status: 'coop' }, { term: 'S27' }), ['voting']);

  // Where it is: the first thing on the page, above Your standing.
  var html = src('index.html');
  eq('the card comes before Your standing and the list after the quick actions', [html.indexOf('id="chair-card"') !== -1 && html.indexOf('id="chair-card"') < html.indexOf('id="greeting-card"'), html.indexOf('id="officer-card"') > html.indexOf('id="qa-pd"')], [true, true]);

  // Coming up, from the chapter minutes: dates and forms still to come, for brothers only, and nothing when there is nothing.
  function next(me, all, refuse, noDir) {
    var html = src('index.html'), doc = { readyState: 'complete', addEventListener: function () {}, createElement: function (t) { return new DOM.El(doc, t, {}); } }, root = new DOM.El(doc, 'html', {}), asked = [];
    DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'))); doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
    var box = { console: { error: function () {} }, document: doc, firebase: { auth: function () { return {}; }, database: function () { return {}; } } }; box.window = box; vm.createContext(box);
    vm.runInContext('Date = (function (R) { function D(a) { return arguments.length ? new R(a) : new R("2027-01-20T12:00:00"); } D.prototype = R.prototype; D.parse = R.parse; return D; })(Date);', box);
    ['ops-core', 'auth', 'minutes-core', 'ops-photos', 'home-next'].forEach(function (f) { vm.runInContext(src('js/' + f + '.js'), box, { filename: f + '.js' }); });
    box.PortalOps = { loadSettings: function () { return Promise.resolve({}); }, currentTerm: function () { return 'S27'; }, loadDirectory: function () { asked.push(['directory']); if (noDir === 'throws') throw new Error('broken'); return noDir ? Promise.reject(new Error('denied')) : Promise.resolve(DIR); }, db: { ref: function (p) { var q = { orderByKey: function () { return q; }, limitToLast: function (n) { q.n = n; return q; }, once: function () { asked.push([p, q.n]); if (/^memberPhotos/.test(p)) return Promise.resolve({ val: function () { return PHOTOS[p.split('/')[1]] || null; } }); return refuse ? Promise.reject(new Error('PERMISSION_DENIED')) : Promise.resolve({ val: function () { return all; } }); } }; return q; } } };
    box.PortalHomeNext.render(me);
    return settle().then(function () { return { shown: !doc.getElementById('next-card').classList.contains('hidden'), text: doc.getElementById('next-list').textContent, all: doc.getElementById('next-all').textContent, links: DOM.queryAll(doc.getElementById('next-list'), 'a').map(function (a) { return a.getAttribute('href'); }), bold: DOM.queryAll(doc.getElementById('next-list'), 'b').length, asked: asked,
      week: !doc.getElementById('week-card').classList.contains('hidden'), won: DOM.queryAll(doc.getElementById('week-list'), '.week-winner').map(function (r) { return ['.week-label', '.week-name', '.week-why'].map(function (c) { return DOM.queryAll(r, c).map(function (n) { return n.textContent; }).join(' + '); }); }), weekDay: doc.getElementById('week-day').textContent, lines: DOM.queryAll(doc.getElementById('week-list'), '.week-name, .week-why').map(function (n) { var row = n.parentNode, big = /week-name/.test(n.className); return (big ? '*' : '') + (big && DOM.queryAll(row, 'img').length ? '+' : '') + n.textContent; }), pics: DOM.queryAll(doc.getElementById('week-list'), 'img').map(function (i) { return i.src || i.getAttribute('src'); }) }; });
  }
  var JPG = 'data:image/jpeg;base64,AAAA', DIR = { u1: { name: 'Ann Example' }, u2: { name: 'Ben Sample' }, u3: { name: 'Ben Sample' }, u4: { name: 'Cam Nophoto' }, u5: { name: 'Dee Bad' }, u6: { name: "Fay O'Test" }, u7: { name: 'Gus Jose' }, u8: { name: 'Hal Example' }, u9: { name: 'Ivy de la Test' } }, PHOTOS = { u1: { data: JPG }, u2: { data: JPG }, u5: { data: 'https://example.org/x.jpg' }, u6: { data: JPG }, u7: { data: JPG } };
  var MIN = { k1: { title: 'Chapter 1', date: '2027-01-17', dates: [{ day: '2027-01-19', text: 'Gone already' }, { day: '2027-01-20', text: 'Rush <b>night</b>' }, { day: '2027-01-24', text: 'Chapter' }], links: [{ label: 'Shirt form', url: 'https://example.org/shirt', due: '2027-01-22' }, { label: 'Old form', url: 'https://example.org/old', due: '2027-01-18' }] } };
  h = await next(ACTIVE, MIN);
  eq('Coming up: today and later, the forms still due, and text stays text', [h.shown, /Gone already|Old form/.test(h.text), /Wed Jan 20Rush <b>night<\/b>Sun Jan 24Chapter/.test(h.text), h.links, h.bold], [true, false, true, ['https://example.org/shirt'], 0]);
  eq('Coming up: only the newest few minutes of this semester are read', h.asked, [['minutes/S27', 4]]);
  var many = JSON.parse(JSON.stringify(MIN)); for (var d = 1; d <= 8; d++) many.k1.dates.push({ day: '2027-02-0' + d, text: 'Event ' + d });
  h = await next(ACTIVE, many);
  eq('Coming up: a long list is cut, and says how much more there is', [/Event 4/.test(h.text), /Event 5/.test(h.text), h.all], [true, false, 'See 4 more in the chapter minutes']);
  eq('Coming up: hidden with no minutes, with nothing to come, and when it cannot be read', [(await next(ACTIVE, null)).shown, (await next(ACTIVE, { k: { title: 'C', date: '2027-01-10' } })).shown, (await next(ACTIVE, MIN, true)).shown], [false, false, false]);
  h = await next(Object.assign({}, ACTIVE, { status: 'pnm' }), MIN);
  eq('Coming up: not for a pledge, and nothing is asked for', [h.shown, h.asked], [false, []]);

  // Weekly winners, from the same minutes.
  function week(date, botw, cotw) { return { k1: { title: 'Chapter 1', date: date, sections: { botw: botw, cotw: cotw } } }; }
  h = await next(ACTIVE, week('2027-01-17', ' ann  example \n- Ran the river cleanup\nand drove', 'Service'));
  eq('winners: the first line is the name, the rest says why, with the chapter it is from', [h.week, h.won, h.weekDay], [true, [['Brother of the Week', 'ann example', 'Ran the river cleanup + and drove'], ['Chair of the Week', 'Service', '']], 'From chapter on Sun Jan 17']);
  eq('winners: his own photo, and one more read for it', [h.pics, h.asked], [[JPG], [['minutes/S27', 4], ['directory'], ['memberPhotos/u1', null]]]);
  eq('winners show without any dates to come', h.shown, false);
  h = await next(ACTIVE, week('2027-01-17', 'Ben Sample'));
  eq('winners: two brothers with that name: no photo, so never the wrong one', [h.week, h.pics, h.asked.length], [true, [], 2]);
  eq('winners: no photo, a photo that is not one, or a name nobody has: words only', [(await next(ACTIVE, week('2027-01-17', 'Cam Nophoto'))).pics, (await next(ACTIVE, week('2027-01-17', 'Dee Bad'))).pics, (await next(ACTIVE, week('2027-01-17', 'Eve Nobody'))).pics], [[], [], []]);
  var two = [['Brothers of the Week', 'Ann Example + Cam Nophoto', '']];
  eq('winners: two brothers, however they are written', (await Promise.all(['Ann Example and Cam Nophoto', 'Ann Example & Cam Nophoto', 'Ann Example, Cam Nophoto', '- Ann Example\n- Cam Nophoto'].map(function (t) { return next(ACTIVE, week('2027-01-17', t)); }))).map(function (x) { return [x.won, x.pics]; }), [[two, [JPG]], [two, [JPG]], [two, [JPG]], [two, [JPG]]]);
  eq('winners: "and" in a reason, and a chair with "and", stay whole', [(await next(ACTIVE, week('2027-01-17', 'Ann Example\nDrove and cooked', 'Service and Outreach'))).won], [[['Brother of the Week', 'Ann Example', 'Drove and cooked'], ['Chair of the Week', 'Service and Outreach', '']]]);
  // Each line as it is shown: "*" in front of a big one, "+" when it has a photo. Never cut, reordered or left out.
  function seen(b, c, noDir) { return next(ACTIVE, week('2027-01-17', b, c), false, noDir).then(function (x) { return x.lines; }); }
  async function shows(name, cases) { var got = []; for (var i = 0; i < cases.length; i++) got.push(await seen(cases[i][0], cases[i][2])); eq('winners: ' + name, got, cases.map(function (c) { return c[1]; })); }
  await shows('a caption, a job or a reason in capitals is not shown as a second brother', [['Congratulations!\nAnn Example', ['Congratulations!', '*+Ann Example']], ['Ann Example\nService Chair', ['*+Ann Example', 'Service Chair']], ['Ann Example\nWon Kahoot', ['*+Ann Example', 'Won Kahoot']], ['Great Job\nAnn Example', ['Great Job', '*+Ann Example']]]);
  await shows('two brothers, however they are joined, also with one last name', [['Ann Example & Fay O\'Test', ['*+Ann Example', '*+Fay O\'Test']], ['Ann Example / Hal Example', ['*+Ann Example', '*Hal Example']], ['1. Ann Example\n2) Hal Example', ['*+Ann Example', '*Hal Example']], ['Ann Example, Cam Nophoto, and Hal Example', ['*+Ann Example', '*Cam Nophoto', '*Hal Example']]]);
  await shows('a name broken over two lines is one brother', [['Ann\nExample', ['*+Ann Example']], ['Ivy\nde la Test\nDrove', ['*Ivy de la Test', 'Drove']]]);
  await shows('a reason after a dash, a colon or in brackets', [['Ann Example - for the river cleanup', ['*+Ann Example', 'for the river cleanup']], ['Ann Example: ran the cleanup', ['*+Ann Example', 'ran the cleanup']], ['Ann Example (ran the cleanup)', ['*+Ann Example', '(ran the cleanup)']], ['Ann Example and Cam Nophoto - for driving', ['*+Ann Example', '*Cam Nophoto', 'for driving']]]);
  await shows('a line with more than names is shown whole, without a photo', [['Ann Example ran the cleanup', ['*Ann Example ran the cleanup']], ['Congrats to Ann Example!\nShe ran the cleanup', ['*Congrats to Ann Example!', 'She ran the cleanup']], ['Hal Example\nCam Nophoto nominated him', ['*Hal Example', 'Cam Nophoto nominated him']], ['Hal Example\nSubbed for Ann Example', ['*Hal Example', 'Subbed for Ann Example']]]);
  await shows('a curly apostrophe, an accent and Jr. are the same brother', [['Fay O\u2019Test', ['*+Fay O\u2019Test']], ["Fay O'Test Jr.", ["*+Fay O'Test Jr."]], ['Gus Jos\u00e9', ['*+Gus Jos\u00e9']]]);
  await shows('nobody we know: as it was written', [['Zed Unknown\nDrove all night', ['*Zed Unknown', 'Drove all night']], ['Zed Unknown\nYan Unknown', ['*Zed Unknown', '*Yan Unknown']], ['Congratulations!\nZed Unknown', ['*Congratulations!', '*Zed Unknown']], ['Ann & Cam', ['*Ann & Cam']], ['Example, Ann', ['*Example, Ann']], ['constructor', ['*constructor']]]);
  await shows('chairs', [['', ['*PR', '*Social'], 'PR\nSocial'], ['', ['*Community Service', 'Ran three events'], 'Community Service\nRan three events'], ['', ['*Tailgate and Social'], 'Tailgate and Social']]);
  eq('winners: the directory cannot be read: the words still show, and so do the dates', [await seen('Ann Example\nDrove all night', '', true), (await next(ACTIVE, Object.assign({}, MIN, { k2: week('2027-01-18', 'Ann Example').k1 }), false, 'throws')).shown], [['*Ann Example', 'Drove all night'], true]);
  h = await next(ACTIVE, { k1: { date: '2027-01-10', sections: { botw: 'Ann Example' } }, k2: { date: '2027-01-17', sections: { botw: 'TBD', cotw: 'N/A' } }, k3: { date: '2027-01-18', sections: { botw: '&', cotw: 'None this week' } } });
  eq('winners: "TBD", "N/A", "None" or a lone sign is nobody, so the chapter before still shows', [h.lines, h.weekDay], [['*+Ann Example'], 'From chapter on Sun Jan 10']);
  h = await next(ACTIVE, week('2027-01-17', '', 'Social'));
  eq('winners: a chair alone, and nobody is looked up', [h.won, h.asked.length], [[['Chair of the Week', 'Social', '']], 1]);
  h = await next(ACTIVE, week('2027-01-17', '<img src=x onerror=alert(1)>'));
  eq('winners: text stays text', [h.won[0][1], h.pics], ['<img src=x onerror=alert(1)>', []]);
  eq('winners: 13 days, not 14, never from the future, and nothing without a name', [(await next(ACTIVE, week('2027-01-07', 'Ann Example'))).week, (await next(ACTIVE, week('2027-01-06', 'Ann Example'))).week, (await next(ACTIVE, week('2027-01-24', 'Ann Example'))).week, (await next(ACTIVE, week('2027-01-17', ' \n', ''))).week], [true, false, false, false]);
  h = await next(ACTIVE, { k1: { date: '2027-01-10', sections: { botw: 'Old Winner' } }, k2: { date: '2027-01-17', sections: { botw: 'Ann Example' } }, k3: { date: '2027-01-19', sections: { service: 'An extra meeting' } } });
  eq('winners: the newest chapter that named one, also after a meeting that named nobody', h.won, [['Brother of the Week', 'Ann Example', '']]);
  h = await next(Object.assign({}, ACTIVE, { status: 'pnm' }), week('2027-01-17', 'Ann Example'));
  eq('winners: not for a pledge, and hidden when the minutes cannot be read', [h.week, h.asked, (await next(ACTIVE, week('2027-01-17', 'Ann Example'), true)).week], [false, [], false]);

  // The calendar card: the buttons add the calendar that is shown there.
  var BUILT_IN = /var CALENDAR = '([^']+)'/.exec(src('js/portal-links-core.js'))[1], c = await calendar({});
  eq('calendar: the built-in one, and the buttons add the same one', [c.shown, c.frame === BUILT_IN, BUILT_IN.indexOf('src=' + encodeURIComponent(c.id)) > 0, c.google, c.apple],
    [true, true, true, 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(c.id), 'webcal://calendar.google.com/calendar/ical/' + encodeURIComponent(c.id) + '/public/basic.ics']);
  eq('calendar: agenda view on a phone, the same buttons', [(await calendar({ phone: true })).frame, (await calendar({ phone: true })).google], [BUILT_IN + '&mode=AGENDA', c.google]);
  c = await calendar({ saved: 'https://calendar.google.com/calendar/embed?src=other%40group.calendar.google.com' });
  eq('calendar: one saved on Portal Links moves the buttons with it', [c.frame, c.google], ['https://calendar.google.com/calendar/embed?src=other%40group.calendar.google.com', 'https://calendar.google.com/calendar/r?cid=other%40group.calendar.google.com']);
  eq('calendar: no buttons when its address names no calendar', (await calendar({ saved: 'https://calendar.google.com/calendar/u/0/r' })).shown, false);
  eq('calendar: Copy the address, and the address to copy by hand when the browser says no', [(await calendar({})).said, (await calendar({ refuse: true })).said, (await calendar({ old: true })).said].map(function (t) { return t.replace(/ical\/.*\/public/, 'ical/ID/public'); }),
    ['Copied. Paste it where the app asks for a web calendar.', 'https://calendar.google.com/calendar/ical/ID/public/basic.ics', 'https://calendar.google.com/calendar/ical/ID/public/basic.ics']);
  var card = src('index.html').slice(src('index.html').indexOf('calendar-card'), src('index.html').indexOf('calendar-embed'));
  eq('calendar: the buttons are closed until "Add to your calendar" is pressed',
    [/<h2>Chapter calendar<\/h2>[\s\S]*<details class="[^"]*" id="cal-add"><summary>Add to your calendar<\/summary>/.test(card), /<details[^>]*\bopen\b/.test(card), card.indexOf('cal-apple') < card.indexOf('</details>'), card.indexOf('card-note')], [true, false, true, -1]);
  c = await calendar({ noNext: true });
  eq('Home without the Coming up file: the officer buttons after it are still drawn, and the recount still runs', [c.officers, c.recounts], [1, 1]);
  eq('the daily recount for the public pages is the last thing Home does', [script.indexOf('updateSiteNumbers(profile)') > at, /next\.then\(function\(\) \{ return PortalOps\.updateSiteNumbers\(profile\); \}\)\.catch/.test(script)], [true, true]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
