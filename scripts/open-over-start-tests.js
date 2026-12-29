#!/usr/bin/env node
/**
 * Pages left open while Semester Setup starts the next semester (PortalOps.requireSameTerm): every page that saves something
 * for the current semester asks which one it is right before the save. When another one has started, when the question is
 * refused and when nothing answers, nothing is written, what was typed stays, and the page says so. Two taps meanwhile save
 * once. What belongs to a closed semester (a late entry, an excuse request) can still be decided. Also half demerits, and the
 * names of the semesters on these pages. The roll itself is in attendance-tests.js.
 * Real pages and scripts on the small test DOM and an in-memory database; invented names. Never touches the live database.
 * Usage: node scripts/open-over-start-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), settle = Page.settle, pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world() {
  return { settings: { currentTerm: 'S27', policy: { dues: { amount: 250, pnmAmount: 325, demeritsIfLate: 3 } } },
    terms: { F26: { label: 'Fall 2026', status: 'closed', closedAt: '2026-12-20' }, S27: { startDate: '2027-01-11', duesDueDate: '2027-03-01' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, A: { name: 'Ann Example', role: 'user', status: 'active' } },
    directory: { AD: { name: 'Ada Admin', status: 'active' }, A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Sample', status: 'active' } },
    events: { S27: { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-02-28' } } } };
}
function start(db) { db.put('settings/currentTerm', 'F27'); db.put('terms/F27', { startDate: '2027-08-15' }); }
function asks(kind, path) { return kind === 'once' && path === 'settings/currentTerm'; }
function saves(s) { return s.writes.filter(function (w) { return !/^(changeLog|serviceBoard|pdBoard)/.test(w); }).length; }
function changed(db, was) { var now = db.get(''); delete now.changeLog; delete now.serviceBoard; delete now.pdBoard; delete was.changeLog; delete was.serviceBoard; delete was.pdBoard; return JSON.stringify(now) !== JSON.stringify(was); }
/** The page, opened in Spring 2027. s.writes: every write it tried; s.ring(): the time a wait allows has passed; s.types: the answer to every prompt. */
async function open(page, uid, w, now) {
  var s = { db: makeDb(w || world()), writes: [], timers: [], no: null, types: 'why' }, n = 0;
  s.db.fails = function (kind, path) { if (kind !== 'once') s.writes.push(path); return !!s.no && s.no(kind, path); };
  s.ring = function () { s.timers.splice(0).forEach(function (t) { t.f(); }); return settle(); };
  s.p = await Page.open(page, s.db, uid, { now: now || '2027-02-20T15:00:00Z', globals: { prompt: function () { return s.types; },
    setTimeout: function (f, ms) { s.timers.push({ id: ++n, f: f, ms: ms }); return n; }, clearTimeout: function (id) { s.timers = s.timers.filter(function (t) { return t.id !== id; }); } } });
  s.timers = []; s.writes = [];
  return s;
}
/** A tap as a browser takes it: a locked button does nothing. */
function tap(p, el) { el = typeof el === 'string' ? p.$(el) : el; return el.disabled ? settle() : p.click(el); }
function fill(p, v) { Object.keys(v).forEach(function (id) { p.$(id).value = v[id]; }); }
function shown(p, v) { return Object.keys(v).every(function (id) { return p.$(id).value === v[id]; }); }
function tickBox(p, sel, uid) { p.all(sel).forEach(function (c) { if (c.getAttribute('data-uid') === uid) { c.checked = true; c.fire('change'); } }); }
function pick(p, sel, data) { return p.all(sel).filter(function (e) { return Object.keys(data).every(function (k) { return e.getAttribute('data-' + k) === data[k]; }); })[0]; }

var STARTED = 'Fall 2027 has started. Reload this page, then send it again.', SILENT = 'No answer from the site, so nothing was saved. Check your connection and try again.', REFUSED = 'The semester could not be checked, so nothing was saved. Try again.';
// Hours from the semester that is over: after a reload they are refused for their date, so nobody is told to send them again.
var TOO_LATE = 'Fall 2027 has started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.';

// Every button that saves for the current semester: what is filled in, where it says how it went, and what is there afterwards.
var FORMS = [
  { name: 'Request an excuse', page: 'excuse', uid: 'A', v: { 'x-event-text': 'Retreat', 'x-reason': 'A family wedding', 'x-event-date': '2027-02-27' }, more: function (p) { p.$('x-unlisted').checked = true; }, button: 'btn-send', status: 'x-status', done: 'Sent to Standards.', at: 'excuses/S27/A' },
  { name: 'Log service hours', page: 'log-service', uid: 'A', v: { 'sv-event': 'Food bank', 'sv-hours': '2', 'sv-kind': 'external', 'sv-vouch': 'Ben Sample', 'sv-notes': 'Sorted cans', 'sv-date': '2027-02-18' }, button: 'btn-send', status: 'sv-status', over: TOO_LATE, done: 'Submitted. The Community Service Chair will review it.', at: 'service/S27/A' },
  { name: 'Log PD hours', page: 'log-pd', uid: 'A', v: { 'pd-kind': 'workshop', 'pd-title': 'Acme talk', 'pd-vouch': 'Ben Sample', 'pd-notes': 'Two speakers', 'pd-date': '2027-02-18' }, button: 'btn-send', status: 'pd-status', over: TOO_LATE, done: 'Submitted. The PD chair will review it.', at: 'pdHours/S27/A' },
  { name: 'Attendance, a new event', page: 'attendance', uid: 'AD', v: { 'ev-title': 'Rush 1' }, button: 'btn-add-event', status: 'ev-status', done: 'Added.', at: 'events/S27', had: 1 },
  { name: 'Demerits, an adjustment', page: 'standards-board', uid: 'AD', v: { 'adj-uid': 'A', 'adj-points': '4.5', 'adj-reason': 'Phone at chapter' }, button: 'btn-adj', status: 'adj-status', done: 'Added.', at: 'adjustments/S27/A' },
  { name: 'Treasurer, a trip', page: 'treasurer', uid: 'AD', v: { 'fee-item': 'BEWE', 'fee-amount': '135' }, more: function (p) { tickBox(p, '.fee-cb', 'A'); }, button: 'btn-charge-fee', status: 'fee-status', done: 'Charged 1.', at: 'ledger/S27/A' },
  { name: 'Treasurer, dues for everyone', page: 'treasurer', uid: 'AD', v: { 'tr-due': '2027-03-05' }, button: 'btn-charge-dues', status: 'tr-status', done: 'Charged 3.', at: 'ledger/S27' , count: 3 },
  { name: 'Service hours, credit an event', page: 'service', uid: 'AD', v: { 'bk-event': 'Build day', 'bk-hours': '3', 'bk-kind': 'internal', 'bk-date': '2027-02-14' }, more: function (p) { tickBox(p, '.bk-cb', 'A'); }, button: 'btn-bulk', status: 'bk-status', done: 'Credited 1.', at: 'service/S27/A' },
  { name: 'PD hours, credit an event', page: 'pd-hours', uid: 'AD', v: { 'bk-event': 'Acme talk', 'bk-hours': '1', 'bk-kind': 'workshop', 'bk-date': '2027-02-14' }, more: function (p) { tickBox(p, '.bk-cb', 'A'); }, button: 'btn-bulk', status: 'bk-status', done: 'Credited 1.', at: 'pdHours/S27/A' },
  { name: 'Marshal, a new pledge class', page: 'marshal', uid: 'AD', v: { 'pc-label': 'Spring 2027 PC', 'pc-time': 'Sundays 7 PM' }, more: function (p) { pick(p, '.pc-d', { i: '0', f: 'date' }).value = '2027-02-04'; }, button: 'btn-pc-save', status: 'pc-status', done: 'Created.', at: 'pledgeClasses' }
];

async function form(f) {
  async function ready() { var s = await open(f.page, f.uid); fill(s.p, f.v); if (f.more) f.more(s.p); s.was = s.db.get(''); return s; }
  function there(s) { return Object.keys(s.db.get(f.at) || {}).length - (f.had || 0); }
  var many = f.count || 1, s;

  s = await ready(); s.db.stalled = asks; await tap(s.p, f.button);
  eq(f.name + ': locked while the semester is checked, nothing saved yet', [s.p.$(f.button).disabled, saves(s)], [true, 0]);
  await tap(s.p, f.button); await s.p.click(f.button); s.db.resume(); await settle();
  eq(f.name + ': pressed three times, saved once', [there(s), saves(s), s.p.text(f.status), !!s.p.$(f.button).disabled], [many, 1, f.done, false]);
  eq(f.name + ': the wait is over with the answer', s.timers.length, 0);

  s = await ready(); start(s.db); s.was = s.db.get(''); await tap(s.p, f.button);
  eq(f.name + ', open over Start: nothing is written, it says why, and what was typed is still there', [changed(s.db, s.was), saves(s), s.p.text(f.status), shown(s.p, f.v), !!s.p.$(f.button).disabled], [false, 0, f.over || STARTED, true, false]);

  s = await ready(); s.no = asks; await tap(s.p, f.button);
  eq(f.name + ', the question is refused', [saves(s), s.p.text(f.status), shown(s.p, f.v), !!s.p.$(f.button).disabled], [0, REFUSED, true, false]);

  s = await ready(); s.db.stalled = asks; await tap(s.p, f.button); await s.ring();
  eq(f.name + ', no connection: it says so instead of waiting for good', [saves(s), s.p.text(f.status), shown(s.p, f.v), !!s.p.$(f.button).disabled], [0, SILENT, true, false]);
  s.db.resume(); await settle();
  eq(f.name + ', the connection comes back: nothing is sent behind their back', saves(s), 0);
  await tap(s.p, f.button);
  eq(f.name + ', pressed again: saved once', [there(s), saves(s), s.p.text(f.status)], [many, 1, f.done]);
}

(async function () {
  var s, p, w, x, f, was;
  for (f of FORMS) await form(f);

  // ── Hours dated after August 1 but before the first day of the semester that started: refused after a reload as well ──
  for (f of FORMS.filter(function (x) { return x.over === TOO_LATE; })) {
    var dateBox = Object.keys(f.v).filter(function (k) { return /-date$/.test(k); })[0];
    async function sent(day, first, no) {
      s = await open(f.page, f.uid, null, '2027-08-20T15:00:00Z'); fill(s.p, f.v); s.p.$(dateBox).value = day; if (f.more) f.more(s.p);
      start(s.db); s.db.put('terms/F27', first ? { startDate: first } : null); s.no = no || null; await tap(s.p, f.button);
      return [s.p.text(f.status), saves(s), !!s.p.$(f.button).disabled];
    }
    eq(f.name + ', dated before the first day: nobody is told to send it again', await sent('2027-08-05', '2027-08-15'), [TOO_LATE, 0, false]);
    eq(f.name + ', dated on the first day: that can be sent again', await sent('2027-08-15', '2027-08-15'), [STARTED, 0, false]);
    eq(f.name + ', no first day stored, or it cannot be read: August 1 counts', [await sent('2027-08-05', null), await sent('2027-07-31', null), await sent('2027-07-31', '2027-08-15', function (kind, path) { return kind === 'once' && path === 'terms/F27'; })],
      [[STARTED, 0, false], [TOO_LATE, 0, false], [TOO_LATE, 0, false]]);
    s = await open(f.page, f.uid, null, '2027-08-20T15:00:00Z'); fill(s.p, f.v); s.p.$(dateBox).value = '2027-07-31'; start(s.db); s.db.stalled = function (kind, path) { return kind === 'once' && path === 'terms/F27'; };
    await tap(s.p, f.button); x = s.p.$(f.button).disabled; await s.ring();
    eq(f.name + ', the first day never comes: it answers after the wait', [x, s.p.text(f.status), !!s.p.$(f.button).disabled], [true, TOO_LATE, false]);
  }

  // ── A pledge who is initiated after Start: the hours he did before it still count for that ──
  function hours(n, day) { var o = {}; for (var i = 0; i < n; i++) o['h' + i] = { eventName: 'Event ' + day + i, hours: 2, date: day, status: 'approved', countsAsEvent: true }; return o; }
  function late(status) {
    w = world(); w.users.P = { name: 'Pat Pledge', role: status === 'pnm' ? 'pnm' : 'user', status: status }; w.directory.P = { name: 'Pat Pledge', status: status };
    w.pledgeClasses = { f: { label: 'Fall 2026 PC', termId: 'F26', startDate: '2026-09-17' } }; w.pledges = { P: { classId: 'f', startDate: '2026-09-17', nationalExam: { passed: true }, chapterExam: { passed: true } } };
    w.service = { F26: { P: hours(3, '2026-10-03') }, S27: { P: hours(1, '2027-02-06') } }; return w;   // h0 in both: one is not taken for the other
  }
  function ready(p) { return /(\d+\/(?:12|8))/.exec(p.all('#rd-tbody td').filter(function (c) { return c.getAttribute('data-label') === 'Hours'; })[0].textContent)[1]; }
  s = await open('marshal', 'AD', late('pnm')); eq('Marshal: the hours of both semesters', ready(s.p), '8/8');
  w = late('active'); w.pledges.P.initiatedAt = '2027-01-10'; s = await open('marshal', 'AD', w); eq('... initiated January 10: what he does as a brother afterwards does not count', ready(s.p), '6/8');
  w = late('pnm'); w.pledgeClasses.f.termId = 'S27'; s = await open('marshal', 'AD', w); eq('... a class typed in only after Start: his first day decides, as on Stats', ready(s.p), '8/8');
  w = late('pnm'); w.pledges.P.startDate = '2027-01-20'; s = await open('marshal', 'AD', w); eq('... who began this semester: only this one, and the 12 hours of this one', ready(s.p), '2/12');
  s = { db: makeDb(late('pnm')) }; s.db.fails = function (kind, path) { return path === 'service/F26'; }; s.p = await Page.open('marshal', s.db, 'AD', {}); eq('... last semester cannot be read: the page still works, with this one', ready(s.p), '2/8');

  // ── Marshal: the marks of a meeting ──
  function twoClasses() { w = late('pnm'); w.users.N = { name: 'Nia New', role: 'pnm', status: 'pnm' }; w.directory.N = { name: 'Nia New', status: 'pnm' }; w.pledges.N = { classId: 's', startDate: '2027-02-01' };
    w.pledgeClasses.f.meetings = { m0: { title: 'Meeting 0', order: 0 }, m1: { title: 'Meeting 1', order: 1 } }; w.pledgeClasses.s = { label: 'Spring 2027 PC', termId: 'S27', startDate: '2027-02-01', meetings: { m0: { title: 'Meeting 0', order: 0 } } };
    w.pledgeAttendance = { s: { m0: { N: { present: true } } } }; return w; }
  function marked(p, uid) { return p.all('.mk').filter(function (b) { return b.getAttribute('data-uid') === uid && b.className.split(' ').indexOf('selected') !== -1; }).map(function (b) { return b.textContent; }).join(); }
  function mark(p, uid, v) { return p.click(pick(p, '.mk', { uid: uid, v: v })); }
  function choose(p, id, v) { p.$(id).value = v; p.$(id).fire('change'); return settle(); }
  s = await open('marshal', 'AD', twoClasses()); x = s.p.$('pc-select').value; w = twoClasses(); w.pledgeClasses.s.startDate = '2026-02-01'; s = await open('marshal', 'AD', w);
  eq('Marshal opens the class that began last, not the last one by name', [x, s.p.$('pc-select').value], ['s', 'f']);
  s = await open('marshal', 'AD', twoClasses()); await choose(s.p, 'pc-select', 'f'); await mark(s.p, 'P', 'present');
  eq('Marshal: Present stays marked', marked(s.p, 'P'), 'Present');
  x = pick(s.p, '.exam', { uid: 'P', e: 'chapterExam' }); x.checked = false; x.fire('change'); await settle(); eq('... also when an exam is ticked before Save', marked(s.p, 'P'), 'Present');
  await tap(s.p, 'btn-ma-save'); eq('... and is saved', [s.db.get('pledgeAttendance/f/m0/P/present'), s.p.text('ma-status'), marked(s.p, 'P')], [true, 'Saved.', 'Present']);
  await choose(s.p, 'ma-meeting', 'm1'); eq('... the next meeting starts without it', marked(s.p, 'P'), 'Unexcused');
  await mark(s.p, 'P', 'present'); await choose(s.p, 'ma-meeting', 'm0'); await mark(s.p, 'P', 'absent'); await tap(s.p, 'btn-ma-save'); eq('... corrected to Unexcused', [s.db.get('pledgeAttendance/f/m0/P/present'), s.db.get('pledgeAttendance/f/m1')], [false, null]);
  // Two classes picked one after the other, and the first answer comes last.
  s = await open('marshal', 'AD', twoClasses()); s.db.stalled = function (kind, path) { return path === 'pledgeAttendance/f'; }; await choose(s.p, 'pc-select', 'f'); await tap(s.p, 'btn-ma-save'); x = s.p.text('ma-status'); await choose(s.p, 'ma-meeting', 'm0'); await tap(s.p, 'btn-ma-save');
  eq('Marshal: a class that is still loading cannot be saved, or everybody would be Unexcused', [s.db.get('pledgeAttendance/f'), x, s.p.text('ma-status')], [null, 'This class is still loading. Try again in a moment.', 'This class is still loading. Try again in a moment.']);
  await choose(s.p, 'pc-select', 's'); s.db.resume(); await settle(); eq('... another one picked meanwhile keeps its own marks, and the message is gone', [marked(s.p, 'N'), s.p.$('pc-select').value, s.p.text('ma-status')], ['Present', 's', '']);
  await tap(s.p, 'btn-ma-save'); eq('... also after Save', s.db.get('pledgeAttendance/s/m0/N/present'), true);
  s = await open('marshal', 'AD', twoClasses()); s.db.fails = function (kind, path) { return path === 'pledgeAttendance/f'; }; await choose(s.p, 'pc-select', 'f'); x = s.p.text('ma-status'); await tap(s.p, 'btn-ma-save');
  eq('Marshal: a class that cannot be loaded: said, and nothing is saved', [x, s.p.text('ma-status'), s.db.get('pledgeAttendance/f')], ['This class could not be loaded, so nothing can be saved for it. Reload the page.', 'This class could not be loaded, so nothing can be saved for it. Reload the page.', null]);
  await choose(s.p, 'pc-select', 's'); eq('... gone with the next class', [s.p.text('ma-status'), marked(s.p, 'N')], ['', 'Present']);
  // A save that takes its time: the marks made and the meeting picked meanwhile stay.
  function pair() { w = twoClasses(); w.users.Q = { name: 'Quinn Pledge', role: 'pnm', status: 'pnm' }; w.directory.Q = { name: 'Quinn Pledge', status: 'pnm' }; w.pledges.Q = { classId: 'f', startDate: '2026-09-17' }; return w; }
  function writing(kind) { return kind !== 'once'; }
  s = await open('marshal', 'AD', pair()); await choose(s.p, 'pc-select', 'f'); await mark(s.p, 'P', 'present'); s.db.stalled = writing; await tap(s.p, 'btn-ma-save'); x = [s.p.text('ma-status'), s.p.$('btn-ma-save').disabled]; await mark(s.p, 'Q', 'present'); s.db.resume(); await settle();
  eq('Marshal: marked while a save is on its way: it says Saving, and the mark stays', [x, s.p.text('ma-status'), marked(s.p, 'P'), marked(s.p, 'Q'), s.db.get('pledgeAttendance/f/m0/Q/present'), !!s.p.$('btn-ma-save').disabled], [['Saving…', true], 'Saved.', 'Present', 'Present', false, false]);
  await tap(s.p, 'btn-ma-save'); eq('... and the next Save stores it', s.db.get('pledgeAttendance/f/m0/Q/present'), true);
  s = await open('marshal', 'AD', pair()); await choose(s.p, 'pc-select', 'f'); await mark(s.p, 'P', 'present'); s.db.stalled = writing; await tap(s.p, 'btn-ma-save'); await choose(s.p, 'ma-meeting', 'm1'); await mark(s.p, 'Q', 'present'); s.db.resume(); await settle();
  eq('... another meeting picked meanwhile keeps its marks', [s.p.$('ma-meeting').value, marked(s.p, 'P'), marked(s.p, 'Q'), s.db.get('pledgeAttendance/f/m0/P/present'), s.db.get('pledgeAttendance/f/m1')], ['m1', 'Unexcused', 'Present', true, null]);
  s = await open('marshal', 'AD', pair()); await choose(s.p, 'pc-select', 'f'); await mark(s.p, 'P', 'present'); s.db.stalled = function (kind, path) { return kind === 'once' && path === 'pledgeAttendance/f'; }; await tap(s.p, 'btn-ma-save'); await choose(s.p, 'ma-meeting', 'm1'); await choose(s.p, 'ma-meeting', 'm0');
  eq('Marshal: saved, and the page has not read it back yet: it shows what was saved', [s.p.text('ma-status'), marked(s.p, 'P')], ['Saved.', 'Present']);
  s = await open('marshal', 'AD', pair()); await choose(s.p, 'pc-select', 'f'); await mark(s.p, 'P', 'present'); s.db.fails = writing; await tap(s.p, 'btn-ma-save'); x = [/PERMISSION_DENIED/.test(s.p.text('ma-status')), marked(s.p, 'P'), !!s.p.$('btn-ma-save').disabled]; s.db.fails = null; await tap(s.p, 'btn-ma-save');
  eq('Marshal: a save that is refused: the marks stay, and it can be pressed again', [x, s.db.get('pledgeAttendance/f/m0/P/present')], [[true, 'Present', false], true]);

  s = await open('tracker', 'P', late('pnm')); eq('Stats: the pledge sees the same', [/8\/8/.test(s.p.text('pledge-checks')), /event/i.test(s.p.text('pledge-checks')), /All requirements met/.test(s.p.text('pledge-checks'))], [true, false, true]);
  w = late('pnm'); w.pledges.P.startDate = '2027-01-20'; s = await open('tracker', 'P', w); eq('... who began this semester: only this one, and its 12 hours', /2\/12/.test(s.p.text('pledge-checks')), true);

  // ── The function itself ──
  s = await open('excuse', 'A'); s.db.stalled = asks; s.p.ops.requireSameTerm('S27').catch(function () {});
  eq('it waits twelve seconds, longer than a weak line needs to connect again', s.timers.map(function (t) { return t.ms; }), [12000]); s.db.resume(); await settle();
  start(s.db); x = null; await s.p.ops.requireSameTerm('S27').catch(function (e) { x = e.started; }); eq('the error carries the semester that has started', x, 'F27');
  w = world(); w.settings.currentTerm = null; s = await open('excuse', 'A', w); x = 'ok'; await s.p.ops.requireSameTerm('S27').catch(function (e) { x = e.message; });
  eq('no semester stored: by the date, as when the page was loaded', [s.p.ops.currentTerm(), x], ['S27', 'ok']);

  // ── Treasurer: the balances ──
  function owes(more) { w = world(); w.ledger = { S27: { A: Object.assign({ d: { type: 'charge', item: 'Dues', amount: 250, date: '2027-02-01', dueDate: '2027-03-01', createdBy: 'AD', createdAt: 'x' } }, more) } }; return w; }
  function entries() { return Object.values(s.db.get('ledger/S27/A')).slice(1).map(function (e) { return e.type + (e.amount ? ' ' + e.amount : ''); }); }
  function act(a) { return pick(s.p, '.act', { a: a }); }
  function free() { return s.p.all('#bal-list button').every(function (b) { return !b.disabled; }); }
  var ACTS = [['payment', 'payment 100', 'pay-amt', '100'], ['waiver', 'waiver', 'waive-why', 'She was abroad'], ['plan', 'plan', 'plan-due', '2027-04-01']], a;
  for (a of ACTS) {
    async function balances() { s = await open('treasurer', 'AD', owes()); s.p.all('.' + a[2])[0].value = a[3]; }
    await balances(); s.db.stalled = asks; await tap(s.p, act(a[0]));
    x = s.p.all('#bal-list .act').every(function (b) { return b.disabled; }); await tap(s.p, act(a[0])); await s.p.click(act(a[0]));
    s.p.$('bal-search').value = 'ann'; s.p.$('bal-search').fire('input');
    eq(a[0] + ': locked while the semester is checked, also when the list is drawn again', [x, act(a[0]).disabled], [true, true]);
    s.db.resume(); await settle();
    eq(a[0] + ', pressed three times: recorded once, and the buttons work again', [entries(), free(), s.p.alert], [[a[1]], true, undefined]);
    await balances(); start(s.db); await tap(s.p, act(a[0]));
    eq(a[0] + ', open over Start: nothing on the old bill, and what was typed is still in its box', [entries(), s.p.alert, s.p.all('.' + a[2])[0].value, free()], [[], STARTED, a[3], true]);
    await balances(); s.db.stalled = asks; await tap(s.p, act(a[0])); await s.ring();
    eq(a[0] + ', no connection: it says so and can be tried again', [entries(), s.p.alert, free()], [[], SILENT, true]);
  }
  for (a of [['.rev-btn', 'p'], ['.rev-charge-btn', 'd']]) {
    async function paid() { s = await open('treasurer', 'AD', owes(a[1] === 'p' ? { p: { type: 'payment', chargeId: 'd', amount: 50, date: '2027-02-02', createdBy: 'AD', createdAt: 'x' } } : {})); s.types = 'Wrong person'; }
    await paid(); start(s.db); was = entries(); await tap(s.p, s.p.all(a[0])[0]); eq('a reversal (' + a[0] + '), open over Start', [entries(), s.p.alert], [was, STARTED + '\n\nYou typed: Wrong person']);
    await paid(); s.db.stalled = asks; await tap(s.p, s.p.all(a[0])[0]); await tap(s.p, s.p.all(a[0])[0]); await s.p.click(s.p.all(a[0])[0]); s.db.resume(); await settle();
    eq('a reversal (' + a[0] + '), pressed three times: once', entries().filter(function (e) { return e === 'reversal'; }).length, 1);
  }

  // ── A buy-out at 14.5 leaves nothing ──
  function bad(points) { w = owes(); w.adjustments = { S27: { A: { a: { points: points, reason: 'Fine', date: '2027-02-01', createdBy: 'AD', createdAt: 'x' } } } }; return w; }
  function buyouts() { return Object.values(s.db.get('adjustments/S27/A')).map(function (e) { return e.points; }); }
  s = await open('treasurer', 'AD', bad(14.5)); s.db.stalled = asks; await tap(s.p, act('buyout')); await tap(s.p, act('buyout')); await s.p.click(act('buyout')); s.db.resume(); await settle();
  eq('a buy-out: the question has the half, it is recorded once, and nothing is left', [/resets their 14\.5 demerits to 0/.test(s.p.asked[0]), buyouts(), s.p.alert], [true, [14.5, -14.5], undefined]);
  p = await Page.open('standards-board', s.db, 'AD', {}); eq('the Demerits page says 0 too', pick(p, '.roster-item', { uid: 'A' }).querySelector('.roster-total').textContent, 'Total 0');
  s = await open('treasurer', 'AD', bad(14.5)); start(s.db); await tap(s.p, act('buyout')); eq('a buy-out, open over Start', [buyouts(), entries(), s.p.alert], [[14.5], [], STARTED]);

  // ── Demerits: roll-overs, overrides, half points ──
  function carried(points) { w = world(); w.rollover = { S27: { A: { points: points, from: 'F26' } } }; return w; }
  async function rollTo(v) { var i = s.p.all('.ro-input')[0]; i.value = v; if (!i.disabled) i.fire('change'); await settle(); return i; }
  for (a of [['4.5', 4.5], ['2.255', 2.26], ['0', 0], ['-1.5', -1.5]]) { s = await open('standards-board', 'AD', carried(3)); await rollTo(a[0]); eq('a roll-over typed as ' + a[0], [s.db.get('rollover/S27/A/points'), s.db.get('rollover/S27/A/from'), s.p.all('.ro-input')[0].value], [a[1], 'F26', String(a[1])]); }
  w = carried(0); w.rollover.S27.A.note = 'Set to 0: pledged in Fall 2026 (was 9)'; s = await open('standards-board', 'AD', w); await rollTo('9');
  eq('typed in again after it was set to 0 for a pledge semester: the note the brother reads does not go on saying 0', [s.db.get('rollover/S27/A/points'), s.db.get('rollover/S27/A/note')], [9, 'Corrected by Standards']);
  w = carried(3); w.rollover.S27.A.note = 'Service shortfall: 3h in Fall 2026'; s = await open('standards-board', 'AD', w); await rollTo('2'); eq('any other note stays', s.db.get('rollover/S27/A/note'), 'Service shortfall: 3h in Fall 2026');
  s = await open('standards-board', 'AD', carried(4.5)); await rollTo('4.50'); eq('the same number again writes nothing', saves(s), 0);
  s = await open('standards-board', 'AD', carried(3)); s.db.stalled = asks; await rollTo('4.5'); x = s.p.all('.ro-input')[0]; x.fire('change'); x = x.disabled; s.db.resume(); await settle(); eq('a roll-over is locked while the semester is checked', [x, saves(s)], [true, 1]);
  s = await open('standards-board', 'AD', carried(3)); start(s.db); x = await rollTo('4.5');
  eq('a roll-over, open over Start: not written, the message has the number, and the box shows what is stored', [s.db.get('rollover/S27/A/points'), s.p.alert, x.value, x.disabled], [3, 'Roll-over 4.5 for Ann Example was not saved. ' + STARTED, '3', false]);
  s = await open('standards-board', 'AD', carried(3)); s.db.stalled = asks; await rollTo('4.5'); await s.ring(); eq('a roll-over without a connection', [s.db.get('rollover/S27/A/points'), s.p.alert], [3, 'Roll-over 4.5 for Ann Example was not saved. ' + SILENT]);
  for (a of [['4.5', 4.5], ['-0.25', -0.25], ['1.239', 1.24]]) { s = await open('standards-board', 'AD'); fill(s.p, { 'adj-uid': 'A', 'adj-points': a[0], 'adj-reason': 'x' }); await tap(s.p, 'btn-adj'); eq('an adjustment typed as ' + a[0], Object.values(s.db.get('adjustments/S27/A')).map(function (e) { return e.points; }), [a[1]]); }
  for (a of ['0', '0.001', '', 'x']) { s = await open('standards-board', 'AD'); fill(s.p, { 'adj-uid': 'A', 'adj-points': a, 'adj-reason': 'x' }); await tap(s.p, 'btn-adj'); eq('no adjustment of "' + a + '"', [saves(s), s.p.text('adj-status')], [0, 'Enter a non-zero change (negative = credit).']); }
  function override() { return tap(s.p, pick(s.p, '.ov-btn', { uid: 'A' })); }
  s = await open('standards-board', 'AD'); s.types = 'bad'; await override(); eq('a standing override', s.db.get('standing/S27/A/override'), 'bad');
  w = world(); w.standing = { S27: { A: { override: 'warning', reason: 'Vote of October 3' } } }; s = await open('standards-board', 'AD', w); var said = ['bad', null]; Object.defineProperty(s, 'types', { get: function () { return said.shift(); } });
  await override(); eq('a standing override, Cancel at the reason: nothing changes', [s.db.get('standing/S27/A'), said.length], [{ override: 'warning', reason: 'Vote of October 3' }, 0]);
  s = await open('standards-board', 'AD'); s.types = 'bad'; start(s.db); await override(); eq('a standing override, open over Start: the reason typed is shown', [s.db.get('standing'), s.p.alert], [null, STARTED + '\n\nYou typed: bad']);

  // ── What belongs to its own semester goes on ──
  function never(kind, path) { return asks(kind, path); }
  w = world(); w.excuses = { S27: { A: { x: { eventId: 'chapter_1', kind: 'absent', reason: 'Sick', status: 'pending', submittedAt: 1 } } } };
  s = await open('standards-board', 'AD', w); start(s.db); s.no = never; await tap(s.p, pick(s.p, '.exc-act', { v: 'approved' })); eq('an excuse request can be decided on a page left open over Start', [s.db.get('excuses/S27/A/x/status'), s.db.get('excuseFlags/S27/chapter_1/A'), s.p.alert], ['approved', 'approved', undefined]);
  s = await open('excuse', 'A', w); start(s.db); s.no = never; await tap(s.p, s.p.all('.x-withdraw')[0]); eq('and taken back', [s.db.get('excuses/S27/A/x'), s.p.alert], [null, undefined]);
  for (a of [['service', 'service', { eventName: 'Food bank', kind: 'external' }], ['pd-hours', 'pdHours', { title: 'Acme talk', kind: 'workshop' }]]) {
    function late(term, date) { var o = world(), e = Object.assign({ hours: 2, date: date, status: 'pending', vouchedBy: 'Ben', submittedAt: 1 }, a[2]); o[a[1]] = {}; o[a[1]][term] = { A: { x: e } }; o.terms.S27.startDate = '2027-01-11'; o.terms.F26.startDate = '2026-08-20'; return o; }
    s = await open(a[0], 'AD', late('S27', '2027-02-01')); start(s.db); await tap(s.p, pick(s.p, '.rv-act', { v: 'approved' }));
    eq(a[0] + ': an entry of the old semester is approved on a page left open over Start', [s.db.get(a[1] + '/S27/A/x/status'), s.p.alert], ['approved', undefined]);
    eq(a[0] + ': and it says that the roll-over does not follow, as on a page opened afterwards', /^Approved .*Spring 2027.*\. Fall 2027 roll-overs were set at the start: ask Standards to correct/.test(s.p.text('rv-status')), true);
    s = await open(a[0], 'AD', late('S27', '2027-02-01')); start(s.db); await tap(s.p, pick(s.p, '.rv-act', { v: 'denied' })); await tap(s.p, pick(s.p, '.rv-act', { v: 'denied' })); x = s.db.get(a[1] + '/S27/A/x/status') + s.p.text('rv-status');
    s = await open(a[0], 'AD', late('S27', '2027-02-01')); await tap(s.p, pick(s.p, '.rv-act', { v: 'approved' }));
    eq(a[0] + ': not when it is denied, nor while the semester runs', [/^denied/.test(x), /roll-over/.test(x), /roll-over/.test(s.p.text('rv-status')), s.db.get(a[1] + '/S27/A/x/status')], [true, false, false, 'approved']);
    s = await open(a[0] === 'service' ? 'log-service' : 'log-pd', 'A', late('S27', '2027-02-01')); start(s.db); s.no = never; await tap(s.p, s.p.all(a[0] === 'service' ? '.sv-withdraw' : '.pd-withdraw')[0]);
    eq(a[0] + ': or taken back by whoever sent it', [s.db.get(a[1] + '/S27/A/x'), s.p.alert], [null, undefined]);
    w = late('S27', '2027-02-01'); w.settings.currentTerm = 'F27'; w.terms.F27 = { startDate: '2027-02-10' }; s = await open(a[0], 'AD', w); await tap(s.p, pick(s.p, '.rv-act', { v: 'approved' }));
    eq(a[0] + ': and on a page opened afterwards, with the semesters by name', [s.db.get(a[1] + '/S27/A/x/status'), /^Approved .*Spring 2027.*Fall 2027 roll-overs were set at the start/.test(s.p.text('rv-status')), /\b[FS]27\b/.test(s.p.text('rv-status'))], ['approved', true, false]);
  }

  // ── Names, not codes ──
  for (a of [['excuse', 'x-term', 'A'], ['attendance', 'ev-term', 'AD'], ['service', 'pg-term', 'AD'], ['pd-hours', 'pg-term', 'AD'], ['log-service', 'sv-term', 'A'], ['log-pd', 'pd-term', 'A'], ['standards-board', 'page-term', 'AD'], ['treasurer', 'tr-term', 'AD'], ['settings', 'term-pill', 'AD']]) eq(a[0] + ' names the semester', (await open(a[0], a[2])).p.text(a[1]), 'Spring 2027');
  a = await Page.open('member', makeDb(world()), 'AD', { search: '?uid=A', now: '2027-02-20T15:00:00Z' });
  eq('the Member Record lists the semesters by name and stores the code', a.all('#m-term option').map(function (o) { return [o.value, o.textContent]; }), [['S27', 'Spring 2027'], ['F26', 'Fall 2026']]);
  s = await open('log-service', 'A'); fill(s.p, { 'sv-event': 'Food bank', 'sv-hours': '2', 'sv-date': '2026-12-01' }); await tap(s.p, 'btn-send'); eq('hours from before the start: who can still help', s.p.text('sv-status'), 'That date is before Spring 2027 started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.');
  s = await open('log-pd', 'A'); fill(s.p, { 'pd-kind': 'workshop', 'pd-title': 'Acme talk', 'pd-vouch': 'Ben Sample', 'pd-date': '2026-12-01' }); await tap(s.p, 'btn-send'); eq('PD hours from before the start', s.p.text('pd-status'), 'That date is before Spring 2027 started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.');
  // Sent in the new semester from a page opened before it: a reload is enough, also for PD hours with no day of their own.
  for (a of [['log-service', { 'sv-event': 'Food bank', 'sv-hours': '2', 'sv-kind': 'external', 'sv-vouch': 'Ben Sample', 'sv-date': '2027-02-20' }, 'sv-status', 'F26'], ['log-pd', { 'pd-kind': 'research', 'pd-title': 'Acme lab', 'pd-vouch': 'Ben Sample' }, 'pd-status', 'S27']]) {
    w = world(); if (a[3] === 'F26') { w.settings.currentTerm = 'F26'; w.terms.F26 = { startDate: '2026-08-20' }; } s = await open(a[0], 'A', w); fill(s.p, a[1]); s.db.put('settings/currentTerm', a[3] === 'F26' ? 'S27' : 'F27'); await tap(s.p, 'btn-send');
    eq(a[0] + ', a page open over Start, hours that can still be sent: reload and send again', s.p.text(a[2]), (a[3] === 'F26' ? 'Spring' : 'Fall') + ' 2027 has started. Reload this page, then send it again.');
  }
  s = await open('treasurer', 'AD', owes({ c: { type: 'carried', chargeId: 'd', amount: 250, date: '2027-02-02', carriedTo: 'F27', createdBy: 'AD', createdAt: 'x' } })); eq('a carried charge', [/carried to Fall 2027/.test(s.p.text('bal-list')), /F27/.test(s.p.text('bal-list'))], [true, false]);
  s = await open('treasurer', 'AD'); fill(s.p, { 'fee-item': 'Old dues', 'fee-amount': '9' }); tickBox(s.p, '.fee-cb', 'A'); await tap(s.p, 'btn-charge-fee'); eq('the example for an old balance is the semester before', /"Fall 2026 balance"/.test(s.p.text('fee-status')), true);
  w = world(); w.settings.policy.pd = { fromTerm: 'x' }; s = await open('pd-hours', 'AD', w); eq('the example of a code is the current one', /is not a code like S27\.$/.test(s.p.text('pd-off')), true);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
