#!/usr/bin/env node
/**
 * Five small things on the real pages, on the small test DOM and an in-memory database:
 *  - something saved in the evening shows that evening's day, not the next one (times are saved in UTC);
 *  - an officer with few permissions is not shown a photo button the rules refuse, or told to press what only an admin can;
 *  - the boxes people type in stop before what the database refuses;
 *  - what is stored as a number in Chapter Settings is shown as text, also when it is no number;
 *  - Demerits, Treasurer and Review service hours keep up to date in the browser what they read again after every action, and nothing else.
 * Invented people only. Never touches the live database.
 * Usage: node scripts/officer-view-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js');
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var NYE = '2027-01-01T04:30:00.000Z', JAN20 = '2027-01-21T02:00:00.000Z';   // December 31 at 11:30 PM and January 20 at 9 PM, here
function world() {
  return {
    settings: { currentTerm: 'S27', history: { h1: { group: 'policy', changedByName: 'Ada Admin', changedAt: JAN20 } } },
    terms: { S27: { label: 'Spring 2027', startDate: '2027-01-10', endDate: '2027-05-08', status: 'active', duesChargedAt: JAN20 } },
    excuses: { S27: { B1: { x1: { status: 'approved', reason: 'A made-up reason', eventText: 'Chapter 1', eventDate: '2027-01-17', kind: 'absent', submittedAt: '2027-01-15T15:00:00.000Z', reviewedAt: JAN20, reviewedByName: 'Ada Admin' } } } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, TC: { name: 'Toni Tech', role: 'brother', status: 'active', perms: { settings: true } },
      PA: { name: 'Pat Aunt', role: 'brother', status: 'active', perms: { settings: true, pledges: true } }, SV: { name: 'Sam Service', role: 'brother', status: 'active', perms: { service: true, pd: true, standards: true } }, B1: { name: 'Bo Brother', role: 'brother', status: 'active' } },
    directory: { AD: { name: 'Ada Admin', status: 'active', sortOrder: 1 }, TC: { name: 'Toni Tech', status: 'active', sortOrder: 2 }, SV: { name: 'Sam Service', status: 'active', sortOrder: 3 }, B1: { name: 'Bo Brother', status: 'active', sortOrder: 4 } },
    updateWindows: { S27: { opensAt: '2026-12-27T05:00:00.000Z' } },
    updates: { S27: { B1: { status: 'active', submittedAt: NYE } } },
    service: { S27: { B1: { s1: { eventName: 'Park day', hours: 2, status: 'approved', date: '2027-01-15', photoIds: ['ph1'] } } } },
    pdHours: { S27: { B1: { p1: { title: 'Workshop', kind: 'workshop', kindLabel: 'Workshop', hours: 1, status: 'approved', date: '2027-01-15', photoIds: ['ph2'] } } } }
  };
}
function whole(p, id) { return (id ? p.$(id) : p.all('main')[0]).textContent.replace(/\s+/g, ' '); }

(async function () {
  var p, db;

  // ── The evening's own day ──
  p = await Page.open('brother-updates', makeDb(world()), 'AD', { now: '2026-12-31T23:35:00' });
  eq('Brother updates: sent on New Year\'s Eve at 11:30 PM', [(whole(p, 'everyone-body').match(/Active, \w+ \d+/g) || []), /Sent Dec 31\b/.test(whole(p, 'panel-sent')), /Jan 1\b/.test(whole(p))], [['Active, Dec 31'], true, false]);
  p = await Page.open('settings', makeDb(world()), 'AD', { now: '2027-01-20T21:05:00' });
  eq('Chapter settings: a change made at 9 PM', whole(p, 'hist-list').match(/Jan 2\d, 2027/g), ['Jan 20, 2027']);
  p = await Page.open('standards-board', makeDb(world()), 'AD', { now: '2027-01-20T21:05:00' });
  await p.click(p.all('#exc-tab button').filter(function (b) { return b.getAttribute('data-v') === 'decided'; })[0]);
  eq('Demerits: an excuse decided at 9 PM', p.all('.req-decided').map(function (e) { return e.textContent; }), ['Approved by Ada Admin · Jan 20']);
  p = await Page.open('treasurer', makeDb(world()), 'AD', { now: '2027-01-20T21:05:00' });
  eq('Treasurer: dues charged at 9 PM', p.text('tr-dues-charged'), 'Jan 20');
  // Any portal script: a saved time goes through new Date() before it is written as a day. These two are plain days.
  var DAYS = ['w.opensAt', 'p.depledgedAt'], JS = path.join(__dirname, '..', 'portal', 'js'), cut = [];
  fs.readdirSync(JS).filter(function (f) { return /\.js$/.test(f) && f !== 'ops-core.js'; }).forEach(function (f) {
    var code = fs.readFileSync(path.join(JS, f), 'utf8');
    (code.match(/\b(?:shortDate|fmtDate|ymd|day)\([\w.]*(?:At|\.since)\)/g) || []).concat(code.match(/new Date\(\)\.toISOString\(\)\.slice\(0, 10\)|At \|\| ''\)\.slice\(0, 10\)/g) || []).forEach(function (m) { if (DAYS.indexOf(m.replace(/^\w+\(|\)$/g, '')) === -1) cut.push(f + ' ' + m); });
  });
  eq('no portal script cuts a saved time to its UTC day', cut, []);

  // ── Few permissions ──
  async function photos(uid) { p = await Page.open('member', makeDb(world()), uid, { search: '?uid=B1', now: '2027-02-01T12:00:00' }); return [/Park day/.test(p.text('m-service')), /Photo 1/.test(whole(p, 'm-service')), /Workshop/.test(p.text('m-pd')), /Photo 1/.test(whole(p, 'm-pd'))]; }
  eq('Member page: settings alone sees the entries, without photo buttons the rules refuse', await photos('TC'), [true, false, true, false]);
  eq('Member page: whoever runs the pledge class has them for service hours', await photos('PA'), [true, true, true, false]);
  eq('Member page: whoever reviews hours has the buttons', await photos('SV'), [true, true, true, true]);
  eq('Member page: an admin too, and a brother on their own page', [await photos('AD'), await photos('B1')], [[true, true, true, true], [true, true, true, true]]);
  async function savePositions(uid) { db = makeDb(world()); p = await Page.open('settings', db, uid, { globals: { prompt: function () { return 'a vote'; } } }); await p.click('btn-pos-save'); return p.text('pos-status'); }
  eq('Chapter settings: an admin is told what to press after a change of positions', await savePositions('AD'), 'Saved. Now press Recompute permissions from positions on User management.');
  eq('Chapter settings: anybody else to ask an admin', await savePositions('TC'), 'Saved. It counts once an admin presses Recompute permissions from positions on User management: ask one.');

  // ── Numbers from Chapter Settings ──
  // The settings page saves numbers only, but the rules take any text from whoever holds settings.
  var MARKUP = '"><img src=x onerror=boom()>', odd = world();
  odd.settings.eventTypes = { chapter: { excused: MARKUP, unexcused: 2, freePerTerm: MARKUP } };
  odd.events = { S27: { c1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-17', recorded: true }, c2: { title: 'Chapter 2', type: 'chapter', date: '2027-01-24' } } };
  odd.attendance = { S27: { c1: { B1: { present: false } } } }; odd.myAttendance = { S27: { B1: { c1: { present: false } } } }; odd.excuseFlags = { S27: { c1: { B1: 'approved' }, c2: { B1: 'pending' } } };
  odd.excuses.S27.B1 = { x1: { eventId: 'c1', kind: 'absent', reason: 'Work', status: 'approved', submittedAt: 1 }, x2: { eventId: 'c2', kind: 'absent', reason: 'Work', status: 'pending', submittedAt: 2 } };
  for (var at of [['tracker', 'B1', '', 'st-timeline'], ['member', 'SV', '?uid=B1', 'm-timeline'], ['standards-board', 'AD', '', 'exc-list']]) {
    p = await Page.open(at[0], makeDb(odd), at[1], { search: at[2], now: '2027-02-01T12:00:00' });
    eq(at[0] + ': markup in a setting is shown as the characters it is', [p.$(at[3]).textContent.indexOf(MARKUP) !== -1, p.$(at[3]).querySelectorAll('img').length], [true, 0]);
  }

  // ── What is read again after every action ──
  // Firebase answers a read of a path that has a listener from the browser. The test database cannot show what that saves, so: which paths have one.
  var heard, PER_PAGE = ['attendance/S27', 'service/S27', 'events/S27', 'directory'];
  async function live(page, uid) {
    heard = []; var w = world(); w.service.S27.B1.s1.reviewedAt = JAN20; db = makeDb(w); db.live = true; var ref = db.ref;
    db.ref = function (at) { var r = ref(at), on = r.on; r.on = function (type, hear, no) { heard.push(at); return on(type, hear, no); }; return r; };
    p = await Page.open(page, db, uid, { now: '2027-02-01T12:00:00' });
  }
  function ears() { return PER_PAGE.concat('familyTree/members', 'ledger/S27').filter(function (x) { return heard.indexOf(x) !== -1; }); }
  await live('standards-board', 'AD'); eq('Demerits: only what is big or shared', heard, PER_PAGE);
  p.$('adj-uid').value = 'B1'; p.$('adj-points').value = '2'; p.$('adj-reason').value = 'x'; await p.click('btn-adj'); eq('... once, also after something was saved and all was read again', [p.text('adj-status'), heard], ['Added.', PER_PAGE]);
  await live('treasurer', 'AD'); eq('Treasurer: the same, never the ledger', heard, PER_PAGE);
  await live('service', 'SV'); eq('Review service hours', heard, ['service/S27', 'directory', 'familyTree/members']);
  await live('pd-hours', 'SV'); eq('Review PD hours: nothing, a semester of them is small', heard, []);
  await live('semester', 'AD'); eq('Semester Setup: only the events, as before. Start reads everything from the site', ears(), ['events/S27']);
  await live('service', 'SV'); var drawn = whole(p);
  await db.ref().update({ 'service/S27/B1/s2': { eventName: 'Food bank', kind: 'external', hours: 3, status: 'pending', date: '2027-01-20', submittedAt: 1, vouchedBy: 'Sam' }, 'service/S27/B1/s3': { eventName: 'Car wash', kind: 'internal', hours: 1, status: 'pending', date: '2027-01-21', submittedAt: 2, vouchedBy: 'Sam' } }); await Page.settle();
  eq('something is sent while the page is open: nothing moves under the finger', whole(p) === drawn, true);
  await p.click(p.all('.dn-again')[0]); eq('... and after the next action it is there', [p.text('rv-count'), p.text('rv-status')], ['3 pending', 'Bo Brother\'s entry is back under To review.']);
  db = makeDb(world()); var no = require('./lib/rules.js').guard(db, 'TC'); p = await Page.open('standards-board', db, 'TC', { now: '2027-02-01T12:00:00' });
  eq('a path the rules refuse stays silent: the page opens as before', [p.alert, /Bo Brother/.test(whole(p)), no.length > 0], [undefined, true, true]);

  // ── Boxes that stop in time ──
  var rules = fs.readFileSync(path.join(__dirname, '..', 'firebase-database.rules.json'), 'utf8'), most = Number(/child\('reason'\)\.val\(\)\.length <= (\d+)/.exec(rules)[1]);
  function max(page, id) { var tag = new RegExp('<(?:input|textarea)[^>]* id="' + id + '"[^>]*>').exec(fs.readFileSync(path.join(__dirname, '..', 'portal', page + '.html'), 'utf8')); return Number((/maxlength="(\d+)"/.exec(tag[0]) || [])[1]); }
  eq('an excuse can be as long as the rules take, and no longer', max('excuse', 'x-reason'), most);
  eq('the other typed boxes have a limit', [max('excuse', 'x-event-text'), max('log-service', 'sv-event'), max('log-service', 'sv-vouch'), max('log-service', 'sv-notes'), max('service', 'bk-event'), max('login', 'reg-name'), max('login', 'reg-roll')], [120, 120, 120, 500, 120, 120, 20]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(2); });
