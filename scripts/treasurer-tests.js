/**
 * Charge people you pick on the Treasurer page (portal/treasurer.html), on the small test DOM and an in-memory database: only
 * trips and dues can be charged, dues take their amount from Chapter Settings, and nobody gets dues twice.
 * Invented names. Never touches the live database. Usage: node scripts/treasurer-tests.js
 */
'use strict';
var P = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js');
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world(ledger, extra) {
  return Object.assign({ settings: { currentTerm: 'S27', mode: { source: 'site' }, policy: { dues: { amount: 250, pnmAmount: 325, demeritsIfLate: 3 } } },
    terms: { S27: { label: 'Spring 2027', startDate: '2027-01-11', endDate: '2027-05-05', status: 'active' } },
    users: { T: { name: 'Tess Money', status: 'active', perms: { finance: true } } },
    directory: { T: { name: 'Tess Money', status: 'active' }, A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Sample', status: 'active' }, L: { name: 'Lou Pledge', status: 'pnm' } },
    ledger: { S27: ledger || {} } }, extra);
}
function charge(item, more) { return Object.assign({ type: 'charge', item: item, amount: 250, date: '2027-02-01', createdBy: 'T', createdAt: 1 }, more); }
function open(ledger, extra) { var db = makeDb(world(ledger, extra)); return P.open('treasurer', db, 'T').then(function (p) { p.db0 = db; return p; }); }
/** Pick a kind, fill what is given, tick the people, press the button. Returns [status, what each new charge says]. */
async function press(p, kind, who, o) {
  o = o || {};
  p.$('fee-kind').value = kind; p.$('fee-kind').fire('change');
  Object.keys(o).forEach(function (id) { p.$(id).value = o[id]; });
  p.all('.fee-cb').forEach(function (cb) { cb.checked = who.indexOf(cb.getAttribute('data-uid')) !== -1; cb.fire('change'); });
  var before = JSON.stringify(p.db0.get('ledger/S27') || {}); before = JSON.parse(before);
  await p.click('btn-charge-fee'); await P.settle();
  var now = p.db0.get('ledger/S27') || {}, out = [];
  Object.keys(now).sort().forEach(function (u) { Object.keys(now[u]).forEach(function (k) { if (!before[u] || !before[u][k]) out.push([u, now[u][k].item, now[u][k].amount, now[u][k].demeritsIfLate]); }); });
  return [p.text('fee-status'), out];
}

(async function () {
  var p = await open();
  eq('the list: a trip or dues, no pinning or initiation fee (PNM dues cover them)', p.all('#fee-kind option').map(function (o) { return o.getAttribute('value'); }), ['trip', 'dues', 'pnmdues']);
  eq('it starts on a trip, with a name to type and no amount', [p.$('fee-kind').value, p.hidden('fee-trip'), p.$('fee-amount').value], ['trip', false, '']);
  eq('a trip has its own name and price', await press(p, 'trip', ['A', 'B'], { 'fee-item': ' BEWE ', 'fee-amount': '135' }), ['Charged 2.', [['A', 'BEWE', 135, 0], ['B', 'BEWE', 135, 0]]]);
  eq('after a charge the form is empty again', [p.$('fee-item').value, p.$('fee-amount').value, p.text('fee-count')], ['', '', '0 selected']);
  eq('a trip needs a name', await press(p, 'trip', ['A'], { 'fee-amount': '135' }), ['Name the trip.', []]);
  eq('a trip needs a price', await press(p, 'trip', ['A'], { 'fee-item': 'BEWE' }), ['Enter the amount.', []]);
  eq('a trip needs people', await press(p, 'trip', [], { 'fee-item': 'BEWE', 'fee-amount': '135' }), ['Pick who to charge.', []]);
  var no = 'That is not a trip. Dues are in the list, and approving an Early Alumnus charges the fee.';
  for (var bad of ['National dues', 'DUES', 'Early Alumnus fee', 'early alum']) eq('"' + bad + '" is not a trip', await press(p, 'trip', ['A'], { 'fee-item': bad, 'fee-amount': '90' }), [no, []]);

  p.$('fee-kind').value = 'trip'; p.$('fee-kind').fire('change'); p.$('fee-item').value = 'Left over'; p.$('fee-amount').value = '135'; p.$('fee-kind').value = 'pnmdues'; p.$('fee-kind').fire('change');
  eq('dues take their amount from Chapter Settings, and a trip name left behind is gone', [p.hidden('fee-trip'), p.$('fee-item').value, p.$('fee-amount').value, p.$('fee-demerits').value], [true, '', 325, 3]);
  p.$('fee-kind').value = 'trip'; p.$('fee-kind').fire('change');
  eq('back to a trip: no amount and no demerits left over from dues', [p.hidden('fee-trip'), p.$('fee-amount').value, p.$('fee-demerits').value], [false, '', 0]);

  eq('PNM dues for one pledge', await press(p, 'pnmdues', ['L']), ['Charged 1.', [['L', 'PNM dues', 325, 3]]]);
  eq('the amount can be changed', await press(await open(), 'pnmdues', ['L'], { 'fee-amount': '300' }), ['Charged 1.', [['L', 'PNM dues', 300, 3]]]);
  eq('and not twice', await press(p, 'pnmdues', ['L']), ['Already charged dues or the Early Alumnus fee this term: Lou Pledge. Untick them first.', []]);

  p = await open({ A: { dues_S27: charge('Dues') }, B: { dues_S27: charge('Dues'), r: { type: 'reversal', reverses: 'dues_S27', date: '2027-02-02', createdBy: 'T', createdAt: 2 } } });
  eq('dues for someone who has them: nobody is charged', await press(p, 'dues', ['A', 'B']), ['Already charged dues or the Early Alumnus fee this term: Ann Example. Untick them first.', []]);
  eq('dues that were reversed can be charged again, with their late demerits', await press(p, 'dues', ['B']), ['Charged 1.', [['B', 'Dues', 250, 3]]]);
  p = await open({ A: { ea: charge('Early Alumnus fee', { amount: 90 }) } });
  eq('an approved Early Alumnus is not charged brother dues', await press(p, 'dues', ['A']), ['Already charged dues or the Early Alumnus fee this term: Ann Example. Untick them first.', []]);
  eq('but can go on a trip', await press(p, 'trip', ['A'], { 'fee-item': 'BEWE', 'fee-amount': '135' }), ['Charged 1.', [['A', 'BEWE', 135, 0]]]);

  p = await open(); p.answer = function () { return false; };
  eq('Cancel charges nobody', await press(p, 'trip', ['A'], { 'fee-item': 'BEWE', 'fee-amount': '135' }), ['', []]);
  p = await open(); p.db0.fails = function (kind) { return kind === 'update'; };
  await press(p, 'trip', ['A'], { 'fee-item': 'BEWE', 'fee-amount': '135' });
  eq('a refused write keeps what was typed', [p.$('fee-item').value, p.$('fee-amount').value, p.text('fee-count'), p.$('fee-status').className], ['BEWE', '135', '1 selected', 'status-line error']);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
