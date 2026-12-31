#!/usr/bin/env node
/**
 * The sign-in page's ?redirect= (portal/login.html), run for real in node: the page's own inline script with the real
 * ops-core.js, a stub document, location, PortalAuth and Firebase. After sign-in (or on load, for a brother who is
 * already signed in) the page follows ?redirect= only to a portal page on this site: never another site, a
 * protocol-relative address or a javascript: address that would run in the site's origin. Pending accounts still go
 * to pending and admins to admin. While the account is read the page says so; an account that could not be read is not a
 * new sign-up: no form, a message and Reload. The sign-up form says which Google account it is for, and "Use another
 * account" signs out and starts over without a reload, and an answer for the first account that comes late changes nothing
 * (that part with the real roster.js, on the small test DOM). The chapter roll is asked at the script, by roll number and
 * by name, and the form works typed by hand when it does not answer; auth.js has Google ask which account every time.
 * Every name is invented. Never touches the live database.
 * Usage: node scripts/login-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js');

var root = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(root, 'portal/login.html'), 'utf8');
var CORE = fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

// The page's own script: the inline <script> block (the one with no src).
var inline = (HTML.match(/<script>([\s\S]*?)<\/script>/g) || []).map(function (s) { return s.replace(/^<script>|<\/script>$/g, ''); });
if (inline.length !== 1) { console.error('Expected one inline <script> in portal/login.html, found ' + inline.length); process.exit(2); }

/**
 * A fresh sign-in page. opts.search: the address's query. opts.profile: users/{uid} (null: no record yet).
 * opts.core: false to leave ops-core.js out (it failed to load). opts.auth: false to leave auth.js out. opts.read: what
 * the account read does ('refuse': fails, 'hang': never answers). opts.ms: how far the clock moves. opts.back: then Back
 * to the page as the browser kept it. opts.accounts: uid -> its record, for a test with more than one account. opts.then:
 * goes on with the page, given { el, see, radios, click(id, who
 * Google's window gives), signIn(who, or null: as another tab does it), clock() (runs every timer), late (reads to answer) }.
 * Resolves with { href, reads, reloads, see } once the page has decided; see is what is on the screen, of the Google
 * button, the sign-up form, the waiting text, the error and Reload.
 */
function page(opts) {
  var els = {};
  var timers = [], shown = {}, reads = 0, reloads = 0, sent = [], notJoin = [{ gone: false, classList: { add: function () { notJoin[0].gone = true; } } }];
  function el(id) {
    if (els[id]) return els[id];
    var hidden = new RegExp('class="[^"]*\\bhidden\\b[^"]*"[^>]*id="' + id + '"|id="' + id + '"[^>]*class="[^"]*\\bhidden\\b').test(HTML);
    return (els[id] = { id: id, value: '', placeholder: '', textContent: '', listeners: {}, hidden: function () { return hidden; },
      classList: { add: function () { hidden = true; }, remove: function () { hidden = false; }, toggle: function (c, on) { hidden = !!on; } },
      addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); } });
  }
  var loc = { search: opts.search || '', href: '', reload: function () { reloads++; } };
  var authCb = null;
  var user = { uid: 'U1', email: 'u1@example.com', displayName: 'Rowan Vale' }, picks = user, late = [];
  var radios = ['active', 'pnm', 'alumnus'].map(function (v) { return { value: v, checked: false, addEventListener: function () {} }; });
  function signIn(u) { user = u; authCb(u); }
  function see() {
    return [!el('btn-google').hidden() && !el('btn-google').disabled, !el('register-form').hidden(),
      el('login-wait').hidden() ? '' : el('login-wait').textContent, el('login-error').hidden() ? '' : el('login-error').textContent, !el('btn-reload').hidden()];
  }
  var ctx = {
    console: { error: function () {}, log: console.log }, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
    Math: Math, Date: Date, Error: Error, isFinite: isFinite, decodeURIComponent: decodeURIComponent, encodeURIComponent: encodeURIComponent,
    location: loc, addEventListener: function (t, fn) { shown[t] = fn; },
    setTimeout: function (fn, ms) { return timers.push({ at: ms, fn: fn }); }, clearTimeout: function (i) { if (i) timers[i - 1].fn = null; },
    document: { getElementById: el, querySelector: function () { return radios.filter(function (r) { return r.checked; })[0] || null; }, querySelectorAll: function (sel) { return sel === '.not-join' ? notJoin : radios; } },
    PortalAuth: {
      getUserProfile: function (uid) {
        reads++;
        if (opts.accounts) return opts.accounts[uid] === 'late' ? new Promise(function (ok) { late.push(ok); }) : Promise.resolve(opts.accounts[uid] || null);
        if (opts.read === 'hang') return new Promise(function () {});
        if (opts.read === 'refuse') return Promise.reject(new Error('PERMISSION_DENIED'));
        return Promise.resolve(opts.profile === undefined ? { name: 'Rowan Vale', role: 'member', status: 'active' } : opts.profile);
      },
      signInWithGoogle: function () { return Promise.resolve().then(function () { signIn(picks); return { user: picks }; }); },
      signOut: function () { if (opts.signOut === 'refuse') return Promise.reject(new Error('')); signIn(null); return Promise.resolve(); },
      registerBrother: function (uid, email, name, roll, kind) { sent.push([uid, name, roll, kind]); return Promise.resolve(); }
    },
    firebase: { auth: function () { return { currentUser: user, onAuthStateChanged: function (fn) { authCb = fn; } }; } }
  };
  if (opts.auth === false) delete ctx.PortalAuth;
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.core !== false) vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(inline[0], ctx, { filename: 'portal/login.html#inline' });
  function settle() { return new Promise(function (r) { setImmediate(r); }).then(function () { return new Promise(function (r) { setImmediate(r); }); }); }
  if (opts.auth !== false) {
    // The Google button: the library tells the listener too.
    if (opts.click) el('btn-google').listeners.click[0]();
    else authCb(opts.signedOut ? null : user);
  }
  return settle().then(function () {
    timers.forEach(function (t) { if (t.fn && t.at <= (opts.ms || 0)) t.fn(); });
    if (opts.back) shown.pageshow({ persisted: true });
    return opts.then && opts.then({ el: el, sent: sent, notJoin: notJoin, href: function () { return loc.href; }, see: see, radios: radios, settle: settle, late: late, signIn: function (u) { signIn(u); return settle(); },
      click: function (id, as) { if (as) picks = as; el(id).listeners.click[0](); return settle(); }, clock: function () { timers.forEach(function (t) { if (t.fn) t.fn(); }); } });
  }).then(function () {
    return { href: loc.href, reads: reads, reloads: reloads, see: see() };
  });
}

function q(v) { return '?redirect=' + encodeURIComponent(v); }

var cases = [
  // [name, opts, expected href]
  ['a voting page with its code is followed', { search: q('/portal/voting?code=AB12') }, '/portal/voting?code=AB12'],
  ['the update page with its own ?return= is followed', { search: q('/portal/update?return=%2Fportal%2Ftracker') }, '/portal/update?return=%2Fportal%2Ftracker'],
  ['a portal page with a query is followed', { search: q('/portal/tracker?term=F26') }, '/portal/tracker?term=F26'],
  ['no ?redirect= goes to the portal', { search: '' }, '/portal'],
  ['a #part of the address is kept', { search: q('/portal/minutes?term=S27#m-abc') }, '/portal/minutes?term=S27#m-abc'],
  ['a javascript: address that names the portal is never followed', { search: '?redirect=javascript%3Aalert(document.domain)%2F%2Fportal' }, '/portal/'],
  ['a javascript: address in mixed case is never followed', { search: q('JaVaScRiPt:alert(1)//portal/') }, '/portal/'],
  ['another site with /portal in its path is never followed', { search: q('https://evil.example/portal') }, '/portal/'],
  ['a protocol-relative address is never followed', { search: q('//evil.example/portal/') }, '/portal/'],
  ['a backslash address is never followed', { search: q('/\\evil.example/portal') }, '/portal/'],
  ['a data: address is never followed', { search: q('data:text/html,portal') }, '/portal/'],
  ['a path that only contains "portal" is never followed', { search: q('/x/portal') }, '/portal/'],
  ['a way out of the folder is never followed', { search: q('/portal/../index.html') }, '/portal/'],
  ['a ?redirect= that is not encoded at all is never followed', { search: '?redirect=https://evil.example/portal' }, '/portal/'],
  ['the Google button follows the same rule', { search: q('https://evil.example/portal'), click: true }, '/portal/'],
  ['the Google button keeps a voting page', { search: q('/portal/voting?code=AB12'), click: true }, '/portal/voting?code=AB12'],
  ['ops-core.js missing: a hostile ?redirect= still goes to the portal', { search: q('https://evil.example/portal'), core: false }, '/portal'],
  ['a pending account goes to pending, whatever ?redirect= says', { search: q('/portal/voting?code=AB12'), profile: { role: 'pending' } }, 'pending'],
  ['an admin goes to admin, whatever ?redirect= says', { search: q('javascript:alert(1)//portal'), profile: { role: 'admin' } }, 'admin'],
  ['no users record: no redirect (the sign-up form shows)', { search: q('/portal/tracker'), profile: null }, '']
];

var chain = Promise.resolve();
cases.forEach(function (c) {
  chain = chain.then(function () { return page(c[1]).then(function (r) { eq(c[0], r.href, c[2]); }); });
});
var SLOW = 'This is taking longer than usual. Your connection may be weak. You can wait or reload.';
var FAILED = 'We could not load your account. Reload to try again.';
[
  ['signed out: the Google button and nothing else', { signedOut: true }, [true, false, '', '', false], 0],
  ['no record yet: the sign-up form', { profile: null }, [false, true, '', '', false], 1],
  ['reading the account: said at once, and the button waits', { read: 'hang' }, [false, false, 'Loading your account…', '', false], 1],
  ['after the Google button: the same, read once', { read: 'hang', click: true }, [false, false, 'Loading your account…', '', false], 1],
  ['10 s without an answer: the message and Reload', { read: 'hang', ms: 10000 }, [false, false, SLOW, '', true], 1],
  ['the read is refused: a message and Reload, never the sign-up form', { read: 'refuse' }, [true, false, '', FAILED, true], 1],
  ['refused after the Google button: the same', { read: 'refuse', click: true }, [true, false, '', FAILED, true], null],
  ['answered in time: no message later', { ms: 60000 }, [false, false, 'Loading your account…', '', false], 1],
  ['auth.js did not load: said at once', { auth: false }, [false, false, '', 'Part of the page did not load. Reload to try again.', true], 0]
].forEach(function (c) {
  chain = chain.then(function () { return page(c[1]).then(function (r) { eq(c[0], [r.see, c[3] === null ? null : r.reads], [c[2], c[3]]); }); });
});
chain = chain.then(function () { return page({ back: true }); }).then(function (r) { eq('Back to the page as the browser kept it: starts over instead of waiting for ever', r.reloads, 1); })
  .then(function () { return page({ signedOut: true, back: true }); }).then(function (r) { eq('Back to it signed out: left alone', r.reloads, 0); });

// ── Two Google accounts ──
var USC = { uid: 'U1', email: 'rowan@school.example', displayName: 'Rowan Vale' }, HOME = { uid: 'U2', email: 'rv <b>@example.com', displayName: 'R. V.' };
var START = [true, false, '', '', false], FORM = [false, true, '', '', false];
function who(email) { return 'Signed in as ' + email + '. If you already have an account under another address, use that one.'; }
function form(h) { return [h.el('reg-who').textContent, h.el('reg-name').value, h.el('reg-roll').value, h.el('reg-lookup-status').hidden() ? '' : h.el('reg-lookup-status').textContent, h.radios.filter(function (r) { return r.checked; }).length]; }
/** Fills the form in, with what the chapter roll said. */
function fillIn(h) { h.el('reg-roll').value = '501'; h.el('reg-lookup-status').textContent = 'Matched Rowan Vale (roll #501).'; h.el('reg-lookup-status').classList.remove('hidden'); h.radios[1].checked = true; }
/** The Brother List script, pretended: asked (what it got), waits (the answers held back while hold is on), down (it cannot be reached). */
function rollScript() {
  var s = { asked: [], waits: [], hold: false, down: false }, ROLL = [['501', 'Rowan Vale'], ['502', 'R. V.']];
  s.fetch = function (url, o) {
    var q = JSON.parse(o.body); s.asked.push(q);
    var hit = ROLL.filter(function (r) { return r[0] === q.rollNumber || (!q.rollNumber && r[1] === q.name); })[0];
    if (s.down) return Promise.reject(new Error('Failed to fetch'));
    var answer = { json: function () { return Promise.resolve(hit ? { ok: true, found: true, rollNumber: hit[0], rollAsListed: hit[0], name: hit[1] } : { ok: true, found: false }); } };
    return new Promise(function (ok) { if (s.hold) s.waits.push(function () { ok(answer); }); else ok(answer); });
  };
  s.resume = function () { s.hold = false; s.waits.splice(0).forEach(function (f) { f(); }); return Page.settle(); };
  return s;
}
/** The whole page with the real roster.js. The first account is signed in; the Google button gives the second. submits: { yes, no } of each sign-up, sent: what each one had in it. */
function wholePage(script) {
  var user = USC, tell = null, submits = [], sent = [], db = makeDb({});
  function be(u) { user = u; tell(u); }
  return Page.open('login', db, 'U1', {
    auth: { getUserProfile: function () { return Promise.resolve(null); }, signOut: function () { be(null); return Promise.resolve(); }, signInWithGoogle: function () { be(HOME); return Promise.resolve({ user: HOME }); },
      registerBrother: function (uid, email, name, roll) { sent.push([name, roll]); return new Promise(function (yes, no) { submits.push({ yes: yes, no: no }); }); } },
    before: function (b) { b.fetch = script.fetch; b.firebase.auth = function () { return { currentUser: user && Object.assign({ getIdToken: function () { return Promise.resolve('token of ' + user.uid); } }, user), onAuthStateChanged: function (f) { tell = f; f(user); } }; }; }
  }).then(function (p) {
    p.submits = submits; p.sent = sent;
    p.state = function () { return [p.text('reg-who').split(' ')[3], p.$('reg-name').value, p.$('reg-roll').value, p.hidden('reg-lookup-status') ? '' : p.text('reg-lookup-status'), p.hidden('login-error') ? '' : p.text('login-error'), p.went]; };
    p.submit = function () { p.$('reg-roll').value = '501'; p.all('input[name="reg-kind"]')[0].checked = true; return p.click('btn-submit-register'); };
    p.other = function () { return p.click('btn-other-account').then(function () { return p.click('btn-google'); }); };
    return p;
  });
}
async function lateAnswers() {
  var s = rollScript(), second = ['rv', 'R. V.', '', '', '', []];
  var p = await wholePage(s);
  p.$('reg-name').fire('blur'); await Page.settle();
  eq('the chapter roll fills in the roll number', p.state(), ['rowan@school.example.', 'Rowan Vale', '501', 'Matched Rowan Vale (roll #501).', '', []]);
  eq('... asked at the script with the sign-in, and nothing read from the database', [s.asked, p.reads], [[{ action: 'lookup', name: 'Rowan Vale', idToken: 'token of U1' }], []]);
  p = await wholePage(s); s.asked = []; p.$('reg-name').value = ''; p.$('reg-roll').value = '502'; p.$('reg-roll').fire('blur'); await Page.settle();
  eq('and the name by the roll number', [p.state().slice(1, 4), s.asked, p.reads], [['R. V.', '502', 'Matched R. V. (roll #502).'], [{ action: 'lookup', rollNumber: '502', idToken: 'token of U1' }], []]);
  p = await wholePage(s); p.$('reg-roll').value = '999'; p.$('reg-roll').fire('blur'); await Page.settle();
  eq('a roll number that is not on the chapter roll: said, and the name stays', p.state().slice(1, 4), ['Rowan Vale', '999', "That roll number isn't on the chapter roll. Check it, or just type your name."]);
  s = rollScript(); s.down = true; p = await wholePage(s); p.$('reg-name').fire('blur'); await Page.settle();
  eq('the script does not answer: nothing is filled in and nothing is said', p.state(), ['rowan@school.example.', 'Rowan Vale', '', '', '', []]);
  p.$('reg-name').value = 'Rowan Q Vale'; await p.submit();
  eq('... and the form typed by hand is sent as it is', p.sent, [['Rowan Q Vale', '501']]);
  s = rollScript(); p = await wholePage(s); s.hold = true;
  p.$('reg-name').fire('blur'); await p.other();   // tapping the button takes the focus off the name
  eq('Use another account while the chapter roll is asked: the second form', p.state(), second);
  p.$('reg-name').fire('blur'); await Page.settle(); eq('... which can ask too', p.state()[3], 'Checking the chapter roll…');
  await s.resume();
  eq('... and gets its own answer, not the one for the first account', p.state(), ['rv', 'R. V.', '502', 'Matched R. V. (roll #502).', '', []]);
  p = await wholePage(s); s.hold = true; p.$('reg-name').fire('blur'); await p.other(); await s.resume();
  eq('an answer for the first account alone: nothing of it in the second form', p.state(), second);
  p = await wholePage(s); await p.submit(); await p.other(); p.submits[0].no(new Error('PERMISSION_DENIED')); await Page.settle();
  eq('a sign-up of the first account refused later: not said on the second form', p.state(), second);
  p = await wholePage(s); await p.submit(); await p.other(); p.submits[0].yes(); await Page.settle();
  eq('... or taken later: the second form stays', p.state(), second);
  await p.submit(); p.submits[1].no(new Error('No connection.')); await Page.settle(); eq('its own sign-up: refused is said', p.state().slice(4), ['No connection.', []]);
  await p.submit(); p.submits[2].yes(); await Page.settle(); eq('... and taken goes on to pending', p.state().slice(4), ['', ['pending']]);
}
chain = chain.then(function () {
  return page({ profile: null, accounts: { U2: { role: 'member' } }, search: q('/portal/tracker'), then: function (h) {
    eq('the sign-up form says whose account it is', [h.see(), form(h)], [FORM, [who('u1@example.com'), 'Rowan Vale', '', '', 0]]);
    fillIn(h);
    return h.click('btn-other-account').then(function () {
      eq('Use another account: signed out, the Google button again, and nothing left of the first account', [h.see(), form(h)], [START, ['', '', '', '', 0]]);
      return h.click('btn-google', HOME);
    });
  } });
}).then(function (r) { eq('the second account has a record: it goes on without a reload, read once', [r.href, r.reads, r.reloads, r.see], ['/portal/tracker', 2, 0, [false, false, 'Loading your account…', '', false]]); });
chain = chain.then(function () {
  return page({ accounts: {}, then: function (h) {
    fillIn(h);
    return h.click('btn-other-account').then(function () { return h.click('btn-google', HOME); }).then(function () {
      eq('the second account has none either: its own form, as plain text', [h.see(), form(h)], [FORM, [who('rv <b>@example.com'), 'R. V.', '', '', 0]]);
      return h.click('btn-other-account');
    }).then(function () { return h.click('btn-google', USC); }).then(function () {
      eq('back to the first account: its form again', [h.see(), form(h)], [FORM, [who('rowan@school.example'), 'Rowan Vale', '', '', 0]]);
      return h.signIn(null);
    }).then(function () { eq('signed out in another tab: the Google button again', [h.see(), form(h)], [START, ['', '', '', '', 0]]); return h.signIn(USC); })
      .then(function () { fillIn(h); return h.signIn(HOME); }).then(function () { eq('another account in another tab: the form is for that one now', [h.see(), form(h)], [FORM, [who('rv <b>@example.com'), 'R. V.', '', '', 0]]); });
  } });
});
chain = chain.then(function () {
  return page({ accounts: { U1: 'late' }, then: function (h) {
    return h.signIn(null).then(function () { h.clock(); h.late[0](null); return h.settle(); }).then(function () { eq('signed out while the account is read: a late answer or the slow message shows nothing', h.see(), START); });
  } });
}).then(function () {
  return page({ profile: null, signOut: 'refuse', then: function (h) { return h.click('btn-other-account').then(function () { eq('signing out does not work: said, and the form stays', h.see(), [false, true, '', 'Could not sign out. Reload the page and try again.', false]); }); } });
}).then(lateAnswers).then(function () {
  // The real auth.js: Google asks which account.
  var asked = [], c = { console: { log: function () {}, warn: function () {}, error: function () {} }, location: { pathname: '/portal/login' } };
  c.firebase = { auth: function () { return { signInWithPopup: function (p) { asked.push(p.params); return Promise.resolve({ user: USC }); } }; }, database: function () { return {}; } };
  c.firebase.auth.Auth = {}; c.firebase.auth.GoogleAuthProvider = function () { this.setCustomParameters = function (p) { this.params = p; }; };
  c.window = c; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/auth.js'), 'utf8'), c, { filename: 'portal/js/auth.js' });
  return c.PortalAuth.signInWithGoogle().then(function () { eq('Google always asks which account to use', asked, [{ prompt: 'select_account' }]); });
});

// ── portal/join: a pledge signs up with Google and a name, and is asked nothing else ──
var JOIN = '?join=pledge', WAITS = { name: 'Rowan V.', role: 'pending', status: 'pending', requestedStatus: 'active' };
chain = chain.then(function () {
  return page({ search: JOIN, profile: null, then: function (h) {
    eq('join: its own heading and button, no roll number and no question who they are', [h.el('login-title').textContent, h.el('btn-submit-register').textContent, h.notJoin[0].gone, h.see()[1], h.el('reg-name').value], ['Pledge sign-up', 'Sign up', true, true, 'Rowan Vale']);
    return h.click('btn-submit-register').then(function () { eq('join: signs up as a pledge', [h.sent, h.href()], [[['U1', 'Rowan Vale', '', 'pnm']], 'pending']); });
  } });
}).then(function () { return page({ search: JOIN, profile: WAITS, then: function (h) {
  eq('join: somebody who waits as a brother by mistake gets the form, with the name', [h.see()[1], h.el('reg-name').value], [true, 'Rowan V.']);
  return h.click('btn-submit-register').then(function () { eq('join: and now waits as a pledge', h.sent, [['U1', 'Rowan V.', '', 'pnm']]); });
} }); }).then(function () { return page({ search: JOIN, profile: { name: 'R', role: 'pending', status: 'pending', requestedStatus: 'pnm' } }); }).then(function (r) { eq('join: already waiting as a pledge: to the waiting page', r.href, 'pending'); })
  .then(function () { return page({ search: JOIN }); }).then(function (r) { eq('join: a brother who scans it goes to the portal', r.href, '/portal'); })
  .then(function () { return page({ search: JOIN, profile: { name: 'P', role: 'pnm', status: 'pnm' } }); }).then(function (r) { eq('join: a pledge who is in already goes to Home', r.href, '/portal'); })
  .then(function () { return page({ profile: WAITS }); }).then(function (r) { eq('without join a waiting person stays on the waiting page', r.href, 'pending'); })
  .then(function () { eq('portal/join goes there, and its picture on the dashboard says the address', [/location\.replace\('login\?join=pledge'\)/.test(fs.readFileSync(path.join(root, 'portal/join.html'), 'utf8')), /pledge-sign-up\.svg/.test(fs.readFileSync(path.join(root, 'portal/marshal.html'), 'utf8'))], [true, true]); });

chain.then(function () {
  // The page script stays plain ES5 (no arrow functions, let, const, classes or template strings).
  eq('the sign-in script is plain ES5', /=>|\blet\s|\bconst\s|\bclass\s|`/.test(inline[0].replace(/\/\/[^\n]*/g, '')), false);
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(2); });
