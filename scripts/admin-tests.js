#!/usr/bin/env node
/**
 * Runs the real portal/js/admin.js (User Management) render against a tiny fake DOM and a fake users listener.
 * Any Google account can write its own pending record, and the rules do not check that the name is text, so the
 * page must still list everyone when a pending name is a number, true or an object: one bad record must not stop
 * every admin from approving, editing or deleting anyone. Never touches the live database. Every name is invented.
 * Usage: node scripts/admin-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

/** Loads admin.js on a fresh fake page and resolves with render(users) for that page. */
function page() {
  var els = {};
  function el(id) {
    return els[id] || (els[id] = { id: id, innerHTML: '', textContent: '', value: '', style: {}, children: [],
      classList: { add: function () {}, remove: function () {}, toggle: function () {} },
      addEventListener: function () {}, appendChild: function (c) { this.children.push(c); return c; } });
  }
  var listener = null;
  var sandbox = {
    console: console, Promise: Promise, Object: Object, JSON: JSON, Math: Math, Date: Date, String: String, Number: Number,
    Array: Array, RegExp: RegExp, isNaN: isNaN, isFinite: isFinite, parseInt: parseInt, parseFloat: parseFloat,
    document: {
      readyState: 'complete', addEventListener: function () {},
      getElementById: el, querySelectorAll: function () { return []; }, querySelector: function () { return null; },
      createElement: function () { return { setAttribute: function () {}, classList: { add: function () {} }, innerHTML: '' }; }
    },
    firebase: { database: function () { return { ref: function () { return { on: function (ev, cb) { listener = cb; } }; } }; } }
  };
  sandbox.window = sandbox;
  var context = vm.createContext(sandbox);
  vm.runInContext(read('portal/js/ops-core.js'), context, { filename: 'portal/js/ops-core.js' });
  var settings = sandbox.OpsCore.withDefaults({});
  sandbox.PortalAuth = { requireAdmin: function () { return Promise.resolve({ uid: 'ADMIN', name: 'Test Admin', role: 'admin' }); }, initNav: function () {} };
  sandbox.PortalOps = { loadSettings: function () { return Promise.resolve(settings); }, needsUpgrade: function (u) { return !(u && u.status); } };
  vm.runInContext(read('portal/js/admin.js'), context, { filename: 'portal/js/admin.js' });
  return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
    if (!listener) throw new Error('admin.js did not listen to users');
    return function render(users) {
      ['count-pending', 'count-members', 'tbody-pending', 'tbody-members'].forEach(function (id) { delete els[id]; });
      try { listener({ val: function () { return users; } }); }
      catch (e) { return 'threw: ' + e.message; }
      return { pending: el('count-pending').textContent, members: el('count-members').textContent,
        pendingRows: el('tbody-pending').children.length, memberRows: el('tbody-members').children.length };
    };
  });
}

function users(pendingName) {
  return {
    ADMIN: { name: 'Test Admin', role: 'admin', status: 'active', perms: { admin: true } },
    B1: { name: 'Avery Holt', role: 'brother', status: 'active', rollNumber: '101' },
    B2: { name: 'Jordan Pike', role: 'brother', status: 'active', rollNumber: '102' },
    P1: { name: 'Cal Lowe', email: 'cal.lowe@example.com', role: 'pending', rollNumber: '960', createdAt: '2026-12-01T00:00:00.000Z' },
    NEW: { name: pendingName, email: 'rowan.vale@example.com', rollNumber: '901', role: 'pending', createdAt: '2026-12-15T00:00:00.000Z' }
  };
}

var WANT = { pending: 2, members: 3, pendingRows: 2, memberRows: 3 };
page().then(function (render) {
  eq('User Management lists two pending sign-ups and three members', render(users('Rowan Vale')), WANT);
  eq('a pending name that is a number does not stop the page', render(users(12345)), WANT);
  eq('a pending name that is true does not stop the page', render(users(true)), WANT);
  eq('a pending name that is an object does not stop the page', render(users({ first: 'Rowan', last: 'Vale' })), WANT);
  var noName = users('x'); delete noName.NEW.name;
  eq('a pending sign-up with no name is listed', render(noName), WANT);
}).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
