/**
 * Events from the chapter's Google calendar: the logic (portal/js/calendar-core.js), then Semester Setup run for real (semester.html
 * and its scripts) with the regent@ script as it is pasted (lib/regent-bench.js) behind it. Above all: what is not clear is never
 * ticked, nothing is saved before Save, an event with a roll taken is never touched, and pressing the button again finds the same events.
 * Every entry is invented; the birthday is there to be left out. Usage: node scripts/calendar-tests.js
 */
'use strict';
process.env.TZ = process.env.CAL_TZ || 'America/New_York';   // the last check runs this file as a phone in Tokyo
var fs = require('fs'), path = require('path'), vm = require('vm'), makeDb = require('./lib/memory-db.js'), page = require('./lib/open-page.js'), open = page.open, settle = page.settle, bench = require('./lib/regent-bench.js');
var pass = 0, fail = 0, core = {}; core.window = core; vm.createContext(core);
['ops-core', 'calendar-core'].forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', f + '.js'), 'utf8'), core, { filename: f + '.js' }); });
var C = core.CalendarCore, O = core.OpsCore;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function ics() { return ['BEGIN:VCALENDAR'].concat([].concat.apply([], [].slice.call(arguments).map(function (e) { return ['BEGIN:VEVENT'].concat(e, ['END:VEVENT']); })), ['END:VCALENDAR']).join('\r\n'); }
function one(uid, start, title, more) { return ['UID:' + uid, (/^\d{8}$/.test(start) ? 'DTSTART;VALUE=DATE:' : /Z$/.test(start) ? 'DTSTART:' : 'DTSTART;TZID=America/New_York:') + start, 'SUMMARY:' + title].concat(more || []); }
function dates(text, from, to) { return C.between(C.parse(text), from || '2027-01-01', to || '2027-12-31').map(function (e) { return e.day.slice(5) + (e.time ? ' ' + e.time : ''); }); }


// ── The file ──
eq('a folded line, escaped signs, a reminder and a time zone block', C.parse(['BEGIN:VCALENDAR', 'BEGIN:VTIMEZONE', 'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY', 'END:STANDARD', 'END:VTIMEZONE', 'BEGIN:VEVENT', 'DTSTART;TZID="America/New_York":20270117T200000', 'UID:a', 'SUMMARY;LANGUAGE=en:Chapter #1\\, room 1\\; bring\\n a p', '\ten \\\\ paper', 'BEGIN:VALARM', 'SUMMARY:Reminder', 'END:VALARM', 'DESCRIPTION:x\\nSUMMARY:no', 'END:VEVENT'].join('\r\n')).map(function (e) { return [e.uid, e.title, e.start]; }), [['a', 'Chapter #1, room 1; bring a pen \\ paper', { day: '2027-01-17', time: '20:00' }]]);
eq('not a calendar: nothing', [C.parse('<html>Sorry</html>'), C.parse(''), C.parse(null)], [[], [], []]);

// ── Time ──
eq('UTC in winter and in summer', dates(ics(one('a', '20270118T010000Z', 'x'), one('b', '20270315T003000Z', 'x'))), ['01-17 20:00', '03-14 20:30']);
eq('the hour before and after the clocks change', dates(ics(one('a', '20270314T065900Z', 'x'), one('b', '20270314T070000Z', 'x'), one('c', '20271107T055900Z', 'x'), one('d', '20271107T060000Z', 'x'))), ['03-14 01:59', '03-14 03:00', '11-07 01:00', '11-07 01:59']);
eq('all day has no time; midnight is 00:00', dates(ics(one('a', '20270121', 'x'), one('b', '20270122T050000Z', 'x'))), ['01-21', '01-22 00:00']);
eq('another time zone is said, not guessed', C.between(C.parse(ics(['UID:a', 'DTSTART;TZID=America/Chicago:20270121T190000', 'SUMMARY:Chapter 1'])), '2027-01-01', '2027-12-31')[0].odd, 'its time is in another time zone (America/Chicago)');

// ── Repeats ──
function weekly(rule, more, start) { return dates(ics(one('w', start || '20270117T203000', 'Chapter', ['RRULE:' + rule].concat(more || [])))); }
eq('COUNT', weekly('FREQ=WEEKLY;WKST=SU;COUNT=3;BYDAY=SU'), ['01-17 20:30', '01-24 20:30', '01-31 20:30']);
eq('UNTIL in UTC takes the last evening in; it keeps 20:30 over the clock change', weekly('FREQ=WEEKLY;UNTIL=20270329T035959Z;BYDAY=SU', [], '20270307T203000'), ['03-07 20:30', '03-14 20:30', '03-21 20:30', '03-28 20:30']);
eq('UNTIL as a day', weekly('FREQ=WEEKLY;UNTIL=20270124', [], '20270117'), ['01-17', '01-24']);
eq('two days a week, starting on the second', weekly('FREQ=WEEKLY;COUNT=4;BYDAY=TU,TH', [], '20270121T190000'), ['01-21 19:00', '01-26 19:00', '01-28 19:00', '02-02 19:00']);
eq('every other week, week from Monday or Sunday', [weekly('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO', [], '20270105T190000'), weekly('FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU', [], '20270105T190000')], [['01-05 19:00', '01-10 19:00', '01-19 19:00', '01-24 19:00'], ['01-05 19:00', '01-17 19:00', '01-19 19:00', '01-31 19:00']]);
eq('no word on the week start: Monday', weekly('FREQ=WEEKLY;INTERVAL=2;COUNT=3;BYDAY=TU,SU', [], '20270105T190000'), ['01-05 19:00', '01-10 19:00', '01-19 19:00']);
eq('dates taken out, in UTC and local; COUNT counts them', weekly('FREQ=WEEKLY;COUNT=5;BYDAY=SU', ['EXDATE;TZID=America/New_York:20270124T203000', 'EXDATE:20270201T013000Z,20270208T013000Z']), ['01-17 20:30', '02-14 20:30']);
eq('no end: only as far as asked', dates(ics(one('w', '20270117T203000', 'x', ['RRULE:FREQ=WEEKLY'])), '2027-02-01', '2027-02-14'), ['02-07 20:30', '02-14 20:30']);
eq('one of them moved, one cancelled', dates(ics(one('w', '20270117T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=4']), one('w', '20270125T010000Z', 'Chapter', ['RECURRENCE-ID;TZID=America/New_York:20270124T203000']), one('w', '20270131T203000', 'Chapter', ['RECURRENCE-ID:20270201T013000Z', 'STATUS:CANCELLED']))), ['01-17 20:30', '01-24 20:00', '02-07 20:30']);
eq('a cancelled entry is not there', dates(ics(one('a', '20270117T203000', 'x', ['STATUS:CANCELLED']))), []);
var monthly = C.between(C.parse(ics(one('m', '20270105T190000', 'Chapter', ['RRULE:FREQ=MONTHLY']))), '2027-01-01', '2027-12-31'); eq('monthly: only the first, and it says so', [monthly.length, /first date/.test(monthly[0].odd)], [1, true]);
eq('the third Sunday is not read as every Sunday', C.between(C.parse(ics(one('m', '20270117T190000', 'x', ['RRULE:FREQ=WEEKLY;BYSETPOS=1;BYDAY=SU']))), '2027-01-01', '2027-12-31').length, 1);

// ── Titles ──
function s(t) { return C.suggest(t).map(function (x) { return (x.sure ? 'x ' : '- ') + x.type + ' ' + x.title; }); }
eq('clear', ['Chapter #7', 'First Chapter', 'Chapter Meeting 3', 'Info Night #2 (Rush)', 'Speed Dating!!', 'Professional Dinner', 'PD Workshop', 'Voting Session #2', 'Initiation', 'Philanthropy Event', 'Chapter Lock-In', 'Lock In'].map(function (t) { return s(t)[0].slice(0, 9); }), ['x chapter', 'x chapter', 'x chapter', 'x rush In', 'x rush Sp', 'x rush Pr', 'x rush PD', 'x voting ', 'x initiat', 'x philant', 'x lockin ', 'x lockin ']);
eq('two in one', [s('Chapter #3 + Pinning'), s('Speed Dating (Rush) + Voting'), s('Professional Dinner (Rush) + Bid Voting'), s('Initiation (deferred PNMs) + Chapter #1')], [['x chapter Chapter 3'], ['x rush Speed Dating', '- voting Speed Dating Voting'], ['x rush Professional Dinner', '- voting Bid Voting'], ['- initiation Initiation (deferred PNMs)', '- chapter Chapter 1']]);
eq('a vote in the weekly chapter: it stays a Chapter, ticked', [s('Chapter #4 (First PNM Voting)'), s('Chapter #10 (Final Voting)'), s('Chapter #4 + PNM Voting'), s('Voting + Chapter #4').length], [['x chapter Chapter 4 (First PNM Voting)'], ['x chapter Chapter 10 (Final Voting)'], ['x chapter Chapter 4'], 1]);
eq('a title that can be either is asked, and the answer is in the reason', [s('Voting Chapter'), s('Chapter 4 PNM Voting'), /stays a Chapter.*after a rush event is a Voting Chapter/.test(C.suggest('Voting Chapter')[0].why)], [['- chapter Voting Chapter'], ['- chapter Chapter 4 PNM Voting'], true]);
eq('after a rush event it is a Voting Chapter', s('Speed Dating (Rush) + Voting Chapter')[1].slice(0, 8), '- voting');
eq('words in brackets behind a vote or a rush event are looked at', ['Voting (exec elections)', 'Rush Event (setup)', 'Info Night (Women in Engineering)', 'Chapter #5 (No chapter: formal)', 'Info Night #1 (Rush)', 'Chapter #12 (Exec elections)', 'Voting #1'].map(function (t) { return C.suggest(t)[0].sure; }), [false, false, false, false, true, true, true]);
eq('other words around it stay clear', [s('Chapter #12 (Exec elections)'), s('Chapter #4 (Pinning)')], [['x chapter Chapter 12 (Exec elections)'], ['x chapter Chapter 4 (Pinning)']]);
eq('looked at, never ticked', ['Philanthropy/Committee Fair', 'Rush chalking', 'FINALS LOCK IN 2', 'Initiation Reservation', 'Chapter photo', 'Chapter #5 (cancelled)', 'Committee meeting', 'Speed Dating and Voting', 'Initiation (optional)'].map(function (t) { var l = C.suggest(t); return l.length > 0 && l.every(function (x) { return !x.sure && x.why; }); }), [true, true, true, true, true, true, true, true, true]);
eq('left out', ["Ann's Birthday", 'Chapter Birthday', 'No Chapter (Easter)', 'PNM Chapter', 'Pledge Meeting', 'PNM Retreat', "Moe's Monday Lunch", 'Resume & LinkedIn Workshop', 'Study Session', 'Exec Meeting', 'Kentucky Home Game', 'company dinner', 'fast enterprises workshop/networking', ''].filter(function (t) { return C.suggest(t).length; }), []);

// ── The list for the officer ──
function plan(text, events, from, to) { return C.plan({ entries: C.parse(text), from: from || '2027-01-01', to: to || '2027-05-31', events: events || {} }); }
function show(p) { return p.rows.map(function (r) { return (r.on ? 'x ' : '- ') + (r.key ? '=' + r.key : r.type) + ' ' + r.date + ' ' + (r.time || ''); }); }
/** What Save writes, as js/semester.js does it: a new event, or only day, time and cal of one that is there. all: every move is ticked. */
function save(events, p, all) {
  events = JSON.parse(JSON.stringify(events));
  p.rows.forEach(function (r) {
    if (!r.on && !(all && r.key)) return;
    if (r.key) { Object.assign(events[r.key], { date: r.date, time: r.time, cal: r.cal }); return; }
    var b = O.nameKey(r.title), k = b, n = 2; while (events[k]) k = b + '_' + n++;
    events[k] = { title: r.title, date: r.date, time: r.time, type: r.type, recorded: false, cal: r.cal };
  });
  return events;
}
var c1 = one('c1', '20270118T010000Z', 'Chapter #1'), c2 = one('c2', '20270201T013000Z', 'Chapter #2'), sp = one('sp', '20270129T000000Z', 'Speed Dating (Rush) + Voting'), base = ics(c1, c2, sp, one('l', '20270130', "Ann's Birthday"), one('m', '20270131T170000Z', "Moe's"));
var p = plan(base); eq('the first time', [show(p), p.others.length], [['x chapter 2027-01-17 20:00', 'x rush 2027-01-28 19:00', '- voting 2027-01-28 19:00', 'x chapter 2027-01-31 20:30'], 1]);
p.rows[2].on = true; p.rows[2].time = '22:00'; var site = save({}, p); eq('saved', Object.keys(site), ['chapter_1', 'speed_dating', 'speed_dating_voting', 'chapter_2']);
p = plan(base, site); eq('again, nothing changed: nothing to do', [p.rows, p.gone, p.already], [[], [], 4]);
p = plan(ics(one('c1', '20270119T010000Z', 'Chapter #1'), one('c2', '20270201T000000Z', 'Chapter #2'), one('sp', '20270130T000000Z', 'Speed Dating (Rush) + Voting')), site);
eq('a moved day and a new time are changes of the same events', show(p), ['x =chapter_1 2027-01-18 20:00', 'x =speed_dating 2027-01-29 19:00', 'x =speed_dating_voting 2027-01-29 22:00', 'x =chapter_2 2027-01-31 19:00']);
eq('after that it is quiet, and each kept its key', [plan(ics(one('c1', '20270119T010000Z', 'Chapter #1'), one('c2', '20270201T000000Z', 'Chapter #2'), one('sp', '20270130T000000Z', 'Speed Dating (Rush) + Voting')), save(site, p)).rows, Object.keys(save(site, p))], [[], Object.keys(site)]);
var taken = JSON.parse(JSON.stringify(site)); taken.chapter_1.recorded = true;
p = plan(ics(one('c1', '20270119T010000Z', 'Chapter #1'), c2, sp), taken); eq('the roll was taken: never touched, whatever the calendar says', [p.rows, p.gone, p.taken], [[], [], 1]);
p = plan(ics(c2, sp), taken); eq('nor when it is gone from the calendar', [p.rows, p.gone], [[], []]);
p = plan(ics(c1, sp), site); eq('deleted on the calendar: said, never removed', [p.rows, p.gone], [[], [{ key: 'chapter_2', title: 'Chapter 2', date: '2027-01-31' }]]);
var hand = JSON.parse(JSON.stringify(site)); hand.chapter_1.date = '2027-01-19'; eq('a day changed by hand on the site is not undone', plan(base, hand).rows, []);
p = plan(ics(one('c1', '20270120T010000Z', 'Chapter #1'), c2, sp), hand); eq('and when the calendar gets the same day there is nothing to do', [p.rows, p.names, p.gone], [[], [], []]);
p = plan(ics(one('c1', '20270121T010000Z', 'Chapter #1'), c2, sp), hand); eq('and when the calendar moves to another day, the officer decides', [show(p), p.rows[0].why], [['- =chapter_1 2027-01-20 20:00'], 'Moved on the calendar. The site has it on Tue Jan 19 at 8:00 PM.']);
p = plan(ics(one('c1', '20270118T010000Z', 'Canceled: Chapter #1'), c2, sp), site); eq('a new title is said, nothing is changed', [p.rows, p.names], [[], [{ key: 'chapter_1', title: 'Chapter 1', date: '2027-01-17', calendar: 'Canceled: Chapter #1' }]]);
eq('only a word added: nothing to say', plan(ics(one('c1', '20270118T010000Z', 'Chapter #1 (Pinning)'), c2, sp), site).names, []);
p = plan(ics(one('c1', '20270619T010000Z', 'Chapter #1'), c2, sp), site); eq('moved out of the semester: said, not ticked', [show(p), /outside the semester/.test(p.rows[0].why)], [['- =chapter_1 2027-06-18 21:00'], true]);
p = plan(ics(c1, c2, sp, one('n', '20270215T013000Z', 'Chapter #3')), site); eq('new since the last time: listed, not ticked', show(p), ['- chapter 2027-02-14 20:30']);
// Typed by hand before
p = plan(base, { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-17', time: '20:00' }, bids: { title: 'Bid night', type: 'voting', date: '2027-02-02' } });
eq('same title and day: there already. Same kind under another name: asked', [show(p), p.already], [['x rush 2027-01-28 19:00', '- voting 2027-01-28 19:00', 'x chapter 2027-01-31 20:30'], 1]);
eq('another number, the same evening: the same chapter', plan(ics(c2), { x: { title: 'Chapter 3', type: 'chapter', date: '2027-01-31', time: '20:30' } }).rows, []);
p = plan(ics(c2), { x: { title: 'Chapter 2', type: 'chapter', date: '2027-01-31' } }); eq('there, but without a time: the time is offered', [show(p), p.rows[0].why], [['x =x 2027-01-31 20:30'], 'The same day, but the site has no time.']);
eq('typed on another day: offered as a move', show(plan(ics(c1), { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-24' } })), ['- =chapter_1 2027-01-17 20:00']);
eq('the same chapter as a Voting Chapter: there already', plan(ics(one('v', '20270214T180000Z', 'Chapter #4 (First PNM Voting)')), { c: { title: 'Chapter 4', type: 'voting', date: '2027-02-14', time: '13:00' } }).rows, []);
p = C.plan({ entries: C.parse(ics(one('a', '20270110T220000Z', 'Initiation'), one('b', '20270118T010000Z', 'Chapter #1'), one('c', '20261228T220000Z', 'Chapter #13'))), from: '2027-01-12', to: '2027-05-31', events: {} });
eq('up to two weeks before the first day: listed, not ticked; earlier: not there', show(p), ['- initiation 2027-01-10 17:00', 'x chapter 2027-01-17 20:00']);
eq('what is missing for a whole semester is named', p.none, ['rush', 'voting', 'philanthropy']);
eq('two with one name', show(plan(ics(one('a', '20270129T000000Z', 'Speed Dating'), one('b', '20270329T230000Z', 'Speed Dating')))), ['- rush 2027-01-28 19:00', '- rush 2027-03-29 19:00']);
eq('a weekly Chapter without numbers is fine', show(plan(ics(one('w', '20270117T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=2'])))), ['x chapter 2027-01-17 20:30', 'x chapter 2027-01-24 20:30']);
eq('two events in one evening', show(plan(ics(one('a', '20270128T190000', 'Speed Dating'), one('b', '20270128T223000', 'Voting #1')))), ['x rush 2027-01-28 19:00', 'x voting 2027-01-28 22:30']);
eq('no time on the calendar: not ticked', show(plan(ics(one('a', '20270128', 'Speed Dating')))), ['- rush 2027-01-28 ']);

// ── Made again, split, or typed before ──
var c5 = one('c5', '20270222T013000Z', 'Chapter #5'), c6 = one('c6', '20270301T013000Z', 'Chapter #6'); site = save({}, plan(ics(c5, c6)));
p = plan(ics(one('new', '20270222T013000Z', 'Chapter #5'), c6), site); eq('an entry deleted and made again, same evening: the same event, not "remove it"', [show(p), p.gone, p.already], [[], [], 2]);
p = plan(ics(one('new', '20270223T013000Z', 'Chapter #5'), c6), site); eq('made again on another day: a move of the same event', [show(p), p.gone], [['x =chapter_5 2027-02-22 20:30'], []]);
eq('really deleted: said, never removed', plan(ics(c6), site).gone.map(function (g) { return g.key; }), ['chapter_5']);
site = save({}, plan(ics(one('w', '20270117T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;UNTIL=20270215T045959Z;BYDAY=SU']))));
p = plan(ics(one('w', '20270117T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;UNTIL=20270125T045959Z;BYDAY=SU']), one('w2', '20270131T200000', 'Chapter', ['RRULE:FREQ=WEEKLY;UNTIL=20270215T045959Z;BYDAY=SU'])), site);
eq('a weekly entry split by "this and following events": the new time for the same evenings', [show(p), p.gone], [['x =chapter_3 2027-01-31 20:00', 'x =chapter_4 2027-02-07 20:00', 'x =chapter_5 2027-02-14 20:00'], []]);
p = plan(ics(one('p', '20270220', 'Philanthropy'))); p.rows[0].on = true; site = save({}, p); p = plan(ics(one('p', '20270220', 'Philanthropy Event')), site);
eq('a new title on an all day entry is not a move', [show(p), p.names.length], [[], 1]);
p = plan(ics(one('g', '20270417T230000Z', 'Gala')), { gala: { title: 'Gala', type: 'other', date: '2027-04-17', time: '19:00', cal: { id: 'g', was: '2027-04-17 19:00 Gala' } } });
eq('one the officer added from the other entries is not offered again', [p.others, p.already], [[], 1]);
eq('... and is found when it moves', show(plan(ics(one('g', '20270418T230000Z', 'Gala')), { gala: { title: 'Gala', type: 'other', date: '2027-04-17', time: '19:00', cal: { id: 'g', was: '2027-04-17 19:00 Gala' } } })), ['x =gala 2027-04-18 19:00']);
p = plan(ics(c5), { chapter_5: { title: 'Chapter 5', date: '2027-02-21', time: '19:00', type: 'chapter' } }); eq('the same evening, another start: offered', [show(p), p.rows[0].why], [['x =chapter_5 2027-02-21 20:30'], 'The same day, but the site has 7:00 PM.']);

// ── Found in review ──
eq('words that say it is not for everybody, or not then: no tick, wherever they stand', ['CANCELLED: Info Night #1 (Rush)', 'Room Reservation (Rush)', 'BBQ - optional (Rush)', 'Info Night setup (Rush)', 'Rush Set-Up (Rush)', 'Chapter #5 (not mandatory)', 'Chapter #5 (non mandatory)', 'Chapter #5 (PNMs only)', 'Chapter (Pledges)', 'Chapter #5 (rescheduled to Monday)', 'Chapter #5 (Reservation)', 'Chapter #5 (if needed)', 'Chapter #5?', 'Initiation?', 'Bid Voting - maybe'].filter(function (t) { var l = C.suggest(t); return !l.length || l.some(function (x) { return x.sure || !x.why; }); }), []);
eq('and what is clear stays ticked', ['Info Night #1 (Rush)', 'BBQ (Rush)', 'Chapter #5 (Pinning)', 'Chapter #4 (First PNM Voting)', 'Bid Voting', 'Philanthropy Event', 'Initiation'].filter(function (t) { return !C.suggest(t)[0].sure; }), []);
eq('a pledge meeting next to a chapter does not take the chapter with it', [s('Chapter #2 + PNM Meeting'), s('Chapter #4 (Pledge Meeting after)'), s('Initiation + PNM Retreat'), s('PNM Meeting'), s('Pledge Chapter (Exec)')], [['- chapter Chapter 2'], ['- chapter Chapter 4 (Pledge Meeting after)'], ['- initiation Initiation'], [], []]);
p = plan(ics(one('a', '20270118T010000Z', "Chapter #1 (Ann's birthday)"), one('b', '20270125T010000Z', "Ben's B'day + Chapter #2"), one('c', '20270126', "Cora & Dan\u2019s Birthday"), one('d', '20270127', 'Eve_Birthday'), one('e', '20270201T010000Z', 'Chapter #3'))); p.rows[0].on = true;
eq('a birthday in the title of a chapter: the chapter is listed, the name is nowhere, not in what is saved either', [show(p), /Ann|Ben|Cora|Dan|Eve|irthday|B'day/.test(JSON.stringify(p) + JSON.stringify(save({}, p))), p.rows[1].why], [['x chapter 2027-01-17 20:00', '- chapter 2027-01-24 20:00', 'x chapter 2027-01-31 20:00'], false, 'The calendar has more in this title. Look at it there.']);
eq('Bid Day and Founders Day are no birthdays', C.parse(ics(one('a', '20270118', 'Bid Day'), one('b', '20270119', 'Founders Day'))).map(function (e) { return e.title; }), ['Bid Day', 'Founders Day']);
site = save({}, plan(ics(c5, c6)));
['Chapter #5 (CANCELLED)', 'Chapter #5 (optional)', 'Chapter #5 (No chapter: formal)', 'Cancelled: Chapter #5'].forEach(function (t) { p = plan(ics(one('c5', '20270222T013000Z', t), c6), site); eq('renamed on the calendar to "' + t + '": said', [p.rows, p.names.map(function (n) { return n.calendar; })], [[], [t]]); });
p = plan(ics(one('c5', '20270221T230000Z', 'Formal (no chapter)'), c6), site); eq('renamed to something else and moved: no tick, and what it is called now', [show(p), p.rows[0].why], [['- =chapter_5 2027-02-21 18:00'], 'Moved on the calendar. The site has it on Sun Feb 21 at 8:30 PM. The calendar calls it "Formal (no chapter)" now.']);
p = plan(ics(one('c5', '20270224T013000Z', 'Chapter #5 (moved)'), c6), site); eq('a move that says "moved" is looked at', show(p), ['- =chapter_5 2027-02-23 20:30']);
p = plan(ics(one('c5', '20270224T013000Z', 'Chapter #5 (Pinning)'), c6), site); eq('a move with a harmless word added is ticked', show(p), ['x =chapter_5 2027-02-23 20:30']);
var six = { chapter_6: { title: 'Chapter 6', type: 'chapter', date: '2027-02-21', time: '20:30' } }, room = one('x', '20270221T220000Z', 'Chapter Room Reservation');
p = plan(ics(room, c5), six); eq('a room reservation does not take the place of the chapter of that evening', [show(p), p.already], [['- chapter 2027-02-21 17:00'], 1]);
p = plan(ics(room), six); eq('alone it may be the chapter, but is not ticked', show(p), ['- =chapter_6 2027-02-21 17:00']);
six.chapter_6.recorded = true; p = plan(ics(room, c5), six); eq('the roll of that evening is taken: no second chapter is ticked', [show(p), p.taken], [['- chapter 2027-02-21 17:00'], 1]);
sp = one('sp', '20270129T000000Z', 'Speed Dating (Rush) + Voting'); ev = { a: { title: 'Speed Dating', type: 'rush', date: '2027-01-28', time: '19:00' }, b: { title: 'Speed Dating Voting', type: 'voting', date: '2027-01-28', time: '22:30' } };
p = plan(ics(sp), ev); eq('a vote typed by hand keeps its time', [show(p), p.already], [[], 2]);
p = plan(ics(one('sp', '20270130T000000Z', 'Speed Dating (Rush) + Voting')), ev); eq('also when the evening moves', p.rows.map(function (r) { return r.key + ' ' + r.date + ' ' + r.time; }), ['a 2027-01-29 19:00', 'b 2027-01-29 22:30']);
p = plan(ics(one('p', '20270220', 'Philanthropy Event')), { p: { title: 'Philanthropy Event', type: 'philanthropy', time: '10:00' } }); eq('an all day entry does not take the time away: typed by hand', [p.rows[0].date, p.rows[0].time], ['2027-02-20', '10:00']);
ev = { p: { title: 'Philanthropy Event', type: 'philanthropy', date: '2027-02-20', time: '10:00', cal: { id: 'p', was: '2027-02-20  Philanthropy Event' } } };
p = plan(ics(one('p', '20270227', 'Philanthropy Event')), ev); eq('... and read in, then moved', [p.rows[0].date, p.rows[0].time], ['2027-02-27', '10:00']);
p = plan(ics(one('w', '20270117T203000', 'Chapter Meeting', ['RRULE:FREQ=WEEKLY;COUNT=4;BYDAY=SU']))); site = save({}, p); eq('a weekly "Chapter Meeting" is like a weekly "Chapter"', show(p).filter(function (r) { return r[0] !== 'x'; }), []);
p = plan(ics(one('w', '20270117T203000', 'Chapter Meeting', ['RRULE:FREQ=WEEKLY;COUNT=5;BYDAY=SU', 'EXDATE:20270131T203000'])), site); eq('... one evening off and one more at the end is not a move', [show(p), p.gone.length], [['- chapter 2027-02-14 20:30'], 1]);
eq('a monthly entry says so, also when the title is not clear', /^Not sure what this is\. Look at it: it repeats/.test(plan(ics(one('m', '20270113T190000', 'Philanthropy Committee', ['RRULE:FREQ=MONTHLY']))).rows[0].why), true);
eq('one that began last semester and still runs is named; one that ended, a birthday and a readable one are not', plan(ics(one('m', '20260909T190000', 'Philanthropy Committee', ['RRULE:FREQ=MONTHLY']), one('n', '20260909T190000', 'Rush Committee', ['RRULE:FREQ=MONTHLY;UNTIL=20261130T000000Z']), one('o', '20260909T190000', 'Social Committee', ['RRULE:FREQ=MONTHLY;COUNT=3']), one('b', '20200909', "Ann's Birthday", ['RRULE:FREQ=YEARLY']), one('w', '20260909T190000', 'Chapter', ['RRULE:FREQ=WEEKLY']))).unread, ['Philanthropy Committee']);

eq('a word like that behind the "+" counts for the whole title', ['Chapter #3 + Pinning (CANCELLED)', 'Chapter #3 + Pinning - cancelled', 'Speed Dating (Rush) + Voting - CANCELLED', 'Info Night #1 (Rush) + Dinner (optional)', 'Chapter #3 + Voting (if needed)'].filter(function (t) { return C.suggest(t).some(function (x) { return x.sure || !x.why; }); }), []);
eq('and "Chapter #3 + Pinning" stays ticked', C.suggest('Chapter #3 + Pinning')[0].sure, true);
// Its entry was deleted: another one of that name is the same event only when nothing speaks against it
var april = one('i', '20270410T220000Z', 'Initiation'), jan = one('d', '20270110T220000Z', 'Initiation (deferred PNMs) + Chapter #1');
site = save({}, plan(ics(april))); p = plan(ics(jan), site);
eq('the initiation is not moved to the deferred one in January', [show(p)[0], p.rows[0].why], ['- =initiation 2027-01-10 17:00', 'The site has it on Sat Apr 10 at 6:00 PM, which is not on the calendar any more. The calendar calls it "Initiation (deferred PNMs) + Chapter #1" now.']);
p = plan(ics(one('j', '20270409T220000Z', 'Initiation (setup)')), site); eq('nor to its setup', show(p), ['- =initiation 2027-04-09 18:00']);
p = plan(ics(one('j', '20261229T220000Z', 'Initiation')), site); eq('nor to a day before the semester', show(p), ['- =initiation 2026-12-29 17:00']);
p = plan(ics(one('j', '20270411T220000Z', 'Initiation')), site); eq('made again with a clear title: ticked, and it does not ask to tick it', [show(p), p.rows[0].why], [['x =initiation 2027-04-11 18:00'], 'The site has it on Sat Apr 10 at 6:00 PM, which is not on the calendar any more.']);
site = save({}, plan(ics(c5))); p = plan(ics(one('x5', '20270224T013000Z', 'Chapter #5 (CANCELLED)')), site); eq('a chapter made again as cancelled is not ticked', show(p), ['- =chapter_5 2027-02-23 20:30']);
site = save({}, plan(ics(one('sp', '20270129T000000Z', 'Speed Dating (Rush) + Voting')))); p = plan(ics(one('s2', '20270130T000000Z', 'Speed Dating (Rush) (CANCELLED) + Voting')), site); eq('nor is its vote', show(p).filter(function (r) { return r[0] === 'x'; }), []);
// One entry that becomes two events
site = save({}, plan(ics(c5))); var both = ics(one('c5', '20270222T013000Z', 'Initiation + Chapter #5')); p = plan(both, site);
eq('a chapter that got an initiation: only the initiation is new', [p.rows.map(function (r) { return (r.on ? 'x ' : '- ') + r.type + ' ' + r.title + ' ' + r.cal.id; }), p.already, p.none.indexOf('initiation')], [['- initiation Initiation c5+2'], 1, -1]);
p.rows[0].on = true; site = save(site, p); p = plan(both, site); eq('and after Save both are known', [p.rows, p.already, p.names, p.gone], [[], 2, [], []]);
site = save({}, plan(ics(c5))); site.chapter_5.recorded = true; p = plan(ics(one('n5', '20270222T013000Z', 'Initiation + Chapter #5')), site);
eq('made again after the roll was taken: the chapter says it is on the site', [show(p), /The site already has Chapter 5 on Sun Feb 21 at 8:30 PM\. Is it the same\?$/.test(p.rows.filter(function (r) { return r.type === 'chapter'; })[0].why)], [['- initiation 2027-02-21 20:30', '- chapter 2027-02-21 20:30'], true]);
site = save({}, plan(ics(april))); p = plan(ics(april, one('d', '20270117T220000Z', 'Initiation (deferred PNMs)')), site); eq('a second one of a name says what the site has, behind its own reason', p.rows[0].why, 'Read the title: does everyone have to be there? The site already has Initiation on Sat Apr 10 at 6:00 PM. Is it the same?');
// The calendar has come to where the site is
ev = { p: { title: 'Philanthropy Event', type: 'philanthropy', date: '2027-02-20', time: '10:00', cal: { id: 'p', was: '2027-02-20  Philanthropy Event' } } };
p = plan(ics(one('p', '20270220T150000Z', 'Philanthropy Event')), ev); eq('an entry that gets the time typed on the site: nothing to do', [p.rows, p.already], [[], 1]);
p = plan(ics(sp)); p.rows.forEach(function (r) { r.on = true; }); site = save({}, p); site[Object.keys(site).filter(function (k) { return site[k].type === 'voting'; })[0]].time = '22:30';
p = plan(ics(one('sp', '20270128T233000Z', 'Speed Dating (Rush) + Voting')), site); eq('an evening that starts earlier moves the event, not its vote', [show(p), p.already], [['x =speed_dating 2027-01-28 18:30'], 1]);
// Birthdays behind other signs
p = plan(ics(one('a', '20270208T013000Z', "Chapter #3 - Ann's Birthday"), one('b', '20270213T000000Z', "Speed Dating (Rush) - Ann's bday"), one('c', '20270222T013000Z', "Chapter #5, Ann and Ben's birthday"), one('d', '20270301T013000Z', "Chapter #8 \u2013 Ann Smith (birthday)"), one('e', '20270308T013000Z', "Ann & Ben's birthday: Chapter #9")));
eq('the event stays, unticked, and no name does', [show(p), p.rows.map(function (r) { return r.title; }), /Ann|Ben|Smith|irthday|bday/.test(JSON.stringify(p))], [['- chapter 2027-02-07 20:30', '- rush 2027-02-12 19:00', '- chapter 2027-02-21 20:30', '- chapter 2027-02-28 20:30', '- chapter 2027-03-07 20:30'], ['Chapter 3', 'Speed Dating', 'Chapter 5', 'Chapter 8', 'Chapter 9'], false]);

// ── Never two of one kind on one evening ──
function why(p, i) { return (p.rows[i || 0] || {}).why; }
var on21 = { title: 'Chapter 5', type: 'chapter', date: '2027-02-21', time: '20:30', cal: { id: 'c5', was: '2027-02-21 20:30 Chapter #5' } }, to23 = one('c5', '20270224T013000Z', 'Chapter #5');
function typed(title, type, date, time, more) { return Object.assign({ title: title, type: type, date: date, time: time }, more); }
[['the same chapter typed by hand on the new day', typed('Chapter 5', 'chapter', '2027-02-23', '20:30')], ['another chapter', typed('Chapter 6', 'chapter', '2027-02-23', '20:30')], ['one with the roll taken', typed('Chapter 5', 'chapter', '2027-02-23', '20:30', { recorded: true })]].forEach(function (t) {
  p = plan(ics(to23), { chapter_5: on21, x: t[1] }); eq('a move to a day that has ' + t[0] + ': not ticked, and said', [show(p), why(p), p.extra], [['- =chapter_5 2027-02-23 20:30'], 'Moved on the calendar. The site has it on Sun Feb 21 at 8:30 PM. The site already has ' + t[1].title + ' on Tue Feb 23 at 8:30 PM. Is it the same?', []]);
});
p = plan(ics(one('i', '20270411T200000Z', 'Initiation')), { i: typed('Initiation', 'initiation', '2027-04-10', '16:00', { cal: { id: 'i', was: '2027-04-10 16:00 Initiation' } }), j: typed('Initiation', 'initiation', '2027-04-11', '16:00') }); eq('the same for an initiation', show(p), ['- =i 2027-04-11 16:00']);
ev = { chapter_5: on21, chapter_6: typed('Chapter 6', 'chapter', '2027-02-28', '20:30', { cal: { id: 'c6', was: '2027-02-28 20:30 Chapter #6' } }) };
p = plan(ics(one('c5', '20270301T013000Z', 'Chapter #5'), one('c6', '20270222T013000Z', 'Chapter #6')), ev); eq('two chapters that change places are both ticked', show(p), ['x =chapter_6 2027-02-21 20:30', 'x =chapter_5 2027-02-28 20:30']);
p = plan(ics(one('c5', '20270301T013000Z', 'Chapter #5'), one('c6', '20270308T013000Z', 'Chapter #6 (tentative)')), ev); eq('the second one may not go: then the first one cannot come', show(p), ['- =chapter_5 2027-02-28 20:30', '- =chapter_6 2027-03-07 20:30']);
p = plan(ics(one('c5', '20270310T013000Z', 'Chapter #5'), one('c6', '20270310T013000Z', 'Chapter #6')), ev); eq('both to one day: neither', show(p).map(function (r) { return r[0]; }), ['-', '-']);
var week = one('w', '20270207T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=3']), vote4 = one('v', '20270214T130000', 'Chapter #4 (First PNM Voting)');
p = plan(ics(week, vote4)); eq('a weekly chapter and a chapter of its own on one Sunday: neither, and each names the other', [show(p), why(p, 1), why(p, 2)], [['x chapter 2027-02-07 20:30', '- chapter 2027-02-14 13:00', '- chapter 2027-02-14 20:30', 'x chapter 2027-02-21 20:30'], 'The calendar also has "Chapter" that day.', 'The calendar also has "Chapter 4 (First PNM Voting)" that day.']);
p = plan(ics(week, vote4), { a: typed('Chapter 1', 'chapter', '2027-02-07', '20:30'), b: typed('Chapter 2', 'chapter', '2027-02-14', '20:30'), c: typed('Chapter 3', 'chapter', '2027-02-21', '20:30') }); eq('also when the site has the weekly one', [show(p), why(p)], [['- chapter 2027-02-14 13:00'], 'The site already has Chapter 2 on Sun Feb 14 at 8:30 PM. Is it the same?']);
p = plan(ics(week, one('v', '20270214T203000', 'Chapter #5 (Pinning)')), { a: typed('Chapter 5', 'chapter', '2027-02-14', '20:30', { recorded: true }) }); eq('or its roll was taken', show(p), ['x chapter 2027-02-07 20:30', '- chapter 2027-02-14 20:30', 'x chapter 2027-02-21 20:30']);
p = plan(ics(one('a', '20270201T013000Z', 'Chapter #3 (PNM Voting)'), one('b', '20270201T013000Z', 'PNM Voting'))); eq('a vote on the evening of a chapter is part of it: only the chapter is ticked', show(p), ['x chapter 2027-01-31 20:30', '- voting 2027-01-31 20:30']);
p = plan(ics(one('b', '20270129T020000Z', 'Bid Voting')), { v: typed('Voting Chapter 1', 'voting', '2027-01-28', '21:00') }); eq('the calendar has that vote under another name: asked, and not said to be missing', [show(p), p.extra], [['- voting 2027-01-28 21:00'], []]);
p = plan(ics(week), { a: typed('Chapter 1', 'chapter', '2027-02-08', '20:30', { recorded: true }), b: typed('Chapter 2', 'chapter', '2027-02-14', '20:30') }); eq('a chapter typed on the Monday instead of the Sunday is asked about, also with its roll taken', [show(p), why(p)], [['- chapter 2027-02-07 20:30', 'x chapter 2027-02-21 20:30'], 'The site already has Chapter 1 on Mon Feb 8 at 8:30 PM. Is it the same?']);
p = plan(ics(one('a', '20270223T013000Z', 'Chapter #7')), { x: typed('Chapter 6', 'chapter', '2027-02-21', '20:30') }); eq('also under the next number', show(p), ['- chapter 2027-02-22 20:30']);
p = plan(ics(one('a', '20270223T013000Z', 'Chapter #7')), { x: typed('Voting Chapter 1', 'voting', '2027-02-25', '21:00'), y: typed('Chapter 6', 'chapter', '2027-02-14', '20:30') }); eq('a voting session or a chapter of another week does not matter', show(p), ['x chapter 2027-02-22 20:30']);
[['Philanthropy Event', 'philanthropy', 'Philanthropy Event'], ['Speed Dating', 'rush', 'Speed Dating (Rush)']].forEach(function (t) {
  p = plan(ics(one('a', '20270417T140000Z', t[2])), { x: typed(t[0], t[1], '2027-02-20', '10:00', { recorded: true }) }); eq('a second event of a name whose first one was typed by hand and has its roll is listed: ' + t[0], [show(p), why(p), p.taken], [['- ' + t[1] + ' 2027-04-17 10:00'], 'The site already has ' + t[0] + ' on Sat Feb 20 at 10:00 AM. Is it the same?', 0]);
});
p = plan(ics(one('a', '20270220T150000Z', 'Philanthropy Event')), { x: typed('Philanthropy Event', 'philanthropy', '2027-02-20', '10:00', { recorded: true }) }); eq('the one of that day is not', [p.rows, p.taken], [[], 1]);
site = save({}, plan(ics(week))); p = plan(ics(week, one('w', '20270214T203000', 'Initiation + Chapter #5', ['RECURRENCE-ID;TZID=America/New_York:20270214T203000'])), site); eq('an initiation put into one date of the weekly chapter is listed', [p.rows.map(function (r) { return [r.title, r.on, r.date]; }), p.none.indexOf('initiation')], [[['Initiation', false, '2027-02-14']], -1]);
eq('after it is saved, nothing', plan(ics(week, one('w', '20270214T203000', 'Initiation + Chapter #5', ['RECURRENCE-ID;TZID=America/New_York:20270214T203000'])), save(site, (p.rows[0].on = true, p))).rows, []);
p = plan(ics(one('c5', '20270222T013000Z', 'Initiation + Chapter #6')), { chapter_5: on21 }); eq('also when the number changed with it', p.rows.map(function (r) { return r.title; }), ['Initiation']);
site = save({}, plan(ics(one('ph', '20270220T150000Z', 'Philanthropy Event')))); p = plan(ics(one('ph', '20270227', 'Philanthropy Event')), site); eq('a move to a day without a time: not ticked, the old time is only a suggestion', [show(p), /The calendar gives no time\.$/.test(why(p))], [['- =philanthropy_event 2027-02-27 10:00'], true]);
// ── The calendar did not change, or does not say it ──
p = plan(ics(week)); site = save({}, p); Object.keys(site).forEach(function (k) { if (site[k].date === '2027-02-14') site[k].time = '13:00'; });
var halves = [one('w', '20270207T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=1']), one('w2', '20270214T203000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=2'])];
p = plan(ics(halves[0], halves[1]), site); eq('a series cut in two, days and times as before: a time set by hand stays', [p.rows, p.gone, p.already], [[], [], 3]);
p = plan(ics(halves[0], one('w2', '20270214T200000', 'Chapter', ['RRULE:FREQ=WEEKLY;COUNT=2'])), site); eq('with a new time: ticked only where nobody changed it', show(p), ['- =chapter_2 2027-02-14 20:00', 'x =chapter_3 2027-02-21 20:00']);
p = plan(ics(one('c5', '20270221T230000Z', 'Initiation + Chapter #5')), { chapter_5: on21 }); eq('a chapter that now comes after an initiation keeps its own time', [p.rows.map(function (r) { return r.title; }), p.already], [['Initiation'], 1]);
sp = one('sp', '20270129T000000Z', 'Speed Dating (Rush) + Voting');
p = plan(ics(sp), { v: typed('Speed Dating Voting', 'voting', '2027-01-28', null) }); eq('a vote without a time does not get the one of the rush event', show(p), ['x rush 2027-01-28 19:00']);
p = plan(ics(sp), { v: typed('Speed Dating Voting', 'voting', undefined, null) }); eq('nor one without a day', p.rows.filter(function (r) { return r.key; }).map(function (r) { return [r.date, r.time]; }), [['2027-01-28', null]]);
ev = { chapter_2: typed('Chapter 2', 'chapter', '2027-01-31', '20:30', { cal: { id: 'x', was: '2027-01-31 20:30 Chapter #2 + PNM Meeting' } }) };
p = plan(ics(one('x', '20270202T013000Z', 'Chapter #2 + PNM Meeting (CANCELLED)')), ev); eq('cancelled is seen next to an older word like that, moved', [show(p), /The calendar calls it "Chapter #2 \+ PNM Meeting \(CANCELLED\)" now\.$/.test(why(p))], [['- =chapter_2 2027-02-01 20:30'], true]);
p = plan(ics(one('x', '20270201T013000Z', 'Chapter #2 + PNM Meeting (CANCELLED)')), ev); eq('... or not', [p.rows, p.names.length], [[], 1]);
// ── Birthdays ──
site = save({}, plan(ics(one('c8', '20270301T013000Z', 'Chapter #8'))));
["Chapter #8 (Ann's birthday) - CANCELLED", "CANCELLED: Chapter #8 (Ann's birthday)", "Chapter #8 (Ann's birthday), cancelled"].forEach(function (t) {
  p = plan(ics(one('c8', '20270302T013000Z', t)), site); var q = plan(ics(one('c8', '20270301T013000Z', t)), site);
  eq('cancelled is seen next to a birthday: ' + t, [show(p), /cancelled\)" now/i.test(why(p)), q.rows, q.names.length, /Ann|irthday/.test(JSON.stringify([p, q]))], [['- =chapter_8 2027-03-01 20:30'], true, [], 1, false]);
});
p = plan(ics.apply(null, ["Chapter #5 Ann & Ben's birthday", "Chapter #6 (Ann & Ben) birthdays", "Chapter #7 Ann Smith (birthday)", "Chapter #7 (Ann Smith) - birthday", "Chapter #8 for Ann and Ben's birthday", "Chapter #9 | Ann & Ben's birthday", "Chapter Voting Ann & Ben's birthday", "Ann's B Day", "ANN'S BIRTHDAYYY", "Chapter #3 - Ann's B Day"].map(function (t, i) { return one('n' + i, '202702' + (10 + i) + 'T193000', t); })));
eq('no name gets through, however it is written', [/Ann|ANN|Ben|Smith/.test(JSON.stringify(p)), p.rows.map(function (r) { return (r.on ? 'x ' : '- ') + r.title; }), p.others], [false, ['- Chapter 7', '- Chapter 3'], []]);
eq('days that are no birthday stay', C.parse(ics.apply(null, ['Bid Day', 'Founders Day', 'Plan B Day', 'Rush Days'].map(function (t, i) { return one('n' + i, '2027021' + i, t); }))).map(function (e) { return e.title; }), ['Bid Day', 'Founders Day', 'Plan B Day', 'Rush Days']);

// ── Made-up calendars that change at random, read again after every change: what must never happen ──
if (!process.env.CAL_TZ) (function () {
  var seed = 7, uid = 0, bad = {}, runs = 0;
  function rnd() { seed = (seed + 0x6D2B79F5) | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function upTo(n) { return Math.floor(rnd() * n); }
  function pick(a) { return a[upTo(a.length)]; }
  function two(n) { return ('0' + n).slice(-2); }
  function day(n) { return new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10); }
  function stampOf(e, i) { return day(e.d + 7 * (i || 0)).replace(/-/g, '') + 'T' + two(e.h) + '3000'; }
  var titles = ['Chapter #1', 'Chapter #2', 'Chapter #3', 'Chapter #4 (Pinning)', 'Chapter Meeting', 'Info Night #1 (Rush)', 'Speed Dating (Rush) + Voting', 'Initiation', 'Initiation + Chapter #5', 'Philanthropy Event', 'Lock In', 'Bid Voting', 'Rush Event', 'Gala', 'Chapter Room Reservation', "Chapter #6 (Ben's bday)"];
  var words = [' (Pinning)', ' (CANCELLED)', ' (optional)', ' - rescheduled', ' + PNM Meeting', " - Ann's birthday"];
  function entry() { var e = { u: 'u' + uid++, t: pick(titles), d: upTo(125), h: 12 + upTo(11) }; if (rnd() < 0.2) { e.t = pick(['Chapter', 'Chapter Meeting', 'Info Night (Rush)']); e.n = 3 + upTo(6); } return e; }
  function file(all) { return ics.apply(null, all.map(function (e) { return one(e.u, stampOf(e), e.t, e.n ? ['RRULE:FREQ=WEEKLY;COUNT=' + e.n] : []); })); }
  function chapter(ev) { return ev.type === 'chapter' || (ev.type === 'voting' && /chapter/i.test(ev.title)); }
  function note(what, x) { if (!bad[what]) bad[what] = x; }
  for (var r = 0; r < 250; r++) {
    var all = [], ev = {}, hand = {}, i;
    for (i = 0; i < 3 + upTo(8); i++) all.push(entry());
    if (rnd() < 0.4) ev.typed = { title: pick(['Chapter 2', 'Initiation', 'Info Night 1', 'Speed Dating Voting']), type: 'chapter', date: day(10 + upTo(110)), time: '19:00' };
    if (ev.typed) ev.typed.type = { C: 'chapter', I: 'rush', S: 'voting' }[ev.typed.title[0]]; if (ev.typed && ev.typed.title === 'Initiation') ev.typed.type = 'initiation';
    for (var round = 0; round < 4; round++) {
      var text = file(all), q = plan(text, ev, '2027-01-11', '2027-05-07'), next = save(ev, q), ks = Object.keys(next); runs++;
      q.rows.forEach(function (x) {
        if (x.on && /cancel|optional|resched|reserv/i.test(x.cal.was)) note('ticked though the title speaks against it', x);
        if (!x.on && !x.why) note('no tick and no reason', x);
        if (x.on && x.key && hand[x.key] && hand[x.key] !== ev[x.key].cal.was.split(' ').slice(0, 2).join(' ')) note('ticked over a change by hand', x);
      });
      ks.forEach(function (a, n) { ks.slice(n + 1).forEach(function (b) {
        var A = next[a], B = next[b]; if (!A.date || A.date !== B.date || (ev[a] && ev[b] && ev[a].date === ev[b].date)) return;
        if (C.sameKey(A.title) === C.sameKey(B.title) || (chapter(A) && chapter(B))) note('two of one kind on one evening after Save', [A, B]);
      }); });
      Object.keys(ev).forEach(function (k) { if (ev[k].recorded && JSON.stringify(ev[k]) !== JSON.stringify(next[k])) note('changed after its roll was taken', k); });
      if (/Ann|Ben|irthday|bday/.test(JSON.stringify(q))) note('a name', q);
      if (plan(text, next, '2027-01-11', '2027-05-07').rows.some(function (x) { return x.on; })) note('still ticked after Save', show(q));
      ev = next;
      ks.forEach(function (k) { if (rnd() < 0.04) ev[k].recorded = true; else if (ev[k].cal && !ev[k].recorded && rnd() < 0.06) { ev[k].time = two(12 + upTo(11)) + ':15'; hand[k] = ev[k].date + ' ' + ev[k].time; } });
      for (i = 0; i < 1 + upTo(3); i++) {
        var e = pick(all), what = upTo(7);
        if (what === 0) e.d += pick([-1, 1, 7]); else if (what === 1) e.h = 12 + upTo(11); else if (what === 2) e.t += pick(words); else if (what === 3 && all.length > 1) all.splice(all.indexOf(e), 1);
        else if (what === 4) e.u = 'u' + uid++; else if (what === 5) { e.u = 'u' + uid++; e.d += pick([1, 2, -1]); } else all.push(entry());
      }
    }
  }
  eq('1,000 readings of 250 calendars', [runs, bad], [1000, {}]);
}());

// ── A whole spring: every kind of entry the chapter writes ──
var SPRING = ics(one('i', '20270110T220000Z', 'Initiation (deferred PNMs) + Chapter #1'), one('l', '20270113T000000Z', 'Chapter Lock-In'), one('s1', '20270118T010000Z', 'Chapter #1'), one('b', '20270120', "Ann's Birthday"),
  one('r1', '20270120T003000Z', 'Info Night #1 (Rush)'), one('r2', '20270129T000000Z', 'Speed Dating (Rush) + Voting'), one('s2', '20270201T013000Z', 'Chapter #2'), one('s3', '20270208T013000Z', 'Chapter #3 + Pinning'), one('s4', '20270214T180000Z', 'Chapter #4 (First PNM Voting)'),
  one('m', '20270125T170000Z', "Moe's Monday Lunch", ['RRULE:FREQ=WEEKLY;COUNT=3']), one('s5', '20270222T013000Z', 'Chapter #5'), one('s6', '20270426T003000Z', 'Chapter #12 (Last Chapter)'));
p = plan(SPRING, {}, '2027-01-11', '2027-05-07');
eq('what is ticked and what is not', show(p), ['- initiation 2027-01-10 17:00', '- chapter 2027-01-10 17:00', 'x lockin 2027-01-12 19:00', '- chapter 2027-01-17 20:00', 'x rush 2027-01-19 19:30', 'x rush 2027-01-28 19:00', '- voting 2027-01-28 19:00', 'x chapter 2027-01-31 20:30', 'x chapter 2027-02-07 20:30', 'x chapter 2027-02-14 13:00', 'x chapter 2027-02-21 20:30', 'x chapter 2027-04-25 20:30']);
eq('every one that is not ticked says why, and the ticked ones say nothing', p.rows.filter(function (r) { return r.on === !!r.why; }), []);
eq('no birthday anywhere', /Ann|irthday/.test(JSON.stringify(p)), false);
eq('weeks without a chapter, and what a semester always has', [p.gaps, p.none], [['2027-01-24', '2027-02-28', '2027-03-07', '2027-03-14', '2027-03-21', '2027-03-28', '2027-04-04', '2027-04-11', '2027-04-18'], ['philanthropy']]);
eq('the last day typed too early is noticed', plan(SPRING, {}, '2027-01-11', '2027-04-23').after, [{ title: 'Chapter #12 (Last Chapter)', date: '2027-04-25' }]);

// The weekly meetings filled in by hand first, with other numbers, the calendar second
var ev = {}, n = 0; ['2027-01-17', '2027-01-24', '2027-01-31', '2027-02-07', '2027-02-14', '2027-02-21'].forEach(function (d) { n++; ev['chapter_' + n] = { title: 'Chapter ' + n, date: d, time: '19:00', type: 'chapter', recorded: false }; });
p = plan(SPRING, ev, '2027-01-11', '2027-05-07');
eq('no chapter leaves its evening, whatever its number', p.rows.filter(function (r) { return r.key && ev[r.key].date !== r.date; }), []);
eq('each takes the time of the calendar', p.rows.filter(function (r) { return r.key; }).map(function (r) { return r.key + ' ' + r.time; }), ['chapter_1 20:00', 'chapter_3 20:30', 'chapter_4 20:30', 'chapter_5 13:00', 'chapter_6 20:30']);
eq('the evening the calendar does not have is said, and the other numbers', [p.extra, p.names.length], [[{ key: 'chapter_2', title: 'Chapter 2', date: '2027-01-24' }], 4]);
// What a wrong match would do to a brother: excused on January 31, absent without a word on February 21
var after = save(ev, p, true), marks = {}; Object.keys(after).forEach(function (k) { after[k].recorded = true; marks[k] = { u: { present: after[k].date !== '2027-01-31' && after[k].date !== '2027-02-21' } }; });
var d = O.computeDemerits('u', { events: after, attendance: marks, excuses: { x: { eventId: 'chapter_3', status: 'approved', kind: 'absent' } } }, {}, { term: 'S27' });
eq('his excuse stays with its evening: one excused, one free', [d.attendanceDemerits, d.perType.chapter.unexcused, d.perType.chapter.excused], [0, 1, 1]);

// ── The page ──
function world(more) {
  return Object.assign({ settings: { currentTerm: 'S27' }, terms: { S27: { label: 'Spring 2027', startDate: '2027-01-11', endDate: '2027-05-07' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, SC: { name: 'Sam Scribe', role: 'brother', status: 'active', perms: { attendance: true } }, TE: { name: 'Tess Tech', role: 'brother', status: 'active', perms: { settings: true } } },
    directory: { AD: { name: 'Ada Admin', status: 'active' }, SC: { name: 'Sam Scribe', status: 'active' } } }, more);
}
/** The page on that database, the regent@ script as it is pasted behind it. text: the calendar file, or the status code Google answers with. */
async function setup(db, uid, text, o) {
  db.live = true;
  var g = bench.gateway({ ics: text }), posts = [];
  var p = await open('semester', db, uid, Object.assign({ now: '2027-01-12T15:00:00Z', before: function (box) {
    box.firebase.auth = function () { return { currentUser: { uid: uid, getIdToken: function () { return Promise.resolve('tok-' + uid); } } }; };
    box.fetch = function (url, q) { posts.push(JSON.parse(q.body)); return Promise.resolve({ json: function () { return Promise.resolve(o && o.reply ? o.reply : g.post(JSON.parse(q.body))); } }); };
  } }, o));
  p.gate = g; p.posts = posts;
  p.rows = function () { return p.all('#draft-tbody tr').filter(function (r) { return r.getAttribute('data-i') !== null; }); };
  p.list = function () { return p.rows().map(function (r) { var t = r.querySelector('.d-title'); return (r.querySelector('.d-on').checked ? 'x ' : '- ') + (t ? '[' + t.value + ']' : r.querySelector('strong').textContent); }); };
  p.row = function (title) { return p.rows().filter(function (r) { var t = r.querySelector('.d-title'); return (t ? t.value : r.querySelector('strong').textContent) === title; })[0]; };
  p.tick = function (title, on) { var b = p.row(title).querySelector('.d-on'); b.checked = on; b.fire('change'); };
  p.type = function (title, cls, value) { var b = p.row(title).querySelector(cls); b.value = value; b.fire(cls === '.d-title' ? 'input' : 'change'); return settle(); };
  p.notes = function () { return p.all('#cal-notes li').map(function (l) { return l.textContent; }); };
  return p;
}
(async function () {
  var db, p, g, was;
  db = makeDb(world()); p = await setup(db, 'SC', SPRING); was = db.get('events');
  eq('the page says which semester', p.text('cal-term'), 'Spring 2027');
  await p.click('btn-cal');
  eq('the list, with ticks', p.list(), ['- Initiation (deferred PNMs)', '- Chapter 1', 'x Chapter Lock-In', '- Chapter 1', 'x Info Night 1', 'x Speed Dating', '- Speed Dating Voting', 'x Chapter 2', 'x Chapter 3', 'x Chapter 4 (First PNM Voting)', 'x Chapter 5', 'x Chapter 12 (Last Chapter)']);
  eq('what it says, and nothing is saved yet', [p.text('cal-status'), db.get('events'), p.asked], ['Spring 2027: 8 ticked, 4 to look at. Nothing is saved until you press Save.', was, []]);
  eq('a line reads like a line: day, time, type, and the reason under the title', [p.row('Chapter Lock-In').querySelectorAll('.d-meta').map(function (c) { return c.textContent; }), p.row('Initiation (deferred PNMs)').querySelector('.d-why').textContent], [['Tue Jan 12', '7:00 PM', 'Lock In'], 'Read the title: does everyone have to be there?']);
  eq('what is missing is said', p.notes(), ['Not found on the calendar: Philanthropy Event. If there is one, add a row.', 'No chapter in the weeks of Sun Jan 24, Sun Feb 28, Sun Mar 7, Sun Mar 14, Sun Mar 21, Sun Mar 28, Sun Apr 4, Sun Apr 11 and Sun Apr 18.']);
  eq('the others: no birthday', [p.text('cal-others').indexOf('3 other entries on the calendar, without demerits') === 0, /irthday/.test(p.text('cal-others')), p.all('.cal-add-one').length], [true, false, 3]);
  eq('the page asked for the calendar of Home, by its id', [p.posts.length, p.posts[0].action, /^c_\w+@group\.calendar\.google\.com$/.test(p.posts[0].calendar)], [1, 'readCalendar', true]);
  // Changing it, then saving
  await p.click(p.row('Speed Dating Voting').querySelector('.d-edit'));
  eq('edit opens that one line', p.list().filter(function (t) { return /\[/.test(t); }), ['- [Speed Dating Voting]']);
  await p.type('Speed Dating Voting', '.d-time', '22:30'); p.tick('Speed Dating Voting', true); p.tick('Chapter Lock-In', false);
  await p.click('btn-draft-create');
  eq('saved: only what is ticked, and the rest stays in the list', [p.text('draft-status'), Object.keys(db.get('events/S27')).sort(), p.list()], ['Created 8 events.', ['chapter_12_last_chapter', 'chapter_2', 'chapter_3', 'chapter_4_first_pnm_voting', 'chapter_5', 'info_night_1', 'speed_dating', 'speed_dating_voting'], ['- Initiation (deferred PNMs)', '- Chapter 1', '- Chapter Lock-In', '- Chapter 1']]);
  was = db.get('events/S27/speed_dating_voting');
  eq('what is stored', [was.title, was.date, was.time, was.type, was.recorded, was.cal, was.createdBy], ['Speed Dating Voting', '2027-01-28', '22:30', 'voting', false, { id: 'r2+2', was: '2027-01-28 19:00 Speed Dating (Rush) + Voting' }, 'SC']);
  eq('and the change log', Object.keys(db.get('changeLog/S27')).map(function (k) { return db.get('changeLog/S27/' + k + '/detail'); }), ['Scheduled 8 events from Semester Setup']);
  await p.click('btn-cal');
  eq('again: asked first, and only what is not on the site, unticked', [p.asked.length, p.list(), p.text('cal-status')], [1, ['- Initiation (deferred PNMs)', '- Chapter 1', '- Chapter Lock-In', '- Chapter 1'], 'Spring 2027: 0 ticked, 4 to look at. Nothing is saved until you press Save. 8 are on the site already.']);
  p.answer = function () { return false; }; await p.click('btn-cal'); eq('No: the calendar is not even read', [p.posts.length, p.list().length], [2, 4]); p.answer = null;

  // Later in the semester: one moved, one deleted, one with its roll taken
  db.put('events/S27/chapter_2/recorded', true); db.put('excuseFlags/S27/chapter_3', { A: 'approved', B: 'pending' });
  g = SPRING.replace('20270201T013000Z', '20270202T013000Z').replace('20270208T013000Z', '20270209T003000Z').replace(ics(one('s5', '20270222T013000Z', 'Chapter #5')).split('\r\n').slice(1, -1).join('\r\n') + '\r\n', '');
  p = await setup(db, 'AD', g); await p.click('btn-cal');
  eq('the move is ticked, says where it was and how many excuses it takes along; the taken roll is left alone', [p.list().filter(function (t) { return /Chapter [23]/.test(t); }), p.row('Chapter 3').querySelector('.d-why').textContent, p.row('Chapter 3').querySelector('.d-edit')],
    [['x Chapter 3'], 'Moved on the calendar. The site has it on Sun Feb 7 at 8:30 PM. 2 excuse requests are filed for it. They stay with it: tell Standards when the new day changes something.', null]);
  eq('the deleted one is said', p.notes().filter(function (t) { return /Chapter 5/.test(t); }), ['"Chapter 5" (Sun Feb 21) is not on the calendar any more. If it is off, remove it under "On the site".']);
  was = db.get('events/S27/chapter_3'); await p.click('btn-draft-create'); g = db.get('events/S27/chapter_3');
  eq('only the day, the time and the note of the calendar are written', [p.text('draft-status'), g.date, g.time, g.cal.was, g.title === was.title && g.type === was.type && g.createdBy === 'SC' && g.updatedBy === 'AD', db.get('events/S27/chapter_2/date'), db.get('events/S27/chapter_5/title')], ['Moved 1 event.', '2027-02-08', '19:30', '2027-02-08 19:30 Chapter #3 + Pinning', true, '2027-01-31', 'Chapter 5']);
  eq('the log says what moved', /Moved Chapter 3 to 2027-02-08 from Semester Setup/.test(JSON.stringify(db.get('changeLog/S27'))), true);

  // Between reading and saving the site changes
  db = makeDb(world({ events: { S27: { chapter_2: { title: 'Chapter 2', type: 'chapter', date: '2027-01-30', time: '20:30', cal: { id: 's2', was: '2027-01-30 20:30 Chapter #2' } } } } }));
  g = ics(one('s2', '20270201T013000Z', 'Chapter #2'), one('s3', '20270208T013000Z', 'Chapter #3'));
  p = await setup(db, 'AD', g); await p.click('btn-cal'); p.tick('Chapter 3', true);
  await p.ops.db.ref('events/S27/chapter_2/recorded').set(true); await p.ops.db.ref('events/S27/chapter_3').set({ title: 'Chapter 3', type: 'chapter', date: '2027-02-07', cal: { id: 's3', was: 'x' } }); await settle();
  await p.click('btn-draft-create');
  eq('the roll was taken and the other one saved by somebody else: nothing is written, and it says so', [db.get('events/S27/chapter_2/date'), Object.keys(db.get('events/S27')), /^Nothing was saved: the site has changed/.test(p.text('draft-status')), p.$('btn-draft-create').disabled], ['2027-01-30', ['chapter_2', 'chapter_3'], true, false]);

  // Changed on the site by hand after the list was made
  db = makeDb(world({ events: { S27: { chapter_2: { title: 'Chapter 2', type: 'chapter', date: '2027-01-30', time: '20:30', cal: { id: 's2', was: '2027-01-30 20:30 Chapter #2' } } } } }));
  p = await setup(db, 'AD', g); await p.click('btn-cal'); await p.ops.db.ref('events/S27/chapter_2').update({ date: '2027-02-02', time: '19:00' }); await settle(); p.tick('Chapter 3', false); await p.click('btn-draft-create');
  eq('an older move is not written over it', [db.get('events/S27/chapter_2/date'), db.get('events/S27/chapter_2/time'), /^Nothing was saved: the site has changed/.test(p.text('draft-status'))], ['2027-02-02', '19:00', true]);
  // The same events added by somebody else without the calendar
  db = makeDb(world()); p = await setup(db, 'AD', ics(one('s2', '20270201T013000Z', 'Chapter #2'), one('i', '20270410T220000Z', 'Initiation'), one('b', '20270413T230000Z', 'Bid Voting'))); await p.click('btn-cal');
  await p.ops.db.ref('events/S27').update({ chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-31', time: '19:00' }, initiation: { title: 'Initiation', type: 'initiation', date: '2027-04-10', time: '18:00' } }); await settle(); await p.click('btn-draft-create');
  eq('are not made a second time', [Object.keys(db.get('events/S27')).sort(), p.text('draft-status')], [['bid_voting', 'chapter_1', 'initiation'], 'Created 1 event. 2 left alone: the site has changed since the list was made.']);
  db = makeDb(world()); p = await setup(db, 'AD', ics(one('a', '20270201T170000Z', 'Rush Event'), one('b', '20270201T230000Z', 'Rush Event'))); await p.click('btn-cal'); eq('two of one name on one day: asked', p.list(), ['- Rush Event', '- Rush Event']);
  p.rows()[0].querySelector('.d-on').checked = true; p.rows()[0].querySelector('.d-on').fire('change'); await p.click('btn-draft-create'); p.tick('Rush Event', true); await p.click('btn-draft-create');
  eq('ticked one after the other, both are saved', Object.keys(db.get('events/S27')).map(function (k) { return db.get('events/S27/' + k + '/time'); }), ['12:00', '18:00']);

  // A chapter that was on the site already is moved by hand to the day of a new row
  db = makeDb(world({ events: { S27: { chapter_4: { title: 'Chapter 4', type: 'chapter', date: '2027-02-14', time: '19:00' } } } })); p = await setup(db, 'AD', ics(one('c5', '20270217T003000Z', 'Chapter #5'))); await p.click('btn-cal'); p.tick('Chapter 5', true);
  await p.ops.db.ref('events/S27/chapter_4').update({ date: '2027-02-16', time: '19:30' }); await settle(); await p.click('btn-draft-create');
  eq('no second chapter that evening', [Object.keys(db.get('events/S27')), /^Nothing was saved: the site has changed/.test(p.text('draft-status'))], [['chapter_4'], true]);
  // The chapter that moves is typed by hand on its new day by somebody else, before Save
  db = makeDb(world({ events: { S27: { chapter_5: { title: 'Chapter 5', type: 'chapter', date: '2027-02-21', time: '20:30', cal: { id: 'c5', was: '2027-02-21 20:30 Chapter #5' } } } } })); p = await setup(db, 'AD', ics(one('c5', '20270224T013000Z', 'Chapter #5'))); await p.click('btn-cal'); eq('a move is listed with its tick', p.list(), ['x Chapter 5']);
  await p.ops.db.ref('events/S27/chapter_5_2').set({ title: 'Chapter 5', type: 'chapter', date: '2027-02-23', time: '20:30' }); await settle(); await p.click('btn-draft-create');
  eq('and is not written next to it', [db.get('events/S27/chapter_5/date'), /^Nothing was saved: the site has changed/.test(p.text('draft-status'))], ['2027-02-21', true]);
  await p.click('btn-cal'); eq('the old answer goes when the list is made again', [p.text('draft-status'), p.list()], ['', ['- Chapter 5']]);
  // Two chapters move on by a week. Before Save the second one is changed: it stays, so the first one cannot go to its day either
  for (var how of [{ time: '20:00' }, { recorded: true }, null]) {
    db = makeDb(world({ events: { S27: { chapter_4: { title: 'Chapter 4', type: 'chapter', date: '2027-02-14', time: '19:00', cal: { id: 'c4', was: '2027-02-14 19:00 Chapter #4' } }, chapter_5: { title: 'Chapter 5', type: 'chapter', date: '2027-02-21', time: '19:00', cal: { id: 'c5', was: '2027-02-21 19:00 Chapter #5' } } } } }));
    p = await setup(db, 'AD', ics(one('c4', '20270222T000000Z', 'Chapter #4'), one('c5', '20270301T000000Z', 'Chapter #5'))); await p.click('btn-cal'); eq('both moves are ticked', p.list(), ['x Chapter 4', 'x Chapter 5']);
    if (how) await p.ops.db.ref('events/S27/chapter_5').update(how); await settle(); await p.click('btn-draft-create');
    eq('a chain of moves, ' + JSON.stringify(how), [db.get('events/S27/chapter_4/date'), db.get('events/S27/chapter_5/date'), p.text('draft-status').slice(0, 17)], how ? ['2027-02-14', '2027-02-21', 'Nothing was saved'] : ['2027-02-21', '2027-02-28', 'Moved 2 events.']);
  }
  // Weekly meetings by hand on days that are only in the list, without a tick
  p = await setup(makeDb(world({})), 'AD', ics(one('a', '20270118T013000Z', 'Chapter #1 (optional)'))); await p.click('btn-cal');
  p.$('wk-first').value = p.$('wk-last').value = '2027-01-17'; p.$('wk-day').value = '0'; p.$('wk-skip').value = ''; await p.click('btn-wk-fill'); eq('it does not say they are scheduled', [p.text('draft-status'), p.list()], ['Nothing was added: those days have a chapter already, on the site or in the list.', ['- Chapter 1 (optional)']]);
  // Weekly meetings after the calendar: the day a chapter is moving to counts
  db = makeDb(world({ events: { S27: { chapter_2: { title: 'Chapter 2', type: 'chapter', date: '2027-02-21', time: '20:30', cal: { id: 'c2', was: '2027-02-21 20:30 Chapter #2' } } } } })); p = await setup(db, 'AD', ics(one('c2', '20270301T013000Z', 'Chapter #2'))); await p.click('btn-cal');
  p.$('wk-first').value = '2027-02-28'; p.$('wk-last').value = '2027-03-14'; p.$('wk-day').value = '0'; p.$('wk-skip').value = ''; await p.click('btn-wk-fill');
  eq('no weekly meeting is added on it', p.rows().map(function (r) { return r.querySelectorAll('.d-meta')[0].textContent; }), ['Sun Feb 28', 'Sun Mar 7', 'Sun Mar 14']);
  // An other entry that somebody typed by hand
  db = makeDb(world({ events: { S27: { gala: { title: 'Gala', type: 'other', date: '2027-04-17', time: '19:00' } } } })); p = await setup(db, 'AD', ics(one('g', '20270417T230000Z', 'Gala'), one('h', '20270418T230000Z', 'Picnic'))); await p.click('btn-cal');
  eq('is on the site, and cannot be added again', p.all('.cal-add-one').map(function (b) { return b.textContent + ' ' + b.disabled; }), ['on the site true', 'add to the list false']);

  // An entry without demerits that has some after all
  db = makeDb(world()); p = await setup(db, 'AD', ics(one('g', '20270417T230000Z', 'Gala'))); await p.click('btn-cal');
  await p.click(p.all('.cal-add-one')[0]); eq('it comes in open, without a type', [p.list(), p.row('Gala').querySelector('.d-type').value, p.all('.cal-add-one')[0].disabled], [['x [Gala]'], '', true]);
  await p.click(p.row('Gala').querySelector('.d-del')); eq('taken out again: its button is back', [p.all('.cal-add-one')[0].disabled, p.all('.cal-add-one')[0].textContent], [false, 'add to the list']); await p.click(p.all('.cal-add-one')[0]);
  await p.click('btn-draft-create'); eq('no type: not saved', [p.text('draft-status'), db.get('events')], ['Pick a type for every event that is ticked.', null]);
  await p.type('Gala', '.d-type', 'other'); await p.click('btn-draft-create'); eq('with one: saved', [p.text('draft-status'), db.get('events/S27/gala/type'), db.get('events/S27/gala/cal/id'), p.text('cal-status'), p.all('.cal-add-one')[0].textContent], ['Created 1 event.', 'other', 'g', '', 'on the site']);

  // An event removed earlier, and one of the same name now
  db = makeDb(world({ excuseFlags: { S27: { chapter_2: { A: 'approved' } } } })); g = ics(one('s2', '20270201T013000Z', 'Chapter #2'));
  p = await setup(db, 'AD', g); await p.click('btn-cal'); p.answer = function () { return false; }; await p.click('btn-draft-create');
  eq('it asks whether it is the same. No: it starts without the old requests', [p.asked.length, /1 excuse request was filed/.test(p.asked[0]), Object.keys(db.get('events/S27'))], [1, true, ['chapter_2_2']]);
  db = makeDb(world({ excuseFlags: { S27: { chapter_2: { A: 'approved' } } } })); p = await setup(db, 'AD', g); await p.click('btn-cal'); await p.click('btn-draft-create');
  eq('Yes: they count for it', Object.keys(db.get('events/S27')), ['chapter_2']);
  await p.click(p.all('.ev-del')[0]); eq('removing one with requests says so', /One excuse request is filed for it/.test(p.asked[p.asked.length - 1]), true);
  db = makeDb(world({ excuseFlags: { S27: { rush_1: { A: 'approved' } } } })); p = await open('attendance', db, 'AD'); p.answer = function () { return false; }; p.$('ev-title').value = 'Rush 1'; await p.click('btn-add-event');
  eq('the Attendance page asks the same', [p.asked.length, Object.keys(db.get('events/S27'))], [1, ['rush_1_2']]);

  // When it cannot be read
  async function told(uid, text, o) { var d = makeDb(world()), q = await setup(d, uid, text, o); await q.click('btn-cal'); return [q.text('cal-status'), q.rows().length, q.$('btn-cal').disabled, d.get('events')]; }
  function no(text) { return [text, 0, false, null]; }
  eq('the calendar is not public', await told('AD', 404), no('The chapter calendar is not public, so the site cannot read it. In Google Calendar, signed in as regent@: the settings of the calendar, "Make available to public".'));
  eq('Google is down', await told('AD', 503), no('Google Calendar did not answer (503). Try again in a minute.'));
  eq('an empty calendar does not call every event deleted', await told('AD', ics()), no('The calendar is empty, so nothing was changed here.'));
  eq('the script is older than the page', await told('AD', SPRING, { reply: { ok: false, code: 'bad-request', error: 'Unknown action.' } }), no('The site cannot read the calendar yet: the regent@ script has to be updated first. Until then, fill in the weekly meetings by hand.'));
  eq('the next semester has begun and was not started', await told('AD', SPRING, { now: '2027-08-20T15:00:00Z' }), no('Fall 2027 has not been started yet. Get its events once it is.'));
  db = makeDb(world()); p = await setup(db, 'AD', SPRING, { now: '2027-08-20T15:00:00Z' }); db.put('settings/currentTerm', 'F27'); await p.click('btn-cal'); eq('it was started on another computer: reload', [/reload/i.test(p.text('cal-status')), /has not been started/.test(p.text('cal-status'))], [true, false]);
  db = makeDb(world({ portalLinks: { calendarUrl: 'https://calendar.google.com/calendar/embed?src=other%40example.com' } })); p = await setup(db, 'AD', SPRING); await p.click('btn-cal'); eq('another calendar on the Portal Links page is the one it reads', p.posts[0].calendar, 'other@example.com');
  db = makeDb(world({ terms: { S27: { label: 'Spring 2027' } } })); p = await setup(db, 'AD', SPRING); await p.click('btn-cal'); eq('no dates stored: the usual ones for that semester', p.rows().length, 12);
  p = await setup(makeDb(world()), 'TE', SPRING); eq('an officer who may not save events sees that at once, not after an hour of work', [p.hidden('sched-tools'), p.hidden('sched-no')], [true, false]);
  p = await setup(makeDb(world()), 'SC', SPRING); eq('the Scribe may', [p.hidden('sched-tools'), p.hidden('sched-no')], [false, true]);
  // While it is being read
  db = makeDb(world()); db.stalled = function (kind, path) { return kind === 'once' && path === 'portalLinks'; }; p = await setup(db, 'AD', SPRING); await p.click('btn-cal');
  eq('while it reads: no second press, no Save', [p.$('btn-cal').disabled, p.$('btn-draft-create').disabled, p.text('cal-status')], [true, true, 'Reading the calendar…']);
  await p.click('btn-draft-add'); p.type('', '.d-title', 'Car Smash'); db.stalled = false; db.resume(); await settle();
  eq('a row typed meanwhile is still there', [p.list().length, p.list().filter(function (t) { return /Car Smash/.test(t); })], [13, ['x [Car Smash]']]);
  db = makeDb(world()); db.stalled = function (kind, path) { return kind === 'once' && path === 'portalLinks'; }; p = await setup(db, 'AD', ics(one('s1', '20270118T010000Z', 'Chapter #1'), one('s2', '20270201T013000Z', 'Chapter #2'))); await p.click('btn-cal');
  p.$('wk-first').value = '2027-01-17'; p.$('wk-last').value = '2027-01-31'; p.$('wk-day').value = '0'; p.$('wk-skip').value = ''; await p.click('btn-wk-fill'); was = p.list().length; db.stalled = false; db.resume(); await settle();
  eq('weekly meetings filled in meanwhile are not there twice', [was, p.rows().map(function (r) { return r.querySelectorAll('.d-meta')[0].textContent + ' ' + r.querySelectorAll('.d-meta')[1].textContent; })], [3, ['Sun Jan 17 8:00 PM', 'Sun Jan 24 7:00 PM', 'Sun Jan 31 8:30 PM']]);
  await p.click('btn-draft-clear'); eq('Clear list clears what was said about it', [p.rows().length, p.text('cal-status'), p.hidden('cal-notes')], [0, '', true]);
  db = makeDb(world()); db.stalled = function (kind, path) { return kind === 'once' && path === 'events/S27'; }; p = await setup(db, 'AD', SPRING); await p.click('btn-cal'); eq('not before the events of the site are in', p.text('cal-status'), 'The events are still loading. Try again in a few seconds.');
  // Titles are text, never markup
  p = await setup(makeDb(world()), 'AD', ics(one('x', '20270201T013000Z', 'Chapter #2 (<img src=x onerror=alert(1)>)'), one('y', '20270417T230000Z', '<img src=y>'))); await p.click('btn-cal');
  eq('a title with markup in it stays text', [p.all('#draft-tbody img').length, p.all('#cal-others img').length, p.all('#cal-notes img').length, p.rows().length], [0, 0, 0, 1]);

  // A phone on the other side of the world gives the same list
  if (!process.env.CAL_TZ) { var r = require('child_process').spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { CAL_TZ: 'Asia/Tokyo' }), encoding: 'utf8' }); eq('the same on a phone in Tokyo', [r.status, (r.stdout || '').slice(0, 600)], [0, r.stdout]); }
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
