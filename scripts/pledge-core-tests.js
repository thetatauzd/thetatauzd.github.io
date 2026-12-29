/**
 * portal/js/pledge-core.js: the weeks of a pledge class, when a week's form is open, one pledge's numbers, what is to be paid next and
 * which events of the calendar are offered. Every person and event is invented. Usage: node scripts/pledge-core-tests.js
 */
'use strict';
process.env.TZ = process.env.PLEDGE_TZ || 'America/New_York';   // the last check runs this file as a phone in Tokyo
var fs = require('fs'), path = require('path'), vm = require('vm');
var pass = 0, fail = 0, core = { console: console, Intl: Intl }; core.window = core; vm.createContext(core);
['ops-core', 'calendar-core', 'pledge-core'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f + '.js'), 'utf8'), core, { filename: f + '.js' }); });
var P = core.PledgeCore, O = core.OpsCore, K = core.CalendarCore;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function at(day, h, m) { var p = day.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], h || 0, m || 0); }

var CLS = { label: 'Example PC', startDate: '2027-02-04', targetInitiation: '2027-04-09', meetings: {
  m0: { title: 'First meeting', date: '2027-02-04', order: 0, where: ' Room 12 ' }, m1: { title: 'Meeting 1 and pinning', date: '2027-02-07', order: 1, pay: 30 },
  m2: { title: 'Meeting 2', date: '2027-02-14', order: 2 }, m3: { title: 'Meeting 3', date: '2027-02-21', order: 3, pay: 160 },
  m9: { title: 'PNM test', order: 9 }, init: { title: 'Initiation', date: '2027-04-09', order: 10, pay: 135 } } };

// ── The class ──
eq('the dates in order, one without a day last', P.dates(CLS).map(function (d) { return d.key; }), ['m0', 'm1', 'm2', 'm3', 'init', 'm9']);
eq('no class, or one without dates', [P.dates(null), P.dates({}), P.dates({ meetings: 'x' })], [[], [], []]);
eq('a day that is none, and a sum that is none', P.dates({ meetings: { a: { title: ' ', date: '2027-02-31', pay: 'x' }, b: { title: 'B', date: 'soon', pay: -5 } } }), [{ key: 'a', title: 'Meeting', date: '', pay: 0, where: '', order: 0 }, { key: 'b', title: 'B', date: '', pay: 0, where: '', order: 0 }]);
eq('next: today counts, the day after it does not', ['2027-02-01', '2027-02-07', '2027-02-08', '2027-04-10'].map(function (d) { return (P.nextDate(CLS, d) || {}).key || null; }), ['m0', 'm1', 'm2', null]);
eq('the meeting time, place and note are for meetings; a retreat has only what its own row says', [{ title: 'Meeting 2' }, { title: 'First meeting', where: '6 PM, Room 5' }, { title: 'Retreat' }, { title: 'PNM test', where: '2 PM, Library' }].map(function (r) { r.date = '2027-02-14'; r.where = r.where || ''; var x = P.about({ time: '7 to 8 PM', place: 'Room 201', note: 'Bring a pen.' }, r); return [x.when, x.note]; }),
  [['Sun, Feb 14, 7 to 8 PM, Room 201', 'Bring a pen.'], ['Sun, Feb 14, 6 PM, Room 5', 'Bring a pen.'], ['Sun, Feb 14', ''], ['Sun, Feb 14, 2 PM, Library', '']]);
eq('next payment: the sums add up in the order of the days', [0, 30, 50, 190, 325, 400].map(function (paid) { var n = P.nextPayment(CLS, paid); return n && [n.amount, n.date]; }),
  [[30, '2027-02-07'], [160, '2027-02-21'], [140, '2027-02-21'], [135, '2027-04-09'], null, null]);
eq('... paid by someone who missed the first day: both sums by the second', P.nextPayment({ meetings: { a: { date: '2027-02-07', pay: 30 }, b: { date: '2027-02-21', pay: 160 } } }, 10), { amount: 20, date: '2027-02-07', title: 'Meeting' });
eq('... a sum on a day that is not set yet is not asked for, and is not lost', [P.nextPayment({ meetings: { a: { title: 'A', pay: 30 }, b: { title: 'B', date: '2027-02-21', pay: 160 } } }, 0), P.nextPayment({ meetings: { a: { pay: 30 } } }, 0)], [{ amount: 160, date: '2027-02-21', title: 'B' }, null]);

eq('the last day something is to be paid', [P.lastPayDay(CLS), P.lastPayDay({ meetings: { a: { date: '2027-02-07' }, b: { pay: 5 } } }), P.lastPayDay(null)], ['2027-04-09', '', '']);
eq('without a day for the initiation: until the semester after it has started', [['S27', 'S27'], ['S27', 'F27'], ['S27', 'F26'], ['', 'F27']].map(function (x) { return P.takesIn({ termId: x[0], startDate: '2027-02-04' }, '2027-09-01', x[1]); }), [true, false, true, true]);
eq('the semester of a class is that of its first day', ['2027-01-10', '2027-07-31', '2027-08-01', '2026-12-31', '', 'soon'].map(P.termOf), ['S27', 'S27', 'F27', 'F26', '', '']);
eq('a class takes people in through the day of its initiation', ['2027-02-04', '2027-04-09', '2027-04-10'].map(function (d) { return P.takesIn(CLS, d); }).concat(P.takesIn({ startDate: '2027-02-04' }, '2027-09-01'), P.takesIn(null, '2027-02-04')), [true, true, false, true, false]);
eq('the newest class goes by its first day', [P.newestClass({ fall_2027: { startDate: '2027-09-10' }, spring_2027: { startDate: '2027-02-04' } }), P.newestClass({}), P.newestClass(null)], ['fall_2027', null, null]);
eq('links in their order; none without a name or an address, none that runs something', P.links({ links: { b: { label: 'B', url: 'https://example.org/b', order: 2 }, a: { label: 'A', url: ' http://example.org ', order: 1 }, c: { label: 'C', url: '', order: 0 }, d: { label: '', url: 'https://x.org' }, e: { label: 'E', url: 'javascript:alert(1)' }, f: { label: 'F', url: 'example.org' } } }), [{ label: 'A', url: 'http://example.org' }, { label: 'B', url: 'https://example.org/b' }]);

var OLD = { startDate: '2026-09-17', targetInitiation: '2026-11-20', meetings: { m0: { title: 'Meeting 0', date: '2026-09-17', order: 0 }, m1: { title: 'Meeting 1', order: 1 } } };
eq('a class from before: its initiation day is a row', P.dates(OLD).map(function (r) { return r.key + ' ' + r.date; }), ['m0 2026-09-17', 'init 2026-11-20', 'm1 ']);
eq('... which has no roll', P.roll(OLD).map(function (r) { return r.key; }), ['m0', 'm1']);
eq('... and a new class does not start from its rows, but from the built-in ones with the amounts', [P.firstRows(OLD).length, P.firstRows(OLD).reduce(function (s, r) { return s + r.pay; }, 0), P.firstRows(OLD).some(function (r) { return r.key === 'init'; })], [11, 325, true]);

// ── The weeks ──
var W = P.weeks(CLS);
eq('nine weeks from Monday to Sunday; the week of the initiation has none', [W.length, W[0], W[8].from, W[8].to], [9, { key: '2027-02-01', from: '2027-02-01', to: '2027-02-07', n: 1 }, '2027-03-29', '2027-04-04']);
eq('they follow each other over the clock change', W.map(function (w) { return O.toDate(w.from).getDay() + ',' + O.toDate(w.to).getDay() + ',' + O.daysBetween(w.from, w.to); }).filter(function (x) { return x !== '1,0,6'; }), []);
eq('a class that begins on a Sunday or a Monday', [P.weeks({ startDate: '2027-02-07', targetInitiation: '2027-02-20' })[0].from, P.weeks({ startDate: '2027-02-08', targetInitiation: '2027-02-27' })[0].from], ['2027-02-01', '2027-02-08']);
eq('initiation on a Sunday: that week has none either', P.weeks({ startDate: '2027-02-04', targetInitiation: '2027-02-21' }).length, 2);
eq('no initiation day yet: ten weeks. No first day: none', [P.weeks({ startDate: '2027-02-04' }).length, P.weeks({}).length, P.weeks(null).length, P.weeks({ startDate: 'x' }).length], [10, 0, 0, 0]);
eq('an initiation before the first day, or years away', [P.weeks({ startDate: '2027-02-04', targetInitiation: '2027-01-01' }).length, P.weeks({ startDate: '2027-02-04', targetInitiation: '2037-01-01' }).length], [0, 40]);

// ── The rows of a class ──
eq('the first day and the initiation come from the rows', [P.classDays(P.dates(CLS)), P.classDays([{ key: 'a', date: '' }])], [{ startDate: '2027-02-04', targetInitiation: '2027-04-09' }, { startDate: '', targetInitiation: '' }]);
eq('one with rows for its initiation and no amounts at all: the built-in rows too', P.firstRows({ meetings: { m0: { title: 'First' }, init: { title: 'Initiation' } } }).length, 11);
eq('a new class has the rows of the one before without their days', P.firstRows(CLS).map(function (r) { return [r.key, r.date, r.pay]; }), [['m0', '', 0], ['m1', '', 30], ['m2', '', 0], ['m3', '', 160], ['m9', '', 0], ['init', '', 135]]);
eq('the very first one: the usual rows, and they add up to the PNM dues', [P.firstRows(null).length, P.firstRows(null).reduce(function (n, r) { return n + r.pay; }, 0), P.firstRows({}).filter(function (r) { return r.key === P.INITIATION; }).length], [11, O.DEFAULTS.policy.dues.pnmAmount, 1]);

eq('in words', [P.say('2027-02-14'), P.say(''), P.span(W[1]), P.span(W[8])], ['Sun, Feb 14', '', 'Feb 8 to 14', 'Mar 29 to Apr 4']);

// ── Open and closed ──
function st(day, form, h) { return P.state(W[1], form, at(day, h, 59)); }
eq('it opens on its Monday and stays open, also after months', [st('2027-02-07', null, 23), st('2027-02-08', null, 0), st('2027-02-14', {}, 23), st('2027-04-08', { events: {} }, 12)], ['later', 'open', 'open', 'open']);
eq('closed by an officer, and open again', [st('2027-02-14', { closed: true }), st('2027-02-14', { closed: false }), st('2027-02-01', { closed: true })], ['closed', 'open', 'later']);
function open(day, forms) { return P.fillable(CLS, forms, at(day, 19)).map(function (w) { return w.key.slice(5); }); }
eq('what can be filled in, the newest first', [open('2027-02-04'), open('2027-02-14'), open('2027-02-22', { '2027-02-08': { closed: true } }), open('2027-01-31'), open('2027-04-09').length], [['02-01'], ['02-08', '02-01'], ['02-22', '02-15', '02-01'], [], 9]);

// ── What Send stores ──
eq('only what was filled in', P.answer({ chats: { u1: true, u2: false }, events: {}, alumni: ' \n', other: ' Cookout ', note: '', diet: 'None' }), { chats: { u1: true }, other: 'Cookout', diet: 'None' });
eq('a quiet week is an answer too', P.answer({}), {});
eq('somebody on exec is kept as exec, also when it is sent again after elections', P.answer({ chats: { r: true, b: true, x: true } }, { exec: ['r'], chats: { x: 'exec', b: true } }).chats, { r: 'exec', b: true, x: 'exec' });
eq('a food answer that was emptied is kept as None', [P.answer({ diet: ' ' }, { diet: 'No nuts' }), P.answer({ diet: '' }, { diet: '' })], [{ diet: 'None' }, {}]);
eq('one name per line, the same one once, numbers and dashes taken off', P.lines('1. Ann Example\n- ann  example \n\n\u2022 Bo Sample\n12) Cy Test'), ['Ann Example', 'Bo Sample', 'Cy Test']);
eq('a comma parts nothing: one line is one event, or one person', [P.lines('Bowling, then dinner'), P.lines('Al Umnus, class of 2019\nBea Before')], [['Bowling, then dinner'], ['Al Umnus, class of 2019', 'Bea Before']]);
eq('a number at the front of a title stays', P.lines('5k run\n3 on 3 basketball\n24. December'), ['5k run', '3 on 3 basketball', 'December']);
eq('nothing', [P.lines(null), P.lines('...'), P.lines(7)], [[], [], []]);

// ── One pledge's numbers ──
var DIR = { r: { name: 'Rae Regent', status: 'active', positions: { regent: true } }, t: { name: 'Tia Treasurer', status: 'active', positions: { treasurer: true, tech: false } }, c: { name: 'Cam Chair', status: 'active', positions: { community_service_chair: true } },
  b: { name: 'Bo Brother', status: 'active' }, old: { name: 'Old Officer', status: 'active', positions: { regent: false } }, p: { name: 'Pat Pledge', status: 'pnm', positions: { regent: true } } };
eq('exec: who holds one of those positions now, never a chair', [P.exec(DIR, {}), P.exec(null, {})], [['r', 't'], []]);
var FE = { '2027-02-01': {}, '2027-02-08': {} }; FE['2027-02-01'].events = { a: { title: 'Study Session', date: '2027-02-03' }, b: { title: 'Cookout', date: '2027-02-06' } }; FE['2027-02-08'].events = { c: { title: 'Movie Night', date: '2027-02-12' }, d: { title: 'Bowling', date: '2027-02-14' } };
var ANS = { '2027-02-01': { chats: { r: true, b: true }, alumni: 'Al Umnus', events: { a: true, gone: true }, other: 'Car wash\ncar wash', diet: 'No nuts', sentAt: '2027-02-07T23:00:00Z' }, '2027-02-08': { chats: { b: true, c: true }, alumni: 'al umnus\\nBea Before', events: { c: true }, note: ' Great week ', sentAt: '2027-02-14T23:00:00Z' } };
function tot(answers, day) { return P.totals({ cls: CLS, forms: FE, answers: answers, directory: DIR, settings: { policy: { pledge: { chats: 40, alumniChats: 3 } } }, today: at(day || '2027-02-13', 12) }); }
var T = tot(ANS);
eq('a brother met twice counts once', T.brothers, { have: 3, need: 40 });
eq('exec: how many, and who is left', T.exec, { have: 1, need: 2, left: ['t'] });
eq('... whoever was on exec at the time still counts', tot({ '2027-02-01': { chats: { b: 'exec', r: true }, sentAt: 'x' } }).exec, { have: 2, need: 2, left: ['t'] });
eq('an alumnus twice counts once', T.alumni, { have: 2, need: 3 });
(function () {
  function sent(at, diet) { return { chats: { b: true }, diet: diet, sentAt: at }; }
  var t = P.totals({ cls: CLS, forms: {}, answers: { '2027-02-01': sent('2027-02-20T10:00:00Z', 'No nuts, no fish'), '2027-02-08': sent('2027-02-14T10:00:00Z', 'No nuts'), '2027-02-15': { sentAt: '2027-02-21T10:00:00Z' } }, directory: {}, settings: {}, today: '2027-02-22' });
  eq('food: what was sent last counts, also with an old week', t.diet, 'No nuts, no fish');
  t = P.totals({ cls: CLS, forms: {}, answers: { '2027-01-25': sent('x', ''), '2027-02-09': sent('x', '') }, directory: {}, settings: {}, today: '2027-02-22' });
  eq('a week the class had before counts, one that is kept under another day than a Monday does not', t.weeks.filter(function (w) { return w.sent !== null; }).map(function (w) { return w.key; }), ['2027-01-25']);
})();
eq('events: ticked ones still on the list, and typed ones; how many there were up to today', T.events, { have: 3, listed: 3 });
eq('... the day after the last of them', tot(ANS, '2027-02-14').events.listed, 4);
eq('the note and the newest answer about food', [T.weeks[1].note, T.diet], ['Great week', 'No nuts']);
eq('the class got other dates: what was sent before still counts', (function () {
  var t = P.totals({ cls: Object.assign({}, CLS, { startDate: '2027-02-11' }), forms: {}, answers: { '2027-02-01': { chats: { b: true }, sentAt: 'x' }, '2027-02-08': { chats: { r: true }, sentAt: 'x' }, junk: { chats: { t: true } } }, directory: DIR, settings: {}, today: '2027-02-20' });
  return [t.brothers.have, t.weeks[0].key, t.weeks[0].n, t.weeks[1].n];
})(), [2, '2027-02-01', 0, 1]);
eq('no food answer, or one that says there is nothing', ['None', 'no', 'N/A', 'nothing.', '', 'No nuts'].map(function (d) { return tot({ '2027-02-01': { diet: d, sentAt: 'x' } }).diet; }), ['', '', '', '', '', 'No nuts']);
eq('each week: sent or not, open or not', T.weeks.slice(0, 3).map(function (w) { return [w.sent, w.state, w.events]; }), [['2027-02-07T23:00:00Z', 'open', ['Study Session', 'Car wash']], ['2027-02-14T23:00:00Z', 'open', ['Movie Night']], [null, 'later', []]]);
eq('missed: only weeks that are over', [tot({}, '2027-02-07').missed, tot({}, '2027-02-08').missed, tot(ANS, '2027-02-22').missed], [[], ['2027-02-01'], ['2027-02-15']]);
eq('a week sent with nothing in it is sent', tot({ '2027-02-01': { sentAt: 'x' } }, '2027-02-08').missed, []);
var none = P.totals({ cls: null, today: '2027-02-10' });
eq('nothing there yet', [none.brothers.have, none.weeks, none.missed, none.exec.need], [0, [], [], 0]);
eq('answers that are not what they should be', tot({ '2027-02-01': 'x', '2027-02-08': { chats: 'x', events: [1], alumni: 5, other: {}, note: 7 } }).brothers.have, 0);

eq('dues: not charged, in part, waived, late', [{}, { c: ['charge', 325, 'PNM dues'], p: ['payment', 30] }, { c: ['charge', 325, 'PNM dues'], p: ['payment', 300], w: ['waiver', 25] }].map(function (l) {
  var led = {}; Object.keys(l).forEach(function (k) { led[k === 'c' ? 'pnmdues_S27' : k] = { type: l[k][0], amount: l[k][1], item: l[k][2] || null, chargeId: k === 'c' ? null : 'pnmdues_S27', dueDate: k === 'c' ? '2027-04-09' : null, date: '2027-02-07' }; });
  return P.dues(O.ledgerSummary(led, {}, { asOf: '2027-02-10' }), {});
}), [{ charged: false, amount: 325, paid: 0, late: 0 }, { charged: true, amount: 325, paid: 30, late: 0 }, { charged: true, amount: 325, paid: 325, late: 0 }]);
eq('... past its due day', P.dues(O.ledgerSummary({ pnmdues_S27: { type: 'charge', item: 'PNM dues', amount: 325, dueDate: '2027-02-14', date: '2027-02-04' } }, {}, { asOf: '2027-02-20' }), {}).late > 0, true);
eq('meetings: only those with a mark, and none of another class', P.meetings(CLS, { m0: { present: true }, m1: { present: false }, m2: { present: true }, zz: { present: true } }), { have: 2, of: 3, late: 0, excused: 0, text: '' });
eq('... late counts as there, excused does not, and both are said', P.meetings(CLS, { m0: { present: true, late: true }, m1: { present: false, excused: true }, m2: { present: true } }), { have: 2, of: 3, late: 1, excused: 1, text: '1 late, 1 excused' });
eq('marks: what is stored for each button reads back as that button', P.MARKS.map(function (m) { return P.mark(P.markOf(m[0])) === m[0]; }), [true, true, true, true]);
eq('marks: older ones, a broken one, none', [P.mark({ present: true }), P.mark({ present: false }), P.mark({ present: false, late: true }), P.mark({ present: true, excused: true }), P.mark(null)], ['present', 'absent', 'absent', 'present', '']);
eq('... no marks yet', P.meetings(CLS, null), { have: 0, of: 0, late: 0, excused: 0, text: '' });

// ── The events of the calendar ──
function ics(list) { return ['BEGIN:VCALENDAR'].concat([].concat.apply([], list.map(function (e, i) { return ['BEGIN:VEVENT', 'UID:' + i, (e[0].length === 8 ? 'DTSTART;VALUE=DATE:' : 'DTSTART;TZID=America/New_York:') + e[0], 'SUMMARY:' + e[1], 'END:VEVENT']; })), ['END:VCALENDAR']).join('\r\n'); }
function offered(list, forms) { return P.fromCalendar({ entries: K.parse(ics(list)), cls: CLS, forms: forms }).map(function (e) { return (e.on ? 'x ' : '- ') + e.week.slice(5) + ' ' + e.title; }); }
eq('each on the list of its week, Monday to Sunday', offered([['20270207T190000', 'Study Session'], ['20270208T120000', 'Monday Lunch'], ['20270213', 'Home Game']]), ['x 02-01 Study Session', 'x 02-08 Monday Lunch', '- 02-08 Home Game']);
eq('not before the first week and not in the week of the initiation', offered([['20270131T190000', 'Cookout'], ['20270405T190000', 'Cookout']]), []);
eq('never offered: what is only for brothers', offered(['Chapter #4', 'Chapter #4 (Vote)', 'Voting Session #2', 'Initiation', 'Initiation set up', 'Exec Meeting', 'Officer Transition', 'Standards Board', 'Trial', 'Ritual practice', 'Bid Night', 'Vote on pledges', 'PNM Voting', 'Deliberations',
  'PNM Retreat', 'Pledge Meeting', 'No Study Session', 'Cookout (cancelled)', 'Committee Meeting', 'Finals Lock In', "Ann's Birthday"].map(function (t) { return ['20270210T190000', t]; })), []);
eq('words that only look like it are fine', offered(['Notary Workshop', 'Executive Speaker', 'Rush Hour Bowling'].map(function (t, i) { return ['2027021' + i + 'T190000', t]; })).length, 3);
var twice = [['20270210T120000', 'Study Session'], ['20270210T190000', 'Study Session'], ['20270211T190000', 'Study Session']];
eq('the same title twice on a day is one, on two days two', offered(twice).length, 2);
eq('what is on the list already is not offered again', offered(twice, { '2027-02-08': { events: { '2027-02-10_study_session': { title: 'Study' } } } }).length, 1);
eq('no class, nothing offered', P.fromCalendar({ entries: K.parse(ics(twice)), cls: null }), []);
eq('its key can be stored', P.fromCalendar({ entries: K.parse(ics([['20270210T190000', 'A/B $5 [x] #1. night']])), cls: CLS }).map(function (e) { return /[.#$\[\]\/]/.test(e.key); }), [false]);

if (!process.env.PLEDGE_TZ) {
  var r = require('child_process').spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { PLEDGE_TZ: 'Asia/Tokyo' }), encoding: 'utf8' });
  eq('the same on a phone in Tokyo', [r.status, (r.stdout || '').split('\n').filter(function (l) { return /^FAIL/.test(l); })], [0, []]);
}
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
