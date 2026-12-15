#!/usr/bin/env node
/**
 * Checks firebase-database.rules.json for the Phase 7 hardening before it is published, without the Firebase
 * emulator (it needs Java) and without touching the live database:
 *  - the file parses and every rule expression is valid expression syntax;
 *  - no top-level node of main's rules file is dropped, and the users/$uid guard text scripts/publish-rules.sh
 *    requires is still there;
 *  - each Phase 7 change is present (structure and key expressions), and the new expressions give the expected
 *    answer for the writes the pages make (evaluated here with a small stand-in for root, data and newData).
 * Every uid and email is invented.
 * Usage: node scripts/rules-check.js     (exit 1 when a check fails; no dependencies)
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var execFileSync = require('child_process').execFileSync;

var repo = path.join(__dirname, '..');
var FILE = 'firebase-database.rules.json';
var pass = 0, fail = 0;
var missing = 0;   // rules evalRule was asked for that the file does not have, since the last check
function ok(name, cond, detail) {
  if (missing) { detail = 'a rule it needs is missing'; cond = false; missing = 0; }
  if (cond) { pass++; console.log('OK    ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '\n      ' + detail : '')); }
}
function at(obj, keys) {
  return keys.reduce(function (o, k) { return o && typeof o === 'object' ? o[k] : undefined; }, obj);
}
function has(str, part) { return typeof str === 'string' && str.indexOf(part) !== -1; }

var R = JSON.parse(fs.readFileSync(path.join(repo, FILE), 'utf8')).rules;

// ── main's rules file, the one that is live (deploy 2) ──
function mainRules() {
  var refs = ['main', 'origin/main'];
  for (var i = 0; i < refs.length; i++) {
    try {
      var txt = execFileSync('git', ['show', refs[i] + ':' + FILE], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return { ref: refs[i], rules: JSON.parse(txt).rules };
    } catch (e) { /* try the next ref */ }
  }
  return null;
}
var M = mainRules();

// ── A stand-in for the rules language: a snapshot with val, exists, child, hasChild, hasChildren, isString,
// isNumber, isBoolean, and strings with matches() and beginsWith(). Enough for the expressions checked below. ──
function snap(v) {
  var present = v !== undefined && v !== null;
  var s = {
    val: function () { return present ? v : null; },
    exists: function () { return present; },
    child: function (p) {
      var cur = v;
      String(p).split('/').forEach(function (k) { cur = cur && typeof cur === 'object' ? cur[k] : undefined; });
      return snap(cur);
    },
    hasChild: function (p) { return s.child(p).exists(); },
    hasChildren: function (ks) {
      if (!ks) return present && typeof v === 'object' && Object.keys(v).length > 0;
      for (var i = 0; i < ks.length; i++) if (!s.child(ks[i]).exists()) return false;
      return true;
    },
    isString: function () { return typeof v === 'string'; },
    isNumber: function () { return typeof v === 'number'; },
    isBoolean: function () { return typeof v === 'boolean'; }
  };
  return s;
}
var PRELUDE = 'String.prototype.matches = function (re) { return re.test(String(this)); };' +
  'String.prototype.beginsWith = function (x) { return String(this).indexOf(x) === 0; };';
/**
 * Evaluates one rule. ctx: { uid, email, root, data, newData, vars: { $uid: ... } }. A boolean rule is itself.
 * A missing rule fails the check that asked for it (whatever the check expected).
 */
function evalRule(rule, ctx) {
  if (typeof rule === 'boolean') return rule;
  if (typeof rule !== 'string') { missing++; return false; }
  var box = { root: snap(ctx.root), data: snap(ctx.data), newData: snap(ctx.newData),
    auth: ctx.uid ? { uid: ctx.uid, token: { email: ctx.email || null } } : null };
  Object.keys(ctx.vars || {}).forEach(function (k) { box[k] = ctx.vars[k]; });
  return vm.runInNewContext(PRELUDE + '\n(' + rule + ')', box) === true;
}

// Invented people: an admin, a non-admin settings holder (a Treasurer), a Standards holder, a plain brother and
// a new sign-up with no record yet.
var ROOT = { users: {
  AD1: { role: 'admin', status: 'active', perms: { admin: true } },
  TR1: { role: 'brother', status: 'active', perms: { finance: true, settings: true } },
  SB1: { role: 'brother', status: 'active', perms: { standards: true } },
  BR1: { role: 'brother', status: 'active' }
} };
var NEW_EMAIL = 'new.member@example.com';

// ── 1. The file parses, every expression is valid syntax ──
var exprs = [];
(function walk(node, p) {
  Object.keys(node).forEach(function (k) {
    var v = node[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p + '/' + k);
    else if (typeof v === 'string' && /^\.(read|write|validate)$/.test(k)) exprs.push({ path: p + '/' + k, rule: v });
  });
})(R, '');
var bad = exprs.filter(function (e) {
  try { new vm.Script('(' + e.rule + ')'); return false; } catch (err) { return true; }
});
ok('every rule expression parses (' + exprs.length + ' expressions)', bad.length === 0, bad.map(function (e) { return e.path; }).join(', '));

// ── 2. Nothing dropped; the publish script's users guard is still there ──
ok('main\'s rules file is readable from git', !!M, 'git show main:' + FILE + ' and origin/main both failed');
if (M) {
  var dropped = Object.keys(M.rules).filter(function (k) { return k.charAt(0) !== '.' && !(k in R); });
  ok('every top-level node of ' + M.ref + ' still exists', dropped.length === 0, 'dropped: ' + dropped.join(', '));
  var changed = Object.keys(R).filter(function (k) { return JSON.stringify(R[k]) !== JSON.stringify(M.rules[k]); });
  console.log('      top-level nodes that differ from ' + M.ref + ': ' + (changed.join(',') || 'none'));
}
var GUARD = "newData.child('role').val() === 'pending'";   // the text scripts/publish-rules.sh looks for
ok('users/$uid/.validate keeps the guard text the publish script requires', has(at(R, ['users', '$uid', '.validate']), GUARD));
if (M) {
  ok('users/$uid/.write is unchanged (admin writes stay as today)', at(R, ['users', '$uid', '.write']) === at(M.rules, ['users', '$uid', '.write']));
  ok('users/$uid/.validate is unchanged', at(R, ['users', '$uid', '.validate']) === at(M.rules, ['users', '$uid', '.validate']));
}

// ── 3. Sign-up self-writes: only the sign-up fields, strings at most 200, email = the signed-in email ──
var U = at(R, ['users', '$uid']) || {};
var FIELDS = ['email', 'name', 'rollNumber', 'createdAt', 'role', 'status', 'requestedStatus'];
FIELDS.forEach(function (f) { ok('users/$uid/' + f + ' has a .validate', U[f] && typeof U[f]['.validate'] === 'string'); });
ok('users/$uid/email must equal auth.token.email', has(at(U, ['email', '.validate']), 'auth.token.email'));
['email', 'name', 'rollNumber', 'createdAt'].forEach(function (f) {
  ok('users/$uid/' + f + ' is a string of at most 200', has(at(U, [f, '.validate']), 'newData.isString()') && has(at(U, [f, '.validate']), 'length <= 200'));
});
ok('users/$uid/setAdmin can never be stored (.validate false)', at(U, ['setAdmin', '.validate']) === false);
ok('users/$uid/$other is refused for non-admin writes', typeof at(U, ['$other', '.validate']) === 'string');

/** Would this users/{uid} record pass every .validate (parent and children) when `who` writes it? */
function userRecordOk(who, uid, record, email) {
  var ctx = { uid: who, email: email, root: ROOT, data: ROOT.users[uid], newData: record, vars: { $uid: uid } };
  if (!evalRule(U['.validate'], ctx)) return false;
  return Object.keys(record).every(function (k) {
    var rule = U[k] ? U[k]['.validate'] : at(U, ['$other', '.validate']);
    if (rule === undefined) return true;
    return evalRule(rule, { uid: who, email: email, root: ROOT, data: undefined, newData: record[k], vars: { $uid: uid, $other: k } });
  });
}
function signUp(extra) {   // what auth.js registerBrother writes
  var r = { email: NEW_EMAIL, name: 'Jordan Pike', rollNumber: '950', requestedStatus: 'pnm', role: 'pending', createdAt: '2026-12-15T12:00:00.000Z' };
  Object.keys(extra || {}).forEach(function (k) { r[k] = extra[k]; });
  return r;
}
var ME = 'NEW1';
function selfOk(rec) { return userRecordOk(ME, ME, rec, NEW_EMAIL); }
ok('Sign-up: registerBrother\'s record passes', selfOk(signUp()));
ok('Sign-up: a blank roll (a pledge) passes', selfOk(signUp({ rollNumber: '' })));
ok('Sign-up: each requested category passes', ['active', 'pnm', 'alumnus'].every(function (k) { return selfOk(signUp({ requestedStatus: k })); }));
ok('Sign-up: status pending passes', selfOk(signUp({ status: 'pending' })));
ok('Sign-up: status active is refused', !selfOk(signUp({ status: 'active' })));
ok('Sign-up: requestedStatus admin is refused', !selfOk(signUp({ requestedStatus: 'admin' })));
ok('Sign-up: role admin is refused', !selfOk(signUp({ role: 'admin' })));
ok('Sign-up: another email is refused', !selfOk(signUp({ email: 'someone.else@example.com' })));
ok('Sign-up: a 201-character name is refused', !selfOk(signUp({ name: new Array(202).join('x') })));
ok('Sign-up: a 200-character name passes', selfOk(signUp({ name: new Array(201).join('x') })));
ok('Sign-up: a number as the name is refused', !selfOk(signUp({ name: 42 })));
ok('Sign-up: setAdmin is refused', !selfOk(signUp({ setAdmin: true })));
ok('Sign-up: adminVia (any other child) is refused', !selfOk(signUp({ adminVia: 'position' })));
ok('Sign-up: notes (any other child) is refused', !selfOk(signUp({ notes: 'x' })));
ok('Sign-up: positions is refused', !selfOk(signUp({ positions: { regent: true } })));
var approved = { email: NEW_EMAIL, name: 'Jordan Pike', rollNumber: '950', createdAt: '2026-12-15T12:00:00.000Z', role: 'brother', status: 'active',
  positions: { treasurer: true }, perms: { finance: true, settings: true }, pledgedIn: 'F26', sortOrder: 3, notes: 'x', inactiveSince: null,
  adminVia: 'position', updatedBy: 'AD1', updatedAt: '2026-12-15T12:00:00.000Z' };
ok('Admin: saveUser\'s full record passes (admin writes stay as today)', userRecordOk('AD1', ME, approved, 'admin@example.com'));
ok('Admin: a record with setAdmin is refused even for an admin', !userRecordOk('AD1', ME, Object.assign({}, approved, { setAdmin: true }), 'admin@example.com'));

// ── 4. Capability guard on settings/positions/$pos/perms ──
var S = R.settings || {};
var POS = S.positions || {};
ok('settings/positions has the same .write as settings/$group', typeof POS['.write'] === 'string' && POS['.write'] === at(S, ['$group', '.write']));
var LOCKED = ['settings', 'standards', 'tree', 'members'];
LOCKED.forEach(function (p) {
  var rule = at(POS, ['$pos', 'perms', p, '.validate']);
  ok('settings/positions/$pos/perms/' + p + ': only an admin may change it', has(rule, "child('role').val() === 'admin'") && has(rule, 'newData.val() === data.val()'));
});
var guard = at(POS, ['$pos', 'perms', 'settings', '.validate']);
function permOk(who, before, after) { return evalRule(guard, { uid: who, root: ROOT, data: before, newData: after, vars: { $pos: 'treasurer' } }); }
ok('Guard: a non-admin saving an unchanged true passes', permOk('TR1', true, true));
ok('Guard: a non-admin saving an unchanged false passes', permOk('TR1', false, false));
ok('Guard: a non-admin granting (false to true) is refused', !permOk('TR1', false, true));
ok('Guard: a non-admin taking away (true to false) is refused', !permOk('TR1', true, false));
ok('Guard: a non-admin writing false on a new position (nothing stored) passes', permOk('TR1', undefined, false));
ok('Guard: a non-admin writing true on a new position is refused', !permOk('TR1', undefined, true));
ok('Guard: a non-admin writing a string is refused', !permOk('TR1', true, 'true'));
ok('Guard: an admin may grant and take away', permOk('AD1', false, true) && permOk('AD1', true, false) && permOk('AD1', undefined, true));
ok('Other position fields stay with settings holders (no guard on label, group, order)', !at(POS, ['$pos', 'label']) && !at(POS, ['$pos', 'group']) && !at(POS, ['$pos', 'order']));

// ── 5. Locked nodes ──
['mode', 'sheetAliases', 'sheetPolicy'].forEach(function (k) { ok('settings/' + k + ' is .write false', at(S, [k, '.write']) === false); });
ok('settings/mode/source keeps its .validate', typeof at(S, ['mode', 'source', '.validate']) === 'string');
ok('imports is .write false', at(R, ['imports', '.write']) === false);
if (M) {
  ok('imports keeps its .read and .indexOn', at(R, ['imports', '.read']) === at(M.rules, ['imports', '.read']) &&
    JSON.stringify(at(R, ['imports', '.indexOn'])) === JSON.stringify(at(M.rules, ['imports', '.indexOn'])));
  ok('settings/history and settings/$group are unchanged', JSON.stringify(S.history) === JSON.stringify(M.rules.settings.history) &&
    JSON.stringify(S.$group) === JSON.stringify(M.rules.settings.$group));
}

// ── 6. Ledger: no whole-term write; entries stay append-only ──
var L = at(R, ['ledger', '$termId']) || {};
ok('ledger/$termId has no .write (the whole-term clear is gone)', !('.write' in L));
ok('ledger entries stay append-only (!data.exists())', has(at(L, ['$uid', '$id', '.write']), '!data.exists()'));
if (M) ok('ledger entry rules are unchanged', JSON.stringify(L.$uid) === JSON.stringify(at(M.rules, ['ledger', '$termId', '$uid'])) &&
  L['.read'] === at(M.rules, ['ledger', '$termId', '.read']));

// ── 7. Adjustments: append-only like the ledger ──
var A = at(R, ['adjustments', '$termId']) || {};
ok('adjustments/$termId has no .write', !('.write' in A));
var adjWrite = at(A, ['$uid', '$id', '.write']);
ok('adjustments/$termId/$uid/$id/.write needs a new key (!data.exists())', has(adjWrite, '!data.exists()'));
if (M) {
  ok('adjustments reads are unchanged', A['.read'] === at(M.rules, ['adjustments', '$termId', '.read']) &&
    at(A, ['$uid', '.read']) === at(M.rules, ['adjustments', '$termId', '$uid', '.read']));
}
function adjOk(who, before, after) { return evalRule(adjWrite, { uid: who, root: ROOT, data: before, newData: after, vars: { $termId: 'S27', $uid: 'BR1', $id: 'k1' } }); }
var ADJ = { points: -2, reason: 'Credit', date: '2026-12-15', enteredBy: 'x', createdBy: 'SB1', createdAt: '2026-12-15T12:00:00.000Z' };
ok('Adjustments: a Standards holder adds a new one', adjOk('SB1', undefined, ADJ));
ok('Adjustments: the Treasurer (finance) adds a buy-out one', adjOk('TR1', undefined, ADJ));
ok('Adjustments: an admin adds a new one', adjOk('AD1', undefined, ADJ));
ok('Adjustments: overwriting is refused, admins included', !adjOk('SB1', ADJ, ADJ) && !adjOk('AD1', ADJ, { points: 5 }));
ok('Adjustments: deleting is refused, admins included', !adjOk('SB1', ADJ, undefined) && !adjOk('AD1', ADJ, undefined));
ok('Adjustments: a plain brother cannot add one', !adjOk('BR1', undefined, ADJ));

// ── 8. Photo data: a JPEG data URL with base64 characters only, under the length cap ──
var RE = '.matches(/^data:image\\/jpeg;base64,[A-Za-z0-9+\\/=]+$/)';
['excuse', 'service'].forEach(function (kind) {
  var node = at(R, ['proof', kind, '$termId', '$uid', '$photoId']) || {};
  ok('proof/' + kind + ' photo data must match the base64 JPEG data URL', has(node['.validate'], "newData.child('data').val()" + RE));
  ok('proof/' + kind + ' photo data keeps the 400000 cap', has(node['.validate'], "newData.child('data').val().length <= 400000"));
  if (M) ok('proof/' + kind + ' write rules and photo id keys are unchanged', node['.write'] === at(M.rules, ['proof', kind, '$termId', '$uid', '$photoId', '.write']) &&
    JSON.stringify(Object.keys(at(R, ['proof', kind, '$termId', '$uid']))) === JSON.stringify(Object.keys(at(M.rules, ['proof', kind, '$termId', '$uid']))));
});
var photoRule = at(R, ['proof', 'excuse', '$termId', '$uid', '$photoId', '.validate']);
function photoOk(data) { return evalRule(photoRule, { uid: 'BR1', root: ROOT, newData: { data: data, w: 10, h: 10, bytes: 9, createdAt: '2026-12-15T12:00:00.000Z' } }); }
ok('Photo: a JPEG data URL passes', photoOk('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD+2wBD=='));
ok('Photo: markup after the prefix is refused', !photoOk('data:image/jpeg;base64,"><img src=x onerror=alert(1)>'));
ok('Photo: a space or a line break is refused', !photoOk('data:image/jpeg;base64,abc def') && !photoOk('data:image/jpeg;base64,abc\ndef'));
ok('Photo: the prefix alone is refused', !photoOk('data:image/jpeg;base64,'));
ok('Photo: a PNG data URL is refused', !photoOk('data:image/png;base64,iVBORw0KGgo='));
ok('Photo: 400000 characters pass, one more is refused', (function () {
  var head = 'data:image/jpeg;base64,';
  return photoOk(head + new Array(400001 - head.length).join('A')) && !photoOk(head + new Array(400002 - head.length).join('A'));
})());
ok('Photo: deleting passes (the brother takes his photo back)', evalRule(photoRule, { uid: 'BR1', root: ROOT, newData: undefined }));

console.log('');
console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
