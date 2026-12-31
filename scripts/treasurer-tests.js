/**
 * Charging on the Treasurer page (portal/treasurer.html), above all Charge people you pick, on the small test DOM and an in-memory database that
 * refuses to write a charge twice, as the live rules do: only trips and dues can be charged, dues only to who pays them and
 * has none yet, and nothing twice. Then the balances: the day a payment came in, payment plans, waivers, and a buy-out for
 * somebody without a charge. Invented names. Never touches the live database. Usage: node scripts/treasurer-tests.js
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
/** Dues of $250 that were due February 1: on February 20 that is a $20 late fee ($5, $5, $10). */
function late(more) { return { A: Object.assign({ d: { type: 'charge', item: 'Dues', amount: 250, date: '2027-01-12', dueDate: '2027-02-01', accruesLate: true, demeritsIfLate: 3, createdBy: 'T', createdAt: 1 } }, more) }; }
function entry(type, date, more) { return Object.assign({ type: type, chargeId: 'd', date: date, createdBy: 'T', createdAt: 2 }, more); }
function row(p, uid) { return p.all('.bal-row').filter(function (d) { return d.getAttribute('data-uid') === uid; })[0]; }
function box(p, cls) { return row(p, 'A').querySelector('.' + cls); }
function type(p, cls, v) { var el = box(p, cls); el.value = v; el.fire('input'); el.fire('change'); }
function owes(p) { return box(p, 'pay-amt').getAttribute('placeholder'); }
/** Fill boxes of Ann's charge, press a button of it (act: payment, plan or waiver): what the page said, and what is new in her ledger. */
async function act(p, a, fill) {
  Object.keys(fill || {}).forEach(function (cls) { type(p, cls, fill[cls]); }); p.alert = '';
  var was = p.world.get('ledger/S27/A'), b = row(p, 'A').querySelectorAll('.act').filter(function (x) { return x.getAttribute('data-a') === a; })[0];
  await p.click(b); await P.settle();
  var now = p.world.get('ledger/S27/A'), added = Object.keys(now).filter(function (k) { return !was[k]; }).map(function (k) { var e = now[k]; return [e.type, e.amount === undefined ? e.planDueDate : e.amount, e.date]; });
  return [p.alert].concat(added);
}
/** Ann's row: the balance, how the charge stands, the late fee and the note about money paid too much. */
function stands(p) { var r = row(p, 'A'), t = function (sel) { var el = r.querySelector(sel); return el ? el.textContent : ''; }; return [t('.bal-row-total'), t('.charge-head .chip'), t('.charge-late'), t('.rd--warn')]; }
function shown(p) { return row(p, 'A').querySelectorAll('.pay-more').filter(function (f) { return !f.classList.contains('hidden'); }).map(function (f) { return f.getAttribute('data-form'); }).join(); }
function openRow(p, uid) { row(p, uid).open = true; row(p, uid).fire('toggle'); }
function rows(p) { return p.all('.bal-row').map(function (d) { return d.getAttribute('data-uid') + (d.open ? ' open' : ''); }); }
function find(p, text) { p.$('bal-search').value = text; p.$('bal-search').fire('input'); }
function toggle(p, form) { return p.click(row(p, 'A').querySelectorAll('.pay-toggle').filter(function (b) { return b.getAttribute('data-form') === form; })[0]); }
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
  for (x of ['National dues', 'DUES', 'Fall 2026 dues', 'Early Alumnus fee', 'early alum']) eq('"' + x + '" is not a trip', await press(p, 'trip', ['A'], { 'fee-item': x, 'fee-amount': '90' }), ['That is not a trip. This semester\'s dues are in the list, and approving an Early Alumnus charges the fee. For money from an earlier semester, use a name like "Fall 2026 balance" and untick Late fees apply.', 0]);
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

  // The semester's dues day is the brothers' day
  p = await open(); p.$('tr-due').value = '2027-03-15'; await p.click('btn-charge-pnm'); await P.settle();
  eq('Charge PNM dues: their day is on the charge, and the semester keeps the day of the brothers', [charges(p)[0][4], p.world.get('terms/S27/duesDueDate')], ['2027-03-15', '2027-03-01']);
  p.$('tr-due').value = '2027-03-10'; await p.click('btn-charge-dues'); await P.settle();
  eq('... which Charge dues does set', p.world.get('terms/S27/duesDueDate'), '2027-03-10');

  // Right after Start: it charges no dues and sets no day for them, so Charge dues does both
  p = await open(null, { duesDueDate: null }); await p.click('btn-charge-dues');
  eq('after Start: no day is filled in, nobody is charged yet, and Charge dues asks for the day', [p.$('tr-due').value, p.hidden('tr-dues-charged-row'), p.text('tr-status'), charges(p)], ['', true, 'Set the due date first.', []]);
  p.$('tr-due').value = '2027-03-10'; await p.click('btn-charge-dues'); await P.settle();
  eq('... then everyone who pays is charged, and the semester has the day', [charges(p).map(function (c) { return c[0] + c[1] + ' ' + c[4]; }), p.world.get('terms/S27/duesDueDate'), typeof p.world.get('terms/S27/duesChargedAt')],
    [['Adues_S27 2027-03-10', 'Bdues_S27 2027-03-10', 'Tdues_S27 2027-03-10'], '2027-03-10', 'string']);

  // ── Balances: the day a payment came in ──
  p = await open(late());
  eq('Paid on starts as today, and an empty amount is all that is owed today', [box(p, 'pay-date').value, owes(p), stands(p)], ['2027-02-20', '270', ['$270', 'late', '+$20 late fee', '']]);
  eq('... which is what it records', [await act(p, 'payment'), stands(p)], [['', ['payment', 270, '2027-02-20']], ['$0', 'paid', '+$20 late fee', '']]);
  p = await open(late()); type(p, 'pay-date', '2027-01-31');
  eq('paid before the due day, recorded late: the empty amount shows what was owed that day', owes(p), '250');
  eq('... it records just that, with that day, and there is no late fee', [await act(p, 'payment'), stands(p)], [['', ['payment', 250, '2027-01-31']], ['$0', 'paid', '', '']]);
  x = p.world.get('ledger/S27/A'); x = x[Object.keys(x).filter(function (k) { return k !== 'd'; })[0]];
  eq('... when it was typed stays on it, and the log says the day', [/^2027-02-20T/.test(x.createdAt), Object.values(p.world.get('changeLog/S27'))[0].detail], [true, 'Payment $250 from Ann Example, paid Jan 31, 2027']);
  p = await open(late()); eq('the same with the amount typed', [await act(p, 'payment', { 'pay-date': '2027-01-31', 'pay-amt': '250' }), stands(p)], [['', ['payment', 250, '2027-01-31']], ['$0', 'paid', '', '']]);
  p = await open(late()); type(p, 'pay-date', '2027-02-05'); eq('paid four days late: the late fee of that day', [owes(p), await act(p, 'payment'), stands(p)], ['255', ['', ['payment', 255, '2027-02-05']], ['$0', 'paid', '+$5 late fee', '']]);
  p = await open(late());
  for (x of [['', 'Pick the day they paid under Paid on.'], ['2027-02-30', 'Pick the day they paid under Paid on.'], ['2027-02-21', 'Feb 21, 2027 has not come yet. Pick the day they paid.'], ['2027-01-10', 'Jan 10, 2027 is before this semester. For money that came earlier, pick Jan 11, 2027.']])
    eq('Paid on "' + x[0] + '": refused, and no amount is shown for it', [await act(p, 'payment', { 'pay-date': x[0] }), owes(p)], [[x[1]], '']);
  eq('the first day of the semester is fine', await act(p, 'payment', { 'pay-date': '2027-01-11' }), ['', ['payment', 250, '2027-01-11']]);
  p = await open(late({ d: Object.assign(late().A.d, { dueDate: '2027-02-28' }) }), { startDate: '2027-02-25' }); eq('started, but its first day is still to come: today can be picked, yesterday not', [await act(p, 'payment', { 'pay-date': '2027-02-19' }), await act(p, 'payment', { 'pay-date': '2027-02-20' })], [['Feb 19, 2027 is before this semester. For money that came earlier, pick Feb 20, 2027.'], ['', ['payment', 250, '2027-02-20']]]);
  // The dues can be due before the first day of the semester
  p = await open(late(), { startDate: '2027-02-05' }); eq('dues that were due before the first day: their due day can be picked, so who paid on time owes no late fee', [await act(p, 'payment', { 'pay-date': '2027-01-31' }), await act(p, 'payment', { 'pay-date': '2027-02-01' }), stands(p)], [['Jan 31, 2027 is before this semester. For money that came earlier, pick Feb 1, 2027.'], ['', ['payment', 250, '2027-02-01']], ['$0', 'paid', '', '']]);
  p = await open({ A: { d: Object.assign(charge('BEWE', 135), { dueDate: null }) } }, { startDate: '2027-02-05' }); eq('... a charge without a due day: from the first day', await act(p, 'payment', { 'pay-date': '2027-02-04' }), ['Feb 4, 2027 is before this semester. For money that came earlier, pick Feb 5, 2027.']);

  // ledgerSummary takes off later payments too, so with one there is no "owed on that day" to fill in
  p = await open(late({ p: entry('payment', '2027-02-15', { amount: 100 }) })); type(p, 'pay-date', '2027-01-31');
  eq('a payment after that day: an empty amount is not guessed', [owes(p), await act(p, 'payment')], ['', ['This charge has a payment or waiver after Jan 31, 2027, so an empty amount is not clear. Type what they paid.']]);
  eq('... a typed one is taken; the dues were complete on February 15, so the late fee of that day is left', [await act(p, 'payment', { 'pay-amt': '150' }), stands(p)], [['', ['payment', 150, '2027-01-31']], ['$10', 'late fee owed', '+$10 late fee', '']]);
  p = await open(late({ p: entry('payment', '2027-02-15', { amount: 100 }), r: reversal('p') })); type(p, 'pay-date', '2027-01-31'); eq('one that was reversed does not count', owes(p), '250');
  p = await open(late({ p: entry('plan', '2027-02-15', { planDueDate: '2027-03-20' }) })); type(p, 'pay-date', '2027-01-31'); eq('neither does a payment plan', owes(p), '250');
  p = await open(late()); await act(p, 'payment', { 'pay-amt': '100.005' }); eq('an amount is whole cents', stands(p)[0], '$169.99');
  for (x of ['0', '-5', '0.001']) eq('a payment of ' + x + ' is refused', await act(p, 'payment', { 'pay-amt': x }), [x === '0.001' ? 'Enter an amount of at least $0.01.' : 'Enter an amount above $0.']);

  // ── Payment plan ──
  p = await open(late()); eq('both forms start closed', shown(p), '');
  await toggle(p, 'plan'); x = shown(p); await toggle(p, 'waiver'); eq('one is open at a time', [x, shown(p)], ['plan', 'waiver']);
  await toggle(p, 'waiver'); x = shown(p); await toggle(p, 'plan'); await p.click(row(p, 'A').querySelectorAll('.pay-close')[0]); eq('the same button closes it, and so does Close', [x, shown(p)], ['', '']);
  await toggle(p, 'plan');
  for (x of [['', 'Pick the last day to pay.'], ['2027-02-30', 'Pick the last day to pay.'], ['2027-02-20', 'Pick a day after today.'], ['2026-03-20', 'Pick a day after today.']]) eq('a plan until "' + x[0] + '" is refused', await act(p, 'plan', { 'plan-due': x[0] }), [x[1]]);
  eq('a plan until a later day is saved, and its form is closed and empty again', [await act(p, 'plan', { 'plan-due': '2027-03-20' }), stands(p).slice(0, 2), shown(p), box(p, 'plan-due').value], [['', ['plan', '2027-03-20', '2027-02-20']], ['$270', 'plan'], '', '']);
  eq('a second plan says what it does', [/This replaces the plan they have now/.test(row(p, 'A').textContent), /This replaces/.test(row(await open(late()), 'A').textContent)], [true, false]);
  p = await open(late({ p: entry('plan', '2027-02-02', { planDueDate: '2027-02-20' }) }));
  eq('the last day of a plan still counts: no late fee is recorded that is not owed', [stands(p).slice(0, 3), await act(p, 'payment'), stands(p)], [['$250', 'plan', ''], ['', ['payment', 250, '2027-02-20']], ['$0', 'paid', '', '']]);
  for (x of [['2027-02-20', '$250', null], ['2027-02-21', '$270', 'Bad standing · buy-out $50 resets 11 demerits to 0']]) {
    q = data(late({ p: entry('plan', '2027-02-02', { planDueDate: '2027-02-20' }) })); q.put('adjustments/S27/A/a', { points: 8, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 });
    p = await P.open('treasurer', q, 'T', { now: x[0] + 'T15:00:00Z' }); q = row(p, 'A').querySelector('.charge-bad');
    eq('a plan until February 20, on ' + x[0] + ': the demerits for paying late wait as long as the late fee does', [stands(p)[0], q && q.textContent], [x[1], x[2]]);
  }

  // ── Waive ──
  p = await open(late()); await toggle(p, 'waiver');
  eq('the waiver form says what is owed and how much of it is late fee', /They owe \$270 on this charge, \$20 of it late fee\./.test(row(p, 'A').textContent), true);
  for (x of [['0', 'Enter an amount above $0.'], ['-5', 'Enter an amount above $0.'], ['270.01', 'They owe $270 on this charge. Enter that or less.'], ['20', 'A reason is required.']]) eq('waive ' + x[0] + (x[0] === '20' ? ' without a reason' : '') + ': refused', await act(p, 'waiver', { 'waive-amt': x[0], 'waive-why': x[0] === '20' ? ' ' : 'Late invoice' }), [x[1]]);
  type(p, 'waive-amt', ''); box(p, 'waive-amt').validity.badInput = true; eq('junk is not an empty amount', await act(p, 'waiver'), ['Enter an amount above $0.']); box(p, 'waive-amt').validity.badInput = false;
  eq('only the late fee is waived: the dues are still owed', [await act(p, 'waiver', { 'waive-amt': '20', 'waive-why': 'Late invoice' }), stands(p).slice(0, 2), shown(p)], [['', ['waiver', 20, '2027-02-20']], ['$250', 'late'], '']);
  eq('... the form then says so', /They owe \$250 on this charge\. \$20 is waived already\./.test(row(p, 'A').textContent), true);
  eq('... and the plain dues settle it: nothing owed, nothing paid too much', [await act(p, 'payment', { 'pay-amt': '250' }), stands(p)], [['', ['payment', 250, '2027-02-20']], ['$0', 'paid', '+$20 late fee', '']]);
  p = await open(late()); eq('an empty amount waives all of it, as "the rest"', [await act(p, 'waiver', { 'waive-why': 'Hardship' }), stands(p).slice(0, 2)], [['', ['waiver', 0, '2027-02-20']], ['$0', 'waived']]);
  p = await open(late()); eq('so does the whole amount typed', await act(p, 'waiver', { 'waive-amt': '270', 'waive-why': 'Hardship' }), ['', ['waiver', 0, '2027-02-20']]);
  p = await open(late({ p: entry('payment', '2027-02-20', { amount: 250 }) })); eq('only the late fee is left: the form says so', /They owe \$20 on this charge, all of it late fee\./.test(row(p, 'A').textContent), true);
  p = await open(late({ w: entry('waiver', '2027-02-20', { amount: 20, note: 'x' }) })); await act(p, 'payment', { 'pay-date': '2027-01-31', 'pay-amt': '250' });
  eq('a waived late fee that turns out not to be owed: the note says to take the waiver back, not to refund', [stands(p)[0], /Overpaid \$20\..*Then reverse the waiver instead\./.test(stands(p)[3])], ['$0', true]);

  // ── Drawing the list again keeps what is open and typed; a press is recorded once ──
  p = await open(late()); openRow(p, 'A'); await toggle(p, 'waiver'); type(p, 'waive-amt', '20'); type(p, 'waive-why', 'Late invoice'); type(p, 'pay-date', '2027-02-05');
  find(p, 'ben'); find(p, '');
  eq('searched for somebody else and back: the row, the form and what was typed are still there', [row(p, 'A').open, shown(p), box(p, 'waive-amt').value, box(p, 'waive-why').value, box(p, 'pay-date').value, owes(p)], [true, 'waiver', '20', 'Late invoice', '2027-02-05', '255']);
  type(p, 'pay-amt', '250'); await act(p, 'waiver'); eq('a saved waiver empties its own form only, and the row stays open', [row(p, 'A').open, shown(p), box(p, 'waive-amt').value, box(p, 'waive-why').value, box(p, 'pay-amt').value], [true, '', '', '', '250']);
  for (x of [['payment', { 'pay-amt': '100' }, 'pay-amt', '100'], ['plan', { 'plan-due': '2027-03-20' }, 'plan-due', '2027-03-20'], ['waiver', { 'waive-amt': '20', 'waive-why': 'Late invoice' }, 'waive-why', 'Late invoice']]) {
    p = await open(late()); p.world.put('settings/currentTerm', 'F27'); eq(x[0] + ', open over Start: nothing is written, and what was typed is still in its box', [await act(p, x[0], x[1]), box(p, x[2]).value], [['Fall 2027 has started. Reload this page, then send it again.'], x[3]]);
    p = await open(late()); p.world.stalled = function (kind) { return kind === 'set'; }; await act(p, x[0], x[1]); q = row(p, 'A').querySelectorAll('.act').every(function (b) { return b.disabled; });
    await act(p, x[0]); p.world.resume(); await P.settle(); eq(x[0] + ', pressed twice on a slow connection: locked, and recorded once', [q, Object.keys(p.world.get('ledger/S27/A')).length], [true, 2]);
  }
  // The list is sorted by what is owed: who has paid moves down, and the next person comes up to the same place.
  p = await open(Object.assign(late(), { B: late().A })); openRow(p, 'A'); openRow(p, 'B'); find(p, 'x'); find(p, ''); eq('two rows are open: the search box keeps both', rows(p), ['A open', 'B open']);
  await act(p, 'payment'); eq('... after a payment only the row it was for is open', rows(p), ['B', 'A open']);

  // ── Saved, but the balances cannot be read again: it is not entered twice ──
  var SAVED = 'This is saved. The balances could not be loaded again, so reload the page to see it. Do not enter it a second time.';
  function no(kinds, path) { return function (k, at) { return kinds.indexOf(k) !== -1 && at.indexOf(path) === 0; }; }
  function locked(p, uid) { return row(p, uid).querySelectorAll('.act, .rev-btn, .rev-charge-btn').map(function (b) { return b.disabled; }).filter(function (d, i, all) { return all.indexOf(d) === i; }); }
  for (x of [['payment', [['payment', 270, '2027-02-20']], '$0'], ['buyout', [['charge', 75, '2027-02-20'], ['payment', 75, '2027-02-20']], '$270']]) {
    q = data(Object.assign(late(), { B: late().A })); q.put('adjustments/S27/A/a', { points: 12, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 }); p = await show(q); q.fails = no(['once'], 'directory');
    eq(x[0] + ' saved, the list not read again: the page says both', await act(p, x[0]), [SAVED].concat(x[1]));
    eq('... that row is locked, the others are not', [locked(p, 'A'), locked(p, 'B')], [[true], [false]]);
    find(p, 'ann'); eq('... also when the list is drawn again, and a second press records nothing', [locked(p, 'A'), await act(p, x[0])], [[true], ['']]);
    find(p, ''); q.fails = false; await p.click(row(p, 'B').querySelector('.pay-record')); await P.settle(); eq('... it is free again once the balances are read', [locked(p, 'A'), stands(p)[0]], [[false], x[2]]);
  }
  p = await open(late()); p.world.fails = no(['once'], 'ledger/'); eq('only the ledger is not read again: the same message', await act(p, 'payment'), [SAVED, ['payment', 270, '2027-02-20']]);
  p = await open(late()); p.world.fails = no(['set'], 'ledger/'); eq('a payment that was refused: nothing is there, and the button works', [await act(p, 'payment', { 'pay-amt': '100' }), locked(p, 'A')], [['PERMISSION_DENIED: Permission denied'], [false]]);
  p.world.fails = false; eq('... so the next press records it', await act(p, 'payment'), ['', ['payment', 100, '2027-02-20']]);

  // ── The connection drops after the entry arrived: it is not entered twice ──
  function line(p) { var s = row(p, 'A').querySelector('.bal-row-body').querySelector('.status-line'); return s ? s.textContent : ''; }
  function lost(kind, at) { return at.indexOf('ledger/') === 0; }
  for (x of [['payment', { 'pay-amt': '100' }, ['payment', 100, '2027-02-20'], 'Payment of $100 saved.', '$170'], ['waiver', { 'waive-amt': '20', 'waive-why': 'Late invoice' }, ['waiver', 20, '2027-02-20'], 'Waiver saved.', '$250'],
    ['plan', { 'plan-due': '2027-03-20' }, ['plan', '2027-03-20', '2027-02-20'], 'Payment plan saved.', '$270']]) {
    p = await open(late()); openRow(p, 'A'); p.world.loseAnswer = lost;
    eq(x[0] + ' whose answer was lost: found in the ledger, so it counts as saved', [await act(p, x[0], x[1]), line(p), stands(p)[0], locked(p, 'A'), row(p, 'A').open], [['', x[2]], x[3], x[4], [false], true]);
    eq('... its form is empty again, and it is in the change log once', [box(p, Object.keys(x[1])[0]).value, Object.keys(p.world.get('changeLog/S27')).length], ['', 1]);
  }
  q = data(late()); q.put('adjustments/S27/A/a', { points: 12, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 }); p = await show(q); p.world.dropped = true; await act(p, 'buyout');
  eq('the same for a buy-out: paid once, the demerits taken off once, and no button for a second one', [Object.values(q.get('ledger/S27/A')).filter(function (e) { return e.method === 'buyout'; }).length, Object.values(q.get('adjustments/S27/A')).map(function (e) { return e.points; }).join(), line(p), row(p, 'A').querySelectorAll('.act').some(function (b) { return b.getAttribute('data-a') === 'buyout'; }), p.alert], [1, '12,' + Object.values(q.get('adjustments/S27/A'))[1].points, 'Buy-out of $75 saved.', false, '']);
  // Two pages open on the same person: the second one still shows the demerits, and its buy-out would take them off again.
  q = data(late()); q.put('adjustments/S27/A/a', { points: 12, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 }); p = await show(q); var second = await show(q); second.later(60000);
  await act(p, 'buyout'); var once = JSON.stringify(q.get('')); x = await act(second, 'buyout');
  eq('a buy-out from a second page that was open: nothing is written, not in the change log either, and it is not called saved', [JSON.stringify(q.get('')) === once, x, line(second)], [true, ['A buy-out was recorded for Ann Example since this page was loaded, so this one was not saved. The balances are up to date now.'], '']);
  eq('... that page is up to date and free again, without a button for one more', [stands(second)[0], locked(second, 'A'), row(second, 'A').querySelectorAll('.act').some(function (b) { return b.getAttribute('data-a') === 'buyout'; })], ['$270', [false], false]);
  q.put('ledger/S27/A/buyout_mb3k2x1a', q.get('ledger/S27/A/buyout_1')); q.put('ledger/S27/A/buyout_mb3k2x1a_pay', Object.assign(q.get('ledger/S27/A/buyout_1_pay'), { chargeId: 'buyout_mb3k2x1a' })); q.put('adjustments/S27/A/b', { points: 12, reason: 'Fine', date: '2027-02-10', createdBy: 'T', createdAt: 1 }); p = await show(q);
  eq('in bad standing again later: a further buy-out has its own key, also after one from before they were counted', [await act(p, 'buyout'), line(p), Object.keys(q.get('ledger/S27/A')).filter(function (k) { return /^buyout_/.test(k); }).sort()],
    [['', ['charge', 50, '2027-02-20'], ['payment', 50, '2027-02-20']], 'Buy-out of $50 saved.', ['buyout_1', 'buyout_1_pay', 'buyout_3', 'buyout_3_pay', 'buyout_mb3k2x1a', 'buyout_mb3k2x1a_pay']]);
  p = await open(late()); p.world.loseAnswer = lost; p.world.fails = no(['once'], 'directory'); x = 'It is not clear whether this was saved. Reload the page and look at this person before you enter it again.';
  eq('the answer was lost and the balances cannot be read: it says so, in the row too, and that row is locked', [await act(p, 'payment', { 'pay-amt': '100' }), line(p), locked(p, 'A')], [[x, ['payment', 100, '2027-02-20']], x, [true]]);
  p = await open(late()); await act(p, 'payment', { 'pay-amt': '100' }); eq('every save says so in the row', line(p), 'Payment of $100 saved.');
  p.world.fails = no(['set'], 'ledger/'); await act(p, 'payment', { 'pay-amt': '50' }); eq('... until the next one, here a refused one that keeps what was typed', [line(p), box(p, 'pay-amt').value], ['', '50']);

  // ── The line in the row is about this save, never about the one before ──
  var SLOW = function (kind, at) { return kind === 'set' && at.indexOf('ledger/') === 0; }, W = {};
  function has(uid) { return p.all('.bal-row').some(function (d) { return d.getAttribute('data-uid') === uid; }); }
  function lineOf(uid) { return row(p, uid).querySelector('.bal-row-body').querySelector('.status-line').textContent; }
  p = await open(late()); p.world.stalled = SLOW; await act(p, 'plan', { 'plan-due': '2027-03-20' }); eq('a save is on its way: the row says so', line(p), 'Saving…'); p.world.resume(); await P.settle();
  W.first = line(p); p.world.stalled = SLOW; await act(p, 'plan', { 'plan-due': '2027-04-10' }); eq('the second one too, not that the first one is saved', [W.first, line(p)], ['Payment plan saved.', 'Saving…']); p.world.resume(); await P.settle();
  p.world.fails = function (kind, at) { return kind === 'once' && at === 'settings/currentTerm'; }; W.was = JSON.stringify(p.world.get('ledger')); await act(p, 'plan', { 'plan-due': '2027-04-20' });
  eq('the semester could not be checked: nothing is written, and the row does not say saved', [!!p.alert, JSON.stringify(p.world.get('ledger')) === W.was, line(p), locked(p, 'A')], [true, true, '', [false]]);
  // Ann's row is locked and says why; Ben is tried after her, and that goes wrong before anything is written
  p = await open(Object.assign(late(), { B: late().A })); p.world.fails = no(['once'], 'directory'); await act(p, 'payment'); W.why = line(p);
  p.world.fails = function (kind, at) { return kind === 'once' && at === 'settings/currentTerm'; }; await p.click(row(p, 'B').querySelector('.pay-record')); await P.settle(); find(p, 'ann');
  eq('a locked row keeps the line that says why, also after a try with somebody else', [W.why, line(p), locked(p, 'A')], [SAVED, SAVED, [true]]);
  find(p, ''); p.world.fails = false; await p.click(row(p, 'B').querySelector('.pay-record')); await P.settle(); eq('... and loses it when the balances are read again', [line(p), locked(p, 'A'), lineOf('B')], ['', [false], 'Payment of $270 saved.']);
  // With the filter on Owing the row would leave the list, and nothing would say that it was saved
  p = await open(Object.assign(late(), { B: late().A })); p.$('bal-filter').value = 'owing'; p.$('bal-filter').fire('change'); await act(p, 'payment');
  eq('paid in full with the filter on Owing: the row stays and says so', [has('A') && line(p), has('B')], ['Payment of $270 saved.', true]);
  p.$('bal-filter').fire('change'); eq('... until the filter is used again', [has('A'), has('B')], [false, true]);

  // Whose only charge is reversed has nothing left in the list: the row stays until the next step, or nothing would say that it worked
  p = await open(Object.assign({ A: { d: { type: 'charge', item: 'National dues', amount: 90, dueDate: '2027-03-30', date: '2027-02-01', createdBy: 'T', createdAt: 1 } } }, { B: late().A }));
  await p.click(row(p, 'A').querySelector('.rev-charge-btn')); await P.settle();
  eq('the only charge of somebody is reversed: the row stays, says so, and owes nothing', [has('A') && lineOf('A'), row(p, 'A').querySelector('.bal-row-total').textContent, row(p, 'A').querySelectorAll('.pay-form').length, row(p, 'A').open], ['Reversed.', '$0', 0, true]);
  p.$('bal-filter').fire('change'); eq('... until the next step', [has('A'), has('B')], [false, true]);

  // ── The page stays open overnight: Paid on is the day of the press, not the day the page was opened ──
  var NIGHT = 'This page was open overnight, so the late fees and the day under Paid on were brought up to date. Check them, then press again.', DAY = 86400000;
  function soon() { var l = late(); l.A.d.dueDate = '2027-02-25'; return l; }
  p = await open(soon()); p.later(8 * DAY); eq('dues due February 25, pressed on February 28 on a page from February 20: nothing is recorded, and it says why', await act(p, 'payment', { 'pay-amt': '250' }), [NIGHT]);
  eq('... the page is up to date and keeps the amount', [box(p, 'pay-date').value, box(p, 'pay-amt').value, owes(p)], ['2027-02-28', '250', '255']);
  eq('... the next press records it on that day, with the late fee', [await act(p, 'payment'), stands(p).slice(0, 2)], [['', ['payment', 250, '2027-02-28']], ['$5', 'late fee owed']]);
  p = await open(soon()); type(p, 'pay-date', '2027-02-19'); p.later(8 * DAY); await act(p, 'payment'); eq('a day that was typed stays', [box(p, 'pay-date').value, await act(p, 'payment')], ['2027-02-19', ['', ['payment', 250, '2027-02-19']]]);
  p = await open(soon()); p.later(8 * DAY); p.keys.visibilitychange(); eq('back on the page the next morning: up to date before anything is pressed', [box(p, 'pay-date').value, owes(p), await act(p, 'payment')], ['2027-02-28', '255', ['', ['payment', 255, '2027-02-28']]]);

  // ── A buy-out for somebody without a charge ──
  function badStanding(ledger) { var db = data(ledger); db.put('adjustments/S27', { B: { a: { points: 12, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 } }, O: { a: { points: 9, reason: 'Fine', date: '2027-02-01', createdBy: 'T', createdAt: 1 } } }); return db; }
  function tiles(p) { return ['bal-collected', 'bal-outstanding', 'bal-dues-paid', 'bal-late-count'].map(p.text); }
  function uids(p) { return p.all('.bal-row').map(function (d) { return d.getAttribute('data-uid'); }).join(''); }
  x = []; var tools = [], came = [], file = { utils: { book_new: function () { return {}; }, aoa_to_sheet: function (a) { return a; }, book_append_sheet: function (wb, sheet) { x.push(sheet); } }, writeFile: function () {} };
  q = await P.open('treasurer', badStanding(late()), 'T', { auth: { loadTool: function (key, btn) { tools.push([key, btn && btn.id]); return new Promise(function (ok, no) { came.push([ok, no]); }); } } });
  eq('Balances: who has a charge, and who is in bad standing without one; nobody else', [uids(q), row(q, 'B').querySelector('.bal-row-total').textContent, row(q, 'B').querySelectorAll('.pay-form').length], ['AB', '$0', 0]);
  p = await open(late()); eq('... the four tiles are the same with and without them', tiles(q), tiles(p));
  eq('... the Excel tool is not loaded with the page', tools, []);
  await q.click('btn-export-xlsx'); eq('Export: the tool is asked for with the button that waits for it', [tools, x.length], [[['xlsx', 'btn-export-xlsx']], 0]);
  came[0][1](new Error('The Excel tool could not be loaded.')); await P.settle(); eq('... it does not come: said, and nothing is written', [q.alert, x.length], ['The Excel tool could not be loaded.', 0]);
  await q.click('btn-export-xlsx'); came[1][0](file); await P.settle(); eq('... and the Excel file has only who has a charge', [x[0].slice(2).map(function (r) { return r[0]; }), x[1].slice(1).map(function (r) { return r[0]; })], [['Ann Example'], ['Ann Example']]);
  for (x of [['clear', ''], ['owing', 'A']]) { q.$('bal-filter').value = x[0]; q.$('bal-filter').fire('change'); eq('... the filter "' + x[0] + '" leaves them out', uids(q), x[1]); }
  q.$('bal-filter').value = ''; q.$('bal-filter').fire('change'); await q.click(row(q, 'B').querySelector('.act')); await P.settle();
  eq('... the buy-out is recorded: charged, paid, demerits back to 0', [Object.values(q.db.get('ledger/S27/B')).map(function (e) { return [e.type, e.amount]; }), Object.values(q.db.get('adjustments/S27/B')).map(function (e) { return e.points; }), row(q, 'B').querySelector('.bal-row-total').textContent], [[['charge', 50], ['payment', 50]], [12, -12], '$0']);

  eq('... the first choice of the filter is called what it lists', q.all('#bal-filter option')[0].textContent, 'Everyone listed');
  q = badStanding(late()); q.fails = no(['once'], 'ledger/'); eq('the ledger cannot be read: nobody is listed as somebody without a charge', uids(await show(q)), '');

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
