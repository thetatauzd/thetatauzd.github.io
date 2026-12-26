#!/usr/bin/env node
/**
 * The Attendance page on a slow connection (portal/attendance.html, js/attendance.js): nothing can be opened or added
 * before the events and the marks are in. Before that an event would open with an empty roll, which Save would write over
 * the real one, and a new event could take the place of one with the same title. Semester Setup's list of new events
 * waits the same way. And a roll that is saved from a page left open while Semester Setup starts the next semester: nothing is
 * written, no mark is lost, and the page says what to do. Real pages and scripts on the small test DOM and an in-memory database; invented names. Never touches
 * the live database.
 * Usage: node scripts/attendance-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), open = Page.open, settle = Page.settle, pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('OK: ' + name); } else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world() {
  return { settings: { currentTerm: 'S27' }, terms: { S27: { label: 'Spring 2027', startDate: '2027-01-01' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' } },
    directory: { AD: { name: 'Ada Admin', status: 'active', rollNumber: '1' }, A: { name: 'Ann Example', status: 'active', rollNumber: '2' } },
    events: { S27: { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-17', recorded: true } } },
    attendance: { S27: { chapter_1: { AD: { present: true }, A: { present: false } } } } };
}
function late(what) { return function (kind, path) { return kind === 'once' && path === what; }; }

(async function () {
  var db, p, was;
  function rows() { return p.all('.ev-row').length; }

  db = makeDb(world()); p = await open('attendance', db, 'AD');
  eq('a good connection: the event is there', [rows(), p.text('ev-tbody').indexOf('Chapter 1') !== -1], [1, true]);
  await p.click(p.all('.ev-row')[0]); eq('and opens with its roll', p.text('take-count'), '1 present · 0 not marked · 2 on roll');

  db = makeDb(world()); db.stalled = late('attendance/S27'); p = await open('attendance', db, 'AD');
  eq('the marks are late: no event to open yet', [rows(), p.text('ev-tbody')], [0, 'Loading the events…']);
  db.resume(); await settle();
  eq('they land: the event is there', rows(), 1);
  await p.click(p.all('.ev-row')[0]); eq('and opens with its roll, not an empty one', p.text('take-count'), '1 present · 0 not marked · 2 on roll');

  db = makeDb(world()); db.stalled = late('events/S27'); p = await open('attendance', db, 'AD');
  eq('the events are late: it never says that there are none', p.text('ev-tbody'), 'Loading the events…');
  was = db.get('events'); p.$('ev-title').value = 'Chapter 1'; await p.click('btn-add-event');
  eq('an event with the same title is not written over the one that is still on its way', [db.get('events'), p.text('ev-status')], [was, 'The events are still loading. Try again in a few seconds.']);
  db.resume(); await settle(); await p.click('btn-add-event');
  eq('once they are in it is added beside it', Object.keys(db.get('events/S27')).sort(), ['chapter_1', 'chapter_1_2']);

  db = makeDb(Object.assign(world(), { events: null, attendance: null })); p = await open('attendance', db, 'AD');
  eq('no events at all: said so', p.text('ev-tbody'), 'No events yet. Add the first one below.');

  db = makeDb(world()); db.fails = late('attendance/S27'); p = await open('attendance', db, 'AD', { auth: { loadFailed: function () {} } });
  eq('the marks cannot be read: nothing to open', rows(), 0);

  db = makeDb(world()); db.stalled = late('events/S27'); p = await open('semester', db, 'AD');
  was = db.get('events'); await p.click('btn-draft-create');
  eq('Semester Setup: no new list before the events are in', [db.get('events'), p.text('draft-status')], [was, 'The events are still loading. Try again in a few seconds.']);
  await p.click('btn-wk-fill'); eq('nor a weekly one', p.text('draft-status'), 'The events are still loading. Try again in a few seconds.');
  db.resume(); await settle(); await p.click('btn-draft-create');
  eq('then it goes on as before', p.text('draft-status'), 'The list is empty.');

  db = makeDb(world()); db.fails = late('events/S27'); was = null; p = await open('semester', db, 'AD', { auth: { loadFailed: function (e) { was = e.message; } } });
  eq('the events cannot be read: the page says that it could not load', was, 'PERMISSION_DENIED: Permission denied');

  // The answer to Save comes late, after the officer went on.
  function two() { var w = world(); w.events.S27.chapter_1.recorded = false; w.attendance = null; w.events.S27.rush_1 = { title: 'Rush 1', type: 'rush', date: '2027-01-20', recorded: false }; return w; }
  function row(id) { return p.all('.ev-row').filter(function (r) { return r.getAttribute('data-id') === id; })[0]; }
  function mark(uid, v) { return p.click(p.all('.mark-btn').filter(function (b) { return b.getAttribute('data-uid') === uid && b.getAttribute('data-v') === v; })[0]); }
  function log() { return JSON.stringify(db.get('changeLog') || db.get('opsLog') || db.get('')); }
  db = makeDb(two()); p = await open('attendance', db, 'AD');
  await p.click(row('chapter_1')); await mark('AD', '1'); db.stalled = function (kind) { return kind === 'update'; };
  await p.click('btn-save-att'); await p.click(row('rush_1')); await mark('A', '1'); db.resume(); await settle();
  eq('another event is open when the answer comes: it names the event that was saved', p.text('take-status'), 'Saved "Chapter 1".');
  eq('and the change log names that one, never the open one', [/absent for \\"Chapter 1/.test(log()), /absent for \\"Rush 1/.test(log())], [true, false]);
  db = makeDb(two()); p = await open('attendance', db, 'AD');
  await p.click(row('chapter_1')); await mark('AD', '1'); db.stalled = function (kind) { return kind === 'update'; };
  await p.click('btn-save-att'); await mark('A', '1'); db.resume(); await settle();
  eq('someone marked while it was saving: said that he is not saved yet', p.text('take-status'), 'Saved, but not what you marked since. Press Save again.');
  await p.click('btn-save-att'); eq('and Save again saves him', [p.text('take-status'), db.get('attendance/S27/chapter_1/A/present')], ['Saved.', true]);

  // ── The page stays open while the next semester is started, or loses its connection ──
  var phone, timers;
  function open2(w, term) {   // a phone with its own storage, which a reload leaves alone
    timers = []; db = makeDb(w); if (term) next(term);
    return open('attendance', db, 'AD', { globals: { localStorage: { getItem: function (k) { return k in phone ? phone[k] : null; }, setItem: function (k, v) { phone[k] = String(v); }, removeItem: function (k) { delete phone[k]; } },
      setTimeout: function (f) { return timers.push(f); }, clearTimeout: function (n) { timers[n - 1] = null; } } });
  }
  function next(term) { db.put('settings/currentTerm', term); db.put('terms/' + term, { startDate: '2027-08-15' }); }
  function asks(kind, path) { return kind === 'once' && path === 'settings/currentTerm'; }
  function silence() { timers.splice(0).forEach(function (f) { if (f) f(); }); return settle(); }
  function on(uid) { return p.all('.mark-btn').filter(function (b) { return b.getAttribute('data-uid') === uid && b.classList.contains('selected'); }).map(function (b) { return b.textContent; }).join(); }
  function roll() { var w = two(); w.directory.B = { name: 'Ben Sample', status: 'active', rollNumber: '3' }; w.attendance = { S27: { rush_1: { AD: { present: true } } } }; w.events.S27.rush_1.recorded = true; return w; }
  var KEY = 'ops-roll:S27:chapter_1', all;

  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); await mark('AD', '1'); await mark('B', '0'); next('F27'); was = db.get(''); await p.click('btn-save-att');
  eq('a roll saved from a page left open over Start: nothing is written, also not in the change log', db.get(''), was);
  eq('it says why, and what to do before the reload, with the names', p.text('take-status'), 'Fall 2027 has started, so the roll of "Chapter 1" was not saved. It stays on this phone, under Spring 2027. If the event counts for Fall 2027: write down who was absent, reload this page, add the event and mark it again. Absent: Ann Example, Ben Sample.');
  eq('the marks are still on the screen and on the phone, and the button works again', [on('AD'), on('B'), JSON.parse(phone[KEY]), !!p.$('btn-save-att').disabled], ['Present', 'Absent', { AD: true, A: null, B: false }, false]);
  p.asked.length = 0; await p.click(row('rush_1')); await p.click(row('chapter_1'));
  eq('it can be opened again on the old page', [p.asked, on('AD'), on('B')], [['This phone has an unsaved roll for "Chapter 1". Restore it?'], 'Present', 'Absent']);
  was = roll(); was.events.F27 = { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-08-22', recorded: false } }; p = await open2(was, 'F27'); await p.click(row('chapter_1'));
  eq('after the reload an event with the same name in the new semester does not get those marks, and they stay under the old one', [p.text('ev-term'), p.asked, p.text('take-count'), Object.keys(phone)], ['Fall 2027', [], '0 present · 3 not marked · 3 on roll', [KEY]]);
  await mark('A', '1'); await p.click('btn-save-att');
  eq('and saving the new roll leaves them alone', [p.text('take-status'), Object.keys(db.get('attendance/F27/chapter_1')).length, Object.keys(phone)], ['Saved.', 3, [KEY]]);

  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); next('F27'); await p.click('btn-save-att');
  eq('nobody marked: no list of everyone, and nothing is said to be on the phone', p.text('take-status'), 'Fall 2027 has started, so the roll of "Chapter 1" was not saved. If the event counts for Fall 2027: write down who was absent, reload this page, add the event and mark it again.');
  await p.click('btn-all-present'); await p.click('btn-save-att'); eq('everyone present', / Absent: nobody\.$/.test(p.text('take-status')), true);

  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); await mark('AD', '1'); db.stalled = asks; await p.click('btn-save-att');
  eq('the semester is being checked: locked', [p.text('take-status'), p.$('btn-save-att').disabled], ['Saving…', true]);
  await silence();
  eq('no connection: it says so, and the roll is still there', [p.text('take-status'), !!p.$('btn-save-att').disabled, on('AD'), KEY in phone, db.get('attendance/S27/chapter_1')], ['No answer from the site, so nothing was saved. Check your connection and try again. The roll is still on this phone.', false, 'Present', true, null]);
  db.resume(); await settle(); eq('the connection comes back: nothing is saved behind their back', db.get('attendance/S27/chapter_1'), null);
  await p.click('btn-save-att'); eq('pressed again: saved, and gone from the phone', [p.text('take-status'), Object.keys(db.get('attendance/S27/chapter_1')).length, phone], ['Saved.', 3, {}]);
  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); await mark('AD', '1'); db.stalled = asks; await p.click('btn-save-att'); await p.click('btn-save-att'); await mark('A', '1'); db.resume(); await settle();
  eq('two taps while it is checked: one save, one line in the log, and a mark made meanwhile is not lost', [p.asked.length, Object.keys(db.get('changeLog/S27')).length, p.text('take-status'), JSON.parse(phone[KEY]).A], [1, 1, 'Saved, but not what you marked since. Press Save again.', true]);
  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); await mark('AD', '1'); db.fails = function (kind) { return kind === 'update'; }; await p.click('btn-save-att');
  eq('the save itself is refused: the same', [p.text('take-status'), KEY in phone], ['PERMISSION_DENIED: Permission denied. The roll is still on this phone.', true]);
  phone = {}; p = await open2(roll()); await p.click(row('chapter_1')); await mark('AD', '1'); db.stalled = asks; await p.click('btn-save-att'); await p.click(row('rush_1')); await silence();
  eq('another event is open by then: it names the one that was not saved', p.text('take-status').indexOf('The roll of "Chapter 1": No answer from the site'), 0);

  // An event: added, changed and removed only in the semester that is running, and only the one it was pressed for
  phone = {}; p = await open2(two()); await p.click(row('chapter_1')); db.stalled = asks; p.$('ed-title').value = 'Chapter One'; await p.click('btn-ed-save');
  all = [p.$('btn-ed-save').disabled, p.$('btn-ed-delete').disabled]; await p.click(row('rush_1')); await mark('A', '1'); await p.click('btn-ed-save'); await p.click('btn-ed-delete'); db.resume(); await settle();
  eq('an event changed, another one opened and marked meanwhile: only the first is changed, and the marks stay', [all, db.get('events/S27/chapter_1/title'), db.get('events/S27/rush_1/title'), p.text('take-title'), p.text('ed-status'), JSON.parse(phone['ops-roll:S27:rush_1']).A, p.asked], [[true, true], 'Chapter One', 'Rush 1', 'Rush 1', 'Saved "Chapter One".', true, []]);
  phone = {}; p = await open2(two()); await p.click(row('chapter_1')); db.stalled = asks; await p.click('btn-ed-delete'); await p.click(row('rush_1')); await mark('A', '1'); db.resume(); await settle();
  eq('an event removed, another one opened meanwhile: that one stays open with its marks', [Object.keys(db.get('events/S27')), p.text('take-title'), p.hidden('take-tools'), on('A')], [['rush_1'], 'Rush 1', false, 'Present']);
  for (all of [['btn-ed-save', 'ed-status'], ['btn-ed-delete', 'ed-status']]) {
    p = await open2(roll()); await p.click(row('rush_1')); p.$('ed-title').value = 'Rush One'; next('F27'); was = db.get(''); await p.click(all[0]);
    eq(all[0] + ', open over Start', [JSON.stringify(db.get('')) === JSON.stringify(was), p.text(all[1]), p.$('ed-title').value, !!p.$(all[0]).disabled], [true, 'Fall 2027 has started. Reload this page, then send it again.', 'Rush One', false]);
    p = await open2(roll()); await p.click(row('rush_1')); db.stalled = asks; await p.click(all[0]); await silence(); eq(all[0] + ', no connection', [p.text(all[1]), !!p.$(all[0]).disabled], ['No answer from the site, so nothing was saved. Check your connection and try again.', false]);
  }

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
