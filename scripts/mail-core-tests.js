/**
 * The emails about a brother's own record and the reminders (portal/js/mail-core.js), without sending anything. Above
 * all: the total is the one Stats shows, nothing old is told, nothing is told twice, and never why an excuse was asked
 * for or anybody else's record. Every name is invented. Usage: node scripts/mail-core-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), pass = 0, fail = 0;
var box = { console: console }; box.window = box; vm.createContext(box);
['ops-core.js', 'mail-core.js'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f), 'utf8'), box, { filename: f }); });
var C = box.OpsCore, M = box.MailCore;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function copy(o) { return JSON.parse(JSON.stringify(o)); }
function ms(day, h) { return new Date(day + 'T' + (h || '18') + ':00:00').getTime(); }

// January 2027: the 13th, 20th and 27th are Wednesdays, the 15th and 22nd Fridays.
function world() {
  return {
    term: 'S27', settings: C.withDefaults({}),
    users: {
      a: { name: 'Ann Example', email: 'ann@example.org', status: 'active', role: 'brother' },
      b: { name: 'Ben Sample', email: 'ben@example.org', status: 'active', role: 'brother', positions: { community_service_chair: true } },
      c: { name: 'Cam Regent', email: 'cam@example.org', status: 'active', role: 'admin', positions: { regent: true } },
      p: { name: 'Pat Pledge', email: 'pat@example.org', status: 'pnm', role: 'pnm' },
      o: { name: 'Oli Old', email: 'old@example.org', status: 'alumnus', role: 'brother' },
      q: { name: 'Quin Pending', email: 'quin@example.org', status: 'active', role: 'pending' },
      n: { name: 'No Address', status: 'active', role: 'brother' }
    },
    events: {}, attendance: {}, excuses: {}, adjustments: {}, rollover: {}, ledger: {}, service: {}, pdHours: {}, standing: {}, before: { service: {}, pdHours: {} }, updateWindows: {}, updates: {}
  };
}
function run(w, day, told, on, late) { return M.plan(copy(w), day, ms(day), told, on, late); }
function keep(told, r) { var t = copy(told || {}); Object.keys(r.start).forEach(function (u) { t[u] = copy(r.start[u]); }); r.mails.forEach(function (m) { t[m.uid] = copy(m.told); }); return t; }
function to(r, uid) { return r.mails.filter(function (m) { return m.uid === uid; })[0]; }
function chapter(w, id, day, absent) { w.events[id] = { title: 'Chapter ' + id, date: day, type: 'chapter', recorded: true }; w.attendance[id] = {}; ['a', 'b', 'c'].forEach(function (u) { w.attendance[id][u] = { present: absent.indexOf(u) === -1 }; }); }
function stats(w, uid, day) { return C.computeDemerits(uid, { events: w.events, attendance: w.attendance, excuses: w.excuses[uid], adjustments: w.adjustments[uid], rollover: w.rollover[uid], ledger: w.ledger[uid], service: w.service[uid], pdHours: w.pdHours[uid] }, w.settings, { asOf: day, term: 'S27' }).total; }

// ── The first run ──
var w = world(); chapter(w, '1', '2027-01-03', ['a']); w.adjustments.a = { x1: { points: 3, reason: 'Old matter', date: '2027-01-04' } };
w.ledger.a = { dues_S27: { type: 'charge', item: 'Brother dues', amount: 250, dueDate: '2027-01-15', date: '2027-01-02', demeritsIfLate: 2 } };
var r = run(w, '2027-01-13', null), told = keep(null, r), settled = { type: 'payment', chargeId: 'dues_S27', amount: 250, date: '2027-01-12' };
function paidUp(x) { x = copy(x); x.ledger.a.full = settled; return x; }   // no late fee and no late dues in the way
var toldPaid = keep(null, run(paidUp(w), '2027-01-13', null));
eq('the first run: a starting point for everyone who gets mail, and no email', [r.mails.length, Object.keys(r.start).sort()], [0, ['a', 'b', 'c', 'p']]);
eq('not for alumni, pending sign-ups or someone without an address', ['o', 'q', 'n'].filter(function (u) { return told[u]; }), []);
eq('a week without news: no email', run(paidUp(w), '2027-01-20', toldPaid).mails, []);
eq('what is kept fits in one property (9 KB), and holds no words', [JSON.stringify(told.a).length < 600, /Old matter|Chapter|Ann|dues,/.test(JSON.stringify(told.a))], [true, false]);

// ── Demerits ──
var w2 = copy(w); chapter(w2, '2', '2027-01-17', ['a']); chapter(w2, '3', '2027-01-18', ['a', 'b']); w2.adjustments.a.x2 = { points: -1, reason: 'Helped set up', date: '2027-01-19' };
r = run(w2, '2027-01-20', told, { dues: false }); var m = to(r, 'a');
eq('what, why, points, and the total before and after', m.text.split('\n').slice(2, 8), ['DEMERITS', '- Unpaid past due: Brother dues, Jan 15. Removed once it is paid. +2 demerits.', '- Absent: Chapter 2, Jan 17. Free absence 2 of 2. No demerits.', '- Absent: Chapter 3, Jan 18. Unexcused chapter meeting. +2 demerits.', '- Helped set up, Jan 19. -1 demerit.', 'Total now: 6 demerits (it was 3). Standing: Good.']);
eq('the total is the one Stats shows', [m.told.total, stats(w2, 'a', '2027-01-20')], [6, 6]);
eq('only who has news', r.mails.map(function (x) { return x.uid; }), ['a', 'b']);
eq('a free absence is told too', /Free absence 1 of 2\. No demerits/.test(to(r, 'b').text), true);
eq('nobody else is in it', /Ben|Cam|Pat/.test(m.text + m.html), false);
eq('old lines are not repeated', /Old matter|Chapter 1/.test(m.text), false);
eq('any other day: nothing', ['2027-01-18', '2027-01-19', '2027-01-21', '2027-01-22', '2027-01-23', '2027-01-24'].map(function (d) { return run(w2, d, told, { dues: false }).mails.length; }), [0, 0, 0, 0, 0, 0]);
var told2 = keep(told, r), again = keep(toldPaid, run(paidUp(w2), '2027-01-20', toldPaid)); eq('the same news is not told twice', run(paidUp(w2), '2027-01-27', again).mails, []);
eq('who was not reached on Wednesday hears it on Thursday, nobody else does', run(w2, '2027-01-21', told, { dues: false }, { a: true, o: true, gone: true }).mails.map(function (x) { return [x.uid, x.kinds, x.told.total]; }), [['a', ['changes'], 6]]);
eq('but not twice, and not when the kind is switched off', [run(paidUp(w2), '2027-01-21', again, {}, { a: true }).mails, run(w2, '2027-01-21', told, { dues: false, changes: false }, { a: true }).mails], [[], []]);
var w3 = copy(w2); w3.excuses.a = { e1: { eventId: '3', kind: 'absent', status: 'approved', category: 'Medical', reason: 'SECRET REASON', reviewNote: 'SECRET NOTE' } };
r = run(w3, '2027-01-27', told2, { dues: false }); m = to(r, 'a');
eq('an excuse approved later: the decision and what it changes', [/- Approved: Chapter 3, Jan 18\./.test(m.text), /Excused absence: Chapter 3, Jan 18.*(it was \+2 demerits)/.test(m.text), m.told.total === stats(w3, 'a', '2027-01-27')], [true, true, true]);
eq('never why he asked, nor the review note', /SECRET|Medical/.test(JSON.stringify(m)), false);
var w4 = copy(w2); delete w4.events['3']; r = run(w4, '2027-01-27', told2, { dues: false });
eq('an event that was taken off', /- An event: no longer counted \(it was \+2 demerits\)\./.test(to(r, 'a').text), true);
var fixed = copy(w); chapter(fixed, '2', '2027-01-17', []);
eq('a wrong roll call that was fixed before Wednesday is never mentioned', run(paidUp(fixed), '2027-01-20', toldPaid).mails, []);

// ── Hours and money ──
var h = copy(w); h.service.a = { s1: { eventName: 'Food bank', hours: 2, requestedHours: 3, date: '2027-01-16', status: 'approved', countsAsEvent: true }, s2: { eventName: 'River cleanup', hours: 4, date: '2027-01-17', status: 'denied', reviewNote: 'NOTE' }, s3: { eventName: 'Waiting', hours: 1, status: 'pending' } };
h.pdHours.a = { d1: { title: 'Career fair', hours: 1.5, requestedHours: 1.5, date: '2027-01-18', status: 'approved' } };
h.ledger.a.pay1 = { type: 'payment', chargeId: 'dues_S27', amount: 100, date: '2027-01-14' }; h.ledger.a.f1 = { type: 'charge', item: 'Wrong fee', amount: 40, date: '2027-01-14' }; h.ledger.a.f2 = { type: 'reversal', reverses: 'f1', date: '2027-01-15' };
r = run(h, '2027-01-20', told, { dues: false }); m = to(r, 'a'); var p = h.settings.policy;
eq('hours: approved, fewer than sent, not approved; nothing about one that waits', m.text.split('\n').filter(function (l) { return /^- (Service|PD),|^Service so far/.test(l); }), ['- Service, approved: Food bank, Jan 16. 2 hours of the 3 you sent.', '- Service, not approved: River cleanup, Jan 17. Open Stats to see it.', '- PD, approved: Career fair, Jan 18. 1.5 hours.', 'Service so far: 2 of ' + p.service.hoursRequired + ' hours. PD so far: 1.5 of 5 hours.']);
var hKind = copy(h); hKind.service.a = { s1: { eventName: 'Food bank', hours: 4.1, kind: 'external', date: '2027-01-16', status: 'approved' }, s2: { eventName: 'River', hours: 7.9, kind: 'external', date: '2027-01-17', status: 'approved' } };
eq('hours: 12 of 12 is never all it says while internal hours are missing', /Service so far: 12 of 12 hours, 4 internal left\./.test(to(run(hKind, '2027-01-20', told, { dues: false }), 'a').text), true);
hKind.service.a.s1.hours = 1.1; hKind.service.a.s2.hours = 2.2; eq('hours: no long decimals', /Service so far: 3\.3 of 12 hours\./.test(to(run(hKind, '2027-01-20', told, { dues: false }), 'a').text), true);
var hEv = copy(h); hEv.settings.policy.service.eventsRequired = 3; hEv.settings.termRules = 'sheet'; eq('hours: the events are told only where the semester asks for them', /Service so far: 2 of 12 hours and 1 of 3 events\. PD so far/.test(to(run(hEv, '2027-01-20', told, { dues: false }), 'a').text), true);
eq('money: the payment and what is owed; a charge entered and taken back is left out', [/- Payment recorded: \$100 for Brother dues\. Thank you\./.test(m.text), /You owe \$1[56]\d now\./.test(m.text), /Wrong fee|Taken back/.test(m.text), /NOTE/.test(m.text)], [true, true, false, false]);
var toldH = keep(told, r), h2 = copy(h); h2.ledger.a.rev = { type: 'reversal', reverses: 'pay1', date: '2027-01-21' };
eq('a payment taken back later is told', /- Taken back: a payment for Brother dues, \$100\./.test(to(run(h2, '2027-01-27', toldH, { dues: false }), 'a').text), true);
eq('late fees: how much so far, and what it was', /Late fee on Brother dues: \$\d+ so far \(it was \$\d+\)\./.test(to(run(h, '2027-02-03', toldH, { dues: false }), 'a').text), true);
eq('several parts: the subject names them and no number', [m.subject, /\d/.test(m.subject)], ['What changed: demerits, hours, dues', false]);

// ── Dues ──
var early = keep(null, run(world(), '2027-01-02', null)), d = world(); d.ledger.a = copy(w.ledger.a);
eq('dues: a week before, once', ['2027-01-07', '2027-01-08'].map(function (x) { return (to(run(d, x, early), 'a') || {}).text ? 1 : 0; }), [0, 1]);
m = to(run(d, '2027-01-08', early), 'a'); var toldD = keep(early, { start: {}, mails: [m] });
eq('it says how much and when', m.text.split('\n').slice(2, 5), ['DUES', '- Brother dues: $250 is due Jan 15, in 7 days.', 'Paid already? Tell the Treasurer: payments are entered by hand.']);
var LATE = '2027-01-' + (15 + C.firstLateDay(d.settings)); eq('not every day, and again on the first late day', ['2027-01-09', '2027-01-15', LATE].map(function (x) { return to(run(d, x, toldD), 'a') ? 1 : 0; }), [0, 0, 1]);
eq('a day the script did not run is made up for', [/in 3 days/.test(to(run(d, '2027-01-12', early), 'a').text), /was due Jan 15/.test(to(run(d, '2027-01-19', toldD), 'a').text)], [true, true]);
var paid = copy(d); paid.ledger.a.pp = { type: 'payment', chargeId: 'dues_S27', amount: 250, date: '2027-01-10' };
eq('whoever paid is left alone, before the day and after', [to(run(paid, '2027-01-11', early), 'a'), to(run(paid, LATE, toldD), 'a')], [undefined, undefined]);
var onPlan = copy(d); onPlan.ledger.a.pl = { type: 'plan', chargeId: 'dues_S27', planDueDate: '2027-02-28', date: '2027-01-10' };
eq('on a payment plan: by the day of the plan', ['2027-01-16', '2027-02-20', '2027-02-21'].map(function (x) { return to(run(onPlan, x, toldD), 'a') ? 1 : 0; }), [0, 0, 1]);
eq('dues that were late before the first run are not mailed', to(run(d, '2027-01-26', keep(null, run(d, '2027-01-25', null))), 'a'), undefined);

// ── The semester update ──
var u = world(); u.updateWindows.S27 = { opensAt: '2027-01-04', opensAtMs: ms('2027-01-04', '08'), closesAtMs: ms('2027-01-20', '23') }; u.updates.S27 = { b: { status: 'active', submittedAt: 1 }, c: { status: 'active', submittedAt: 1 } };
var days = [], t = early; for (var i = 4; i <= 22; i++) { var x = '2027-01-' + (i < 10 ? '0' + i : i), rr = run(u, x, t, { changes: false }); if (to(rr, 'a')) days.push(i); t = keep(t, rr); eq('update, day ' + i + ': not who sent it', rr.mails.filter(function (y) { return y.uid === 'b' || y.uid === 'c'; }), []); }
eq('two days after it opens, then every week, and the day before it closes', days, [6, 13, 19]);
var soon = copy(u); soon.updateWindows.S27.closesAtMs = ms('2027-01-18', '23'); t = early; ['06', '13'].forEach(function (i) { t = keep(t, run(soon, '2027-01-' + i, t, { changes: false })); }); rr = run(soon, '2027-01-18', t, { changes: false });
eq('the day before it closes did not run: it goes out on the day itself, once', [/and it closes Jan 18/.test((to(rr, 'a') || {}).text), to(run(soon, '2027-01-18', keep(t, rr), { changes: false }), 'a')], [true, undefined]);
eq('it has the link', /Send your update: https:\/\/thetatauzd\.org\/portal\/update$/m.test(to(run(u, '2027-01-06', early), 'a').text), true);

// ── Waiting for a review ──
var q = world(); q.service.a = { s1: { status: 'pending', hours: 1 }, s2: { status: 'approved', hours: 1 } }; q.before.service.b = { s9: { status: 'pending', hours: 2 } }; q.excuses.a = { e1: { status: 'pending', reason: 'SECRET' } };
r = run(q, '2027-01-15', early);
eq('Friday: each queue to whose job it is, the semester before too', r.mails.map(function (y) { return y.uid + ': ' + y.text.split('\n')[3]; }), ['b: - 2 service entries to review.', 'c: - 1 excuse to review.']);
eq('with a link to the page', [/portal\/service$/m.test(to(r, 'b').text), /standards-board#excuses$/m.test(to(r, 'c').text), /SECRET/.test(JSON.stringify(r))], [true, true, false]);
eq('once on a Friday, and again the next one', [run(q, '2027-01-15', keep(early, r)).mails.length, run(q, '2027-01-22', keep(early, r)).mails.length], [0, 2]);
eq('not on another day, and nothing when nothing waits', [run(q, '2027-01-14', early).mails.length, run(world(), '2027-01-15', early).mails.length], [0, 0]);

// ── A new semester, the switches, the email itself ──
var old = copy(early); old.a = { term: 'F26', total: 9, lines: { 'event:z': 2 }, seen: {}, fees: {}, sent: {} }; var s = world(); s.rollover.a = { points: 2, from: 'F26' }; s.ledger.a = copy(w.ledger.a);
m = to(run(s, '2027-01-06', old), 'a');
eq('a new semester: what was carried in and the new dues, nothing about the old lines', [/Carried in from Fall 2026\. \+2 demerits/.test(m.text), /Charged: Brother dues, \$250, due Jan 15/.test(m.text), /no longer counted/.test(m.text), m.told.term], [true, true, false, 'S27']);
eq('each kind can be switched off', [run(w2, '2027-01-20', told, { changes: false, dues: false }).mails.length, run(d, '2027-01-08', early, { dues: false }).mails.length, run(u, '2027-01-06', early, { update: false }).mails.length, run(q, '2027-01-15', early, { waiting: false }).mails.length], [0, 0, 0, 0]);
var both = copy(d); chapter(both, '1', '2027-01-10', ['a']); r = run(both, '2027-01-13', early);
eq('one email for one day', [r.mails.filter(function (y) { return y.uid === 'a'; }).length, to(r, 'a').kinds], [1, ['changes', 'dues']]);
var bad = copy(w); bad.adjustments.a.x3 = { points: 1, reason: '<img src=x onerror=alert(1)>', date: '2027-01-18' };
eq('names and reasons are text in the email', /<img/.test(to(run(bad, '2027-01-20', told, { dues: false }), 'a').html), false);
eq('without the semester, the settings or the brothers it stops', ['term', 'settings', 'users'].map(function (k) { var z = world(); delete z[k]; try { run(z, '2027-01-13', null); return 'ran'; } catch (e) { return 'stopped'; } }), ['stopped', 'stopped', 'stopped']);
eq('plain words: no em dash, no HTML left in the text', /\u2014|<|&[a-z]+;/.test(to(run(h, '2027-01-20', told), 'a').text), false);

console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
