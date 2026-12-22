/**
 * The two minutes pages run for real (minutes-edit.html + js/minutes-edit.js, minutes.html + js/minutes.js) on the small
 * test DOM, with the real ops-core.js and minutes-core.js, a clock the test moves, and a database that can stall, fail,
 * or be changed by a second officer. Above all: nothing typed is lost or lands in other minutes, and nobody's save goes
 * over someone else's. Invented names and text. Never touches the live database.
 * Usage: node scripts/minutes-edit-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js'), makeDb = require('./lib/memory-db.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var CORE = src('js/ops-core.js'), MCORE = src('js/minutes-core.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
var copy = makeDb.copy;
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 12) ok(); else setImmediate(go); })(); }); }

var NOW = '2027-01-25T15:00:00Z';
/** Loads a page. opts: page, world, storage (what the device kept), full (no room for more there), search, hash. */
function load(opts) {
  var html = src(opts.page + '.html'), doc = { listeners: {}, readyState: 'complete', visibilityState: 'visible' }, root = new DOM.El(doc, 'html', {}), timers = [], clock = 0, storage = opts.storage || {}, db = makeDb(opts.world);
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  doc.addEventListener = function (t, f) { (doc.listeners[t] = doc.listeners[t] || []).push(f); };
  var pg = { db: db, storage: storage, asked: [], answer: true, failed: 0, log: [], me: { uid: 'SC', name: 'Sam Scribe' } };
  var ls = { getItem: function (k) { return k in storage ? storage[k] : null; }, setItem: function (k, v) { if (opts.full) throw new Error('QuotaExceededError'); storage[k] = String(v); }, removeItem: function (k) { delete storage[k]; }, key: function (i) { return Object.keys(storage)[i]; } };
  Object.defineProperty(ls, 'length', { get: function () { return Object.keys(storage).length; } });
  var box = { console: console, document: doc, localStorage: ls, URLSearchParams: URLSearchParams, navigator: {}, location: { origin: 'https://thetatauzd.org', search: opts.search || '', hash: opts.hash || '' },
    confirm: function (m) { pg.asked.push(m); return typeof pg.answer === 'function' ? pg.answer(m) : pg.answer; }, addEventListener: function (t, f) { doc.addEventListener('window:' + t, f); },
    setTimeout: function (f, ms) { if (!ms) { setImmediate(f); return null; } timers.push({ f: f, at: clock + (ms || 0) }); return timers[timers.length - 1]; }, clearTimeout: function (t) { timers = timers.filter(function (x) { return x !== t; }); } };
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

  // the draft went (published or deleted by someone else) between the check and the write: it stays gone
  p = await editor(); await p.open('a'); p.type('me-place', 'Mine'); q = p.db.ref; p.db.ref = function (x) { var r = q(x), t = r.transaction; r.transaction = function (f) { p.db.put(DA, null); p.db.put('minutes/S27/a', { title: 'Draft A', date: '2027-01-12', publishedAt: '2027-01-25T16:00:00Z', publishedBy: 'B2', sections: { regent: 'fixed by B' } }); return t(f); }; return r; };
  await p.wait(2000); p.db.ref = q; eq('a save that crosses their Publish does not bring the draft back', [p.db.get(DA), p.text('btn-discard')], [null, 'Open the newer version']); has('and says so', p.text('me-status'), /Someone else changed/);
  await p.click('btn-discard'); eq('their text opens', p.$('s-regent').value, 'fixed by B');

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
  q = await editor({ storage: p.storage }); has('the next visit says what the device kept', q.text('me-list-status'), /not saved/); has('and marks it in the list', q.$('me-items').textContent, /Draft ADraft ?Not saved yet/);
  eq('without a question: a browser may answer that by itself', [q.asked, Object.keys(q.storage).length], [[], 1]);
  await q.open('a'); eq('Open shows it and saves it', [q.$('s-regent').value, q.db.get(DA).sections.regent, Object.keys(q.storage)], ['typed offline', 'typed offline', []]); eq('and the mark is gone', /Not saved yet/.test(q.$('me-items').textContent), false);
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; p.type('me-title', 'Never sent'); q = await editor({ storage: p.storage }); has('new minutes that never got out are in the list too', q.$('me-items').textContent, /Never sentNot saved yet/);
  await q.open('new1'); eq('and are saved once opened', [q.db.get('minutesDrafts/S27/new1').title, q.text('btn-discard')], ['Never sent', 'Delete draft']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'old copy'); var w = world(); w.minutesDrafts.S27.a = { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' };
  q = await editor({ storage: p.storage, world: w }); await q.open('a'); eq('a kept copy never goes over a newer draft', [q.db.get(DA).title, q.$('s-regent').value, q.text('btn-discard')], ['Theirs', 'old copy', 'Open the newer version']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'arrived'); w = world(); w.minutesDrafts.S27.a = Object.assign(JSON.parse(Object.values(p.storage)[0]).m, { updatedAt: '2027-01-25T10:00:00Z' });
  q = await editor({ storage: p.storage, world: w }); eq('one that did arrive is forgotten', [q.text('me-list-status'), Object.keys(q.storage)], ['', []]);
  q = await editor({ storage: { 'minutes:SC:S27:x:t': 'null', 'minutes:SC:S27:z:t': '{', 'minutes:OTHER:S27:y:t': '{"m":{"title":"Not mine"}}' } }); eq('junk and another person\'s copy are left out', [q.text('me-list-status'), /Not mine/.test(q.$('me-items').textContent), q.hidden('page-body'), Object.keys(q.storage)], ['', false, false, ['minutes:OTHER:S27:y:t']]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'phone goes in the pocket'); await p.leaveApp(); eq('leaving the app saves at once', p.db.get(DA).sections.regent, 'phone goes in the pocket');
  p = await editor(); await p.open('a'); p.type('s-regent', 'one'); p.db.stalled = true; await p.wait(2000); p.type('s-regent', 'one two'); p.db.resume(); await settle();
  eq('typed during a save: not called saved, still kept', [p.text('me-status'), p.db.get(DA).sections.regent, Object.keys(p.storage).length], ['Not saved yet.', 'one', 1]); await p.wait(2000); eq('and saved next', [p.db.get(DA).sections.regent, Object.keys(p.storage).length], ['one two', 0]);

  // The save arrived, its answer did not (a phone goes to sleep, the connection drops)
  p = await editor(); await p.open('a'); p.db.loseAnswer = true; p.type('s-regent', 'first'); await p.wait(2000); eq('an answer that never came: not called saved', [p.db.get(DA).sections.regent, p.unsaved()], ['first', true]);
  p.type('s-regent', 'first and more'); await p.wait(2000); eq('my own save is not called someone else\'s', [p.db.get(DA).sections.regent, p.$('btn-publish').disabled, p.unsaved()], ['first and more', false, false]);
  p = await editor(); await p.open('a'); p.db.stalled = true; p.type('s-regent', 'one'); await p.wait(2000); p.type('s-regent', 'one two'); await p.wait(2000); p.db.loseAnswer = function (kind) { return kind === 'transaction'; }; p.db.resume(); await settle(); await p.wait(2000); eq('nor by a save that waited for it', [p.db.get(DA).sections.regent, p.$('btn-publish').disabled], ['one two', false]);
  p = await editor(); await p.open('a'); p.db.loseAnswer = true; p.type('s-regent', 'first'); await p.wait(2000); await p.click('btn-publish'); eq('nor when Publish comes next', p.db.get('minutes/S27/a').sections.regent, 'first');
  p = await editor(); await p.open('a'); p.db.loseAnswer = true; p.type('s-regent', 'first'); await p.wait(2000); p.db.put(DA, { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' }); p.type('me-place', 'x'); await p.wait(2000); eq('but theirs after that still is', [p.db.get(DA).title, p.text('btn-discard')], ['Theirs', 'Open the newer version']);
  p = await editor(); await p.open('a'); p.db.loseAnswer = true; await p.click('btn-discard'); has('Delete draft without an answer says so', p.text('me-status'), /Could not delete/); await p.click('btn-discard'); eq('and works when pressed again', [p.db.get(DA), p.text('me-list-status')], [null, 'Draft deleted.']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'one'); p.db.stalled = true; await p.wait(2000); p.type('s-regent', 'one two'); p.db.resume(); await settle();
  q = await editor({ storage: p.storage, world: p.db.get('') }); await q.open('a'); eq('closed right after a save: the copy knows about that save', [q.db.get(DA).sections.regent, q.text('btn-discard')], ['one two', 'Delete draft']);
  p = await editor(); await p.open('a'); p.type('s-regent', 'one'); p.db.loseAnswer = true; p.db.stalled = function (kind) { return kind === 'transaction'; }; await p.wait(2000); p.type('s-regent', 'one two'); var kept = copy(p.storage); p.db.resume(); await settle();
  q = await editor({ storage: kept, world: p.db.get('') }); await q.open('a'); eq('closed before the answer: the copy knows that too', [q.db.get(DA).sections.regent, q.text('btn-discard')], ['one two', 'Delete draft']);
  p = await editor(); await p.open('a'); p.db.fails = true; await p.click('btn-discard'); p.db.fails = false; p.type('s-regent', 'kept after all'); await p.wait(2000); eq('a delete that failed does not stop the saving', p.db.get(DA).sections.regent, 'kept after all');
  p = await editor(); await p.open('a'); p.type('s-regent', 'one'); p.db.stalled = true; await p.wait(2000); p.type('s-regent', 'two'); await p.wait(2000); await p.click('btn-discard'); p.db.resume(); await settle(); await p.wait(3000); eq('Delete draft while two saves are on the way deletes it', [p.db.get(DA), p.text('me-list-status'), Object.keys(p.storage)], [null, 'Draft deleted.', []]);
  // One person, two tabs: one tab's save does not take the other's kept text
  p = await editor(); await p.open('a'); q = await editor({ storage: p.storage }); await q.open('a'); q.db.put(DA + '/updatedAt', '2027-01-25T10:00:00Z'); q.type('s-regent', 'text of tab 2'); await q.wait(2000); p.type('s-regent', 'tab 1 goes on'); await p.wait(2000);
  eq('each tab keeps its own copy', Object.values(p.storage).map(function (x) { return JSON.parse(x).m.sections.regent; }), ['text of tab 2']);

  p = await editor(); await p.open('live1'); p.type('me-place', 'tab 2'); await p.wait(2000); k = p.storage; k['minutes:SC:S27:live1:other'] = JSON.stringify({ m: { title: 'Live one', sections: { regent: 'text of tab 1' } }, at: 1, seen: '2027-01-11T15:00:00Z' }); await p.click('btn-discard');
  eq('Drop my changes shows the published ones, not what another tab kept', [p.$('s-regent').value, p.$('me-place').value, p.db.get(DL), Object.keys(k)], ['As published', 'Room 1', null, ['minutes:SC:S27:live1:other']]); has('which stays marked', p.$('me-items').textContent, /Live onePublished ?Not saved yet/);
  p = await editor(); await p.open('a'); k = p.storage; k['minutes:SC:S27:a:other'] = JSON.stringify({ m: { title: 'Draft A', sections: { regent: 'text of tab 1' } }, at: 1 }); p.db.put(DA, { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' }); p.type('me-place', 'x'); await p.wait(2000); await p.click('btn-discard');
  eq('nor does Open the newer version', [p.$('me-title').value, Object.keys(k)], ['Theirs', ['minutes:SC:S27:a:other']]);
  p = await editor(); await p.open('a'); p.db.stalled = true; p.type('s-regent', 'one'); q = await editor({ storage: p.storage }); await q.open('a'); eq('a copy that is opened becomes this tab\'s own', Object.keys(p.storage), []);
  p.type('s-regent', 'one two three'); q.type('me-place', 'tab 2 goes on'); await q.wait(2000); eq('so its save leaves what the first tab types after that', Object.values(p.storage).map(function (x) { return JSON.parse(x).m.sections.regent; }), ['one two three']);

  p = await editor(); await p.open('a'); p.db.stalled = true; p.type('s-regent', 'only copy'); q = await editor({ storage: p.storage, full: true }); q.db.fails = function (kind) { return kind === 'transaction'; }; await q.open('a'); eq('a full device: the copy stays until the text is saved', [q.$('s-regent').value, Object.keys(p.storage).length], ['only copy', 1]);

  // ── Publish on a bad connection ──
  function held(kind, path) { return kind !== 'once' && /^minutes\//.test(path) || kind === 'update'; }
  p = await editor(); await p.open('a'); p.type('s-regent', 'text of mine'); p.db.stalled = held; await p.click('btn-publish'); eq('it says that it is still publishing', p.text('me-status'), 'Publishing…'); p.db.put(DA, { title: 'Draft A', date: '2027-01-12', updatedAt: '2027-01-25T16:00:00Z', sections: { regent: 'text of B' } }); p.db.resume(); await settle();
  eq('a late Publish leaves the draft someone saved since', p.db.get(DA) && p.db.get(DA).sections.regent, 'text of B'); eq('and is a Publish all the same', [p.db.get('minutes/S27/a').sections.regent, p.text('me-status'), p.text('btn-publish'), p.$('btn-publish').disabled], ['text of mine', 'Published. Every brother can read it now.', 'Publish the changes', false]);
  p.type('me-place', 'x'); await p.wait(2000); eq('and my next change does not go over it', p.db.get(DA).sections.regent, 'text of B');
  p = await editor(); await p.open('a'); p.type('s-regent', 'text of mine'); p.db.stalled = held; await p.click('btn-publish'); p.db.put(DA, null); p.db.put('minutes/S27/a', { title: 'Draft A', date: '2027-01-12', publishedAt: '2027-01-25T16:00:00Z', publishedBy: 'B2', sections: { regent: 'fixed by B' } }); p.db.resume(); await settle();
  eq('nor does it go over what someone published since', [p.db.get('minutes/S27/a').sections.regent, p.db.get('minutes/S27/a').publishedBy], ['fixed by B', 'B2']); has('and says so', p.text('me-status'), /Someone else changed/);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; await p.click('btn-publish');
  eq('a Publish whose answer was lost looks for itself: they are out, with no draft left', [p.db.get('minutes/S27/a').title, p.db.get(DA), p.text('me-status'), p.log.length], ['Draft A', null, 'Published. Every brother can read it now.', 1]);
  p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; p.type('me-place', 'Room 2'); p.type('me-why', 'Moved'); await p.click('btn-publish'); eq('a correction too', [p.db.get('minutes/S27/a').place, p.db.get(DA), p.text('me-status'), p.log.length], ['Room 2', null, 'Changes published.', 2]);
  p = await editor(); await p.open('a'); p.db.fails = function (kind, path) { return kind === 'transaction' && /^minutes\//.test(path); }; await p.click('btn-publish'); has('one that did not arrive says so', p.text('me-status'), /Could not publish/); eq('and is not out', [p.db.get('minutes/S27/a'), p.text('btn-publish'), p.log], [null, 'Publish', []]);
  p.db.fails = false; await p.click('btn-publish'); eq('and works when pressed again', [p.db.get('minutes/S27/a').title, p.db.get(DA)], ['Draft A', null]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'text of mine'); p.db.loseAnswer = function (kind, path) { if (!/^minutes\//.test(path)) return false; p.db.put(DA, null); p.db.put('minutes/S27/a/correctedAt', '2027-01-25T17:00:00Z'); p.db.put('minutes/S27/a/sections/regent', 'fixed by B'); return true; }; await p.click('btn-publish');
  has('out, then corrected by someone before the answer came: that is what it says', p.text('me-status'), /Someone else changed/); eq('their text stays, and mine is still kept here', [p.db.get('minutes/S27/a').sections.regent, p.$('s-regent').value, p.unsaved(), Object.keys(p.storage).length], ['fixed by B', 'text of mine', true, 1]);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; await p.click('btn-publish'); p.type('me-place', 'Room 4'); await p.wait(2000);
  eq('typing on after that: it knows the minutes are out', [p.db.get(DA).place, p.text('btn-publish'), p.db.get('minutes/S27/a').place === undefined], ['Room 4', 'Publish the changes', true]);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return kind === 'transaction' && /^minutesDrafts/.test(path) && !!p.db.get('minutes/S27/a'); }; await p.click('btn-publish'); has('the minutes are out even if removing the draft got no answer', p.text('me-status'), /^Published/); p.type('me-place', 'Room 5'); await p.wait(2000); eq('and the next change is a draft', p.db.get(DA).place, 'Room 5');

  // ── Rows that are only half filled in ──
  p = await editor(); await p.open('a'); await p.click('btn-business'); p.type(p.all('.b-yes')[0], '45'); p.type(p.all('.b-no')[0], '3'); await p.click('btn-link'); p.type(p.all('.l-due')[0], '2027-02-01'); await p.wait(2000);
  eq('counts and a due date typed first are saved', [p.db.get(DA).business[0].yes, p.db.get(DA).business[0].no, p.db.get(DA).links[0].due], [45, 3, '2027-02-01']); await p.click('btn-publish'); eq('and Publish asks for the rest', [p.db.get('minutes/S27/a'), p.all('#me-bad li').length], [null, 3]);

  // ── 6. Picking another chapter ──
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; await p.pick('e1'); has('it says roll call is being read', p.text('me-quorum'), /Reading roll call/); p.type('me-present', '41'); p.type('me-active', '70'); p.db.resume(); await settle(); eq('a count typed meanwhile stays', [p.$('me-present').value, p.$('me-active').value], ['41', '70']);
  p = await editor(); await p.click('btn-new'); await p.pick('e1'); await p.pick('e2');
  eq('nothing of the first one stays', ['title', 'date', 'start', 'present', 'active'].map(function (x) { return p.$('me-' + x).value; }), ['Chapter 2', '2027-01-24', '', '', '']); has('and it says there was no roll call', p.text('me-quorum'), /No roll call/);
  p = await editor(); await p.click('btn-new'); p.type('me-present', '40'); p.type('me-start', '18:30'); await p.pick('e2'); eq('what was typed before any was picked stays', [p.$('me-present').value, p.$('me-start').value], ['40', '18:30']);
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; await p.pick('e1'); p.type('s-regent', 'Hello'); await p.click('btn-publish'); p.db.resume(); await settle(); eq('Publish waits for the roll call', p.db.get('minutes/S27/new1').present, 2);
  p = await editor(); await p.click('btn-new'); await p.click('btn-publish'); has('empty minutes do not go out', p.text('me-bad'), /nothing in it yet/);
  w = world(); w.minutes.S27.live1.eventId = 'e1'; p = await editor({ world: w }); await p.click('btn-new'); await p.pick('e1'); has('a chapter that already has minutes is pointed out', p.text('me-warn'), /already has minutes for this chapter/);

  // ── The page brothers read ──
  w = world(); w.settings.currentTerm = 'S27'; w.terms = { S26: {}, F26: { label: 'Fall 2026' }, S27: { label: 'Spring 2027' } }; w.minutes.F26 = { d: { title: 'December chapter', date: '2026-12-06', publishedAt: '2026-12-07T15:00:00Z' } };
  p = await load({ page: 'minutes', world: w, search: '?term=F26', hash: '#m-d' }); has('the first minutes, from before the S27 start, stay on the site', p.text('mn-list'), /December chapter/); eq('and in the picker', p.all('#mn-pick option').map(function (o) { return o.getAttribute('value'); }), ['S27', 'F26']);
  w = world(); w.minutes.S27.live1.correctedAt = '2027-01-25T01:30:00Z'; w.minutes.S27.live1.present = 60; w.minutes.S27.live1.active = 90; w.terms = { S27: { label: 'Spring 2027' } };
  p = await load({ page: 'minutes', world: w }); has('8:30 PM on Jan 24 is Jan 24, not the 25th', p.text('mn-list'), /Corrected Jan 24/); has('60 of 90 is two thirds', p.text('mn-list'), /Quorum for business and for membership votes/);
  w.terms.S27.policy = { policy: { quorum: { business: 0.7, membership: 0.9 } } }; p = await load({ page: 'minutes', world: w }); has('a term keeps its own quorum numbers', p.text('mn-list'), /No quorum/);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
