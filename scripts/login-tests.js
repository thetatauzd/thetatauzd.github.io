#!/usr/bin/env node
/**
 * The sign-in page's ?redirect= (portal/login.html), run for real in node: the page's own inline script with the real
 * ops-core.js, a stub document, location, PortalAuth and Firebase. After sign-in (or on load, for a brother who is
 * already signed in) the page follows ?redirect= only to a portal page on this site: never another site, a
 * protocol-relative address or a javascript: address that would run in the site's origin. Pending accounts still go
 * to pending and admins to admin. While the account is read the page says so; an account that could not be read is not a
 * new sign-up: no form, a message and Reload. Every name is invented. Never touches the live database.
 * Usage: node scripts/login-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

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
 * to the page as the browser kept it. Resolves with { href, reads, reloads, see } once the page has decided; see is what
 * is on the screen, of the Google button, the sign-up form, the waiting text, the error and Reload.
 */
function page(opts) {
  var els = {};
  var timers = [], shown = {}, reads = 0, reloads = 0;
  function el(id) {
    if (els[id]) return els[id];
    var hidden = new RegExp('class="[^"]*\\bhidden\\b[^"]*"[^>]*id="' + id + '"|id="' + id + '"[^>]*class="[^"]*\\bhidden\\b').test(HTML);
    return (els[id] = { id: id, value: '', placeholder: '', textContent: '', listeners: {}, hidden: function () { return hidden; },
      classList: { add: function () { hidden = true; }, remove: function () { hidden = false; }, toggle: function (c, on) { hidden = !!on; } },
      addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); } });
  }
  var loc = { search: opts.search || '', href: '', reload: function () { reloads++; } };
  var authCb = null;
  var user = { uid: 'U1', email: 'u1@example.com', displayName: 'Rowan Vale' };
  var ctx = {
    console: { error: function () {}, log: console.log }, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
    Math: Math, Date: Date, Error: Error, isFinite: isFinite, decodeURIComponent: decodeURIComponent, encodeURIComponent: encodeURIComponent,
    location: loc, addEventListener: function (t, fn) { shown[t] = fn; },
    setTimeout: function (fn, ms) { return timers.push({ at: ms, fn: fn }); }, clearTimeout: function (i) { if (i) timers[i - 1].fn = null; },
    document: { getElementById: el, querySelector: function () { return null; }, querySelectorAll: function () { return []; } },
    PortalAuth: {
      getUserProfile: function () {
        reads++;
        if (opts.read === 'hang') return new Promise(function () {});
        if (opts.read === 'refuse') return Promise.reject(new Error('PERMISSION_DENIED'));
        return Promise.resolve(opts.profile === undefined ? { name: 'Rowan Vale', role: 'member', status: 'active' } : opts.profile);
      },
      signInWithGoogle: function () { return Promise.resolve({ user: user }); },
      registerBrother: function () { return Promise.resolve(); }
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
    if (opts.click) { el('btn-google').listeners.click[0](); Promise.resolve().then(function () { authCb(user); }); }
    else authCb(opts.signedOut ? null : user);
  }
  return settle().then(function () {
    timers.forEach(function (t) { if (t.fn && t.at <= (opts.ms || 0)) t.fn(); });
    if (opts.back) shown.pageshow({ persisted: true });
    return { href: loc.href, reads: reads, reloads: reloads, see: [!el('btn-google').hidden() && !el('btn-google').disabled, !el('register-form').hidden(),
      el('login-wait').hidden() ? '' : el('login-wait').textContent, el('login-error').hidden() ? '' : el('login-error').textContent, !el('btn-reload').hidden()] };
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
chain.then(function () {
  // The page script stays plain ES5 (no arrow functions, let, const, classes or template strings).
  eq('the sign-in script is plain ES5', /=>|\blet\s|\bconst\s|\bclass\s|`/.test(inline[0].replace(/\/\/[^\n]*/g, '')), false);
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(2); });
