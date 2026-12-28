/**
 * The PD hours pages run for real (settings, log-pd, pd-hours, marshal, and log-service for taking an entry back) with the
 * real ops-core.js, ops-db.js and ops-photos.js on the small test DOM and an in-memory database. What one page saves, the
 * next page has to read. Invented names. Never touches the live database.
 * Usage: node scripts/pd-pages-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), open = Page.open, settle = Page.settle;
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function world() {
  return { settings: { currentTerm: 'S27' }, terms: { F26: { label: 'Fall 2026', closedAt: '2026-12-20' }, S27: { label: 'Spring 2027', startDate: '2027-01-01' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'coop' }, A: { name: 'Ann Example', role: 'user', status: 'active' }, B: { name: 'Ben Example', role: 'user', status: 'active', pledgedIn: 'F26' }, P: { name: 'Pat Pledge', role: 'pnm', status: 'pnm' } },
    directory: { AD: { name: 'Ada Admin', status: 'coop' }, A: { name: 'Ann Example', status: 'active' }, B: { name: 'Ben Example', status: 'active', pledgedIn: 'F26' }, P: { name: 'Pat Pledge', status: 'pnm' } } };
}
function row(pg, key) { return pg.all('#pk-tbody tr').filter(function (t) { return t.getAttribute('data-key') === key; })[0]; }

(async function () {
  var db, p, w, cell;

  // ── Chapter settings: what counts, saved and read again ──
  db = makeDb(world()); p = await open('settings', db, 'AD');
  row(p, 'workshop').querySelector('.pk-hours').value = '3'; row(p, 'tong_talk').querySelector('.pk-on').checked = false;
  p.$('pk-new').value = 'Case competition'; await p.click('btn-pk-add'); has('adding one says what to do next', p.text('pk-status'), /Added/);
  row(p, 'case_competition').querySelector('.pk-hours').value = '2'; p.$('pk-new').value = 'Plant tour'; await p.click('btn-pk-add'); row(p, 'plant_tour').querySelector('.pk-hours').value = '4';
  await p.click('btn-pk-save'); has('it says saved', p.text('pk-status'), /^Saved/);
  eq('and the table shows what was saved', [row(p, 'workshop').querySelector('.pk-hours').value, !!row(p, 'tong_talk').querySelector('.pk-on').checked, !!row(p, 'case_competition')], ['3', false, true]);
  await p.click('btn-pk-save'); eq('saving again changes nothing', [db.get('settings/pdKinds/workshop/hours'), db.get('settings/pdKinds/tong_talk/off'), db.get('settings/pdKinds/case_competition/hours'), db.get('settings/pdKinds/plant_tour/hours')], [3, true, 2, 4]);
  p = await open('log-pd', db, 'A'); has('Log PD hours offers the new values', p.text('pd-kind'), /Workshop[^·]*· 3 h/); has('and the new kind', p.text('pd-kind'), /Case competition · 2 h/); eq('and not the one switched off', /Tong talk/i.test(p.text('pd-kind')), false);
  p = await open('pd-hours', db, 'AD'); has('so does Credit an event', p.text('bk-kind'), /Case competition/); eq('and not the one switched off', /Tong talk/i.test(p.text('bk-kind')), false);
  p.$('bk-kind').value = 'workshop'; p.$('bk-kind').fire('change'); eq('with its hours', String(p.$('bk-hours').value), '3');

  // Event types and positions: Add leaves what is typed in the other rows alone there too
  function rowIn(body, key) { return p.all('#' + body + ' tr').filter(function (t) { return t.getAttribute('data-key') === key; })[0]; }
  db = makeDb(world()); p = await open('settings', db, 'AD'); rowIn('et-tbody', 'chapter').querySelector('.et-un').value = '9'; p.$('et-new').value = 'Retreat'; await p.click('btn-et-add'); await p.click('btn-et-save');
  eq('event types', [db.get('settings/eventTypes/chapter/unexcused'), db.get('settings/eventTypes/retreat/label')], [9, 'Retreat']);
  rowIn('pos-tbody', 'scribe').querySelector('.pos-label').value = 'The Scribe'; p.$('pos-new').value = 'Historian'; await p.click('btn-pos-add'); await p.click('btn-pos-save');
  eq('positions', [db.get('settings/positions/scribe/label'), db.get('settings/positions/historian/label')], ['The Scribe', 'Historian']);
  function group(key) { return rowIn('pos-tbody', key).querySelector('.pos-group'); }
  eq('every group is offered, and each position shows its own', [group('yearbook_director').querySelectorAll('option').map(function (o) { return o.textContent; }), ['regent', 'standards_rep', 'yearbook_chair', 'yearbook_director'].map(function (k) { return group(k).value; })],
    [['officer', 'board', 'chair', 'director'], ['officer', 'board', 'chair', 'director']]);
  eq('saving keeps a director a director', [db.get('settings/positions/yearbook_director/group'), db.get('settings/positions/yearbook_director/label'), db.get('settings/positions/historian/group')], ['director', 'Yearbook Director', 'chair']);
  db.put('settings/positions/historian/group', 'team'); p = await open('settings', db, 'AD'); eq('a group the page does not know shows as chair, not officer', group('historian').value, 'chair');

  // ── Credit an event ──
  db = makeDb(world()); p = await open('pd-hours', db, 'AD');
  async function credit(kind, hours) { p.$('bk-event').value = 'Acme Engineering'; p.$('bk-kind').value = kind; p.$('bk-hours').value = hours; p.$('bk-date').value = '2027-02-20'; p.all('.bk-cb').forEach(function (c) { if (c.getAttribute('data-uid') === 'A') { c.checked = true; c.fire('change'); } }); await p.click('btn-bulk'); }
  p.answer = function (m) { return !/keep both/.test(m); };
  await credit('workshop', '1'); await credit('company_dinner', '2'); eq('the question names the kind, and asks when the event has credit under another', p.asked.map(function (m) { return /Workshop/.test(m) + '/' + /Company dinner/i.test(m) + '/' + /keep both/.test(m); }), ['true/false/false', 'false/true/false', 'true/false/true']);
  eq('two kinds with one name on one day both count', Object.values(db.get('pdHours/S27/A')).map(function (e) { return e.hours; }).sort(), [1, 2]);
  await credit('workshop', '1'); eq('the same one twice counts once', Object.keys(db.get('pdHours/S27/A')).length, 2);
  db = makeDb(world()); p = await open('pd-hours', db, 'AD'); await credit('interview', '1'); await credit('workshop', '2'); eq('the wrong kind put right: OK replaces it', Object.values(db.get('pdHours/S27/A')).map(function (e) { return e.kind + e.hours; }), ['workshop2']);

  // ── An entry of a closed term ──
  async function late(short) {
    w = world(); w.terms.S27.closedAt = '2027-05-01'; w.terms.F27 = { label: 'Fall 2027', startDate: '2027-01-02' }; w.settings.currentTerm = 'F27'; w.settings.policy = { pd: { perHourShort: short } };
    w.pdHours = { S27: { A: { x: { kind: 'internship', kindLabel: 'Internship', title: 'Acme', hours: 5, date: '2027-02-01', status: 'pending', vouchedBy: 'Ben' } } } };
    p = await open('pd-hours', makeDb(w), 'AD'); await p.click(p.all('.rv-act')[0]); return p.text('rv-status');
  }
  has('approving it after Start says the roll-over stays', await late(1), /Approved 5 h for Ann Example \(Spring 2027\)\. Fall 2027 roll-overs were set at the start: ask Standards/);
  eq('but not while falling short costs nothing', await late(0), 'Approved 5 h for Ann Example (Spring 2027).');

  // ── What he has now, and what he has if this is approved ──
  function goals(c) { return c.querySelectorAll('.rv-total .hb').map(function (e) { return e.querySelector('.hb-name').textContent + ' ' + e.querySelector('.hb-num').textContent.replace(/ ?\u2192now, if approved ?/, ' > ').replace(/ ?\u2713done/, ' done'); }).concat(c.querySelectorAll('.rv-total .rv-line').map(function (e) { return e.textContent; })).join(' | '); }
  function pdE(hours, status, o) { return Object.assign({ kind: 'internship', kindLabel: 'Internship', title: 'Acme', hours: hours, date: '2027-02-01', status: status, vouchedBy: 'Ben' }, o); }
  w = world(); w.directory.A.status = 'active'; w.pdHours = { S27: { A: { x: pdE(2, 'approved'), y: pdE(1, 'pending', { submittedAt: 1 }) }, AD: { z: pdE(1, 'pending', { submittedAt: 2 }) } }, F26: { A: { o: pdE(2, 'pending', { date: '2026-12-01', submittedAt: 3 }) } } };
  p = await open('pd-hours', makeDb(w), 'AD'); var cs = p.all('#rv-list .rv-item');
  eq('the PD card says what he has and what he gets to', [goals(cs[0]), cs[0].querySelectorAll('.rv-k').length], ['Hours 2 > 3 of 5', 0]);
  cs[0].querySelector('.rv-hours').value = '3'; cs[0].querySelector('.rv-hours').fire('input'); eq('it follows the hours box', goals(cs[0]), 'Hours 2 > 5 of 5 done | That completes their hours.');
  cs[0].querySelector('.rv-hours').value = ''; cs[0].querySelector('.rv-hours').fire('input'); eq('an empty box promises nothing', goals(cs[0]), 'Hours 2 of 5');
  eq('on Co-op, or before PD hours started: the hours only', [goals(cs[1]), goals(cs[2])], ['Hours 0 > 1 h', 'Hours 0 > 2 h']);
  has('what he already has is named, so the same talk twice shows', cs[0].textContent, /Already approved: Acme \(Internship, 2 h\)\./); eq('and nothing is said when there is nothing', /approved yet|Already approved/.test(cs[1].textContent), false);
  await p.click(cs[1].querySelectorAll('.rv-act')[1]); eq('Deny first asks why', [p.db.get('pdHours/S27/AD/z/status'), cs[1].querySelector('.rv-why').classList.contains('hidden')], ['pending', false]); await p.click(cs[1].querySelectorAll('.rv-act')[1]); eq('and denies on the second press', p.db.get('pdHours/S27/AD/z/status'), 'denied');

  // two at once: what is typed on one card stays while another is approved, two quick presses save once, and an old page overturns nothing
  function press(b) { if (!b.disabled) b.fire('click'); }
  w = world(); w.directory.A.status = 'active'; w.pdHours = { S27: { A: { x: pdE(1, 'pending', { submittedAt: 1 }) }, B: { y: pdE(4, 'pending', { submittedAt: 2 }), z: pdE(3, 'pending', { submittedAt: 3 }) } } }; db = makeDb(w); p = await open('pd-hours', db, 'AD'); cs = p.all('#rv-list .rv-item');
  cs[1].querySelector('.rv-hours').value = '1'; cs[1].querySelector('.rv-hours').fire('input'); cs[1].querySelector('.rv-note').value = 'Only one hour'; cs[1].querySelector('.rv-note').fire('input');
  press(cs[0].querySelectorAll('.rv-act')[0]); press(cs[0].querySelectorAll('.rv-act')[0]); await settle(); cs = p.all('#rv-list .rv-item');
  eq('pressed twice: logged once', Object.values(db.get('changeLog/S27')).length, 1);
  eq('approving one PD card keeps what is typed on another', [cs.length, cs[0].querySelector('.rv-hours').value, cs[0].querySelector('.rv-note').value, cs[0].querySelector('.rv-why-label').textContent, goals(cs[0])], [2, '1', 'Only one hour', 'They sent 4 h. Why the change? (optional, they will read it)', 'Hours 0 > 1 of 5']);
  await p.click(cs[0].querySelectorAll('.rv-act')[0]); eq('and it is what gets saved', [db.get('pdHours/S27/B/y/hours'), db.get('pdHours/S27/B/y/reviewNote')], [1, 'Only one hour']);
  db.put('pdHours/S27/B/z/status', 'denied'); db.put('pdHours/S27/B/z/reviewNote', 'Same talk twice'); await p.click(p.all('#rv-list .rv-act')[0]);
  eq('what another officer decided meanwhile stays, and the page says so', [db.get('pdHours/S27/B/z/status'), db.get('pdHours/S27/B/z/reviewNote'), p.text('rv-status'), p.text('rv-count')], ['denied', 'Same talk twice', "Ben Example's entry was taken back or already reviewed, so nothing was changed.", 'nothing pending']);
  db.put('pdHours/S27/A/k', pdE(1, 'pending')); p = await open('pd-hours', db, 'AD'); db.put('pdHours/S27/A/k', null); await p.click(p.all('#rv-list .rv-act')[0]); eq('and one that was taken back does not come back', [db.get('pdHours/S27/A/k'), /taken back/.test(p.text('rv-status'))], [null, true]);

  // the card he is typing in stays, with its facts brought up to date
  w = world(); w.directory.A.status = 'active'; w.pdHours = { S27: { A: { x: pdE(1, 'pending', { submittedAt: 1 }), y: pdE(2, 'pending', { submittedAt: 2, title: 'Second' }) } } }; db = makeDb(w); p = await open('pd-hours', db, 'AD'); cs = p.all('#rv-list .rv-item');
  press(cs[0].querySelectorAll('.rv-act')[0]); cs[1].querySelector('.rv-add').fire('click'); await settle(); var left = p.all('#rv-list .rv-item');
  eq('the PD card with the cursor in it is kept', [left.length, left[0] === cs[1], goals(left[0])], [1, true, 'Hours 1 > 3 of 5']); has('and names what was just approved', left[0].textContent, /Already approved: Acme \(Internship, 1 h\)\./);

  // a late entry: the closed semester's own numbers and its own pledges; a deleted account has no goal
  w = world(); w.settings.currentTerm = 'F27'; w.terms.F27 = { label: 'Fall 2027', startDate: '2027-02-15' }; Object.assign(w.terms.S27, { status: 'closed', closedAt: '2027-05-10T12:00:00.000Z', pnmSaved: true, pnm: { B: true }, policy: { policy: { pd: { hoursRequired: 3 } } } });
  w.pdHours = { S27: { A: { x: pdE(1, 'pending', { submittedAt: 1 }) }, B: { x: pdE(1, 'pending', { submittedAt: 2 }) }, GONE: { x: pdE(1, 'pending', { submittedAt: 3 }) } }, F27: { GONE: { y: pdE(2, 'pending', { submittedAt: 4 }) } } };
  p = await open('pd-hours', makeDb(w), 'AD'); eq('a late PD entry: that semester\'s number, nothing owed by its pledges, no goal for a deleted account', p.all('#rv-list .rv-item').map(goals), ['Hours 0 > 1 of 3', 'Hours 0 > 1 h', 'Hours 0 > 1 h', 'Hours 0 > 2 h']);

  // ── Taking an entry back takes its photos ──
  async function back(page, node, kind) {
    w = world(); w[node] = { S27: { A: { x: { kind: 'internship', title: 'Acme', eventName: 'Acme', hours: 3, date: '2027-02-01', status: 'pending', photoIds: ['p1', 'p2'] }, y: { kind: 'internship', title: 'Other', eventName: 'Other', hours: 1, date: '2027-02-02', status: 'pending', photoIds: ['p3'] } } } };
    w.proof = {}; w.proof[kind] = { S27: { A: { p1: { data: 'x' }, p2: { data: 'x' }, p3: { data: 'x' } }, B: { p1: { data: 'x' } } } };
    db = makeDb(w); p = await open(page, db, 'A'); await p.click(p.all(page === 'log-pd' ? '.pd-withdraw' : '.sv-withdraw').filter(function (b) { return b.getAttribute('data-id') === 'x'; })[0]);
    return [Object.keys(db.get(node + '/S27/A')), Object.keys(db.get('proof/' + kind + '/S27/A')), Object.keys(db.get('proof/' + kind + '/S27/B')), p.alert];
  }
  eq('PD hours', await back('log-pd', 'pdHours', 'pd'), [['y'], ['p3'], ['p1'], undefined]);
  eq('service hours', await back('log-service', 'service', 'service'), [['y'], ['p3'], ['p1'], undefined]);

  // ── Who owes what ──
  w = world(); p = await open('log-pd', makeDb(w), 'AD');
  eq('an admin on Co-op is not told to do hours', [p.text('pd-rule'), p.text('pd-left'), p.text('pd-explain')], ['Co-op members owe no PD hours.', '0', '']);
  p = await open('log-pd', makeDb(w), 'A'); has('an active brother is', p.text('pd-rule'), /^This term: 5 hours/); has('with what falling short costs', p.text('pd-explain'), /1 per hour/);
  p = await open('log-pd', makeDb(w), 'P'); eq('a pledge gets no form', [p.$('page-body').classList.contains('hidden'), p.text('page-status'), p.text('pd-kind')], [true, 'log PD hours', '']);
  w.users.B.pledgedIn = w.directory.B.pledgedIn = 'S27'; p = await open('log-pd', makeDb(w), 'B'); has('nor does a new brother in the term he pledged', p.text('page-status'), /owe no PD hours in the semester you pledge/);
  // PD hours: the pledge, the new brother and the admin on Co-op are on no list; last term's new brother is
  function names(pg, sel) { return pg.all(sel).map(function (e) { return e.textContent; }); }
  p = await open('pd-hours', makeDb(w), 'AD'); eq('Progress and Credit an event: Active brothers who owe hours only', [names(p, '#pg-list a'), names(p, '#bk-list .bro-name')], [['Ann Example'], ['Ann Example']]);
  has('and it says what falling short costs', p.text('pg-sum'), /^Done0 of 1Each brother needs 5 hours\. A brother who falls short gets 1 demerit per missing hour next term\. Pledges owe no PD hours/);
  w = world(); w.settings.currentTerm = 'F26'; delete w.terms.F26.closedAt; p = await open('pd-hours', makeDb(w), 'AD');
  eq('before Spring 2027 the page says when they start, with no list and nothing to credit', [/start in Spring 2027/.test(p.text('pd-off')), p.$('card-progress').classList.contains('hidden'), p.$('card-credit').classList.contains('hidden')], [true, true, true]);
  p = await open('pd-hours', makeDb(world()), 'AD'); eq('a brother of last term\'s class owes them', names(p, '#pg-list a'), ['Ann Example', 'Ben Example']);
  w = world(); w.pledgeClasses = { c1: { name: 'Spring 2027', term: 'S27', startDate: '2027-02-01' } }; w.pledges = { P: { classId: 'c1' } };
  p = await open('marshal', makeDb(w), 'AD'); eq('Marshal: nothing about PD hours', [p.all('#rd-tbody .pl-row').length, /PD/.test(p.text('rd-rules') + p.text('rd-tbody'))], [1, false]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
