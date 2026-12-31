#!/usr/bin/env node
/**
 * Checks firebase-database.rules.json for the Phase 7 hardening before it is published, without the Firebase
 * emulator (it needs Java) and without touching the live database:
 *  - the file parses and every rule expression is valid expression syntax;
 *  - no top-level node of main's rules file is dropped, but for the retired ones scripts/publish-rules.sh names, and the
 *    users/$uid guard text it requires is still there;
 *  - each Phase 7 change is present (structure and key expressions), and the new expressions give the expected
 *    answer for the writes the pages make (evaluated here with a small stand-in for root, data and newData);
 *  - the seven Brother updates nodes (memberRecords, memberProfiles, memberPhotos, updates, updateMarks,
 *    updateWindows, earlyAlum): each .read and .write names the intended capabilities (never a position), only
 *    memberProfiles, memberPhotos and updateWindows are readable by every approved member, and the reads and writes
 *    the pages make are judged (the update window against a fixed `now`, agreeing with OpsCore.mustSendUpdate).
 * Every uid, name, phone and email is invented.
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

// ── main's rules file (the base this branch is compared with; once a branch is published, main is the live one) ──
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
var PRELUDE = require('./lib/rules.js').PRELUDE;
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
var RETIRED = (/^RETIRED="([^"]*)"/m.exec(fs.readFileSync(path.join(repo, 'scripts', 'publish-rules.sh'), 'utf8')) || ['', ''])[1].split(' ').filter(Boolean);
if (M) {
  var dropped = Object.keys(M.rules).filter(function (k) { return k.charAt(0) !== '.' && !(k in R) && RETIRED.indexOf(k) === -1; });
  ok('every top-level node of ' + M.ref + ' still exists (but for ' + (RETIRED.join(', ') || 'none') + ')', dropped.length === 0, 'dropped: ' + dropped.join(', '));
  var changed = Object.keys(R).filter(function (k) { return JSON.stringify(R[k]) !== JSON.stringify(M.rules[k]); });
  console.log('      top-level nodes that differ from ' + M.ref + ': ' + (changed.join(',') || 'none'));
}
var GUARD = "newData.child('role').val() === 'pending'";   // the text scripts/publish-rules.sh looks for
ok('users/$uid/.validate keeps the guard text the publish script requires', has(at(R, ['users', '$uid', '.validate']), GUARD));
// Besides a sign-up for himself and an admin, only one more may write an account: a holder of pledges lets a waiting pledge in (section 15).
var LETS_IN = "(root.child('users').child(auth.uid).child('perms').child('pledges').val() === true && auth.uid !== $uid && ";
['.write', '.validate'].forEach(function (k) {
  var rule = String(at(R, ['users', '$uid', k])), i = rule.indexOf(' || ' + LETS_IN);
  ok('users/$uid/' + k + ': what a holder of pledges may is one part of its own, at the end', i !== -1 && rule.indexOf(LETS_IN, i + 5) === -1 && !/perms'\)\.child\('(?!pledges)/.test(rule));
});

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
// Each of the four leaf rules is evaluated (a typo in one of them must fail here, not only in the first).
LOCKED.forEach(function (p) {
  var guard = at(POS, ['$pos', 'perms', p, '.validate']);
  function permOk(who, before, after) { return evalRule(guard, { uid: who, root: ROOT, data: before, newData: after, vars: { $pos: 'treasurer' } }); }
  var g = 'Guard (' + p + '): ';
  ok(g + 'a non-admin saving an unchanged true passes', permOk('TR1', true, true));
  ok(g + 'a non-admin saving an unchanged false passes', permOk('TR1', false, false));
  ok(g + 'a non-admin granting (false to true) is refused', !permOk('TR1', false, true));
  ok(g + 'a non-admin taking away (true to false) is refused', !permOk('TR1', true, false));
  ok(g + 'a non-admin writing false on a new position (nothing stored) passes', permOk('TR1', undefined, false));
  ok(g + 'a non-admin writing true on a new position is refused', !permOk('TR1', undefined, true));
  ok(g + 'a non-admin writing a string is refused', !permOk('TR1', true, 'true'));
  ok(g + 'an admin may grant and take away', permOk('AD1', false, true) && permOk('AD1', true, false) && permOk('AD1', undefined, true));
});
ok('Other position fields stay with settings holders (no guard on label, group, order)', !at(POS, ['$pos', 'label']) && !at(POS, ['$pos', 'group']) && !at(POS, ['$pos', 'order']));

// ── 5. Locked nodes ──
['mode', 'sheetAliases', 'sheetPolicy'].forEach(function (k) { ok('settings/' + k + ' is .write false', at(S, [k, '.write']) === false); });
ok('settings/mode/source keeps its .validate', typeof at(S, ['mode', 'source', '.validate']) === 'string');
if (M) {
  ok('settings/history and settings/$group are unchanged', JSON.stringify(S.history) === JSON.stringify(M.rules.settings.history) &&
    JSON.stringify(S.$group) === JSON.stringify(M.rules.settings.$group));
}

// ── 6. Ledger: no whole-term write; entries stay append-only ──
var L = at(R, ['ledger', '$termId']) || {};
ok('ledger/$termId has no .write (the whole-term clear is gone)', !('.write' in L));
ok('ledger entries stay append-only (!data.exists())', has(at(L, ['$uid', '$id', '.write']), '!data.exists()'));
if (M) ok('ledger entry rules are unchanged', JSON.stringify(at(L, ['$uid', '$id'])) === JSON.stringify(at(M.rules, ['ledger', '$termId', '$uid', '$id'])) &&
  L['.read'] === at(M.rules, ['ledger', '$termId', '.read']));
ok('one person\'s ledger: himself, and a holder of pledges while that person is a pledge', at(L, ['$uid', '.read']) ===
  "auth != null && (auth.uid === $uid || (root.child('users').child(auth.uid).child('perms').child('pledges').val() === true && root.child('users').child($uid).child('status').val() === 'pnm'))");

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
['excuse', 'service', 'pd'].forEach(function (kind) {
  var node = at(R, ['proof', kind, '$termId', '$uid', '$photoId']) || {};
  ok('proof/' + kind + ' photo data must match the base64 JPEG data URL', has(node['.validate'], "newData.child('data').val()" + RE));
  ok('proof/' + kind + ' photo data keeps the 400000 cap', has(node['.validate'], "newData.child('data').val().length <= 400000"));
  if (M && at(M.rules, ['proof', kind])) ok('proof/' + kind + ' write rules and photo id keys are unchanged', node['.write'] === at(M.rules, ['proof', kind, '$termId', '$uid', '$photoId', '.write']) &&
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

// ── 9. Whole writes, judged the way Firebase does: a .write on the path from the root must grant (the first one
// that does), and every .validate on that path and in the new data below it must pass, with newData the merged
// result of the whole multi-path update. .validate never runs where the new value is empty (a delete). Used for
// what a single rule cannot show: taking a capability away by deleting it, a term's saved policy, the shape of an
// adjustment. The real OpsCore builds the Semester Start and Save positions payloads. ──
var OpsCore = (function () {
  var box = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
    isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
  box.window = box;
  vm.runInNewContext(fs.readFileSync(path.join(repo, 'portal', 'js', 'ops-core.js'), 'utf8'), box, { filename: 'ops-core.js' });
  return box.OpsCore;
})();
// The evaluator of whole writes and reads (judge, canRead) is shared with the page tests: scripts/lib/rules.js.
var RULES = require('./lib/rules.js'), clone = RULES.clone, isObj = RULES.isObj, segs = RULES.segs, setAt = RULES.setAt, judge = RULES.judge, canRead = RULES.canRead, NOW = RULES.NOW;

/** ok() for a write that must pass. */
function allows(name, db, who, writes) { var r = judge(db, who, writes); ok(name, r.ok, r.why.join('; ')); }
/** ok() for a write that must be refused, by the rule named (so a refusal for another reason does not count). */
function refuses(name, db, who, writes, byRule) {
  var r = judge(db, who, writes);
  ok(name, !r.ok && r.why.indexOf(byRule) !== -1, r.ok ? 'allowed' : 'refused by ' + r.why.join('; ') + ', not by ' + byRule);
}

var STAMP = '2026-12-15T12:00:00.000Z';
function audit(uid) { return { createdBy: uid, createdByName: 'x', createdAt: STAMP }; }
function withAudit(o, uid) { var a = audit(uid); Object.keys(a).forEach(function (k) { o[k] = a[k]; }); return o; }
/** settings/positions as Save positions stores it: every position, every capability but admin written out. */
function savedPositions() {
  var D = clone(OpsCore.withDefaults({}).positions), out = {};
  Object.keys(D).forEach(function (k) {
    var perms = {};
    OpsCore.PERMS.filter(function (x) { return x !== 'admin'; }).forEach(function (x) { perms[x] = !!(D[k].perms || {})[x]; });
    out[k] = { label: D[k].label, group: D[k].group, order: D[k].order || 0, perms: perms };
  });
  out.scribe.perms.tree = false;   // an admin turned this one off (the default is true)
  return out;
}
function world() {
  return {
    users: clone(ROOT.users),
    settings: { currentTerm: 'F26', positions: savedPositions() },
    terms: { F26: { label: 'Fall 2026', status: 'active', startDate: '2026-08-20' } },
    ledger: { F26: { BR1: { dues_F26: withAudit({ type: 'charge', item: 'Dues', amount: 250, dueDate: '2026-09-15', date: '2026-09-01', accruesLate: true }, 'TR1') } } },
    adjustments: { F26: { BR1: { a1: withAudit({ points: 3, reason: 'Late to chapter', date: '2026-11-03', enteredBy: 'x' }, 'SB1') } } }
  };
}
var W0 = world();
var PP = 'settings/positions/';

// 9a. The capability guard catches removals too: a key or the whole perms map deleted, or perms replaced.
var POS_RULE = '/settings/positions/regent .validate';
refuses('Guard: a non-admin deleting a capability (regent settings, true to nothing) is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'regent/perms/settings'] = null; return w; })(), POS_RULE);
refuses('Guard: a non-admin deleting a stored false whose default is true (scribe tree) is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'scribe/perms/tree'] = null; return w; })(), '/settings/positions/scribe .validate');
refuses('Guard: a non-admin deleting a position\'s whole perms map is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'regent/perms'] = null; return w; })(), POS_RULE);
refuses('Guard: a non-admin replacing perms with { finance: true } is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'regent/perms'] = { finance: true }; return w; })(), POS_RULE);
refuses('Guard: a non-admin replacing a position without its perms is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'regent'] = { label: 'Regent', group: 'officer', order: 1 }; return w; })(), POS_RULE);
refuses('Guard: a non-admin adding a position with tree true is refused', W0, 'TR1', (function () { var w = {}; w[PP + 'house_manager'] = { label: 'House Manager', perms: { tree: true } }; return w; })(), '/settings/positions/house_manager .validate');
allows('Guard: an admin may delete a capability', W0, 'AD1', (function () { var w = {}; w[PP + 'regent/perms/settings'] = null; return w; })());
allows('Guard: an admin may replace perms', W0, 'AD1', (function () { var w = {}; w[PP + 'regent/perms'] = { finance: true }; return w; })());
allows('Guard: a non-admin may change a label', W0, 'TR1', (function () { var w = {}; w[PP + 'treasurer/label'] = 'Treasurer (Finance)'; return w; })());
allows('Guard: a non-admin may add a position with the guarded boxes false, or with no perms', W0, 'TR1', (function () {
  var w = {}; w[PP + 'house_manager'] = { label: 'House Manager', group: 'chair', order: 60, perms: { finance: true, settings: false, standards: false, tree: false } };
  w[PP + 'social_media_chair'] = { label: 'Social Media Chair', group: 'chair', order: 61 }; return w; })());
allows('Guard: a non-admin may still delete a whole position (accepted, documented)', W0, 'TR1', (function () { var w = {}; w[PP + 'scribe'] = null; return w; })());
(function () {   // Save positions as a non-admin sends it: the whole table, locked boxes as stored, one label and one free box changed
  var next = savedPositions();
  next.treasurer.label = 'Treasurer (Finance)'; next.social_chair.perms.finance = true;
  next.house_manager = { label: 'House Manager', group: 'chair', order: 60, perms: { finance: false, attendance: false, standards: false, service: false, pledges: false, settings: false, tree: false } };
  var w = {}; w['settings/positions'] = next;
  w['settings/history/-Nfix1'] = { group: 'positions', before: W0.settings.positions, after: next, changedBy: 'TR1', changedByName: 'x', changedAt: STAMP, note: '' };
  allows('Guard: a non-admin Save positions (page payload, with a new position) passes', W0, 'TR1', w);
})();

// 9b. A term's saved policy (terms/{term}/policy wins over settings/sheetPolicy in OpsCore.termSettings) is written
// once, by the update that closes the term (Semester Start); after that only an admin may change it.
var TERM_RULE = '/terms/F26/policy .validate';
function closedF26() { var w = world(); w.terms.F26.status = 'closed'; w.terms.F26.closedAt = STAMP; w.terms.F26.policy = { policy: { service: { extraHourErases: 0 } }, savedAt: STAMP }; return w; }
refuses('Term policy: a non-admin writing F26\'s policy while F26 is open is refused', W0, 'TR1', { 'terms/F26/policy': { savedAt: STAMP } }, TERM_RULE);
refuses('Term policy: a non-admin overwriting a closed term\'s policy is refused', closedF26(), 'TR1', { 'terms/F26/policy': { savedAt: STAMP } }, TERM_RULE);
refuses('Term policy: a non-admin writing a policy for a closed term that has none is refused', (function () { var w = closedF26(); delete w.terms.F26.policy; return w; })(), 'TR1', { 'terms/F26/policy': { savedAt: STAMP } }, TERM_RULE);
allows('Term policy: an admin may still write one', closedF26(), 'AD1', { 'terms/F26/policy': { savedAt: STAMP } });
function semesterStart(who) {   // semester.js startTerm, with the real OpsCore.closingWrites
  var w = {};
  w['terms/F26/status'] = 'closed'; w['terms/F26/closedAt'] = STAMP;
  w['terms/S27'] = { label: 'S27', startDate: '2027-01-12', endDate: null, status: 'active', createdBy: who, createdAt: STAMP };
  w['settings/currentTerm'] = 'S27';
  var closing = clone(OpsCore.closingWrites({ old: 'F26', id: 'S27', today: '2026-12-15', now: STAMP, me: { uid: who, name: 'x' },
    settings: OpsCore.termSettings(OpsCore.withDefaults({}), 'F26', null), directory: {}, ledger: W0.ledger.F26, carry: true }));
  Object.keys(closing).forEach(function (p) { w[p] = closing[p]; });
  return w;
}
allows('Term policy: Semester Start by the Treasurer (finance + settings) saves F26\'s policy', W0, 'TR1', semesterStart('TR1'));
allows('Term policy: Semester Start by an admin saves F26\'s policy', W0, 'AD1', semesterStart('AD1'));
allows('Term policy: Charge dues still writes the term\'s due date', W0, 'TR1', { 'terms/F26/duesDueDate': '2026-12-20', 'terms/F26/duesChargedAt': STAMP });

// 9c. Adjustment entries carry their points (a number) and their author, like ledger entries.
var ADJ_RULE = '/adjustments/F26/BR1/a9 .validate';
allows('Adjustments: the Demerits page push passes', W0, 'SB1', { 'adjustments/F26/BR1/-Nfix2': withAudit({ points: -2, reason: 'Credit', date: '2026-12-15', enteredBy: 'x' }, 'SB1') });
allows('Adjustments: a negative adjustment (-12) passes', W0, 'SB1', { 'adjustments/F26/BR1/-Nfix3': withAudit({ points: -12, reason: 'Credit', date: '2026-12-15', enteredBy: 'x' }, 'SB1') });
allows('Adjustments: the buy-out (ledger charge, payment and adjustment in one update) passes', W0, 'TR1', {
  'ledger/F26/BR1/buyout_k': withAudit({ type: 'charge', item: 'Buy-out', amount: 50, dueDate: '2026-12-15', date: '2026-12-15', accruesLate: false, demeritsIfLate: 0 }, 'TR1'),
  'ledger/F26/BR1/buyout_k_pay': withAudit({ type: 'payment', chargeId: 'buyout_k', amount: 50, date: '2026-12-15', method: 'buyout' }, 'TR1'),
  'adjustments/F26/BR1/buyout_k': withAudit({ points: -10, reason: 'Buy-out paid', date: '2026-12-15', enteredBy: 'x' }, 'TR1') });
refuses('Adjustments: one signed as another officer (createdBy not the writer) is refused', W0, 'TR1', { 'adjustments/F26/BR1/a9': withAudit({ points: 15, reason: 'x', date: '2026-12-15', enteredBy: 'x' }, 'SB1') }, ADJ_RULE);
refuses('Adjustments: a bare number is refused', W0, 'SB1', { 'adjustments/F26/BR1/a9': 99 }, ADJ_RULE);
refuses('Adjustments: points as text is refused', W0, 'SB1', { 'adjustments/F26/BR1/a9': withAudit({ points: '5', reason: 'x', date: '2026-12-15', enteredBy: 'x' }, 'SB1') }, ADJ_RULE);
refuses('Adjustments: one without createdAt is refused', W0, 'SB1', { 'adjustments/F26/BR1/a9': { points: 2, reason: 'x', createdBy: 'SB1' } }, ADJ_RULE);
refuses('Adjustments: overwriting is still refused, admins included', W0, 'AD1', { 'adjustments/F26/BR1/a1': withAudit({ points: 0, reason: 'x', date: '2026-12-15', enteredBy: 'x' }, 'AD1') }, 'no .write grants /adjustments/F26/BR1/a1');

// ── 10. Brother updates: seven new nodes. First the rule text (who each .read and .write names), then the reads and
// writes the pages make, judged as above. Capabilities only, never positions; members = member records. ──
var BU_NODES = ['memberRecords', 'memberProfiles', 'memberPhotos', 'updates', 'updateMarks', 'updateWindows', 'earlyAlum'];
var BU_OPEN = ['memberProfiles', 'memberPhotos', 'updateWindows'];   // the only new nodes every approved member may read
var T_ADMIN = "root.child('users').child(auth.uid).child('role').val() === 'admin'";
var T_APPROVED = "(root.child('users').child(auth.uid).exists() && root.child('users').child(auth.uid).child('role').val() !== 'pending')";
var T_SELF = 'auth.uid === $uid';
/** The capabilities a rule checks (perms/x === true), sorted. */
function capsIn(rule) {
  var out = [], re = /child\('perms'\)\.child\('([A-Za-z]+)'\)\.val\(\) === true/g, m;
  while ((m = re.exec(String(rule)))) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out.sort();
}
/** The legacy role names a rule compares with. */
function rolesIn(rule) {
  var out = [], re = /child\('role'\)\.val\(\) [!=]== '([A-Za-z_]+)'/g, m;
  while ((m = re.exec(String(rule)))) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out.sort();
}
/** Every .read and .write under a node, as 'path/.read' relative to it. */
function grantsUnder(node) {
  var out = {};
  (function walk(n, p) {
    Object.keys(n).forEach(function (k) {
      if (k === '.read' || k === '.write') out[(p ? p + '/' : '') + k] = n[k];
      else if (isObj(n[k])) walk(n[k], (p ? p + '/' : '') + k);
    });
  })(node || {}, '');
  return out;
}
// The intended grants: admin, the capabilities named, self ($uid), approved member (non-pending).
var BU_SHAPE = {
  memberRecords: {
    '.read': { admin: true, caps: ['members'] },
    '$uid/.read': { self: true },
    '$uid/.write': { admin: true, caps: ['members'], self: true, approved: true }
  },
  memberProfiles: {
    '.read': { approved: true },
    '$uid/.write': { admin: true, caps: ['members'], self: true, approved: true }
  },
  memberPhotos: {
    '.read': { approved: true },
    '$uid/.write': { admin: true, caps: ['members'], self: true, approved: true }
  },
  updates: {
    '$term/.read': { admin: true, caps: ['members'] },
    '$term/$uid/.read': { self: true },
    '$term/$uid/.write': { admin: true, caps: ['members'], self: true, approved: true }
  },
  updateMarks: {
    '$term/.read': { admin: true, caps: ['members'] },
    '$term/$uid/.read': { self: true },
    '$term/$uid/.write': { admin: true, caps: ['members'] }
  },
  updateWindows: {
    '.read': { approved: true },
    '$term/.write': { admin: true, caps: ['settings'] }
  },
  earlyAlum: {
    '$term/.read': { admin: true, caps: ['members'] },
    '$term/$uid/.read': { self: true },
    '$term/$uid/.write': { admin: true, caps: ['finance', 'members'] }   // an approval writes money: members and finance
  }
};
BU_NODES.forEach(function (n) {
  var node = R[n], want = BU_SHAPE[n], got = grantsUnder(node);
  ok(n + ': the node exists', isObj(node));
  ok(n + ': its .read and .write rules sit exactly at ' + Object.keys(want).join(', '),
    JSON.stringify(Object.keys(got).sort()) === JSON.stringify(Object.keys(want).sort()), 'found ' + Object.keys(got).join(', '));
  Object.keys(want).forEach(function (p) {
    var rule = got[p], w = want[p], name = n + '/' + p;
    ok(name + ' needs a signed-in user', has(rule, 'auth != null'));
    ok(name + (w.admin ? ' lets admins in' : ' does not name admins'), has(rule, T_ADMIN) === !!w.admin);
    ok(name + ' checks the capabilities [' + (w.caps || []).join(', ') + ']', JSON.stringify(capsIn(rule)) === JSON.stringify(w.caps || []), 'found [' + capsIn(rule).join(', ') + ']');
    ok(name + (w.self ? ' lets the brother himself in' : ' has no self branch'), has(rule, T_SELF) === !!w.self);
    ok(name + (w.approved ? ' needs an approved member' : ' does not open to every approved member'), has(rule, T_APPROVED) === !!w.approved);
    ok(name + ' names no position and no role but admin or pending', !has(rule, "child('positions')") &&
      rolesIn(rule).every(function (r) { return r === 'admin' || r === 'pending'; }), 'roles: ' + rolesIn(rule).join(', '));
  });
});
ok('updates: the brother\'s own write checks the window (opensAtMs, closesAtMs, now)', ['updateWindows', 'opensAtMs', 'closesAtMs', 'now'].every(function (x) {
  return has(at(R, ['updates', '$term', '$uid', '.write']), x);
}));
ok('earlyAlum: a members holder cannot change a recorded decision (the write looks at data.child(\'decision\'))',
  has(at(R, ['earlyAlum', '$term', '$uid', '.write']), "data.child('decision').exists()"));
ok('memberProfiles has .indexOn ["resumeBankOk"] (the Resume bank query)', JSON.stringify(at(R, ['memberProfiles', '.indexOn'])) === '["resumeBankOk"]');
// Every .read under a new node, judged: only the three open nodes name the approved-member clause, and none is a bare
// "signed in" or true.
BU_NODES.forEach(function (n) {
  var reads = grantsUnder(R[n]), open = BU_OPEN.indexOf(n) !== -1;
  Object.keys(reads).filter(function (p) { return /\.read$/.test(p); }).forEach(function (p) {
    var rule = reads[p];
    if (!open) ok(n + '/' + p + ' is not readable by every approved member', !has(rule, T_APPROVED));
    ok(n + '/' + p + ' is never open to anyone signed in', rule !== true && String(rule).replace(/\s/g, '') !== 'auth!=null');
  });
});

// The invented world: an admin (AD1), a Treasurer with finance and settings but not members (TR1), a members-only
// holder (MB1), an exec with every capability who is not an admin (EX1), plain brothers BR1 and BR2, a pledge (PN1) and
// a pending sign-up (PD1). Phones are 555 numbers and every email is @example.com.
var DAY = 24 * 3600 * 1000;
function buWorld() {
  var w = world();
  w.users.BR2 = { role: 'brother', status: 'active' };
  w.users.MB1 = { role: 'brother', status: 'active', perms: { members: true } };
  w.users.EX1 = { role: 'brother', status: 'active', perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } };
  w.users.PN1 = { role: 'pnm', status: 'pnm' };
  w.users.PD1 = { role: 'pending', status: 'pending' };
  w.updateWindows = { F26: { opensAt: '2026-08-01', opensAtMs: Date.UTC(2026, 7, 1, 4), createdBy: 'AD1', createdByName: 'x', createdAt: STAMP } };
  w.memberRecords = { BR2: { gpa: 3.2, phone: '803-555-0102', personalEmail: 'bravo.two@example.com', schoolEmail: 'b2@example.com', birthday: '2004-03-09', updatedAt: STAMP, updatedBy: 'BR2', source: 'update-F26' } };
  w.memberProfiles = { BR2: { major: 'Civil Engineering', gradTerm: 'S28', resumeBankOk: true, resumeUrl: 'https://drive.example.com/r2', updatedAt: STAMP, updatedBy: 'BR2' } };
  w.memberPhotos = { BR2: { data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', w: 192, h: 192, bytes: 30, createdAt: STAMP, by: 'BR2' } };
  w.updates = { F26: { BR2: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' }, earlyAlum: false, submittedAt: STAMP } } };
  w.updateMarks = { F26: { BR2: { enteredBy: 'MB1', enteredByName: 'x', enteredAt: STAMP, appliedAt: STAMP, appliedBy: 'AD1', appliedByName: 'x', appliedStatus: 'coop',
    brotherList: { sentAt: STAMP, sentBy: 'MB1', sentByName: 'x', fields: { phone: '803-555-0102', major: 'Civil Engineering' } } } } };
  w.earlyAlum = { F26: { BR2: { requestedAt: STAMP, decision: 'approved', meetingDate: '2026-12-07', decidedBy: 'EX1', decidedByName: 'x', decidedAt: STAMP, feeChargeKey: 'earlyalum_F26' } } };
  return w;
}
var BW = buWorld();
function withWindow(win) { var w = buWorld(); if (win === null) delete w.updateWindows.F26; else w.updateWindows.F26 = win; return w; }
function one(p, v) { var o = {}; o[p] = v; return o; }

// 10a. Reads. A plain brother reads only his own private nodes; profiles, photos and windows are for every approved member.
['memberRecords', 'memberRecords/BR2', 'memberRecords/BR2/gpa', 'memberRecords/BR2/phone', 'memberRecords/BR2/personalEmail', 'memberRecords/BR2/schoolEmail', 'memberRecords/BR2/birthday',
  'updates', 'updates/F26', 'updates/F26/BR2', 'updates/F26/BR2/away', 'updateMarks', 'updateMarks/F26', 'updateMarks/F26/BR2', 'updateMarks/F26/BR2/brotherList',
  'earlyAlum', 'earlyAlum/F26', 'earlyAlum/F26/BR2'].forEach(function (p) {
  ok('Read: a plain brother cannot read ' + p, !canRead(BW, 'BR1', p));
  ok('Read: a pledge cannot read ' + p, !canRead(BW, 'PN1', p));
  ok('Read: the Treasurer (finance, settings, no members) cannot read ' + p, !canRead(BW, 'TR1', p));
});
['memberRecords/BR1', 'memberRecords/BR1/gpa', 'updates/F26/BR1', 'updateMarks/F26/BR1', 'earlyAlum/F26/BR1'].forEach(function (p) {
  ok('Read: the brother reads his own ' + p, canRead(BW, 'BR1', p));
});
['memberRecords', 'memberRecords/BR2', 'updates/F26', 'updateMarks/F26', 'earlyAlum/F26', 'memberProfiles', 'memberPhotos', 'updateWindows'].forEach(function (p) {
  ok('Read: a members holder reads ' + p, canRead(BW, 'MB1', p));
  ok('Read: an admin reads ' + p, canRead(BW, 'AD1', p));
});
['memberProfiles', 'memberProfiles/BR2', 'memberPhotos', 'memberPhotos/BR2', 'updateWindows', 'updateWindows/F26'].forEach(function (p) {
  ok('Read: a plain brother reads ' + p, canRead(BW, 'BR1', p));
  ok('Read: a pledge reads ' + p, canRead(BW, 'PN1', p));
  ok('Read: a pending sign-up cannot read ' + p, !canRead(BW, 'PD1', p));
  ok('Read: nobody signed out reads ' + p, !canRead(BW, null, p));
});
// The same probe for every new node: below each, a plain brother reaches nothing of another brother's except the open three.
BU_NODES.forEach(function (n) {
  var probes = [n, n + '/BR2', n + '/F26', n + '/F26/BR2', n + '/BR2/x', n + '/F26/BR2/x'];
  var reached = probes.filter(function (p) { return canRead(BW, 'BR1', p); });
  if (BU_OPEN.indexOf(n) === -1) ok('Read: ' + n + ' gives a plain brother nothing of another brother\'s', reached.length === 0, 'reached ' + reached.join(', '));
  else ok('Read: ' + n + ' is readable by a plain brother (meant to be)', reached.length > 0);
});

// 10b. memberRecords (private: GPA, phone, emails, birthday).
var REC = { gpa: 3.45, phone: '(803) 555-0101', personalEmail: 'alpha.one@example.com', schoolEmail: 'a1@example.com', birthday: '2005-01-31', updatedAt: STAMP, updatedBy: 'BR1', source: 'update-S27' };
function rec(extra, by) { var r = clone(REC); if (by) r.updatedBy = by; Object.keys(extra || {}).forEach(function (k) { r[k] = extra[k]; }); return r; }
var RECV = '/memberRecords/BR1/';
allows('Records: a brother saves his own record', BW, 'BR1', one('memberRecords/BR1', rec()));
allows('Records: a pledge saves his own record', BW, 'PN1', one('memberRecords/PN1', rec({}, 'PN1')));
allows('Records: a brother changes one field of his record', BW, 'BR2', one('memberRecords/BR2/phone', '803-555-0199'));
allows('Records: a brother clears one field (null)', BW, 'BR2', one('memberRecords/BR2/birthday', null));
allows('Records: a members holder saves another brother\'s record', BW, 'MB1', one('memberRecords/BR1', rec({}, 'MB1')));
allows('Records: an admin saves another brother\'s record (the source the Fall 2026 import left on it)', BW, 'AD1', one('memberRecords/BR1', rec({ source: 'form-F26-import' }, 'AD1')));
allows('Records: a members holder deletes a record', BW, 'MB1', one('memberRecords/BR2', null));
refuses('Records: a brother cannot write another brother\'s record', BW, 'BR1', one('memberRecords/BR2', rec({}, 'BR1')), 'no .write grants /memberRecords/BR2');
refuses('Records: a brother cannot delete his whole record', BW, 'BR2', one('memberRecords/BR2', null), 'no .write grants /memberRecords/BR2');
refuses('Records: a pending sign-up cannot write his record', BW, 'PD1', one('memberRecords/PD1', rec({}, 'PD1')), 'no .write grants /memberRecords/PD1');
refuses('Records: the Treasurer (no members) cannot write another brother\'s record', BW, 'TR1', one('memberRecords/BR1', rec({}, 'TR1')), 'no .write grants /memberRecords/BR1');
refuses('Records: nobody signed out writes one', BW, null, one('memberRecords/BR1', rec()), 'no .write grants /memberRecords/BR1');
refuses('Records: no whole-node write (a members holder cannot replace every record at once)', BW, 'MB1', one('memberRecords', {}), 'no .write grants /memberRecords');
allows('Records: GPA 0 passes', BW, 'BR1', one('memberRecords/BR1', rec({ gpa: 0 })));
allows('Records: GPA 4 passes', BW, 'BR1', one('memberRecords/BR1', rec({ gpa: 4 })));
refuses('Records: GPA above 4 is refused', BW, 'BR1', one('memberRecords/BR1', rec({ gpa: 4.01 })), RECV + 'gpa .validate');
refuses('Records: GPA below 0 is refused', BW, 'BR1', one('memberRecords/BR1', rec({ gpa: -0.1 })), RECV + 'gpa .validate');
refuses('Records: GPA as text is refused', BW, 'BR1', one('memberRecords/BR1', rec({ gpa: '3.5' })), RECV + 'gpa .validate');
['phone', 'personalEmail', 'schoolEmail', 'source', 'updatedAt'].forEach(function (f) {
  allows('Records: ' + f + ' of 200 characters passes', BW, 'BR1', one('memberRecords/BR1/' + f, new Array(201).join('x')));
  refuses('Records: ' + f + ' of 201 characters is refused', BW, 'BR1', one('memberRecords/BR1/' + f, new Array(202).join('x')), RECV + f + ' .validate');
  refuses('Records: ' + f + ' as a number is refused', BW, 'BR1', one('memberRecords/BR1/' + f, 8035550101), RECV + f + ' .validate');
});
refuses('Records: a birthday not written YYYY-MM-DD is refused', BW, 'BR1', one('memberRecords/BR1', rec({ birthday: '1/31/2005' })), RECV + 'birthday .validate');
allows('Records: an empty birthday passes (a blank field)', BW, 'BR1', one('memberRecords/BR1', rec({ birthday: '' })));
refuses('Records: updatedBy another uid is refused', BW, 'BR1', one('memberRecords/BR1', rec({ updatedBy: 'AD1' })), RECV + 'updatedBy .validate');
refuses('Records: any other field is refused', BW, 'BR1', one('memberRecords/BR1', rec({ studentId: '000' })), RECV + 'studentId .validate');
refuses('Records: a bare value instead of a record is refused', BW, 'BR1', one('memberRecords/BR1', 'x'), '/memberRecords/BR1 .validate');

// 10c. memberProfiles (every approved member reads them: the Family Tree card and the Resume bank).
var PROF = { major: 'Mechanical Engineering', minor: 'Mathematics', gradTerm: 'S28', bio: 'Builds things.', linkedin: 'https://www.linkedin.com/in/alpha-one',
  societies: 'ASME, Example Society', resumeBankOk: true, resumeUrl: 'https://drive.example.com/file/a1', updatedAt: STAMP, updatedBy: 'BR1', source: 'update-S27' };
function prof(extra) { var r = clone(PROF); Object.keys(extra || {}).forEach(function (k) { if (extra[k] === undefined) delete r[k]; else r[k] = extra[k]; }); return r; }
var PROFV = '/memberProfiles/BR1/';
allows('Profiles: a brother saves his own profile', BW, 'BR1', one('memberProfiles/BR1', prof()));
allows('Profiles: a pledge saves his own profile', BW, 'PN1', one('memberProfiles/PN1', prof({ updatedBy: 'PN1' })));
allows('Profiles: a members holder saves another brother\'s profile', BW, 'MB1', one('memberProfiles/BR1', prof({ updatedBy: 'MB1' })));
refuses('Profiles: a brother cannot write another brother\'s profile', BW, 'BR1', one('memberProfiles/BR2/bio', 'x'), 'no .write grants /memberProfiles/BR2/bio');
refuses('Profiles: a brother cannot delete his whole profile', BW, 'BR2', one('memberProfiles/BR2', null), 'no .write grants /memberProfiles/BR2');
refuses('Profiles: a pending sign-up cannot write one', BW, 'PD1', one('memberProfiles/PD1', prof({ updatedBy: 'PD1' })), 'no .write grants /memberProfiles/PD1');
refuses('Profiles: the Treasurer (no members) cannot write another brother\'s', BW, 'TR1', one('memberProfiles/BR1', prof({ updatedBy: 'TR1' })), 'no .write grants /memberProfiles/BR1');
allows('Profiles: a bio of 1000 characters passes', BW, 'BR1', one('memberProfiles/BR1', prof({ bio: new Array(1001).join('x') })));
refuses('Profiles: a bio of 1001 characters is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ bio: new Array(1002).join('x') })), PROFV + 'bio .validate');
['major', 'minor'].forEach(function (f) {
  refuses('Profiles: ' + f + ' of 201 characters is refused', BW, 'BR1', one('memberProfiles/BR1', prof(one(f, new Array(202).join('x')))), PROFV + f + ' .validate');
});
refuses('Profiles: societies of 1001 characters is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ societies: new Array(1002).join('x') })), PROFV + 'societies .validate');
refuses('Profiles: graduation written as words is refused (a term code like S28)', BW, 'BR1', one('memberProfiles/BR1', prof({ gradTerm: 'Spring 2028' })), PROFV + 'gradTerm .validate');
allows('Profiles: an empty graduation passes', BW, 'BR1', one('memberProfiles/BR1', prof({ gradTerm: '' })));
refuses('Profiles: a LinkedIn link elsewhere is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ linkedin: 'https://example.com/in/a1' })), PROFV + 'linkedin .validate');
refuses('Profiles: a LinkedIn link over http is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ linkedin: 'http://www.linkedin.com/in/a1' })), PROFV + 'linkedin .validate');
allows('Profiles: linkedin.com without www passes', BW, 'BR1', one('memberProfiles/BR1', prof({ linkedin: 'https://linkedin.com/in/a1' })));
allows('Profiles: an empty LinkedIn passes', BW, 'BR1', one('memberProfiles/BR1', prof({ linkedin: '' })));
refuses('Profiles: a resume link without "OK for the resume bank" is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ resumeBankOk: undefined })), PROFV + 'resumeUrl .validate');
refuses('Profiles: a resume link with resumeBankOk false is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ resumeBankOk: false })), PROFV + 'resumeBankOk .validate');
allows('Profiles: no resume and resumeBankOk false passes', BW, 'BR1', one('memberProfiles/BR1', prof({ resumeBankOk: false, resumeUrl: undefined })));
allows('Profiles: unticking the resume bank removes the link in the same update', BW, 'BR2', { 'memberProfiles/BR2/resumeBankOk': false, 'memberProfiles/BR2/resumeUrl': null });
refuses('Profiles: unticking while the stored link stays is refused', BW, 'BR2', one('memberProfiles/BR2/resumeBankOk', false), '/memberProfiles/BR2/resumeBankOk .validate');
// A removed field runs no .validate of its own, so the link-needs-consent test also sits on the whole profile.
refuses('Profiles: removing "OK for the resume bank" (null) while the stored link stays is refused', BW, 'BR2', one('memberProfiles/BR2/resumeBankOk', null), '/memberProfiles/BR2 .validate');
refuses('Profiles: a members holder removing it while the stored link stays is refused too', BW, 'MB1', one('memberProfiles/BR2/resumeBankOk', null), '/memberProfiles/BR2 .validate');
allows('Profiles: removing the bank OK and the link (null) in the same update passes', BW, 'BR2', { 'memberProfiles/BR2/resumeBankOk': null, 'memberProfiles/BR2/resumeUrl': null });
allows('Profiles: removing only the link (the bank OK stays) passes', BW, 'BR2', one('memberProfiles/BR2/resumeUrl', null));
allows('Profiles: a one-field save that keeps the bank OK and the link passes', BW, 'BR2', one('memberProfiles/BR2/major', 'Chemical Engineering'));
refuses('Profiles: a resume link that is not https is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ resumeUrl: 'javascript:alert(1)' })), PROFV + 'resumeUrl .validate');
refuses('Profiles: resumeBankOk as text is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ resumeBankOk: 'yes', resumeUrl: undefined })), PROFV + 'resumeBankOk .validate');
refuses('Profiles: the photo is not stored in the profile (memberPhotos)', BW, 'BR1', one('memberProfiles/BR1', prof({ photo: 'data:image/jpeg;base64,/9j/' })), PROFV + 'photo .validate');
refuses('Profiles: GPA is not stored in the profile (private, memberRecords)', BW, 'BR1', one('memberProfiles/BR1', prof({ gpa: 3.5 })), PROFV + 'gpa .validate');
refuses('Profiles: a phone is not stored in the profile (private, memberRecords)', BW, 'BR1', one('memberProfiles/BR1', prof({ phone: '803-555-0101' })), PROFV + 'phone .validate');
refuses('Profiles: updatedBy another uid is refused', BW, 'BR1', one('memberProfiles/BR1', prof({ updatedBy: 'MB1' })), PROFV + 'updatedBy .validate');
refuses('Profiles: a bare value instead of a profile is refused', BW, 'BR1', one('memberProfiles/BR1', 'x'), '/memberProfiles/BR1 .validate');

// 10d. memberPhotos (one square JPEG per brother, the family tree's shape and limit).
var HEAD = 'data:image/jpeg;base64,';
function photo(data, extra) { var p = { data: data, w: 192, h: 192, bytes: 30, createdAt: STAMP, by: 'BR1' }; Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; }); return p; }
var PHV = '/memberPhotos/BR1/data .validate';
allows('Photos: a brother saves his own photo', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + '/9j/4AAQSkZJRgABAQ==')));
allows('Photos: a brother removes his own photo', BW, 'BR2', one('memberPhotos/BR2', null));
allows('Photos: a members holder saves one for a brother', BW, 'MB1', one('memberPhotos/BR1', photo(HEAD + '/9j/', { by: 'MB1' })));
refuses('Photos: a brother cannot write another brother\'s photo', BW, 'BR1', one('memberPhotos/BR2', photo(HEAD + '/9j/')), 'no .write grants /memberPhotos/BR2');
refuses('Photos: a pending sign-up cannot write one', BW, 'PD1', one('memberPhotos/PD1', photo(HEAD + '/9j/', { by: 'PD1' })), 'no .write grants /memberPhotos/PD1');
allows('Photos: 90000 characters pass', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + new Array(90001 - HEAD.length).join('A'))));
refuses('Photos: 90001 characters are refused', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + new Array(90002 - HEAD.length).join('A'))), PHV);
refuses('Photos: markup after the prefix is refused', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + '"><img src=x onerror=alert(1)>')), PHV);
refuses('Photos: a PNG is refused', BW, 'BR1', one('memberPhotos/BR1', photo('data:image/png;base64,iVBORw0KGgo=')), PHV);
refuses('Photos: the prefix alone is refused', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD)), PHV);
refuses('Photos: a photo without data is refused', BW, 'BR1', one('memberPhotos/BR1', { w: 192, h: 192, createdAt: STAMP, by: 'BR1' }), '/memberPhotos/BR1 .validate');
refuses('Photos: a bare data URL (not the { data } shape) is refused', BW, 'BR1', one('memberPhotos/BR1', HEAD + '/9j/'), '/memberPhotos/BR1 .validate');
refuses('Photos: any other field is refused', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + '/9j/', { note: 'x' })), '/memberPhotos/BR1/note .validate');
refuses('Photos: by another uid is refused', BW, 'BR1', one('memberPhotos/BR1', photo(HEAD + '/9j/', { by: 'AD1' })), '/memberPhotos/BR1/by .validate');

// 10d2. Delete on User Management (admin.js), built by the real OpsCore.accountDeleteWrites: the account goes with his
// private record, profile and photo, in one update. Only an admin may delete users, so nobody else's Delete passes.
(function () {
  var del = OpsCore.accountDeleteWrites('BR2');
  ok('Delete: the update holds users, directory, memberRecords, memberProfiles and memberPhotos of BR2',
    Object.keys(del).sort().join(',') === 'directory/BR2,memberPhotos/BR2,memberProfiles/BR2,memberRecords/BR2,users/BR2' && Object.keys(del).every(function (k) { return del[k] === null; }));
  allows('Delete: an admin removes the account, the private record, the profile and the photo in one update', BW, 'AD1', del);
  var pl = OpsCore.accountDeleteWrites('BR2', ['spring_2027_pc', 'fall_2027_pc']);
  ok('Delete: of somebody in a pledge class, the weekly forms too', pl['pledgeWeeks/spring_2027_pc/BR2'] === null && pl['pledgeWeeks/fall_2027_pc/BR2'] === null && Object.keys(pl).length === Object.keys(del).length + 2 && Object.keys(OpsCore.accountDeleteWrites('BR2', ['a/b'])).length === Object.keys(del).length);
  allows('Delete: and an admin may', BW, 'AD1', pl);
  refuses('Delete: a members holder (not an admin) cannot (users is admin only)', BW, 'MB1', del, 'no .write grants /users/BR2');
  refuses('Delete: the brother himself cannot', BW, 'BR2', del, 'no .write grants /users/BR2');
})();

// 10e. updates/{term}/{uid}: the brother's own answer, only while updateWindows/{term} is open by the server clock.
var UPD = { status: 'active', earlyAlum: false, submittedAt: STAMP };
function upd(extra) { var u = clone(UPD); Object.keys(extra || {}).forEach(function (k) { if (extra[k] === undefined) delete u[k]; else u[k] = extra[k]; }); return u; }
var UPV = '/updates/F26/BR1/';
var NO_GRANT = 'no .write grants /updates/F26/BR1';
var WIN = {
  'open (opened yesterday)': { opensAt: '2026-12-14', opensAtMs: NOW - DAY },
  'open (closes tomorrow)': { opensAt: '2026-12-14', opensAtMs: NOW - DAY, closesAtMs: NOW + DAY },
  'not open yet (opens tomorrow)': { opensAt: '2026-12-16', opensAtMs: NOW + DAY },
  'closed (closed an hour ago)': { opensAt: '2026-08-01', opensAtMs: NOW - 100 * DAY, closesAtMs: NOW - 3600 * 1000 },
  'closed (closes this very ms)': { opensAt: '2026-08-01', opensAtMs: NOW - 100 * DAY, closesAtMs: NOW },
  'opening this very ms': { opensAt: '2026-12-15', opensAtMs: NOW },
  'missing': null,
  'without opensAtMs (only the date)': { opensAt: '2026-12-14' }
};
Object.keys(WIN).forEach(function (label) {
  var db = withWindow(WIN[label]);
  // The rule and the takeover (OpsCore.mustSendUpdate) must agree: a brother sent to the update page can always send
  // it, and a brother the page cannot send for is never sent there.
  var open = OpsCore.mustSendUpdate({ status: 'active' }, WIN[label], null, NOW);
  var r = judge(db, 'BR1', one('updates/F26/BR1', upd()));
  ok('Updates: window ' + label + ': the brother may send his own update exactly when the takeover asks for it (' + (open ? 'open' : 'shut') + ')',
    r.ok === open, r.ok ? 'allowed' : r.why.join('; '));
  if (!open) refuses('Updates: window ' + label + ': his send is refused by the write rule', db, 'BR1', one('updates/F26/BR1', upd()), NO_GRANT);
  allows('Updates: window ' + label + ': a members holder may still enter one for him', db, 'MB1', one('updates/F26/BR1', upd()));
  allows('Updates: window ' + label + ': an admin may still enter one for him', db, 'AD1', one('updates/F26/BR1', upd()));
});
var OPEN = withWindow(WIN['open (opened yesterday)']);
['active', 'coop', 'abroad', 'pnm'].forEach(function (st) {   // every status the takeover asks can send
  var db = clone(OPEN); db.users.BR1.status = st; if (st === 'pnm') db.users.BR1.role = 'pnm';
  ok('Updates: the takeover asks a brother with status ' + st + ' and the rules let him send', OpsCore.mustSendUpdate({ status: st }, db.updateWindows.F26, null, NOW) &&
    judge(db, 'BR1', one('updates/F26/BR1', st === 'pnm' ? upd({ status: undefined, earlyAlum: undefined }) : upd())).ok);
});
allows('Updates: he changes his answer later in the semester (one field)', OPEN, 'BR2', one('updates/F26/BR2/status', 'abroad'));
allows('Updates: a co-op answer with the away details passes', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'coop', away: { where: 'Charlotte', org: 'Example Co', leaveDate: '2027-01-04', returnDate: '2027-05-07', distance: '90 miles' } })));
allows('Updates: an Early Alumnus request passes', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'active', earlyAlum: true })));
allows('Updates: the Alumni answer (status alumnus) passes', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'alumnus' })));
refuses('Updates: status "alumni" is refused (the users key is alumnus)', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'alumni' })), UPV + 'status .validate');
refuses('Updates: status pnm is refused (initiation changes it, not the update)', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'pnm' })), UPV + 'status .validate');
refuses('Updates: an update without submittedAt is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ submittedAt: undefined })), '/updates/F26/BR1 .validate');
allows('Updates: statusAt (when his status answer last changed, kept by PortalMembers.send) passes', OPEN, 'BR1', one('updates/F26/BR1', upd({ statusAt: '2026-12-10T15:00:00.000Z' })));
allows('Updates: an officer may enter one with statusAt', OPEN, 'MB1', one('updates/F26/BR1', upd({ statusAt: STAMP })));
refuses('Updates: statusAt that is not text is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ statusAt: 1765380000000 })), UPV + 'statusAt .validate');
refuses('Updates: statusAt of 201 characters is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ statusAt: new Array(202).join('x') })), UPV + 'statusAt .validate');
refuses('Updates: earlyAlum as text is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ earlyAlum: 'yes' })), UPV + 'earlyAlum .validate');
refuses('Updates: a leave date not written YYYY-MM-DD is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'coop', away: { leaveDate: 'January' } })), UPV + 'away/leaveDate .validate');
refuses('Updates: another away field is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'coop', away: { salary: '1' } })), UPV + 'away/salary .validate');
refuses('Updates: away as plain text (not the details) is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'coop', away: 'Charlotte' })), UPV + 'away .validate');
refuses('Updates: away of 201 characters is refused', OPEN, 'BR1', one('updates/F26/BR1', upd({ status: 'coop', away: { org: new Array(202).join('x') } })), UPV + 'away/org .validate');
['enteredBy', 'appliedAt', 'appliedBy', 'brotherList'].forEach(function (f) {   // officer marks live in updateMarks
  refuses('Updates: ' + f + ' is not stored in the update (it lives in updateMarks)', OPEN, 'MB1', one('updates/F26/BR1', upd(one(f, f === 'brotherList' ? { sentAt: STAMP } : 'MB1'))), UPV + f + ' .validate');
});
refuses('Updates: a brother cannot send another brother\'s update, even with the window open', OPEN, 'BR1', one('updates/F26/BR2', upd()), 'no .write grants /updates/F26/BR2');
refuses('Updates: a brother cannot delete his update', OPEN, 'BR2', one('updates/F26/BR2', null), 'no .write grants /updates/F26/BR2');
refuses('Updates: a pending sign-up cannot send one', OPEN, 'PD1', one('updates/F26/PD1', upd()), 'no .write grants /updates/F26/PD1');
refuses('Updates: the Treasurer (no members) cannot enter one for a brother', OPEN, 'TR1', one('updates/F26/BR1', upd()), NO_GRANT);
refuses('Updates: a brother cannot write a term with no window (S27 before it opens)', OPEN, 'BR1', one('updates/S27/BR1', upd()), 'no .write grants /updates/S27/BR1');
refuses('Updates: a key that is not a term code is refused, admins included', OPEN, 'AD1', one('updates/2026/BR1', upd()), '/updates/2026/BR1 .validate');
refuses('Updates: no whole-term write (a members holder cannot replace a term at once)', OPEN, 'MB1', one('updates/F26', {}), 'no .write grants /updates/F26');

// 10f. updateMarks (officer marks; a brother's own send can never touch them).
allows('Marks: a members holder marks an update entered for a brother', BW, 'MB1', { 'updateMarks/F26/BR1/enteredBy': 'MB1', 'updateMarks/F26/BR1/enteredByName': 'x', 'updateMarks/F26/BR1/enteredAt': STAMP });
allows('Marks: an admin marks a status applied', BW, 'AD1', { 'updateMarks/F26/BR1/appliedAt': STAMP, 'updateMarks/F26/BR1/appliedBy': 'AD1', 'updateMarks/F26/BR1/appliedByName': 'x', 'updateMarks/F26/BR1/appliedStatus': 'coop' });
allows('Marks: a members holder records the Brother List fields sent', BW, 'MB1', one('updateMarks/F26/BR1/brotherList', { sentAt: STAMP, sentBy: 'MB1', sentByName: 'x', fields: { major: 'Mechanical Engineering', graduation: 'Spring 2028', phone: '(803) 555-0101', schoolEmail: 'a1@example.com', personalEmail: 'alpha.one@example.com', minor: 'Mathematics' } }));
refuses('Marks: a Brother List field that is not one of the six is refused', BW, 'MB1', one('updateMarks/F26/BR1/brotherList', { sentAt: STAMP, sentBy: 'MB1', fields: { name: 'x' } }), '/updateMarks/F26/BR1/brotherList/fields/name .validate');
refuses('Marks: any other field is refused', BW, 'MB1', one('updateMarks/F26/BR1/note', 'x'), '/updateMarks/F26/BR1/note .validate');
refuses('Marks: a brother cannot write his own marks', BW, 'BR2', one('updateMarks/F26/BR2/appliedAt', STAMP), 'no .write grants /updateMarks/F26/BR2/appliedAt');
refuses('Marks: a brother cannot delete his own marks', BW, 'BR2', one('updateMarks/F26/BR2', null), 'no .write grants /updateMarks/F26/BR2');
refuses('Marks: the Treasurer (no members) cannot write them', BW, 'TR1', one('updateMarks/F26/BR1/appliedAt', STAMP), 'no .write grants /updateMarks/F26/BR1/appliedAt');
allows('Marks: an officer may re-write an entered-by mark with his own uid', BW, 'MB1', one('updateMarks/F26/BR1/enteredBy', 'MB1'));
refuses('Marks: enteredBy cannot name another brother', BW, 'MB1', one('updateMarks/F26/BR1/enteredBy', 'BR2'), '/updateMarks/F26/BR1/enteredBy .validate');
allows('Marks: an officer keeps the stored enteredBy of another officer (same value)', BW, 'AD1', one('updateMarks/F26/BR2/enteredBy', 'MB1'));
refuses('Marks: an admin cannot change the stored enteredBy to a third uid', BW, 'AD1', one('updateMarks/F26/BR2/enteredBy', 'EX1'), '/updateMarks/F26/BR2/enteredBy .validate');
refuses('Marks: appliedBy cannot name another brother', BW, 'MB1', one('updateMarks/F26/BR1/appliedBy', 'AD1'), '/updateMarks/F26/BR1/appliedBy .validate');
allows('Marks: appliedBy keeps its stored value', BW, 'MB1', one('updateMarks/F26/BR2/appliedBy', 'AD1'));
refuses('Marks: brotherList sentBy cannot name another brother', BW, 'MB1', one('updateMarks/F26/BR1/brotherList', { sentAt: STAMP, sentBy: 'AD1', fields: { major: 'x' } }), '/updateMarks/F26/BR1/brotherList/sentBy .validate');
allows('Marks: brotherList sentBy keeps its stored value', BW, 'AD1', one('updateMarks/F26/BR2/brotherList/sentBy', 'MB1'));
refuses('Marks: brotherList fields must be a set of fields, not text', BW, 'MB1', one('updateMarks/F26/BR1/brotherList', { sentAt: STAMP, sentBy: 'MB1', fields: 'major' }), '/updateMarks/F26/BR1/brotherList/fields .validate');
(function () {   // a brother's own save of his whole update leaves the marks node exactly as it was
  var db = withWindow(WIN['open (opened yesterday)']), before = JSON.stringify(db.updateMarks.F26.BR2);
  var r = judge(db, 'BR2', one('updates/F26/BR2', upd({ status: 'abroad' })));
  var after = setAt(db, segs('updates/F26/BR2'), upd({ status: 'abroad' }));
  ok('Marks: a brother\'s own save of his whole update passes and leaves his marks untouched', r.ok && JSON.stringify(after.updateMarks.F26.BR2) === before, r.why.join('; '));
})();

// 10g. The sends the update page makes (PortalMembers.send): one multi-path update.
function brotherSend(uid, extra) {
  var w = {};
  w['memberRecords/' + uid] = rec({}, uid);
  w['memberProfiles/' + uid] = prof({ updatedBy: uid });
  w['memberPhotos/' + uid] = photo(HEAD + '/9j/4AAQ', { by: uid });
  w['updates/F26/' + uid] = upd();
  Object.keys(extra || {}).forEach(function (k) { w[k] = extra[k]; });
  return w;
}
allows('Send: a brother\'s own send (record, profile, photo, update) passes while the window is open', OPEN, 'BR1', brotherSend('BR1'));
refuses('Send: the same send with the window closed is refused as a whole (the update part)', withWindow(WIN['closed (closed an hour ago)']), 'BR1', brotherSend('BR1'), NO_GRANT);
refuses('Send: a brother\'s send that tries to set his own marks is refused as a whole', OPEN, 'BR1', brotherSend('BR1', { 'updateMarks/F26/BR1/enteredBy': 'BR1' }), 'no .write grants /updateMarks/F26/BR1/enteredBy');
(function () {   // an officer enters it for him: the same paths with the officer as author, plus the entered-by mark
  var w = {};
  w['memberRecords/BR1'] = rec({}, 'MB1'); w['memberProfiles/BR1'] = prof({ updatedBy: 'MB1' }); w['memberPhotos/BR1'] = photo(HEAD + '/9j/', { by: 'MB1' });
  w['updates/F26/BR1'] = upd(); w['updateMarks/F26/BR1/enteredBy'] = 'MB1'; w['updateMarks/F26/BR1/enteredByName'] = 'x'; w['updateMarks/F26/BR1/enteredAt'] = STAMP;
  allows('Send: a members holder enters a brother\'s update for him (with the entered-by mark), window closed', withWindow(WIN['closed (closed an hour ago)']), 'MB1', w);
})();

// 10g2. The resume card (PortalMembers.saveResume): the link and the OK in one update, at any time, also before there is a profile.
function resumeSave(uid, by, url) {
  var w = {}, base = 'memberProfiles/' + uid;
  w[base + '/resumeUrl'] = url; w[base + '/resumeBankOk'] = url !== null; w[base + '/updatedAt'] = STAMP; w[base + '/updatedBy'] = by; w[base + '/source'] = uid === by ? 'resume' : 'officer-resume';
  return w;
}
allows('Resume card: a pledge with no profile yet saves a link, with no update open', withWindow(null), 'PN1', resumeSave('PN1', 'PN1', 'https://drive.google.com/file/d/x/view'));
allows('Resume card: a member takes the link off', withWindow(null), 'BR2', resumeSave('BR2', 'BR2', null));
allows('Resume card: a members holder saves one for someone', BW, 'MB1', resumeSave('BR2', 'MB1', 'https://drive.google.com/file/d/x/view'));
allows('Resume card: a members holder clears it for someone', BW, 'MB1', resumeSave('BR2', 'MB1', null));
refuses('Resume card: not for someone else without members', BW, 'BR1', resumeSave('BR2', 'BR1', null), 'no .write grants /memberProfiles/BR2/resumeUrl');
refuses('Resume card: not for a pending sign-up', BW, 'PD1', resumeSave('PD1', 'PD1', 'https://drive.google.com/file/d/x/view'), 'no .write grants /memberProfiles/PD1/resumeUrl');

// 10h. updateWindows (Semester Setup: admin or settings).
var WINREC = { opensAt: '2027-01-01', opensAtMs: Date.UTC(2027, 0, 1, 5), createdBy: 'AD1', createdByName: 'x', createdAt: STAMP };
function win(extra, by) { var r = clone(WINREC); if (by) r.createdBy = by; Object.keys(extra || {}).forEach(function (k) { if (extra[k] === undefined) delete r[k]; else r[k] = extra[k]; }); return r; }
allows('Windows: an admin opens S27 and closes F26 in one update', BW, 'AD1', { 'updateWindows/S27': win(), 'updateWindows/F26/closesAtMs': WINREC.opensAtMs });
allows('Windows: a settings holder (the Treasurer) opens one', BW, 'TR1', one('updateWindows/S27', win({}, 'TR1')));
refuses('Windows: a members-only holder cannot open one', BW, 'MB1', one('updateWindows/S27', win({}, 'MB1')), 'no .write grants /updateWindows/S27');
refuses('Windows: a plain brother cannot open or move one', BW, 'BR1', one('updateWindows/F26/closesAtMs', NOW + DAY), 'no .write grants /updateWindows/F26/closesAtMs');
refuses('Windows: no whole-node write', BW, 'AD1', one('updateWindows', {}), 'no .write grants /updateWindows');
refuses('Windows: a window without opensAtMs is refused (rules cannot read a date string)', BW, 'AD1', one('updateWindows/S27', win({ opensAtMs: undefined })), '/updateWindows/S27 .validate');
refuses('Windows: opensAtMs as text is refused', BW, 'AD1', one('updateWindows/S27', win({ opensAtMs: '1798779600000' })), '/updateWindows/S27/opensAtMs .validate');
refuses('Windows: closesAtMs as text is refused', BW, 'AD1', one('updateWindows/F26/closesAtMs', 'now'), '/updateWindows/F26/closesAtMs .validate');
refuses('Windows: an opening day not written YYYY-MM-DD is refused', BW, 'AD1', one('updateWindows/S27', win({ opensAt: 'Jan 1' })), '/updateWindows/S27/opensAt .validate');
refuses('Windows: a key that is not a term code is refused', BW, 'AD1', one('updateWindows/spring', win()), '/updateWindows/spring .validate');
refuses('Windows: any other field is refused', BW, 'AD1', one('updateWindows/S27', win({ note: 'x' })), '/updateWindows/S27/note .validate');

// 10i. earlyAlum/{term}/{uid}: written at the decision; after that only an admin changes it. A denial needs members
// (or admin). An approval writes money, so it needs members and finance (or admin), even when it is written alone.
var EA = { requestedAt: STAMP, decision: 'approved', meetingDate: '2026-12-14', decidedBy: 'EX1', decidedByName: 'x', decidedAt: STAMP, feeChargeKey: 'earlyalum_F26', duesReversalKey: 'rev_dues_F26' };
function ea(extra, by) { var r = clone(EA); if (by) r.decidedBy = by; Object.keys(extra || {}).forEach(function (k) { if (extra[k] === undefined) delete r[k]; else r[k] = extra[k]; }); return r; }
var EAV = '/earlyAlum/F26/BR1/';
var EA_DENIED = { decision: 'denied', feeChargeKey: undefined, duesReversalKey: undefined };
allows('Early Alumnus: an exec (members and finance) records an approval', BW, 'EX1', one('earlyAlum/F26/BR1', ea()));
allows('Early Alumnus: a members holder records a denial (no money keys)', BW, 'MB1', one('earlyAlum/F26/BR1', ea(EA_DENIED, 'MB1')));
refuses('Early Alumnus: a members holder without finance cannot record an approval (it writes money)', BW, 'MB1', one('earlyAlum/F26/BR1', ea({}, 'MB1')), 'no .write grants /earlyAlum/F26/BR1');
refuses('Early Alumnus: a members holder without finance cannot record an approval with no fee key either', BW, 'MB1', one('earlyAlum/F26/BR1', ea({ feeChargeKey: undefined, duesReversalKey: undefined }, 'MB1')), 'no .write grants /earlyAlum/F26/BR1');
refuses('Early Alumnus: a members holder without finance cannot approve himself', BW, 'MB1', one('earlyAlum/F26/MB1', ea({}, 'MB1')), 'no .write grants /earlyAlum/F26/MB1');
allows('Early Alumnus: a second fee key (earlyalum_F26_2, the first was reversed) passes', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ feeChargeKey: 'earlyalum_F26_2' })));
allows('Early Alumnus: an admin records one', BW, 'AD1', one('earlyAlum/F26/BR1', ea({}, 'AD1')));
refuses('Early Alumnus: a members holder cannot change a recorded decision', BW, 'MB1', one('earlyAlum/F26/BR2/decision', 'denied'), 'no .write grants /earlyAlum/F26/BR2/decision');
refuses('Early Alumnus: a members holder cannot replace a recorded decision', BW, 'MB1', one('earlyAlum/F26/BR2', ea(EA_DENIED, 'MB1')), 'no .write grants /earlyAlum/F26/BR2');
refuses('Early Alumnus: a members holder cannot delete a recorded decision', BW, 'MB1', one('earlyAlum/F26/BR2', null), 'no .write grants /earlyAlum/F26/BR2');
refuses('Early Alumnus: an exec (members and finance, not an admin) cannot change a recorded decision either', BW, 'EX1', one('earlyAlum/F26/BR2', ea(EA_DENIED)), 'no .write grants /earlyAlum/F26/BR2');
allows('Early Alumnus: an admin may change a recorded decision', BW, 'AD1', one('earlyAlum/F26/BR2', ea({ decision: 'denied', feeChargeKey: undefined }, 'AD1')));
allows('Early Alumnus: an admin may delete a recorded decision', BW, 'AD1', one('earlyAlum/F26/BR2', null));
refuses('Early Alumnus: a brother cannot record his own', BW, 'BR1', one('earlyAlum/F26/BR1', ea({}, 'BR1')), 'no .write grants /earlyAlum/F26/BR1');
refuses('Early Alumnus: the Treasurer (finance, no members) cannot record one', BW, 'TR1', one('earlyAlum/F26/BR1', ea({}, 'TR1')), 'no .write grants /earlyAlum/F26/BR1');
refuses('Early Alumnus: a decision other than approved or denied is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ decision: 'maybe' })), EAV + 'decision .validate');
refuses('Early Alumnus: a decision without the meeting date is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ meetingDate: undefined })), '/earlyAlum/F26/BR1 .validate');
refuses('Early Alumnus: a record without a decision is refused (it is created at the decision)', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ decision: undefined })), '/earlyAlum/F26/BR1 .validate');
refuses('Early Alumnus: a meeting date not written YYYY-MM-DD is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ meetingDate: 'Dec 14' })), EAV + 'meetingDate .validate');
refuses('Early Alumnus: decidedBy another uid is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({}, 'AD1')), EAV + 'decidedBy .validate');
refuses('Early Alumnus: a fee key that is not this term\'s Early Alumnus fee is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ feeChargeKey: 'dues_F26' })), EAV + 'feeChargeKey .validate');
refuses('Early Alumnus: another term\'s fee key is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ feeChargeKey: 'earlyalum_S27' })), EAV + 'feeChargeKey .validate');
refuses('Early Alumnus: any other field is refused', BW, 'EX1', one('earlyAlum/F26/BR1', ea({ amount: 90 })), EAV + 'amount .validate');
refuses('Early Alumnus: a key that is not a term code is refused, admins included', BW, 'AD1', one('earlyAlum/fall/BR1', ea({}, 'AD1')), '/earlyAlum/fall/BR1 .validate');
(function () {   // the approval as the page writes it: the decision and the money in one update, by an exec (members + finance)
  var e = OpsCore.earlyAlumEntries(BW.ledger.F26.BR1, OpsCore.withDefaults({}), { term: 'F26', date: '2026-12-15', meetingDate: '2026-12-14' });
  var w = {};
  w['earlyAlum/F26/BR1'] = ea({ feeChargeKey: e.chargeKey, duesReversalKey: 'rev_dues_F26' }, 'EX1');
  w['ledger/F26/BR1/' + e.chargeKey] = withAudit(clone(e.charge), 'EX1');
  if (e.reversal) w['ledger/F26/BR1/rev_dues_F26'] = withAudit(clone(e.reversal), 'EX1');
  ok('Early Alumnus: the fixture approval has a fee and a dues reversal', !!e.charge && !!e.reversal);
  allows('Early Alumnus: an exec (members and finance) records the approval with the fee and the dues reversal in one update', BW, 'EX1', w);
  var mb = (function () { var m = {}; Object.keys(w).forEach(function (k) { m[k] = w[k]; }); m['earlyAlum/F26/BR1'] = ea({ feeChargeKey: e.chargeKey }, 'MB1');
    m['ledger/F26/BR1/' + e.chargeKey] = withAudit(clone(e.charge), 'MB1'); if (e.reversal) m['ledger/F26/BR1/rev_dues_F26'] = withAudit(clone(e.reversal), 'MB1'); return m; })();
  refuses('Early Alumnus: a members-only holder cannot write the money (ledger needs finance), so the whole approval is refused', BW, 'MB1', mb,
    'no .write grants /ledger/F26/BR1/' + e.chargeKey);
  refuses('Early Alumnus: in that update the approval itself is refused too (it needs finance)', BW, 'MB1', mb, 'no .write grants /earlyAlum/F26/BR1');
})();

// 10j. The Brother updates screen's own writes, built by the same OpsCore.earlyAlumDecision the page uses. An admin's
// approval in the started term adds his status the way PortalOps.saveUser writes it (users, directory, a statusHistory
// row) in that one update; anyone else's approval must leave the status out (users is admin only), and Apply is
// saveUser's paths plus the applied mark.
(function () {
  var S0 = OpsCore.withDefaults({});
  function decision(who, name, extra) {
    var input = { term: 'F26', uid: 'BR1', decision: 'approved', meetingDate: '2026-12-14', today: '2026-12-15', now: STAMP, me: { uid: who, name: name },
      ledger: clone(BW.ledger.F26.BR1), settings: S0, requestedAt: STAMP, reversalKey: 'k' + who, prior: null };
    Object.keys(extra || {}).forEach(function (k) { input[k] = extra[k]; });
    return OpsCore.earlyAlumDecision(input);
  }
  function statusPaths(uid, to, by) {   // what saveUser adds for a status change
    var w = {}, u = clone(BW.users[uid]);
    u.status = to; u.updatedBy = by; u.updatedAt = STAMP;
    w['users/' + uid] = u;
    w['directory/' + uid] = { name: 'Avery Quill', rollNumber: '501', status: to, positions: {}, sortOrder: 0 };
    w['statusHistory/' + uid + '/h1'] = { from: 'active', to: to, effective: '2026-12-15', by: by, byName: 'x', at: STAMP };
    return w;
  }
  function merge(a, b) { var o = {}; [a, b].forEach(function (x) { Object.keys(x).forEach(function (k) { o[k] = x[k]; }); }); return o; }
  var byAdmin = decision('AD1', 'Jordan Admin'), byExec = decision('EX1', 'Riley Exec');
  ok('Page writes: the fixture approval reverses the unpaid dues and charges the fee', !!byAdmin.duesReversal && !!byAdmin.fee && Object.keys(byAdmin.writes).length === 3);
  allows('Page writes: an admin approves in the started term with his status in the same update', BW, 'AD1', merge(byAdmin.writes, statusPaths('BR1', 'alumnus', 'AD1')));
  allows('Page writes: an exec (members and finance, not an admin) approves without the status', BW, 'EX1', byExec.writes);
  refuses('Page writes: the same approval with the status is refused as a whole (users is admin only), so the page leaves it to an admin', BW, 'EX1',
    merge(byExec.writes, statusPaths('BR1', 'alumnus', 'EX1')), 'no .write grants /users/BR1');
  allows('Page writes: a members-only holder records a denial (the decision alone)', BW, 'MB1', decision('MB1', 'Morgan Records', { decision: 'denied', ledger: null }).writes);
  var paidLedger = clone(BW.ledger.F26.BR1);
  paidLedger.p1 = withAudit({ type: 'payment', chargeId: 'dues_F26', amount: 100, date: '2026-12-01', method: 'cash' }, 'TR1');
  var w0 = clone(BW); w0.ledger.F26.BR1 = paidLedger;
  var paid = decision('EX1', 'Riley Exec', { ledger: clone(paidLedger) });
  ok('Page writes: dues partly paid: no reversal, the fee and the decision only', !paid.duesReversal && paid.duesKept && Object.keys(paid.writes).length === 2);
  allows('Page writes: that approval passes for an exec', w0, 'EX1', paid.writes);
  // An admin changes an approval to a denial: the fee reversal goes with the decision; only an admin may.
  var w1 = clone(BW);
  Object.keys(byAdmin.writes).forEach(function (p) { w1 = setAt(w1, segs(p), byAdmin.writes[p]); });
  var undo = decision('AD1', 'Jordan Admin', { decision: 'denied', ledger: clone(w1.ledger.F26.BR1), prior: clone(w1.earlyAlum.F26.BR1), reversalKey: 'kAD2' });
  ok('Page writes: the change to a denial reverses the unpaid fee', !!undo.feeReversal && undo.feeReversal.reverses === 'earlyalum_F26' && undo.duesStayReversed);
  allows('Page writes: an admin changes the approval to a denial with the fee reversal in one update', w1, 'AD1', undo.writes);
  refuses('Page writes: an exec who is not an admin cannot (the decision is locked)', w1, 'EX1',
    decision('EX1', 'Riley Exec', { decision: 'denied', ledger: clone(w1.ledger.F26.BR1), prior: clone(w1.earlyAlum.F26.BR1), reversalKey: 'kEX2' }).writes, 'no .write grants /earlyAlum/F26/BR1');
  // Apply (admin): saveUser's paths and the applied mark, signed by him.
  var mark = { 'updateMarks/F26/BR1/appliedAt': STAMP, 'updateMarks/F26/BR1/appliedBy': 'AD1', 'updateMarks/F26/BR1/appliedByName': 'Jordan Admin', 'updateMarks/F26/BR1/appliedStatus': 'coop' };
  allows('Page writes: Apply by an admin (status and the applied mark in one update)', BW, 'AD1', merge(statusPaths('BR1', 'coop', 'AD1'), mark));
  refuses('Page writes: Apply by a members holder is refused (the page shows Apply to admins only)', BW, 'MB1',
    merge(statusPaths('BR1', 'coop', 'MB1'), { 'updateMarks/F26/BR1/appliedAt': STAMP, 'updateMarks/F26/BR1/appliedBy': 'MB1' }), 'no .write grants /users/BR1');
})();

// 10k. Semester Setup's Start with the new term's statuses. An admin's Start holds each change the way the real
// PortalOps.userWrites builds it (users, directory, a statusHistory row) and the applied mark, beside the closing writes
// (Start charges no dues); a non-admin starter (finance and settings) sends no status, and the same status paths from him are refused.
(function () {
  var PortalOps = (function () {   // the real ops-db.js over a stand-in that only hands out push keys
    var n = 0, box = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
      isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt, Promise: Promise };
    box.window = box;
    box.firebase = { database: function () { return { ref: function () { return { push: function () { return { key: 'h' + (++n) }; } }; } }; } };
    vm.createContext(box);
    ['ops-core.js', 'ops-db.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(repo, 'portal', 'js', f), 'utf8'), box, { filename: f }); });
    return box.PortalOps;
  })();
  function merge() { var o = {}; Array.prototype.forEach.call(arguments, function (x) { Object.keys(x).forEach(function (k) { o[k] = x[k]; }); }); return o; }
  function statuses(who) {   // BR2 goes Co-op: userWrites and the applied mark, as startTerm adds them
    var w = PortalOps.userWrites('BR2', clone(BW.users.BR2), { status: 'coop', statusEffective: '2027-01-12' }, { uid: who, name: 'x' }, OpsCore.withDefaults({}));
    var m = 'updateMarks/S27/BR2/';
    w[m + 'appliedAt'] = STAMP; w[m + 'appliedBy'] = who; w[m + 'appliedByName'] = 'x'; w[m + 'appliedStatus'] = 'coop';
    return w;
  }
  var adminStatuses = statuses('AD1');
  ok('Start statuses: userWrites gives users, a statusHistory row and directory for BR2',
    Object.keys(adminStatuses).filter(function (k) { return k.indexOf('updateMarks/') !== 0; }).map(function (k) { return k.replace(/\/h\d+$/, '/*'); }).join(',') === 'users/BR2,statusHistory/BR2/*,directory/BR2');
  allows('Start statuses: an admin\'s Start with the status changes and their applied marks in the one update passes', BW, 'AD1', merge(semesterStart('AD1'), adminStatuses));
  allows('Start statuses: a non-admin\'s Start (finance and settings) without them passes', BW, 'TR1', semesterStart('TR1'));
  allows('Start: the Treasurer\'s Charge dues in the new term passes, with its due date', BW, 'TR1', { 'terms/S27/duesDueDate': '2027-02-01', 'terms/S27/duesChargedAt': STAMP,
    'ledger/S27/BR1/dues_S27': withAudit({ type: 'charge', item: 'Dues', amount: 250, dueDate: '2027-02-01', date: '2027-01-15', accruesLate: true, demeritsIfLate: 0 }, 'TR1') });
  refuses('Start statuses: the same Start by him with the status changes is refused as a whole (users is admin only)', BW, 'TR1', merge(semesterStart('TR1'), statuses('TR1')), 'no .write grants /users/BR2');
  refuses('Start statuses: an applied mark signed as another officer is refused', BW, 'AD1', merge(semesterStart('AD1'), statuses('AD1'), { 'updateMarks/S27/BR2/appliedBy': 'EX1' }), '/updateMarks/S27/BR2/appliedBy .validate');
})();

// ── 11. site/stats: the numbers on the public pages. Anyone reads it, admins and members holders write it, and it can
// hold nothing but the totals. ──
(function () {
  var N = { activeMembers: 88, brothersAllTime: 523, serviceHoursSince2026: 1758, serviceHoursLatest: 847, serviceHoursLatestTerm: 'Fall 2026', averageGpa: 3.8, updatedAt: STAMP };
  function stats(extra) { var o = clone(N); Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; }); return one('site/stats', o); }
  ok('Stats: anyone reads site/stats, signed in or not', canRead(BW, null, 'site/stats') && canRead(BW, 'BR1', 'site/stats'));
  ok('Stats: site itself is still not readable signed out', !canRead(BW, null, 'site'));
  allows('Stats: an admin saves them', BW, 'AD1', stats());
  allows('Stats: a members holder saves them', BW, 'MB1', stats());
  allows('Stats: without the GPA and the latest term they pass', BW, 'MB1', stats({ averageGpa: null, serviceHoursLatest: null, serviceHoursLatestTerm: null }));
  ['BR1', 'TR1', 'PD1', null].forEach(function (who) { refuses('Stats: ' + (who || 'nobody signed out') + ' cannot save them', BW, who, stats(), 'no .write grants /site/stats'); });
  refuses('Stats: a members holder still cannot write site/rush', BW, 'MB1', one('site/rush/isOpen', true), 'no .write grants /site/rush/isOpen');
  refuses('Stats: any other child (a name) is refused, admins included', BW, 'AD1', stats({ names: 'x' }), '/site/stats/names .validate');
  refuses('Stats: 0 active members is refused', BW, 'AD1', stats({ activeMembers: 0 }), '/site/stats/activeMembers .validate');
  refuses('Stats: text for a number is refused', BW, 'AD1', stats({ brothersAllTime: '523' }), '/site/stats/brothersAllTime .validate');
  refuses('Stats: a GPA over 4 is refused', BW, 'AD1', stats({ averageGpa: 4.2 }), '/site/stats/averageGpa .validate');
  refuses('Stats: a term that is not a term name is refused', BW, 'AD1', stats({ serviceHoursLatestTerm: 'Fall 2026 <b>' }), '/site/stats/serviceHoursLatestTerm .validate');
  refuses('Stats: without the active members they are refused', BW, 'AD1', stats({ activeMembers: null }), '/site/stats .validate');
})();

var NOT_FINAL = " && !root.child('terms').child($termId).child('finalizedAt').exists()";   // section 18
// ── 12. PD hours: the pd holder decides, an Active brother sends his own while it is pending (pledges owe none), and only pd holders,
// admins and he himself see the proof. ──
(function () {
  var w = clone(BW);
  w.users.PC1 = { role: 'brother', status: 'active', perms: { pd: true } };
  w.users.SV1 = { role: 'brother', status: 'active', perms: { service: true } };
  w.users.ST1 = { role: 'brother', status: 'active', perms: { standards: true } };
  w.users.ML1 = { role: 'brother', status: 'active', perms: { pledges: true } };
  w.users.CO1 = { role: 'brother', status: 'coop' };
  w.users.AB1 = { role: 'brother', status: 'abroad' };
  w.users.AL1 = { role: 'brother', status: 'alumnus' };
  w.users.NS1 = { role: 'brother' };
  var JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  function entry(o) { var e = { kind: 'interview', kindLabel: 'Interview', title: 'Example Works', hours: 1, requestedHours: 1, date: '2027-02-01', vouchedBy: 'x', status: 'pending', submittedAt: 1 }; Object.keys(o || {}).forEach(function (k) { e[k] = o[k]; }); return e; }
  w.pdHours = { S27: { BR1: { mine: entry(), done: entry({ status: 'approved', hours: 3 }) }, BR2: { his: entry() } } };
  w.proof = { pd: { S27: { BR1: { p1: { data: JPEG, createdAt: STAMP } } } } };
  // Reads
  ['AD1', 'PC1', 'ST1', 'TR1'].forEach(function (who) { ok('PD: ' + who + ' reads the term', canRead(w, who, 'pdHours/S27')); });
  ['BR1', 'SV1', 'ML1', 'PN1', 'PD1', 'MB1', null].forEach(function (who) { ok('PD: ' + (who || 'nobody signed out') + ' cannot read the term, or another brother', !canRead(w, who, 'pdHours/S27') && !canRead(w, who, 'pdHours/S27/BR2')); });
  ok('PD: a brother reads his own', canRead(w, 'BR1', 'pdHours/S27/BR1'));
  ['AD1', 'PC1', 'BR1'].forEach(function (who) { ok('PD proof: ' + who + ' sees BR1\'s photo', canRead(w, who, 'proof/pd/S27/BR1/p1')); });
  ['BR2', 'SV1', 'ST1', 'ML1', 'TR1', 'PN1', 'PD1', null].forEach(function (who) { ok('PD proof: ' + (who || 'nobody signed out') + ' does not (an offer letter is private)', !canRead(w, who, 'proof/pd/S27/BR1/p1')); });
  // A brother sends his own
  w.users.PN0 = { role: 'pnm' };
  ['BR1', 'NS1'].forEach(function (who) { allows('PD: ' + who + ' sends a pending entry of his own', w, who, one('pdHours/S27/' + who + '/new', entry())); });
  ['CO1', 'AB1', 'AL1', 'PD1', 'PN1', 'PN0'].forEach(function (who) { refuses('PD: ' + who + ' cannot (the page hides the form for the same people)', w, who, one('pdHours/S27/' + who + '/new', entry()), 'no .write grants /pdHours/S27/' + who + '/new'); });
  refuses('PD: a brother cannot send one already approved', w, 'BR1', one('pdHours/S27/BR1/new', entry({ status: 'approved' })), 'no .write grants /pdHours/S27/BR1/new');
  refuses('PD: a brother cannot approve his own pending one', w, 'BR1', one('pdHours/S27/BR1/mine/status', 'approved'), 'no .write grants /pdHours/S27/BR1/mine/status');
  refuses('PD: a brother cannot change an approved one', w, 'BR1', one('pdHours/S27/BR1/done', entry({ hours: 5 })), 'no .write grants /pdHours/S27/BR1/done');
  refuses('PD: a brother cannot write another brother\'s', w, 'BR1', one('pdHours/S27/BR2/new', entry()), 'no .write grants /pdHours/S27/BR2/new');
  allows('PD: a brother takes a pending one back', w, 'BR1', one('pdHours/S27/BR1/mine', null));
  allows('PD: and its photo with it', w, 'BR1', { 'pdHours/S27/BR1/mine': null, 'proof/pd/S27/BR1/p1': null });
  allows('PD: everything the form sends', w, 'BR1', one('pdHours/S27/BR1/new', entry({ photoIds: ['p1'], description: new Array(501).join('x'), vouchedBy: new Array(121).join('x'), name: 'Ben Example' })));
  ['description', 'vouchedBy', 'kindLabel', 'name', 'date', 'reviewNote'].forEach(function (f) { var o = {}; o[f] = { toString: 'x' }; refuses('PD: ' + f + ' has to be text', w, 'BR1', one('pdHours/S27/BR1/new', entry(o)), '/pdHours/S27/BR1/new .validate'); });
  refuses('PD: a description of 1,001 characters is refused', w, 'BR1', one('pdHours/S27/BR1/new', entry({ description: new Array(1002).join('x') })), '/pdHours/S27/BR1/new .validate');
  refuses('PD: a brother cannot delete an approved one', w, 'BR1', one('pdHours/S27/BR1/done', null), 'no .write grants /pdHours/S27/BR1/done');
  // The chair decides
  var ref = 'pdHours/S27/BR1/mine/', decide = {}; decide[ref + 'status'] = 'approved'; decide[ref + 'hours'] = 0.5; decide[ref + 'reviewedBy'] = 'PC1'; decide[ref + 'reviewNote'] = '';
  allows('PD: the PD chair approves', w, 'PC1', decide);
  allows('PD: an admin approves', w, 'AD1', decide);
  ['SV1', 'ST1', 'ML1', 'TR1', 'BR2'].forEach(function (who) { refuses('PD: ' + who + ' cannot approve', w, who, decide, 'no .write grants /pdHours/S27/BR1/mine/status'); });
  allows('PD: the chair credits two people at once', w, 'PC1', { 'pdHours/S27/BR1/bulk_talk_20270201': entry({ status: 'approved' }), 'pdHours/S27/BR2/bulk_talk_20270201': entry({ status: 'approved' }) });
  allows('PD: the chair puts one kind in place of another', w, 'PC1', { 'pdHours/S27/BR1/bulk_workshop_talk_20270201': entry({ status: 'approved' }), 'pdHours/S27/BR1/done': null });
  w.changeLog = { S27: { k0: { what: 'someone else\'s demerits' } } };
  [['PC1', 'the PD chair'], ['SV1', 'the service chair']].forEach(function (c) {
    allows('Change log: ' + c[1] + ' logs a change', w, c[0], one('changeLog/S27/k1', { what: 'x', by: c[0] }));
    ok('Change log: ' + c[1] + ' cannot read it (it names demerits, buy-outs and excuses)', !canRead(w, c[0], 'changeLog/S27') && !canRead(w, c[0], 'changeLog/S27/k0'));
    refuses('Change log: ' + c[1] + ' cannot change a line of it', w, c[0], one('changeLog/S27/k0', { what: 'y' }), 'no .write grants /changeLog/S27/k0');
    refuses('Change log: ' + c[1] + ' cannot delete a line of it', w, c[0], one('changeLog/S27/k0', null), 'no .write grants /changeLog/S27/k0');
    refuses('Change log: ' + c[1] + ' cannot clear it', w, c[0], one('changeLog/S27', null), 'no .write grants /changeLog/S27');
  });
  ['AD1', 'ST1', 'TR1'].forEach(function (who) { ok('Change log: ' + who + ' still reads it', canRead(w, who, 'changeLog/S27')); });
  refuses('Change log: a brother cannot add to it', w, 'BR1', one('changeLog/S27/k1', { what: 'x', by: 'BR1' }), 'no .write grants /changeLog/S27/k1');
  // Shape
  [['more than 24 hours', { hours: 25 }], ['hours below 0', { hours: -1 }], ['hours as text', { hours: '3' }], ['an unknown status', { status: 'ok' }], ['no title', { title: null }], ['a title over 200 characters', { title: new Array(202).join('x') }], ['no kind', { kind: null }]].forEach(function (c) {
    refuses('PD: ' + c[0] + ' is refused, admins included', w, 'AD1', one('pdHours/S27/BR1/new', entry(c[1])), '/pdHours/S27/BR1/new .validate');
  });
  // Photos
  allows('PD proof: a brother adds his own photo', w, 'BR1', one('proof/pd/S27/BR1/p2', { data: JPEG, createdAt: STAMP }));
  ['CO1', 'PN1'].forEach(function (who) { refuses('PD proof: ' + who + ' cannot (he sends no PD hours)', w, who, one('proof/pd/S27/' + who + '/p2', { data: JPEG, createdAt: STAMP }), 'no .write grants /proof/pd/S27/' + who + '/p2'); });
  refuses('PD proof: nobody swaps a photo already sent', w, 'BR1', one('proof/pd/S27/BR1/p1', { data: JPEG + 'AA', createdAt: STAMP }), 'no .write grants /proof/pd/S27/BR1/p1');
  allows('PD proof: an admin clears a term with the other two kinds', w, 'AD1', { 'proof/excuse/S27': null, 'proof/service/S27': null, 'proof/pd/S27': null });
  refuses('PD proof: the PD chair cannot clear a term', w, 'PC1', one('proof/pd/S27', null), 'no .write grants /proof/pd/S27');
  ok('service: who may send is the same rule as an excuse, until the semester is finalized', at(R, ['service', '$termId', '$uid', '$id', '.write']) === at(R, ['excuses', '$termId', '$uid', '$id', '.write']) + NOT_FINAL, 'the .write differs');
})();

// ── 13. Chapter minutes: brothers read what is published, never a draft and never a pledge; attendance holders write. ──
(function () {
  var w = clone(BW);
  w.users.SC1 = { role: 'brother', status: 'active', perms: { attendance: true } };
  w.users.SV1 = { role: 'brother', status: 'active', perms: { service: true, pd: true, standards: true, settings: true, finance: true, pledges: true, members: true } };
  w.users.CO1 = { role: 'brother', status: 'coop' };
  w.users.AL1 = { role: 'brother', status: 'alumnus' };
  w.users.NS1 = { role: 'brother' };
  w.users.PO1 = { role: 'pnm' };
  w.users.PS1 = { role: 'brother', status: 'pending' };
  function mins(o) { var m = { title: 'Chapter 2', date: '2027-01-24', present: 72, active: 88, publishedAt: STAMP, publishedBy: 'SC1', links: [{ label: 'Shirts', url: 'https://forms.example.com/a', due: '2027-01-31' }], sections: { service: 'x' } }; Object.keys(o || {}).forEach(function (k) { m[k] = o[k]; }); return m; }
  w.minutes = { S27: { m1: mins() } };
  w.minutesDrafts = { S27: { m2: { title: 'Not ready' } } };
  ['AD1', 'BR1', 'SC1', 'SV1', 'CO1', 'AL1', 'NS1'].forEach(function (who) { ok('Minutes: ' + who + ' reads a term', canRead(w, who, 'minutes/S27')); });
  ['PN1', 'PO1', 'PD1', 'PS1', null].forEach(function (who) { ok('Minutes: ' + (who || 'nobody signed out') + ' cannot (pledges, pending sign-ups)', !canRead(w, who, 'minutes/S27') && !canRead(w, who, 'minutes/S27/m1')); });
  ['AD1', 'SC1'].forEach(function (who) { ok('Minutes drafts: ' + who + ' reads them', canRead(w, who, 'minutesDrafts/S27')); });
  ['BR1', 'SV1', 'CO1', 'AL1', 'PN1', 'PD1', null].forEach(function (who) { ok('Minutes drafts: ' + (who || 'nobody signed out') + ' cannot', !canRead(w, who, 'minutesDrafts/S27') && !canRead(w, who, 'minutesDrafts/S27/m2')); });
  ['minutes', 'minutesDrafts'].forEach(function (n) { ok(n + ': no one reads every term at once', !canRead(w, 'AD1', n)); });
  var publish = { 'minutes/S27/m2': mins(), 'minutesDrafts/S27/m2': null };
  allows('Minutes: publishing writes the minutes alone; the draft goes in a second write', w, 'SC1', one('minutes/S27/m2', mins()));
  allows('Minutes: a draft may hold a row that is not finished', w, 'SC1', one('minutesDrafts/S27/m3', { links: [{ due: '2027-02-01' }], business: [{ yes: 45, no: 3 }] }));
  ['AD1', 'SC1'].forEach(function (who) { allows('Minutes: ' + who + ' saves a draft', w, who, one('minutesDrafts/S27/m3', { title: 'x' })); allows('Minutes: ' + who + ' publishes and clears the draft in one update', w, who, publish); allows('Minutes: ' + who + ' corrects published ones', w, who, one('minutes/S27/m1', mins({ correctedAt: STAMP, correctedNote: 'x' }))); });
  ['BR1', 'SV1', 'PN1', 'PD1'].forEach(function (who) { refuses('Minutes: ' + who + ' cannot publish', w, who, one('minutes/S27/m2', mins()), 'no .write grants /minutes/S27/m2'); refuses('Minutes: ' + who + ' cannot write a draft', w, who, one('minutesDrafts/S27/m3', { title: 'x' }), 'no .write grants /minutesDrafts/S27/m3'); });
  allows('Minutes: an admin deletes one', w, 'AD1', one('minutes/S27/m1', null));
  refuses('Minutes: the Scribe cannot delete published ones', w, 'SC1', one('minutes/S27/m1', null), 'no .write grants /minutes/S27/m1');
  refuses('Minutes: nobody clears a term in one write', w, 'AD1', one('minutes/S27', null), 'no .write grants /minutes/S27');
  [['no title', { title: null }], ['a long title', { title: new Array(123).join('x') }], ['a date that is not one', { date: 'Jan 24' }], ['no publisher', { publishedBy: null }], ['no publish time', { publishedAt: null }]].forEach(function (c) { refuses('Minutes: ' + c[0] + ' is refused, admins included', w, 'AD1', one('minutes/S27/m2', mins(c[1])), '/minutes/S27/m2 .validate'); });
  refuses('Minutes: a link must be http(s)', w, 'AD1', one('minutes/S27/m2', mins({ links: [{ label: 'x', url: 'javascript:alert(1)' }] })), '/minutes/S27/m2/links/0/url .validate');
  allows('Minutes: Https:// with a capital, and an address of 2,000 characters', w, 'SC1', one('minutes/S27/m2', mins({ slidesUrl: 'Https://a.example.com', links: [{ label: 'x', url: 'https://' + new Array(1993).join('x') }] })));
  refuses('Minutes: an address of 2,001 characters is refused', w, 'SC1', one('minutes/S27/m2', mins({ links: [{ label: 'x', url: 'https://' + new Array(1994).join('x') }] })), '/minutes/S27/m2/links/0/url .validate');
  refuses('Minutes: so must the slides', w, 'AD1', one('minutes/S27/m2', mins({ slidesUrl: 'javascript:alert(1)' })), '/minutes/S27/m2/slidesUrl .validate');
})();

// ── 14. The leaderboards: every approved member reads them, pledges too; only the service (or pd) holder and admins write
//        them, and only the finished board fits in them. An entry says internal, external or nothing. ──
(function () {
  var w = clone(BW);
  w.users.SV1 = { role: 'brother', status: 'active', perms: { service: true } };
  w.users.OT1 = { role: 'brother', status: 'active', perms: { pd: true, standards: true, settings: true, finance: true, pledges: true, members: true, attendance: true } };
  w.users.NS1 = { role: 'brother' };
  w.users.PS1 = { role: 'pending', status: 'pending' };
  function board(o) { var b = { hours: 40, owing: 80, met: 3, tied: 0, split: true, updatedAt: STAMP, top: [{ uid: 'BR1', hours: 9.5, internal: 4, external: 5.5, group: 'Alpha' }, { uid: 'PN1', hours: 3, internal: 0, external: 3, group: 'Pledges' }], classes: [{ name: 'Alpha', people: 4, each: 6.3 }] }; Object.keys(o || {}).forEach(function (k) { if (o[k] === null) delete b[k]; else b[k] = o[k]; }); return b; }
  w.serviceBoard = { S27: board() };
  w.service = { S27: { BR1: { a: { status: 'approved', hours: 9.5 } } } };
  ['AD1', 'BR1', 'SV1', 'NS1', 'PN1'].forEach(function (who) { ok('Leaderboard: ' + who + ' reads it', canRead(w, who, 'serviceBoard/S27')); });
  ['PD1', 'PS1', 'nobody', null].forEach(function (who) { ok('Leaderboard: ' + (who || 'someone signed out') + ' cannot', !canRead(w, who, 'serviceBoard/S27')); });
  ok('Leaderboard: the hours behind it stay with the officers', !canRead(w, 'NS1', 'service/S27') && !canRead(w, 'NS1', 'service/S27/BR1') && !canRead(w, 'PN1', 'service/S27'));
  ['AD1', 'SV1'].forEach(function (who) { allows('Leaderboard: ' + who + ' saves it', w, who, one('serviceBoard/F26', board())); });
  allows('Leaderboard: a term without any hours', w, 'SV1', one('serviceBoard/F26', { hours: 0, owing: 0, met: 0, tied: 0, split: false, updatedAt: STAMP }));
  ['BR1', 'PN1', 'OT1', 'PD1', null].forEach(function (who) { refuses('Leaderboard: ' + (who || 'someone signed out') + ' cannot write it', w, who, one('serviceBoard/S27', board()), 'no .write grants /serviceBoard/S27'); refuses('Leaderboard: ' + (who || 'someone signed out') + ' cannot put himself first', w, who, one('serviceBoard/S27/top/0/hours', 99), 'no .write grants /serviceBoard/S27/top/0/hours'); });
  [['no time', { updatedAt: null }, ''], ['a note', { note: 'x' }, '/note'], ['hours as text', { hours: '40' }, '/hours'], ['an eleventh place', { top: Array.apply(null, Array(11)).map(function () { return { uid: 'BR1', hours: 1 }; }) }, '/top/10'], ['someone with no hours', { top: [{ uid: 'BR1', hours: 0 }] }, '/top/0/hours'], ['a name in it', { top: [{ uid: 'BR1', hours: 1, name: 'x' }] }, '/top/0/name'], ['a class of two', { classes: [{ name: 'Alpha', people: 2, each: 1 }] }, '/classes/0/people'], ['who is short', { short: ['BR2'] }, '/short']].forEach(function (c) { refuses('Leaderboard: ' + c[0] + ' is refused, admins included', w, 'AD1', one('serviceBoard/S27', board(c[1])), '/serviceBoard/S27' + c[2] + ' .validate'); });
  refuses('Leaderboard: a term that is not one', w, 'AD1', one('serviceBoard/x', board()), '/serviceBoard/x .validate');
  // PD: the same, for the pd holder, and without the kinds
  function pdb(o) { return Object.assign({ hours: 40, owing: 60, met: 3, tied: 0, updatedAt: STAMP, top: [{ uid: 'BR1', hours: 6.5, group: 'Alpha' }], classes: [{ name: 'Alpha', people: 4, each: 3.3 }] }, o); }
  w.users.PH1 = { role: 'brother', status: 'active', perms: { pd: true } }; delete w.users.OT1.perms.pd; w.users.OT1.perms.service = true; w.pdBoard = { S27: pdb() }; w.pdHours = { S27: { BR1: { a: { status: 'approved', hours: 6.5 } } } };
  ['AD1', 'BR1', 'PH1', 'NS1', 'PN1'].forEach(function (who) { ok('PD leaderboard: ' + who + ' reads it', canRead(w, who, 'pdBoard/S27')); });
  ['PD1', 'PS1', 'nobody', null].forEach(function (who) { ok('PD leaderboard: ' + (who || 'someone signed out') + ' cannot', !canRead(w, who, 'pdBoard/S27')); });
  ok('PD leaderboard: the hours behind it stay with the officers', !canRead(w, 'NS1', 'pdHours/S27') && !canRead(w, 'NS1', 'pdHours/S27/BR1'));
  ['AD1', 'PH1'].forEach(function (who) { allows('PD leaderboard: ' + who + ' saves it', w, who, one('pdBoard/F27', pdb())); });
  ['BR1', 'PN1', 'OT1', 'SV1', 'PD1', null].forEach(function (who) { refuses('PD leaderboard: ' + (who || 'someone signed out') + ' cannot write it', w, who, one('pdBoard/S27', pdb()), 'no .write grants /pdBoard/S27'); });
  [['no time', { updatedAt: null }, ''], ['a note', { note: 'x' }, '/note'], ['kinds', { split: true }, '/split'], ['an eleventh place', { top: Array.apply(null, Array(11)).map(function () { return { uid: 'BR1', hours: 1 }; }) }, '/top/10'], ['someone with no hours', { top: [{ uid: 'BR1', hours: 0 }] }, '/top/0/hours'], ['a name in it', { top: [{ uid: 'BR1', hours: 1, name: 'x' }] }, '/top/0/name'], ['a class of two', { classes: [{ name: 'Alpha', people: 2, each: 1 }] }, '/classes/0/people']].forEach(function (c) { refuses('PD leaderboard: ' + c[0] + ' is refused, admins included', w, 'AD1', one('pdBoard/S27', pdb(c[1])), '/pdBoard/S27' + c[2] + ' .validate'); });
  refuses('PD leaderboard: a term that is not one', w, 'AD1', one('pdBoard/x', pdb()), '/pdBoard/x .validate');
  function entry(o) { var e = { status: 'pending', hours: 2, eventName: 'x' }; Object.keys(o || {}).forEach(function (k) { e[k] = o[k]; }); return e; }
  ['internal', 'external'].forEach(function (k) { allows('Service: a brother says ' + k, w, 'BR1', one('service/S27/BR1/n', entry({ kind: k }))); });
  allows('Service: an entry without a kind, as in Fall 2026', w, 'BR1', one('service/S27/BR1/n', entry()));
  refuses('Service: any other kind is refused', w, 'SV1', one('service/S27/BR1/n', entry({ kind: 'both' })), '/service/S27/BR1/n .validate');
})();

// ── 15. Pledges. The Marshal, Pledge Aunt and Pledge Uncle hold pledges and nothing else: they let a waiting sign-up that asked for
//        Pledge in, and open and close the weekly form. A pledge reads his own class and sends his own weeks. ──
(function () {
  var PortalOps = (function () {
    var n = 0, box = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt, Promise: Promise };
    box.window = box; box.firebase = { database: function () { return { ref: function () { return { push: function () { return { key: 'h' + (++n) }; } }; } }; } };
    vm.createContext(box);
    ['ops-core.js', 'ops-db.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(repo, 'portal', 'js', f), 'utf8'), box, { filename: f }); });
    return box.PortalOps;
  })();
  function account(name, o) { var u = { name: name, email: name.toLowerCase().replace(' ', '.') + '@example.com', rollNumber: '', createdAt: STAMP }; Object.keys(o).forEach(function (k) { u[k] = o[k]; }); return u; }
  var w = {
    users: {
      AD1: ROOT.users.AD1, BR1: ROOT.users.BR1, SB1: ROOT.users.SB1,
      AUNT: account('Indigo Aunt', { role: 'user', status: 'active', perms: { pledges: true }, positions: { pledge_aunt: true } }),
      P1: account('Pat Pledge', { role: 'pnm', status: 'pnm' }), P2: account('Quinn Pledge', { role: 'pnm', status: 'pnm' }), GONE: account('Dana Dropped', { role: 'pnm', status: 'pnm' }), DONE: account('Nico New', { role: 'user', status: 'active' }),
      W1: account('Wren Waiting', { role: 'pending', requestedStatus: 'pnm' }), W2: account('Val Visitor', { role: 'pending', requestedStatus: 'active' })
    },
    directory: { BR1: { name: 'Bo Brother', status: 'active' }, AD1: { name: 'Ada Admin', status: 'active' }, P1: { name: 'Pat Pledge', status: 'pnm' }, P2: { name: 'Quinn Pledge', status: 'pnm' } },
    pledgeClasses: { s27: { label: 'Spring 2027 PC', startDate: '2027-02-04' }, f26: { label: 'Fall 2026 PC', startDate: '2026-09-17' } },
    pledges: { P1: { classId: 's27' }, P2: { classId: 'f26' }, GONE: { classId: 's27', depledgedAt: '2027-02-20' }, DONE: { classId: 's27' }, DEL: { classId: 's27' } },
    pledgeAttendance: { s27: { m0: { P1: { present: true }, P2: { present: true } } } },
    pledgeForms: { s27: { '2027-02-01': { closed: true, events: { a: { title: 'Bowling', date: '2027-02-05' } } }, '2027-02-08': { events: { b: { title: 'Trivia', date: '2027-02-10' } } } } },
    pledgeWeeks: { s27: { P1: { '2027-02-08': { chats: { AD1: 'exec', LEFT: true }, sentAt: STAMP } } } },
    ledger: { S27: { P1: { x: withAudit({ type: 'charge', amount: 1, date: '2027-02-01' }, 'AD1') }, BR1: { x: withAudit({ type: 'charge', amount: 1, date: '2027-02-01' }, 'AD1') } } }
  };
  function letIn(who, uid, patch, more) {   // what Let them in sends: the real userWrites, and the class in the same update
    var all = PortalOps.userWrites(uid, clone(w.users[uid]), Object.assign({ status: 'pnm', rollNumber: '' }, patch), { uid: who, name: 'x' }, OpsCore.withDefaults({}));
    all['pledges/' + uid + '/classId'] = 's27'; all['pledges/' + uid + '/startDate'] = '2027-02-04'; all['pledges/' + uid + '/depledgedAt'] = null;
    all['pledgeAttendance/s27/m0/' + uid] = { present: true, markedBy: who, markedAt: STAMP };
    Object.keys(more || {}).forEach(function (k) { all[k] = more[k]; });
    return all;
  }
  function changed(path, change) { var all = letIn('AUNT', 'W1'); Object.keys(all).forEach(function (p) { if (p.indexOf(path) === 0) all[p] = change(clone(all[p])); }); return all; }
  function set(k, v) { return function (o) { o[k] = v; return o; }; }
  ['AUNT', 'AD1'].forEach(function (who) { allows('Let in: ' + who + ' lets a waiting pledge in, into the class and present, in one update', w, who, letIn(who, 'W1')); });
  refuses('Let in: a plain brother cannot', w, 'BR1', letIn('BR1', 'W1'), 'no .write grants /users/W1');
  refuses('Let in: nor who only holds standards', w, 'SB1', letIn('SB1', 'W1'), 'no .write grants /users/W1');
  refuses('Let in: nor the sign-up itself', w, 'W1', { 'users/W1': letIn('W1', 'W1')['users/W1'] }, '/users/W1 .validate');
  refuses('Let in: not somebody who asked to be a brother', w, 'AUNT', letIn('AUNT', 'W2'), 'no .write grants /users/W2');
  refuses('Let in: not as an active brother', w, 'AUNT', letIn('AUNT', 'W1', { status: 'active' }), 'no .write grants /users/W1');
  refuses('Let in: a member is not touched', w, 'AUNT', { 'users/BR1/status': 'pnm' }, 'no .write grants /users/BR1/status');
  refuses('Let in: nor a pledge who is in already', w, 'AUNT', letIn('AUNT', 'P1'), 'no .write grants /users/P1');
  refuses('Let in: no position comes with it', w, 'AUNT', changed('users/', set('positions', { regent: true })), '/users/W1 .validate');
  refuses('Let in: no capability either', w, 'AUNT', changed('users/', set('perms', { finance: true })), '/users/W1 .validate');
  refuses('Let in: not as an admin', w, 'AUNT', changed('users/', set('role', 'admin')), 'no .write grants /users/W1');
  refuses('Let in: not under another name', w, 'AUNT', changed('users/', set('name', 'Somebody Else')), '/users/W1 .validate');
  refuses('Let in: nor another email', w, 'AUNT', changed('users/', set('email', 'aunt@example.com')), '/users/W1 .validate');
  refuses('Let in: signed by whoever did it', w, 'AUNT', changed('users/', set('updatedBy', 'AD1')), '/users/W1/updatedBy .validate');
  refuses('Let in: nothing else can be stored with it', w, 'AUNT', changed('users/', set('adminVia', 'x')), '/users/W1/adminVia .validate');
  refuses('Directory: only together with the account', w, 'AUNT', { 'directory/W1': letIn('AUNT', 'W1')['directory/W1'] }, 'no .write grants /directory/W1');
  refuses('Directory: with the same name', w, 'AUNT', changed('directory/', set('name', 'Somebody Else')), 'no .write grants /directory/W1');
  refuses('Directory: without a position', w, 'AUNT', changed('directory/', set('positions', { regent: true })), 'no .write grants /directory/W1');
  refuses('Directory: nobody else\'s entry', w, 'AUNT', letIn('AUNT', 'W1', null, { 'directory/BR1/status': 'alumnus' }), 'no .write grants /directory/BR1/status');
  refuses('Status history: only to pledge', w, 'AUNT', changed('statusHistory/', set('to', 'active')), 'no .write grants /statusHistory/W1/' + Object.keys(changed('statusHistory/', set('to', 'active'))).filter(function (p) { return /^statusHistory/.test(p); })[0].split('/').pop().replace(/\d+$/, function (n) { return +n - 1; }));
  refuses('Status history: not on its own', w, 'AUNT', { 'statusHistory/P1/z': { from: null, to: 'pnm', by: 'AUNT', at: STAMP } }, 'no .write grants /statusHistory/P1/z');

  // What a pledge reads.
  ['pledgeClasses/s27', 'pledgeForms/s27', 'pledgeWeeks/s27/P1', 'pledges/P1', 'pledgeAttendance/s27/m0/P1', 'directory', 'ledger/S27/P1', 'service/S27/P1'].forEach(function (p) { ok('A pledge reads ' + p, canRead(w, 'P1', p)); });
  ['pledgeClasses', 'pledgeClasses/f26', 'pledgeForms', 'pledgeForms/f26', 'pledgeWeeks/s27', 'pledgeWeeks/s27/P2', 'pledges', 'pledges/P2', 'pledgeAttendance/s27', 'pledgeAttendance/s27/m0', 'pledgeAttendance/s27/m0/P2', 'users', 'ledger/S27/BR1'].forEach(function (p) { ok('... but not ' + p, !canRead(w, 'P1', p)); });
  ['P2', 'GONE', 'DONE', 'DEL', 'W1', 'BR1', null].forEach(function (who) { ok('The class and its forms: not for ' + (who || 'someone signed out') + ' (another class, de-pledged, a brother by now, a deleted account, waiting)', !canRead(w, who, 'pledgeClasses/s27') && !canRead(w, who, 'pledgeForms/s27') && !canRead(w, who, 'pledgeWeeks/s27')); });
  ['pledgeClasses', 'pledges', 'pledgeAttendance', 'pledgeForms', 'pledgeWeeks', 'ledger/S27/P1'].forEach(function (p) { ok('The Pledge Aunt reads ' + p, canRead(w, 'AUNT', p)); });
  ['ledger', 'ledger/S27', 'ledger/S27/BR1', 'ledger/S27/DONE', 'memberRecords', 'excuses/S27'].forEach(function (p) { ok('... but not ' + p, !canRead(w, 'AUNT', p)); });

  // The weekly form.
  function week(o) { var a = { chats: { BR1: true, AD1: 'exec' }, events: { b: true }, alumni: 'Alex Older', other: 'Movie night', note: 'x', diet: 'No nuts', sentAt: STAMP }; Object.keys(o || {}).forEach(function (k) { a[k] = o[k]; }); return a; }
  var at8 = 'pledgeWeeks/s27/P1/2027-02-08';
  allows('Weekly form: a pledge sends his week, and again', w, 'P1', one(at8, week()));
  allows('Weekly form: a week nobody made a record for', w, 'P1', one('pledgeWeeks/s27/P1/2027-02-15', week({ events: null })));
  allows('Weekly form: a quiet week', w, 'P1', one('pledgeWeeks/s27/P1/2027-02-15', { sentAt: STAMP }));
  allows('Weekly form: a brother who has left the chapter since stays ticked', w, 'P1', one(at8, week({ chats: { LEFT: true } })));
  refuses('Weekly form: a closed week', w, 'P1', one('pledgeWeeks/s27/P1/2027-02-01', week()), 'no .write grants /pledgeWeeks/s27/P1/2027-02-01');
  refuses('Weekly form: nobody takes one back', w, 'P1', one(at8, null), 'no .write grants /' + at8);
  refuses('Weekly form: another class', w, 'P1', one('pledgeWeeks/f26/P1/2027-02-08', week()), 'no .write grants /pledgeWeeks/f26/P1/2027-02-08');
  ['P2', 'AUNT', 'AD1', 'BR1'].forEach(function (who) { refuses('Weekly form: ' + who + ' cannot send for somebody else', w, who, one(at8, week()), 'no .write grants /' + at8); });
  ['GONE', 'DONE', 'DEL'].forEach(function (who) { refuses('Weekly form: ' + who + ' (de-pledged, a brother by now, a deleted account) cannot send', w, who, one('pledgeWeeks/s27/' + who + '/2027-02-08', week()), 'no .write grants /pledgeWeeks/s27/' + who + '/2027-02-08'); });
  [['a day that is not one', 'pledgeWeeks/s27/P1/week-2', week(), '/pledgeWeeks/s27/P1/week-2 .validate'], ['no time', at8, week({ sentAt: null }), '/' + at8 + ' .validate'], ['somebody who does not exist', at8, week({ chats: { NOBODY: true } }), '/' + at8 + '/chats/NOBODY .validate'],
    ['any other mark', at8, week({ chats: { BR1: 5 } }), '/' + at8 + '/chats/BR1 .validate'], ['a long note', at8, week({ note: new Array(2002).join('x') }), '/' + at8 + '/note .validate'], ['a long list of alumni', at8, week({ alumni: new Array(1002).join('x') }), '/' + at8 + '/alumni .validate'], ['anything else', at8, week({ photo: 'x' }), '/' + at8 + '/photo .validate']
  ].forEach(function (c) { refuses('Weekly form: ' + c[0] + ' is refused', w, 'P1', one(c[1], c[2]), c[3]); });
  var form8 = 'pledgeForms/s27/2027-02-08';
  ['AUNT', 'AD1'].forEach(function (who) {
    allows('Weekly form: ' + who + ' closes a week', w, who, { 'pledgeForms/s27/2027-02-08/closed': true, 'pledgeForms/s27/2027-02-08/updatedBy': who, 'pledgeForms/s27/2027-02-08/updatedAt': STAMP });
    allows('Weekly form: ' + who + ' opens one again', w, who, one('pledgeForms/s27/2027-02-01/closed', null));
    allows('Weekly form: ' + who + ' puts events on it, and takes one off', w, who, { 'pledgeForms/s27/2027-02-08/events/c': { title: 'Kickball', date: '2027-02-12' }, 'pledgeForms/s27/2027-02-08/events/b': null });
  });
  ['P1', 'BR1', 'SB1'].forEach(function (who) { refuses('Weekly form: ' + who + ' cannot open or close it', w, who, one(form8 + '/closed', true), 'no .write grants /' + form8 + '/closed'); });
  refuses('Weekly form: an event needs its day', w, 'AUNT', one(form8 + '/events/c', { title: 'Kickball' }), '/' + form8 + '/events/c .validate');
  refuses('Weekly form: nothing else fits on it', w, 'AUNT', one(form8 + '/x', 'y'), '/' + form8 + '/x .validate');
  allows('Weekly form: Delete on User Management takes the answers along', w, 'AD1', one('pledgeWeeks/s27/P1', null));
  refuses('Weekly form: only an admin does', w, 'AUNT', one('pledgeWeeks/s27/P1', null), 'no .write grants /pledgeWeeks/s27/P1');
  allows('Pledge class: a link', w, 'AUNT', one('pledgeClasses/s27/links/a', { label: 'Handbook', url: 'https://example.org', order: 0 }));
  refuses('Pledge class: a link that runs something', w, 'AUNT', one('pledgeClasses/s27/links/a', { label: 'x', url: 'javascript:alert(1)' }), '/pledgeClasses/s27/links/a/url .validate');
  refuses('Pledge class: a pledge changes nothing in it', w, 'P1', one('pledgeClasses/s27/place', 'x'), 'no .write grants /pledgeClasses/s27/place');
})();

// ── 16. A vote. Who finds and reads a session, who votes in it, and what a ballot may hold. The pages themselves, with every
// ballot they send, are run against the same rules by scripts/vote-rules-tests.js. ──
(function () {
  var w = clone(BW);
  w.users.RC1 = { role: 'rush_chair', status: 'active' };
  w.users.CO1 = { role: 'brother', status: 'coop' };
  w.users.AB1 = { role: 'brother', status: 'abroad' };
  w.users.AL1 = { role: 'brother', status: 'alumnus' };
  w.users.NS1 = { role: 'brother' };
  w.users.PO1 = { role: 'pnm' };
  w.users.PT1 = { role: 'brother', status: 'pnm' };   // only the status says pledge
  w.users.PS1 = { role: 'brother', status: 'pending' };
  w.users.OS1 = { role: 'standards', status: 'alumnus' };   // the two roles nobody has any more
  w.users.OR1 = { role: 'regent', status: 'alumnus' };
  function poll(o) { return Object.assign({ name: 'Robin Hale', type: 'regular', status: 'open', options: ['Yes', 'No', 'Abstain'] }, o); }
  w.sessionByCode = { TEST1: 's1' };
  w.sessions = { s1: { meta: { accessCode: 'TEST1', status: 'active', sessionTitle: 'Spring rush' }, currentPollIndex: 0, pollOrder: ['p1', 'p2', 'p3'], roster: { 0: { name: 'Robin Hale', gpa: '3.4' } },
    connectedBrothers: { BR2: { joinedAt: 1, online: true } },
    polls: { p1: poll({ rosterIndex: 0, useRoster: true, votes: { BR2: { vote: 'Yes', votedAt: 1 } }, hasVoted: { BR2: true }, progress: { BR2: { answered: 1, total: 2, at: 1 } }, aggregation: { yes: 1 } }),
      p2: poll({ type: 'ranked', candidates: ['Robin Hale', 'Kit Moss'] }), p3: poll({ type: 'rush_prelim', candidates: ['Robin Hale'] }), p4: { status: 'open', candidates: ['A'] }, p5: poll({ candidates: ['Robin Hale', 'Kit Moss Jr.'] }) } },
    over: { meta: { status: 'ended' }, polls: { p1: poll() } } };
  w.sessionHistory = { s0: { sessionTitle: 'Fall bids' } };
  w.timers = { active: { status: 'running', duration: 120 } };
  var S1 = 'sessions/s1/', P1 = S1 + 'polls/p1/';
  var OPEN = ['sessionByCode/TEST1', S1 + 'meta', S1 + 'meta/status', S1 + 'currentPollIndex', S1 + 'pollOrder', S1 + 'roster'].concat(['name', 'type', 'candidates', 'options', 'rosterIndex', 'useRoster', 'threshold', 'minimumScore', 'status', 'hasVoted'].map(function (f) { return P1 + f; }));
  var SECRET = ['sessionByCode', 'sessions', S1.slice(0, -1), S1 + 'polls', P1 + 'votes', P1 + 'votes/BR2', P1 + 'progress', P1 + 'aggregation', S1 + 'connectedBrothers', 'sessionHistory', 'sessionHistory/s0'];
  ['AD1', 'BR1', 'RC1', 'TR1', 'CO1', 'AB1', 'AL1', 'NS1'].forEach(function (who) {
    ok('Vote: ' + who + ' finds the session and reads what the voting page shows', OPEN.every(function (p) { return canRead(w, who, p); }), OPEN.filter(function (p) { return !canRead(w, who, p); }).join(', '));
    ok('Vote: ' + who + ' reads the own ballot and the own place in the room', canRead(w, who, P1 + 'votes/' + who) && canRead(w, who, S1 + 'connectedBrothers/' + who));
  });
  [['PN1', 'a pledge'], ['PO1', 'a pledge without a status'], ['PT1', 'a pledge by status only'], ['PD1', 'a sign-up that waits'], ['PS1', 'an account set back to pending'], ['NOBODY', 'an account without a record'], [null, 'nobody signed in']].forEach(function (c) {
    ok('Vote: ' + c[1] + ' cannot find a session by its code, nor read anything in it', !OPEN.concat(SECRET).some(function (p) { return canRead(w, c[0], p); }), OPEN.concat(SECRET).filter(function (p) { return canRead(w, c[0], p); }).join(', '));
    if (c[0]) refuses('Vote: ' + c[1] + ' cannot join it', w, c[0], one(S1 + 'connectedBrothers/' + c[0], { joinedAt: 1, online: true, lastSeen: 1 }), 'no .write grants /' + S1 + 'connectedBrothers/' + c[0]);
  });
  ['BR1', 'RC1', 'TR1', 'SB1', 'AL1', 'OS1', 'OR1'].forEach(function (who) { ok('Vote: ' + who + ' cannot list codes or sessions, nor read ballots, counts, the room or past votes', !SECRET.some(function (p) { return canRead(w, who, p); }), SECRET.filter(function (p) { return canRead(w, who, p); }).join(', ')); });
  ok('Vote: an admin reads all of it', [S1 + 'polls', 'sessionHistory', P1 + 'votes', P1 + 'progress', P1 + 'aggregation', S1 + 'connectedBrothers'].every(function (p) { return canRead(w, 'AD1', p); }));
  ['BR1', 'RC1', 'PN1', 'PD1'].forEach(function (who) { ok('The timer: ' + who + ' still reads it', canRead(w, who, 'timers/active')); });
  ['AD1', 'RC1'].forEach(function (who) { allows('The timer: ' + who + ' runs it', w, who, one('timers/active/status', 'paused')); });
  ok('The roles standards and regent are nowhere in the rules', !/'(standards|regent)'\)?\s*(\|\||&&|\)|$)/.test(exprs.map(function (e) { return e.rule.replace(/child\('(standards|regent)'\)/g, ''); }).join('\n')));
  ['OS1', 'OR1'].forEach(function (who) {
    ok('The role ' + w.users[who].role + ' reads no accounts', !canRead(w, who, 'users') && !canRead(w, who, 'users/BR1'));
    refuses('The role ' + w.users[who].role + ' runs no vote', w, who, one('sessions/new', { meta: { status: 'active' } }), 'no .write grants /sessions/new');
  });

  // Who votes: the update of submitVote (voting.js), its progress note and the place in the room.
  function ballot(who, vote, poll, sid) { var at = 'sessions/' + (sid || 's1') + '/polls/' + (poll || 'p1') + '/', u = {}; u[at + 'votes/' + who] = { vote: vote, votedAt: 1 }; u[at + 'hasVoted/' + who] = true; return u; }
  function noted(who, sid) { return one('sessions/' + (sid || 's1') + '/polls/p1/progress/' + who, { answered: 1, total: 2, at: 1 }); }
  function here(who, sid) { return one('sessions/' + (sid || 's1') + '/connectedBrothers/' + who, { joinedAt: 1, online: true, lastSeen: 1 }); }
  ['AD1', 'BR1', 'RC1', 'NS1'].forEach(function (who) {
    allows('Vote: ' + who + ' votes', w, who, ballot(who, 'Yes'));
    allows('Vote: ' + who + ' sends how far along', w, who, noted(who));
    allows('Vote: ' + who + ' joins', w, who, here(who));
    allows('Vote: ' + who + ' leaves', w, who, one(S1 + 'connectedBrothers/' + who, null));
  });
  allows('Vote: a brother changes the vote', w, 'BR2', ballot('BR2', 'No'));
  ['CO1', 'AB1', 'AL1'].forEach(function (who) { allows('Vote: ' + who + ' still joins and watches', w, who, here(who)); });
  ['CO1', 'AB1', 'AL1', 'PN1', 'PO1', 'PT1', 'PD1', 'PS1', 'NOBODY'].forEach(function (who) {
    refuses('Vote: ' + who + ' cannot vote', w, who, ballot(who, 'Yes'), 'no .write grants /' + P1 + 'votes/' + who);
    refuses('Vote: ' + who + ' cannot be counted as having voted', w, who, one(P1 + 'hasVoted/' + who, true), 'no .write grants /' + P1 + 'hasVoted/' + who);
    refuses('Vote: ' + who + ' sends no progress', w, who, noted(who), 'no .write grants /' + P1 + 'progress/' + who);
  });
  refuses('Vote: nobody votes for somebody else', w, 'BR1', ballot('BR2', 'No'), 'no .write grants /' + P1 + 'votes/BR2');
  refuses('Vote: not once it has ended', w, 'BR1', ballot('BR1', 'Yes', 'p1', 'over'), 'no .write grants /sessions/over/polls/p1/votes/BR1');
  // A session that does not exist (deleted from Session history, or never there) is not brought back by a page that is still open.
  refuses('Vote: not in a session that does not exist', w, 'BR1', ballot('BR1', 'Yes', 'p1', 'gone'), 'no .write grants /sessions/gone/polls/p1/votes/BR1');
  refuses('... nor its hasVoted', w, 'BR1', one('sessions/gone/polls/p1/hasVoted/BR1', true), 'no .write grants /sessions/gone/polls/p1/hasVoted/BR1');
  refuses('... nor its progress', w, 'BR1', noted('BR1', 'gone'), 'no .write grants /sessions/gone/polls/p1/progress/BR1');
  refuses('... nor a place in its room', w, 'BR1', here('BR1', 'gone'), 'no .write grants /sessions/gone/connectedBrothers/BR1');

  // What a ballot holds. A choice becomes a database key when the poll closes, and a path with its keys is at most 768 bytes: 220
  // characters, of 3 bytes each at most, always fit (standards.js lets an officer type 150). No control character.
  var V = '/' + P1 + 'votes/BR1/vote', long = new Array(221).join('\u590f');
  ['yes', 'no', 'abstain', 'Yes', 'No', 'Abstain', "I Don't Know", 'Renée O\'Neil-Núñez Jr.', '"Plan B" / [50% off] #2 $5.00', 'Fall 2027 \ud83c\udf89', '\u590f', 'n', 'r', 't', 'u001f', '\\n', '-', long].forEach(function (v) { allows('Ballot: ' + (v.length > 60 ? v.length + ' characters' : JSON.stringify(v)), w, 'BR1', ballot('BR1', v)); });
  allows('Ballot: several people in one, by name', w, 'BR1', ballot('BR1', { 'Robin Hale': 'Yes', 'Kit Moss Jr_': 'Abstain' }, 'p5'));
  refuses('Ballot: by name in a vote without people is refused (it would hide the real counts on the result page)', w, 'BR1', ballot('BR1', { 'New bylaw passes': 'Yes' }), V + ' .validate');
  ['p2', 'p3'].forEach(function (p) { allows('Ballot: scores from -2 to 2 (' + p + ')', w, 'BR1', ballot('BR1', { A: -2, B: -1, C: 0, D: 1, E: 2 }, p)); });
  allows('Ballot: a poll without a type', w, 'BR1', ballot('BR1', { A: 'Yes' }, 'p4'));
  [['a line break', '\n'], ['a line break in it', 'Yes\nNo'], ['a tab', 'a\tb'], ['nothing', ''], ['221 characters', long + 'x'], ['a million', 1e6], ['true', true]].forEach(function (c) { refuses('Ballot: ' + c[0] + ' is refused', w, 'BR1', ballot('BR1', c[1]), V + ' .validate'); });
  [['a million points', -1e6], ['3 points', 3], ['true', true], ['more below it', { x: 1 }], ['nothing', ''], ['a line break in it', 'Yes\nNo'], ['221 characters with the name', new Array(212).join('x')]].forEach(function (c) { refuses('Ballot: ' + c[0] + ' for one name is refused', w, 'BR1', ballot('BR1', { 'Robin Hale': c[1], 'Kit Moss': 1 }, 'p5'), V.replace('p1', 'p5') + '/Robin Hale .validate'); });
  allows('Ballot: 220 characters with the name', w, 'BR1', ballot('BR1', { 'Robin Hale': new Array(211).join('x') }, 'p5'));
  refuses('Ballot: a score under a name of 221 characters is refused', w, 'BR1', ballot('BR1', one(long + 'x', 1), 'p2'), '/' + S1 + 'polls/p2/votes/BR1/vote/' + long + 'x .validate');
  [['only text', 'Yes'], ['nothing chosen', { votedAt: 1 }], ['no time', { vote: 'Yes' }], ['a time that is none', { vote: 'Yes', votedAt: 'now' }], ['more than a ballot', { vote: 'Yes', votedAt: 1, junk: long }]].forEach(function (c) {
    ok('Ballot: ' + c[0] + ' is refused', !judge(w, 'BR1', one(P1 + 'votes/BR1', c[1])).ok);
  });
  ok('Vote: having voted is only yes', !judge(w, 'BR1', one(P1 + 'hasVoted/BR1', long)).ok);
  ['p2', 'p3'].forEach(function (p) { refuses('Ballot: a score as text is refused in a scored poll (' + p + ')', w, 'BR1', ballot('BR1', { 'Robin Hale': '1e6' }, p), '/' + S1 + 'polls/' + p + '/votes/BR1/vote/Robin Hale .validate'); });
})();

// ── 17. Terms are written one at a time, and a closed one only by an admin (its numbers decide what everybody had then). ──
(function () {
  var w = clone(closedF26());
  w.terms.S27 = { label: 'Spring 2027', status: 'active', startDate: '2027-01-12' };
  w.users.FI1 = { role: 'brother', status: 'active', perms: { finance: true } };
  w.users.SE1 = { role: 'brother', status: 'active', perms: { settings: true } };
  var AT = 'terms/S27/', gone = { 'terms/S27/finalizedAt': null, 'terms/S27/finalizedBy': null, 'terms/S27/finalizedByName': null };
  // What semester.js finalize sends, with the real PortalMembers.openWindow (members-db.js) for the next update window.
  function finalize(who) { var u = { 'updateWindows/F27': { opensAt: '2026-12-15', opensAtMs: Date.UTC(2026, 11, 15, 5), createdBy: who, createdByName: 'x', createdAt: STAMP } }; u[AT + 'finalizedAt'] = STAMP; u[AT + 'finalizedBy'] = who; u[AT + 'finalizedByName'] = 'x'; return u; }
  ['AD1', 'SE1', 'TR1'].forEach(function (who) {
    allows('Terms: ' + who + ' finalizes the semester and opens the next window in one write', w, who, finalize(who));
    var done = clone(w); Object.assign(done.terms.S27, { finalizedAt: STAMP, finalizedBy: 'AD1', finalizedByName: 'x' });
    allows('Terms: ' + who + ' takes that back', done, who, gone);
    allows('Terms: ' + who + ' changes the dates, finalized or not', done, who, { 'terms/S27/startDate': '2027-01-11', 'terms/S27/endDate': '2027-05-01' });
    allows('Terms: ' + who + ' starts the next semester after that', (function () { var o = clone(W0); Object.assign(o.terms.F26, { finalizedAt: STAMP, finalizedBy: 'AD1', finalizedByName: 'x' }); o.users.SE1 = { role: 'brother', status: 'active', perms: { settings: true, finance: true } }; return o; })(), who, semesterStart(who));
  });
  ['AD1', 'FI1', 'TR1'].forEach(function (who) { allows('Terms: ' + who + ' stores when dues are due', w, who, { 'terms/S27/duesDueDate': '2027-02-01', 'terms/S27/duesChargedAt': STAMP }); });
  ['BR1', 'SB1', 'PN1', 'PD1'].forEach(function (who) { if (w.users[who]) refuses('Terms: ' + who + ' finalizes nothing', w, who, one(AT + 'finalizedAt', STAMP), 'no .write grants /terms/S27/finalizedAt'); });
  ['FI1', 'SE1', 'AD1'].forEach(function (who) { refuses('Terms: ' + who + ' cannot remove every semester at once', w, who, one('terms', null), 'no .write grants /terms'); });
  ['FI1', 'SE1'].forEach(function (who) {
    refuses('Terms: ' + who + ' cannot delete the running one', w, who, one('terms/S27', null), 'no .write grants /terms/S27');
    refuses('Terms: ' + who + ' cannot delete a closed one', w, who, one('terms/F26', null), 'no .write grants /terms/F26');
    refuses('Terms: ' + who + ' cannot delete the numbers of a closed one', w, who, one('terms/F26/policy', null), 'no .write grants /terms/F26/policy');
    refuses('Terms: ' + who + ' cannot open a closed one again', w, who, one('terms/F26/status', 'active'), 'no .write grants /terms/F26/status');
    refuses('Terms: ' + who + ' cannot change who was a pledge in a closed one', w, who, one('terms/F26/pnm/BR1', true), 'no .write grants /terms/F26/pnm/BR1');
    refuses('Terms: ' + who + ' cannot write a closed one whole', w, who, one('terms/F26', { status: 'closed', policy: { savedAt: STAMP } }), 'no .write grants /terms/F26');
  });
  allows('Terms: an admin still corrects a closed one (pledged in the last semester, on User Management)', w, 'AD1', { 'terms/F26/pnm/BR1': true, 'terms/F26/policy/policy/badStandingThreshold': 13 });
})();

// ── 18. A finalized semester takes no more hours from the people themselves: what counts stays as it was decided. ──
(function () {
  var w = clone(BW), kinds = ['service', 'pdHours'], photo = { service: 'proof/service/', pdHours: 'proof/pd/' }, JPEG = { data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', w: 9, h: 9, bytes: 9, createdAt: STAMP };
  w.users.SV1 = { role: 'brother', status: 'active', perms: { service: true, pd: true } };
  w.terms.S27 = { status: 'active' };
  function entry(n, o) { return Object.assign({ eventName: 'Food bank', kind: n === 'service' ? 'internal' : 'interview', title: 'Example Works', hours: 1, requestedHours: 1, date: '2026-12-01', status: 'pending', submittedAt: 1 }, o); }
  kinds.forEach(function (n) { w[n] = { F26: { BR1: { mine: entry(n, { photoIds: ['p1'] }), done: entry(n, { status: 'approved' }) }, PN1: { mine: entry(n) } } }; });
  w.proof = { service: { F26: { BR1: { p1: JPEG } } }, pd: { F26: { BR1: { p1: JPEG } } } };
  var shut = clone(w); shut.terms.F26.finalizedAt = STAMP;
  kinds.forEach(function (n) {
    var mine = n + '/F26/BR1/', back = {}; back[mine + 'mine'] = null; back[photo[n] + 'F26/BR1/p1'] = null;
    allows(n + ': a brother sends hours before the semester is finalized', w, 'BR1', one(mine + 'new', entry(n)));
    allows(n + ': ... and takes an entry back with its photo', w, 'BR1', back);
    refuses(n + ': none once it is finalized', shut, 'BR1', one(mine + 'new', entry(n)), 'no .write grants /' + mine + 'new');
    refuses(n + ': ... nor a change to one that waited', shut, 'BR1', one(mine + 'mine/hours', 9), 'no .write grants /' + mine + 'mine/hours');
    refuses(n + ': ... nor one taken back, and its photo stays with it', shut, 'BR1', back, 'no .write grants /' + mine + 'mine');
    allows(n + ': another semester is not touched by it', shut, 'BR1', one(n + '/S27/BR1/new', entry(n)));
    ['SV1', 'AD1'].forEach(function (who) {
      allows(n + ': ' + who + ' still decides after it', shut, who, one(mine + 'mine/status', 'approved'));
      allows(n + ': ' + who + ' still adds hours after it', shut, who, one(mine + 'bulk_talk_20261201', entry(n, { status: 'approved' })));
      allows(n + ': ' + who + ' still removes one after it', shut, who, one(mine + 'done', null));
    });
  });
  allows('service: a pledge sends hours before the semester is finalized', w, 'PN1', one('service/F26/PN1/new', entry('service')));
  refuses('service: a pledge neither once it is finalized', shut, 'PN1', one('service/F26/PN1/new', entry('service')), 'no .write grants /service/F26/PN1/new');
  allows('Finalized: an excuse can still be sent', shut, 'BR1', one('excuses/F26/BR1/new', { event: 'Chapter 9', reason: 'x', status: 'pending', submittedAt: 1 }));
})();

// ── 19. The change log only grows, and every line is signed by who wrote it (PortalOps.logChange, ops-db.js). ──
(function () {
  var w = clone(BW), line = function (by, o) { return Object.assign({ type: 'demerits', where: 'x', detail: 'x', by: by, byName: 'x', at: STAMP }, o); };
  w.changeLog = { F26: { c1: line('AD1') } };
  ['finance', 'attendance', 'standards', 'service', 'pd', 'pledges', 'settings', 'members'].forEach(function (p) { var o = {}; o[p] = true; w.users['H_' + p] = { role: 'brother', status: 'active', perms: o }; });
  w.users.H_tree = { role: 'brother', status: 'active', perms: { tree: true } };
  ['AD1', 'H_finance', 'H_attendance', 'H_standards', 'H_service', 'H_pd', 'H_pledges', 'H_settings', 'H_members'].forEach(function (who) {
    allows('Change log: ' + who + ' adds a line', w, who, one('changeLog/F26/new', line(who)));
    refuses('Change log: ' + who + ' cannot sign it as somebody else', w, who, one('changeLog/F26/new', line('BR2')), '/changeLog/F26/new .validate');
    refuses('Change log: ' + who + ' cannot leave out who it was', w, who, one('changeLog/F26/new', line(null)), '/changeLog/F26/new .validate');
    refuses('Change log: ' + who + ' cannot write over a line', w, who, one('changeLog/F26/c1', line(who)), 'no .write grants /changeLog/F26/c1');
    refuses('Change log: ' + who + ' cannot change one word of it', w, who, one('changeLog/F26/c1/detail', 'y'), 'no .write grants /changeLog/F26/c1/detail');
    refuses('Change log: ' + who + ' cannot delete a line', w, who, one('changeLog/F26/c1', null), 'no .write grants /changeLog/F26/c1');
    refuses('Change log: ' + who + ' cannot clear a semester', w, who, one('changeLog/F26', null), 'no .write grants /changeLog/F26');
  });
  ['BR1', 'PN1', 'PD1', 'H_tree', null].forEach(function (who) { refuses('Change log: ' + (who || 'nobody signed in') + ' adds none', w, who, one('changeLog/F26/new', line(who)), 'no .write grants /changeLog/F26/new'); });
})();

// ── 20. The sign-up list and the reports of the retired sheet: no rule, so nobody reads or writes them, admins included. ──
['roster', 'rosterByName', 'imports'].forEach(function (n) {
  ok(n + ' has no rule: nobody reads it or writes it', !(n in R) && !canRead(BW, 'AD1', n) && !canRead(BW, 'AD1', n + '/x') && !judge(BW, 'AD1', one(n + '/x', { name: 'x' })).ok);
});

console.log('');
console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
