#!/usr/bin/env node
/**
 * Finalizing a semester (Semester setup): possible from two weeks before its last day, once no service or PD hours wait. It
 * marks the semester and opens the next one's update window in one write; brothers can then send no more hours, also from a
 * page that was open already; it can be taken back. The next semester is started later, on its own.
 * Real pages and scripts on the small test DOM and an in-memory database; invented names. Never touches the live database.
 * Usage: node scripts/finalize-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), settle = Page.settle, pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var LATE = '2027-05-10T15:00:00Z', EARLY = '2027-03-01T15:00:00Z';
function world(more) {
  return Object.assign({ settings: { currentTerm: 'S27' },
    terms: { S27: { label: 'Spring 2027', status: 'active', startDate: '2027-01-01', endDate: '2027-05-08' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, A: { name: 'Ann Example', role: 'user', status: 'active' } },
    directory: { AD: { name: 'Ada Admin', status: 'active' }, A: { name: 'Ann Example', status: 'active' } },
    updateWindows: { S27: { opensAt: '2026-12-27', opensAtMs: Date.parse('2026-12-27T05:00:00Z') } },
    service: { S27: { A: { s1: { eventName: 'Food bank', kind: 'external', hours: 2, date: '2027-04-01', status: 'approved' } } } } }, more);
}
var WAITS = { service: { S27: { A: { s1: { eventName: 'Food bank', hours: 2, date: '2027-04-01', status: 'pending' } } } }, pdHours: { S27: { A: { p1: { title: 'Talk', kind: 'workshop', hours: 1, date: '2027-04-02', status: 'pending' }, p2: { title: 'Talk 2', kind: 'workshop', hours: 1, date: '2027-04-03', status: 'pending' } } } } };
async function open(page, uid, w, o) {
  var s = { db: makeDb(w), writes: [] };
  s.p = await Page.open(page, s.db, uid, Object.assign({ now: LATE, before: function (box) { s.box = box; } }, o));
  if ((o || {}).no) s.p.answer = function () { return false; };
  s.db.fails = function (kind, path) { if (kind !== 'once') s.writes.push(path); return false; };
  return s;
}
function hidden(p, id) { return p.$(id).classList.contains('hidden'); }
function list(p) { return p.$('fz-list').innerHTML.replace(/<\/li><li>/g, ' | ').replace(/<[^>]*>/g, ''); }

(async function () {
  var s, w, rec, text = 'Spring 2027 is finalized, so no more hours can be sent for it. You can send hours for Fall 2027 once it has started.';

  s = await open('semester', 'AD', world(WAITS));
  eq('hours still wait: how many, and the button is off', [list(s.p), s.p.$('btn-finalize').disabled, hidden(s.p, 'btn-unfinalize')], ['Service hours: 1 waiting | PD hours: 2 waiting', true, true]);
  eq('each count leads to the page that decides it', (s.p.$('fz-list').innerHTML.match(/href="[^"]+"/g) || []), ['href="service"', 'href="pd-hours"']);

  s = await open('semester', 'AD', world(), { now: EARLY });
  eq('too early: from which day on, and the button is off', [list(s.p), s.p.$('btn-finalize').disabled], ['Service hours: none waiting | PD hours: none waiting | Spring 2027 ends on May 8, 2027. It can be finalized from Apr 24, 2027 on.', true]);

  s = await open('semester', 'AD', world(), { no: true });
  await s.p.click('btn-finalize');
  eq('the question says what happens; No writes nothing', [s.p.asked, s.writes], [['Finalize Spring 2027?\n\nNobody can send service or PD hours for it any more, and brothers are asked for their Fall 2027 update the next time they sign in.'], []]);

  s = await open('semester', 'AD', world());
  await s.p.click('btn-finalize'); rec = s.db.get('terms/S27');
  eq('finalized: who and when, the rest of the semester stays', [!!rec.finalizedAt, rec.finalizedBy, rec.finalizedByName, rec.status, rec.endDate], [true, 'AD', 'Ada Admin', 'active', '2027-05-08']);
  eq('the next semester is not started', [s.db.get('settings/currentTerm'), Object.keys(s.db.get('terms'))], ['S27', ['S27']]);
  w = s.db.get('updateWindows');
  eq('its update window is open today, and the old one closed with it', [w.F27.opensAt, w.S27.closesAtMs === w.F27.opensAtMs, s.box.OpsCore.openUpdateTerm(w, Date.parse(LATE))], ['2027-05-10', true, 'F27']);
  eq('all in one write', s.writes.filter(function (x) { return !/^changeLog/.test(x); }).length, 1);
  eq('the card says so', [list(s.p), hidden(s.p, 'btn-finalize'), hidden(s.p, 'btn-unfinalize'), s.p.text('fz-status')], ['Finalized on May 10, 2027 by Ada Admin. Nobody can send hours for Spring 2027 any more.', true, false, 'Spring 2027 is finalized. The Fall 2027 updates are open.']);
  eq('one line in the change log', Object.keys(s.db.get('changeLog/S27')).length, 1);
  w = s.db.get('');
  await s.p.click('btn-unfinalize'); rec = s.db.get('terms/S27');
  eq('taken back: the marks are gone, the window stays open', [rec.finalizedAt, rec.finalizedBy, rec.finalizedByName, rec.endDate, !!s.db.get('updateWindows/F27'), hidden(s.p, 'btn-finalize'), s.p.$('btn-finalize').disabled], [undefined, undefined, undefined, '2027-05-08', true, false, false]);

  s = await open('semester', 'AD', world({ updateWindows: { F27: { opensAt: '2027-05-01', opensAtMs: Date.parse('2027-05-01T04:00:00Z') } } }));
  await s.p.click('btn-finalize');
  eq('a window that is open already keeps its day', [s.db.get('updateWindows/F27/opensAt'), !!s.db.get('terms/S27/finalizedAt')], ['2027-05-01', true]);

  s = await open('semester', 'AD', world());
  s.db.put('service/S27/A/s9', { eventName: 'Late one', hours: 1, date: '2027-05-07', status: 'pending' });
  await s.p.click('btn-finalize');
  eq('hours that came in while the page was open: refused, nothing written', [s.p.text('fz-status'), s.writes, s.p.$('btn-finalize').disabled], ['New hours came in just now. Decide them first.', [], true]);

  s = await open('semester', 'AD', world()); s.db.put('settings/currentTerm', 'F27');
  await s.p.click('btn-finalize');
  eq('a page left open over Start finalizes nothing', [!!s.db.get('terms/S27/finalizedAt'), /^Fall 2027 has started/.test(s.p.text('fz-status'))], [false, true]);

  // The two pages where hours are sent.
  for (var f of [['log-service', 'sv', { 'sv-event': 'Food bank', 'sv-hours': '2', 'sv-kind': 'external', 'sv-vouch': 'Ada Admin', 'sv-date': '2027-05-07' }, 'service/S27/A'],
    ['log-pd', 'pd', { 'pd-kind': 'workshop', 'pd-title': 'Acme talk', 'pd-vouch': 'Ada Admin', 'pd-date': '2027-05-07' }, 'pdHours/S27/A']]) {
    s = await open(f[0], 'A', w);
    eq(f[0] + ', finalized: the sentence in place of the form, what was sent stays', [s.p.text(f[1] + '-closed'), hidden(s.p, f[1] + '-closed'), hidden(s.p, f[1] + '-form'), hidden(s.p, 'page-body')], [text, false, true, false]);
    var waits = JSON.parse(JSON.stringify(w)), node = f[3].split('/')[0]; waits[node] = { S27: { A: { e1: { eventName: 'Food bank', title: 'Acme talk', kind: 'external', hours: 1, date: '2027-05-07', status: 'pending', submittedAt: 1 } } } };
    s = await open(f[0], 'A', waits); var shut = s.p.all('.' + f[1] + '-withdraw').length; delete waits.terms.S27.finalizedAt; s = await open(f[0], 'A', waits);
    eq(f[0] + ', finalized: an entry opened again for review cannot be taken back, so there is no button for it', [shut, s.p.all('.' + f[1] + '-withdraw').length], [0, 1]);
    s.db.put('terms/S27/finalizedAt', LATE); s.db.fails = function (kind) { return kind === 'update'; }; await s.p.click(s.p.all('.' + f[1] + '-withdraw')[0]);
    eq(f[0] + ', open since before it was finalized: Take this back says why not, and the button goes', [s.p.alert, s.p.all('.' + f[1] + '-withdraw').length, !!s.db.get(f[3] + '/e1')], [text, 0, true]);
    s = await open(f[0], 'A', world());
    eq(f[0] + ', running: the form', [hidden(s.p, f[1] + '-closed'), hidden(s.p, f[1] + '-form')], [true, false]);
    var before = Object.keys(s.db.get(f[3]) || {}).length;
    Object.keys(f[2]).forEach(function (id) { s.p.$(id).value = f[2][id]; });
    s.db.put('terms/S27/finalizedAt', LATE); await s.p.click('btn-send');
    eq(f[0] + ', open since before it was finalized: nothing is sent, and it says why', [Object.keys(s.db.get(f[3]) || {}).length - before, s.p.text(f[1] + '-status'), !!s.p.$('btn-send').disabled], [0, text, false]);
  }

  var C = s.box.OpsCore;
  eq('the reminder on Home: from the day after the last day until it is finalized', [C.finalizeDue({ endDate: '2027-05-08' }, '2027-05-08'), C.finalizeDue({ endDate: '2027-05-08' }, '2027-05-09'), C.finalizeDue({ endDate: '2027-05-08', finalizedAt: LATE }, '2027-05-09'), C.finalizeDue({}, '2027-05-09'), C.finalizeDue(null, '2027-05-09')], [false, true, false, false, false]);
  eq('no last day set: it can be finalized any time', C.finalizeState({}, null, null, '2027-02-01').state, 'ready');

  console.log(pass + ' passed, ' + fail + ' failed.'); if (fail) process.exitCode = 1;
})();
