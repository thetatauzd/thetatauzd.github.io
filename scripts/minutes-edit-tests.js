/**
 * The two minutes pages run for real (minutes-edit.html + js/minutes-edit.js, minutes.html + js/minutes.js) on the small
 * test DOM, with the real ops-core.js and minutes-core.js, a clock the test moves, and a database that can stall, fail,
 * or be changed by a second officer. Above all: nothing typed is lost or lands in other minutes, and nobody's save goes
 * over someone else's. Invented names and text. Never touches the live database.
 * Usage: node scripts/minutes-edit-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var CORE = src('js/ops-core.js'), MCORE = src('js/minutes-core.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function copy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 12) ok(); else setImmediate(go); })(); }); }

/** once, set-like writes and transactions as Firebase does them: a transaction asks with null first, then again with what is really there. */
function makeDb(world) {
  var store = copy(world), n = 0, waiting = [], db = { stalled: false, fails: false };
  function parts(p) { return String(p).split('/').filter(Boolean); }
  function strip(v) {   // no null, no empty object or list
    if (v === undefined) throw new Error('undefined in a write (Firebase refuses it)');
    if (v === null || typeof v !== 'object') return v;
    var out = Array.isArray(v) ? [] : {}, any = false;
    Object.keys(v).forEach(function (k) { var c = strip(v[k]); if (c !== null) { out[k] = c; any = true; } });
    return any ? out : null;
  }
  db.get = function (p) { var o = store; parts(p).forEach(function (k) { o = o && typeof o === 'object' ? o[k] : undefined; }); return copy(o); };
  db.put = function (p, v) { var ps = parts(p), last = ps.pop(), o = store; ps.forEach(function (k) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }); v = strip(copy(v)); if (v === null) delete o[last]; else o[last] = v; };
  function when(run) { return new Promise(function (ok) { if (db.stalled) waiting.push(ok); else ok(); }).then(function () { if (db.fails) throw new Error('PERMISSION_DENIED: Permission denied'); return run(); }); }
  db.resume = function () { db.stalled = false; waiting.splice(0).forEach(function (f) { f(); }); };
  db.ref = function (p) {
    return {
      once: function () { return when(function () { var v = db.get(p); return { val: function () { return v; } }; }); },
      push: function () { return { key: 'new' + (++n) }; },
      update: function (u) { return when(function () { Object.keys(u).forEach(function (k) { db.put((p || '') + '/' + k, u[k]); }); }); },
      transaction: function (f) { return when(function () { var real = db.get(p), v = f(null); if (v !== undefined && real !== null) v = f(real); if (v !== undefined) db.put(p, v); return { committed: v !== undefined }; }); }
    };
  };
  return db;
}

var NOW = '2027-01-25T15:00:00Z';
/** Loads a page. opts: page, world, storage (what the device kept), search, hash. */
function load(opts) {
  var html = src(opts.page + '.html'), doc = { listeners: {}, readyState: 'complete', visibilityState: 'visible' }, root = new DOM.El(doc, 'html', {}), timers = [], clock = 0, storage = opts.storage || {}, db = makeDb(opts.world);
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  doc.addEventListener = function (t, f) { (doc.listeners[t] = doc.listeners[t] || []).push(f); };
  var pg = { db: db, storage: storage, asked: [], answer: true, failed: 0, log: [], me: { uid: 'SC', name: 'Sam Scribe' } };
  var ls = { getItem: function (k) { return k in storage ? storage[k] : null; }, setItem: function (k, v) { storage[k] = String(v); }, removeItem: function (k) { delete storage[k]; }, key: function (i) { return Object.keys(storage)[i]; } };
  Object.defineProperty(ls, 'length', { get: function () { return Object.keys(storage).length; } });
  var box = { console: console, document: doc, localStorage: ls, URLSearchParams: URLSearchParams, navigator: {}, location: { origin: 'https://thetatauzd.org', search: opts.search || '', hash: opts.hash || '' },
    confirm: function (m) { pg.asked.push(m); return typeof pg.answer === 'function' ? pg.answer(m) : pg.answer; }, addEventListener: function (t, f) { doc.addEventListener('window:' + t, f); },
    setTimeout: function (f, ms) { timers.push({ f: f, at: clock + (ms || 0) }); return timers[timers.length - 1]; }, clearTimeout: function (t) { timers = timers.filter(function (x) { return x !== t; }); } };
  box.window = box; vm.createContext(box);
  vm.runInContext('(function(){var R=Date,t=R.parse("' + NOW + '");function D(a,b,c,d,e,f){var n=arguments.length;return n===0?new R(t+=1000):n===1?new R(a):new R(a,b,c,d||0,e||0,f||0)}D.prototype=R.prototype;D.parse=R.parse;D.UTC=R.UTC;D.now=function(){return t+=1000};Date=D})()', box);
  vm.runInContext(CORE, box, { filename: 'ops-core.js' }); vm.runInContext(MCORE, box, { filename: 'minutes-core.js' });
  box.PortalAuth = { requirePerm: function () { return Promise.resolve(pg.me); }, requireAuth: function () { return Promise.resolve(pg.me); }, initNav: function () {}, canReadMinutes: function () { return true; }, loadFailed: function (e) { pg.failed++; pg.error = e; } };
  box.PortalOps = { db: db, hasPerm: function () { return false; }, currentTerm: function () { return 'S27'; }, loadSettings: function () { return Promise.resolve(opts.world.settings || {}); },
    termSettings: function (s, t, rec) { return box.OpsCore.termSettings(s, t, rec && rec.policy); }, loadDirectory: function () { return Promise.resolve(copy(opts.world.directory) || {}); }, logChange: function (t, type, k, text) { pg.log.push(text); } };
  vm.runInContext(src('js/' + opts.page + '.js'), box, { filename: opts.page + '.js' });
  pg.$ = doc.getElementById; pg.all = function (sel) { return DOM.queryAll(root, sel); };
  pg.text = function (id) { return pg.$(id).textContent; }; pg.hidden = function (id) { return pg.$(id).classList.contains('hidden'); };
  pg.locked = function () { return !!pg.$('me-form').disabled; };
  /** Types as a person can: not into a locked form. */
  pg.type = function (el, v) { el = typeof el === 'string' ? pg.$(el) : el; if (pg.locked()) return false; el.value = v; el.fire('input'); return true; };
  pg.pick = function (k) { pg.$('me-event').value = k; pg.$('me-event').fire('input'); pg.$('me-event').fire('change'); return settle(); };
  pg.click = function (id) { var b = pg.$(id); if (!b.disabled && !(pg.locked() && pg.$('me-form').contains(b))) b.fire('click'); return settle(); };
  pg.open = function (k) { var b = pg.all('.me-open').filter(function (x) { return x.getAttribute('data-id') === k; })[0]; if (!b.disabled) b.fire('click'); return settle(); };
  pg.wait = function (ms) { clock += ms; var due = timers.filter(function (t) { return t.at <= clock; }); timers = timers.filter(function (t) { return t.at > clock; }); due.forEach(function (t) { t.f(); }); return settle(); };
  pg.unsaved = function () { var stop = false; (doc.listeners['window:beforeunload'] || []).forEach(function (f) { f({ preventDefault: function () { stop = true; } }); }); return stop; };
  pg.leaveApp = function () { doc.visibilityState = 'hidden'; (doc.listeners.visibilitychange || []).forEach(function (f) { f(); }); return settle(); };
  return settle().then(function () { if (pg.failed) throw pg.error; return pg; });
}
function world() {
  return { settings: { currentTerm: 'S27' }, directory: { A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Example', status: 'active' }, D: { name: 'Dee Example', status: 'active' }, P: { name: 'Pat Pledge', status: 'pnm' } },
    events: { S27: { e1: { title: 'Chapter 1', date: '2027-01-17', time: '19:00', type: 'chapter' }, e2: { title: 'Chapter 2', date: '2027-01-24', type: 'chapter' }, e3: { title: 'Chapter 3', date: '2027-01-31', time: '19:00', type: 'chapter' } } },
    attendance: { S27: { e1: { A: { present: true }, B: { present: true }, D: { present: false }, P: { present: true } } } },
    minutes: { S27: { live1: { title: 'Live one', date: '2027-01-10', place: 'Room 1', publishedAt: '2027-01-11T15:00:00Z', publishedBy: 'SC', publishedByName: 'Sam Scribe', sections: { regent: 'As published' } } } },
    minutesDrafts: { S27: { a: { title: 'Draft A', date: '2027-01-12', updatedAt: '2027-01-12T10:00:00Z', sections: { regent: 'text of A' } }, b: { title: 'Draft B', date: '2027-01-13', updatedAt: '2027-01-13T10:00:00Z', sections: { regent: 'text of B' } } } } };
}
function editor(o) { return load(Object.assign({ page: 'minutes-edit', world: world() }, o)); }
var DA = 'minutesDrafts/S27/a', DB = 'minutesDrafts/S27/b', L1 = 'minutes/S27/live1', DL = 'minutesDrafts/S27/live1';

(async function () {
  var p, q, k;

  // ── The usual way through ──
  p = await editor();
  eq('the list: drafts and published, newest first', p.all('.stack-row-title').map(function (x) { return x.textContent; }), ['Draft B', 'Draft A', 'Live one']);
  await p.click('btn-new'); await p.pick('e1');
  eq('a chapter fills in title, date, start and the actives present', ['title', 'date', 'start', 'present', 'active'].map(function (x) { return p.$('me-' + x).value; }), ['Chapter 1', '2027-01-17', '19:00', 2, 3]);
  eq('a chapter still to come is not offered', p.$('me-event').textContent.indexOf('Chapter 3'), -1);
  p.type('s-regent', 'Hello'); eq('it says so while it is not saved', [p.text('me-status'), p.unsaved()], ['Not saved yet.', true]);
  await p.wait(2000); k = 'new1';
  eq('it saves itself after two seconds', [p.db.get('minutesDrafts/S27/' + k).sections, p.unsaved(), Object.keys(p.storage)], [{ regent: 'Hello' }, false, []]); has('and says when', p.text('me-status'), /^Draft saved at /);
  p.answer = false; await p.click('btn-publish'); eq('Cancel publishes nothing', [p.db.get('minutes/S27/' + k), p.locked()], [null, false]);
  p.answer = true; await p.click('btn-publish');
  eq('Publish moves it and removes the draft', [p.db.get('minutes/S27/' + k).title, p.db.get('minutesDrafts/S27/' + k), p.log], ['Chapter 1', null, ['Published the minutes of 2027-01-17']]);
  p.type('me-place', 'Room 9'); await p.click('btn-publish');
  has('a correction asks what changed', p.text('me-bad'), /Say what changed/); eq('and does not go out without it', p.db.get('minutes/S27/' + k).place, undefined);
  p.type('me-why', 'Added the room'); eq('the list of what is missing follows along', p.hidden('me-bad'), true);
  await p.click('btn-publish'); eq('then it does, first publisher and time kept', [p.db.get('minutes/S27/' + k).place, p.db.get('minutes/S27/' + k).correctedNote, p.db.get('minutes/S27/' + k).publishedByName], ['Room 9', 'Added the room', 'Sam Scribe']);

  // ── 1. Opening another one on a slow connection ──
  p = await editor(); await p.open('a'); p.db.stalled = true; await p.open('b');
  eq('while another one opens the form is locked', [p.type('s-regent', 'typed for A'), p.locked()], [false, true]);
  await p.wait(9000); has('and after a while it says why', p.text('me-status'), /No answer yet/);
  p.db.resume(); await settle(); await p.wait(3000);
  eq('B opens; A and B keep their own text', [p.$('me-title').value, p.db.get(DA).sections.regent, p.db.get(DB).sections.regent, p.locked()], ['Draft B', 'text of A', 'text of B', false]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'more of A'); await p.open('b');
  eq('what was just typed in A is saved in A before B opens', [p.db.get(DA).sections.regent, p.$('s-regent').value, p.db.get(DB).sections.regent], ['more of A', 'text of B', 'text of B']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'more of A'); p.db.stalled = true; await p.wait(2000); await p.open('b');
  eq('nothing can be typed while A is still saving', p.type('s-regent', 'late'), false); p.db.resume(); await settle();
  eq('then A is saved and B is open', [p.db.get(DA).sections.regent, p.$('me-title').value], ['more of A', 'Draft B']);

  // ── 2. Someone else changed the draft ──
  p = await editor(); await p.open('a'); p.db.put(DA, { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' }); p.type('me-place', 'Mine'); await p.wait(2000);
  has('a save never goes over theirs', p.text('me-status'), /Someone else changed/); eq('theirs is kept, mine stays on screen', [p.db.get(DA).title, p.$('me-place').value, p.$('btn-publish').disabled, p.text('btn-discard')], ['Theirs', 'Mine', true, 'Open the newer version']);
  p.type('me-place', 'Mine 2'); has('typing on does not hide it', p.text('me-status'), /Someone else changed/);
  p.answer = false; await p.click('btn-discard'); eq('No: still mine on screen', [p.$('me-place').value, p.db.get(DA).title], ['Mine 2', 'Theirs']);
  p.answer = true; await p.click('btn-discard'); eq('Yes: theirs opens, nothing is deleted', [p.$('me-title').value, p.db.get(DA).title, p.text('btn-discard'), Object.keys(p.storage)], ['Theirs', 'Theirs', 'Delete draft', []]);
  p.type('me-place', 'Now fine'); await p.wait(2000); eq('and it saves again', p.db.get(DA).place, 'Now fine');
  p = await editor(); await p.open('a'); p.db.put(DA + '/updatedAt', '2027-01-25T10:00:00Z'); await p.click('btn-discard');
  eq('Delete draft does not delete what someone else saved since', [p.db.get(DA).title, p.text('btn-discard')], ['Draft A', 'Open the newer version']);
  p = await editor(); await p.open('a'); await p.click('btn-discard'); eq('Delete draft deletes my own', [p.db.get(DA), p.hidden('editor'), p.text('me-list-status')], [null, true, 'Draft deleted.']);
  p = await editor(); await p.open('a'); p.db.put(DA, null); p.type('me-place', 'x'); await p.wait(2000); eq('a draft someone deleted does not come back by itself', p.db.get(DA), null);
  await p.click('btn-discard'); has('and says it is gone', p.text('me-list-status'), /not there any more/); eq('with the form closed', p.hidden('editor'), true);
  // both saved in the same moment: the check passed, the database settles it
  p = await editor(); await p.open('a'); p.type('me-place', 'Mine'); q = p.db.ref; p.db.ref = function (x) { var r = q(x), t = r.transaction; r.transaction = function (f) { p.db.put(DA, { title: 'Theirs', updatedAt: 'later' }); return t(f); }; return r; };
  await p.wait(2000); eq('a tie goes to whoever was first', p.db.get(DA), { title: 'Theirs', updatedAt: 'later' });

  // ── 3. Someone else published a correction ──
  p = await editor(); await p.open('live1'); p.db.put(L1 + '/correctedAt', '2027-01-25T10:00:00Z'); p.db.put(L1 + '/place', 'Their room'); p.type('s-regent', 'My fix'); p.$('me-why').value = 'mine'; await p.click('btn-publish');
  eq('a second correction does not erase the first', [p.db.get(L1).place, p.db.get(L1).sections.regent, p.db.get(DL)], ['Their room', 'As published', null]); has('and says so', p.text('me-status'), /Someone else changed/);
  await p.click('btn-discard'); eq('their version opens', p.$('me-place').value, 'Their room');
  p = await editor(); p.me.uid = 'ZZ'; await p.open('live1'); p.type('me-place', 'Room 2'); p.type('me-why', 'Moved'); await p.click('btn-publish'); eq('a correction keeps who published it and when', ['publishedBy', 'publishedAt', 'correctedBy', 'place'].map(function (x) { return p.db.get(L1)[x]; }), ['SC', '2027-01-11T15:00:00Z', 'ZZ', 'Room 2']);
  p = await editor(); await p.open('live1'); p.type('me-place', 'Room 2'); await p.wait(2000); eq('an edit of published minutes is a draft', [p.db.get(L1).place, p.db.get(DL).place], ['Room 1', 'Room 2']);
  await p.click('btn-discard'); eq('Drop my changes: the published one is back', [p.db.get(DL), p.$('me-place').value, p.text('me-status'), p.hidden('btn-discard')], [null, 'Room 1', 'Changes dropped.', true]);

  // ── 4. While it publishes ──
  p = await editor(); await p.open('a'); p.db.stalled = true; await p.click('btn-publish');
  eq('nothing can be typed, opened or started', [p.type('s-regent', 'late'), p.$('btn-new').disabled, p.all('.me-open').every(function (b) { return b.disabled; }), p.unsaved()], [false, true, true, true]);
  p.db.resume(); await settle(); eq('then all of it works again', [p.locked(), p.$('btn-new').disabled, p.db.get('minutes/S27/a').title, p.text('me-status')], [false, false, 'Draft A', 'Published. Every brother can read it now.']);
  await p.click('btn-new'); eq('new minutes start empty', [p.$('me-title').value, p.$('s-regent').value], ['', '']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'last words'); p.db.fails = true; await p.click('btn-publish');
  eq('a publish that fails keeps the text', [p.$('s-regent').value, p.db.get('minutes/S27/a'), p.unsaved(), p.locked()], ['last words', null, true, false]); has('and says so', p.text('me-status'), /did not save/);
  p.db.fails = false; await p.click('btn-publish'); eq('and works the second time', p.db.get('minutes/S27/a').sections.regent, 'last words');

  // ── 5. No signal, or the page is closed ──
  p = await editor(); await p.open('a'); p.db.stalled = true; p.type('s-regent', 'typed offline'); await p.wait(2000);
  eq('it never says saved while it is not', [p.text('me-status'), p.unsaved()], ['Not saved yet.', true]); await p.wait(8000); has('after a while it says to stay', p.text('me-status'), /keep this page open/);
  q = await editor({ storage: p.storage }); has('the next visit offers what the device kept', q.asked[0], /not saved: "Draft A"/); eq('opens it and saves it', [q.$('s-regent').value, q.db.get(DA).sections.regent, Object.keys(q.storage)], ['typed offline', 'typed offline', []]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'old copy'); var w = world(); w.minutesDrafts.S27.a = { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' };
  q = await editor({ storage: p.storage, world: w }); eq('a kept copy never goes over a newer draft', [q.db.get(DA).title, q.$('s-regent').value, q.text('btn-discard')], ['Theirs', 'old copy', 'Open the newer version']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'arrived'); w = world(); w.minutesDrafts.S27.a = Object.assign(JSON.parse(Object.values(p.storage)[0]).m, { updatedAt: '2027-01-25T10:00:00Z' });
  q = await editor({ storage: p.storage, world: w }); eq('one that did arrive is forgotten without asking', [q.asked, Object.keys(q.storage)], [[], []]);
  q = await editor({ storage: { 'minutes:SC:S27:x': 'null', 'minutes:OTHER:S27:y': '{"m":{"title":"Not mine"}}' } }); eq('junk and another person\'s copy are left out', [q.asked.length, q.hidden('page-body')], [0, false]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'phone goes in the pocket'); await p.leaveApp(); eq('leaving the app saves at once', p.db.get(DA).sections.regent, 'phone goes in the pocket');
  p = await editor(); await p.open('a'); p.type('s-regent', 'one'); p.db.stalled = true; await p.wait(2000); p.type('s-regent', 'one two'); p.db.resume(); await settle();
  eq('typed during a save: not called saved, still kept', [p.text('me-status'), p.db.get(DA).sections.regent, Object.keys(p.storage).length], ['Not saved yet.', 'one', 1]); await p.wait(2000); eq('and saved next', [p.db.get(DA).sections.regent, Object.keys(p.storage).length], ['one two', 0]);

  // ── 6. Picking another chapter ──
  p = await editor(); await p.click('btn-new'); await p.pick('e1'); await p.pick('e2');
  eq('nothing of the first one stays', ['title', 'date', 'start', 'present', 'active'].map(function (x) { return p.$('me-' + x).value; }), ['Chapter 2', '2027-01-24', '', '', '']); has('and it says there was no roll call', p.text('me-quorum'), /No roll call/);
  p = await editor(); await p.click('btn-new'); p.type('me-present', '40'); p.type('me-start', '18:30'); await p.pick('e2'); eq('what was typed before any was picked stays', [p.$('me-present').value, p.$('me-start').value], ['40', '18:30']);
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; await p.pick('e1'); p.type('s-regent', 'Hello'); await p.click('btn-publish'); p.db.resume(); await settle(); eq('Publish waits for the roll call', p.db.get('minutes/S27/new1').present, 2);
  p = await editor(); await p.click('btn-new'); await p.click('btn-publish'); has('empty minutes do not go out', p.text('me-bad'), /nothing in it yet/);
  w = world(); w.minutes.S27.live1.eventId = 'e1'; p = await editor({ world: w }); await p.click('btn-new'); await p.pick('e1'); has('a chapter that already has minutes is pointed out', p.text('me-warn'), /already has minutes for this chapter/);

  // ── The page brothers read ──
  w = world(); w.minutes.S27.live1.correctedAt = '2027-01-25T01:30:00Z'; w.minutes.S27.live1.present = 60; w.minutes.S27.live1.active = 90; w.terms = { S27: { label: 'Spring 2027' } };
  p = await load({ page: 'minutes', world: w }); has('8:30 PM on Jan 24 is Jan 24, not the 25th', p.text('mn-list'), /Corrected Jan 24/); has('60 of 90 is two thirds', p.text('mn-list'), /Quorum for business and for membership votes/);
  w.terms.S27.policy = { policy: { quorum: { business: 0.7, membership: 0.9 } } }; p = await load({ page: 'minutes', world: w }); has('a term keeps its own quorum numbers', p.text('mn-list'), /No quorum/);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
