#!/usr/bin/env node
/**
 * The Attendance page on a slow connection (portal/attendance.html, js/attendance.js): nothing can be opened or added
 * before the events and the marks are in. Before that an event would open with an empty roll, which Save would write over
 * the real one, and a new event could take the place of one with the same title. Semester Setup's list of new events
 * waits the same way. Real pages and scripts on the small test DOM and an in-memory database; invented names. Never touches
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

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
