#!/usr/bin/env node
/**
 * Checks that scripts/totals-check.js computes what the pages compute. It loads the real portal/js/ops-core.js and
 * scripts/totals-check.js into a sandbox with a stub window, localStorage and PortalOps (no Firebase), runs save()
 * on invented brothers and compares each saved row with OpsCore's numbers for the same facts, computed the pages'
 * way (pnm: OpsCore.pledgeRules(entry, term)). Every name is invented. Usage: node scripts/totals-check-tests.js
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
  directory: {
    newbro: { name: 'Riley Quinn', status: 'active', pledgedIn: 'F26' },   // a new brother in the term they pledged
    oldbro: { name: 'Morgan Hale', status: 'active', pledgedIn: 'S26' },   // pledged a term earlier: brother rules now
    brother: { name: 'Avery Stone', status: 'active' },
    pledge: { name: 'Sage Morrow', status: 'pnm' }
  },
  service: { newbro: svc(12, 3), oldbro: svc(12, 3), brother: svc(12, 3), pledge: svc(12, 3) },
  denied: []
};
sandbox.PortalOps = {
  loadTermFacts: function (term) { return Promise.resolve(all); },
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
    var d = C.computeDemerits(uid, sandbox.PortalOps.factsFor(TERM, uid, all), all.settings, { pnm: C.pledgeRules(all.directory[uid], TERM), asOf: AS_OF });
    want[uid] = [d.total, d.standing, C.ledgerSummary({}, all.settings, { asOf: AS_OF }).balance, d.service.approvedHours];
  });
  eq('save: one row per brother', r, { saved: 4 });
  eq('the pages\' numbers for these facts: the new brother has 4 extra hours over the pledge 8 (total -4); the others have none',
    [want.newbro[0], want.oldbro[0], want.brother[0], want.pledge[0]], [-4, 0, 0, -4]);
  eq('every saved row is what the pages compute (pnm: OpsCore.pledgeRules(entry, term))', saved, want);
  console.log('');
  console.log(fail ? fail + ' failed, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err && err.stack || err); process.exit(2); });
