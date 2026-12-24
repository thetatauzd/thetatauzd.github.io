/**
 * Charge people you pick on the Treasurer page (portal/treasurer.html), on the small test DOM and an in-memory database that
 * refuses to write a charge twice, as the live rules do: only trips and dues can be charged, dues only to who pays them and
 * has none yet, and nothing twice. Invented names. Never touches the live database. Usage: node scripts/treasurer-tests.js
 */
'use strict';
var P = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js');
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world(ledger, term) {
  return { settings: { currentTerm: 'S27', mode: { source: 'site' }, policy: { dues: { amount: 250, pnmAmount: 325, demeritsIfLate: 3 } } },
    terms: { S27: Object.assign({ label: 'Spring 2027', startDate: '2027-01-11', endDate: '2027-05-05', status: 'active' }, term) },
    users: { T: { name: 'Tess Money', status: 'active', perms: { finance: true } } },
    directory: { T: { name: 'Tess Money', status: 'active' }, A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Sample', status: 'active' }, L: { name: 'Lou Pledge', status: 'pnm' },
      N: { name: 'Ned Newbro', status: 'active', pledgedIn: 'S27' }, O: { name: 'Olly Coop', status: 'coop' } },
    ledger: { S27: ledger || {} } };
}
function charge(item, amount) { return { type: 'charge', item: item, amount: amount || 250, date: '2027-02-01', createdBy: 'T', createdAt: 1 }; }
function reversal(key) { return { type: 'reversal', reverses: key, date: '2027-02-02', createdBy: 'T', createdAt: 2 }; }
/** The page on February 20, 2027. The ledger rule is !data.exists(), for the whole update at once. */
function open(ledger, term) {
  var db = makeDb(world(ledger, term)), ref = db.ref;
  db.ref = function (p) { var r = ref(p); if (p) return r; var up = r.update; r.update = function (u) { return Object.keys(u).some(function (k) { return /^ledger\//.test(k) && db.get(k); }) ? Promise.reject(new Error('PERMISSION_DENIED: Permission denied')) : up(u); }; return r; };
  return P.open('treasurer', db, 'T').then(function (p) { p.world = db; return p; });
}
function pick(p, kind) { p.$('fee-kind').value = kind; p.$('fee-kind').fire('change'); }
function listed(p, kind) { pick(p, kind); return p.all('.fee-cb').map(function (cb) { return cb.getAttribute('data-uid'); }).sort().join(''); }
function tick(p, who) { p.all('.fee-cb').forEach(function (cb) { cb.checked = who.indexOf(cb.getAttribute('data-uid')) !== -1; cb.fire('change'); }); }
function form(p) { return [p.$('fee-item').value, p.$('fee-amount').value, p.$('fee-demerits').value, p.$('fee-due').value, p.$('fee-late').checked, p.text('fee-count')]; }
function charges(p) { var l = p.world.get('ledger/S27') || {}, out = []; Object.keys(l).sort().forEach(function (u) { Object.keys(l[u]).forEach(function (k) { var c = l[u][k]; if (c.type === 'charge') out.push([u, k.replace(/_[a-z0-9]{8,}$/, '_TIME'), c.item, c.amount, c.dueDate || '', c.demeritsIfLate || 0, c.accruesLate !== false]); }); }); return out; }
/** Pick a kind, fill what is given, tick the people, press the button: the status line and how many charges are new. */
async function press(p, kind, who, o) {
  pick(p, kind); Object.keys(o || {}).forEach(function (id) { p.$(id).value = o[id]; }); tick(p, who);
  var before = charges(p).length; await p.click('btn-charge-fee'); await P.settle();
  return [p.text('fee-status'), charges(p).length - before];
}
var BEWE = { 'fee-item': ' BEWE ', 'fee-amount': '135' };

(async function () {
  var p = await open(), x;
  eq('the list: a trip or dues, no pinning or initiation fee (PNM dues cover them)', p.all('#fee-kind option').map(function (o) { return o.getAttribute('value'); }), ['trip', 'dues', 'pnmdues']);
  eq('it starts on a trip: a name to type, no amount, due today, late fees on', [p.hidden('fee-trip')].concat(form(p)), [false, '', '', 0, '2027-02-20', true, '0 selected']);

  // Trips
  eq('a trip has its own name and price', [await press(p, 'trip', ['A', 'B'], BEWE), charges(p)], [['Charged 2.', 2], [['A', 'fee_bewe_TIME', 'BEWE', 135, '2027-02-20', 0, true], ['B', 'fee_bewe_TIME', 'BEWE', 135, '2027-02-20', 0, true]]]);
  eq('the confirm says what, how many and when', p.asked, ['Charge $135 for "BEWE" to 2 people, due Feb 20, 2027?']);
  eq('after a charge the form is empty again', form(p), ['', '', 0, '2027-02-20', true, '0 selected']);
  eq('a trip needs a name', await press(p, 'trip', ['A'], { 'fee-amount': '135' }), ['Name the trip.', 0]);
  eq('a trip needs a price', await press(p, 'trip', ['A'], { 'fee-item': 'BEWE' }), ['Enter the amount.', 0]);
  eq('a trip needs people', await press(p, 'trip', [], BEWE), ['Pick who to charge.', 0]);
  p.asked.length = 0; await press(p, 'trip', ['B'], { 'fee-item': 'Camping', 'fee-amount': '40', 'fee-due': '' });
  eq('one person is named; no due date is said, and never gets late fees', [p.asked, charges(p).pop()], [['Charge $40 for "Camping" to Ben Sample, no due date?'], ['B', 'fee_camping_TIME', 'Camping', 40, '', 0, false]]);
  for (x of ['National dues', 'DUES', 'Early Alumnus fee', 'early alum']) eq('"' + x + '" is not a trip', await press(p, 'trip', ['A'], { 'fee-item': x, 'fee-amount': '90' }), ['That is not a trip. Dues are in the list, and approving an Early Alumnus charges the fee.', 0]);
  for (x of ['National initiation fee', 'Initiation', 'PINNING', 'national fee', 'Rush shirt', 'T-Shirts']) eq('"' + x + '" is not a trip', await press(p, 'trip', ['L'], { 'fee-item': x, 'fee-amount': '90' }), ['That is not a trip. PNM dues already cover the pinning and initiation fees, and shirts stay in the Google Sheet.', 0]);
  for (x of ['Shopping trip', 'National Convention', 'Fall 2026 balance']) eq('"' + x + '" is fine', await press(p, 'trip', ['A'], { 'fee-item': x, 'fee-amount': '90' }), ['Charged 1.', 1]);

  // Who can be picked
  p = await open();
  eq('a trip: everyone', [listed(p, 'trip'), p.hidden('fee-all'), p.hidden('fee-who-hint')], ['ABLNOT', false, true]);
  eq('brother dues: not a pledge, a new brother in his pledge term or a co-op', [listed(p, 'dues'), p.hidden('fee-all'), p.hidden('fee-who-hint')], ['ABT', true, false]);
  eq('PNM dues: pledges, and a new brother in his pledge term', listed(p, 'pnmdues'), 'LN');
  p = await open({ A: { dues_S27: charge('Dues') }, B: { old: charge('Dues') }, T: { dues_S27: charge('Dues'), r: reversal('dues_S27') }, L: { pnmdues_S27: charge('PNM dues', 325) } });
  eq('nobody who has his dues already; dues that were reversed count as none', [listed(p, 'dues'), listed(p, 'pnmdues')], ['T', 'N']);
  eq('charged again after a reversal: a new key, because the old one is used up', [await press(p, 'dues', ['T']), charges(p).pop()], [['Charged 1.', 1], ['T', 'fee_dues_TIME', 'Dues', 250, '2027-02-20', 3, true]]);
  eq('and then nobody is left', listed(p, 'dues'), '');
  p = await open({ A: { ea: charge('Early Alumnus fee', 90) } });
  eq('an approved Early Alumnus pays his fee, not brother dues, but can go on a trip', [listed(p, 'dues'), await press(p, 'trip', ['A'], BEWE)], ['BT', ['Charged 1.', 1]]);

  // Dues
  p = await open(null, { duesDueDate: '2027-03-01' }); pick(p, 'trip'); tick(p, ['A', 'L']); p.$('fee-item').value = 'Left over'; p.$('fee-amount').value = '135'; p.$('fee-due').value = '2027-04-09'; p.$('fee-late').checked = false;
  pick(p, 'dues');
  eq('dues start from Chapter Settings and the term\'s due date; nothing is left of the trip', [p.hidden('fee-trip')].concat(form(p)), [true, '', 250, 3, '2027-03-01', true, '0 selected']);
  eq('brother dues go under the term\'s own key, so an Early Alumnus approval finds them', [await press(p, 'dues', ['A']), charges(p)], [['Charged 1.', 1], [['A', 'dues_S27', 'Dues', 250, '2027-03-01', 3, true]]]);
  eq('so do PNM dues; the amount can be changed', [await press(p, 'pnmdues', ['L'], { 'fee-amount': '300' }), charges(p).pop()], [['Charged 1.', 1], ['L', 'pnmdues_S27', 'PNM dues', 300, '2027-03-01', 3, true]]);
  pick(p, 'trip');
  eq('back to a trip: nothing left over from dues', form(p), ['', '', 0, '2027-02-20', true, '0 selected']);
  p = await open(null, { duesDueDate: '2027-02-01' }); pick(p, 'dues');
  eq('a due date that has passed is not used: today', p.$('fee-due').value, '2027-02-20');

  // Never twice, never a wrong message
  for (x of ['trip', 'dues']) {
    p = await open(); pick(p, x); if (x === 'trip') { p.$('fee-item').value = 'BEWE'; p.$('fee-amount').value = '135'; } tick(p, ['A']);
    p.world.stalled = function (kind) { return kind === 'update'; };
    await p.click('btn-charge-fee'); eq(x + ', slow connection: it says so and the button is locked', [p.text('fee-status'), p.$('btn-charge-fee').disabled], ['Saving…', true]);
    await p.click('btn-charge-fee'); p.world.resume(); await P.settle();
    eq(x + ', pressed again meanwhile: one charge, one question', [charges(p).length, p.asked.length, p.text('fee-status'), p.$('btn-charge-fee').disabled], [1, 1, 'Charged 1.', false]);
  }
  p = await open(); pick(p, 'dues'); tick(p, ['A', 'B']); p.world.put('ledger/S27/A/dues_S27', charge('Dues'));
  await p.click('btn-charge-fee'); await P.settle();
  eq('an old page, dues charged elsewhere meanwhile: nobody is charged and it says why', [charges(p).length, p.text('fee-status'), p.$('btn-charge-fee').disabled], [1, 'Nobody was charged. Someone may have been charged since this page opened: reload it and try again.', false]);
  p = await open(); pick(p, 'trip'); p.$('fee-item').value = 'BEWE'; p.$('fee-amount').value = '135'; tick(p, ['A']); p.world.fails = function (kind, path) { return kind === 'once' && path === 'directory'; };
  await p.click('btn-charge-fee'); await P.settle();
  eq('charged, but the page cannot load again: it says charged, and the button stays locked', [charges(p).length, p.text('fee-status'), p.$('btn-charge-fee').disabled], [1, 'Charged 1. Reload the page to see it.', true]);
  p = await open(); p.world.fails = function (kind, path) { return kind === 'once' && /^ledger/.test(path); }; await press(p, 'trip', ['A'], BEWE); p.world.fails = false;
  eq('the balances could not be read, so everybody looks uncharged: nobody can be charged', [await press(p, 'dues', ['A']), charges(p).length], [['The balances could not be loaded, so nobody is charged. Reload the page.', 0], 1]);
  p = await open(); p.answer = function () { return false; };
  eq('Cancel charges nobody', [await press(p, 'trip', ['A'], BEWE), p.$('btn-charge-fee').disabled], [['', 0], false]);
  p = await open(); p.world.fails = function (kind) { return kind === 'update'; }; await press(p, 'trip', ['A'], BEWE);
  eq('a refused write keeps what was typed', [p.$('fee-item').value, p.$('fee-amount').value, p.text('fee-count'), p.$('fee-status').className, p.$('btn-charge-fee').disabled], [' BEWE ', '135', '1 selected', 'status-line error', false]);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
