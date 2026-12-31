#!/usr/bin/env node
/**
 * The Attendance page on a slow connection (portal/attendance.html, js/attendance.js): nothing can be opened or added
 * before the events and the marks are in. Before that an event would open with an empty roll, which Save would write over
 * the real one, and a new event could take the place of one with the same title. Semester Setup's list of new events
 * waits the same way. And a roll that is saved from a page left open while Semester Setup starts the next semester: nothing is
 * written, no mark is lost, and the page says what to do. And somebody who was there but is not on the list: added by hand, also
 * to a saved roll, and taken off again before it is saved. And an event another officer removes while its roll is open: it is not brought
 * back by a save. Real pages and scripts on the small test DOM and an in-memory database; invented names. Never touches
 * the live database.
 * Usage: node scripts/attendance-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), Rules = require('./lib/rules.js'), open = Page.open, settle = Page.settle, pass = 0, fail = 0;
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
  function open2(w, term, live) {   // a phone with its own storage, which a reload leaves alone. live: the page hears of every write, as on the site
    timers = []; db = makeDb(w); db.live = !!live; if (term) next(term);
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
  eq('the marks are still on the screen and on the phone, and the button works again', [on('AD'), on('B'), JSON.parse(phone[KEY]), !!p.$('btn-save-att').disabled], ['Present', 'Absent', { AD: true, B: false }, false]);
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

  // ── Somebody missing from the list ──
  function who() {   // Chapter 1 is recorded with Ada and Ann; Rush 1 is not. Lena was approved after both.
    var w = world(); w.events.S27.rush_1 = { title: 'Rush 1', type: 'rush', date: '2027-01-20', recorded: false };
    w.directory.L = { name: 'Lena Late', status: 'active', rollNumber: '4' }; w.directory.C = { name: 'Cole Sample', status: 'coop', rollNumber: '5' };
    w.directory.P = { name: 'Pia Pledge', status: 'pnm' }; w.directory.W = { name: 'Walt Waiting', status: 'pending' }; return w;
  }
  function missing() { return p.$('add-uid').querySelectorAll('option').map(function (o) { return o.textContent; }); }
  function add(uid) { p.$('add-uid').value = uid; return p.click('btn-add-uid'); }
  function off() { return p.all('.off-btn').map(function (b) { return b.getAttribute('data-uid'); }); }
  function offFirst() { p.later(1000); return p.click(p.all('.off-btn')[0]); }   // a second later: a quick second tap does nothing
  function shown() { return p.all('#take-list li').filter(function (l) { return !l.classList.contains('hidden'); }).map(function (l) { return l.getAttribute('data-uid'); }); }
  var CH = 'ops-roll:S27:chapter_1';

  phone = {}; p = await open2(who()); db.live = true; await p.click(row('chapter_1'));
  eq('a saved roll shows the people of that night, and the others can be picked: by name, with their status, no sign-up that waits', [shown(), missing()], [['AD', 'A'], ['Pick a name', 'Cole Sample (Co-op)', 'Lena Late', 'Pia Pledge (Pledge)']]);
  await p.click('btn-add-uid'); eq('nobody picked', [p.text('add-status'), shown(), phone], ['Pick a name first.', ['AD', 'A'], {}]);
  was = db.get(''); p.$('take-search').value = 'ann'; p.$('take-search').fire('input'); eq('a search for somebody else is on', shown(), ['A']);
  await add('C');
  eq('added: present, on the list with their status, the search is off, and it says that it is not saved', [on('C'), shown(), p.$('take-search').value, p.text('add-status'), /Cole Sample.*#5.*Co-op.*Remove/.test(p.text('take-list')), p.text('take-count')], ['Present', ['AD', 'A', 'C'], '', 'Cole Sample added as present. Press Save attendance.', true, '2 present · 0 not marked · 3 on roll']);
  eq('nothing is saved yet, and they cannot be picked twice', [JSON.stringify(db.get('')) === JSON.stringify(was), missing()], [true, ['Pick a name', 'Lena Late', 'Pia Pledge (Pledge)']]);
  await add('L'); await mark('L', '0'); eq('they can be marked absent like anybody else', [on('L'), on('C')], ['Absent', 'Present']);
  eq('only who was added now can be taken off', off(), ['L', 'C']);
  await add('P'); await p.click(p.all('.off-btn').filter(function (b) { return b.getAttribute('data-uid') === 'P'; })[0]);
  eq('taken off again: gone from the list and the phone, and can be picked again', [shown(), JSON.parse(phone[CH]), missing(), p.text('add-status')], [['AD', 'A', 'L', 'C'], { C: true, L: false }, ['Pick a name', 'Pia Pledge (Pledge)'], 'Pia Pledge taken off the roll.']);

  p = await open2(who()); await p.click(row('chapter_1'));
  eq('the page was closed: the phone brings them back with their marks, and they can still be taken off', [p.asked, shown(), on('C'), on('L'), off()], [['This phone has an unsaved roll for "Chapter 1". Restore it?'], ['AD', 'A', 'L', 'C'], 'Present', 'Absent', ['L', 'C']]);
  db.live = true; p.asked.length = 0; await p.click('btn-save-att');
  eq('saved with the rest: the roll and their own copy', [p.asked, p.text('take-status'), ['AD', 'A', 'L', 'C'].map(function (u) { return [db.get('attendance/S27/chapter_1/' + u + '/present'), db.get('myAttendance/S27/' + u + '/chapter_1/present')]; }), phone], [['Save: 2 present, 2 absent.\n\nAbsent: Ann Example, Lena Late'], 'Saved.', [[true, true], [false, false], [false, false], [true, true]], {}]);
  eq('from then on they are on the roll for good', [off(), p.text('add-status')], [[], '']);
  p = await open2(db.get('')); await p.click(row('chapter_1')); eq('also after a reload', [shown(), on('C'), off(), p.asked], [['AD', 'A', 'L', 'C'], 'Present', [], []]);

  // Marked absent by hand although they are not Active: the demerits count for them too, so the question before the save says so
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await add('C'); await mark('C', '0'); await add('P'); await mark('P', '0'); p.answer = function () { return false; }; was = db.get(''); await p.click('btn-save-att');
  eq('a Co-op brother added and marked absent: said by name, and how to leave them out; a pledge is not named. Cancel saves nothing', [p.asked.slice(-1)[0].split('\n\n').slice(1), JSON.stringify(db.get('')) === JSON.stringify(was)],
    [['Absent: Ann Example, Cole Sample, Pia Pledge', 'Not Active, but the absence counts for them too: Cole Sample (Co-op). If they did not have to come, press Cancel, then Remove next to the name.'], true]);
  p.answer = null; await p.click('btn-save-att'); await mark('AD', '0'); await p.click('btn-save-att');
  eq('saved like that: not said again with every later save', p.asked.slice(-1)[0], 'Save: 0 present, 4 absent.\n\nAbsent: Ada Admin, Ann Example, Cole Sample, Pia Pledge');
  all = who(); all.directory.A.status = 'abroad'; all.attendance.S27.chapter_1.A.present = true; phone = {}; p = await open2(all); await p.click(row('chapter_1')); await mark('A', '0'); await p.click('btn-save-att');
  eq('somebody on the saved roll who has gone Abroad since: said, without a Remove that is not there', p.asked.slice(-1)[0].split('\n\n')[2], 'Not Active, but the absence counts for them too: Ann Example (Abroad).');
  all = who(); all.events.S27.chapter_1.type = 'lockin'; phone = {}; p = await open2(all); await p.click(row('chapter_1')); await add('C'); await mark('C', '0'); await p.click('btn-save-att');
  eq('an event that costs nothing to miss: nothing to say', p.asked.slice(-1)[0].split('\n\n').length, 2);

  // ── A roll kept on the phone while another officer corrected the stored one ──
  phone = {}; all = who(); p = await open2(all); await p.click(row('chapter_1')); await add('L'); all = who(); all.attendance.S27.chapter_1.A.present = true; p = await open2(all); await p.click(row('chapter_1'));
  eq('the page was closed, and Ann was corrected to present meanwhile: she stays present, and who was added here comes back', [p.asked, on('AD'), on('A'), on('L')], [['This phone has an unsaved roll for "Chapter 1". Restore it?'], 'Present', 'Present', 'Present']);
  await p.click('btn-save-att'); eq('... and saving keeps the correction', ['AD', 'A', 'L'].map(function (u) { return db.get('attendance/S27/chapter_1/' + u + '/present'); }), [true, true, true]);
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await mark('AD', '0'); all = who(); all.attendance.S27.chapter_1.A.present = true; p = await open2(all); await p.click(row('chapter_1'));
  eq('what was marked on this phone still comes back', [on('AD'), on('A')], ['Absent', 'Present']);
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await mark('A', '1'); all = who(); all.attendance.S27.chapter_1.A.present = true; p = await open2(all); await p.click(row('chapter_1'));
  eq('the other officer saved the same mark: nothing is left to save, and the phone forgets it', [on('A'), phone], ['Present', {}]);
  phone = {}; p = await open2(who()); await p.click(row('rush_1')); await mark('AD', '1'); all = who(); all.events.S27.rush_1.recorded = true; all.attendance.S27.rush_1 = { AD: { present: false }, A: { present: true }, L: { present: false } }; p = await open2(all); await p.click(row('rush_1'));
  eq('a roll that was not taken yet, and another officer took it meanwhile: only the marks made here are put over theirs', [on('AD'), on('A'), on('L')], ['Present', 'Present', 'Absent']);
  phone = {}; phone[CH] = JSON.stringify({ AD: false, A: true }); p = await open2(who()); await p.click(row('chapter_1'));
  eq('a roll kept by the page from before this change: every mark of it comes back, as then', [on('AD'), on('A')], ['Absent', 'Present']);
  phone = {}; phone['ops-roll:S27:rush_1'] = JSON.stringify({ AD: true, A: null, L: null }); all = who(); all.events.S27.rush_1.recorded = true; all.attendance.S27.rush_1 = { AD: { present: false }, A: { present: true }, L: { present: true } }; p = await open2(all); await p.click(row('rush_1'));
  eq('... but whoever was not marked in it keeps the mark that is stored', [on('AD'), on('A'), on('L')], ['Present', 'Present', 'Present']);

  // ── A mark made while Save is still answering, and an event opened again meanwhile ──
  function updates(kind) { return kind === 'update'; }
  phone = {}; p = await open2(who(), '', true); await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = updates; await p.click('btn-save-att'); await mark('A', '0'); db.resume(); await settle(); all = db.get('');
  p = await open2(all); await p.click(row('chapter_1'));
  eq('marked back while it was saving, and the page closed: the last mark comes back, not the saved one', [db.get('attendance/S27/chapter_1/A/present'), on('A'), KEY in phone], [true, 'Absent', true]);
  phone = {}; p = await open2(who(), '', true); await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = updates; await p.click('btn-save-att'); await mark('AD', '0'); db.resume(); await settle(); all = db.get(''); all.attendance.S27.chapter_1.A.present = false;
  p = await open2(all); await p.click(row('chapter_1')); eq('Ann was saved, and another officer corrected her since: only the mark made after the save comes back', [on('AD'), on('A')], ['Absent', 'Absent']);
  for (all of ['rush_1', 'chapter_1']) {
    phone = {}; p = await open2(who(), '', true); db.early = true; await p.click(row('rush_1')); await mark('AD', '1'); await mark('A', '0'); await add('C'); db.stalled = updates; await p.click('btn-save-att'); await p.click(row(all)); await p.click(row('rush_1'));
    eq('opened again while its save is on its way (' + all + '): the roll as it was left, without a question', [p.asked.length, on('AD'), on('A'), on('L'), on('C'), p.text('take-status'), 'ops-roll:S27:rush_1' in phone], [1, 'Present', 'Absent', '', 'Present', 'Saving…', true]);
    await mark('L', '1'); was = Object.assign({}, phone); p = await open2(who()); await p.click(row('rush_1'));
    eq('... the connection was gone and the page is closed: the whole roll is still on this phone', [on('AD'), on('A'), on('L'), on('C')], ['Present', 'Absent', 'Present', 'Present']);
  }
  phone = {}; p = await open2(who(), '', true); db.early = true; await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = updates; await p.click('btn-save-att'); await p.click(row('rush_1')); await p.click(row('chapter_1')); db.fails = updates; db.resume(); await settle();
  eq('... refused: the marks stay on the screen and on the phone, and nobody else is said to have changed the roll', [on('A'), db.get('attendance/S27/chapter_1/A/present'), p.text('take-status'), KEY in phone], ['Present', false, 'PERMISSION_DENIED: Permission denied. The roll is still on this phone.', true]);
  db.fails = false; await p.click('btn-save-att'); eq('... and Save again saves it', [p.text('take-status'), db.get('attendance/S27/chapter_1/A/present'), phone], ['Saved.', true, {}]);
  phone = {}; p = await open2(who(), '', true); db.early = true; await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = updates; await p.click('btn-save-att'); await p.click(row('rush_1')); await p.click(row('chapter_1')); db.resume(); await settle();
  eq('... and saved: nothing is left', [on('A'), p.text('take-status'), phone], ['Present', 'Saved.', {}]);
  function leaves() { var e = { preventDefault: function () { this.stopped = true; } }; p.keys.beforeunload(e); return !!e.stopped; }
  for (all of ['chapter_1', 'rush_1', 'btn-ed-save']) {
    phone = {}; p = await open2(who(), '', true); db.early = true; await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = function (kind, path) { return kind === 'update' && !path; }; await p.click('btn-save-att'); await mark('A', '0');
    await p.click(all === 'btn-ed-save' ? all : row(all)); if (all === 'rush_1') await p.click(row('chapter_1')); was = leaves(); db.resume(); await settle();
    eq('marked back while it was saving, then ' + all + ': it says that the last mark is not saved', [was, on('A'), db.get('attendance/S27/chapter_1/A/present'), p.text('take-status'), leaves()], [true, 'Absent', true, 'Saved, but not what you marked since. Press Save again.', true]);
  }
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await mark('A', '1'); db.stalled = updates; await p.click('btn-save-att'); await mark('A', '0'); all = who(); all.attendance.S27.chapter_1.A.present = true; p = await open2(all); await p.click(row('chapter_1'));
  eq('marked back while it was saving, and the page closed before the answer: the last mark comes back', [p.asked.length, on('A'), leaves()], [1, 'Absent', true]);
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await mark('A', '1'); all = who(); all.attendance.S27.chapter_1.AD.present = false; p = await open2(all, '', true); await p.click(row('chapter_1')); await p.click('btn-save-att');
  eq('restored over the correction of another officer and saved: nothing stays on the phone that could undo it later', [p.text('take-status'), db.get('attendance/S27/chapter_1/AD/present'), db.get('attendance/S27/chapter_1/A/present'), phone], ['Saved.', false, true, {}]);
  phone = {}; p = await open2(who()); await p.click(row('rush_1')); await mark('A', '1'); await p.click('btn-ed-delete');
  eq('an event removed with marks on it that were not saved: they go with it', [Object.keys(db.get('events/S27')), leaves(), phone], [['chapter_1'], false, {}]);

  // ── Who was marked and is not on the list any more ──
  phone = {}; p = await open2(who()); await p.click(row('rush_1')); await mark('L', '1'); all = who(); all.directory.L.status = 'coop'; p = await open2(all); await p.click(row('rush_1'));
  eq('marked, and Co-op before the page is opened again: still on the roll, and can be taken off', [on('L'), off(), leaves()], ['Present', ['L'], true]);
  phone = {}; phone['ops-roll:S27:rush_1'] = JSON.stringify({ GONE: true, _added: ['GONE'] }); p = await open2(who()); await p.click(row('rush_1'));
  eq('... an account that was deleted: nothing to restore', [p.asked, shown(), phone], [[], ['AD', 'A', 'L'], {}]);

  // ── Nothing is unsaved: no warning, nothing on the phone, no question later ──
  phone = {}; p = await open2(who(), '', true); await p.click(row('chapter_1')); await mark('A', '1'); was = leaves(); await mark('A', '0');
  eq('a mark put back', [was, leaves(), phone], [true, false, {}]);
  await p.click('btn-all-present'); await p.click('btn-save-att'); await p.click('btn-all-present'); eq('Everyone present on a saved roll of everyone present: still saved', [p.text('take-status'), leaves(), phone], ['Saved.', false, {}]);
  await mark('A', '0'); db.ref('attendance/S27/chapter_1/A').set({ present: false }); await settle(); eq('another officer saved the same mark', [on('A'), leaves(), phone], ['Absent', false, {}]);

  phone = {}; p = await open2(who()); await p.click(row('rush_1')); eq('a roll not saved yet lists the Active brothers, and the rest can be picked', [shown(), missing()], [['AD', 'A', 'L'], ['Pick a name', 'Cole Sample (Co-op)', 'Pia Pledge (Pledge)']]);
  await mark('AD', '1'); eq('one of three Active brothers: no quorum', [p.text('take-quorum'), p.$('take-quorum').className], ['Quorum 2 (half of 3 active)', 'count-pill warn']);
  await add('C'); eq('somebody who is not Active does not make the quorum', [p.text('take-count'), p.$('take-quorum').className], ['2 present · 2 not marked · 4 on roll', 'count-pill warn']);
  await mark('A', '1'); eq('an Active brother does', p.$('take-quorum').className, 'count-pill good');
  db.stalled = asks; await p.click('btn-save-att'); eq('while it is being saved nobody can be taken off', off(), []);
  await add('P'); db.resume(); await settle();
  eq('somebody added while it was saving: said that they are not saved yet, and kept on the phone', [p.text('take-status'), db.get('attendance/S27/rush_1/C/present'), db.get('attendance/S27/rush_1/P'), JSON.parse(phone['ops-roll:S27:rush_1']).P, off()], ['Saved, but not what you marked since. Press Save again.', true, null, true, ['P']]);
  await p.click('btn-save-att'); eq('and Save again saves them', [p.text('take-status'), db.get('attendance/S27/rush_1/P/present'), phone], ['Saved.', true, {}]);
  await p.click(row('chapter_1')); await add('C'); await p.click(row('rush_1')); p.answer = function () { return false; }; await p.click(row('chapter_1'));
  eq('the roll on the phone is not wanted: they are off it again', [shown(), missing().length, phone], [['AD', 'A'], 4, {}]);
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await add('C'); db.fails = function (kind) { return kind === 'update'; }; await p.click('btn-save-att');
  eq('the save is refused: they are still there and can be taken off', [on('C'), off(), /still on this phone/.test(p.text('take-status'))], ['Present', ['C'], true]);
  phone = {}; p = await open2(who()); await p.click(row('chapter_1')); await add('C'); next('F27'); await p.click('btn-save-att');
  eq('the next semester has started: the message names them too, because the new roll will not list them', / Absent: Ann Example\. Added by hand: Cole Sample\.$/.test(p.text('take-status')), true);

  // Picked, but Add to the roll was never pressed: Save would leave them out without a word
  var seen = 0, PICKED = 'Cole Sample is picked but not on the roll yet. Press Add to the roll, or set Name back to Pick a name.';
  function line(id) { return [p.text(id), p.$(id).className]; }
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await p.click('btn-save-att'); eq('saved', p.text('take-status'), 'Saved.');
  p.$('add-status').scrollIntoView = function () { seen++; }; p.asked.length = 0; was = db.get(''); p.$('add-uid').value = 'C'; await p.click('btn-save-att');
  eq('a name is picked and Save is pressed: it stops before the question, writes nothing and says why, where it can be seen', [p.asked, JSON.stringify(db.get('')) === JSON.stringify(was), line('add-status'), p.$('take-more').open, seen], [[], true, [PICKED, 'status-line error'], true, 1]);
  eq('the "Saved." of before is gone, and Save can be pressed again', [p.text('take-status'), !!p.$('btn-save-att').disabled], ['', false]);
  p.$('add-uid').value = ''; p.$('add-uid').fire('change'); eq('Name back to Pick a name: the line goes', line('add-status'), ['', 'status-line']);
  await p.click('btn-save-att'); eq('and it saves without them', [p.asked.length, p.text('take-status'), db.get('attendance/S27/chapter_1/C')], [1, 'Saved.', null]);
  p.$('add-uid').value = 'C'; await p.click('btn-save-att'); await p.click('btn-add-uid'); await p.click('btn-save-att');
  eq('or Add to the roll and Save again: they are on it', [p.text('take-status'), db.get('attendance/S27/chapter_1/C/present'), p.text('add-status')], ['Saved.', true, '']);

  function takeOff(uid) { p.later(1000); return p.click(p.all('.off-btn').filter(function (b) { return b.getAttribute('data-uid') === uid; })[0]); }
  // The wrong person was added, the right one is picked, and the wrong one is taken off: the pick stays
  var LENA = 'Pia Pledge is picked but not on the roll yet. Press Add to the roll, or set Name back to Pick a name.';
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('C'); p.$('add-uid').value = 'P'; await takeOff('C');
  eq('somebody is taken off while somebody else is picked: the pick stays, and the line says who went', [p.$('add-uid').value, line('add-status')], ['P', ['Cole Sample taken off the roll.', 'status-line']]);
  p.asked.length = 0; await p.click('btn-save-att'); eq('... so Save still stops and names them', [p.asked, line('add-status')[0]], [[], LENA]);
  await add('C'); p.$('add-uid').value = 'P'; await p.click('btn-save-att'); await takeOff('C'); eq('... and a line that says so stays too', line('add-status')[0], LENA);

  // Two quick taps on Add to the roll
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); p.$('add-uid').value = 'C'; p.$('btn-add-uid').fire('click'); await p.click('btn-add-uid');
  eq('a second tap on Add to the roll: added once, and it still says so', [shown(), line('add-status')], [['AD', 'A', 'C'], ['Cole Sample added as present. Press Save attendance.', 'status-line success']]);

  // Remove is never cut off with a long name: it stands under it, at the left. At the right, the second of two quick taps would hit Absent of the next person
  function li(uid) { return p.all('#take-list li').filter(function (l) { return l.getAttribute('data-uid') === uid; })[0]; }
  function parts(uid) { return li(uid).childNodes.map(function (n) { return n.className; }); }
  eq('Remove is a part of the row between the name and the marks, not of the name', parts('C'), ['bro-name', 'btn-text off-btn', 'option-presets']);
  eq('the name has the first line to itself, so Remove is not above or beside Absent', li('C').querySelector('.bro-name').getAttribute('style'), 'flex-basis:100%;');
  eq('only that row may take a second line', ['AD', 'A', 'C'].map(function (u) { return li(u).getAttribute('style') || ''; }), ['', '', 'flex-wrap:wrap;']);

  // A message about another roll, or what to write down, is not wiped by adding somebody
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await mark('A', '1'); db.fails = db.stalled = function (kind) { return kind === 'update'; };
  await p.click('btn-save-att'); await p.click(row('rush_1')); db.resume(); await settle(); db.fails = false; all = line('take-status');
  eq('Chapter 1 was refused while Rush 1 is open: said', [/^The roll of "Chapter 1": PERMISSION_DENIED/.test(all[0]), all[1]], [true, 'status-line error']);
  await add('C'); eq('somebody added to Rush 1: it still says that Chapter 1 is not saved', line('take-status'), all);
  await offFirst(); eq('taken off again: also', [line('take-status'), Object.keys(phone)], [all, [CH]]);
  await p.click(row('chapter_1')); await mark('A', '0'); await add('C'); next('F27'); await p.click('btn-save-att'); all = line('take-status'); await add('P');
  eq('the next semester has started: the names to write down stay as well', [/^Fall 2027 has started, .* Absent: Ann Example\. /.test(all[0]), line('take-status')], [true, all]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await p.click('btn-save-att'); await add('C'); eq('but "Saved." goes: it is not true for them', line('take-status'), ['', 'status-line']);

  // Added by mistake and taken off again: the roll is as it was, so nothing is unsaved
  function leaves() { var e = { preventDefault: function () { this.stopped = true; } }; p.keys.beforeunload(e); return !!e.stopped; }
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('C'); eq('added: the browser warns before the page is left', leaves(), true);
  await offFirst(); eq('taken off: no warning, and nothing on the phone', [leaves(), phone], [false, {}]);
  await add('C'); await p.ops.saveAttendance('S27', 'chapter_1', { A: true }); await settle(); await offFirst(); p.asked.length = 0; await p.click(row('chapter_1'));
  eq('another officer corrected the roll meanwhile: opened again it asks nothing and shows the correction', [p.asked, on('A')], [[], 'Present']);
  await mark('A', '0'); await add('C'); await offFirst(); eq('something else was marked too: that is kept', [leaves(), JSON.parse(phone[CH])], [true, { A: false }]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await add('C'); await offFirst(); eq('the same for a roll not saved yet', [leaves(), phone], [false, {}]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); db.stalled = function (kind) { return kind === 'update'; }; await p.click('btn-save-att'); await add('C'); db.resume(); await settle();
  all = p.text('take-status'); await offFirst();
  eq('added while it was saving and taken off after: nothing is left to save again', [all, line('take-status'), leaves(), phone], ['Saved, but not what you marked since. Press Save again.', ['', 'status-line'], false, {}]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('C'); db.fails = function (kind) { return kind === 'update'; }; await p.click('btn-save-att'); await offFirst();
  eq('the save was refused, then taken off: it does not say any more that the roll is on the phone', [line('take-status'), phone], [['', 'status-line'], {}]);

  // Two quick taps on Remove: the next person has moved up under the finger, with Remove in the same place
  function tapAt(i) { var b = p.all('#take-list li')[i].querySelector('.off-btn'); if (b) b.fire('click'); }
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('L'); await add('C'); await add('P'); all = shown().indexOf('L'); p.later(5000); tapAt(all); tapAt(all);
  eq('Remove tapped twice: one person goes, not two, and it says who', [shown(), line('add-status')[0]], [['AD', 'A', 'C', 'P'], 'Lena Late taken off the roll.']);
  p.later(1000); tapAt(all); eq('a second later the next one can go', shown(), ['AD', 'A', 'P']);
  p.later(-3600000); tapAt(all); eq('also when the clock of the phone was set back', shown(), ['AD', 'A']);

  // "Saved." is about what was saved
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await p.click('btn-save-att'); await mark('A', '0'); eq('Absent pressed for who is absent already: still saved', [p.text('take-status'), leaves(), phone], ['Saved.', false, {}]);
  await mark('A', '1'); eq('somebody is marked after it was saved: it does not say saved any more', [line('take-status'), leaves()], [['', 'status-line'], true]);
  await p.click('btn-save-att'); all = p.text('take-status'); await p.click(row('rush_1')); eq('another event is opened: "Saved." was not about that one', [all, line('take-status')], ['Saved.', ['', 'status-line']]);
  await p.click(row('chapter_1')); await mark('A', '0'); await p.click('btn-save-att'); all = p.text('take-status'); await p.click('btn-all-present'); eq('Everyone present after it was saved: the same', [all, line('take-status')], ['Saved.', ['', 'status-line']]);

  // Another officer corrects the roll that is open here
  function other(set) { return p.ops.saveAttendance('S27', 'chapter_1', set).then(settle); }
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await other({ A: true });
  eq('Ann was corrected to Present on another page: this one shows it and says so', [on('A'), line('take-status')], ['Present', ['Another officer just changed this roll, and the list shows it: Ann Example.', 'status-line']]);
  await add('C'); p.asked.length = 0; await p.click('btn-save-att'); eq('... and saving here does not undo it', [p.asked, db.get('attendance/S27/chapter_1/A/present'), db.get('myAttendance/S27/A/chapter_1/present')], [['Save: 3 present, 0 absent.\n\nAbsent: nobody'], true, true]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await mark('AD', '0'); await other({ A: true, AD: true, P: false });
  eq('what was marked here stays, and nobody is put into the list under the finger', [on('AD'), on('A'), shown(), JSON.parse(phone[CH])], ['Absent', 'Present', ['AD', 'A'], { AD: false }]);
  await p.click('btn-save-att'); eq('... it is saved, and who they added is left as they are', ['AD', 'A', 'P'].map(function (u) { return db.get('attendance/S27/chapter_1/' + u + '/present'); }), [false, true, false]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('C'); await other({ C: true }); eq('somebody added here was saved by them too: on the roll for good', [shown(), off()], [['AD', 'A', 'C'], []]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await add('C'); db.stalled = asks; await p.click('btn-save-att'); db.stalled = false; await other({ A: true }); all = on('A'); db.resume(); await settle();
  eq('the correction comes while a save is on its way: that save wins, and the list shows what is stored', [all, on('A') === (db.get('attendance/S27/chapter_1/A/present') ? 'Present' : 'Absent'), off()], ['Absent', true, []]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await mark('AD', '0'); db.stalled = asks; await p.click('btn-save-att'); db.stalled = false; await other({ A: true }); next('F27'); db.resume(); await settle();
  eq('the same, but the save is refused: the correction is shown, the mark made here stays, and so does what went wrong', [on('AD'), on('A'), /^Fall 2027 has started/.test(p.text('take-status'))], ['Absent', 'Present', true]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); await p.ops.saveAttendance('S27', 'rush_1', { AD: false, A: true, L: false }); await settle();
  eq('a new roll that somebody else saved first: theirs, with what was marked here', [on('AD'), on('A'), on('L')], ['Present', 'Present', 'Absent']);

  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); await p.click('btn-save-att');
  eq('a first save with people left unmarked: only "Saved.", they show as absent, and nothing is unsaved', [line('take-status'), on('AD'), on('A'), on('L'), leaves(), phone], [['Saved.', 'status-line success'], 'Present', 'Absent', 'Absent', false, {}]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); db.stalled = function (kind) { return kind === 'update'; }; await p.click('btn-save-att'); await mark('A', '1');
  all = p.text('take-status'); db.stalled = false; db.resume(); await settle(); eq('marked while it was saving: "Saving…" stays until the answer, then that mark is kept and the rest is absent', [all, on('A'), on('L'), p.text('take-status')], ['Saving…', 'Present', 'Absent', 'Saved, but not what you marked since. Press Save again.']);
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); await other({ A: true }); await p.click(row('rush_1')); eq('another event is opened: what somebody changed on the roll before is not said there', line('take-status'), ['', 'status-line']);
  await p.click(row('chapter_1')); await p.click('btn-save-att'); await other({ A: false }); all = p.text('take-status'); await mark('AD', '0');
  eq('saved, corrected by somebody else, then marked here: "Saved." goes', [all, line('take-status')], ['Saved. Another officer just changed this roll, and the list shows it: Ann Example.', ['', 'status-line']]);

  // Another officer removes the event while its roll is open here
  var GONE = 'Another officer removed "Rush 1", so it cannot be saved here.', w;
  async function removed(id) { var u = {}; u['events/S27/' + id] = null; u['attendance/S27/' + id] = null; await db.ref().update(u); return settle(); }
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); p.asked.length = 0; await removed('rush_1'); was = JSON.stringify(db.get('')); await p.click('btn-save-att');
  eq('the roll of an event that was removed: nothing is written, so it does not come back without a title', [line('take-status'), p.asked, JSON.stringify(db.get('')) === was, !!p.$('btn-save-att').disabled], [[GONE, 'status-line error'], [], true, false]);
  p.$('ed-title').value = 'Rush night'; await p.click('btn-ed-save'); eq('nor by Save changes', [line('ed-status'), JSON.stringify(db.get('')) === was, !!p.$('btn-ed-save').disabled], [[GONE, 'status-line error'], true, false]);
  p.asked.length = 0; await p.click('btn-ed-delete'); eq('nor is it removed a second time: said, no question, nothing written', [line('ed-status'), p.asked, JSON.stringify(db.get('')) === was], [['Another officer already removed "Rush 1".', 'status-line error'], [], true]);
  await p.click(row('chapter_1')); await p.click('btn-save-att'); eq('another event is opened: that one is saved', p.text('take-status'), 'Saved.');
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); await mark('AD', '1'); db.stalled = asks; await p.click('btn-save-att'); db.stalled = false; await removed('rush_1'); db.resume(); await settle();
  eq('heard of only while it was saving, as on a phone that was asleep: the same', [p.text('take-status'), db.get('events/S27/rush_1'), db.get('attendance/S27/rush_1')], [GONE + ' The roll is still on this phone.', null, null]);
  phone = {}; p = await open2(who(), null, true); await p.click(row('rush_1')); p.$('ed-title').value = 'Rush night'; db.stalled = asks; await p.click('btn-ed-save'); db.stalled = false; await removed('rush_1'); db.resume(); await settle();
  eq('... and for Save changes', [p.text('ed-status'), db.get('events/S27/rush_1')], [GONE, null]);

  // A mark says present or absent and nothing else, in both places; the change log says who saved it
  phone = {}; w = who(); w.users.SC = { name: 'Sam Scribe', role: 'user', status: 'active', perms: { attendance: true } }; w.directory.SC = { name: 'Sam Scribe', status: 'active' }; w.attendance.S27.chapter_1.A = { present: false, markedBy: 'AD', markedAt: '2027-01-17T23:00:00Z' };
  db = makeDb(w); all = Rules.guard(db, 'SC'); p = await open('attendance', db, 'SC'); await p.click(row('rush_1')); await mark('A', '1'); await p.click('btn-save-att');
  eq('a mark holds nothing but present, the rules allow it, and the line in the change log names the officer', [p.text('take-status'), db.get('attendance/S27/rush_1/A'), db.get('attendance/S27/rush_1/AD'), db.get('myAttendance/S27/A/rush_1'), Object.values(db.get('changeLog/S27')).map(function (l) { return [l.where, l.byName || l.by]; }), all],
    ['Saved.', { present: true }, { present: false }, { present: true }, [['rush_1', 'Sam Scribe']], []]);
  eq('an older mark stays as it is', db.get('attendance/S27/chapter_1/A/markedBy'), 'AD');

  // A name is picked but not added, and the roll is shown again
  phone = {}; p = await open2(who(), null, true); await p.click(row('chapter_1')); p.$('add-uid').value = 'C'; p.$('ed-title').value = 'Chapter 1 (moved)'; await p.click('btn-ed-save');
  p.asked.length = 0; await p.click('btn-save-att'); eq('the title is changed: the pick stays, so Save still stops', [p.$('add-uid').value, p.asked, line('add-status')[0]], ['C', [], PICKED]);
  await p.click(row('rush_1')); eq('another event is opened: it says who was not added, and to what', [p.$('add-uid').value, line('add-status')], ['', ['Cole Sample was picked but not added to "Chapter 1 (moved)".', 'status-line error']]);
  await p.click(row('chapter_1')); eq('and that line goes with the next event', line('add-status'), ['', 'status-line']);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
