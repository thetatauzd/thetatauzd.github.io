#!/usr/bin/env node
/**
 * Three small things on the real pages, on the small test DOM and an in-memory database:
 *  - something saved in the evening shows that evening's day, not the next one (times are saved in UTC);
 *  - an officer with few permissions is not shown a photo button the rules refuse, or told to press what only an admin can;
 *  - the boxes people type in stop before what the database refuses.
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

  // ── Boxes that stop in time ──
  var rules = fs.readFileSync(path.join(__dirname, '..', 'firebase-database.rules.json'), 'utf8'), most = Number(/child\('reason'\)\.val\(\)\.length <= (\d+)/.exec(rules)[1]);
  function max(page, id) { var tag = new RegExp('<(?:input|textarea)[^>]* id="' + id + '"[^>]*>').exec(fs.readFileSync(path.join(__dirname, '..', 'portal', page + '.html'), 'utf8')); return Number((/maxlength="(\d+)"/.exec(tag[0]) || [])[1]); }
  eq('an excuse can be as long as the rules take, and no longer', max('excuse', 'x-reason'), most);
  eq('the other typed boxes have a limit', [max('excuse', 'x-event-text'), max('log-service', 'sv-event'), max('log-service', 'sv-vouch'), max('log-service', 'sv-notes'), max('service', 'bk-event'), max('login', 'reg-name'), max('login', 'reg-roll')], [120, 120, 120, 500, 120, 120, 20]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(2); });
