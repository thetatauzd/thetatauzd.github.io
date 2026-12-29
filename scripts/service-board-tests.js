/**
 * The leaderboards on the real pages. Service: log-service, service and member save an entry with its kind, the board in
 * serviceBoard/{term} follows, and service-board shows it. PD: pd-hours and member approve, pdBoard/{term} follows, and
 * pd-board shows it. Real ops-core.js, family-tree-core.js, ops-db.js and
 * ops-photos.js on the small test DOM and an in-memory database. Invented names. Never touches the live database.
 * Usage: node scripts/service-board-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), open = Page.open, settle = Page.settle, C = require('../portal/js/ops-core.js').OpsCore;
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function done(hours, o) { return Object.assign({ eventName: 'Food bank', hours: hours, date: '2027-02-01', status: 'approved', countsAsEvent: true }, o); }
function world() {
  return { settings: { currentTerm: 'S27' }, terms: { F26: { label: 'Fall 2026', status: 'closed', closedAt: '2026-12-31T12:00:00.000Z' }, S27: { label: 'Spring 2027', startDate: '2027-01-01' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, SV: { name: 'Sam Chair', role: 'user', status: 'active', perms: { service: true } }, ST: { name: 'Stan Board', role: 'user', status: 'active', perms: { standards: true } }, A: { name: 'Ann Example', role: 'user', status: 'active' }, B: { name: 'Ben <b>Example</b>', role: 'user', status: 'active' }, P: { name: 'Pat Pledge', role: 'pnm', status: 'pnm' } },
    directory: { AD: { name: 'Ada Admin', status: 'active', rollNumber: '1' }, SV: { name: 'Sam Chair', status: 'active', rollNumber: '2' }, ST: { name: 'Stan Board', status: 'active', rollNumber: '3' }, A: { name: 'Ann Example', status: 'active', rollNumber: '4' }, B: { name: 'Ben <b>Example</b>', status: 'active', rollNumber: '5' }, P: { name: 'Pat Pledge', status: 'pnm' } },
    familyTree: { members: { t1: { name: 'Ada Admin', roll: 1, pledgeClass: 'Alpha' }, t2: { name: 'Sam Chair', roll: 2, pledgeClass: 'Alpha' }, t3: { name: 'Stan Board', roll: 3, pledgeClass: 'Alpha' }, t4: { name: 'Ann Example', roll: 4, pledgeClass: 'Beta' } } },
    service: { S27: { A: { a1: done(5) }, B: { b1: done(2) } } } };
}
function top(db, t) { return Object.values(db.get('serviceBoard/' + (t || 'S27') + '/top') || {}).map(function (r) { return r.uid + ' ' + r.hours + ' ' + r.internal + '/' + r.external; }); }

// The review cards (js/review-card.js): the kind that is picked, picking one, and the goals in words: 'Internal 0 > 3 of 4'.
function kindOf(c) { var b = c.querySelector('.rv-k.selected'); return b ? b.getAttribute('data-v') : ''; }
function pickKind(c, v) { c.querySelectorAll('.rv-k').forEach(function (b) { if (b.getAttribute('data-v') === v) b.fire('click'); }); }
/** A press as a browser does it: nothing happens on a button that is off. */
function press(b) { if (!b.disabled) b.fire('click'); }
function note(c) { return [c.querySelector('.rv-why').classList.contains('hidden') ? 'closed' : c.querySelector('.rv-why-label').textContent, c.querySelectorAll('.rv-act')[1].textContent, c.querySelector('.rv-hours').value]; }
function setHours(c, v) { c.querySelector('.rv-hours').value = v; c.querySelector('.rv-hours').fire('input'); }
function goals(c) { return c.querySelectorAll('.rv-total .hb').map(function (e) { return e.querySelector('.hb-name').textContent + ' ' + e.querySelector('.hb-num').textContent.replace(/ ?\u2192now, if approved ?/, ' > ').replace(/ ?\u2713done/, ' done'); }).concat(c.querySelectorAll('.rv-total .rv-line').map(function (e) { return e.textContent; })).join(' | '); }

(async function () {
  var db, p, w, card;

  // ── A brother logs hours ──
  db = makeDb(world()); p = await open('log-service', db, 'A');
  p.$('sv-event').value = 'Rush tabling'; p.$('sv-hours').value = '2'; p.$('sv-date').value = '2027-02-10'; p.$('sv-vouch').value = 'Ben';
  await p.click('btn-send'); has('he has to say internal or external', p.text('sv-status'), /Pick internal or external/); eq('and nothing is sent before', Object.keys(db.get('service/S27/A')).length, 1);
  p.$('sv-kind').value = 'internal'; await p.click('btn-send');
  var sent = Object.values(db.get('service/S27/A')).filter(function (e) { return e.status === 'pending'; })[0];
  eq('it is saved with its kind, and the box is empty for the next one', [sent.kind, sent.hours, sent.eventName, p.$('sv-kind').value], ['internal', 2, 'Rush tabling', '']);
  eq('a brother never writes the leaderboard', db.get('serviceBoard') || null, null);
  has('the page says what the semester asks for', p.text('sv-rule'), /12 hours \(4 internal and 8 external\)\. /); eq('and nothing about events', [/event/i.test(p.text('sv-rule') + p.text('sv-explain')), p.$('sv-events-tile').classList.contains('hidden'), 'countsAsEvent' in sent], [false, true, false]);
  eq('an old entry nobody marked counts where he is short', p.text('sv-kinds'), 'Approved so far: 0 of 4 internal, 0 of 8 external, 5 not marked. You still need 7 external hours.');

  // ── The chair approves ──
  p = await open('service', db, 'SV');
  eq('opening the page counts the board', top(db), ['A 5 0/0', 'B 2 0/0']);
  eq('no average for a class with no hours at all', db.get('serviceBoard/S27/classes'), null);
  card = p.all('#rv-list .rv-item')[0]; eq('what the brother picked is picked', kindOf(card), 'internal'); eq('no events to tick', card.querySelector('.rv-counts'), null);
  pickKind(card, 'external'); await p.click(card.querySelectorAll('.rv-act')[0]);
  eq('the chair has the last word, and the board follows', [Object.values(db.get('service/S27/A')).filter(function (e) { return e.eventName === 'Rush tabling'; })[0].kind, top(db)[0], db.get('serviceBoard/S27/split')], ['external', 'A 7 0/2', false]);
  // the same event again, from an old page that sent no kind
  db.put('service/S27/B/b2', { eventName: 'rush  Tabling', hours: 1, date: '2027-02-10', status: 'pending', vouchedBy: 'x', submittedAt: 5 }); db.put('service/S27/B/b3', { eventName: 'Something new', hours: 1, date: '2027-02-10', status: 'pending', vouchedBy: 'x', submittedAt: 6 });
  p = await open('service', db, 'SV'); eq('a known event brings its kind along, a new one asks', p.all('#rv-list .rv-item').map(kindOf), ['external', '']);
  card = p.all('#rv-list .rv-item')[1]; has('the card asks for it, and shows no guess', goals(card), /^Internal 0 of 4 \| External 0 of 8 \| Pick internal or external to see what it adds\./);
  await p.click(card.querySelectorAll('.rv-act')[0]); has('not without a kind', card.querySelector('.rv-msg').textContent, /internal or external/); eq('still pending', p.text('rv-count'), '2 pending');
  await p.click(card.querySelectorAll('.rv-act')[1]);
  eq('Deny first asks why, and denies nothing yet', [db.get('service/S27/B/b3/status'), card.querySelector('.rv-why').classList.contains('hidden'), card.querySelector('.rv-why-label').textContent, card.querySelectorAll('.rv-act')[1].textContent, card.querySelector('.rv-msg').textContent], ['pending', false, 'Why not? They will read this.', 'Deny now', '']);
  card.querySelector('.rv-note').value = 'No proof'; card.querySelector('.rv-note').fire('input'); await p.click(card.querySelectorAll('.rv-act')[1]);
  eq('the second press denies, with the note; it needs no kind', [db.get('service/S27/B/b3/status'), db.get('service/S27/B/b3/reviewNote')], ['denied', 'No proof']);
  db.put('service/S27/B/b4', { eventName: 'Another', hours: 1, date: '2027-02-10', status: 'pending', kind: 'internal', vouchedBy: 'x', submittedAt: 7 }); p = await open('service', db, 'SV'); card = p.all('#rv-list .rv-item')[1];
  card.querySelector('.rv-add').fire('click'); eq('"Add a note" opens the box', [card.querySelector('.rv-why').classList.contains('hidden'), card.querySelector('.rv-why-label').textContent, card.querySelector('.rv-add').classList.contains('hidden')], [false, 'Note (they will read it)', true]);
  card.querySelector('.rv-note').value = 'Not service'; await p.click(card.querySelectorAll('.rv-act')[1]); eq('somebody who already wrote why is not asked again', db.get('service/S27/B/b4/status'), 'denied');

  // ── What he has now, and what he has if this is approved ──
  var q;
  w = world(); w.service.S27.A.a2 = done(3, { status: 'pending', kind: 'internal', eventName: 'Rush', date: '2027-02-03', submittedAt: 1 }); w.service.S27.A.a1.kind = 'external';
  w.directory.B.status = 'coop'; w.service.S27.B.b2 = done(1, { status: 'pending', kind: 'internal', date: '2027-02-03', submittedAt: 2 }); w.service.S27.P = { p1: done(2, { status: 'pending', kind: 'external', submittedAt: 3 }) };
  q = await open('service', makeDb(w), 'SV'); var cs = q.all('#rv-list .rv-item');
  eq('the card says what he has and what he gets to', goals(cs[0]), 'Internal 0 > 3 of 4 | External 5 of 8');
  eq('a brother on Co-op owes none: the hours only', goals(cs[1]), 'Hours 2 > 3 h'); eq('a pledge has 4 internal and the total, no goal for external', goals(cs[2]), 'Internal 0 of 4 | All hours 0 > 2 of 12');
  setHours(cs[0], '1.5'); eq('it follows the hours box, and the note box says what they sent', [goals(cs[0]), cs[0].querySelector('.rv-why-label').textContent], ['Internal 0 > 1.5 of 4 | External 5 of 8', 'They sent 3 h. Why the change? (optional, they will read it)']);
  pickKind(cs[0], 'external'); eq('and the kind', [goals(cs[0]), cs[0].querySelectorAll('.rv-k').map(function (b) { return b.getAttribute('aria-pressed'); })], ['Internal 0 of 4 | External 5 > 6.5 of 8', ['false', 'true']]);
  ['', '-1', '25'].forEach(function (v) { setHours(cs[0], v); eq('hours that cannot be approved (' + v + ') promise nothing', goals(cs[0]), 'Internal 0 of 4 | External 5 of 8'); });
  setHours(cs[0], '2'); await q.click(cs[1].querySelectorAll('.rv-act')[0]);
  eq('after another approval the card still goes by what the chair typed', goals(q.all('#rv-list .rv-item')[0]), 'Internal 0 of 4 | External 5 > 7 of 8');
  await q.click(q.all('#rv-list .rv-act')[0]); eq('and what it promised is what he has', [q.db.get('service/S27/A/a2/hours'), C.serviceSummary(q.db.get('service/S27/A'), C.withDefaults({}), { term: 'S27' }).approvedHours], [2, 7]);
  // Fall 2026 asked for 3 events as well (settings/sheetPolicy): its late entries keep the tick and the count, this semester's do not
  w = world(); w.settings.sheetPolicy = { term: 'F26', policy: { service: { eventsRequired: 3 } } }; w.service.S27.A.a2 = done(1, { status: 'pending', kind: 'internal', submittedAt: 2 });
  w.service.F26 = { A: { l0: done(4, { eventName: 'Build day', date: '2026-11-01' }), l1: done(6, { status: 'pending', kind: 'external', date: '2026-12-01', submittedAt: 1 }) } };
  q = await open('service', makeDb(w), 'SV'); cs = q.all('#rv-list .rv-item'); eq('events only on an entry of the semester that asked for them', [goals(cs[0]), cs[0].querySelectorAll('.rv-counts').length, goals(cs[1]), cs[1].querySelectorAll('.rv-counts').length], ['Hours 4 > 10 of 12 | Events 1 > 2 of 3', 1, 'Internal 0 > 1 of 4 | External 0 of 8 | 5 h of theirs are not marked internal or external.', 0]);
  cs[0].querySelector('.rv-counts').checked = false; cs[0].querySelector('.rv-counts').fire('change'); eq('it follows the tick', goals(cs[0]), 'Hours 4 > 10 of 12 | Events 1 of 3');
  await q.click(cs[0].querySelectorAll('.rv-act')[0]); eq('and saves it', q.db.get('service/F26/A/l1/countsAsEvent'), false);
  // a late entry goes by its own semester: its hours, its numbers, its pledges
  w = world(); w.terms.F26.policy = { policy: { service: { hoursRequired: 10, eventsRequired: 0 } } }; w.terms.F26.pnmSaved = true; w.terms.F26.pnm = { SV: true }; w.service.F26 = { A: { l0: done(4), l1: done(6, { status: 'pending', kind: 'external', date: '2026-12-01', submittedAt: 1 }) }, B: { l2: done(1, { status: 'pending', kind: 'external', date: '2026-12-01', submittedAt: 2 }) } }; w.directory.B.pledgedIn = 'F26';
  q = await open('service', makeDb(w), 'SV'); eq('a late entry counts in the semester it is for', goals(q.all('#rv-list .rv-item')[0]), 'Hours 4 > 10 of 10 done | That completes their hours.');
  // who was a pledge then is on the closed semester's own list, whatever he is now
  w = world(); w.settings.currentTerm = 'F27'; w.terms.S27 = { label: 'Spring 2027', startDate: '2027-01-01', status: 'closed', closedAt: '2027-05-10T12:00:00.000Z', pnmSaved: true, pnm: { A: true } }; w.terms.F27 = { label: 'Fall 2027', startDate: '2027-02-15' };
  w.service.S27.A.l = done(1, { status: 'pending', kind: 'external', date: '2027-02-02', submittedAt: 1 }); w.service.S27.B.l = done(1, { status: 'pending', kind: 'external', date: '2027-02-02', submittedAt: 2 }); w.service.S27.GONE = { l: done(1, { status: 'pending', kind: 'external', date: '2027-02-02', submittedAt: 3 }) }; var pl = C.withDefaults({}).policy.service;
  var r = await open('service', makeDb(w), 'SV'); eq('a pledge of a closed semester has the pledge goal, a brother his own, a deleted account none', r.all('#rv-list .rv-item').map(function (c) { return goals(c).split(' | ').slice(0, 2).join(' | '); }), ['Internal 0 of ' + pl.pnmInternal + ' | All hours 5 > 6 of ' + pl.pnmHours, 'Internal 0 of ' + pl.internalRequired + ' | External 0 > 1 of ' + pl.externalRequired, 'Hours 0 > 1 h']);
  // an account that was deleted leaves its entries behind
  w = world(); delete w.directory.A; delete w.users.A; w.service.S27.A.a2 = done(3, { status: 'pending', kind: 'internal', submittedAt: 1 }); r = await open('service', makeDb(w), 'SV'); var dc = r.all('#rv-list .rv-item')[0]; eq('someone whose account was deleted has hours and no goal', goals(dc), 'Hours 5 > 8 h');
  var was = dc.querySelector('.hb'); dc.querySelector('.rv-hours').fire('change'); eq('the same goals are not written twice (they are read out)', dc.querySelector('.hb') === was, true); setHours(dc, '1'); eq('new ones are', goals(dc), 'Hours 5 > 6 h');
  has('the Fall 2026 pledges had a list of their own', goals(q.all('#rv-list .rv-item')[1]), /1 h.*pledge hours of Fall 2026 were kept on a separate list/);
  w = world(); w.directory.B.pledgedIn = 'F26'; w.service.F26 = { B: { sheet_new_brother_total_f26: done(9), l2: done(1, { status: 'pending', kind: 'external', date: '2026-12-01', submittedAt: 2 }) } }; r = await open('service', makeDb(w), 'SV');
  has('and once their total is in, the card says so', goals(r.all('#rv-list .rv-item')[0]), /9 > 10 h.*sheet are already in here as one total/);

  // ── Bulk credit ──
  p.$('bk-event').value = 'Build day'; p.$('bk-hours').value = '3'; p.$('bk-date').value = '2027-02-14';
  p.all('.bk-cb').forEach(function (c) { if (c.getAttribute('data-uid') === 'P') { c.checked = true; c.fire('change'); } });
  await p.click('btn-bulk'); has('bulk asks for the kind too', p.text('bk-status'), /internal or external/);
  p.$('bk-kind').value = 'internal'; await p.click('btn-bulk'); eq('a pledge is on the board', top(db), ['A 7 0/2', 'P 3 3/0', 'B 2 0/0']); eq('as a pledge', Object.values(db.get('serviceBoard/S27/top'))[1].group, 'Pledges');

  // ── Nothing changed: nothing written. Someone without the capability: never. ──
  db.put('serviceBoard/S27/updatedAt', 'before'); p = await open('service', db, 'SV'); eq('the same count is not saved again', db.get('serviceBoard/S27/updatedAt'), 'before');
  db.put('serviceBoard/S27/hours', 1); p = await open('service', db, 'ST'); eq('Standards may look at the page and saves no board', db.get('serviceBoard/S27/hours'), 1);
  p = await open('service', db, 'SV'); eq('the chair opening it puts a wrong one right (12 hours, to the nearest ten)', db.get('serviceBoard/S27/hours'), 10);
  db.fails = function (k, path) { return /^serviceBoard/.test(path); }; p = await open('service', db, 'SV'); eq('a refused board does not stop the page', [p.text('rv-count'), p.warned.length], ['1 pending', 1]);
  db.fails = function (k, path) { return path === 'familyTree/members'; }; db.put('serviceBoard/S27/hours', 1); p = await open('service', db, 'SV'); eq('without the pledge classes nothing is saved', db.get('serviceBoard/S27/hours'), 1); db.fails = false;

  // ── A page that stayed open ──
  w = world(); w.service.S27.B.t1 = done(20, { status: 'pending', kind: 'external', submittedAt: 1 }); w.service.S27.B.t2 = done(3, { status: 'pending', kind: 'external', submittedAt: 2 }); db = makeDb(w); p = await open('service', db, 'SV');
  db.put('service/S27/B/t1', null); await p.click(p.all('#rv-list .rv-act')[0]);
  eq('approving an entry the brother took back brings nothing back', [db.get('service/S27/B/t1'), top(db)[1], /taken back or already reviewed/.test(p.text('rv-status')), p.text('rv-count')], [null, 'B 2 0/0', true, '1 pending']);
  db.put('service/S27/B/t2/status', 'denied'); await p.click(p.all('#rv-list .rv-act')[0]); eq('nor does it overturn what another officer decided', [db.get('service/S27/B/t2/status'), p.text('rv-count')], ['denied', 'nothing pending']);
  db.put('settings/policy', { service: { hoursRequired: 5, internalRequired: 1, externalRequired: 4 } }); db.put('service/S27/B/t3', done(1, { status: 'pending', kind: 'external' })); await p.click('bk-none'); p.$('bk-event').value = 'Build day'; p.$('bk-hours').value = '1'; p.$('bk-date').value = '2027-02-14'; p.$('bk-kind').value = 'internal';
  p.all('.bk-cb').forEach(function (c) { if (c.getAttribute('data-uid') === 'SV') { c.checked = true; c.fire('change'); } }); await p.click('btn-bulk'); eq('a requirement changed meanwhile counts', db.get('serviceBoard/S27/met'), 1);
  db.put('settings/currentTerm', 'F27'); p.all('.bk-cb').forEach(function (c) { if (c.getAttribute('data-uid') === 'A') { c.checked = true; c.fire('change'); } }); await p.click('btn-bulk');
  eq('no bulk credit into a semester that is over', [p.text('bk-status'), Object.keys(db.get('service/S27/A'))], ['Fall 2027 has started. Reload this page, then send it again.', ['a1']]);

  // ── A late entry of the term before ──
  w = world(); w.service.F26 = { A: { l1: done(4, { status: 'pending', kind: 'external', date: '2026-12-01' }) } }; db = makeDb(w); p = await open('service', db, 'SV');
  eq('the closed term has no board yet', db.get('serviceBoard/F26'), null); await p.click(p.all('#rv-list .rv-act')[0]); eq('approving a late entry counts that term', top(db, 'F26'), ['A 4 0/4']);
  // F26 was counted while it was open; since then a brother graduated and pledges came
  w = world(); w.directory.AD.status = 'alumnus'; ['q1', 'q2', 'q3'].forEach(function (u) { w.directory[u] = { name: u, status: 'pnm' }; });
  w.service.F26 = { A: { l1: done(4, { status: 'pending', kind: 'external', date: '2026-12-01' }) }, SV: { s1: done(9) } }; w.serviceBoard = { F26: { hours: 10, owing: 65, met: 39, tied: 0, split: false, updatedAt: 'x', top: [{ uid: 'SV', hours: 9, group: 'Alpha' }], classes: [{ name: 'Alpha', people: 3, each: 9.3 }] } };
  db = makeDb(w); p = await open('service', db, 'SV'); await p.click(p.all('#rv-list .rv-act')[0]);
  eq('a late entry in a closed term changes the people, not the averages', [top(db, 'F26'), db.get('serviceBoard/F26/classes'), db.get('serviceBoard/F26/owing'), db.get('serviceBoard/F26/met')], [['SV 9 0/0', 'A 4 0/4'], [{ name: 'Alpha', people: 3, each: 9.3 }], 65, 39]);
  // nobody opened the page before F26 closed
  db.put('serviceBoard/F26', null); p = await open('service', db, 'SV'); eq('a closed term nobody counted is counted when the page opens, the people only', [top(db, 'F26'), db.get('serviceBoard/F26/classes'), db.get('serviceBoard/F26/owing')], [['SV 9 0/0', 'A 4 0/4'], null, 0]);

  db.put('serviceBoard/F26/top', [{ uid: 'A', hours: 4, internal: 0, external: 4 }]); await open('service', db, 'SV'); eq('one that missed the last approval is put right too', top(db, 'F26'), ['SV 9 0/0', 'A 4 0/4']);

  // ── Several cards at once ──
  w = world(); w.service.S27.A = { c1: done(1, { status: 'pending', kind: 'internal', submittedAt: 1 }), c2: done(1, { status: 'pending', kind: 'internal', submittedAt: 2 }) }; db = makeDb(w); p = await open('service', db, 'SV');
  card = p.all('#rv-list .rv-item')[1]; pickKind(card, 'external'); setHours(card, '4'); card.querySelector('.rv-note').value = 'long day'; card.querySelector('.rv-note').fire('input');
  await p.click(p.all('#rv-list .rv-act')[0]); card = p.all('#rv-list .rv-item')[0];
  eq('approving one card keeps what the chair changed on another', [p.all('#rv-list .rv-item').length, kindOf(card), card.querySelector('.rv-hours').value, card.querySelector('.rv-note').value, card.querySelector('.rv-why').classList.contains('hidden')], [1, 'external', '4', 'long day', false]);
  await p.click(card.querySelectorAll('.rv-act')[0]); eq('and it is what gets saved', ['kind', 'hours', 'reviewNote'].map(function (k) { return db.get('service/S27/A/c2/' + k); }), ['external', 4, 'long day']);

  // the same for what the note box asks, and for a Deny that waits for its reason
  var SENT = 'They sent 1 h. Why the change? (optional, they will read it)', WHY = 'Why not? They will read this.', NOTE = 'Note (they will read it)';
  w = world(); w.service.S27.A = {}; ['c1', 'c2', 'c3', 'c4'].forEach(function (k, n) { w.service.S27.A[k] = done(1, { status: 'pending', kind: 'internal', submittedAt: n }); }); db = makeDb(w); p = await open('service', db, 'SV'); cs = p.all('#rv-list .rv-item');
  setHours(cs[1], '4'); await p.click(cs[2].querySelectorAll('.rv-act')[1]); await p.click(cs[0].querySelectorAll('.rv-act')[0]); cs = p.all('#rv-list .rv-item');
  eq('after another approval a card still says what was sent, and Deny still waits for its reason', cs.map(note), [[SENT, 'Deny', '4'], [WHY, 'Deny now', '1'], ['closed', 'Deny', '1']]);
  setHours(cs[0], '1'); eq('the hours changed back: nothing left to explain', note(cs[0]), [NOTE, 'Deny', '1']); setHours(cs[0], '1.0'); eq('1.0 is 1', note(cs[0])[0], NOTE);
  setHours(cs[1], '3'); eq('other hours after Deny: it still asks why not, as the button says', note(cs[1]), [WHY, 'Deny now', '3']);
  await p.click(cs[1].querySelectorAll('.rv-act')[1]); eq('and the next press denies', db.get('service/S27/A/c3/status'), 'denied');
  // two quick presses, a slow line and a refused save
  function logged() { return Object.values(db.get('changeLog/S27') || {}).length; }
  var before = logged(); cs = p.all('#rv-list .rv-item'); press(cs[0].querySelectorAll('.rv-act')[0]); press(cs[0].querySelectorAll('.rv-act')[0]); press(cs[0].querySelectorAll('.rv-act')[1]); await settle();
  eq('pressed twice: saved and logged once, and no message that says otherwise', [db.get('service/S27/A/c2/status'), logged() - before, p.text('rv-status'), p.text('rv-count')], ['approved', 1, '', '1 pending']);
  ['c5', 'c6'].forEach(function (k, n) { db.put('service/S27/A/' + k, done(1, { status: 'pending', kind: 'internal', submittedAt: 10 + n })); }); p = await open('service', db, 'SV'); cs = p.all('#rv-list .rv-item');
  db.stalled = function (k, at) { return k === 'update' && /c5$/.test(at); }; press(cs[1].querySelectorAll('.rv-act')[0]); await settle(); press(cs[0].querySelectorAll('.rv-act')[0]); await settle(); cs = p.all('#rv-list .rv-item');
  eq('drawn again while another card is being saved: its buttons stay off', cs.map(function (c) { return c.querySelectorAll('.rv-act').map(function (b) { return !!b.disabled; }); }), [[true, true], [false, false]]);
  db.fails = function (k, at) { return k === 'update' && /c5$/.test(at); }; db.resume(); await settle(); cs = p.all('#rv-list .rv-item');
  eq('refused: the card that is on the page now says so, and can be tried again', [cs[0].querySelector('.rv-msg').textContent, cs[0].querySelectorAll('.rv-act').map(function (b) { return !!b.disabled; }), db.get('service/S27/A/c5/status')], ['PERMISSION_DENIED: Permission denied', [false, false], 'pending']);
  db.fails = false; await p.click(cs[0].querySelectorAll('.rv-act')[0]); eq('and then it is saved', db.get('service/S27/A/c5/status'), 'approved');

  // what a card said stays until it is pressed again, also when another approval draws the list again
  function msgs() { return p.all('#rv-list .rv-item').map(function (c) { return c.querySelector('.rv-msg').textContent.slice(0, 34); }); }
  w = world(); w.service.S27.A = { c1: done(1, { status: 'pending', kind: 'internal', submittedAt: 1 }), c2: done(1, { status: 'pending', eventName: 'New thing', submittedAt: 2 }), c3: done(1, { status: 'pending', kind: 'internal', date: '2027-12-01', submittedAt: 3 }) }; db = makeDb(w); p = await open('service', db, 'SV');
  p.all('#rv-list .rv-item').forEach(function (c) { press(c.querySelectorAll('.rv-act')[0]); }); await settle();
  eq('two cards that could not be approved still say why after the first one was', msgs(), ['Pick internal or external first.', 'This entry\'s date is in the future']);
  card = p.all('#rv-list .rv-item')[0]; pickKind(card, 'internal'); await p.click(card.querySelectorAll('.rv-act')[0]); eq('and the message goes with the next press', [db.get('service/S27/A/c2/status'), msgs()], ['approved', ['This entry\'s date is in the future']]);

  w = world(); w.service.S27.A = { c1: done(1, { status: 'pending', kind: 'internal', submittedAt: 1 }), c2: done(1, { status: 'pending', eventName: 'New thing', submittedAt: 2 }) }; db = makeDb(w); p = await open('service', db, 'SV'); cs = p.all('#rv-list .rv-item');
  press(cs[1].querySelectorAll('.rv-act')[0]); press(cs[1].querySelectorAll('.rv-act')[1]); cs[0].querySelector('.rv-note').focus(); await p.click(cs[0].querySelectorAll('.rv-act')[0]); eq('an old message does not come back once something else was pressed', [msgs(), note(p.all('#rv-list .rv-item')[0])[1]], [[''], 'Deny now']);
  w = world(); w.service.S27.A = { c1: done(1, { status: 'pending', kind: 'internal', submittedAt: 1 }) }; db = makeDb(w); p = await open('service', db, 'SV'); cs = p.all('#rv-list .rv-act'); cs[0].fire('click'); cs[1].fire('click'); cs[0].fire('click'); await settle();
  eq('a press on a button that is off does nothing, whoever sends it', [db.get('service/S27/A/c1/status'), logged(), p.text('rv-status')], ['approved', 1, '']);

  // the card he is typing in is not taken out of the page (a phone would close its keyboard): the others change around it
  w = world(); w.service.S27.A = {}; ['c1', 'c2', 'c3', 'c4'].forEach(function (k, n) { w.service.S27.A[k] = done(1, { status: 'pending', kind: 'internal', submittedAt: n }); }); db = makeDb(w); p = await open('service', db, 'SV'); cs = p.all('#rv-list .rv-item');
  press(cs[0].querySelectorAll('.rv-act')[0]); press(cs[2].querySelectorAll('.rv-act')[1]); var box = cs[2].querySelector('.rv-note'); box.value = 'The pho'; box.fire('input'); await settle(); var now = p.all('#rv-list .rv-item');
  eq('the same box is still there, with the cursor in it, between the others', [now.map(function (c) { return c.getAttribute('data-id'); }), now[1] === cs[2], now[1].querySelector('.rv-note') === box, box.ownerDocument.activeElement === box, box.value, now[0] === cs[1]], [['c2', 'c3', 'c4'], true, true, true, 'The pho', false]);
  eq('its totals count the approval', [goals(now[1]), goals(now[0])], ['Internal 1 > 2 of 4 | External 0 of 8', 'Internal 1 > 2 of 4 | External 0 of 8']);
  box.value = 'The photo shows somebody else'; box.fire('input'); await p.click(now[1].querySelectorAll('.rv-act')[1]);
  eq('one press then denies it, once, with all of the reason', [db.get('service/S27/A/c3/status'), db.get('service/S27/A/c3/reviewNote'), logged(), p.all('#rv-list .rv-item').length], ['denied', 'The photo shows somebody else', 2, 2]);
  cs = p.all('#rv-list .rv-item'); cs[1].querySelector('.rv-add').fire('click'); press(cs[1].querySelectorAll('.rv-act')[1]); eq('Deny asks first there too', db.get('service/S27/A/c4/status'), 'pending'); await p.click(cs[0].querySelectorAll('.rv-act')[0]); now = p.all('#rv-list .rv-item');
  eq('also when it is the last one left', [now.length, now[0] === cs[1], note(now[0])[1]], [1, true, 'Deny now']); await p.click(now[0].querySelectorAll('.rv-act')[1]); eq('and an empty list says so', p.text('rv-list'), 'All caught up.');

  // ── Fall 2026 while it is still the open semester: its events are ticked, kept and saved everywhere ──
  function fall(o) { w = world(); w.settings = { currentTerm: 'F26', sheetPolicy: { term: 'F26', policy: { service: { eventsRequired: 3 } } } }; w.terms = { F26: { label: 'Fall 2026' } }; w.service = { F26: { A: o } }; return makeDb(w); }
  function f26(id, o) { return done(2, Object.assign({ date: '2026-11-0' + id, eventName: 'Drive ' + id }, o)); }
  db = fall({ e1: f26(1, { status: 'pending', kind: 'internal', submittedAt: 1 }), e2: f26(2, { status: 'pending', kind: 'internal', submittedAt: 2 }) }); p = await open('service', db, 'SV', { now: '2026-12-10T17:00:00.000Z' }); card = p.all('#rv-list .rv-item')[1];
  card.querySelector('.rv-counts').checked = false; card.querySelector('.rv-counts').fire('change'); await p.click(p.all('#rv-list .rv-act')[0]); card = p.all('#rv-list .rv-item')[0];
  eq('a tick taken off stays off when another card is approved', [card.getAttribute('data-id'), card.querySelector('.rv-counts').checked, note(card)[0]], ['e2', false, 'closed']);
  await p.click(card.querySelectorAll('.rv-act')[0]); eq('and is saved, the other one as ticked', [db.get('service/F26/A/e1/countsAsEvent'), db.get('service/F26/A/e2/countsAsEvent')], [true, false]);
  async function bulk(name, tick) {
    p.$('bk-event').value = name; p.$('bk-hours').value = '1'; p.$('bk-date').value = p.$('bk-date').max || '2027-02-14'; p.$('bk-kind').value = 'internal'; p.$('bk-counts').checked = tick;
    p.all('.bk-cb').forEach(function (c) { if (c.getAttribute('data-uid') === 'B') { c.checked = true; c.fire('change'); } }); await p.click('btn-bulk');
    return Object.values(db.get('service/' + db.get('settings/currentTerm') + '/B') || {}).filter(function (e) { return e.eventName === name; }).map(function (e) { return 'countsAsEvent' in e ? e.countsAsEvent : 'not said'; });
  }
  eq('hours credited in bulk say it too, as ticked', [p.hidden('bk-events'), await bulk('Build day', true), await bulk('Tabling', false)], [false, [true], [false]]);
  p = await open('member', db, 'SV', { search: '?uid=A', now: '2026-12-10T17:00:00.000Z' }); eq('Member Record has the tick', p.all('.sv-ev').length, 2);
  function of(sel) { return p.all(sel).filter(function (b) { return b.getAttribute('data-id') === 'e1'; })[0]; }
  of('.sv-ev').checked = false; await p.click(of('.sv-save')); eq('and saves it', [db.get('service/F26/A/e1/countsAsEvent'), of('.sv-ev').checked], [false, false]);
  p = await open('service', db, 'SV', { now: '2026-12-10T17:00:00.000Z' }); p = await open('service-board', db, 'A'); has('its leaderboard says how many are done', p.text('sb-note'), / are done\.$/);
  // an old 3 that Chapter Settings once saved with everything else asks nobody for events
  w = world(); w.settings.policy = { service: { eventsRequired: 3, pnmEvents: 3 } }; w.service.S27 = { B: { i: done(4, { kind: 'internal' }), e: done(8, { kind: 'external' }), n: done(1, { status: 'pending', kind: 'internal' }) } }; db = makeDb(w); p = await open('service', db, 'SV');
  eq('an old 3 in Chapter Settings: no events on Service hours', [/event/i.test(p.text('pg-sum') + p.text('pg-list')), p.all('.rv-counts').length, p.hidden('bk-events'), /^Done1 of/.test(p.text('pg-sum')), await bulk('Build day', true)], [false, 0, true, true, ['not said']]);
  p = await open('member', db, 'SV', { search: '?uid=B' }); eq('nor on Member Record', [p.all('.sv-ev').length, /of 3 events/.test(p.text('m-tiles'))], [0, false]);
  p = await open('log-service', db, 'B'); eq('nor for the brother', [p.text('sv-left'), /event/i.test(p.text('sv-rule') + p.text('sv-explain'))], ['0', false]);

  // ── Member Record ──
  db = makeDb(world()); p = await open('member', db, 'SV', { search: '?uid=A' });
  eq('an entry from before says it is not marked', p.all('.sv-k')[0].value, ''); p.all('.sv-k')[0].value = 'internal'; p.all('.sv-h')[0].value = '6'; await p.click(p.all('.sv-save')[0]);
  eq('marking it there counts too', [db.get('service/S27/A/a1/kind'), top(db)[0]], ['internal', 'A 6 6/0']);
  p.all('.sv-k')[0].value = ''; await p.click(p.all('.sv-save')[0]); eq('and it can be taken off', [db.get('service/S27/A/a1/kind'), top(db)[0]], [null, 'A 6 0/0']);

  // ── The page everyone sees ──
  w = world(); w.service.S27.A.a2 = done(1, { kind: 'internal' }); w.service.S27.SV = { s1: done(6, { kind: 'external' }) }; db = makeDb(w); await open('service', db, 'SV');
  p = await open('service-board', db, 'A');
  function rows() { return p.all('#sb-top tr').map(function (tr) { return tr.children.map(function (c) { return c.textContent; }).join('|'); }); }
  eq('places, names, class, kinds and hours; a dash when nobody said which kind', rows(), ['Place|Name|Internal|External|Hours', '1|Ann ExampleBeta1 internal, 0 external|1|0|6', '1|Sam ChairAlpha0 internal, 6 external|0|6|6', '3|Ben <b>Example</b>|—|—|2']);
  eq('a name is text', p.all('#sb-top b').length, 0);
  eq('his own row and his own line', [p.all('.sb-me').length, p.text('sb-mine')], [1, 'You have 6 hours, number 1.']);
  has('the totals', p.text('sb-note'), /^About 10 hours approved in all\. 0 of 6 are done\.$/);
  eq('no class while an average would give two brothers away', p.hidden('sb-classes-card'), true);
  eq('it reads the board and his own hours, nobody else\'s', p.reads.filter(function (r) { return /service/i.test(r); }).sort(), ['service/S27/A', 'serviceBoard/S27']);
  eq('the term before can be picked', [p.hidden('sb-pick'), p.$('sb-which').children.map(function (o) { return o.textContent; })], [false, ['Spring 2027', 'Fall 2026']]);
  p.$('sb-which').value = 'F26'; p.$('sb-which').fire('change'); eq('while another semester loads, nothing of the old one stays', [p.text('page-status'), p.hidden('sb-top'), p.text('sb-mine'), p.text('sb-note')], ['Loading…', true, '', '']); await settle();
  eq('a term nobody counted says so, with his own hours', [p.text('sb-term'), /^The hours of Fall 2026 have not been counted yet\./.test(p.text('sb-note')), p.hidden('sb-top'), p.hidden('sb-classes-card'), p.text('sb-mine'), p.text('page-status')], ['Fall 2026', true, true, true, 'You have no approved hours that semester.', '']);
  db.put('serviceBoard/F26', { hours: 0, owing: 0, met: 0, tied: 0, split: false, updatedAt: 'x' }); p.$('sb-which').fire('change'); await settle(); eq('one that was counted and is empty says that', p.text('sb-note'), 'No approved hours yet in Fall 2026.');
  db.fails = function (k, path) { return path === 'serviceBoard/F26'; }; p.$('sb-which').value = 'S27'; p.$('sb-which').fire('change'); await settle(); eq('back again', rows().length, 4); p.$('sb-which').value = 'F26'; p.$('sb-which').fire('change'); await settle();
  eq('a semester that cannot be read shows nothing of the other one, and he can still pick', [/Could not load/.test(p.text('page-status')), p.hidden('sb-top'), p.text('sb-mine'), p.hidden('sb-body')], [true, true, '', false]); db.fails = false;
  p = await open('service-board', db, 'P'); eq('a pledge sees it too', [rows().length, p.text('sb-mine')], [4, 'You have no approved hours yet.']);
  await p.click('sb-show'); eq('the big screen', p.$('sb-body').ownerDocument.body.classList.contains('sb-big'), true); p.keys.keydown({ key: 'Escape' }); eq('Escape leaves it', p.$('sb-body').ownerDocument.body.classList.contains('sb-big'), false);
  await p.click('sb-show'); await p.click('sb-close'); eq('and so does Close', p.$('sb-body').ownerDocument.body.classList.contains('sb-big'), false);

  db.put('users/P', { name: 'Pat Pledge', role: 'user', status: 'active', pledgedIn: 'F26' }); p = await open('service-board', db, 'P'); p.$('sb-which').value = 'F26'; p.$('sb-which').fire('change'); await settle(); eq('a Fall 2026 pledge is not told he has none', p.text('sb-mine'), 'The hours of the Fall 2026 pledges were kept on a separate list, not here.');

  // Ten places, more with the same hours, and somebody who is gone from the directory
  w = world(); w.service.S27 = {}; w.familyTree = null; for (var i = 1; i <= 13; i++) { w.directory['n' + i] = { name: 'Person ' + (i < 10 ? '0' : '') + i, status: 'active' }; w.service.S27['n' + i] = { x: done(i < 9 ? 30 - i : 1) }; } w.service.S27.B = { x: done(0.5) };
  db = makeDb(w); await open('service', db, 'SV'); p = await open('service-board', db, 'B');
  eq('ten rows, and how many more have as much as the last', [rows().length, p.text('sb-note').split('.')[0], p.text('sb-mine')], [11, '3 more have 1 hour too', 'You have 0.5 hours approved. Number 9 has 1.']);
  db.put('directory/n1', null); p = await open('service-board', db, 'n3'); eq('someone who is gone is not named, and the lines agree with the table', [rows().length, /undefined|n1\b/.test(p.text('sb-top')), p.text('sb-mine'), rows()[2].slice(0, 11), p.text('sb-note').split('.')[0]], [10, false, 'You have 27 hours, number 2.', '2|Person 03', '3 more have 1 hour too']);
  db.put('users/D', { name: 'Dee Example', role: 'user', status: 'active' }); db.put('directory/D', { name: 'Dee Example', status: 'active' }); db.put('service/S27/D', { x: done(1.1), y: done(2.2) }); await open('service', db, 'SV'); p = await open('service-board', db, 'D'); has('no long decimals', p.text('sb-mine'), /^You have 3\.3 hours, number /);
  db.fails = function (k, path) { return /^serviceBoard/.test(path); }; p = await open('service-board', db, 'B'); has('a refused read says so', p.text('page-status'), /Could not load/); eq('and shows nothing', p.hidden('sb-body'), true);

  // ── The PD leaderboard: the same page over pdBoard ──
  function talk(hours, o) { return Object.assign({ kind: 'workshop', eventName: 'Resume workshop', hours: hours, date: '2027-02-01', status: 'approved' }, o); }
  function pdTop(t) { return Object.values(db.get('pdBoard/' + (t || 'S27') + '/top') || {}).map(function (r) { return Object.keys(r).sort().join() + ' ' + r.uid + ' ' + r.hours; }); }
  function pdWorld() { var x = world(); x.service = {}; x.users.PC = { name: 'Pia Chair', role: 'user', status: 'active', perms: { pd: true } }; x.directory.PC = { name: 'Pia Chair', status: 'active', rollNumber: '9' }; x.pdHours = { S27: { A: { a1: talk(3) }, SV: { s1: talk(5) }, B: { b1: talk(1, { status: 'pending', submittedAt: 1 }) } } }; return x; }
  db = makeDb(pdWorld()); p = await open('pd-hours', db, 'PC');
  eq('PD: opening the page counts the board, without kinds', [pdTop(), db.get('pdBoard/S27/split'), db.get('pdBoard/S27/met'), db.get('pdBoard/S27/owing')], [['group,hours,uid SV 5', 'group,hours,uid A 3'], null, 1, 6]);
  eq('PD: and leaves the service one alone', db.get('serviceBoard'), null);
  await p.click(p.all('#rv-list .rv-act')[0]); eq('PD: approving moves it', pdTop()[2], 'group,hours,uid B 1');
  db.put('pdBoard/S27/updatedAt', 'before'); await open('pd-hours', db, 'PC'); eq('PD: the same count is not saved again', db.get('pdBoard/S27/updatedAt'), 'before');
  db.put('pdBoard/S27/hours', 1); await open('pd-hours', db, 'ST'); eq('PD: Standards may look at the page and saves no board', db.get('pdBoard/S27/hours'), 1);
  p = await open('member', db, 'PC', { search: '?uid=A' }); p.all('.pd-h')[0].value = '4.5'; await p.click(p.all('.pd-save')[0]); eq('PD: a correction on the Member Record counts too', pdTop()[1], 'group,hours,uid A 4.5');
  p = await open('pd-board', db, 'A');
  eq('PD: the page has no columns for the kinds', rows(), ['Place|Name|Hours', '1|Sam ChairAlpha|5', '2|Ann ExampleBeta|4.5', '3|Ben <b>Example</b>|1']);
  eq('PD: his own line and the totals', [p.text('sb-mine'), p.text('sb-note')], ['You have 4.5 hours, number 2.', 'About 10 hours approved in all. 1 of 6 are done.']);
  eq('PD: it reads the PD board and his own hours, nobody else\'s', p.reads.filter(function (r) { return /pd|service/i.test(r) && !/^settings\//.test(r); }).sort(), ['pdBoard/S27', 'pdHours/S27/A']);
  eq('PD: no semester before Spring 2027 to pick', p.hidden('sb-pick'), true);
  p = await open('pd-board', db, 'P'); eq('PD: a pledge sees it and is told he owes none', [rows().length, p.text('sb-mine')], [4, 'You owe no PD hours in the semester you pledge.']);
  p = await open('pd-board', db, 'AD'); eq('PD: a brother with none is told so', p.text('sb-mine'), 'You have no approved hours yet.');
  db.put('pdBoard', null); p = await open('pd-board', db, 'A'); has('PD: a semester nobody counted names the PD Chair', p.text('sb-note'), /once the PD Chair has opened the Review PD hours page\.$/);
  // the semester after: a late entry of the closed one, and a closed one nobody counted
  db.put('settings/currentTerm', 'F27'); db.put('terms/F27', { label: 'Fall 2027', startDate: '2027-08-01' }); db.put('terms/S27', { label: 'Spring 2027', status: 'closed', closedAt: '2027-05-10T12:00:00.000Z' }); db.put('pdHours/S27/A/a9', talk(2, { status: 'pending', submittedAt: 9 }));
  p = await open('pd-hours', db, 'PC'); eq('PD: a closed semester nobody counted is counted when the page opens, the people only', [pdTop()[1], db.get('pdBoard/S27/owing'), db.get('pdBoard/F27/hours')], ['group,hours,uid A 4.5', 0, 0]);
  await p.click(p.all('#rv-list .rv-act')[0]); eq('PD: approving a late entry counts that semester', pdTop()[0], 'group,hours,uid A 6.5');
  p = await open('pd-board', db, 'A'); eq('PD: the semester before can be picked', p.$('sb-which').children.map(function (o) { return o.value; }), ['F27', 'S27']);
  // before it starts, and switched off
  db = makeDb(pdWorld()); db.put('settings/currentTerm', 'F26'); db.put('terms/F26', { label: 'Fall 2026' }); p = await open('pd-hours', db, 'PC'); eq('PD: nothing is counted before Spring 2027', db.get('pdBoard'), null);
  p = await open('pd-board', db, 'A'); eq('PD: the page says when they start', [p.text('page-status'), p.hidden('sb-body')], ['PD hours start in Spring 2027. The leaderboard starts with them.', true]);
  db.put('settings/policy/pd/fromTerm', 'never'); p = await open('pd-board', db, 'A'); eq('PD: or that they are off', [p.text('page-status'), p.hidden('sb-body')], ['PD hours are switched off.', true]);
  // the two pages are the same page: only the words, the picture and the marked tab differ
  function plain(f) { return src(f).replace(/<!--[\s\S]*?-->/g, '').replace(/ aria-current="page"/g, '').replace(/data-board="\w+"/, '').replace(/log-(service|pd)-qr/, 'qr').replace(/\bPD |service /gi, '').replace(/leaderboard/gi, 'board'); }
  eq('service-board.html and pd-board.html have not drifted apart', plain('service-board.html') === plain('pd-board.html'), true);
  ['service-board', 'pd-board'].forEach(function (f) { eq(f + ' marks its own tab', /href="([\w-]+)" aria-current="page"/.exec(src(f + '.html'))[1], f); });

  // ── 4 internal and 8 external, from Spring 2027 on, on every page that shows it ──
  function all12() { return { a1: done(6, { kind: 'external' }), a2: done(6, { kind: 'external', eventName: 'Build', date: '2027-02-02' }), a3: done(2, { kind: 'external', eventName: 'Walk', date: '2027-02-03' }) }; }
  w = world(); w.service.S27.A = all12(); db = makeDb(w);
  p = await open('log-service', db, 'A'); eq('14 external hours: his page says 4 internal are left', [p.text('sv-left'), p.text('sv-kinds')], ['4', 'Approved so far: 0 of 4 internal, 14 of 8 external. You still need 4 internal hours.']);
  p = await open('tracker', db, 'A'); eq('Stats says it too', [p.text('svc-approved'), p.text('svc-explain')], ['14 of 12, 4 internal left', '0 of 4 internal, 14 of 8 external. Still need 4 internal hours. Falling short adds 4 demerits next term.']);
  eq('and no extra hours erase anything', [p.text('st-total'), /Extra service/.test(p.text('st-timeline')), /Each service hour past 12 erases 1 demerit once your 4 internal and 8 external hours are done\./.test(p.text('st-explain'))], ['0', false, true]);
  p = await open('service', db, 'SV'); function person(n) { return p.all('#pg-list .pg-row').filter(function (r) { return r.textContent.indexOf(n) !== -1; })[0]; }
  eq('the chair sees both kinds and what is left', [p.text('pg-sum'), person('Ann Example').textContent], ['Done0 of 5Each brother needs 12 hours, 4 internal and 8 external. Falling short adds demerits next semester: 1 per hour. Approved so far: 16 h.', 'Ann Example4 h leftInternal0 of 4External14 of 8 \u2713done']);
  has('hours nobody marked are named, because they count where he is short', person('Ben').textContent, /Ben <b>Example<\/b>10 h leftInternal0 of 4External0 of 82 h not marked/);
  p = await open('member', db, 'AD', { search: '?uid=A' }); has('Member Record', p.text('m-svc'), /^14 of 12 h \(0 of 4 internal, 14 of 8 external\)/);
  eq('the leaderboard does not count him as done', db.get('serviceBoard/S27/met'), 0);
  db.put('settings/currentTerm', 'F27'); db.put('terms/F27', { label: 'Fall 2027', startDate: '2027-08-01' }); db.put('terms/S27', { label: 'Spring 2027', status: 'closed', closedAt: '2027-05-10T12:00:00.000Z' });
  p = await open('tracker', db, 'A', { search: '?term=S27' }); eq('a closed semester says what he had, not what is left', [p.text('svc-approved'), /left|Still need/.test(p.text('svc-explain'))], ['14 of 12', false]);
  p = await open('tracker', db, 'A'); p.$('card-past').open = true; p.$('card-past').fire('toggle'); await settle(); has('nor does its row under Past terms', p.text('past-list'), /14 of 12 h$/);
  p = await open('member', db, 'AD', { search: '?uid=A' }); p.$('m-term').value = 'S27'; p.$('m-term').fire('change'); await settle(); has('nor the Member Record', p.text('m-tiles'), /Service14 of 12 h(?!,)/);
  db.put('terms/F27', null); db.put('terms/S27', { label: 'Spring 2027', startDate: '2027-01-01' });
  db.put('settings/currentTerm', 'F26'); db.put('settings/sheetPolicy', { term: 'F26', policy: { service: { eventsRequired: 3 } } }); db.put('terms/F26', { label: 'Fall 2026' }); db.put('service/F26', { A: all12() });
  p = await open('log-service', db, 'A'); eq('Fall 2026 asks for a total, and the events it always asked for', [p.text('sv-left'), /This term: 12 hours and 3 service events/.test(p.text('sv-rule')), p.text('sv-explain').slice(0, 16)], ['0', true, 'Requirement met.']);
  p = await open('service', db, 'SV'); eq('and shows nothing about the kinds', [/internal/.test(p.text('pg-sum') + p.text('pg-list')), /^Done1 of 5Each brother needs 12 hours, and 3 service events\./.test(p.text('pg-sum')), person('Ann Example').textContent], [false, true, 'Ann ExampledoneHours14 of 12 \u2713doneEvents3 of 3 \u2713done']);

  // A total without its term would give extra-hour credit that Stats does not: every page has to say which term it counts.
  var bare = []; fs.readdirSync(path.join(__dirname, '..', 'portal', 'js')).filter(function (f) { return /\.js$/.test(f) && f !== 'ops-core.js'; }).map(function (f) { return 'js/' + f; }).concat('../scripts/totals-check.js').forEach(function (f) {
    src(f).split('\n').forEach(function (line, i) { if (/(?:C|OpsCore)\.(computeDemerits|demeritTimeline|serviceSummary)\(/.test(line) && !/\bterm: /.test(line)) bare.push(f + ':' + (i + 1)); });
  });
  eq('every page that counts demerits or service hours gives the term, and so does the totals check', bare, []);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
