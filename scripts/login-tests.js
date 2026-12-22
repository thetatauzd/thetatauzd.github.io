#!/usr/bin/env node
/**
 * The sign-in page's ?redirect= (portal/login.html), run for real in node: the page's own inline script with the real
 * ops-core.js, a stub document, location, PortalAuth and Firebase. After sign-in (or on load, for a brother who is
 * already signed in) the page follows ?redirect= only to a portal page on this site: never another site, a
 * protocol-relative address or a javascript: address that would run in the site's origin. Pending accounts still go
 * to pending and admins to admin. Every name is invented. Never touches the live database.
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
 * opts.core: false to leave ops-core.js out (it failed to load). Resolves with { href } once the page has decided.
 */
function page(opts) {
  var els = {};
  function el(id) {
    return els[id] || (els[id] = { id: id, value: '', placeholder: '', listeners: {}, classList: { add: function () {}, remove: function () {}, toggle: function () {} },
      addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); } });
  }
  var loc = { search: opts.search || '', href: '' };
  var authCb = null;
  var user = { uid: 'U1', email: 'u1@example.com', displayName: 'Rowan Vale' };
  var ctx = {
    console: console, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
    Math: Math, Date: Date, Error: Error, isFinite: isFinite, decodeURIComponent: decodeURIComponent, encodeURIComponent: encodeURIComponent,
    location: loc,
    document: { getElementById: el, querySelector: function () { return null; }, querySelectorAll: function () { return []; } },
    PortalAuth: {
      getUserProfile: function () { return Promise.resolve(opts.profile === undefined ? { name: 'Rowan Vale', role: 'member', status: 'active' } : opts.profile); },
      signInWithGoogle: function () { return Promise.resolve({ user: user }); },
      registerBrother: function () { return Promise.resolve(); }
    },
    firebase: { auth: function () { return { currentUser: user, onAuthStateChanged: function (fn) { authCb = fn; } }; } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.core !== false) vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(inline[0], ctx, { filename: 'portal/login.html#inline' });
  if (opts.click) el('btn-google').listeners.click[0]();
  else authCb(user);
  return new Promise(function (r) { setImmediate(r); }).then(function () { return new Promise(function (r) { setImmediate(r); }); })
    .then(function () { return { href: loc.href }; });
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
chain.then(function () {
  // The page script stays plain ES5 (no arrow functions, let, const, classes or template strings).
  eq('the sign-in script is plain ES5', /=>|\blet\s|\bconst\s|\bclass\s|`/.test(inline[0].replace(/\/\/[^\n]*/g, '')), false);
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(2); });
