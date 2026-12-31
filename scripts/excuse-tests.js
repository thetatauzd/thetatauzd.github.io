#!/usr/bin/env node
/**
 * Excuse requests on the real pages (Demerits and Request an excuse): a decision never lands on a request that was taken back or
 * that another officer decided meanwhile, and says so; of several decisions the ones that were saved are off the list when
 * another one fails; and taking a request back takes its photos along, but not one another request still names.
 * Small test DOM, an in-memory database that refuses what the real rules refuse, invented names. Never touches the live database.
 * Usage: node scripts/excuse-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), Rules = require('./lib/rules.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function ask(eventId, more) { return Object.assign({ eventId: eventId, kind: 'absent', category: 'family', reason: 'A family wedding', status: 'pending', submittedAt: 1 }, more); }
function photo() { return { data: 'data:image/jpeg;base64,AAAA', w: 1, h: 1, bytes: 3, createdAt: 1 }; }
function world(excuses, photos) {
  var w = { settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-11' } }, users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, V: { name: 'Vic Regent', role: 'admin', status: 'active' } }, directory: {},
    events: { S27: { c1: { title: 'Chapter 1', type: 'chapter', date: '2027-02-28' }, c2: { title: 'Chapter 2', type: 'chapter', date: '2027-03-07' } } }, excuses: { S27: excuses }, excuseFlags: { S27: { c1: {}, c2: {} } }, proof: { excuse: { S27: photos || {} } } };
  [['A', 'Ann Example'], ['B', 'Ben Sample'], ['K', 'Kim Tester']].forEach(function (p) { w.users[p[0]] = { name: p[1], role: 'user', status: 'active' }; });
  Object.keys(w.users).forEach(function (u) { w.directory[u] = { name: w.users[u].name, status: 'active' }; });
  Object.keys(excuses).forEach(function (u) { Object.keys(excuses[u]).forEach(function (id) { var x = excuses[u][id]; if (x.eventId) w.excuseFlags.S27[x.eventId][u] = x.status; }); });
  return w;
}
var GONE = '\'s request was taken back or already decided, so nothing was changed.';

(async function () {
  var db, p, refused;
  async function demerits(excuses) { db = makeDb(world(excuses)); refused = Rules.guard(db, 'AD'); p = await Page.open('standards-board', db, 'AD'); }
  function button(key, v) { return p.all('.exc-act').filter(function (b) { return b.getAttribute('data-k') === key && b.getAttribute('data-v') === v; })[0]; }
  function note(key) { return p.all('.exc-note').filter(function (b) { return b.getAttribute('data-k') === key; })[0]; }
  function cards() { return p.all('#exc-list .req-card').map(function (c) { return c.getAttribute('data-k'); }); }
  function tick(key) { var c = p.all('.exc-cb').filter(function (b) { return b.getAttribute('data-k') === key; })[0]; c.checked = true; c.fire('change'); }
  function log() { return Object.values(db.get('changeLog/S27') || {}).map(function (l) { return l.detail; }); }
  function tab(v) { return p.click(p.all('#exc-tab button').filter(function (b) { return b.getAttribute('data-v') === v; })[0]); }

  // ── One decision ──
  await demerits({ A: { x1: ask('c1') } }); note('A|x1').value = 'Enjoy it'; await p.click(button('A|x1', 'approved'));
  eq('approved: the request, what other officers see and the change log', [db.get('excuses/S27/A/x1/status'), db.get('excuses/S27/A/x1/reviewNote'), db.get('excuses/S27/A/x1/reviewedByName'), db.get('excuseFlags/S27/c1/A'), log(), p.alert, cards(), refused],
    ['approved', 'Enjoy it', 'Ada Admin', 'approved', ['approved excuse for Ann Example (Chapter 1)'], undefined, [], []]);
  await tab('decided'); await p.click(button('A|x1', 'denied'));
  eq('a decision can still be changed', [db.get('excuses/S27/A/x1/status'), db.get('excuseFlags/S27/c1/A'), log()[1], p.alert], ['denied', 'denied', 'denied excuse for Ann Example (Chapter 1), was approved', undefined]);
  await demerits({ A: { x1: { eventText: 'Retreat', eventDate: '2027-02-27', kind: 'absent', reason: 'Work', status: 'pending', submittedAt: 1 } } });
  p.all('.exc-link')[0].value = 'c2'; await p.click(button('A|x1', 'approved'));
  eq('one for an event that was not listed is linked and decided at once', [db.get('excuses/S27/A/x1/eventId'), db.get('excuses/S27/A/x1/status'), db.get('excuseFlags/S27/c2/A'), log()], ['c2', 'approved', 'approved', ['approved excuse for Ann Example (Chapter 2)']]);

  // ── The page is old ──
  for (var v of ['approved', 'denied']) {
    await demerits({ A: { x1: ask('c1') } }); db.put('excuses/S27/A/x1', null); db.put('excuseFlags/S27/c1/A', null); await p.click(button('A|x1', v));
    eq('taken back while the page was open, then ' + v + ': it does not come back, nothing is logged, the page says so and the card is gone', [db.get('excuses/S27/A/x1'), db.get('excuseFlags/S27/c1/A'), log(), p.alert, cards()], [null, null, [], 'Ann Example' + GONE, []]);
  }
  await demerits({ A: { x1: ask('c1') } }); var other = await Page.open('standards-board', db, 'V'); await p.click(button('A|x1', 'approved'));
  p = other; await p.click(button('A|x1', 'denied'));
  eq('two officers: the second one does not overrule the first without knowing', [db.get('excuses/S27/A/x1/status'), db.get('excuses/S27/A/x1/reviewedByName'), db.get('excuseFlags/S27/c1/A'), log().length, p.alert, cards()], ['approved', 'Ada Admin', 'approved', 1, 'Ann Example' + GONE, []]);
  await demerits({ A: { x1: ask('c1') } }); db.stalled = function (kind, path) { return path === 'excuses/S27/A/x1'; }; button('A|x1', 'approved').fire('click'); await p.click(button('A|x1', 'approved')); db.resume(); await Page.settle();
  eq('two quick taps are one decision, and the second is not taken for somebody else\'s', [db.get('excuses/S27/A/x1/status'), log().length, p.alert], ['approved', 1, undefined]);

  // Deny by mistake, saved, and the page still reads the semester again: the card is off, so no tap on it is lost without a word.
  function off(key) { return [button(key, 'approved'), button(key, 'denied')].concat(p.all('.exc-cb').filter(function (b) { return b.getAttribute('data-k') === key; })).map(function (b) { return !!b.disabled; }); }
  await demerits({ A: { x1: ask('c1') }, B: { y1: ask('c1') } }); db.stalled = function (kind, path) { return kind === 'once' && path === 'attendance/S27'; };
  await p.click(button('A|x1', 'denied'));
  eq('a decision is being saved: its card is off, the others are not', [db.get('excuses/S27/A/x1/status'), off('A|x1'), off('B|y1')], ['denied', [true, true, true], [false, false, false]]);
  p.$('exc-search').value = 'e'; p.$('exc-search').fire('input'); await Page.settle();
  eq('... also when the list is drawn again meanwhile', [off('A|x1'), off('B|y1')], [[true, true, true], [false, false, false]]);
  db.resume(); await Page.settle(); p.$('exc-search').value = ''; p.$('exc-search').fire('input'); await tab('decided'); await p.click(button('A|x1', 'approved'));
  eq('... and then it can be changed under Decided', [db.get('excuses/S27/A/x1/status'), log().length, p.alert], ['approved', 2, undefined]);

  // An event id made up in the browser console, a word every list knows: the page opens all the same, and it can be denied
  await demerits({ A: { x1: ask('c1') }, B: { y1: ask('c1'), y2: ask('c1') } }); db.put('excuses/S27/B/y2/eventId', 'constructor'); p = await Page.open('standards-board', db, 'AD');
  eq('a made up event id does not stop the page', cards().sort(), ['A|x1', 'B|y1', 'B|y2']); await p.click(button('B|y2', 'denied')); eq('... and is denied like any other', db.get('excuses/S27/B/y2/status'), 'denied');

  // ── Several at once ──
  await demerits({ A: { x1: ask('c1'), x2: ask('c2') }, B: { y1: ask('c1') }, K: { z1: ask('c1') } }); ['A|x1', 'B|y1', 'K|z1'].forEach(tick); db.put('excuses/S27/B/y1', null); db.put('excuseFlags/S27/c1/B', null);
  var rules = db.fails; db.fails = function (kind, path, value) { return rules(kind, path, value) || (kind === 'update' && 'excuses/S27/K/z1/status' in value); };
  await p.click('btn-exc-approve-sel');
  eq('one saved, one taken back, one that failed: each is said by name, and only what was saved is logged', [db.get('excuses/S27/A/x1/status'), db.get('excuses/S27/B/y1'), db.get('excuses/S27/K/z1/status'), p.alert, log()], ['approved', null, 'pending', 'Ben Sample' + GONE + '\nKim Tester: PERMISSION_DENIED: Permission denied', ['approved excuse for Ann Example (Chapter 1)']]);
  eq('the page is read again: what was saved is not shown as waiting, and the one that failed is still ticked', [cards(), p.text('exc-sel-count')], [['K|z1', 'A|x2'], '1 selected']);
  await demerits({ A: { x1: ask('c1') }, K: { z1: ask('c1') } }); ['A|x1', 'K|z1'].forEach(tick); note('K|z1').value = 'Talk to me after chapter'; rules = db.fails;
  db.fails = function (kind, path, value) { return rules(kind, path, value) || (kind === 'update' && 'excuses/S27/K/z1/status' in value); }; await p.click('btn-exc-deny-sel');
  eq('the note typed for the one that failed is still in its box', [cards(), note('K|z1').value, off('K|z1')], [['K|z1'], 'Talk to me after chapter', [false, false, false]]);
  db.fails = rules; await p.click('btn-exc-deny-sel'); eq('... and goes along when it is sent again', [db.get('excuses/S27/K/z1/status'), db.get('excuses/S27/K/z1/reviewNote')], ['denied', 'Talk to me after chapter']);
  await demerits({ A: { x1: ask('c1'), x2: ask('c2') }, K: { z1: ask('c1') } }); tick('K|z1');
  db.fails = false; await p.click('btn-exc-approve-sel'); eq('and can be tried again', [db.get('excuses/S27/K/z1/status'), cards(), p.hidden('exc-bulk')], ['approved', ['A|x1', 'A|x2'], true]);
  await demerits({ A: { x1: ask('c1') } }); note('A|x1').value = 'Typed'; db.fails = function (kind) { return kind === 'update'; }; await p.click(button('A|x1', 'approved'));
  eq('nothing saved: it says why, and the note that was typed stays', [p.alert, note('A|x1').value, log()], ['PERMISSION_DENIED: Permission denied', 'Typed', []]);

  // ── Taking a request back ──
  async function mine(excuses, photos) { db = makeDb(world({ A: excuses }, { A: photos })); refused = Rules.guard(db, 'A'); p = await Page.open('excuse', db, 'A'); }
  function back(id) { return p.click(p.all('.x-withdraw').filter(function (b) { return b.getAttribute('data-id') === id; })[0]); }
  function photos() { return Object.keys(db.get('proof/excuse/S27/A') || {}); }
  await mine({ x1: ask('c1', { photoIds: ['ph1', 'ph2'] }), x2: ask('c2', { photoIds: ['ph3'] }) }, { ph1: photo(), ph2: photo(), ph3: photo() }); await back('x1');
  eq('its photos go with it, those of another request stay, and the rules allow it', [Object.keys(db.get('excuses/S27/A')), db.get('excuseFlags/S27/c1/A'), db.get('excuseFlags/S27/c2/A'), photos(), p.alert, refused], [['x2'], null, 'pending', ['ph3'], undefined, []]);
  await mine({ x1: ask('c1', { photoIds: ['ph1'] }), x2: ask('c2', { photoIds: ['ph1'] }) }, { ph1: photo() }); await back('x1');
  eq('two events ticked together share their photo: it stays with the request that is left', [Object.keys(db.get('excuses/S27/A')), photos()], [['x2'], ['ph1']]);
  await back('x2'); eq('and goes with the last one', [db.get('excuses/S27/A/x2'), photos(), refused], [null, [], []]);
  await mine({ x1: ask('c1') }, {}); await back('x1'); eq('without a photo', [db.get('excuses/S27/A/x1'), db.get('excuseFlags/S27/c1/A'), p.alert], [null, null, undefined]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
