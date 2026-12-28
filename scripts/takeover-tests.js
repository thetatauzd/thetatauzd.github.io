#!/usr/bin/env node
/**
 * The semester update takeover (PortalAuth.requireAuth in portal/js/auth.js), run for real in node against a stub
 * document, location, clock and Firebase. Checks Review Focus 1 and 2 of the Brother updates plan:
 *   - an exempt page (the update page, sign-in, pending, every voting page, and the live-event pages: the Event timer
 *     and Attendance, whatever its query) is never redirected, reads nothing and loads nothing;
 *   - a read that fails, is refused, hangs past 4 s or returns junk never redirects: the page loads;
 *   - an account with no STORED status (users/{uid} has none; getUserProfile would default it to active) is not asked;
 *   - a brother who must send is sent to /portal/update?return=<this page> once, with location.replace, by the SERVER clock;
 *   - the let-through flag (the update page could not take his update) holds the term and the time, and lets this tab
 *     go on only for that term (or any, when the page could not tell the term) and for 12 hours;
 *   - pages without ops-core.js load it on demand (same cache number as the page's auth.js).
 * Every name is invented. Never touches the live database.
 * Usage: node scripts/takeover-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var AUTH = fs.readFileSync(path.join(root, 'portal/js/auth.js'), 'utf8');
var CORE = fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function ok(name, cond) { eq(name, !!cond, true); }

var DAY = 86400000;
var T0 = Date.UTC(2027, 0, 10, 15, 0, 0);          // the phone's clock in most cases
var OPEN = { S27: { opensAt: '2027-01-01', opensAtMs: Date.UTC(2027, 0, 1, 5) } };

/**
 * A fresh page: auth.js (and ops-core.js unless opts.core === false) in a new context.
 * opts.path, opts.search, opts.hash: the address. opts.user: users/U1 (default an active brother).
 * opts.data: { path: value } the database holds. opts.deny: paths whose read is refused. opts.hang: paths whose read
 * never answers (until release(path, value)). opts.offset: the server clock offset in ms. opts.coreLoad: 'ok' | 'error' | 'hang'
 * for the on-demand ops-core.js. opts.session: sessionStorage contents.
 */
function page(opts) {
  opts = opts || {};
  var clock = opts.now == null ? T0 : opts.now, timers = [], nextId = 1;
  var log = { reads: [], replace: [], href: [], scripts: [], resolved: false, profile: null };
  var hung = {};
  // opts.signedOut: nobody is signed in on this device.
  var user = { uid: 'U1', email: 'u1@example.com', displayName: 'Rowan Vale' };
  var data = {
    'users/U1': opts.user === undefined ? { name: 'Rowan Vale', rollNumber: '501', role: 'member', status: 'active' } : opts.user,
    '.info/serverTimeOffset': opts.offset == null ? 0 : opts.offset
  };
  Object.keys(opts.data || {}).forEach(function (k) { data[k] = opts.data[k]; });
  function snap(v) { return { val: function () { return v === undefined ? null : JSON.parse(JSON.stringify(v)); }, exists: function () { return v != null; } }; }
  function ref(p) {
    return {
      once: function () {
        log.reads.push(p);
        if ((opts.deny || []).indexOf(p) !== -1) return Promise.reject(new Error('PERMISSION_DENIED: ' + p));
        if ((opts.hang || []).indexOf(p) !== -1) return new Promise(function (res) { hung[p] = function (v) { res(snap(v)); }; });
        return Promise.resolve(snap(data[p]));
      }
    };
  }
  var authObj = {
    currentUser: user,
    onAuthStateChanged: function (cb) { Promise.resolve().then(function () { cb(opts.signedOut ? null : user); }); return function () {}; },
    setPersistence: function () { return Promise.resolve(); }
  };
  var firebase = { auth: function () { return authObj; }, database: function () { return { ref: ref }; } };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };

  var head = { appendChild: function (s) {
    log.scripts.push(s.src);
    var how = opts.coreLoad || 'ok';
    if (how === 'hang') return s;
    Promise.resolve().then(function () {
      if (how === 'ok') { vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' }); s.onload(); } else s.onerror();
    });
    return s;
  } };
  var doc = {
    head: head,
    body: { classList: { add: function () {}, remove: function () {} }, insertBefore: function () {}, firstChild: null },
    getElementById: function () { return null; },
    createElement: function (t) { return { tagName: t }; },
    getElementsByTagName: function (t) {
      if (t !== 'script') return [];
      return ['https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js', 'js/firebase-config.js?v=57', 'js/auth.js?v=57']
        .map(function (src) { return { src: 'http://localhost:8080/portal/' + src, getAttribute: function () { return src; } }; });
    }
  };
  var loc = {
    pathname: opts.path || '/portal/tracker', search: opts.search || '', hash: opts.hash || '',
    replace: function (u) { log.replace.push(u); }
  };
  Object.defineProperty(loc, 'href', { get: function () { return 'http://localhost:8080' + loc.pathname + loc.search + loc.hash; }, set: function (u) { log.href.push(u); } });
  var store = {};
  Object.keys(opts.session || {}).forEach(function (k) { store[k] = String(opts.session[k]); });
  var sessionStorage = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); } };
  function FakeDate(v) { return v === undefined ? new Date(clock) : new Date(v); }
  FakeDate.now = function () { return clock; };
  FakeDate.UTC = Date.UTC;
  var ctx = {
    console: console, firebase: firebase, document: doc, location: loc, sessionStorage: sessionStorage, Date: FakeDate,
    Promise: Promise, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, Error: Error,
    isFinite: isFinite, isNaN: isNaN, parseInt: parseInt, encodeURIComponent: encodeURIComponent, decodeURIComponent: decodeURIComponent,
    addEventListener: function () {},
    setTimeout: function (fn, ms) { var id = nextId++; timers.push({ id: id, at: clock + (ms || 0), fn: fn }); return id; },
    clearTimeout: function (id) { timers = timers.filter(function (t) { return t.id !== id; }); }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.core !== false) vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(AUTH, ctx, { filename: 'portal/js/auth.js' });

  function flush() { return new Promise(function (r) { setImmediate(r); }).then(function () { return new Promise(function (r) { setImmediate(r); }); }); }
  /** Moves the fake clock on by ms, running each timer that falls due (and the promise work after it). */
  function advance(ms) {
    var end = clock + ms;
    function step() {
      var due = timers.filter(function (t) { return t.at <= end; }).sort(function (a, b) { return a.at - b.at; })[0];
      if (!due) { clock = end; return flush(); }
      timers = timers.filter(function (t) { return t !== due; });
      clock = due.at; due.fn();
      return flush().then(step);
    }
    return flush().then(step);
  }
  var api = {
    log: log, ctx: ctx, advance: advance, flush: flush, session: store,
    release: function (p, v) { if (hung[p]) hung[p](v); return flush(); },
    start: function (reqOpts) {
      ctx.PortalAuth.requireAuth(reqOpts).then(function (p) { log.resolved = true; log.profile = p; });
      return flush().then(flush);
    }
  };
  return api;
}

/** The data for a brother who must send: S27 open, no update. */
function mustSend(extra) {
  var d = { updateWindows: OPEN };
  Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
  return d;
}
function takeoverReads(reads) { return reads.filter(function (p) { return p !== 'users/U1'; }); }

var VOTING = ['/portal/voting', '/portal/voting.html', '/portal/standards', '/portal/regent', '/portal/history', '/portal/chapter-results', '/portal/chapter-results.html', '/portal/voting/'];
var OTHER_EXEMPT = ['/portal/update', '/portal/update.html', '/portal/login', '/portal/pending'];
// The live-event pages: the Event timer everyone follows, and roll call. The window opens right before the first chapter.
var LIVE_EXEMPT = ['/portal/timer', '/portal/timer.html', '/portal/attendance', '/portal/attendance.html', '/portal/attendance/'];
function upd(p) { return '/portal/update?return=' + encodeURIComponent(p); }

var chain = Promise.resolve();
function test(fn) { chain = chain.then(fn); }

// ── 1. Exempt pages: never redirected, nothing read, nothing loaded (Review Focus 2) ──
VOTING.concat(OTHER_EXEMPT, LIVE_EXEMPT).forEach(function (p) {
  [false, true].forEach(function (core) {
    test(function () {
      var pg = page({ path: p, search: '?code=AB12&x=1', hash: '#top', data: mustSend(), core: core });
      return pg.start({ redirect: true }).then(function () { return pg.advance(20000); }).then(function () {
        eq('exempt ' + p + '?code=AB12 (' + (core ? 'with' : 'without') + ' ops-core.js): never redirected, loads at once, reads and loads nothing more',
          [pg.log.replace, pg.log.href, pg.log.resolved, takeoverReads(pg.log.reads), pg.log.scripts], [[], [], true, [], []]);
      });
    });
  });
});
test(function () {
  var pg = page({ path: '/portal/voting', search: '?return=/portal/tracker', data: mustSend(), core: false });
  return pg.start({ redirect: true }).then(function () {
    eq('exempt: a voting page with any query (even return=) is left alone', [pg.log.replace, pg.log.resolved], [[], true]);
  });
});

// Signed out: the whole address comes along to the sign-in page, the #part too (the minutes link in the Scribe's email).
test(function () {
  var pg = page({ path: '/portal/minutes', search: '?term=S27', hash: '#m-abc', signedOut: true });
  return pg.start({ redirect: true }).then(function () {
    eq('signed out: the sign-in page gets the whole address back', pg.log.href, ['login?redirect=' + encodeURIComponent('/portal/minutes?term=S27#m-abc')]);
  });
});

// Every portal page: the takeover's own exempt check (before ops-core.js loads) agrees with OpsCore.isUpdateExempt.
test(function () {
  var coreCtx = { window: null }; coreCtx.window = coreCtx; vm.createContext(coreCtx); vm.runInContext(CORE, coreCtx);
  var pages = fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f); }).map(function (f) { return f.replace(/\.html$/, ''); });
  pages = pages.concat(['update', 'login', 'pending', 'voting', 'standards', 'regent', 'history', 'chapter-results', 'brother-updates', 'resume-bank', 'timer', 'attendance']);
  var mismatch = [];
  return pages.reduce(function (pr, name) {
    return pr.then(function () {
      var addr = '/portal/' + (name === 'index' ? '' : name);
      var pg = page({ path: addr, search: '?code=1', data: mustSend(), core: false });
      return pg.start({}).then(function () {
        var exempt = coreCtx.OpsCore.isUpdateExempt(addr);
        var skippedEarly = pg.log.scripts.length === 0;
        if (exempt !== skippedEarly || exempt === (pg.log.replace.length === 1)) mismatch.push(name);
      });
    });
  }, Promise.resolve()).then(function () {
    eq('every portal page: skipped before loading ops-core.js exactly when OpsCore.isUpdateExempt says so, redirected otherwise', mismatch, []);
  });
});

// ── 2. A brother who must send is sent to the update page, once (by the server clock) ──
test(function () {
  var pg = page({ path: '/portal/tracker', search: '?term=F26', hash: '#dues', data: mustSend() });
  return pg.start({ page: 'tracker' }).then(function () {
    eq('must send: location.replace to /portal/update?return=<this page> (an absolute path), once', pg.log.replace, [upd('/portal/tracker?term=F26#dues')]);
    eq('must send: no history entry is pushed (href is never set)', pg.log.href, []);
    eq('must send: the page stays behind the wall while the browser leaves', pg.log.resolved, false);
    eq('must send: reads the windows, the server clock and his update for the newest open term', takeoverReads(pg.log.reads).sort(), ['.info/serverTimeOffset', 'updateWindows', 'updates/S27/U1']);
    return pg.advance(9999);
  }).then(function () {
    eq('must send: still waiting just under 10 s', [pg.log.resolved, pg.log.replace.length], [false, 1]);
    return pg.advance(1);
  }).then(function () {
    eq('must send: if the browser has not left after 10 s, the page loads anyway (never stuck on the spinner)', [pg.log.resolved, pg.log.replace.length], [true, 1]);
  });
});
test(function () {
  var pg = page({ path: '/portal/', data: mustSend() });
  return pg.start({ page: '', forcePortalHome: true }).then(function () {
    eq('must send: from the portal home', pg.log.replace, [upd('/portal/')]);
  });
});
test(function () {
  var pg = page({ path: '/portal/treasurer', data: mustSend(), user: { name: 'Sam Sample', rollNumber: '502', role: 'admin', status: 'coop', perms: { finance: true } } });
  return pg.start({ page: 'finance' }).then(function () {
    eq('must send: an officer or admin who is a brother is asked too (co-op)', pg.log.replace.length, 1);
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), user: { name: 'Pat Pledge', rollNumber: '', role: 'member', status: 'pnm' } });
  return pg.start({}).then(function () { eq('a pledge is not sent to the update page, but knows it is open', [pg.log.replace.length, pg.log.profile && pg.log.profile.updateTerm], [0, 'S27']); });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend({ updateWindows: { F26: { opensAtMs: Date.UTC(2026, 7, 1), closesAtMs: OPEN.S27.opensAtMs }, S27: OPEN.S27 } }) });
  return pg.start({}).then(function () {
    eq('newest open term: F26 closed when S27 opened, so his S27 update is read', takeoverReads(pg.log.reads).filter(function (p) { return /^updates\//.test(p); }), ['updates/S27/U1']);
  });
});

// The server clock decides, like the rules: a phone set ahead or behind changes nothing.
test(function () {
  var pg = page({ path: '/portal/tracker', now: OPEN.S27.opensAtMs - DAY, offset: DAY + 1000, data: mustSend() });
  return pg.start({}).then(function () { eq('server clock: the phone says not yet open, the server says open: sent to the update page', pg.log.replace.length, 1); });
});
test(function () {
  var pg = page({ path: '/portal/tracker', now: OPEN.S27.opensAtMs + DAY, offset: -2 * DAY, data: mustSend() });
  return pg.start({}).then(function () {
    eq('server clock: the phone says open (set a day ahead), the server says not yet: not sent, and the update is not even read',
      [pg.log.replace, pg.log.resolved, takeoverReads(pg.log.reads).filter(function (p) { return /^updates\//.test(p); })], [[], true, []]);
  });
});

// ── 3. Nothing to do ──
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend({ 'updates/S27/U1': { status: 'active', submittedAt: '2027-01-02T10:00:00Z' } }) });
  return pg.start({}).then(function () {
    eq('already sent: the page loads', [pg.log.replace, pg.log.resolved], [[], true]);
    eq('already sent: the profile carries the open term (the menu shows Semester update)', pg.log.profile && pg.log.profile.updateTerm, 'S27');
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), user: { name: 'Al Alum', rollNumber: '400', role: 'member', status: 'alumnus' } });
  return pg.start({}).then(function () {
    eq('alumni: never asked, his update is not read, no menu link', [pg.log.replace, pg.log.resolved, takeoverReads(pg.log.reads).filter(function (p) { return /^updates\//.test(p); }), pg.log.profile.updateTerm], [[], true, [], undefined]);
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: { updateWindows: { S27: { opensAt: '2027-02-01', opensAtMs: Date.UTC(2027, 1, 1) } } } });
  return pg.start({}).then(function () {
    eq('no open window: the page loads, no update read, no menu link', [pg.log.replace, pg.log.resolved, takeoverReads(pg.log.reads).sort(), pg.log.profile.updateTerm], [[], true, ['.info/serverTimeOffset', 'updateWindows'], undefined]);
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), user: { name: 'New Person', role: 'pending' } });
  return pg.start({}).then(function () {
    // The windows are asked for with the profile, before his role is known; the rules refuse them to him.
    eq('pending sign-up: sent to pending as before, the takeover reads nothing more', [pg.log.href, pg.log.replace, takeoverReads(pg.log.reads)], [['pending'], [], ['updateWindows']]);
  });
});

// ── 4. A read that fails never redirects: the page loads (Review Focus 1) ──
[
  ['the windows read is refused (the rules are not published yet)', { deny: ['updateWindows'] }],
  ['the server clock read fails', { deny: ['.info/serverTimeOffset'] }],
  ['his update read is refused', { deny: ['updates/S27/U1'] }],
  ['the windows are junk (a string)', { data: { updateWindows: 'open' } }],
  ['the window has no opening time', { data: { updateWindows: { S27: { opensAt: '2027-01-01' } } } }],
  ['the window opens at a text time', { data: { updateWindows: { S27: { opensAt: '2027-01-01', opensAtMs: '1' } } } }],
  ['the server offset is junk', { offset: 'soon' }],
  ['ops-core.js cannot be loaded (page without it)', { core: false, coreLoad: 'error' }]
].forEach(function (c) {
  test(function () {
    var o = c[1]; o.path = '/portal/tracker';
    if (!o.data) o.data = mustSend();
    var pg = page(o);
    return pg.start({}).then(function () {
      eq('failed read: ' + c[0] + ': no redirect, the page loads', [pg.log.replace, pg.log.href, pg.log.resolved], [[], [], true]);
    });
  });
});
[
  ['the windows read never answers', { hang: ['updateWindows'] }, 'updateWindows', OPEN],
  ['his update read never answers', { hang: ['updates/S27/U1'] }, 'updates/S27/U1', null],
  ['the server clock read never answers', { hang: ['.info/serverTimeOffset'] }, '.info/serverTimeOffset', 0]
].forEach(function (c) {
  test(function () {
    var o = c[1]; o.path = '/portal/tracker'; o.data = mustSend();
    var pg = page(o);
    return pg.start({}).then(function () {
      eq('slow read: ' + c[0] + ': still waiting before 4 s', pg.log.resolved, false);
      return pg.advance(3999);
    }).then(function () {
      eq('slow read: ' + c[0] + ': still waiting at 3.999 s', pg.log.resolved, false);
      return pg.advance(1);
    }).then(function () {
      eq('slow read: ' + c[0] + ': the page loads at 4 s', [pg.log.resolved, pg.log.replace], [true, []]);
      return pg.release(c[2], c[3]);
    }).then(function () {
      eq('slow read: ' + c[0] + ': an answer after the page loaded never redirects', pg.log.replace, []);
    });
  });
});
test(function () {
  var pg = page({ path: '/portal/portal-links', data: mustSend(), core: false, coreLoad: 'hang' });
  return pg.start({}).then(function () { return pg.advance(4000); }).then(function () {
    eq('slow read: ops-core.js never arrives: the page loads at 4 s', [pg.log.resolved, pg.log.replace], [true, []]);
  });
});

// ── 5. Pages without ops-core.js load it on demand ──
test(function () {
  var pg = page({ path: '/portal/portal-links', data: mustSend(), core: false });
  return pg.start({}).then(function () {
    eq('on demand: a page without ops-core.js loads it once, with the page\'s own cache number', pg.log.scripts, ['/portal/js/ops-core.js?v=57']);
    eq('on demand: then the takeover runs as usual', pg.log.replace, [upd('/portal/portal-links')]);
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend() });
  return pg.start({}).then(function () { eq('on demand: a page that loads ops-core.js itself loads nothing more', pg.log.scripts, []); });
});

// ── 6. The update page let him go on (it could not load, or the database refused his send): no takeover for this
// tab, for that term (any term when the page could not tell which) and for 12 hours ──
var HOUR = 3600000;
function skip(term, at) { return JSON.stringify({ term: term, at: at }); }
[
  ['set just now for the open term', skip('S27', T0), 0],
  ['set 11 h 59 min ago', skip('S27', T0 - 12 * HOUR + 60000), 0],
  ['set when the page could not tell the term (no term)', skip(null, T0 - HOUR), 0],
  ['set exactly 12 h ago', skip('S27', T0 - 12 * HOUR), 1],
  ['set two days ago', skip('S27', T0 - 2 * DAY), 1],
  ['set for an earlier term (F26)', skip('F26', T0), 1],
  ['set in the future (the phone\'s clock moved back)', skip('S27', T0 + HOUR), 1],
  ['the old flag that held only "1"', '1', 1],
  ['junk', '{"term":', 1]
].forEach(function (c) {
  test(function () {
    var pg = page({ path: '/portal/tracker', data: mustSend(), session: { 'updateSkip:U1': c[1] } });
    return pg.start({}).then(function () {
      eq('let through, ' + c[0] + ': ' + (c[2] ? 'sent to the update page again' : 'this tab is not sent back'), [pg.log.replace.length, c[2] ? true : pg.log.resolved], [c[2], true]);
    });
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), session: { 'updateSkip:SOMEONE_ELSE': skip('S27', T0) } });
  return pg.start({}).then(function () { eq('let through: only for the brother it was set for', pg.log.replace.length, 1); });
});
test(function () {
  var pg = page({ path: '/portal/update', data: mustSend() });
  return pg.start({ page: 'update' }).then(function () {
    pg.ctx.PortalAuth.letThroughUpdate('U1', 'S27');
    eq('letThroughUpdate(uid, term) sets the tab flag with the term and the time', JSON.parse(pg.session['updateSkip:U1']), { term: 'S27', at: T0 });
    pg.ctx.PortalAuth.letThroughUpdate('U1');
    eq('letThroughUpdate(uid) with no term stores none', JSON.parse(pg.session['updateSkip:U1']), { term: null, at: T0 });
    pg.ctx.PortalAuth.letThroughUpdate('U1', 'nonsense');
    eq('letThroughUpdate with a term that is not a term code stores none', JSON.parse(pg.session['updateSkip:U1']).term, null);
  });
});

// ── 6b. An account with no STORED status is not asked (getUserProfile gives it 'active'; the record has none) ──
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), user: { name: 'Shared Account', rollNumber: '', role: 'member' } });
  return pg.start({}).then(function () {
    eq('no stored status: never sent to the update page, his update is not read, no menu link',
      [pg.log.replace, pg.log.resolved, takeoverReads(pg.log.reads), (pg.log.profile || {}).updateTerm, (pg.log.profile || {}).status], [[], true, ['updateWindows'], undefined, 'active']);
  });
});
test(function () {
  var pg = page({ path: '/portal/tracker', data: mustSend(), user: { name: 'Shared Account', rollNumber: '', role: 'member', status: '' } });
  return pg.start({}).then(function () { eq('an empty stored status counts as none: not asked', pg.log.replace, []); });
});

// ── 7. openUpdate and serverNow, for the update page ──
test(function () {
  var pg = page({ path: '/portal/update', data: mustSend(), offset: 5000 });
  return pg.start({ page: 'update' }).then(function () { return pg.ctx.PortalAuth.openUpdate(); }).then(function (r) {
    eq('openUpdate: the newest open term and its window, by the server clock', [r.term, r.windowRec.opensAt, r.nowMs], ['S27', '2027-01-01', T0 + 5000]);
  });
});
test(function () {
  var pg = page({ path: '/portal/update', deny: ['updateWindows'] });
  return pg.start({ page: 'update' }).then(function () { return pg.ctx.PortalAuth.openUpdate().then(function () { return 'resolved'; }, function () { return 'rejected'; }); }).then(function (r) {
    eq('openUpdate: a refused read rejects (the page decides what to show)', r, 'rejected');
  });
});

// The code is plain ES5 (the project rule).
test(function () {
  var part = AUTH.slice(AUTH.indexOf('// ── Semester update takeover'), AUTH.indexOf('global.PortalAuth'));
  ok('the takeover code is plain ES5 (no arrow functions, let, const, classes or template strings)', part.length > 200 && !/=>|`|^\s*(let|const|class)\s/m.test(part));
});

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
