#!/usr/bin/env node
/**
 * What a person sees and what the page does while the portal loads: portal/js/wall.js and the sign-in wall in
 * portal/js/auth.js, both run for real on the small test DOM with a stub Firebase and a clock the test moves.
 *   - the bar, the words, the Reload button, and when each comes; nothing at all on a normal load;
 *   - the wall opens only when sign-in and the profile have answered, however long that takes;
 *   - a silent connection is opened again once, never after the page is shown;
 *   - a profile that cannot be read is not a pending sign-up;
 *   - Back to a page the browser kept opens it only for the person it was shown to, while he is still signed in;
 *   - the page's own slow reads: the thin bar, the line with Reload, and once() put back when they are in;
 *   - the Excel, zip and QR code tools (PortalAuth.loadTool): one file each, only the exact one, tried again after a failure.
 * Invented names. Never touches the live database.
 * Usage: node scripts/wall-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js');
var portal = path.join(__dirname, '..', 'portal');
function src(rel) { return fs.readFileSync(path.join(portal, rel), 'utf8'); }
var WALL = src('js/wall.js'), AUTH = src('js/auth.js'), CORE = src('js/ops-core.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('OK: ' + name); } else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { fail++; process.exitCode = 1; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 20) ok(); else setImmediate(go); })(); }); }

/**
 * A walled page. o: path; auth false (auth.js did not load); signin (ms until sign-in answers, or 'never'); signedOut;
 * hang (paths whose reads never answer until pg.answer(path)); deny (paths refused, or { path: times }); connected (ms after
 * sign-in, or 'never'); load(db) (what the page reads once it is shown); user (users/U1); ops (a PortalOps); firebase false (no goOffline); offline.
 */
function page(o) {
  o = o || {};
  var clock = 1e12, loaded = clock, timers = [], id = 0, listeners = {}, docListeners = {}, store = {}, hung = {}, refused = {}, watchers = [];
  var log = { reads: [], went: [], reloads: 0, reconnects: 0, profile: undefined };
  var doc = { readyState: 'complete', addEventListener: function (t, f) { (docListeners[t] = docListeners[t] || []).push(f); }, getElementsByTagName: function () { return []; } }, root = new DOM.El(doc, 'html', {});
  DOM.parseInto(doc, root, '<body class="auth-pending"><div class="auth-spinner" id="auth-spinner"><div class="sp"></div></div><main></main></body>');
  doc.body = DOM.queryAll(root, '.auth-pending')[0];
  doc.getElementById = function (i) { return DOM.queryAll(root, '#' + i)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  var user = { uid: 'U1', email: 'u1@example.com', displayName: 'Rowan Vale' };
  var data = { 'users/U1': o.user === undefined ? { name: 'Rowan Vale', role: 'member', status: 'active' } : o.user, '.info/serverTimeOffset': 0 };
  function snap(v) { return { val: function () { return v === undefined ? null : v; }, exists: function () { return v != null; } }; }
  function Query(p) { this.p = p; }
  Query.prototype = {
    toString: function () { return 'https://db.example/' + this.p; },
    once: function () {
      var p = this.p, d = o.deny || {};
      log.reads.push(p);
      if (Array.isArray(d) ? d.indexOf(p) !== -1 : (refused[p] = (refused[p] || 0) + 1) <= (d[p] || 0)) return Promise.reject(new Error('PERMISSION_DENIED: ' + p));
      if ((o.hang || []).indexOf(p) !== -1 && !hung[p + ':done']) return new Promise(function (ok) { (hung[p] = hung[p] || []).push(function () { ok(snap(data[p])); }); });
      return Promise.resolve(snap(data[p]));
    },
    on: function (t, f, no) {
      if (this.p !== '.info/connected') { once.call(this).then(f, no); return f; }
      watchers.push(f); f(snap(false)); if (o.connected !== 'never') later(o.connected || 0, function () { if (watchers.indexOf(f) !== -1) f(snap(true)); }); return f;
    },
    off: function (t, f) { watchers = watchers.filter(function (x) { return x !== f; }); }
  };
  var once = Query.prototype.once, on = Query.prototype.on;
  function later(ms, f) { timers.push({ id: ++id, at: clock + ms, f: f }); return id; }
  var auth = { currentUser: null, setPersistence: function () { return Promise.resolve(); },
    onAuthStateChanged: function (cb) {
      function answer() { if (!o.signedOut) auth.currentUser = user; cb(auth.currentUser); }
      if (auth.answered) Promise.resolve().then(function () { cb(auth.currentUser); });
      else if (o.signin !== 'never') later(o.signin || 0, function () { auth.answered = true; answer(); });
      return function () {};
    } };
  var db = { ref: function (p) { return new Query(p); }, goOffline: function () { log.reconnects++; }, goOnline: function () { (o.onReconnect || function () {})(pg); } };
  if (o.firebase === false) { delete db.goOffline; delete db.goOnline; }
  var firebase = { auth: function () { return auth; }, database: function () { return db; } };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  firebase.database.Query = Query;
  if (o.resolver) auth._delegate = { _popupRedirectResolver: o.resolver };
  var loc = { pathname: o.path || '/portal/tracker', search: '', hash: '', reload: function () { log.reloads++; }, replace: function (u) { log.went.push(u); } };
  Object.defineProperty(loc, 'href', { get: function () { return loc.pathname; }, set: function (u) { log.went.push(u); } });
  function FakeDate(v) { return v === undefined ? new Date(clock) : new Date(v); }
  FakeDate.now = function () { return clock; }; FakeDate.UTC = Date.UTC;
  var box = { console: { log: function () {}, warn: function () {}, error: function () {} }, document: doc, location: loc, firebase: firebase, navigator: { onLine: !o.offline }, Date: FakeDate,
    performance: { now: function () { return clock - loaded; } }, sessionStorage: { getItem: function () { return null; }, setItem: function () {} },
    localStorage: { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); }, removeItem: function (k) { delete store[k]; }, key: function (i) { return Object.keys(store)[i]; }, get length() { return Object.keys(store).length; } },
    setTimeout: function (f, ms) { return later(ms || 0, f); }, clearTimeout: function (i) { timers = timers.filter(function (t) { return t.id !== i; }); },
    setInterval: function (f, ms) { var i = ++id; (function again(at) { timers.push({ id: i, at: at, f: function () { again(clock + ms); f(); } }); })(clock + ms); return i; },
    addEventListener: function (t, f) { (listeners[t] = listeners[t] || []).push(f); } };
  box.clearInterval = box.clearTimeout;
  box.window = box; vm.createContext(box);
  vm.runInContext(WALL, box, { filename: 'wall.js' });
  vm.runInContext(CORE, box, { filename: 'ops-core.js' });
  if (o.ops) box.PortalOps = o.ops(log);
  if (o.auth !== false) vm.runInContext(AUTH, box, { filename: 'auth.js' });
  var pg = {
    log: log, box: box, doc: doc, auth: auth, data: data, store: store,
    /** Moves the clock on, running each timer that falls due and what follows from it. */
    pass: async function (ms) {
      var end = clock + ms;
      await settle();
      for (;;) {
        var due = timers.filter(function (t) { return t.at <= end; }).sort(function (a, b) { return a.at - b.at || a.id - b.id; })[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1); clock = Math.max(clock, due.at); due.f(); await settle();
      }
      clock = end;
    },
    start: function () { box.PortalAuth.requireAuth({}).then(function (p) { log.profile = p; if (p) { box.PortalAuth.revealPage(); (o.load || function () {})(db); } }); return pg; },
    answer: async function (p) { var l = hung[p] || []; hung[p] = null; hung[p + ':done'] = true; l.forEach(function (f) { f(); }); await settle(); },
    fire: function (t, e) { (listeners[t] || []).forEach(function (f) { f(e || {}); }); return settle(); },
    /** A file arrived ('load') or did not ('error'). As in a browser, its load event stops at the document. */
    file: function (t, tag, src, async) {
      var e = { target: { tagName: tag, async: !!async, getAttribute: function () { return src; } } };
      (docListeners[t] || []).concat(t === 'error' ? listeners[t] || [] : []).forEach(function (f) { f(e); }); return settle();
    },
    up: function () { return doc.body.classList.contains('auth-pending'); },
    /** What the person sees: the bar (its width, or null), the words, and whether Reload is there. */
    look: function () {
      var bar = DOM.queryAll(root, '.wall-bar')[0], b = DOM.queryAll(root, '.wall-reload')[0], t = DOM.queryAll(root, '.wall-text')[0];
      return [bar && !bar.classList.contains('hidden') ? bar.childNodes[0].style.width : null, t ? t.textContent : '', !!b && !b.classList.contains('hidden')];
    },
    top: function () { var l = DOM.queryAll(root, '.load-line')[0]; return [DOM.queryAll(root, '.load-bar').length, l ? l.textContent : '']; },
    reload: function () { DOM.queryAll(root, '.wall-reload')[0].fire('click'); },
    wrapped: function () { return Query.prototype.once !== once || Query.prototype.on !== on; },
    timers: function () { return timers.length; }
  };
  return pg;
}
var SLOW = 'This is taking longer than usual. Your connection may be weak. You can wait or reload.';
var HINT = ' If this keeps happening, switch between wifi and mobile data.';
var DATA = 'Still loading. Your connection may be slow. You can wait or reload.';

(async function () {
  var pg;

  // ── A normal load ──
  pg = page({ signin: 300, connected: 200 }).start();
  await pg.pass(1000);
  eq('normal load: the page is shown and nothing was drawn', [pg.up(), pg.look(), pg.top(), !!pg.log.profile], [false, [null, '', false], [0, ''], true]);
  await pg.pass(3000);
  eq('normal load: afterwards once() is the library\'s own and no timer runs', [pg.wrapped(), pg.timers(), pg.log.reconnects], [false, 0, 0]);

  // ── Stuck before sign-in ──
  pg = page({ signin: 'never' }).start();
  await pg.pass(1500); eq('1.5 s: only the spinner', pg.look(), [null, '', false]);
  await pg.pass(1000); eq('2.5 s: the bar', pg.look(), ['0%', '', false]);
  await pg.pass(2000); eq('4.5 s: what it waits for', pg.look(), ['0%', 'Signing you in…', false]);
  await pg.pass(4500); eq('9 s: the wall is still up (it used to fall at 8 s with nobody known)', [pg.up(), pg.look()[2]], [true, false]);
  await pg.pass(1500); eq('10.5 s: the message and Reload', pg.look(), ['0%', SLOW, true]);
  await pg.pass(10000); eq('20 s: and the tip', pg.look(), ['0%', SLOW + HINT, true]);
  await pg.pass(600000); eq('ten minutes: still up, nothing reloaded, nothing read', [pg.up(), pg.log.reloads, pg.log.reads], [true, 0, []]);
  pg.reload(); eq('Reload reloads', pg.log.reloads, 1);

  // ── The bar follows real steps and never goes back ──
  pg = page({ signin: 3000, connected: 2000, hang: ['users/U1'], onReconnect: function () {} }).start();
  for (var i = 0; i < 3; i++) await pg.file('load', 'SCRIPT', 'js/ops-core.js?v=9');
  await pg.file('load', 'IMG', 'x.png'); await pg.fire('load', { target: pg.doc });
  await pg.pass(2500); eq('each script moves it a little, a picture does not', pg.look()[0], '12%');
  for (i = 0; i < 30; i++) await pg.file('load', 'SCRIPT', 'js/ops-core.js?v=9');
  await pg.pass(250); eq('scripts alone never pass their share', pg.look()[0], '35%');
  await pg.pass(1500); eq('signed in', pg.look().slice(0, 2), ['55%', 'Connecting…']);
  await pg.pass(1500); eq('connected', pg.look().slice(0, 2), ['65%', 'Loading your account…']);
  await pg.pass(6000); eq('slow after that: the message', pg.look(), ['65%', SLOW, true]);
  await pg.answer('users/U1');
  eq('the answer comes: the page is shown and the message is gone', [pg.up(), pg.doc.getElementById('auth-spinner'), pg.look()], [false, null, [null, '', false]]);

  // ── What is said at once ──
  pg = page({ auth: false });
  await pg.file('error', 'SCRIPT', 'js/auth.js?v=9');
  eq('a script that did not load: said at once, no bar', pg.look(), [null, 'Part of the page did not load. Reload to try again.', true]);
  await pg.pass(30000); eq('and it stays', pg.look()[1], 'Part of the page did not load. Reload to try again.');
  pg = page({ signin: 100 });
  await pg.file('error', 'SCRIPT', 'https://cdn.sheetjs.com/xlsx.js', true);
  await pg.file('error', 'SCRIPT', 'https://cdnjs.cloudflare.com/jszip.js');
  await pg.file('error', 'IMG', 'x.png');
  await pg.fire('error', { target: pg.box });
  eq('the Excel or zip tool, a picture or a bug: nothing is said', pg.look(), [null, '', false]);
  for (var file of ['https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js', '../js/newsletter-config.js?v=9', '/portal/js/ops-core.js?v=9']) {
    pg = page({ auth: false }); await pg.file('error', 'SCRIPT', file); eq('needed: ' + file, pg.look()[2], true);
  }
  pg = page({ signin: 300, hang: ['events/F26'], load: function (db) { db.ref('events/F26').once('value'); } }).start();
  await pg.file('error', 'SCRIPT', 'js/ops-tracker.js?v=9');
  await pg.pass(1000); eq('a page file is missing and sign-in works: the page is shown and the line stays with it', [pg.up(), pg.top()[1]], [false, 'Part of the page did not load. Reload to try again.Reload']);
  await pg.pass(20000); eq('no second line over it', pg.top()[1], 'Part of the page did not load. Reload to try again.Reload');
  await pg.answer('events/F26'); await pg.pass(60000); eq('and it does not go away', pg.top(), [0, 'Part of the page did not load. Reload to try again.Reload']);
  pg = page({ signin: 'never', offline: true }).start();
  await pg.pass(300); eq('offline: said at once', pg.look(), ['0%', 'You are offline. Connect to the internet, then reload.', true]);
  pg.box.navigator.onLine = true; await pg.fire('online');
  await pg.pass(4000); eq('back online: back to waiting', pg.look().slice(1), ['Signing you in…', false]);

  // ── A silent connection ──
  pg = page({ signin: 500, connected: 200, hang: ['users/U1'], onReconnect: function (p) { p.answer('users/U1'); } }).start();
  await pg.pass(6000); eq('connected, no answer: not yet', [pg.log.reconnects, pg.up()], [0, true]);
  await pg.pass(1000); eq('6 s without an answer: opened again, and the same read lands', [pg.log.reconnects, pg.up(), pg.log.reads.filter(function (p) { return p === 'users/U1'; }).length], [1, false, 1]);
  await pg.pass(60000); eq('never again once the page is shown', pg.log.reconnects, 1);
  pg = page({ signin: 500, connected: 'never', hang: ['users/U1'] }).start();
  await pg.pass(12000); eq('no connection: a weak line gets 12 s', pg.log.reconnects, 0);
  await pg.pass(120000); eq('then it is opened again, once', [pg.log.reconnects, pg.up()], [1, true]);
  pg = page({ signin: 500, connected: 9000, hang: [] }).start();
  await pg.pass(20000); eq('connected after 9 s: never cut off', [pg.log.reconnects, pg.up()], [0, false]);
  pg = page({ signin: 500, connected: 200, hang: ['users/U1'], firebase: false }).start();
  await pg.pass(20000); eq('a database without goOffline: nothing breaks, the message shows', [pg.up(), pg.look()[1]], [true, SLOW + HINT]);

  // ── The profile cannot be read ──
  pg = page({ signin: 100, deny: { 'users/U1': 1 } }).start();
  await pg.pass(500); eq('refused once: the wall waits, nobody is sent anywhere', [pg.up(), pg.log.went], [true, []]);
  await pg.pass(1000); eq('tried again: the page is shown', [pg.up(), pg.log.went, pg.log.profile.role], [false, [], 'member']);
  pg = page({ signin: 100, deny: ['users/U1'] }).start();
  await pg.pass(5000); eq('refused twice: said, and not taken for a pending sign-up', [pg.up(), pg.log.went, pg.look(), pg.log.profile], [true, [], [null, 'We could not load your account. Reload to try again.', true], undefined]);
  pg = page({ signin: 100, user: null }).start();
  await pg.pass(500); eq('no record at all is a pending sign-up, as before', pg.log.went, ['pending']);
  pg = page({ signin: 100, signedOut: true }).start();
  await pg.pass(500); eq('signed out: to sign-in, the wall stays, nothing read', [pg.up(), pg.log.went, pg.log.reads], [true, ['login?redirect=%2Fportal%2Ftracker'], []]);

  // ── Asked for together ──
  var settings = 0, ops = function () { return { loadSettings: function () { settings++; return Promise.reject(new Error('PERMISSION_DENIED')); } }; };
  pg = page({ signin: 100, connected: 50, hang: ['users/U1'], ops: ops }).start();
  await pg.pass(200); eq('the profile goes first, the windows and the settings with it', [pg.log.reads, settings, pg.up()], [['users/U1', 'updateWindows'], 1, true]);
  await pg.answer('users/U1'); eq('a refused settings read changes nothing', pg.up(), false);
  pg = page({ signin: 100, deny: { 'users/U1': 1, updateWindows: 1 } }).start();
  await pg.pass(2000); eq('both refused once: the windows are asked for again too', pg.log.reads.filter(function (p) { return p[0] !== '.'; }), ['users/U1', 'updateWindows', 'users/U1', 'updateWindows']);
  pg = page({ signin: 100, connected: 50, hang: ['users/U1'], ops: ops }).start();
  await pg.pass(200); await pg.answer('users/U1');
  eq('the windows are read once', pg.log.reads.filter(function (p) { return p === 'updateWindows'; }).length, 1);
  settings = 0;
  for (var skip of ['family-tree', 'settings', 'semester', 'site-admin']) await page({ path: '/portal/' + skip, ops: ops }).start().pass(200);
  eq('pages that read the settings another way do not ask early', settings, 0);
  pg = page({ path: '/portal/voting', signin: 100, ops: ops }).start();
  await pg.pass(200); eq('a voting page reads the profile and nothing else, and its reads are not counted', [pg.log.reads, pg.wrapped()], [['users/U1'], false]);

  // ── The page's own reads ──
  var got = 0;
  pg = page({ signin: 100, hang: ['events/F26'], load: function (db) { db.ref('terms/F26').once('value'); db.ref('events/F26').once('value').then(function () { got++; }); } }).start();
  await pg.pass(500);
  eq('counted from the start', pg.wrapped(), true);
  await pg.pass(1000); eq('page data under 2 s: nothing', pg.top(), [0, '']);
  await pg.pass(1000); eq('over 2 s: the thin bar', pg.top(), [1, '']);
  await pg.pass(9000); eq('10 s after the page is shown: the line with Reload', pg.top(), [1, DATA + 'Reload']);
  eq('nothing was reloaded or opened again', [pg.log.reloads, pg.log.reconnects], [0, 0]);
  await pg.answer('events/F26'); await pg.pass(600);
  eq('the data lands: both go away and once() is the library\'s own', [pg.top(), got, pg.wrapped(), pg.timers()], [[0, ''], 1, false, 0]);
  var fresh = 0;
  pg = page({ signin: 100, hang: ['users'], load: function (db) { db.ref('settings/x').once('value'); db.ref('users').on('value', function () { fresh++; }); } }).start();
  await pg.pass(13000); eq('data that comes through a listener counts too', pg.top(), [1, DATA + 'Reload']);
  await pg.answer('users'); await pg.pass(600); eq('its first answer ends the wait', [pg.top(), fresh, pg.wrapped()], [[0, ''], 1, false]);
  pg = page({ signin: 100, hang: ['familyTree/photos/p1', 'memberPhotos/U2'], load: function (db) { db.ref('familyTree/photos/p1').once('value'); db.ref('memberPhotos/U2').once('value'); } }).start();
  await pg.pass(20000); eq('photos never count as loading', pg.top(), [0, '']);
  pg = page({ signin: 100 }).start();
  await pg.pass(5000); pg.box.firebase.database().ref('events/F26').once('value');
  await pg.pass(20000); eq('a read long after the first ones is not counted', pg.top(), [0, '']);

  // ── Back to a page the browser kept ──
  pg = page({ signin: 100 }).start(); await pg.pass(3000);
  await pg.fire('pageshow', { persisted: false }); eq('an ordinary load: nothing', pg.up(), false);
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back, same person: shown again', [pg.up(), pg.log.reloads, pg.log.went], [false, 0, []]);
  // The kept page's own memory still says U1: only the note in the browser knows better.
  delete pg.store.portalOpenFor;
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back after he signed out on another page: starts over behind the wall', [pg.up(), pg.log.reloads], [true, 1]);
  pg = page({ signin: 100 }).start(); await pg.pass(3000); pg.store.portalOpenFor = 'U2';
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back after someone else signed in on another page: the same', [pg.up(), pg.log.reloads], [true, 1]);
  pg = page({ signin: 100 }).start(); await pg.pass(3000); pg.auth.signOut = function () { return Promise.resolve(); };
  eq('the note is written when the page is shown', pg.store.portalOpenFor, 'U1');
  await pg.box.PortalAuth.signOut(); eq('and removed at sign-out', 'portalOpenFor' in pg.store, false);
  pg = page({ signin: 100 }).start(); await pg.pass(3000); pg.auth.currentUser = { uid: 'U2' };
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back, someone else signed in: starts over behind the wall', [pg.up(), pg.log.reloads], [true, 1]);
  pg = page({ signin: 100 }).start(); await pg.pass(3000); pg.auth.currentUser = null;
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back after signing out: to sign-in, behind the wall', [pg.up(), pg.log.went], [true, ['login']]);
  pg = page({ signin: 100, hang: ['users/U1'] }).start(); await pg.pass(3000);
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10); eq('Back to a page that never opened: starts over, not shown', [pg.up(), pg.log.reloads], [true, 1]);
  pg = page({ signin: 100 }).start(); await pg.pass(3000); pg.auth.onAuthStateChanged = function () { return function () {}; };
  await pg.fire('pageshow', { persisted: true }); await pg.pass(10500); eq('Back and no answer: the message shows there too', [pg.up(), pg.look().slice(1)], [true, [SLOW, true]]);

  // ── The hidden Google frame ──
  function early(p) { var r = { get _shouldInitProactively() { return true; } }; page({ path: p, resolver: r }); return r._shouldInitProactively; }
  eq('only the sign-in page still opens it early', [early('/portal/tracker'), early('/portal/'), early('/portal/login'), early('/portal/login.html')], [false, false, true, true]);
  // It is a private name of the library: a new version has to be tried on a phone first (CLAUDE.md).
  var pages = fs.readdirSync(portal).filter(function (f) { return /\.html$/.test(f); });
  eq('every page loads Firebase 9.22.0', pages.filter(function (f) { return (src(f).match(/firebasejs\/[\d.]+/g) || []).some(function (v) { return v !== 'firebasejs/9.22.0'; }); }), []);

  // ── Every page ──
  var walled = pages.filter(function (f) { return src(f).indexOf('class="auth-pending"') !== -1 || /<body[^>]*auth-pending/.test(src(f)); });
  eq('there are walled pages', walled.length > 30, true);
  eq('wall.js is the first script of every walled page, above its stylesheets', walled.filter(function (f) { var t = src(f), w = t.search(/<script src="js\/wall\.js\?v=\d+"><\/script>/); return w === -1 || w !== t.indexOf('<script') || w > t.indexOf('rel="stylesheet"'); }), []);
  eq('and every page with the wall\'s style has the wall', pages.filter(function (f) { return src(f).indexOf('id="auth-wall"') !== -1 && walled.indexOf(f) === -1; }), []);
  eq('no page waits for Google\'s fonts', pages.filter(function (f) { return /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*">/.test(src(f)) && !/fonts\.googleapis\.com[^>]*media="print" onload="this\.media='all'">/.test(src(f)); }), []);
  // ── Tools from other sites, loaded when a button needs them (PortalAuth.loadTool) ──
  pg = page({ signin: 100 }).start(); await pg.pass(3000);
  var added = [], said = [], btn = pg.doc.createElement('button'), A = pg.box.PortalAuth;
  pg.doc.head = { appendChild: function (s) { added.push(s); } }; btn.textContent = 'Export to Excel';
  function state() { return [btn.disabled, btn.textContent]; }
  function ask(key, b) { A.loadTool(key, b).then(function (t) { said.push(t.is); }, function (e) { said.push(e.message); }); }
  eq('nothing is loaded before it is asked for', [added.length, typeof pg.box.XLSX], [0, 'undefined']);
  ask('xlsx', btn); ask('xlsx');
  eq('asked twice: one file, which the browser runs only when it is exactly this one', added.map(function (s) { return [s.src, s.integrity, s.crossOrigin]; }),
    [['https://cdn.sheetjs.com/xlsx-0.20.0/package/dist/xlsx.full.min.js', 'sha384-7hwyYzxURfZMLwHgvEKrYEmM5tX+1DVWK5iDR4R69bOQeY90Q8B8n9Cobuyqybhw', 'anonymous']]);
  eq('the button is off and says so until it is there', state(), [true, 'Loading…']);
  await pg.file('error', 'SCRIPT', added[0].src, true); added[0].onerror(); await settle();
  eq('it does not come: a sentence that says what to do, the button is back, and the wall says nothing', [said, state(), pg.look()[1], pg.top()],
    [['The Excel tool could not be loaded. Check your connection and try again.', 'The Excel tool could not be loaded. Check your connection and try again.'], [false, 'Export to Excel'], '', [0, '']]);
  said = []; ask('xlsx', btn); pg.box.XLSX = { is: 'excel' }; added[1].onload(); await settle();
  eq('the next press tries again, and gets it', [added.length, said, state()], [2, ['excel'], [false, 'Export to Excel']]);
  ask('xlsx', btn); eq('from then on nothing is loaded and the button stays on', [added.length, state()], [2, [false, 'Export to Excel']]);
  ask('jszip'); added[2].onload(); await settle(); eq('a file that came without its tool counts as not loaded', said.pop(), 'The zip tool could not be loaded. Check your connection and try again.');
  eq('the three tools', [added[2].src, /TOOLS = \{\s*xlsx: [^\n]*'sha384-[\w+/]{64}' \},\s*jszip: [^\n]*'sha384-[\w+/]{64}' \},\s*jsqr: [^\n]*'sha384-[\w+/]{64}' \}\s*\};/.test(AUTH)], ['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', true]);
  // What the pages ask scripts/site-parts.js for: the Excel tool on none of them, the zip tool on Standards, the same file and hash as above.
  var parts = fs.readFileSync(path.join(portal, '..', 'scripts', 'site-parts.js'), 'utf8');
  eq('no page asks for the Excel tool, and Standards alone for the zip tool', [pages.filter(function (f) { return /part:portal-scripts[^>]* xlsx/.test(src(f)); }), pages.filter(function (f) { return /part:portal-scripts[^>]* jszip/.test(src(f)); })], [[], ['standards.html']]);
  eq('the tag of the zip tool has the same file and hash', parts.indexOf('src="' + added[2].src + '" integrity="' + added[2].integrity + '" crossorigin="anonymous"') !== -1, true);

  eq('no page waits for the Excel tool; Standards still waits for the zip tool, which reads the slide deck', [pages.filter(function (f) { return /<script src="https:\/\/cdn\.sheetjs/.test(src(f)); }), pages.filter(function (f) { return /<script async[^>]*jszip/.test(src(f)); })], [[], []]);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
