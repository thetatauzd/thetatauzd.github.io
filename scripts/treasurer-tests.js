/**
 * Charging on the Treasurer page (portal/treasurer.html), above all Charge people you pick, on the small test DOM and an in-memory database that
 * refuses to write a charge twice, as the live rules do: only trips and dues can be charged, dues only to who pays them and
 * has none yet, and nothing twice. Invented names. Never touches the live database. Usage: node scripts/treasurer-tests.js
 */
'use strict';
var P = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js');
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world(ledger, term) {
  return { settings: { currentTerm: 'S27', mode: { source: 'site' }, policy: { dues: { amount: 250, pnmAmount: 325, demeritsIfLate: 3 } } },
    terms: { S27: Object.assign({ label: 'Spring 2027', startDate: '2027-01-11', endDate: '2027-05-05', duesDueDate: '2027-03-01', status: 'active' }, term) },
    users: { T: { name: 'Tess Money', status: 'active', perms: { finance: true } } },
    directory: { T: { name: 'Tess Money', status: 'active' }, A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Sample', status: 'active' }, L: { name: 'Lou Pledge', status: 'pnm' },
      N: { name: 'Ned Newbro', status: 'active', pledgedIn: 'S27' }, O: { name: 'Olly Coop', status: 'coop' } },
    ledger: { S27: ledger || {} } };
}
function charge(item, amount) { return { type: 'charge', item: item, amount: amount || 250, date: '2027-02-01', createdBy: 'T', createdAt: 1 }; }
function reversal(key) { return { type: 'reversal', reverses: key, date: '2027-02-02', createdBy: 'T', createdAt: 2 }; }
/**
 * The page on February 20, 2027. The ledger rule is !data.exists(), for the whole update at once. db.dropped: the connection
 * drops before the next answer, so the write arrives, is sent again, and the page hears only that the copy was refused.
 */
function data(ledger, term) {
  var db = makeDb(world(ledger, term)), ref = db.ref, no = function () { throw new Error('PERMISSION_DENIED: Permission denied'); };
  db.ref = function (p) {
    var r = ref(p), up = r.update; if (p) return r;
    r.update = function (u) { if (Object.keys(u).some(function (k) { return /^ledger\//.test(k) && db.get(k); })) return Promise.resolve().then(no); var d = db.dropped; db.dropped = false; return d ? up(u).then(no) : up(u); };
    return r;
  };
  return db;
}
function show(db) { return P.open('treasurer', db, 'T').then(function (p) { p.world = db; return p; }); }
function open(ledger, term) { return show(data(ledger, term)); }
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
  for (x of ['National dues', 'DUES', 'Fall 2026 dues', 'Early Alumnus fee', 'early alum']) eq('"' + x + '" is not a trip', await press(p, 'trip', ['A'], { 'fee-item': x, 'fee-amount': '90' }), ['That is not a trip. This semester\'s dues are in the list, and approving an Early Alumnus charges his fee. For money from an earlier semester, use a name like "Fall 2026 balance" and untick Late fees apply.', 0]);
  for (x of ['National initiation fee', 'Initiation', 'PINNING', 'national fee', 'Rush shirt', 'T-Shirts']) eq('"' + x + '" is not a trip', await press(p, 'trip', ['L'], { 'fee-item': x, 'fee-amount': '90' }), ['That is not a trip. PNM dues already cover the pinning and initiation fees, and shirts stay in the Google Sheet.', 0]);
  for (x of ['Shopping trip', 'National Convention', 'Fall 2026 balance']) eq('"' + x + '" is fine', await press(p, 'trip', ['A'], { 'fee-item': x, 'fee-amount': '90' }), ['Charged 1.', 1]);

  // Who can be picked
  p = await open();
  eq('a trip: everyone', [listed(p, 'trip'), p.hidden('fee-all'), p.hidden('fee-who-hint')], ['ABLNOT', false, true]);
  eq('brother dues: not a pledge, a new brother in his pledge term or a co-op', [listed(p, 'dues'), p.hidden('fee-all'), p.hidden('fee-who-hint')], ['ABT', true, false]);
  eq('PNM dues: pledges, and a new brother in his pledge term', listed(p, 'pnmdues'), 'LN');
  p = await open({ A: { dues_S27: charge('Dues') }, B: { old: charge('Dues') }, T: { dues_S27: charge('Dues'), r: reversal('dues_S27') }, L: { pnmdues_S27: charge('PNM dues', 325) } });
  eq('nobody who has his dues already; dues that were reversed count as none', [listed(p, 'dues'), listed(p, 'pnmdues')], ['T', 'N']);
  eq('charged again after a reversal: the next key, because the old one is used up', [await press(p, 'dues', ['T']), charges(p).pop()], [['Charged 1.', 1], ['T', 'dues_S27_2', 'Dues', 250, '2027-03-01', 3, true]]);
  eq('and then nobody is left, and the list says so', [listed(p, 'dues'), p.text('fee-list')], ['', 'Nobody left to charge.']);
  p = await open({ A: { ea: charge('Early Alumnus fee', 90) } });
  eq('an approved Early Alumnus pays his fee, not brother dues, but can go on a trip', [listed(p, 'dues'), await press(p, 'trip', ['A'], BEWE)], ['BT', ['Charged 1.', 1]]);

  // Dues
  p = await open(); pick(p, 'trip'); tick(p, ['A', 'L']); p.$('fee-item').value = 'Left over'; p.$('fee-amount').value = '135'; p.$('fee-due').value = '2027-04-09'; p.$('fee-late').checked = false;
  pick(p, 'dues');
  eq('dues start from Chapter Settings and the term\'s due date; nothing is left of the trip', [p.hidden('fee-trip')].concat(form(p)), [true, '', 250, 3, '2027-03-01', true, '0 selected']);
  eq('brother dues go under the term\'s own key, so an Early Alumnus approval finds them', [await press(p, 'dues', ['A']), charges(p)], [['Charged 1.', 1], [['A', 'dues_S27', 'Dues', 250, '2027-03-01', 3, true]]]);
  eq('so do PNM dues; the amount can be changed', [await press(p, 'pnmdues', ['L'], { 'fee-amount': '300' }), charges(p).pop()], [['Charged 1.', 1], ['L', 'pnmdues_S27', 'PNM dues', 300, '2027-03-01', 3, true]]);
  pick(p, 'trip');
  eq('back to a trip: nothing left over from dues', form(p), ['', '', 0, '2027-02-20', true, '0 selected']);
  for (x of ['2027-02-01', null]) {
    p = await open(null, { duesDueDate: x });
    eq('the term\'s due date is ' + x + ': the Treasurer has to set one', [await press(p, 'dues', ['A']), p.$('fee-due').value], [['Set the due date first.', 0], '']);
    eq('and then it works', [await press(p, 'dues', ['A'], { 'fee-due': '2027-04-01' }), charges(p).pop()[4]], [['Charged 1.', 1], '2027-04-01']);
  }
  p = await open({ A: { dues_S27: charge('Dues') } }); p.$('fee-search').value = 'ann'; p.$('fee-search').fire('input'); x = p.all('#fee-list li').filter(function (li) { return !li.classList.contains('hidden'); }).length;
  pick(p, 'dues');
  eq('another kind empties the search box, so nobody is hidden', [x, p.$('fee-search').value, p.all('#fee-list li').map(function (li) { return li.classList.contains('hidden'); })], [1, '', [false, false]]);
  p.$('fee-search').value = 'zzz'; p.$('fee-search').fire('input');
  eq('a search that finds nobody says so', /Nobody matches\.$/.test(p.text('fee-list')), true);

  // Never twice, never a wrong message
  for (x of ['trip', 'dues']) {
    p = await open(); pick(p, x); if (x === 'trip') { p.$('fee-item').value = 'BEWE'; p.$('fee-amount').value = '135'; } tick(p, ['A']);
    p.world.stalled = function (kind) { return kind === 'update'; };
    await p.click('btn-charge-fee'); eq(x + ', slow connection: it says so and the button is locked', [p.text('fee-status'), p.$('btn-charge-fee').disabled], ['Saving…', true]);
    await p.click('btn-charge-fee'); p.world.resume(); await P.settle();
    eq(x + ', pressed again meanwhile: one charge, one question', [charges(p).length, p.asked.length, p.text('fee-status'), p.$('btn-charge-fee').disabled], [1, 1, 'Charged 1.', false]);
  }
  var old = 'Nobody was charged: someone had this charge already. The list is up to date now, so press the button again.', q;
  p = await open(); pick(p, 'dues'); tick(p, ['A', 'B']); p.world.put('ledger/S27/A/dues_S27', charge('Dues'));
  await p.click('btn-charge-fee'); await P.settle();
  eq('an old page, dues charged elsewhere meanwhile: nobody is charged and it says why', [charges(p).length, p.text('fee-status'), p.$('btn-charge-fee').disabled, p.text('fee-count')], [1, old, false, '1 selected']);
  await p.click('btn-charge-fee'); await P.settle();
  eq('pressed again: only the one who still owes them', [charges(p).map(function (c) { return c[0] + c[1]; }), p.text('fee-status')], [['Adues_S27', 'Bdues_S27'], 'Charged 1.']);
  p = await open({ A: { dues_S27: charge('Dues'), r: reversal('dues_S27') } }); q = await show(p.world); q.later(5000);
  eq('two pages open, dues charged again after a reversal: once', [await press(p, 'dues', ['A']), await press(q, 'dues', ['A'])], [['Charged 1.', 1], [old, 0]]);
  for (x of [['trip', BEWE], ['dues', {}]]) {
    p = await open(); p.world.dropped = true;
    eq(x[0] + ', the connection drops before the answer: it finds the charges and says so', [await press(p, x[0], ['A', 'B'], x[1]), form(p)[5], p.$('btn-charge-fee').disabled, Object.keys(p.world.get('changeLog/S27')).length], [['Charged 2.', 2], '0 selected', false, 1]);
    p.later(5000); await p.click('btn-charge-fee');
    eq(x[0] + ', pressed again: nobody is charged twice', charges(p).length, 2);
  }
  p = await open(); p.world.dropped = true; pick(p, 'trip'); p.$('fee-item').value = 'BEWE'; p.$('fee-amount').value = '135'; tick(p, ['A']); p.world.fails = function (kind, path) { return kind === 'once' && /^ledger/.test(path); };
  await p.click('btn-charge-fee'); await P.settle();
  eq('no answer and the balances cannot be read either: it does not guess, and nothing can be charged', [p.text('fee-status'), ['fee', 'dues', 'pnm'].map(function (b) { return p.$('btn-charge-' + b).disabled; })], ['It is not clear whether anyone was charged. Reload the page and look at Balances before you try again.', [true, true, true]]);

  // The two buttons for everyone
  p = await open(); p.world.put('ledger/S27/A/dues_S27', charge('Dues')); await p.click('btn-charge-dues'); await P.settle();
  eq('Charge dues on an old page: it says why, with new balances', [charges(p).length, p.text('tr-status')], [1, old]);
  await p.click('btn-charge-dues'); await P.settle();
  eq('pressed again: everyone else is charged', [charges(p).length, p.text('tr-status')], [3, 'Charged 2.']);
  p = await open(); p.world.dropped = true; await p.click('btn-charge-dues'); await P.settle();
  eq('Charge dues, the connection drops before the answer', [charges(p).length, p.text('tr-status')], [3, 'Charged 3.']);
  p = await open(); p.world.stalled = function (kind) { return kind === 'update'; }; await p.click('btn-charge-dues'); x = p.text('tr-status'); await p.click('btn-charge-dues'); p.world.resume(); await P.settle();
  eq('Charge dues pressed twice on a slow connection', [x, p.asked.length, charges(p).length, p.text('tr-status'), p.$('btn-charge-dues').disabled], ['Saving…', 1, 3, 'Charged 3.', false]);
  p = await open(); await p.click('btn-charge-pnm'); await P.settle();
  eq('Charge PNM dues points out a new brother who was never charged them', [charges(p).map(function (c) { return c[0] + c[1]; }), p.text('tr-status')], [['Lpnmdues_S27'], 'Charged 1. 1 new brother has no PNM dues. If they owe them, use Charge people you pick.']);
  await p.click('btn-charge-pnm');
  eq('also when every pledge is charged', p.text('tr-status'), '1 already has a dues charge. 1 new brother has no PNM dues. If they owe them, use Charge people you pick.');
  await press(p, 'pnmdues', ['N']); await p.click('btn-charge-pnm');
  eq('and not once he is charged', p.text('tr-status'), 'Everyone eligible is already charged (1 has a dues charge already).');

  // A due date that has passed: a week of late fees for everybody at once.
  p = await open(null, { duesDueDate: '2027-01-25' });
  eq('the semester\'s due date has passed: it is not filled in', p.$('tr-due').value, '');
  for (x of ['dues', 'pnm']) { p.$('tr-due').value = '2027-02-19'; await p.click('btn-charge-' + x); eq('Charge ' + x + ' with a day that has passed: refused, nobody asked', [p.text('tr-status'), p.asked, charges(p)], ['Feb 19, 2027 has passed. Pick a later day, so that nobody owes late fees at once.', [], []]); }
  p.$('tr-due').value = '2027-02-20'; await p.click('btn-charge-dues'); await P.settle(); eq('today is a day that can be meant', p.text('tr-status'), 'Charged 3.');
  p = await open(); eq('a due date still to come is filled in', p.$('tr-due').value, '2027-03-01');

  // Still a pledge from last semester: they paid PNM dues then (the checklist: "No PNM dues again").
  x = data(); x.put('terms/F26', { label: 'Fall 2026', status: 'closed', closedAt: '2027-01-08T15:00:00.000Z', pnmSaved: true, pnm: { L: true, B: true } }); x.put('directory/K', { name: 'Kit Newest', status: 'pnm' }); p = await show(x);
  await p.click('btn-charge-pnm'); await P.settle();
  eq('Charge PNM dues leaves out a pledge of last semester, by name, in the question and afterwards', [charges(p).map(function (c) { return c[0] + c[1]; }), p.asked, p.text('tr-status')],
    [['Kpnmdues_S27'], ['Charge $325 to 1 PNM, due Mar 1, 2027?\nSkipped, a pledge in Fall 2026 already: Lou Pledge.'], 'Charged 1. 1 new brother has no PNM dues. If they owe them, use Charge people you pick. Not charged, a pledge in Fall 2026 already: Lou Pledge. If they still owe PNM dues, use Charge people you pick.']);
  await p.click('btn-charge-pnm'); eq('... pressed again: nobody left, and it still says who was left out', [p.asked.length, /^1 already has a dues charge\..* Not charged, a pledge in Fall 2026 already: Lou Pledge\./.test(p.text('tr-status'))], [1, true]);
  eq('... who can still be charged one by one', [await press(p, 'pnmdues', ['L']), charges(p).length], [['Charged 1.', 1], 2]);
  x = data(); x.put('terms/F26', { label: 'Fall 2026', status: 'closed', closedAt: '2027-01-08T15:00:00.000Z', pnmSaved: true, pnm: { B: true } }); p = await show(x); await p.click('btn-charge-dues'); await P.settle();
  eq('Charge dues reaches a brother who was a pledge last semester (initiated late): brother dues now', [charges(p).some(function (c) { return c[0] + c[1] === 'Bdues_S27'; }), p.text('tr-status')], [true, 'Charged 3.']);
  x = data(); x.fails = function (kind, path) { return kind === 'once' && path === 'terms/F26'; }; p = await show(x); await p.click('btn-charge-pnm'); await P.settle();
  eq('last semester cannot be read: the page still opens and charges', p.text('tr-status').slice(0, 10), 'Charged 1.');

  p = await open(); pick(p, 'trip'); p.$('fee-item').value = 'BEWE'; p.$('fee-amount').value = '135'; tick(p, ['A']); p.world.fails = function (kind, path) { return kind === 'once' && path === 'directory'; };
  await p.click('btn-charge-fee'); await P.settle();
  eq('charged, but the page cannot load again: it says charged, and the button stays locked', [charges(p).length, p.text('fee-status'), p.$('btn-charge-fee').disabled], [1, 'Charged 1. Reload the page to see it.', true]);
  p = await open(); p.world.fails = function (kind, path) { return kind === 'once' && /^ledger/.test(path); }; await press(p, 'trip', ['A'], BEWE); p.world.fails = false;
  eq('charged, but the balances could not be read: it says so, and nothing more can be charged', [await press(p, 'dues', ['A']), charges(p).length, p.$('btn-charge-dues').disabled], [['Charged 1. Reload the page to see it.', 0], 1, true]);
  x = data(); x.fails = function (kind, path) { return kind === 'once' && /^ledger/.test(path); }; p = await show(x); await p.click('btn-charge-dues');
  eq('the balances could not be read when the page opened, so everybody looks uncharged: nobody can be charged', [await press(p, 'dues', ['A']), p.text('tr-status'), p.asked], [['The balances could not be loaded, so nobody is charged. Reload the page.', 0], 'The balances could not be loaded, so nobody is charged. Reload the page.', []]);
  p = await open(); p.answer = function () { return false; };
  eq('Cancel charges nobody', [await press(p, 'trip', ['A'], BEWE), p.$('btn-charge-fee').disabled], [['', 0], false]);
  p = await open(); p.world.fails = function (kind) { return kind === 'update'; }; await press(p, 'trip', ['A'], BEWE);
  eq('a refused write keeps what was typed', [p.$('fee-item').value, p.$('fee-amount').value, p.text('fee-count'), p.$('fee-status').className, p.$('btn-charge-fee').disabled], [' BEWE ', '135', '1 selected', 'status-line error', false]);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
