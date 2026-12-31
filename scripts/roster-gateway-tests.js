#!/usr/bin/env node
/**
 * Tests portal/apps-script/RosterGateway.gs in node, on a fake Brother List (scripts/lib/roster-gateway-world.js):
 * nothing touches Google, Firebase or a real Sheet. The fake Sheet turns text that looks like a number into a number
 * and text that starts with = + - or @ into a formula, unless the cell is plain text ('@'), so a test fails if the
 * script ever writes a value a Sheet would mangle.
 *
 * Checks (Review Focus 3: the Brother List button never writes an unticked cell, a roll that matches 0 or 2+ rows,
 * or a cell that changed since the officer looked):
 *   - ping: the version and the BrotherList header, never a name of a person or of a tab; lookup (sign-up autofill): a
 *     name and a roll number, POST only, and only so many times for one Google account and for everybody together, so
 *     nobody walks through the roll, while 40 people can sign up at once;
 *   - rowsFor and updateRows: POST only (a GET is refused before the token is used), admins and members holders only;
 *   - rowsFor: the six fields and the name, as the Sheet shows them, only for portal accounts' roll numbers; a roll
 *     the list cannot hold is 'bad roll' for that roll alone; rolls match on their first number (text 396.0 is 396);
 *   - updateRows: only the given fields of the one matching row, and only while that row still has the name the
 *     officer saw; 'changed since', 'same', 'no column', 'bad value' (that cell alone: empty, too long, a line break
 *     or separator, or a value that starts like a formula), 'formula' (a cell holding a formula is never written
 *     over), 'refused' (a cell the Sheet refuses: the other cells are still written), 'not found', 'ambiguous';
 *     never Roll Number, Name, PC or Executive Roles; never a row added or deleted; plain-text writes; the lock, and a
 *     flush before it is released;
 *   - the sign-in token never reaches the log (a database URL that fails names it: redacted);
 *   - house rules: the database URL and key match firebase-config.js, version 3, the README, ES5, no em dashes.
 * Every name, roll, phone and email is invented. Usage: node scripts/roster-gateway-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var W = require('./lib/roster-gateway-world.js');

var root = path.join(__dirname, '..');
var pass = 0, failCount = 0, lines = [];
function ok(cond, label) {
  if (cond) { pass++; lines.push('OK   ' + label); } else { failCount++; lines.push('FAIL ' + label); }
}
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(a === e, label + (a === e ? '' : '  (got ' + a + ', expected ' + e + ')'));
}
function section(name) { lines.push(''); lines.push('# ' + name); }
var later = [];   // checks that have to wait for a promise: run after the others, before the report
/** A section that throws stops there and counts as one failure; the next section still runs. */
function stopped(err) { ok(false, 'this section stopped: ' + String(err && err.stack || err).split('\n').slice(0, 2).join(' ')); }

var H = W.HEADER;
var MEMBERS = { name: 'Morgan Records', role: 'brother', status: 'active', perms: { members: true } };
var ADMIN = { name: 'Jordan Admin', role: 'admin', status: 'active', perms: {} };

/** A world with the usual callers. */
function world(opts) {
  var w = W.makeWorld(opts);
  w.tok = {
    members: w.user('MB1', MEMBERS),
    admin: w.user('AD1', ADMIN),
    brother: w.user('BR1', { name: 'Riley Brother', role: 'brother', status: 'active', perms: {} }),
    finance: w.user('FN1', { name: 'Taylor Money', role: 'brother', status: 'active', perms: { finance: true, attendance: true } }),
    pending: w.user('PD1', { name: 'Sam Signup', role: 'pending', status: 'pending', perms: { members: true } }),
    norecord: w.user('NR1')
  };
  return w;
}
/** Every cell that differs between two snapshots of the BrotherList, as 'row:Header'. */
function changedCells(before, after) {
  var a = JSON.parse(before), b = JSON.parse(after), out = [];
  var rows = Math.max(a.length, b.length);
  for (var r = 0; r < rows; r++) {
    var ra = a[r] || [], rb = b[r] || [], cols = Math.max(ra.length, rb.length);
    for (var c = 0; c < cols; c++) {
      var x = JSON.stringify(ra[c] || ['', '', '']), y = JSON.stringify(rb[c] || ['', '', '']);
      if (x !== y) out.push((r + 1) + ':' + (H[c] || ('col' + (c + 1))));
    }
  }
  return out;
}
function locksClean(w, label) {
  eq([w.lock.held, w.lock.unsaved, w.lock.writesOutsideLock], [0, 0, 0], label + ': every lock released, every write saved (flush) before it, none outside the lock');
}
/** The name on each roll's row of the fake Brother List: updateRows sends the name the officer saw with each row. */
var LIST_NAME = { '501': 'Avery Quill', '502': 'Blake Fenn', '415': 'Casey Dune', '503': 'Drew Elm', '504': 'Finley Hart', '505': 'Gray Isles' };
/** updateRows; a row with no name gets the name its roll has on the fake Brother List ('' for none). */
function upd(w, token, list) {
  var rows = Array.isArray(list) ? list.map(function (r) {
    if (!r || typeof r !== 'object' || 'name' in r) return r;
    var key = (String(r.roll).match(/\d+/) || [''])[0].replace(/^0+(?=\d)/, '');
    return { roll: r.roll, name: LIST_NAME[key] || '', fields: r.fields };
  }) : list;
  return w.post({ action: 'updateRows', idToken: token, rows: rows });
}
function field(from, to) { return { from: from, to: to }; }
function isDirectoryRead(f) { return /\/directory\.json\?/.test(f.url); }

// -- The fake Sheet itself (so the text checks below mean something) ------------------------------------------------

section('The fake Sheet mangles what a real one would');
try {
var wf = world();
var cellA = wf.list.getRange(20, 1);
cellA.setValue('8035551234');
var cellB = wf.list.getRange(20, 2);
cellB.setValue('=1+1');
var cellC = wf.list.getRange(20, 3);
cellC.setNumberFormat('@').setValue('=1+1');
eq([typeof wf.list.peek(20, 1).v, wf.list.peek(20, 2).f, wf.list.peek(20, 3).v, wf.list.peek(20, 3).f], ['number', '=1+1', '=1+1', ''],
  'Automatic: digits become a number and = makes a formula; plain text keeps both as typed');

// -- ping and lookup ------------------------------------------------------------------------------------------------

} catch (err) { stopped(err); }
section('ping');
try {
var w = world();
var pg = w.get({ action: 'ping' });
eq([pg.ok, pg.version, pg.rows, pg.tab, pg.headerRow], [true, 3, 7, 'BrotherList', 2], 'GET ping: version 3, the roll count, the tab and its header row');
eq(pg.brotherList, { tab: 'BrotherList', headerRow: 2, missing: [] }, 'ping reports the BrotherList header: all six columns found');
ok(!/Avery|Quill|example|803/.test(JSON.stringify(pg)), 'ping returns no name, email or phone');
ok(JSON.stringify(world({ tabs: { 'Private notes': [['x']] } }).get({ action: 'ping' })).indexOf('Private notes') === -1, 'ping does not name the other tabs of the spreadsheet');
eq(w.post({ action: 'ping' }).version, 3, 'POST ping works too, with no sign-in');
var noPersonal = W.brotherList().map(function (r) { return r.slice(0, 9); });   // no Personal Email column
eq(world({ brotherList: noPersonal }).get({ action: 'ping' }).brotherList.missing, ['personalEmail'], 'ping names a missing column');
eq(world({ noBrotherList: true, tabs: { Sheet1: W.brotherList() } }).get({ action: 'ping' }).brotherList, null, 'ping without a BrotherList tab: brotherList is null (lookup still finds the roll elsewhere)');

} catch (err) { stopped(err); }
section('lookup: sign-up autofill');
try {
w = world();
var sign = w.user('NEW1');   // a Google sign-in with no portal account
eq(w.post({ action: 'lookup', idToken: sign, rollNumber: '501' }), { ok: true, found: true, rollNumber: '501', name: 'Avery Quill' },
  'by roll: name and roll only (no phone, no email)');
eq(w.post({ idToken: sign, rollNumber: '415' }), { ok: true, found: true, rollNumber: '415', name: 'Casey Dune' }, 'no action means lookup; office letters ignored');
eq(w.post({ idToken: sign, name: '  blake   FENN ' }), { ok: true, found: true, rollNumber: '502', name: 'Blake Fenn' }, 'by name');
eq(w.post({ idToken: sign, rollNumber: '505' }), { ok: true, found: true, rollNumber: '505', name: 'Gray Isles' }, 'a roll the sheet writes as 0505 is found as 505');
var asked0 = w.fetches.length;
[{ action: 'lookup', idToken: sign, rollNumber: '505' }, { idToken: sign, name: 'Avery Quill' }].forEach(function (q) {
  var g = w.get(q);
  eq([g.ok, g.code, 'name' in g, 'rollNumber' in g, w.fetches.length - asked0], [false, 'use-post', false, false, 0], 'GET lookup is refused before the token is used (' + (q.action || 'no action') + ')');
});
eq(w.post({ action: 'lookup', rollNumber: '501' }), { ok: false, error: 'Sign in first.' }, 'lookup without a token: the old reply');
eq(w.post({ action: 'lookup', idToken: 'forged', rollNumber: '501' }), { ok: false, error: 'Your sign-in has expired. Sign in again.' }, 'lookup with a bad token: the old reply');
eq(w.post({ action: 'nope', idToken: sign }), { ok: false, error: 'Unknown action: nope' }, 'an unknown action: the old reply');
eq(w.writes.length, 0, 'lookup and ping write nothing');

} catch (err) { stopped(err); }
section('lookup: only so many times');
try {
var BUSY = { ok: false, error: 'Too many lookups. Type your roll number and name yourself.' };
var clock = 1800000000000;
/** A world whose script reads the time from clock. */
function timed() { var t = world(); t.ctx.Date = { now: function () { return clock; } }; return t; }
function lookUp(on, token, roll) { return on.post({ action: 'lookup', idToken: token, rollNumber: String(roll) }); }
w = timed();
var walker = w.user('WALK1'), walked = [], answered = 0;
for (var n = 1; n <= 600; n++) {
  var step = lookUp(w, walker, n);
  if (step.ok) answered++;
  if (step.name) walked.push(step.name);
}
eq([answered, walked], [10, []], 'a Google account that asks for the roll numbers 1 to 600 gets 10 answers, and none of the names on the list');
eq(lookUp(w, walker, 501), BUSY, 'after that: no name, only that there were too many');
eq(w.post({ idToken: walker, name: 'Avery Quill' }), BUSY, 'asking by name counts the same');
eq(lookUp(w, w.user('NEW2'), 501).name, 'Avery Quill', 'another account is still answered');
eq([w.lock.held, w.lock.taken > 0], [0, true], 'the count is read and raised under the lock, and the lock is let go');

w = timed();
var room = [], wrong = 0, a, b;
for (a = 0; a < 40; a++) room.push(w.user('ROOM' + a));
for (b = 0; b < 10; b++) for (a = 0; a < 40; a++) if (lookUp(w, room[a], 501).name !== 'Avery Quill') wrong++;
eq(wrong, 0, '40 people signing up in one evening, 10 lookups each: every one is answered');
eq(lookUp(w, w.user('LATE1'), 501), BUSY, 'more than that and the total is reached: many accounts together cannot walk through the roll either');
eq([w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).ok, w.get({ action: 'ping' }).ok], [true, true], 'the Brother List sync and ping have no such limit');
clock += 6 * 3600 * 1000;
eq([lookUp(w, w.user('LATE2'), 501).name, lookUp(w, room[0], 501).name], ['Avery Quill', 'Avery Quill'], 'six hours later the counts have started again');

w = timed();
var free = w.user('NEW3');
for (n = 0; n < 30; n++) { lookUp(w, 'forged', 501); w.get({ action: 'lookup', idToken: free, rollNumber: '501' }); }
eq(lookUp(w, free, 501).name, 'Avery Quill', 'calls with a bad token and refused GETs use up nobody\'s lookups');
w.lock.fail = true;
eq(lookUp(w, free, 501), BUSY, 'the lock cannot be had (the Brother List is being written): no answer, never one that is not counted');

/** The real roster.js on two boxes and a status line, its fetch answered by reply(body). leave(box, text) types and leaves the box. */
function signUp(reply) {
  function box() {
    var on = {};
    return { value: '', textContent: '', style: {}, classList: { toggle: function () {} }, addEventListener: function (t, f) { on[t] = f; }, fire: function (t) { on[t]({}); } };
  }
  var user = { getIdToken: function () { return Promise.resolve('T'); } };
  var win = { console: { warn: function () {} }, Promise: Promise,
    firebase: { auth: function () { return { currentUser: user }; }, database: function () { return { ref: function () { return { once: function () { return Promise.reject(new Error('PERMISSION_DENIED')); } }; } }; } },
    fetch: function (url, o) { return Promise.resolve({ json: function () { return Promise.resolve(reply(JSON.parse(o.body))); } }); } };
  win.window = win;
  vm.createContext(win);
  ['portal/js/ops-core.js', 'portal/js/roster.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), win, { filename: f }); });
  var p = { name: box(), roll: box(), status: box() };
  win.PortalRoster.attachAutofill({ nameInput: p.name, rollInput: p.roll, statusEl: p.status });
  p.leave = function (which, text) {
    p[which].value = text;
    p[which].fire('blur');
    return new Promise(function (done) { setTimeout(done, 5); });
  };
  return p;
}
later.push(function () {
  section('The sign-up boxes (roster.js) with this script, with version 2, and over the limit');
  var gw = timed(), tok = gw.user('NEW4');
  var now = signUp(function (b) { b.idToken = tok; return gw.post(b); });
  // what version 2 answers: the roll as the sheet writes it is in the reply too, and there is no limit
  var old = signUp(function () { return { ok: true, found: true, rollNumber: '415', rollAsListed: '415X!', name: 'Casey Dune' }; });
  return now.leave('roll', '415').then(function () {
    eq([now.name.value, now.status.textContent], ['Casey Dune', 'Matched Casey Dune (roll #415).'], 'this script: the roll number fills in the name');
    return old.leave('roll', '415');
  }).then(function () {
    eq([old.name.value, old.status.textContent], ['Casey Dune', 'Matched Casey Dune (roll #415).'], 'version 2, not swapped yet: the same');
    for (var i = 0; i < 12; i++) lookUp(gw, tok, 501);
    now.name.value = '';
    return now.leave('roll', '502');
  }).then(function () {
    eq([now.name.value, now.roll.value, now.status.textContent], ['', '502', ''], 'over the limit: what was typed stays, no error, and the name can be typed by hand');
  });
});

// -- POST only, and who may call ------------------------------------------------------------------------------------

} catch (err) { stopped(err); }
section('rowsFor and updateRows: POST only');
try {
w = world();
var snap0 = w.snapshot();
['rowsFor', 'updateRows'].forEach(function (a) {
  var f0 = w.fetches.length;
  var r = w.get({ action: a, idToken: w.tok.admin, rolls: '501', rows: '[]' });
  eq([r.ok, r.code, w.fetches.length - f0], [false, 'use-post', 0], 'GET ' + a + ' is refused before the token is used (no sign-in check, no database read)');
  r = w.raw({ parameter: { action: a, idToken: w.tok.admin, rolls: '501' }, postData: { contents: '' } }, 'POST');
  eq([r.ok, r.code, w.fetches.length - f0], [false, 'bad-request', 0], 'POST ' + a + ' with the token in the query string and no body: refused, the token is not used');
});
eq(w.snapshot(), snap0, 'nothing changed in the Sheet');

} catch (err) { stopped(err); }
section('Who may call');
try {
w = world();
snap0 = w.snapshot();
var someRow = [{ roll: '501', fields: { major: field('Mechanical Engineering', 'Civil Engineering') } }];
[['no token', undefined, 'not-signed-in'], ['a forged token', 'tok.MB1.999', 'not-signed-in'], ['a plain brother', 'brother', 'not-allowed'],
 ['a finance holder without members', 'finance', 'not-allowed'], ['a pending sign-up with perms.members', 'pending', 'not-allowed'],
 ['a Google sign-in with no portal account', 'norecord', 'not-allowed']].forEach(function (c) {
  var tok = c[1] && w.tok[c[1]] ? w.tok[c[1]] : c[1];
  var d0 = w.fetches.filter(isDirectoryRead).length;
  var a = w.post({ action: 'rowsFor', idToken: tok, rolls: ['501'] });
  var b = upd(w, tok, someRow);
  eq([a.ok, a.code, 'rows' in a, b.ok, b.code, 'results' in b, w.fetches.filter(isDirectoryRead).length - d0], [false, c[2], false, false, c[2], false, 0],
    c[0] + ': ' + c[2] + ' for both actions, before the directory is read');
});
eq([w.snapshot() === snap0, w.writes.length, w.lock.taken], [true, 0, 0], 'refused callers: the Sheet is byte-identical, no write, no lock');
var ra = w.post({ action: 'rowsFor', idToken: w.tok.admin, rolls: ['501'] });
var rm = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] });
eq([ra.ok, rm.ok, ra.rows[0].name, rm.rows[0].name], [true, true, 'Avery Quill', 'Avery Quill'], 'an admin and a members holder may read');
ok(w.fetches.some(function (f) { return /\/users\/MB1\.json\?auth=tok\.MB1\./.test(f.url); }), 'the caller\'s own users/{uid} is read with his own token');
w.idtDown = true;
var down = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] });
eq([down.ok, down.code, /Address|identitytoolkit/.test(down.error), w.logs.some(function (l) { return /^error/.test(l); })], [false, 'server-error', false, true],
  'Google unreachable: server-error with a plain message (no internals), logged for the owner');
w.idtDown = false;
w.dbDown = true;
down = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] });
eq([down.ok, down.code], [false, 'server-error'], 'the database unreachable: server-error, nothing returned');
w.dbDown = false;

// -- rowsFor ------------------------------------------------------------------------------------------------------------

} catch (err) { stopped(err); }
section('rowsFor');
try {
w = world();
var rf = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501', '502', '415', '503', '504', '505', '999'] });
eq(rf.ok, true, 'rowsFor answers');
eq(rf.rows[0], { roll: '501', found: true, result: 'found', name: 'Avery Quill', missing: [], major: 'Mechanical Engineering', minor: '', graduation: 'Spring 2027',
  phone: '8035550101', schoolEmail: 'aquill@school.example', personalEmail: 'avery.q@example.com' }, 'a found row: the name and the six fields as the Sheet shows them (a number phone as its digits)');
eq(rf.rows.map(function (r) { return r.roll + ':' + r.result; }), ['501:found', '502:found', '415:found', '503:ambiguous', '504:not found', '505:found', '999:not found'],
  'one answer per roll asked, in order: office letters (415X!) and a leading zero (0505) match; a roll on 2 rows is ambiguous');
eq(rf.rows[3], { roll: '503', found: false, result: 'ambiguous', count: 2 }, 'ambiguous: how many rows, and no values from either row');
eq(rf.rows[4], { roll: '504', found: false, result: 'not found' }, 'a roll on the Sheet that is no portal account\'s (only a pending sign-up typed it): not found, nothing returned');
var txt = JSON.stringify(rf);
ok(!/Finley|fhart|Regent|Scribe|Alpha|Beta|Drew|Emery/.test(txt), 'never PC, Executive Roles, nor any row of a roll that is not asked, not an account, or ambiguous');
w.list.cellAt(3, 4).v = 'Mechanical Engineering ';
eq(w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0].major, 'Mechanical Engineering ', 'values are not trimmed (updateRows compares them exactly)');
eq(w.writes.length, 0, 'rowsFor writes nothing');
[['rolls not a list', '501'], ['no rolls', []], ['a roll that is an object', [{ roll: '501' }]], ['201 rolls', Array.apply(null, Array(201)).map(function (x, i) { return String(i + 1); })]].forEach(function (c) {
  var r = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: c[1] });
  eq([r.ok, r.code], [false, 'bad-request'], 'rowsFor refuses ' + c[0]);
});
var odd = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501', '12345678', '501 - Fall 2023 Alpha (21+)', 'abc', '502'] });
eq([odd.ok, odd.rows.map(function (r) { return r.roll + ':' + r.result; })],
  [true, ['501:found', '12345678:bad roll', '501 - Fall 2023 Alpha (21+):bad roll', 'abc:bad roll', '502:found']],
  'a roll the Brother List cannot hold (over 6 digits, over 20 characters, no digits) is answered for that roll alone; the others are still read');
eq(odd.rows[1], { roll: '12345678', found: false, result: 'bad roll' }, 'a bad roll: nothing from any row');
var wm = world({ brotherList: noPersonal });
var rmiss = wm.post({ action: 'rowsFor', idToken: wm.tok.members, rolls: ['501'] }).rows[0];
eq([rmiss.missing, rmiss.personalEmail], [['personalEmail'], ''], 'a column the Sheet lacks is named in missing');
var wn = world({ noBrotherList: true, tabs: { Roster: W.brotherList() } });
var rn = wn.post({ action: 'rowsFor', idToken: wn.tok.members, rolls: ['501'] });
eq([rn.ok, rn.code, 'rows' in rn], [false, 'no-sheet', false], 'no BrotherList tab: no-sheet, never another tab');
var wh = world({ brotherList: W.brotherList().map(function (r, i) { return i === 1 ? ['PC', 'Number', 'Who'] : r; }) });
eq(wh.post({ action: 'rowsFor', idToken: wh.tok.members, rolls: ['501'] }).code, 'no-sheet', 'a BrotherList tab with no Roll Number and Name header: no-sheet');
var wd = world();
wd.directory = null;
eq(wd.post({ action: 'rowsFor', idToken: wd.tok.members, rolls: ['501'] }).rows[0].result, 'not found', 'an empty directory: no roll is an account, nothing returned');

// -- updateRows -------------------------------------------------------------------------------------------------------

} catch (err) { stopped(err); }
section('updateRows: only the given fields of the one matching row');
try {
w = world();
snap0 = w.list.snapshot();
var res = upd(w, w.tok.members, [
  { roll: '501', fields: { major: field('Mechanical Engineering', 'Civil Engineering'), phone: field('8035550101', '8035550111') } },
  { roll: '502', fields: { personalEmail: field('', 'blake.f@example.com') } }
]);
eq(res, { ok: true, results: [
  { roll: '501', result: 'updated', fields: { major: 'updated', phone: 'updated' } },
  { roll: '502', result: 'updated', fields: { personalEmail: 'updated' } }] }, 'per-row and per-field results');
eq(changedCells(snap0, w.list.snapshot()), ['3:Major', '3:Phone', '4:Personal Email'], 'exactly the given cells changed, nothing else (every cell compared)');
eq([w.list.at(3, 'Major').v, w.list.at(3, 'Phone').v, w.list.at(3, 'Phone').fmt, w.list.at(4, 'Personal Email').v], ['Civil Engineering', '8035550111', '@', 'blake.f@example.com'],
  'the new values, the phone as text');
locksClean(w, 'a good update');
eq(w.lock.taken, 1, 'one lock for the whole update');

} catch (err) { stopped(err); }
section('updateRows: changed since, same, no column, skipped');
try {
w = world();
snap0 = w.list.snapshot();
res = upd(w, w.tok.admin, [
  { roll: '502', fields: { major: field('Industrial Engineering', 'Systems Engineering'), minor: field('Mathematics', 'Physics'), graduation: field('Spring 2027', 'May 2028') } },
  { roll: '415', fields: { major: field('Electrical Engineering', 'Electrical Engineering') } }
]);
eq(res.results, [
  { roll: '502', result: 'updated', fields: { major: 'changed since', minor: 'updated', graduation: 'same' } },
  { roll: '415', result: 'skipped', fields: { major: 'same' } }],
  'a cell that differs from what the officer saw is changed since (not written); a cell already right is same; a row with nothing written is skipped');
eq(changedCells(snap0, w.list.snapshot()), ['4:Minor(s)'], 'only the cell that still showed what the officer saw was written');
eq(w.writes.filter(function (x) { return x.row !== 4 || x.col !== 5; }), [], 'no write of any kind (not even a format) to a changed-since or same cell');
wm = world({ brotherList: noPersonal });
var snapM = wm.list.snapshot();
res = upd(wm, wm.tok.members, [{ roll: '501', fields: { personalEmail: field('', 'a@example.com'), minor: field('', 'Mathematics') } }]);
eq(res.results[0], { roll: '501', result: 'updated', fields: { minor: 'updated', personalEmail: 'no column' } }, 'a column the Sheet lacks: no column, never a guess');
eq(changedCells(snapM, wm.list.snapshot()), ['3:Minor(s)'], '... and nothing is written beside the table');

} catch (err) { stopped(err); }
section('updateRows: a roll that matches 0 or 2+ rows writes nothing');
try {
w = world();
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [
  { roll: '503', fields: { major: field('Computer Science', 'Data Science') } },
  { roll: '504', fields: { major: field('Chemical Engineering', 'Data Science') } },
  { roll: '999', fields: { major: field('', 'Data Science') } },
  { roll: '415', fields: { minor: field('', 'Physics') } },
  { roll: '0505', fields: { minor: field('', 'Physics') } }
]);
eq(res.results, [
  { roll: '503', result: 'ambiguous', count: 2, fields: {} },
  { roll: '504', result: 'not found', fields: {} },
  { roll: '999', result: 'not found', fields: {} },
  { roll: '415', result: 'updated', fields: { minor: 'updated' } },
  { roll: '0505', result: 'updated', fields: { minor: 'updated' } }],
  'ambiguous for a duplicate roll, not found for a roll on no row or no portal account; the other rows still go through');
eq(changedCells(snap0, w.list.snapshot()), ['6:Minor(s)', '10:Minor(s)'], 'neither 503 row, nor the 504 row (no account), was touched; 415X! and 0505 matched; the empty row shifted nothing');
eq([w.list.at(6, 'Roll Number').v, w.list.at(10, 'Roll Number').v], ['415X!', '0505'], 'the roll cells keep their own notation');

} catch (err) { stopped(err); }
section('updateRows: never Roll Number, Name, PC or Executive Roles');
try {
w = world();
snap0 = w.snapshot();
['name', 'roll', 'rollNumber', 'pc', 'PC', 'executiveRoles', 'Executive Roles', 'Name', '__proto__', 'constructor', 'toString'].forEach(function (k) {
  // Raw JSON, so __proto__ and constructor arrive as the fields' own keys, as they would from a forged request.
  var f = '{"major":{"from":"Mechanical Engineering","to":"Civil Engineering"},' + JSON.stringify(k) + ':{"from":"Avery Quill","to":"Someone Else"}}';
  var r = w.post('{"action":"updateRows","idToken":"' + w.tok.admin + '","rows":[{"roll":"501","name":"Avery Quill","fields":' + f + '}]}');
  eq([r.ok, r.code], [false, 'bad-request'], 'a field named ' + k + ' refuses the whole request');
});
eq([w.snapshot() === snap0, w.writes.length, w.lock.taken], [true, 0, 0], 'nothing written, no lock taken');

} catch (err) { stopped(err); }
section('updateRows: plain-text writes (no number, no date, no formula)');
try {
w = world();
var cases = [['phone', '8035550101', '8035551234'], ['minor', '', '0123'], ['graduation', 'Spring 2027', '05/2028'], ['major', 'Mechanical Engineering', '2028.0'],
  ['schoolEmail', 'aquill@school.example', '+1 803 555 0199'], ['personalEmail', 'avery.q@example.com', '-']];
var fs501 = {};
cases.forEach(function (c) { fs501[c[0]] = field(c[1], c[2]); });
res = upd(w, w.tok.members, [{ roll: '501', fields: fs501 }, { roll: '502', fields: { minor: field('Mathematics', '-5') } }]);
var hdr = { phone: 'Phone', minor: 'Minor(s)', graduation: 'Graduation', major: 'Major', schoolEmail: 'School Email', personalEmail: 'Personal Email' };
eq(cases.map(function (c) { var x = w.list.at(3, hdr[c[0]]); return [typeof x.v, x.v, x.f, x.fmt]; }),
  cases.map(function (c) { return ['string', c[2], '', '@']; }), 'phone 8035551234 stays text, 0123 keeps its zero, 05/2028 and 2028.0 stay as typed, a + phone and a lone - are text, never a formula');
eq([w.list.at(4, 'Minor(s)').v, w.list.at(4, 'Minor(s)').f], ['-5', ''], 'a value starting with - is text too');
var back = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0];
eq(cases.map(function (c) { return back[c[0]]; }), cases.map(function (c) { return c[2]; }), 'rowsFor shows each written value exactly as sent');
var wg = world({ formulasIgnoreTextFormat: true });
res = upd(wg, wg.tok.members, [{ roll: '501', fields: { schoolEmail: field('aquill@school.example', '+1 803 555 0199'), minor: field('', '-5') } }]);
eq([res.results[0].fields, wg.list.at(3, 'School Email').f, wg.list.at(3, 'School Email').v, wg.list.at(3, 'Minor(s)').f, wg.list.at(3, 'Minor(s)').v], [{ minor: 'updated', schoolEmail: 'updated' }, '', '+1 803 555 0199', '', '-5'],
  'second guard: a Sheet that still reads + or - as a formula in a plain-text cell gets the value again behind an apostrophe (text)');
locksClean(wg, 'the second guard');

} catch (err) { stopped(err); }
section('updateRows: bad requests write nothing');
try {
w = world();
snap0 = w.snapshot();
var big = Array.apply(null, Array(201)).map(function (x, i) { return { roll: String(1000 + i), fields: { major: field('', 'x') } }; });
[['rows not a list', 'x'], ['no rows', []], ['201 rows', big], ['a row with no fields', [{ roll: '501', fields: {} }]],
 ['fields not an object', [{ roll: '501', fields: 'major' }]],
 ['a row with no name (what the officer saw on the row)', [{ roll: '501', name: undefined, fields: { major: field('Mechanical Engineering', 'Civil Engineering') } }]],
 ['a name that is not text', [{ roll: '501', name: 501, fields: { major: field('Mechanical Engineering', 'Civil Engineering') } }]],
 ['a value that is not text', [{ roll: '501', fields: { phone: { from: '8035550101', to: 8035550111 } } }]],
 ['no from', [{ roll: '501', fields: { major: { to: 'Civil Engineering' } } }]],
 ['a field that is not to/from', [{ roll: '501', fields: { major: 'Civil Engineering' } }]],
 ['the same roll twice (501 and 0501)', [{ roll: '501', fields: { major: field('Mechanical Engineering', 'Civil Engineering') } }, { roll: '0501', fields: { minor: field('', 'Physics') } }]],
 ['a roll with no digits', [{ roll: 'X!', fields: { major: field('', 'Civil Engineering') } }]]].forEach(function (c) {
  var r = upd(w, w.tok.members, c[1]);
  eq([r.ok, r.code], [false, 'bad-request'], 'updateRows refuses ' + c[0]);
});
var huge = w.post('{"action":"updateRows","idToken":"' + w.tok.members + '","pad":"' + new Array(200002).join('x') + '","rows":[]}');
eq([huge.ok, huge.code], [false, 'bad-request'], 'a body over the size cap is refused');
eq(w.post('{"action":"updateRows",').ok, false, 'a body that is not JSON is refused (lookup\'s old answer)');
eq([w.snapshot() === snap0, w.writes.length, w.lock.taken], [true, 0, 0], 'nothing written, no lock taken');

} catch (err) { stopped(err); }
section('updateRows: a value the Brother List does not take is refused for that cell alone');
try {
w = world();
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [
  { roll: '501', fields: { major: field('Mechanical Engineering', 'Civil Engineering'), minor: field('', 'Mathematics\tPhysics') } },
  { roll: '502', fields: { major: field('Civil Engineering', '   '), minor: field('Mathematics', '\u200b'), graduation: field('May 2028', new Array(202).join('x')),
    phone: field('(803) 555-0102', 'Line\nbreak'), schoolEmail: field('bfenn@school.example', ''), personalEmail: field('', 'blake.f@example.com') } },
  { roll: '415', fields: { minor: field('', '\ufeff\u200b ') } }
]);
eq(res.results, [
  { roll: '501', result: 'updated', fields: { major: 'updated', minor: 'bad value' } },
  { roll: '502', result: 'updated', fields: { major: 'bad value', minor: 'bad value', graduation: 'bad value', phone: 'bad value', schoolEmail: 'bad value', personalEmail: 'updated' } },
  { roll: '415', result: 'skipped', fields: { minor: 'bad value' } }],
  'a tab, a line break, an empty, blank or invisible value, or over 200 characters: bad value for that cell (an empty value never clears a cell); the other cells are written');
eq(changedCells(snap0, w.list.snapshot()), ['3:Major', '4:Personal Email'], 'only the good cells were written');
locksClean(w, 'bad values');

} catch (err) { stopped(err); }
section('updateRows: a value that starts like a formula is refused for that cell alone');
try {
var formulaLike = ['=HYPERLINK("https://example.com","x")', '=1+1', '\u200b=IMPORTDATA("https://example.com/x")', '+SUM(1,2)', '-IMPORTDATA("https://example.com/x")', '@home',
  '+ IMAGE("https://example.com/x")', '-1+IMPORTDATA("https://example.com/x")', '+(1+2)', '--A1'];
formulaLike.forEach(function (v) {
  var wf2 = world(), before = wf2.list.snapshot();
  var r = upd(wf2, wf2.tok.members, [{ roll: '501', fields: { major: field('Mechanical Engineering', v) } }]);
  eq([r.ok, r.results[0].result, r.results[0].fields.major, changedCells(before, wf2.list.snapshot()), wf2.writes.length], [true, 'skipped', 'bad value', [], 0],
    'refused, nothing written (not even a format): ' + JSON.stringify(v));
});
w = world();
var plain = [['phone', '8035550101', '+1 (803) 555-0199'], ['minor', '', '-'], ['graduation', 'Spring 2027', '- 2028'], ['schoolEmail', 'aquill@school.example', 'aquill+2@school.example'],
  ['personalEmail', 'avery.q@example.com', 'a=b@example.com'], ['major', 'Mechanical Engineering', 'C++ and Systems']];
var pf = {};
plain.forEach(function (c) { pf[c[0]] = field(c[1], c[2]); });
res = upd(w, w.tok.members, [{ roll: '501', fields: pf }]);
eq(plain.map(function (c) { return res.results[0].fields[c[0]]; }), plain.map(function () { return 'updated'; }),
  'a + phone, a lone -, a dash before digits, a + or = inside an email and + inside a major are written');

var opsCtx = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8'), opsCtx, { filename: 'portal/js/ops-core.js' });
var OC = opsCtx.window.OpsCore || opsCtx.OpsCore;
var parity = formulaLike.concat(plain.map(function (c) { return c[2]; }), ['', '@', '- 2028', '+\u00e9', ' =x', "'=quoted", '+1 803 555 0199', 'Data Science']);
eq(parity.filter(function (v) { return w.ctx.formulaLike(v) !== OC.formulaLike(v); }), [], 'the script\'s formulaLike and OpsCore.formulaLike (the portal\'s refusal) agree on every value');

} catch (err) { stopped(err); }
section('updateRows: a cell the Sheet refuses is refused for that cell alone');
try {
w = world();
var colMajor = H.indexOf('Major') + 1, colPhone = H.indexOf('Phone') + 1, colMinor = H.indexOf('Minor(s)') + 1;
w.refuseCell(4, colMajor, 'validation');   // 502's Major has a dropdown that rejects input
w.refuseCell(6, colMinor, 'protected');    // 415's Minor(s) is in a protected range
snap0 = w.list.snapshot();
var sendRefused = [
  { roll: '501', fields: { phone: field('8035550101', '803-555-0199') } },
  { roll: '502', fields: { major: field('Civil Engineering', 'Systems Engineering'), phone: field('(803) 555-0102', '803-555-0198') } },
  { roll: '415', fields: { minor: field('', 'Physics') } }
];
res = upd(w, w.tok.members, sendRefused);
eq(res, { ok: true, results: [
  { roll: '501', result: 'updated', fields: { phone: 'updated' } },
  { roll: '502', result: 'updated', fields: { major: 'refused', phone: 'updated' } },
  { roll: '415', result: 'skipped', fields: { minor: 'refused' } }] },
  'a rejected or protected cell comes back refused; the cells before and after it, on its row and other rows, are written and reported');
eq(changedCells(snap0, w.list.snapshot()), ['3:Phone', '4:Phone'], 'only the cells the Sheet took changed: a refused cell keeps its value and its number format');
locksClean(w, 'a refused cell');
res = upd(w, w.tok.members, sendRefused);
eq(res.results.map(function (r) { return r.fields; }), [{ phone: 'same' }, { major: 'refused', phone: 'same' }, { minor: 'refused' }],
  'sent again: what was written is the same, the refused cells are refused again (not a whole-send failure)');
var wr = world({ formulasIgnoreTextFormat: true });
var realGetRange = wr.list.getRange.bind(wr.list), rewrites = 0;
wr.list.getRange = function (r, c, nr, nc) {   // the apostrophe rewrite of the second guard is refused
  var range = realGetRange(r, c, nr, nc), set = range.setValue;
  range.setValue = function (v) { if (String(v).charAt(0) === "'") { rewrites++; throw new Error('The data you entered violates the data validation rules set on this cell.'); } return set(v); };
  return range;
};
res = upd(wr, wr.tok.members, [{ roll: '501', fields: { minor: field('', '-5'), major: field('Mechanical Engineering', 'Civil Engineering') } }]);
eq([res.results[0].fields, rewrites, wr.list.at(3, 'Minor(s)').f, wr.list.at(3, 'Minor(s)').v], [{ major: 'updated', minor: 'refused' }, 1, '', ''],
  'a cell the second guard cannot rewrite as text is refused and put back as it was (never left as a formula)');
locksClean(wr, 'a refused rewrite');

} catch (err) { stopped(err); }
section('updateRows: a cell that holds a formula is never written over');
try {
w = world();
var colSchool = H.indexOf('School Email') + 1;
w.list.cellAt(3, colSchool).f = '=LOWER(LEFT(C3,1)&"quill")&"@school.example"';   // 501's School Email is computed
w.list.cellAt(4, colSchool).f = '=LOWER("bfenn@school.example")';
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [
  { roll: '501', fields: { schoolEmail: field('aquill@school.example', 'avery.quill@school.example'), minor: field('', 'Physics') } },
  { roll: '502', fields: { schoolEmail: field('bfenn@school.example', 'bfenn@school.example') } }
]);
eq(res.results, [
  { roll: '501', result: 'updated', fields: { minor: 'updated', schoolEmail: 'formula' } },
  { roll: '502', result: 'skipped', fields: { schoolEmail: 'same' } }],
  'a ticked cell that holds a formula comes back formula, not written; one already showing the value is same; the other cells are written');
eq([changedCells(snap0, w.list.snapshot()), w.list.at(3, 'School Email').f], [['3:Minor(s)'], '=LOWER(LEFT(C3,1)&"quill")&"@school.example"'], '... the formula is still there');
eq(w.writes.filter(function (x) { return x.col === colSchool; }), [], '... and no write of any kind touched it');
locksClean(w, 'a formula cell');

} catch (err) { stopped(err); }
section('updateRows: a value with a line or paragraph separator is refused');
try {
w = world();
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [{ roll: '501', fields: { major: field('Mechanical Engineering', 'Civil\u2028Engineering'), minor: field('', 'Math\u2029Physics') } }]);
eq([res.results[0].fields, changedCells(snap0, w.list.snapshot())], [{ major: 'bad value', minor: 'bad value' }, []], 'U+2028 and U+2029 are refused like a line break');

} catch (err) { stopped(err); }
section('The sign-in token is never logged');
try {
w = world();
var realFetch = w.ctx.UrlFetchApp.fetch;
w.ctx.UrlFetchApp.fetch = function (url, o) {   // Apps Script names the URL when the database cannot be reached
  if (url.indexOf('firebaseio.com') !== -1) throw new Error('Address unavailable: ' + url);
  return realFetch(url, o);
};
var tokLog = w.tok.admin;
var r1 = w.post({ action: 'rowsFor', idToken: tokLog, rolls: ['501'] });
eq([r1.ok, r1.code, /auth=|tok\./.test(r1.error)], [false, 'server-error', false], 'the database unreachable (fetch throws): a plain server-error');
ok(!w.logs.some(function (l) { return l.indexOf(tokLog) !== -1 || l.indexOf(encodeURIComponent(tokLog)) !== -1 || /auth=(?!\[hidden\])/.test(l); }), 'no log line holds the token or an auth= value');
w.ctx.UrlFetchApp.fetch = realFetch;
var jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJBRDEifQ.c2lnbmF0dXJl';
var logsBefore = w.logs.length;
w.ctx.errorReply(new Error('Request failed for https://example.firebaseio.com/users/AD1.json?auth=' + jwt + '&x=1 with ' + jwt));
var logged = w.logs.slice(logsBefore).join('\n');
eq([logged.length > 0, logged.indexOf(jwt), /auth=\[hidden\]&x=1/.test(logged)], [true, -1, true], 'errorReply takes any auth= value and anything shaped like an ID token out of what it logs');

} catch (err) { stopped(err); }
section('updateRows: the row must still carry the name the officer saw');
try {
w = world();
w.list.cellAt(4, 5).v = '';   // Blake's Minor(s) empty, like Avery's
var look = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0];
w.list.cellAt(3, 2).v = '502';   // the scribe swaps the roll numbers: 501 is now Blake's row
w.list.cellAt(4, 2).v = 501;
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [{ roll: '501', name: look.name, fields: { minor: field(look.minor, 'Physics') } }]);
eq([look.name, res.results], ['Avery Quill', [{ roll: '501', result: 'changed since', fields: {} }]],
  'roll 501 moved to another brother\'s row since the officer looked: changed since for the whole row, even where the cell still shows what he saw');
eq(changedCells(snap0, w.list.snapshot()), [], 'nothing written on the other brother\'s row');
w = world();
w.list.cellAt(3, 3).v = '  avery   QUILL ';
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [{ roll: '501', name: 'Avery Quill', fields: { minor: field('', 'Physics') } }]);
eq([res.results[0].result, changedCells(snap0, w.list.snapshot())], ['updated', ['3:Minor(s)']], 'the same name in other case or spacing is still his row');
locksClean(w, 'the name check');

} catch (err) { stopped(err); }
section('Roll numbers: the first number, as the rest of the portal reads them');
try {
var textRoll = W.brotherList();
textRoll[2][1] = '501.0';   // Avery's roll typed as text 501.0
w = world({ brotherList: textRoll });
var tr = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0];
eq([tr.result, tr.name], ['found', 'Avery Quill'], 'a text roll 501.0 is roll 501');
eq(w.post({ action: 'lookup', idToken: w.user('NEW2'), rollNumber: '501' }).name, 'Avery Quill', '... as sign-up lookup reads it (unchanged)');
snap0 = w.list.snapshot();
eq(upd(w, w.tok.members, [{ roll: '501', fields: { minor: field('', 'Physics') } }]).results[0].result, 'updated', '... and updateRows writes his row');
var twoRolls = W.brotherList().concat([['Omega', '501.0', 'Avery Quill', '', '', '', '', '', '', '']]);
w = world({ brotherList: twoRolls });
snap0 = w.list.snapshot();
eq(w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0], { roll: '501', found: false, result: 'ambiguous', count: 2 }, 'rows 501 and text 501.0: ambiguous');
res = upd(w, w.tok.members, [{ roll: '501', fields: { minor: field('', 'Physics') } }]);
eq([res.results[0].result, changedCells(snap0, w.list.snapshot())], ['ambiguous', []], '... and updateRows writes neither row');
var dirF23 = W.directory();
dirF23.U1.rollNumber = '501 (F23)';   // his portal roll carries a note: the portal reads it as #501
w = world({ directory: dirF23 });
eq(w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501', '501 (F23)'] }).rows.map(function (r) { return r.roll + ':' + r.result; }), ['501:found', '501 (F23):found'],
  'a portal roll 501 (F23) is account roll 501, and is asked as 501 (not 50123)');

} catch (err) { stopped(err); }
section('updateRows: the lock');
try {
w = world();
snap0 = w.snapshot();
w.lock.fail = true;
res = upd(w, w.tok.members, someRow);
eq([res.ok, res.code, w.snapshot() === snap0, w.writes.length], [false, 'busy', true, 0], 'the lock not available: busy, nothing written');
w.lock.fail = false;
w.ctx.SpreadsheetApp.getActiveSpreadsheet = function () { throw new Error('Service Spreadsheets failed at /secret/place'); };
res = upd(w, w.tok.members, someRow);
eq([res.ok, res.code, /secret|Service/.test(res.error), w.lock.held], [false, 'server-error', false, 0], 'an error inside the lock: server-error with a plain message, the lock released');

} catch (err) { stopped(err); }
section('updateRows: the Sheet is read again inside the lock');
try {
w = world();
var seen = w.post({ action: 'rowsFor', idToken: w.tok.members, rolls: ['501'] }).rows[0];
w.list.grid.splice(2, 0, [{ v: 'Omega', f: '', fmt: '' }, { v: 600, f: '', fmt: '' }, { v: 'New Brother', f: '', fmt: '' }, { v: 'Mechanical Engineering', f: '', fmt: '' }]);   // a row inserted above 501
snap0 = w.list.snapshot();
res = upd(w, w.tok.members, [{ roll: '501', fields: { major: field(seen.major, 'Civil Engineering') } }]);
eq([res.results[0].fields.major, changedCells(snap0, w.list.snapshot()), w.list.at(3, 'Major').v], ['updated', ['4:Major'], 'Mechanical Engineering'],
  'a row inserted since rowsFor: his row is found again by roll number (now row 4); the new row is untouched');

} catch (err) { stopped(err); }
section('updateRows: the BrotherList tab only');
try {
var decoy = W.brotherList().concat([['Z', 700, 'Extra One'], ['Z', 701, 'Extra Two'], ['Z', 702, 'Extra Three']]);
decoy[2][3] = 'Mechanical Engineering';
w = world({ tabs: { 'Lookup copy': decoy } });
var dsnap = w.sheets['Lookup copy'].snapshot();
eq(w.get({ action: 'ping' }).tab, 'Lookup copy', 'lookup picks the tab with the most rows (unchanged)');
res = upd(w, w.tok.members, [{ roll: '501', fields: { major: field('Mechanical Engineering', 'Civil Engineering') } }]);
eq([res.results[0].fields.major, w.list.at(3, 'Major').v, w.sheets['Lookup copy'].snapshot() === dsnap], ['updated', 'Civil Engineering', true], 'updateRows writes the BrotherList tab, never the other tab');

// -- House rules ------------------------------------------------------------------------------------------------------

} catch (err) { stopped(err); }
section('House rules');
try {
var G = world().ctx;
var gsSrc = fs.readFileSync(path.join(root, W.GS_PATH), 'utf8');
var fbConfig = fs.readFileSync(path.join(root, 'portal/js/firebase-config.js'), 'utf8');
eq(G.FIREBASE_DB_URL, (/databaseURL:\s*'([^']+)'/.exec(fbConfig) || [])[1], 'FIREBASE_DB_URL matches databaseURL in portal/js/firebase-config.js');
eq(G.FIREBASE_API_KEY, (/apiKey:\s*'([^']+)'/.exec(fbConfig) || [])[1], 'FIREBASE_API_KEY matches apiKey in portal/js/firebase-config.js');
eq([G.ROSTER_GATEWAY_VERSION, G.WRITE_SHEET_NAME], [3, 'BrotherList'], 'version 3, writes go to the BrotherList tab');
var readme = fs.readFileSync(path.join(root, 'portal/apps-script/README.md'), 'utf8');
var rStart = readme.indexOf('# Chapter roll gateway'), rEnd = readme.indexOf('# Newsletter sign-up gateway');
var rosterReadme = rStart === -1 ? '' : readme.slice(rStart, rEnd === -1 ? undefined : rEnd);
ok(rosterReadme.length > 0, 'the README has the Chapter roll gateway section');
ok(rosterReadme.indexOf('ROSTER_GATEWAY_VERSION') !== -1 && rosterReadme.indexOf('"version":3') !== -1, 'the README names ROSTER_GATEWAY_VERSION and shows the version 3 ping');
ok(rosterReadme.indexOf(G.LOOKUPS_PER_ACCOUNT + ' times for one Google account and ' + G.LOOKUPS_IN_ALL + ' times for everybody') !== -1, 'the README gives the script\'s limits on lookups');
ok(/Version: \*\*New version\*\*/.test(rosterReadme) && /Manage deployments/.test(rosterReadme), 'the README has the redeploy steps (Manage deployments, New version)');
ok(/rowsFor/.test(rosterReadme) && /exec only/i.test(rosterReadme), 'the README says rowsFor returns contact details to exec only');
ok(/There are \*\*three\*\*/.test(readme.slice(0, rStart === -1 ? readme.length : rStart)), 'the README intro says there are three gateways');
var testsSrc = fs.readFileSync(__filename, 'utf8'), worldSrc = fs.readFileSync(path.join(__dirname, 'lib/roster-gateway-world.js'), 'utf8');
var rosterJs = fs.readFileSync(path.join(root, 'portal/js/roster.js'), 'utf8');
ok(!/[\u2014]/.test(gsSrc) && !/[\u2014]/.test(rosterReadme) && !/[\u2014]/.test(testsSrc) && !/[\u2014]/.test(worldSrc) && !/[\u2014]/.test(rosterJs),
  'no em dashes in the script, its README section, roster.js or these tests');
ok(!/=>|`\$\{|^\s*(let|const|class)\s/m.test(gsSrc) && !/=>|`\$\{|^\s*(let|const|class)\s/m.test(rosterJs), 'the script and roster.js are plain ES5 (no arrows, let, const, class or template strings)');
function emailsIn(text) { return text.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []; }
var allowed = { 'sotheta@mailbox.sc.edu': 1, 'thetatauusc@gmail.com': 1, 'regent@thetatauzd.org': 1 };
var stray = emailsIn(gsSrc + '\n' + rosterReadme + '\n' + testsSrc + '\n' + worldSrc).filter(function (e) {
  var low = e.toLowerCase().replace(/^'+/, '');
  return !allowed[low] && !/@[a-z0-9.-]*example[a-z0-9.-]*$/.test(low);
});
eq(stray, [], 'no real email addresses besides the chapter ones');

} catch (err) { stopped(err); }

// -- Report -------------------------------------------------------------------------------------------------------------

later.reduce(function (before, check) { return before.then(check); }, Promise.resolve()).then(null, stopped).then(function () {
  lines.forEach(function (l) { console.log(l); });
  console.log('');
  console.log(failCount ? failCount + ' FAILED, ' + pass + ' passed' : 'All ' + pass + ' tests passed');
  process.exit(failCount ? 1 : 0);
});
