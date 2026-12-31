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
var CORE = src('js/ops-core.js'), MCORE = src('js/minutes-core.js'), ICORE = src('js/minutes-import.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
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
  vm.runInContext(CORE, box, { filename: 'ops-core.js' }); vm.runInContext(MCORE, box, { filename: 'minutes-core.js' }); vm.runInContext(ICORE, box, { filename: 'minutes-import.js' });
  pg.mail = { on: !!opts.mail, asked: [], answers: [], deck: null, qr: [] };   // the regent@ script and the QR reader, both pretended
  box.RegentMail = { isConfigured: function () { return pg.mail.on; }, readSlides: function (u) { pg.mail.asked.push(['slides', u]); return pg.mail.deck ? Promise.resolve(copy(pg.mail.deck)) : Promise.reject(new Error('That deck is private.')); },
    sendMinutes: function (t, k, test) { pg.mail.asked.push([test ? 'test' : 'all', t, k]); var a = pg.mail.answers.shift(); return a instanceof Error ? Promise.reject(a) : Promise.resolve(a || { sent: 3, left: 0, failed: 0 }); } };
  box.MinutesQr = { read: function (pics, found) { if (pg.mail.qr === null) return Promise.reject(new Error('no library')); pg.mail.qr.forEach(function (c) { found(c.page, c); }); return Promise.resolve({ codes: pg.mail.qr.length, unread: 0 }); } };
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
  pg.press = function (id) { var b = pg.$(id); if (!b.disabled && !(pg.locked() && pg.$('me-form').contains(b))) b.fire('click'); return settle(); };
  /** Publish is two presses: look it over, then publish (or, with pg.answer false, back to editing). */
  pg.click = function (id) { return pg.press(id).then(function () { if (id === 'btn-publish' && !pg.hidden('review')) return pg.press(pg.answer === false ? 'btn-back' : 'btn-send'); }); };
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
  eq('a late Publish leaves the draft someone saved since', p.db.get(DA) && p.db.get(DA).sections.regent, 'text of B'); eq('and is a Publish all the same', [p.db.get('minutes/S27/a').sections.regent, p.text('me-status'), p.text('btn-publish'), p.$('btn-publish').disabled], ['text of mine', 'Published. Every brother can read it now.', 'Look over the changes and publish', false]);
  p.type('me-place', 'x'); await p.wait(2000); eq('and my next change does not go over it', p.db.get(DA).sections.regent, 'text of B');
  p = await editor(); await p.open('a'); p.type('s-regent', 'text of mine'); p.db.stalled = held; await p.click('btn-publish'); p.db.put(DA, null); p.db.put('minutes/S27/a', { title: 'Draft A', date: '2027-01-12', publishedAt: '2027-01-25T16:00:00Z', publishedBy: 'B2', sections: { regent: 'fixed by B' } }); p.db.resume(); await settle();
  eq('nor does it go over what someone published since', [p.db.get('minutes/S27/a').sections.regent, p.db.get('minutes/S27/a').publishedBy], ['fixed by B', 'B2']); has('and says so', p.text('me-status'), /Someone else changed/);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; await p.click('btn-publish');
  eq('a Publish whose answer was lost looks for itself: they are out, with no draft left', [p.db.get('minutes/S27/a').title, p.db.get(DA), p.text('me-status'), p.log.length], ['Draft A', null, 'Published. Every brother can read it now.', 1]);
  p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; p.type('me-place', 'Room 2'); p.type('me-why', 'Moved'); await p.click('btn-publish'); eq('a correction too', [p.db.get('minutes/S27/a').place, p.db.get(DA), p.text('me-status'), p.log.length], ['Room 2', null, 'Changes published.', 2]);
  p = await editor(); await p.open('a'); p.db.fails = function (kind, path) { return kind === 'transaction' && /^minutes\//.test(path); }; await p.click('btn-publish'); has('one that did not arrive says so', p.text('me-status'), /Could not publish/); eq('and is not out', [p.db.get('minutes/S27/a'), p.text('btn-publish'), p.log], [null, 'Look it over and publish', []]);
  p.db.fails = false; await p.click('btn-publish'); eq('and works when pressed again', [p.db.get('minutes/S27/a').title, p.db.get(DA)], ['Draft A', null]);
  p = await editor(); await p.open('a'); p.type('s-regent', 'text of mine'); p.db.loseAnswer = function (kind, path) { if (!/^minutes\//.test(path)) return false; p.db.put(DA, null); p.db.put('minutes/S27/a/correctedAt', '2027-01-25T17:00:00Z'); p.db.put('minutes/S27/a/sections/regent', 'fixed by B'); return true; }; await p.click('btn-publish');
  has('out, then corrected by someone before the answer came: that is what it says', p.text('me-status'), /Someone else changed/); eq('their text stays, and mine is still kept here', [p.db.get('minutes/S27/a').sections.regent, p.$('s-regent').value, p.unsaved(), Object.keys(p.storage).length], ['fixed by B', 'text of mine', true, 1]);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return /^minutes\//.test(path); }; await p.click('btn-publish'); p.type('me-place', 'Room 4'); await p.wait(2000);
  eq('typing on after that: it knows the minutes are out', [p.db.get(DA).place, p.text('btn-publish'), p.db.get('minutes/S27/a').place === undefined], ['Room 4', 'Look over the changes and publish', true]);
  p = await editor(); await p.open('a'); p.db.loseAnswer = function (kind, path) { return kind === 'transaction' && /^minutesDrafts/.test(path) && !!p.db.get('minutes/S27/a'); }; await p.click('btn-publish'); has('the minutes are out even if removing the draft got no answer', p.text('me-status'), /^Published/); p.type('me-place', 'Room 5'); await p.wait(2000); eq('and the next change is a draft', p.db.get(DA).place, 'Room 5');

  // ── Rows that are only half filled in ──
  p = await editor(); await p.open('a'); await p.click('btn-business'); p.type(p.all('.b-yes')[0], '45'); p.type(p.all('.b-no')[0], '3'); await p.click('btn-link'); p.type(p.all('.l-due')[0], '2027-02-01'); await p.wait(2000);
  eq('counts and a due date typed first are saved', [p.db.get(DA).business[0].yes, p.db.get(DA).business[0].no, p.db.get(DA).links[0].due], [45, 3, '2027-02-01']); await p.click('btn-publish'); eq('and Publish asks for the rest', [p.db.get('minutes/S27/a'), p.all('#me-bad li').length], [null, 3]);

  // ── 6. Picking another chapter ──
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; await p.pick('e1'); has('it says roll call is being read', p.text('me-quorum'), /Reading roll call/); p.type('me-present', '41'); p.type('me-active', '70'); p.db.resume(); await settle(); eq('a count typed meanwhile stays', [p.$('me-present').value, p.$('me-active').value], ['41', '70']);
  p = await editor(); await p.click('btn-new'); await p.pick('e1'); await p.pick('e2');
  eq('nothing of the first one stays', ['title', 'date', 'start', 'present', 'active'].map(function (x) { return p.$('me-' + x).value; }), ['Chapter 2', '2027-01-24', '', '', '']); has('and it says there was no roll call', p.text('me-quorum'), /No roll call/);
  p = await editor(); await p.click('btn-new'); p.type('me-present', '40'); p.type('me-start', '18:30'); await p.pick('e2'); eq('what was typed before any was picked stays', [p.$('me-present').value, p.$('me-start').value], ['40', '18:30']);
  p = await editor(); await p.click('btn-new'); p.db.stalled = true; await p.pick('e1'); p.type('s-regent', 'Hello'); await p.click('btn-publish'); eq('Publish waits for the roll call', p.hidden('review'), true); p.db.resume(); await settle(); has('and then shows it', p.$('rv-mail').textContent, /2 of 3 active brothers present/); await p.press('btn-send'); eq('and publishes it', p.db.get('minutes/S27/new1').present, 2);
  p = await editor(); await p.click('btn-new'); await p.click('btn-publish'); has('empty minutes do not go out', p.text('me-bad'), /nothing in it yet/);
  w = world(); w.minutes.S27.live1.eventId = 'e1'; p = await editor({ world: w }); await p.click('btn-new'); await p.pick('e1'); has('a chapter that already has minutes is pointed out', p.text('me-warn'), /already has minutes for this chapter/);

  // ── The next chapter, one press ──
  p = await editor(); eq('the button names the latest chapter without minutes', [p.text('btn-next'), p.hidden('btn-next')], ['Write up Chapter 2, Jan 24', false]);
  eq('looking at the page starts nothing', [p.db.get('minutesDrafts/S27/new1'), p.unsaved()], [null, false]);
  await p.click('btn-next'); eq('one press and the chapter is picked', [p.$('me-title').value, p.$('me-date').value, p.$('me-event').value], ['Chapter 2', '2027-01-24', 'e2']);
  await p.wait(2000); eq('then it is the turn of the one before', p.text('btn-next'), 'Write up Chapter 1, Jan 17');
  w = world(); w.minutes.S27.live1.eventId = 'e2'; w.minutesDrafts.S27.a.eventId = 'e1'; p = await editor({ world: w }); eq('all written up: no button', p.hidden('btn-next'), true);

  // ── From the slides ──
  var DECK = { title: 'Slides', day: '2027-01-24', leftOut: [{ n: 2, heading: '' }, { n: 3, heading: '' }, { n: 9, heading: 'Regent' }], pictures: [{ page: 'p4', url: 'x' }], slides: [
    { n: 4, page: 'p4', heading: 'Service', divider: false, pic: true, boxes: [{ t: 'Cleanup Form', x: 0.8, y: 0.8 }], lines: [{ t: 'River cleanup Sat 1/30, 9 AM', b: true, urls: [] }, { t: 'Bring gloves', b: true, urls: [] }] },
    { n: 5, page: 'p5', heading: 'Regent', divider: false, pic: false, boxes: [], lines: [{ t: 'Suggestion box is open', b: false, urls: [] }] },
    { n: 6, page: 'p6', heading: 'Spring Formal', divider: false, pic: false, boxes: [], lines: [{ t: 'Tickets by Feb. 20th', b: false, urls: [] }, { t: 'Suits', b: false, urls: [] }] },
    { n: 7, page: 'p7', heading: 'Calendar', divider: false, pic: true, boxes: [], lines: [] },
    { n: 8, page: 'p8', heading: 'NEW BUSINESS', divider: true, pic: false, boxes: [], lines: [] }, { n: 10, page: 'p10', heading: 'Buy a tent', divider: false, pic: false, boxes: [], lines: [{ t: '$90 from the budget', b: false, urls: [] }] }] };
  var ADDRESS = 'https://docs.google.com/presentation/d/abcdefghijklmnopqrstuvwxyz012345/edit#slide=id.p4';
  p = await editor({ mail: true }); p.mail.deck = DECK; p.mail.qr = [{ page: 'p4', data: 'https://forms.example.com/clean', x: 0.8, y: 0.6 }];
  await p.click('btn-new'); await p.click('btn-fill'); has('no address yet: it says which one it needs', p.text('fill-note'), /not the address of a Google Slides/); eq('and asks nobody', p.mail.asked, []);
  p.type('me-slides', ADDRESS); await p.click('btn-fill');
  eq('Fill in asks the script for that deck', p.mail.asked, [['slides', ADDRESS]]);
  eq('it finds the chapter by the date on the cover', [p.$('me-event').value, p.$('me-title').value, p.$('me-date').value], ['e2', 'Chapter 2', '2027-01-24']);
  await p.wait(2000); k = p.db.get('minutesDrafts/S27/new1');
  eq('dates, links from QR codes, votes and reports are in the draft', [k.dates, k.links, k.business, k.sections, k.slidesUrl], [[{ day: '2027-01-30', text: 'River cleanup, 9 AM' }], [{ label: 'Service: Cleanup Form', url: 'https://forms.example.com/clean' }], [{ what: 'Buy a tent', result: 'discussed', note: '$90 from the budget' }], { service: '- Bring gloves', regent: 'Suggestion box is open' }, ADDRESS]);
  eq('only reports with text show', [p.hidden('r-service'), p.hidden('r-regent'), p.hidden('r-pd')], [false, false, true]);
  has('a heading it does not know waits', p.text('fill-more'), /Spring Formal \(slide 6\)Tickets by Feb\. 20th Suits/); has('a slide that is only a picture is named', p.text('fill-more'), /Calendar \(slide 7\)/); has('what was left out is named by number', p.text('fill-more'), /slides 2 to 3, 9 \(Regent\)\./);
  p.all('.t-add')[0].fire('click'); await p.wait(2000); k = p.db.get('minutesDrafts/S27/new1');
  eq('Add puts it in: its date too', [k.dates.length, k.dates[1], k.sections.regent, /Spring Formal/.test(p.text('fill-more'))], [2, { day: '2027-02-20', text: 'Spring Formal: Tickets' }, 'Suggestion box is open\nSpring Formal\nSuits', false]);
  p.answer = false; await p.click('btn-fill'); eq('filling in again asks first; No changes nothing', [p.mail.asked.length, p.$('s-regent').value], [1, 'Suggestion box is open\nSpring Formal\nSuits']);
  p.answer = true; await p.click('btn-fill'); eq('Yes replaces, never doubles', [p.$('s-regent').value, p.all('.me-date').length, p.all('.me-link').length], ['Suggestion box is open', 1, 1]);
  p.mail.deck = null; await p.click('btn-fill'); has('a deck it cannot open: the reason, and pasting opens', p.text('fill-note'), /That deck is private/); eq('and what was there stays', [p.$('fill-paste').open, p.$('s-regent').value], [true, 'Suggestion box is open']);
  p.mail.deck = DECK; p.mail.qr = null; await p.click('btn-fill'); has('no QR reader: the rest is filled in and it says so', p.text('fill-note'), /Filled in: 1 date, 0 links, 1 vote, 2 reports\..*QR codes could not be read/);
  p = await editor({ mail: true }); p.mail.deck = DECK; await p.click('btn-new'); await p.pick('e1'); p.type('me-slides', ADDRESS); await p.click('btn-fill'); has('the slides of another chapter: it says so', p.text('fill-note'), /These slides are from Jan 24/); eq('and leaves the chapter that was picked', p.$('me-date').value, '2027-01-17');
  p = await editor({ mail: true }); p.mail.deck = Object.assign({}, DECK, { noPicture: 2 }); await p.click('btn-new'); p.type('me-title', 'Budget chapter'); p.type('me-start', '18:45'); p.type('me-present', '40'); p.type('me-slides', ADDRESS); await p.click('btn-fill');
  eq('Fill in finds the chapter but keeps what was typed', ['event', 'title', 'start', 'present', 'date'].map(function (x) { return p.$('me-' + x).value; }), ['e2', 'Budget chapter', '18:45', '40', '2027-01-24']); has('pictures Google did not hand out are said', p.text('fill-note'), /2 pictures could not be checked for a QR code/);
  await p.wait(2000); await p.open('a'); eq('other minutes have their own list', p.hidden('fill-more'), true); await p.open('new1'); has('back again: so is the list of what else the slides had', p.text('fill-more'), /Spring Formal/);
  p.mail.deck = { title: 'x', day: '', leftOut: [], pictures: [], slides: [{ n: 1, page: 'p1', heading: 'Budget plan', divider: false, pic: false, boxes: [], lines: [{ t: 'x', b: false, urls: [] }] }] }; await p.click('btn-fill'); has('the wrong deck: it says so', p.text('fill-note'), /nothing was changed/); eq('and changes nothing', p.$('s-regent').value, 'Suggestion box is open');
  await p.click('btn-publish'); eq('the address of the slides is not published', [p.db.get('minutes/S27/new1').title, p.db.get('minutes/S27/new1').slidesUrl], ['Budget chapter', undefined]);
  p = await editor(); await p.open('a'); p.type('me-slides', ADDRESS); p.$('me-share').checked = true; p.$('me-share').fire('input'); await p.click('btn-publish'); eq('unless it is ticked', p.db.get('minutes/S27/a').slidesUrl, ADDRESS);
  p = await editor(); p.$('btn-next').fire('click'); p.$('btn-next').fire('click'); await settle(); p.$('btn-next').fire('click'); await p.wait(2000); eq('Write up pressed again: still one draft', Object.keys(p.db.get('minutesDrafts/S27')), ['a', 'b', 'new1']);
  w = world(); w.minutesDrafts.S27.a.sections = { calendar: 'Old dates' }; p = await editor({ world: w }); await p.open('a'); eq('text under the old Calendar heading is in the form', p.$('s-other').value, 'Old dates');
  p = await editor(); eq('before the script is set up: no Fill in button, the paste box is open', [p.hidden('btn-fill'), p.$('fill-paste').open], [true, true]);
  await p.click('btn-new'); await p.pick('e2'); p.type('me-paste', 'CHAPTER\n01/24/2027\nThe Oath\nthe words\nService\n* River cleanup Sat 1/30, 9 AM\n* Bring gloves\nRITUAL REVIEW\nKey\nabc\nChair of the Week\nService'); eq('pasting is not a change to the minutes yet', p.$('s-service').value, '');
  await p.click('btn-paste'); await p.wait(2000); k = p.db.get('minutesDrafts/S27/new1'); eq('pasted text fills in too, closed chapter left out', [k.dates, k.sections, p.$('me-paste').value], [[{ day: '2027-01-30', text: 'River cleanup, 9 AM' }], { service: '- Bring gloves', cotw: 'Service' }, '']); eq('none of the closed words is anywhere on the page or in the database', /the words|abc|oath|ritual/i.test(JSON.stringify(p.db.get('')) + p.text('editor') + JSON.stringify(p.storage)), false);
  q = p.asked.length; p.type('me-paste', 'Agenda\nWelcome\nAnything'); await p.click('btn-paste'); has('text with nothing for the minutes: it says so', p.text('fill-note'), /nothing was changed/); eq('without a question, and what was typed stays', [p.asked.length, p.$('s-service').value], [q, '- Bring gloves']);
  p.type('me-paste', 'hello there'); await p.click('btn-paste'); has('text without any heading: it says so', p.text('fill-note'), /No heading/); eq('and changes nothing', p.$('s-service').value, '- Bring gloves');

  // ── Moving and adding ──
  function move(row, to) { var m = row.querySelector('.m-to'); m.value = to; m.fire('input'); m.fire('change'); }
  p = await editor(); await p.open('a'); await p.click('btn-date'); p.type(p.all('.d-day')[0], '2027-02-01'); p.type(p.all('.d-text')[0], 'Bowling\n7 PM'); move(p.all('.me-date')[0], 'brotherhood');
  eq('a date moves to a report as a line', [p.$('s-brotherhood').value, p.all('.me-date').length, p.hidden('r-brotherhood')], ['- Mon Feb 1: Bowling 7 PM', 0, false]);
  move(p.$('r-regent'), 'brotherhood'); eq('a report moves below another', [p.$('s-brotherhood').value, p.$('s-regent').value, p.hidden('r-regent')], ['- Mon Feb 1: Bowling 7 PM\ntext of A', '', true]);
  await p.click('btn-business'); p.type(p.all('.b-what')[0], 'Not a vote'); move(p.all('.me-biz')[0], 'other'); await p.wait(2000); eq('so does something that was not a vote', p.db.get(DA).sections, { brotherhood: '- Mon Feb 1: Bowling 7 PM\ntext of A', other: 'Not a vote' });
  await p.click('btn-business'); p.type(p.all('.b-what')[0], 'Buy a tent'); p.type(p.all('.b-yes')[0], '45'); p.type(p.all('.b-no')[0], '3'); move(p.all('.me-biz')[0], 'treasurer'); eq('a vote keeps its count', p.$('s-treasurer').value, 'Buy a tent\nPassed, 45 for, 3 against');
  k = p.$('r-treasurer').querySelector('.m-to'); k.fire('keydown', { key: 's' }); k.value = 'service'; k.fire('change'); eq('with the keyboard a letter only picks', [p.$('s-service').value, p.text('me-status')], ['', 'Press Enter to move it to Service.']);
  k.fire('blur'); eq('leaving the list drops the pick', k.value, ''); k.fire('keydown', { key: 's' }); k.value = 'scribe'; k.fire('change'); k.fire('keydown', { key: 'Enter' }); eq('Enter moves it', [p.$('s-scribe').value, p.$('s-treasurer').value], ['Buy a tent\nPassed, 45 for, 3 against', '']); await p.wait(2000);
  q = await editor(); await q.open('a'); q.db.put(DA, { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' }); q.type('me-place', 'x'); await q.wait(2000); move(q.$('r-regent'), 'service'); has('after a conflict Move does not hide the warning', q.text('me-status'), /Someone else changed/);
  p.$('me-add').value = 'pd'; p.$('me-add').fire('input'); p.$('me-add').fire('change'); eq('Add a report shows an empty one and changes nothing yet', [p.hidden('r-pd'), p.unsaved()], [false, false]);

  // ── One last look, and the email ──
  p = await editor({ mail: true }); await p.open('a'); p.type('s-regent', 'Call 803-555-0142'); await p.press('btn-publish');
  eq('the look hides the form, saves the draft and publishes nothing', [p.hidden('review'), p.hidden('me-form'), p.db.get(DA).sections.regent, p.db.get('minutes/S27/a')], [false, true, 'Call 803-555-0142', null]);
  has('it shows the email', p.text('rv-mail'), /Draft A.*Reports.*Call 803-555-0142/); has('and what to look at', p.text('rv-warn'), /phone number/); eq('who gets it: no pledge', [p.text('rv-send-text'), p.$('rv-send').checked, p.text('btn-send')], ['Email it to 3 brothers (Active, Co-op and Abroad)', true, 'Publish and email it']);
  await p.press('btn-test'); eq('a test goes to me only, and publishes nothing', [p.mail.asked, p.db.get('minutes/S27/a'), p.hidden('review')], [[['test', 'S27', 'a']], null, false]);
  await p.press('btn-back'); eq('Back: the form again', [p.hidden('review'), p.hidden('me-form'), p.$('s-regent').value], [true, false, 'Call 803-555-0142']);
  p.mail.asked = []; p.mail.answers = [{ sent: 2, left: 1, failed: 0 }, { sent: 1, left: 0, failed: 0 }]; await p.click('btn-publish');
  eq('Publish sends it, and goes on until nobody is left', [p.mail.asked, p.db.get('minutes/S27/a').title, p.text('me-status')], [[['all', 'S27', 'a'], ['all', 'S27', 'a']], 'Draft A', 'Published. Every brother can read it now. Emailed to 3 brothers.']);
  p.mail.asked = []; p.type('me-place', 'Room 2'); p.type('me-why', 'Moved'); await p.press('btn-publish'); eq('a correction is not emailed unless ticked', [p.$('rv-send').checked, p.text('btn-send')], [false, 'Publish the changes']); await p.press('btn-send'); eq('so it is not', [p.mail.asked, p.text('me-status')], [[], 'Changes published.']);
  p.mail.answers = [new Error('No emails left today.')]; await p.press('btn-mail'); eq('Email brothers sends it later', [p.mail.asked, p.text('me-status')], [[['all', 'S27', 'a']], 'The email did not go out: No emails left today. Press Email brothers to try again.']);
  p.mail.answers = [{ sent: 60, left: 30, failed: 0 }, new Error('Google did not answer.')]; await p.press('btn-mail'); has('it stops half way: what went out is said', p.text('me-status'), /^Emailed to 60 brothers so far, then: Google did not answer\. .*nobody gets it twice\.$/);
  k = new Error('Google did not answer.'); k.code = 'network'; p.mail.answers = [k]; await p.press('btn-mail'); has('no answer is not a no', p.text('me-status'), /^It is not known yet whether the email went out/);
  p = await editor({ mail: true }); await p.open('a'); await p.press('btn-publish'); p.$('rv-send').checked = false; p.$('rv-send').fire('change'); await p.press('btn-back'); p.type('me-place', 'Room 3'); await p.press('btn-publish'); eq('the tick stays off after Back to editing', [p.$('rv-send').checked, p.text('btn-send')], [false, 'Publish']); await p.press('btn-send'); eq('and nothing is sent', p.mail.asked, []);
  p = await editor({ mail: true }); await p.open('live1'); p.type('me-place', 'Room 9'); p.type('me-why', 'Other room'); await p.press('btn-publish'); has('a correction says what changed in the look', p.text('rv-mail'), /Corrected: Other room/); eq('and in the draft, where the test email is made from', p.db.get(DL).correctedNote, 'Other room');
  await p.press('btn-back'); await p.open('a'); await p.open('live1'); eq('what changed is still there when it is opened again', p.$('me-why').value, 'Other room'); await p.click('btn-publish'); p.type('me-place', 'Room 10'); await p.wait(2000); eq('the next correction needs its own', [p.$('me-why').value, p.db.get(DL).correctedNote, p.db.get(L1).correctedNote], ['', undefined, 'Other room']);
  p = await editor({ mail: true }); await p.open('b'); p.mail.answers = [new Error('No emails left today.')]; await p.click('btn-publish'); eq('published although the email failed, and both are said', [p.db.get('minutes/S27/b').title, p.text('me-status'), p.hidden('btn-mail'), p.unsaved()], ['Draft B', 'Published. Every brother can read it now. The email did not go out: No emails left today. Press Email brothers to try again.', false, false]);
  p.mail.answers = [{ sent: 1, left: 2, failed: 0 }, { sent: 0, left: 2, failed: 0 }]; p.mail.asked = []; await p.press('btn-mail'); eq('no progress: it stops asking', [p.mail.asked.length, p.text('me-status')], [2, 'Emailed to 1 brother. 2 brothers did not get it yet: press Email brothers again later.']);
  p = await editor(); await p.open('a'); await p.press('btn-publish'); eq('not set up: no tick box and no test, and it says what to do', [p.hidden('rv-send-row'), p.hidden('btn-test'), /Copy for email/.test(p.text('rv-to')), p.text('btn-send'), p.hidden('btn-mail')], [true, true, true, 'Publish', true]);
  await p.press('btn-send'); eq('and nothing is sent', [p.mail.asked, p.db.get('minutes/S27/a').title], [[], 'Draft A']);
  p = await editor({ mail: true }); await p.open('a'); await p.press('btn-publish'); await p.open('b'); eq('opening others closes the look', [p.hidden('review'), p.hidden('me-form'), p.$('me-title').value], [true, false, 'Draft B']);
  p = await editor({ mail: true }); await p.open('a'); await p.press('btn-publish'); p.db.put(DA, { title: 'Theirs', updatedAt: '2027-01-25T10:00:00Z' }); await p.press('btn-send'); eq('someone else saved while I looked: nothing goes out, my text stays', [p.db.get('minutes/S27/a'), p.mail.asked, p.$('s-regent').value, p.text('btn-discard'), p.hidden('me-form')], [null, [], 'text of A', 'Open the newer version', false]);

  p = await editor({ mail: true }); await p.open('live1'); k = new Error('regent@ has no emails left today. Try again tomorrow.'); k.code = 'quota'; p.mail.answers = [{ sent: 60, left: 30, failed: 0 }, k]; await p.press('btn-mail');
  has('out of emails half way: tomorrow, not in a few minutes', p.text('me-status'), /^Emailed to 60 brothers so far, .* Press Email brothers tomorrow: nobody gets it twice\.$/);
  p = await editor(); await p.open('live1'); p.type('me-place', 'Room 2'); p.type('me-why', 'Moved'); p.db.stalled = true; await p.leaveApp(); q = p.storage; eq('why it changed is in the copy on this device', Object.keys(q).map(function (x) { return JSON.parse(q[x]).m.correctedNote; }), ['Moved']);
  p = await editor({ storage: q }); await p.open('live1'); eq('and there when it is opened again', [p.$('me-place').value, p.$('me-why').value], ['Room 2', 'Moved']); await p.wait(2000); eq('and in the draft', p.db.get(DL).correctedNote, 'Moved');
  w = world(); w.minutesDrafts.S27.a.business = [{ what: 'New shirts', result: 'tabled' }, { what: 'Old shirts', result: 'discussed' }]; p = await editor({ world: w }); await p.open('a'); p.all('.me-biz').forEach(function (n) { move(n, 'service'); }); await settle();
  eq('a tabled vote that becomes a line still says so', p.$('s-service').value.split('\n'), ['New shirts', 'Tabled', 'Old shirts']);

  // ── The reader of QR codes itself (js/minutes-qr.js): its tool comes from PortalAuth.loadTool, and only for a deck with pictures ──
  var asks = [], there = false, seen = [], qr = { console: console, setTimeout: setTimeout, clearTimeout: clearTimeout };
  qr.PortalAuth = { loadTool: function (k) { asks.push(k); return there ? Promise.resolve(function () { return qr.hits.shift() || null; }) : Promise.reject(new Error('no tool')); } };
  qr.Image = function () { var i = this; i.naturalWidth = i.naturalHeight = 100; Object.defineProperty(i, 'src', { set: function () { setImmediate(function () { i.onload(); }); } }); };
  qr.document = { createElement: function () { return { getContext: function () { var g = { getImageData: function () { return {}; } }; ['drawImage', 'beginPath', 'lineTo', 'moveTo', 'closePath', 'fill', 'stroke'].forEach(function (f) { g[f] = function () {}; }); return g; } }; } };
  qr.hits = [{ data: 'https://example.com/form', location: { topLeftCorner: { x: 40, y: 10 }, topRightCorner: { x: 60, y: 10 }, bottomRightCorner: { x: 60, y: 30 }, bottomLeftCorner: { x: 40, y: 30 } } }];
  qr.window = qr; vm.createContext(qr); vm.runInContext(src('js/minutes-qr.js'), qr, { filename: 'minutes-qr.js' });
  function readQr(pics) { return qr.MinutesQr.read(pics, function (n, c) { seen.push([n, c.data, c.x, c.y]); }).then(copy, function (e) { return e.message; }); }
  eq('no pictures: the tool is not loaded', [await readQr([]), asks], [{ codes: 0, unread: 0 }, []]);
  eq('the tool does not come: the page is told', [await readQr([{ page: 1, url: 'a' }]), asks, seen], ['no tool', ['jsqr'], []]);
  there = true; eq('and with it a code is read, with its place on the slide', [await readQr([{ page: 3, url: 'a' }]), seen], [{ codes: 1, unread: 0 }, [[3, 'https://example.com/form', 0.5, 0.2]]]);

  // ── The page brothers read ──
  w = world(); w.minutes.S27.live1.dates = [{ day: '2027-01-24', text: 'Over' }, { day: '2027-01-30', text: 'Cleanup' }, { day: '2027-01-30', text: 'Retreat' }]; p = await load({ page: 'minutes', world: w });
  eq('what is still to come is first, a day said once', [p.hidden('card-next'), p.text('mn-next')], [false, 'Sat Jan 30CleanupSat Jan 30Retreat']); has('the meeting shows all of its dates', p.text('mn-list'), /Coming upSun Jan 24OverSat Jan 30Cleanup/);
  p = await load({ page: 'minutes', world: world() }); eq('no dates, no card', p.hidden('card-next'), true);
  w = world(); w.settings.currentTerm = 'S27'; w.terms = { S26: {}, F26: { label: 'Fall 2026' }, S27: { label: 'Spring 2027' } }; w.minutes.F26 = { d: { title: 'December chapter', date: '2026-12-06', publishedAt: '2026-12-07T15:00:00Z' } };
  p = await load({ page: 'minutes', world: w, search: '?term=F26', hash: '#m-d' }); has('the first minutes, from before the S27 start, stay on the site', p.text('mn-list'), /December chapter/); eq('and in the picker', p.all('#mn-pick option').map(function (o) { return o.getAttribute('value'); }), ['S27', 'F26']);
  w = world(); w.minutes.S27.live1.correctedAt = '2027-01-25T01:30:00Z'; w.minutes.S27.live1.present = 60; w.minutes.S27.live1.active = 90; w.terms = { S27: { label: 'Spring 2027' } };
  p = await load({ page: 'minutes', world: w }); has('8:30 PM on Jan 24 is Jan 24, not the 25th', p.text('mn-list'), /Corrected Jan 24/); has('60 of 90 is two thirds', p.text('mn-list'), /Quorum for business and for membership votes/);
  w.terms.S27.policy = { policy: { quorum: { business: 0.7, membership: 0.9 } } }; p = await load({ page: 'minutes', world: w }); has('a term keeps its own quorum numbers', p.text('mn-list'), /No quorum/);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
