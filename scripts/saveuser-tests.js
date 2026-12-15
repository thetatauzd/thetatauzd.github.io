#!/usr/bin/env node
/**
 * Runs the real portal/js/ops-db.js saveUser (with the real OpsCore) against an in-memory stand-in for
 * firebase.database(). The person signing up writes his own pending record (the rules let him while it is
 * pending), so approving him must grant only what the admin chose: a setAdmin, adminVia, positions or perms he
 * planted there never survives. An admin's own Make admin, hand-made admins and position admins work as before.
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/saveuser-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

// ── An in-memory firebase.database(): once, push, update and set on plain paths. Like Firebase, it refuses
// undefined and drops nulls and empty objects. ──
var store = {};
var pushes = 0;
function parts(p) { return String(p || '').split('/').filter(Boolean); }
function clean(v, where) {
  if (v === undefined) throw new Error('undefined value at ' + where + ' (Firebase refuses it)');
  if (v === null || typeof v !== 'object') return v;
  var out = {}, any = false;
  Object.keys(v).forEach(function (k) {
    var c = clean(v[k], where + '/' + k);
    if (c !== null) { out[k] = c; any = true; }
  });
  return any ? out : null;
}
function read(p) {
  var cur = store, ps = parts(p);
  for (var i = 0; i < ps.length; i++) { if (cur == null) return null; cur = cur[ps[i]]; }
  return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
}
function write(p, v) {
  var cur = store, ps = parts(p), last = ps[ps.length - 1];
  for (var i = 0; i < ps.length - 1; i++) { if (cur[ps[i]] == null) cur[ps[i]] = {}; cur = cur[ps[i]]; }
  var c = clean(v, p);
  if (c === null) delete cur[last]; else cur[last] = c;
}
function ref(p) {
  p = p || '';
  return {
    once: function () { var v = read(p); return Promise.resolve({ val: function () { return v; }, exists: function () { return v !== null; } }); },
    push: function () { return { key: 'k' + (++pushes) }; },
    update: function (u) {
      Object.keys(u).forEach(function (k) { clean(u[k], k); });   // all or nothing, like Firebase
      Object.keys(u).forEach(function (k) { write((p ? p + '/' : '') + k, u[k]); });
      return Promise.resolve();
    },
    set: function (v) { write(p, v); return Promise.resolve(); }
  };
}

var sandbox = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, Promise: Promise, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
sandbox.window = sandbox;
sandbox.firebase = { database: function () { return { ref: ref }; } };
var context = vm.createContext(sandbox);
function load(rel) { vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), context, { filename: rel }); }
load('portal/js/ops-core.js');
load('portal/js/ops-db.js');
var P = sandbox.PortalOps;

// ── Fixtures ──
var ADMIN = { uid: 'ADMIN', name: 'Test Admin' };
var TODAY = sandbox.OpsCore.ymd(new Date());   // the local date, as saveUser uses
/** What registerBrother writes at sign-up, plus whatever else the person wrote to his own pending record. */
function signUp(extra) {
  var u = { email: 'rowan.vale@example.com', name: 'Rowan Vale', rollNumber: '901', role: 'pending', createdAt: '2026-12-15T00:00:00.000Z', requestedStatus: 'active' };
  Object.keys(extra || {}).forEach(function (k) { u[k] = extra[k]; });
  return u;
}
function reset(users) {
  store = { settings: { currentTerm: 'S27' }, users: { ADMIN: { name: 'Test Admin', role: 'admin', status: 'active', perms: { admin: true } } } };
  Object.keys(users).forEach(function (uid) { store.users[uid] = users[uid]; });
}
function save(uid, patch) { return P.saveUser(uid, patch, ADMIN).then(function () { return read('users/' + uid) || {}; }); }
function isAdmin(u) { return [u.role, !!(u.perms && u.perms.admin)]; }
function historyRows(uid) { var h = read('statusHistory/' + uid) || {}; return Object.keys(h).map(function (k) { return h[k]; }); }

Promise.resolve()
  // ── 1. The reviewer's replay: a planted setAdmin: true, approved as Active brother ──
  .then(function () {
    reset({ NEW: signUp({ setAdmin: true }) });
    return save('NEW', { status: 'active' });
  }).then(function (u) {
    eq('approve: a sign-up that wrote setAdmin: true is approved as a plain brother, not an admin', isAdmin(u), ['brother', false]);
    eq('approve: ... with status active, and setAdmin and adminVia are not stored', [u.status, 'setAdmin' in u, 'adminVia' in u], ['active', false, false]);
  })
  // ── 2. A planted adminVia: 'position' (with setAdmin) is dropped too ──
  .then(function () {
    reset({ NEW: signUp({ setAdmin: true, adminVia: 'position' }) });
    return save('NEW', { status: 'active' });
  }).then(function (u) {
    eq('approve: a planted adminVia position is dropped', [u.role, !!(u.perms && u.perms.admin), 'adminVia' in u, 'setAdmin' in u], ['brother', false, false, false]);
  })
  // ── 3. An admin edits the pending row first, then the person plants positions, perms and setAdmin ──
  .then(function () {
    reset({ NEW: signUp({}) });
    return save('NEW', { rollNumber: '902' });
  }).then(function (u) {
    eq('admin edit on a pending row: the roll is saved and the record stays pending', [u.rollNumber, u.role, u.status], ['902', 'pending', 'pending']);
    // The rules refuse positions and perms on his own write; saveUser must not depend on that.
    store.users.NEW.positions = { regent: true, treasurer: true };
    store.users.NEW.perms = { admin: true, finance: true };
    store.users.NEW.setAdmin = true;
    return save('NEW', { status: 'active' });
  }).then(function (u) {
    eq('approve: positions, perms and setAdmin written after an admin edit are ignored', [u.role, u.positions || null, u.perms || null, 'adminVia' in u, 'setAdmin' in u], ['brother', null, null, false, false]);
    eq('approve: ... and the directory shows no positions', read('directory/NEW/positions'), null);
    eq('approve: ... while the roll the admin set is kept', u.rollNumber, '902');
  })
  // ── 4. The sign-up's own fields survive; any other key he wrote does not ──
  .then(function () {
    reset({ NEW: signUp({ notes: 'planted', sortOrder: -1, inactiveSince: '2020-01-01', statusEffective: '2020-01-01', pledgedIn: 'F20' }) });
    return save('NEW', { status: 'pnm' });
  }).then(function (u) {
    eq('approve: name, email, roll, created time and requested category are kept',
      [u.name, u.email, u.rollNumber, u.createdAt, u.requestedStatus], ['Rowan Vale', 'rowan.vale@example.com', '901', '2026-12-15T00:00:00.000Z', 'active']);
    eq('approve: every other key he wrote is dropped', ['notes', 'sortOrder', 'inactiveSince', 'statusEffective', 'pledgedIn'].filter(function (k) { return k in u; }), []);
    eq('approve as PNM: role pnm, status pnm', [u.role, u.status], ['pnm', 'pnm']);
    var rows = historyRows('NEW');
    eq('approve: one status history row, pending to pnm, effective today (not a date he wrote)', rows.map(function (r) { return [r.from, r.to, r.effective]; }), [['pending', 'pnm', TODAY]]);
    eq('approve: the directory gets the approved brother', [read('directory/NEW/name'), read('directory/NEW/status')], ['Rowan Vale', 'pnm']);
  })
  // ── 5. An admin's Make admin still makes an admin ──
  .then(function () {
    reset({ MEM: { name: 'Milo Brandt', role: 'brother', status: 'active', rollNumber: '903' } });
    return save('MEM', { setAdmin: true });
  }).then(function (u) {
    eq('Make admin: an admin patch setAdmin true makes an active member admin', isAdmin(u), ['admin', true]);
    eq('Make admin: ... by hand (no adminVia), and setAdmin is not stored', ['adminVia' in u, 'setAdmin' in u], [false, false]);
    return save('MEM', { setAdmin: false });
  }).then(function (u) {
    eq('Remove admin: an admin patch setAdmin false takes it away', isAdmin(u), ['brother', false]);
  })
  // ── 6. A stored setAdmin on a member record is not an instruction: only the admin's save is ──
  .then(function () {
    reset({ MEM: { name: 'Milo Brandt', role: 'brother', status: 'active', setAdmin: true } });
    return save('MEM', { name: 'Milo Brandt Jr' });
  }).then(function (u) {
    eq('a stored setAdmin true on a member does not make him admin on the next save', [u.role, !!(u.perms && u.perms.admin), 'setAdmin' in u, u.name], ['brother', false, false, 'Milo Brandt Jr']);
  })
  // ── 7. Existing admins stay admins ──
  .then(function () {
    reset({ HAND: { name: 'Ezra Pike', role: 'admin', status: 'active', perms: { admin: true }, notes: 'kept', sortOrder: 2 } });
    return save('HAND', { status: 'coop', statusEffective: '2026-12-15', inactiveSince: '2026-12-15' });
  }).then(function (u) {
    eq('a hand-made admin stays admin on a status edit', isAdmin(u).concat([u.status, 'adminVia' in u]), ['admin', true, 'coop', false]);
    eq('a member record keeps its other fields on a save (copied whole)', [u.notes, u.sortOrder], ['kept', 2]);
    return save('HAND', { name: 'Ezra Pike' });
  }).then(function (u) {
    eq('a hand-made admin stays admin on a rename', isAdmin(u), ['admin', true]);
  })
  .then(function () {
    reset({ REG: { name: 'Taylor Brooks', role: 'admin', adminVia: 'position', status: 'active', positions: { regent: true }, perms: { admin: true, settings: true } } });
    return save('REG', { rollNumber: '904' });
  }).then(function (u) {
    eq('a Regent (admin through the position) stays admin on an edit', isAdmin(u).concat([u.adminVia, u.positions.regent, u.rollNumber]), ['admin', true, 'position', true, '904']);
    return save('REG', { status: 'active', statusEffective: '2026-12-15' });
  }).then(function (u) {
    eq('a Regent stays admin on a status save', isAdmin(u).concat([u.adminVia]), ['admin', true, 'position']);
  })
  .then(function () {
    console.log('');
    console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
    process.exit(fail ? 1 : 0);
  }).catch(function (err) { console.error(err); process.exit(2); });
