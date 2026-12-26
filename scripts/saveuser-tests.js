#!/usr/bin/env node
/**
 * Runs the real portal/js/ops-db.js saveUser (with the real OpsCore) against an in-memory stand-in for
 * firebase.database(). The person signing up writes his own pending record (the rules let him while it is
 * pending), so approving him must grant only what the admin chose: a setAdmin, adminVia, positions or perms he
 * planted there never survives, nor does a requested category or a field that is not text. An admin's own Make
 * admin, hand-made admins and position admins work as before. The sign-up autofill (roster, rosterByName) never
 * loses or changes another brother's entry, whatever name or roll the sign-up wrote. "Pledged in" takes the current or
 * the last semester, and a save that would leave the portal without an admin writes nothing.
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
// undefined and a key path longer than 768 bytes, drops nulls and empty objects, drops empty path segments
// ('rosterByName/' is 'rosterByName'), and refuses an update where one path is an ancestor of another. ──
var store = {};
var pushes = 0;
var updateCount = 0;   // multi-path updates the store took
function parts(p) { return String(p || '').split('/').filter(Boolean); }
function clean(v, where) {
  if (Buffer.byteLength(String(where), 'utf8') > 768) throw new Error('key path longer than 768 bytes at ' + String(where).slice(0, 40) + '...');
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
      var full = Object.keys(u).map(function (k) { return parts((p ? p + '/' : '') + k).join('/'); });
      var sorted = full.slice().sort();
      for (var i = 0; i + 1 < sorted.length; i++) {
        var a = sorted[i], b = sorted[i + 1];
        if (a === b || a === '' || b.indexOf(a + '/') === 0) throw new Error('Reference.update failed: path /' + a + ' is an ancestor of /' + b);
      }
      Object.keys(u).forEach(function (k, j) { clean(u[k], full[j]); });   // all or nothing, like Firebase
      updateCount++;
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
/** What the sign-up writes (requestedStatus arrives with the redesign), plus whatever else the person wrote to his own pending record. */
function signUp(extra) {
  var u = { email: 'rowan.vale@example.com', name: 'Rowan Vale', rollNumber: '901', role: 'pending', createdAt: '2026-12-15T00:00:00.000Z', requestedStatus: 'active' };
  Object.keys(extra || {}).forEach(function (k) { u[k] = extra[k]; });
  return u;
}
// Two other brothers' sign-up autofill entries, which no save of someone else may change.
var OTHERS = {
  roster: { '101': { name: 'Avery Holt' }, '102': { name: 'Jordan Pike' } },
  rosterByName: { avery_holt: { roll: '101', name: 'Avery Holt' }, jordan_pike: { roll: '102', name: 'Jordan Pike' } }
};
function reset(users) {
  store = { settings: { currentTerm: 'S27' }, users: { ADMIN: { name: 'Test Admin', role: 'admin', status: 'active', perms: { admin: true } } } };
  store.roster = JSON.parse(JSON.stringify(OTHERS.roster));
  store.rosterByName = JSON.parse(JSON.stringify(OTHERS.rosterByName));
  Object.keys(users).forEach(function (uid) { store.users[uid] = users[uid]; });
}
/** The other brothers' four entries, as stored now. */
function others() { return [read('roster/101'), read('roster/102'), read('rosterByName/avery_holt'), read('rosterByName/jordan_pike')]; }
var OTHERS_WANT = [OTHERS.roster['101'], OTHERS.roster['102'], OTHERS.rosterByName.avery_holt, OTHERS.rosterByName.jordan_pike];
/** Saves the patches one after another; resolves with an error message or 'ok'. */
function saves(uid, patches) {
  return patches.reduce(function (p, patch) { return p.then(function () { return P.saveUser(uid, patch, ADMIN); }); }, Promise.resolve())
    .then(function () { return 'ok'; }, function (err) { return String(err && err.message || err).slice(0, 120); });
}
var LONG = new Array(2001).join('x');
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
    eq('approve: name, email, roll and created time are kept',
      [u.name, u.email, u.rollNumber, u.createdAt], ['Rowan Vale', 'rowan.vale@example.com', '901', '2026-12-15T00:00:00.000Z']);
    eq('approve: every other key he wrote is dropped, and the requested category is gone once approved',
      ['notes', 'sortOrder', 'inactiveSince', 'statusEffective', 'pledgedIn', 'requestedStatus'].filter(function (k) { return k in u; }), []);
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
  // ── 8. Positions on an existing member; approve as Alumnus ──
  .then(function () {
    reset({ MEM: { name: 'Milo Brandt', role: 'brother', status: 'active', rollNumber: '903' } });
    return save('MEM', { positions: { regent: true } });
  }).then(function (u) {
    eq('assigning the Regent position makes an active member admin through the position', isAdmin(u).concat([u.adminVia]), ['admin', true, 'position']);
    return save('MEM', { positions: {} });
  }).then(function (u) {
    eq('... and removing the position takes admin away', isAdmin(u).concat(['adminVia' in u]), ['brother', false, false]);
  })
  .then(function () {
    reset({ NEW: signUp({ setAdmin: true, adminVia: 'position' }) });
    return save('NEW', { status: 'alumnus' });
  }).then(function (u) {
    eq('approve as Alumnus: a planted setAdmin gives no admin', isAdmin(u).concat([u.status, 'setAdmin' in u, 'adminVia' in u]), ['brother', false, 'alumnus', false, false]);
  })
  // ── 9. The requested category lives only on a pending record; whatever he wrote there never survives approval ──
  .then(function () {
    reset({ NEW: signUp({ requestedStatus: 'pnm' }) });
    return save('NEW', { rollNumber: '902' });
  }).then(function (u) {
    eq('a roll edit on a pending row keeps the requested category', [u.status, u.requestedStatus], ['pending', 'pnm']);
  })
  .then(function () {
    var planted = [{ perms: { admin: true }, role: 'admin' }, 'admin', LONG];
    var flows = [[{ status: 'active' }], [{ status: 'pnm' }], [{ rollNumber: '902' }, { status: 'alumnus' }],
      [{ status: 'active' }, { rollNumber: '950' }], [{ status: 'active' }, { name: 'Rowan Q Vale' }], [{ status: 'active' }, {}]];
    var left = [];
    return planted.reduce(function (p, rs, i) {
      return flows.reduce(function (q, flow, j) {
        return q.then(function () {
          reset({ NEW: signUp({ requestedStatus: rs }) });
          return saves('NEW', flow).then(function (r) { if (r !== 'ok' || 'requestedStatus' in (read('users/NEW') || {})) left.push(i + '.' + j + ' ' + r); });
        });
      }, p);
    }, Promise.resolve()).then(function () {
      eq('approve: a requested category he wrote (an object, \'admin\', 2,000 characters) is gone after approval and every later save', left, []);
    });
  })
  // ── 10. A sign-up field that is not text is dropped, so no page sorts a number or an object as a name ──
  .then(function () {
    reset({ NEW: signUp({ name: 12345, email: { role: 'admin' }, rollNumber: 901 }) });
    return save('NEW', { status: 'active' });
  }).then(function (u) {
    eq('approve: a name, email or roll that is not text is not kept', [['name', 'email', 'rollNumber'].filter(function (k) { return k in u; }), read('directory/NEW/name')], [[], '']);
    eq('approve: ... and the autofill is unchanged', others(), OTHERS_WANT);
  })
  // ── 11. The sign-up autofill: a name with no a-z or 0-9 never writes the whole rosterByName node ──
  .then(function () {
    var names = ['!!!', '\u2014', 'Иван Петров', '李明'];
    var flows = [[{ status: 'active' }], [{ status: 'pnm' }], [{ status: 'alumnus' }], [{ rollNumber: '902' }, { status: 'active' }],
      [{ status: 'active' }, { rollNumber: '950' }], [{ status: 'active' }, { name: 'Rowan Q Vale' }], [{ status: 'active' }, {}]];
    var bad = [];
    return names.reduce(function (p, nm, i) {
      return [true, false].reduce(function (q, withRoll) {
        return flows.reduce(function (q2, flow, j) {
          return q2.then(function () {
            reset({ NEW: signUp({ name: nm, rollNumber: withRoll ? '901' : '' }) });
            return saves('NEW', flow).then(function (r) {
              var keep = JSON.stringify(others()) === JSON.stringify(OTHERS_WANT);
              if (r !== 'ok' || !keep) bad.push(i + (withRoll ? ' roll ' : ' no roll ') + j + ': ' + r + (keep ? '' : ' (other entries changed)'));
            });
          });
        }, q);
      }, p);
    }, Promise.resolve()).then(function () {
      eq('approve, roll edit, rename, recompute: a name with no a-z or 0-9 saves and leaves every other brother\'s entry', bad, []);
      reset({ NEW: signUp({ name: '!!!' }) });
      return saves('NEW', [{ status: 'active' }, { name: 'Rowan Q Vale' }]);
    }).then(function (r) {
      eq('... his roll entry has his name, and a rename gives him a name entry', [r, read('roster/901'), read('rosterByName/rowan_q_vale')],
        ['ok', { name: 'Rowan Q Vale' }, { roll: '901', name: 'Rowan Q Vale' }]);
    });
  })
  // ── 12. A sign-up that copies another brother's name or roll leaves that brother's entry ──
  .then(function () {
    var cases = [['name', { name: 'Avery Holt' }], ['roll', { rollNumber: '101' }]];
    var flows = [[{ status: 'active' }], [{ status: 'pnm' }], [{ rollNumber: '902' }, { status: 'active' }], [{ status: 'active' }, { rollNumber: '950' }],
      [{ status: 'active' }, { name: 'Rowan Q Vale' }], [{ status: 'active' }, {}], [{ status: 'pnm' }, { status: 'active', statusEffective: TODAY }]];
    var bad = [];
    return cases.reduce(function (p, c) {
      return flows.reduce(function (q, flow, j) {
        return q.then(function () {
          reset({ NEW: signUp(c[1]) });
          return saves('NEW', flow).then(function (r) {
            if (r !== 'ok' || JSON.stringify(others()) !== JSON.stringify(OTHERS_WANT)) bad.push(c[0] + ' ' + j + ': ' + r + ' ' + JSON.stringify(others()));
          });
        });
      }, p);
    }, Promise.resolve()).then(function () {
      eq('approve and every later save: a copied name or roll never changes the other brother\'s entry', bad, []);
    });
  })
  // ── 13. A 2,000-character name: the person can still be approved and edited ──
  .then(function () {
    reset({ NEW: signUp({ name: LONG }) });
    return saves('NEW', [{ status: 'active' }]).then(function (r) {
      var u = read('users/NEW') || {};
      eq('approve: a 2,000-character name saves (no name entry: the key would be too long)', [r, u.status, u.name === LONG, read('roster/901') && read('roster/901').name === LONG], ['ok', 'active', true, true]);
      return saves('NEW', [{ rollNumber: '950' }, { status: 'coop' }]);
    }).then(function (r) {
      eq('... and a roll edit and a status change save too', [r, read('users/NEW/rollNumber'), read('users/NEW/status')], ['ok', '950', 'coop']);
      eq('... and the autofill is unchanged', others(), OTHERS_WANT);
    });
  })
  // ── 14. The autofill learns a name and roll from approved members only, and follows a member's own rename ──
  .then(function () {
    reset({ NEW: signUp({}) });
    return save('NEW', { rollNumber: '902' });
  }).then(function () {
    eq('a roll edit on a pending row adds nothing to the autofill', [read('roster/902'), read('rosterByName/rowan_vale')], [null, null]);
    return save('NEW', { status: 'active' });
  }).then(function () {
    eq('approve: the autofill gets his roll and name', [read('roster/902'), read('rosterByName/rowan_vale')], [{ name: 'Rowan Vale' }, { roll: '902', name: 'Rowan Vale' }]);
  })
  .then(function () {
    reset({ MEM: { name: 'Milo Brandt', role: 'brother', status: 'active', rollNumber: '903' } });
    store.roster['903'] = { name: 'Milo Brandt' };
    store.rosterByName.milo_brandt = { roll: '903', name: 'Milo Brandt' };
    return save('MEM', { name: 'Milo Brandt Jr' });
  }).then(function () {
    eq('rename: his roll entry gets the new name, and his name entry moves', [read('roster/903'), read('rosterByName/milo_brandt'), read('rosterByName/milo_brandt_jr')],
      [{ name: 'Milo Brandt Jr' }, null, { roll: '903', name: 'Milo Brandt Jr' }]);
    return save('MEM', { rollNumber: '950' });
  }).then(function () {
    eq('roll change: his name entry gets the new roll', [read('roster/950'), read('rosterByName/milo_brandt_jr')], [{ name: 'Milo Brandt Jr' }, { roll: '950', name: 'Milo Brandt Jr' }]);
    eq('... and the other brothers\' entries are unchanged', others(), OTHERS_WANT);
  })
  // ── 15. Upgrade N records: a pending sign-up adds nothing to the autofill; an old member record still does ──
  .then(function () {
    var a = signUp({ name: '!!!' }), b = signUp({ name: LONG, rollNumber: '904' }), c = signUp({ name: 'Rowan Vale', rollNumber: '101' }), d = signUp({ name: 'Avery Holt', rollNumber: '905' });
    reset({ PA: a, PB: b, PC: c, PD: d, OLD: { name: 'Milo Brandt', role: 'brother', rollNumber: '903' } });
    return P.migrateUsers(ADMIN).then(function (n) { return n; }, function (err) { return String(err.message).slice(0, 120); });
  }).then(function (n) {
    eq('Upgrade: hostile pending sign-ups upgrade without error', n, 5);
    eq('Upgrade: ... add nothing to the autofill and leave the other brothers\' entries', [others(), read('roster/901'), read('roster/904'), read('roster/905'), read('rosterByName/rowan_vale')],
      [OTHERS_WANT, null, null, null, null]);
    eq('Upgrade: ... and stay pending', [read('users/PA/status'), read('users/PA/role')], ['pending', 'pending']);
    eq('Upgrade: an old member record still gets its autofill entries', [read('roster/903'), read('rosterByName/milo_brandt')], [{ name: 'Milo Brandt' }, { roll: '903', name: 'Milo Brandt' }]);
  })
  // ── 16. Upgrade with a stored setAdmin: the rules refuse setAdmin in any write (admins included), so one planted
  // by a sign-up before the rules hardening must not be written back, or the whole Upgrade fails ──
  .then(function () {
    reset({ PA: signUp({ setAdmin: true }), OLD: { name: 'Milo Brandt', role: 'brother', rollNumber: '903', setAdmin: true } });
    return P.migrateUsers(ADMIN).then(function (n) { return n; }, function (err) { return String(err.message).slice(0, 120); });
  }).then(function (n) {
    eq('Upgrade: records holding setAdmin upgrade', n, 2);
    eq('Upgrade: ... and setAdmin is not written back, nor does it make anyone admin',
      ['setAdmin' in (read('users/PA') || {}), 'setAdmin' in (read('users/OLD') || {}), read('users/PA/role'), read('users/OLD/role'), !!read('users/OLD/perms/admin')],
      [false, false, 'pending', 'brother', false]);
  })
  // ── 17. extra: more paths in the SAME update (the Brother updates screen: an Early Alumnus decision and its ledger
  // entries, or the applied mark, go with the status change, all or nothing) ──
  .then(function () {
    reset({ BRO: { name: 'Milo Brandt', role: 'brother', status: 'active', rollNumber: '903' } });
    var extra = { 'earlyAlum/S27/BRO': { decision: 'approved', meetingDate: '2027-01-18' }, 'ledger/S27/BRO/earlyalum_S27': { type: 'charge', item: 'Early Alumnus fee', amount: 90 } };
    var before = updateCount;
    return P.saveUser('BRO', { status: 'alumnus' }, ADMIN, extra).then(function () { return updateCount - before; });
  }).then(function (n) {
    eq('extra: the status change and the extra paths are written in one update', n, 1);
    eq('extra: ... the status, its history row and the extra paths are all stored',
      [read('users/BRO/status'), historyRows('BRO').map(function (r) { return r.to; }), read('directory/BRO/status'), read('earlyAlum/S27/BRO/decision'), read('ledger/S27/BRO/earlyalum_S27/amount')],
      ['alumnus', ['alumnus'], 'alumnus', 'approved', 90]);
    return P.saveUser('BRO', { status: 'coop' }, ADMIN, { 'users/BRO': { name: 'x' } }).then(function () { return 'saved'; }, function (err) { return String(err && err.message); });
  }).then(function (r) {
    eq('extra: a path saveUser writes itself is refused and nothing is written', [/written by saveUser itself/.test(r), read('users/BRO/status'), read('users/BRO/name')], [true, 'alumnus', 'Milo Brandt']);
    var before = updateCount;
    return P.saveUser('BRO', { status: 'abroad' }, ADMIN, { 'earlyAlum/S27/BRO/decision': undefined }).then(function () { return 'saved'; }, function (err) { return [String(err && err.message).slice(0, 30), updateCount - before]; });
  }).then(function (r) {
    eq('extra: a bad extra value refuses the whole update (the status is not changed either)', [r[1], read('users/BRO/status')], [0, 'alumnus']);
    return P.saveUser('BRO', { status: 'coop' }, ADMIN).then(function () { return read('users/BRO/status'); });
  }).then(function (st) { eq('extra: left out, saveUser works as before', st, 'coop'); })
  // ── 18. "Pledged in": the last semester is stored on the record and in the directory; what the switch wrote for them is
  // put right in the same update, all or nothing ──
  .then(function () {
    reset({ PLG: { name: 'Pat Pledge', role: 'pnm', status: 'pnm' }, BRO: { name: 'Milo Brandt', role: 'brother', status: 'active' }, NEW: signUp({ pledgedIn: 'S20' }) });
    store.terms = { F26: { label: 'Fall 2026', status: 'closed', closedAt: '2027-01-08T17:00:00.000Z', pnmSaved: true, pnm: { PLG: true } } };
    store.rollover = { S27: { BRO: { points: 18, from: 'F26', note: 'Service', createdBy: 'ADMIN' } } };
    return save('PLG', { status: 'active', pledgedIn: 'F26' });
  }).then(function (u) {
    eq('Pledged in: a pledge initiated late is Active with the last semester, in the directory too', [u.status, u.role, u.pledgedIn, read('directory/PLG/pledgedIn')], ['active', 'brother', 'F26', 'F26']);
    return save('NEW', { status: 'active', pledgedIn: 'F26', requestedStatus: null });
  }).then(function (u) {
    eq('Pledged in: a sign-up approved with the last semester gets that one, not what they wrote themselves', [u.status, u.pledgedIn, read('directory/NEW/pledgedIn')], ['active', 'F26', 'F26']);
    var late = sandbox.OpsCore.pledgedLastTerm({ uid: 'BRO', current: 'S27', termRec: read('terms/F26'), rollover: read('rollover/S27/BRO'), me: ADMIN, now: '2027-01-20T15:00:00.000Z' }), before = updateCount;
    return P.saveUser('BRO', { pledgedIn: 'F26' }, ADMIN, late.writes).then(function () { return updateCount - before; });
  }).then(function (n) {
    eq('Pledged in: the semester, the roll-over at 0 and the closed semester\'s list go in one update',
      [n, read('users/BRO/pledgedIn'), read('rollover/S27/BRO/points'), read('rollover/S27/BRO/note'), read('rollover/S27/BRO/from'), read('rollover/S27/BRO/createdBy'), read('terms/F26/pnm'), read('terms/F26/status')],
      [1, 'F26', 0, 'Set to 0: pledged in Fall 2026 (was 18)', 'F26', 'ADMIN', { PLG: true, BRO: true }, 'closed']);
    return saves('BRO', [{ pledgedIn: 'S26' }]);
  }).then(function (r) {
    eq('Pledged in: an older semester is refused and nothing changes', [r, read('users/BRO/pledgedIn')], ['Pledged in can only be Spring 2027 or Fall 2026.', 'F26']);
  })
  // ── 19. The last admin stays, whoever saves and from whichever page ──
  .then(function () {
    reset({ REG: { name: 'Taylor Brooks', role: 'admin', adminVia: 'position', status: 'active', positions: { regent: true }, perms: { admin: true } } });
    store.users.ADMIN.role = 'brother';
    var before = updateCount;
    return [{ positions: {} }, { status: 'alumnus' }, { positions: { treasurer: true } }].reduce(function (p, patch) {
      return p.then(function (out) { return saves('REG', [patch]).then(function (r) { return out.concat([r]); }); });
    }, Promise.resolve([])).then(function (out) { return [out, updateCount - before, read('users/REG/role')]; });
  }).then(function (r) {
    var no = 'That would leave the portal without an admin, so nothing was changed. Make another person an admin first.';
    eq('last admin: taking the position away, making them Alumni or giving another position is refused, nothing is written', r, [[no, no, no], 0, 'admin']);
    store.users.HAND = { name: 'Ezra Pike', role: 'admin', status: 'active', perms: { admin: true } };
    store.users.REG.positions = {}; delete store.users.REG.adminVia;
    return saves('HAND', [{ setAdmin: false }]).then(function (a) { return saves('REG', [{ setAdmin: false }]).then(function (b) { return [a, b, read('users/HAND/role'), read('users/REG/role')]; }); });
  }).then(function (r) {
    eq('last admin: with two, the first Remove admin works and the second is refused', [r[0], r[1].slice(0, 45), r[2], r[3]], ['ok', 'That would leave the portal without an admin,', 'brother', 'admin']);
    return saves('REG', [{ name: 'Taylor B Brooks' }, { status: 'coop' }]);
  }).then(function (r) { eq('last admin: every save that leaves them admin still works', [r, read('users/REG/status'), read('users/REG/role')], ['ok', 'coop', 'admin']); })
  .then(function () {
    console.log('');
    console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
    process.exit(fail ? 1 : 0);
  }).catch(function (err) { console.error(err); process.exit(2); });
