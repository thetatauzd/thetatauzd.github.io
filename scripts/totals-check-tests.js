#!/usr/bin/env node
/**
 * Checks that scripts/totals-check.js computes what the pages compute. It loads the real portal/js/ops-core.js and
 * scripts/totals-check.js into a sandbox with a stub window, localStorage and PortalOps (no Firebase), runs save()
 * on invented brothers and compares each saved row with OpsCore's numbers for the same facts, computed the pages'
 * way: the open term by OpsCore.pledgeRules(entry, term), a closed term by its saved pledge list
 * (OpsCore.pnmInTerm(termRecord, uid, status)). Every name is invented. Usage: node scripts/totals-check-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var store = {};
var sandbox = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, Promise: Promise, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
sandbox.window = sandbox;
sandbox.localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); }
};
var context = vm.createContext(sandbox);
function load(rel) { vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), context, { filename: rel }); }
load('portal/js/ops-core.js');
var C = sandbox.OpsCore;

// F26 with the default extra-hour credit (1 demerit erased per hour past the requirement).
var TERM = 'F26', AS_OF = '2026-12-14';
function svc(hours, events) {
  var out = {};
  for (var i = 1; i <= events; i++) out['e' + i] = { status: 'approved', hours: hours / events, countsAsEvent: true, eventName: 'Food bank ' + i, date: '2026-10-0' + i };
  return out;
}
var all = {
  settings: C.withDefaults({}),
  termRecord: { label: 'F26' },   // the open term
  directory: {
    newbro: { name: 'Riley Quinn', status: 'active', pledgedIn: 'F26' },   // a new brother in the term they pledged
    oldbro: { name: 'Morgan Hale', status: 'active', pledgedIn: 'S26' },   // pledged a term earlier: brother rules now
    brother: { name: 'Avery Stone', status: 'active' },
    pledge: { name: 'Sage Morrow', status: 'pnm' }
  },
  service: { newbro: svc(12, 3), oldbro: svc(12, 3), brother: svc(12, 3), pledge: svc(12, 3) },
  denied: []
};
// S26, closed, with its saved pledge list: Rory Rush was still pledging when it closed and was made active in F26
// (so pledgedIn is F26). The pages count him as a pledge in S26; pledgeRules alone would call him a brother there.
var CLOSED = 'S26', CLOSED_AS_OF = '2026-05-10';
var closedAll = {
  settings: C.withDefaults({}),
  termRecord: { label: 'S26', status: 'closed', closedAt: '2026-05-10T16:00:00.000Z', pnmSaved: true, pnm: { lateinit: true } },
  directory: {
    lateinit: { name: 'Rory Rush', status: 'active', pledgedIn: 'F26' },
    brother: { name: 'Avery Stone', status: 'active' }
  },
  service: { lateinit: svc(12, 3), brother: svc(12, 3) },
  denied: []
};
// S27: 4 internal and 8 external hours. 14 external ones alone erase nothing there; with 4 internal ones too, 6 are extra.
function kinds(o) { var out = svc(0, 3); Object.keys(o).forEach(function (k) { out[k] = { status: 'approved', hours: o[k], kind: k, eventName: k, date: '2027-02-01' }; }); return out; }
var KINDS = 'S27', KINDS_AS_OF = '2027-03-01';
var kindsAll = { settings: C.withDefaults({}), termRecord: { label: 'S27' }, denied: [],
  directory: { onekind: { name: 'Parker Lane', status: 'active' }, both: { name: 'Avery Stone', status: 'active' } },
  service: { onekind: kinds({ external: 14 }), both: kinds({ external: 14, internal: 4 }) } };
sandbox.PortalOps = {
  loadTermFacts: function (term) { return Promise.resolve(term === CLOSED ? closedAll : term === KINDS ? kindsAll : all); },
  factsFor: function (term, uid, a) { return { events: {}, attendance: {}, excusedEvents: {}, service: (a.service || {})[uid], ledger: {} }; }
};
load('scripts/totals-check.js');

var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\ngot  ' + g + '\nwant ' + w); }
}

sandbox.PortalTotalsCheck.save(TERM, AS_OF).then(function (r) {
  var saved = JSON.parse(store['totals-' + TERM]).data;
  var want = {};
  Object.keys(all.directory).forEach(function (uid) {
    var d = C.computeDemerits(uid, sandbox.PortalOps.factsFor(TERM, uid, all), all.settings, { pnm: C.pledgeRules(all.directory[uid], TERM), asOf: AS_OF, term: TERM });
    want[uid] = [d.total, d.standing, C.ledgerSummary({}, all.settings, { asOf: AS_OF }).balance, d.service.approvedHours];
  });
  eq('save: one row per brother', r, { saved: 4 });
  eq('the pages\' numbers for these facts: the new brother has 4 extra hours over the pledge 8 (total -4); the others have none',
    [want.newbro[0], want.oldbro[0], want.brother[0], want.pledge[0]], [-4, 0, 0, -4]);
  eq('every saved row is what the pages compute (pnm: OpsCore.pledgeRules(entry, term))', saved, want);
  return sandbox.PortalTotalsCheck.save(CLOSED, CLOSED_AS_OF);
}).then(function () {
  var saved = JSON.parse(store['totals-' + CLOSED]).data;
  var want = {};
  Object.keys(closedAll.directory).forEach(function (uid) {
    var pnm = C.pnmInTerm(closedAll.termRecord, uid, closedAll.directory[uid].status);   // member.js and Stats for a closed term
    var d = C.computeDemerits(uid, sandbox.PortalOps.factsFor(CLOSED, uid, closedAll), closedAll.settings, { pnm: pnm, asOf: CLOSED_AS_OF, term: CLOSED });
    want[uid] = [d.total, d.standing, C.ledgerSummary({}, closedAll.settings, { asOf: CLOSED_AS_OF }).balance, d.service.approvedHours];
  });
  eq('a closed term: the late initiate was a pledge there (4 extra hours over 8, total -4), the brother was not',
    [saved.lateinit[0], saved.brother[0]], [-4, 0]);
  eq('a closed term: every saved row is what the pages compute (pnm: OpsCore.pnmInTerm(termRecord, uid, status))', saved, want);
  return sandbox.PortalTotalsCheck.save(KINDS, KINDS_AS_OF);
}).then(function () {
  var saved = JSON.parse(store['totals-' + KINDS]).data;
  eq('Spring 2027: extra hours count only once both kinds are done, as on the pages', [saved.onekind[0], saved.both[0]], [0, -6]);
  console.log('');
  console.log(fail ? fail + ' failed, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err && err.stack || err); process.exit(2); });
