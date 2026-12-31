/**
 * "Already decided" on Service hours and PD hours: what the list shows, and "Review again", which puts a decided entry back under
 * To review (js/review-card.js). Everything the two pages share runs on both. Real pages on the small test DOM and an in-memory
 * database. Invented names. Never touches the live database.
 * Usage: node scripts/hours-undo-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), DOM = require('./lib/tiny-dom.js'), open = Page.open, settle = Page.settle;
DOM.El.prototype.click = function () { this.fire('click'); };   // the page presses the photo buttons of a short list itself
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function has(name, text, re) { if (re.test(text)) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + text + '\n  want ' + re); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var KINDS = [
  { page: 'service', node: 'service', board: 'serviceBoard', chair: 'SV', log: 'service', what: 'Food bank', h: ' h external', e: { eventName: 'Food bank', kind: 'external' }, named: function (t) { return { eventName: t }; } },
  { page: 'pd-hours', node: 'pdHours', board: 'pdBoard', chair: 'PC', log: 'pd', what: 'Acme talk · Workshop', h: ' h', e: { title: 'Acme talk', kind: 'workshop', kindLabel: 'Workshop' }, named: function (t) { return { title: t }; } }
];
function world() {
  function user(name, more) { return Object.assign({ name: name, role: 'user', status: 'active' }, more); }
  var users = { AD: user('Ada Admin', { role: 'admin' }), SV: user('Sam Chair', { perms: { service: true } }), PC: user('Pia Chair', { perms: { pd: true } }), ST: user('Stan Board', { perms: { standards: true } }), A: user('Ann Example'), B: user('Ben <b>Example</b>') }, dir = {};
  Object.keys(users).forEach(function (uid) { dir[uid] = { name: users[uid].name, status: 'active' }; });
  return { settings: { currentTerm: 'F27' }, terms: { S27: { label: 'Spring 2027', status: 'closed', closedAt: '2027-08-10T12:00:00.000Z' }, F27: { label: 'Fall 2027', startDate: '2027-08-15' } }, users: users, directory: dir };
}
var NOW = '2027-10-20T15:00:00Z';

(async function () {
  for (var K of KINDS) {
    var db, p, w, card;
    var entry = function (status, o) { return Object.assign({ hours: 4, requestedHours: 4, date: '2027-09-10', status: status, vouchedBy: 'Ben', submittedAt: 5 }, status === 'pending' ? {} : { reviewedBy: K.chair, reviewedByName: 'Sam Chair', reviewedAt: '2027-09-12T15:00:00.000Z', reviewNote: '' }, K.e, o); };
    var start = async function (mine, uid, more) { w = Object.assign(world(), more); w[K.node] = mine; db = makeDb(w); p = await open(K.page, db, uid || K.chair, { now: NOW }); };
    var t = function (name) { return K.page + ': ' + name; };
    var rows = function () { return p.all('#dn-list .stack-row'); };
    var texts = function () { return rows().map(function (r) { return r.children.map(function (c) { return c.className === 'stack-row-meta' ? c.children.map(function (x) { return x.textContent; }).join(' | ') : c.textContent; }).join(' / '); }); };
    var row = function (key) { return rows().filter(function (r) { return r.querySelector('.dn-again').getAttribute('data-k') === key; })[0]; };
    var button = function (key) { return row(key).querySelector('.dn-again'); };
    var again = function (key) { return p.click(button(key)); };
    var press = function (b) { if (!b.disabled) b.fire('click'); };
    var waiting = function () { return p.all('#rv-list .rv-item').map(function (c) { return c.getAttribute('data-term') + '/' + c.getAttribute('data-uid') + '/' + c.getAttribute('data-id'); }); };
    var logged = function (term) { return Object.values(db.get('changeLog/' + (term || 'F27')) || {}).map(function (l) { return l.type + ' ' + l.where + ' ' + l.detail; }); };
    var top = function () { return Object.values(db.get(K.board + '/F27/top') || {}).map(function (r) { return r.uid + ' ' + r.hours; }); };

    // ── What is in the list ──
    await start({ F27: { A: { a1: entry('approved', { reviewNote: 'Nice work', reviewedAt: '2027-09-13T02:00:00.000Z' }), a2: entry('denied', { reviewNote: 'No proof', reviewedByName: 'Ada Admin', reviewedAt: '2027-10-01T15:00:00.000Z' }), a3: entry('pending'), sheet_total: entry('approved'), a4: entry('approved', { reviewedAt: null }) },
      B: { bulk_food_bank_20270910: entry('approved', { reviewedAt: '2027-09-20T15:00:00.000Z', reviewNote: 'Credited in one go' }) } },
      S27: { A: { l1: entry('approved', { date: '2027-03-01' }), l2: entry('denied', { date: '2027-03-01', reviewedAt: '2027-05-01T15:00:00.000Z' }) } } });
    eq(t('the newest decision first; no waiting one, no total of the old sheet, none nobody decided, and of last semester only what was denied'), texts(), [
      'Ann Example Denied / ' + K.what + ' / Sep 10 | 4' + K.h + ' / Decided by Ada Admin, Oct 1. Note: No proof / Review again',
      'Ben <b>Example</b> Approved / ' + K.what + ' / Sep 10 | 4' + K.h + ' / Decided by Sam Chair, Sep 20. Note: Credited in one go / Review again',
      'Ann Example Approved / ' + K.what + ' / Sep 10 | 4' + K.h + ' / Decided by Sam Chair, Sep 12. Note: Nice work / Review again',
      'Ann Example Spring 2027Denied / ' + K.what + ' / Mar 1 | 4' + K.h + ' / Decided by Sam Chair, May 1. / Review again']);
    eq(t('it is closed at first, and a name is text'), ['open' in p.$('dn-list').closest('details').attrs, p.all('#dn-list b').length], [false, 0]);

    // ── A denied one goes back without a question, and is then decided as usual ──
    await again('F27/A/a2');
    eq(t('denied: it waits again, without the old decision, and nothing else changed'), [p.asked.length, db.get(K.node + '/F27/A/a2')], [0, entry('pending')]);
    eq(t('it is under To review, the page says so, and the list has it no more'), [waiting().indexOf('F27/A/a2') !== -1, p.text('rv-status'), p.$('rv-status').className, !!row('F27/A/a2'), rows().length], [true, "Ann Example's entry is back under To review.", 'status-line success', false, 3]);
    eq(t('and it is in the change log'), logged(), [K.log + ' A back to review (was denied, 4' + K.h + ') for Ann Example']);
    card = p.all('#rv-list .rv-item').filter(function (c) { return c.getAttribute('data-id') === 'a2'; })[0]; await p.click(card.querySelectorAll('.rv-act')[0]);
    eq(t('approving it then works, and it is the newest decision'), [db.get(K.node + '/F27/A/a2/status'), /^Ann Example Approved/.test(texts()[0])], ['approved', true]);
    await again('S27/A/l2'); eq(t('one of last semester goes back in its own semester'), [db.get(K.node + '/S27/A/l2/status'), waiting().indexOf('S27/A/l2') !== -1, logged('S27').length], ['pending', true, 1]);

    // ── An approved one asks first ──
    await start({ F27: { A: { a1: entry('approved', { hours: 3 }), a2: entry('approved', { hours: 1, requestedHours: 1 }) } } });
    eq(t('counted'), top(), ['A 4']); p.answer = function () { return false; }; await again('F27/A/a1'); await again('F27/A/a2');
    eq(t('the question says what happens; Cancel changes nothing'), [p.asked, db.get(K.node + '/F27/A/a1/status'), logged()], [['Review this entry of Ann Example again?\n\n3 h stop counting until you approve it again.', 'Review this entry of Ann Example again?\n\n1 h stops counting until you approve it again.'], 'approved', []]);
    p.answer = null; await again('F27/A/a1');
    eq(t('OK: it waits again, and the leaderboard is counted again'), [db.get(K.node + '/F27/A/a1'), top()], [entry('pending', { hours: 3 }), ['A 1']]);
    card = p.all('#rv-list .rv-item')[0];
    eq(t('approved with fewer hours than were sent: the card starts from those, and says what was sent'), [card.querySelector('.rv-hours').value, card.querySelector('.rv-why').classList.contains('hidden'), card.querySelector('.rv-why-label').textContent], ['3', false, 'They sent 4 h. Why the change? (optional, they will read it)']);

    // ── Somebody credited in bulk who was not there ──
    await start({ F27: { A: { bulk_x_20270910: entry('approved', { requestedHours: null, vouchedBy: '' }) }, B: { bulk_x_20270910: entry('approved', { requestedHours: null, vouchedBy: '' }) } } });
    await again('F27/A/bulk_x_20270910'); card = p.all('#rv-list .rv-item')[0];
    has(t('the card does not look for proof nobody was asked for'), card.textContent, /Credited in bulk, not sent by them/); eq(t('nor call it missing'), card.querySelectorAll('.rv-missing').length, 0);
    card.querySelector('.rv-hours').value = '2'; card.querySelector('.rv-hours').fire('input'); has(t('nor say they sent it'), card.querySelector('.rv-why-label').textContent, /^They were credited 4 h\./);
    card.querySelector('.rv-note').value = 'Was not there'; await p.click(card.querySelectorAll('.rv-act')[1]); eq(t('denied: the credit is gone, the others keep theirs'), [db.get(K.node + '/F27/A/bulk_x_20270910/status'), top()], ['denied', ['B 4']]);

    // ── One tap saves once, and an old page overturns nothing ──
    await start({ F27: { A: { a1: entry('denied'), a2: entry('denied') }, B: { b1: entry('pending') } } });
    db.stalled = function (kind, path) { return kind === 'update' && /a1$/.test(path); }; var first = button('F27/A/a1'); press(first); press(button('F27/A/a1')); press(button('F27/A/a2')); first.fire('click'); await settle();
    eq(t('while it is saved every button is off'), rows().map(function (r) { return !!r.querySelector('.dn-again').disabled; }), [true, true]);
    await p.click(p.all('#rv-list .rv-act')[0]); eq(t('also when another decision draws the list again'), rows().map(function (r) { return !!r.querySelector('.dn-again').disabled; }), [true, true, true]);
    db.resume(); await settle(); eq(t('saved once, and the buttons are back'), [logged().filter(function (l) { return /back to review/.test(l); }).length, db.get(K.node + '/F27/A/a2/status'), rows().map(function (r) { return !!r.querySelector('.dn-again').disabled; })], [1, 'denied', [false, false]]);
    db.put(K.node + '/F27/A/a2', entry('approved', { reviewedByName: 'Ada Admin' })); await again('F27/A/a2');
    eq(t('approved by somebody else meanwhile: left as it is, and the page says so'), [db.get(K.node + '/F27/A/a2/status'), db.get(K.node + '/F27/A/a2/reviewedByName'), p.text('rv-status'), p.$('rv-status').className, /Approved/.test(row('F27/A/a2').textContent)], ['approved', 'Ada Admin', "Ann Example's entry was changed meanwhile, so it was left as it is.", 'status-line error', true]);
    db.put(K.node + '/F27/A/a2', null); await again('F27/A/a2'); eq(t('one that is gone does not come back'), [db.get(K.node + '/F27/A/a2'), !!row('F27/A/a2')], [null, false]);

    // ── Two officers: the old page of one does not overturn what the other decided after it, also not with the same outcome ──
    await start({ F27: { A: { a1: entry('denied', { reviewNote: 'No photo' }) } } }); var ada = await open(K.page, db, 'AD', { now: '2027-10-20T16:00:00Z' });
    await ada.click(ada.all('.dn-again')[0]); card = ada.all('#rv-list .rv-item')[0]; card.querySelector('.rv-note').value = 'Left after ten minutes'; await ada.click(card.querySelectorAll('.rv-act')[1]);
    var hers = db.get(K.node + '/F27/A/a1'), lines = logged().length; await again('F27/A/a1');
    eq(t('denied again by somebody else, with another reason: that decision stays, and nothing is logged'), [hers.reviewNote, hers.reviewedByName, db.get(K.node + '/F27/A/a1'), logged().length - lines], ['Left after ten minutes', 'Ada Admin', hers, 0]);
    has(t('and the row shows it now'), row('F27/A/a1').textContent, /Decided by Ada Admin, Oct 20\. Note: Left after ten minutes/); eq(t('and the page says so'), p.text('rv-status'), "Ann Example's entry was changed meanwhile, so it was left as it is.");
    var fixes = [{ hours: 2 }].concat(K.e.kind === 'external' ? [{ kind: 'internal' }] : []);
    for (var fix of fixes) {   // Member Record: it says when, but leaves who decided alone
      await start({ F27: { A: { a1: entry('approved') } } }); db.put(K.node + '/F27/A/a1', entry('approved', fix)); await again('F27/A/a1');
      eq(t('corrected on Member Record meanwhile ' + JSON.stringify(fix) + ': left as it is, no wrong number in the change log, and the row has the right one'), [db.get(K.node + '/F27/A/a1'), logged(), p.text('rv-status'), (texts()[0] || '').split(' / ')[2]],
        [entry('approved', fix), [], "Ann Example's entry was changed meanwhile, so it was left as it is.", 'Sep 10 | ' + (fix.hours ? '2' + K.h : '4 h internal')]);
    }

    // ── It cannot be saved ──
    await start({ F27: { A: { a1: entry('approved') } } }); db.fails = function (kind, path) { return kind === 'update' && path.indexOf(K.node) === 0; }; await again('F27/A/a1');
    eq(t('refused (Standards may look at Service hours, not decide): the row says so, nothing is logged, and the button works again'), [row('F27/A/a1').querySelector('.status-line').textContent, db.get(K.node + '/F27/A/a1/status'), logged(), !!button('F27/A/a1').disabled], ['Nothing was changed: only the chair of these hours or an admin can do this.', 'approved', [], false]);
    db.fails = false; await again('F27/A/a1'); eq(t('and then it is saved'), db.get(K.node + '/F27/A/a1/status'), 'pending');
    await start({ F27: { A: { a1: entry('denied') }, B: { b1: entry('pending') } } }); db.fails = function (kind, path) { return path === 'directory' && db.get(K.node + '/F27/A/a1/status') === 'pending'; }; await again('F27/A/a1');
    has(t('saved, but the page cannot load again: it does not say that nothing was saved'), row('F27/A/a1').textContent, /It is back under To review, but this page could not be loaded again\. Reload it\.$/);
    db.fails = false; await p.click(p.all('#rv-list .rv-act')[0]); eq(t('the next decision reads the page again'), waiting(), ['F27/A/a1']);
    await p.click(p.all('#rv-list .rv-act')[0]); eq(t('and once it is decided again, the row does not go on saying that it waits'), [db.get(K.node + '/F27/A/a1/status'), row('F27/A/a1').querySelectorAll('.status-line').length], ['approved', 0]);
    await start({ F27: { A: { a1: entry('approved') } }, S27: { A: { l1: entry('denied') } } }); db.put('settings/currentTerm', 'S28'); await again('F27/A/a1'); eq(t('left open over Start: approved hours stay, they are demerits by now, and nobody is told to send it again'), row('F27/A/a1').querySelector('.status-line').textContent, 'Spring 2028 has started. Reload this page. Nothing was changed.');
    await again('S27/A/l1'); eq(t('and nothing goes where no page would show it'), [db.get(K.node + '/F27/A/a1/status'), db.get(K.node + '/S27/A/l1/status'), logged(), logged('S27')], ['approved', 'denied', [], []]);

    // ── Search, thirty rows, and an open list ──
    var many = {}; for (var i = 1; i <= 33; i++) many['e' + i] = entry('denied', Object.assign(K.named('Event ' + i + '.'), { reviewedAt: '2027-09-' + (i < 10 ? '0' : '') + Math.min(i, 30) + 'T1' + (i > 30 ? i - 30 : 0) + ':00:00.000Z' }));
    await start({ F27: { A: many, B: { b1: entry('denied', { reviewedAt: '2027-08-20T15:00:00.000Z' }) } } });
    eq(t('thirty at most, and what to do for the rest'), [rows().length, p.$('dn-list').children[30].textContent, /Event 33\./.test(texts()[0])], [30, 'These are the newest 30 of 34. Search finds the rest.', true]);
    p.$('dn-list').closest('details').open = true; p.$('dn-search').value = ' BEN '; p.$('dn-search').fire('input'); eq(t('search finds an old one by name'), [rows().length, p.$('dn-list').children.length, !!row('F27/B/b1')], [1, 1, true]);
    p.$('dn-search').value = 'event 1.'; p.$('dn-search').fire('input'); eq(t('and by event'), rows().length, 1);
    for (var other of ['ben', '']) {   // the row is not in what the new search finds, or it is older than the thirty that are shown
      p.$('dn-search').value = 'event 1.'; p.$('dn-search').fire('input'); db.stalled = db.fails = function (kind) { return kind === 'update'; }; await again('F27/A/e1');
      p.$('dn-search').value = other; p.$('dn-search').fire('input'); eq(t('search changed to "' + other + '" while it is saved: only what it finds'), !!row('F27/A/e1'), false); db.resume(); await settle(); db.fails = false;
      eq(t('refused then: the row is there with the reason'), [!!row('F27/A/e1') && row('F27/A/e1').querySelector('.status-line').textContent, rows().length], ['Nothing was changed: only the chair of these hours or an admin can do this.', other ? 2 : 31]);
    }
    p.$('dn-search').value = 'event 1.'; p.$('dn-search').fire('input');
    await again('F27/A/e1'); eq(t('after saving, the search and the open list are as they were'), [p.$('dn-search').value, p.$('dn-list').closest('details').open, p.text('dn-list'), waiting()], ['event 1.', true, 'Nothing matches.', ['F27/A/e1']]);
    p.$('dn-search').value = ''; p.$('dn-search').fire('input'); eq(t('search emptied: everything again'), [rows().length, p.$('dn-list').children[30].textContent], [30, 'These are the newest 30 of 33. Search finds the rest.']);
    await start({}); eq(t('nothing yet'), p.text('dn-list'), 'Nothing decided yet.');

    // ── What was typed on the card before somebody else decided it does not come back with it ──
    await start({ F27: { A: { a1: entry('pending') }, B: { b1: entry('denied') } } }); card = p.all('#rv-list .rv-item')[0]; card.querySelector('.rv-hours').value = '1'; card.querySelector('.rv-hours').fire('input'); await p.click(card.querySelectorAll('.rv-act')[1]);
    db.put(K.node + '/F27/A/a1', entry('denied')); await again('F27/B/b1'); p.$('rv-list').ownerDocument.activeElement = null;   // as a browser does when the box with the cursor is gone
    await again('F27/A/a1'); card = p.all('#rv-list .rv-item').filter(function (c) { return c.getAttribute('data-uid') === 'A'; })[0];
    eq(t('the card is as sent'), [card.querySelector('.rv-hours').value, card.querySelectorAll('.rv-act')[1].textContent, card.querySelector('.rv-why').classList.contains('hidden')], ['4', 'Deny', true]);

    // ── An entry belongs to the person it is stored under, whatever is written inside it ──
    await start({ F27: { A: { a1: entry('pending', { uid: 'B', id: 'zz', key: 'zz', term: 'S27' }) } } }); card = p.all('#rv-list .rv-item')[0];
    eq(t('a waiting entry that says it is somebody else\'s is shown under whoever sent it'), [waiting(), card.querySelector('.rv-name').textContent.trim()], [['F27/A/a1'], 'Ann Example']);
    card.querySelector('.rv-note').value = 'Not yours'; await p.click(card.querySelectorAll('.rv-act')[1]);
    eq(t('and can be denied'), [db.get(K.node + '/F27/A/a1/status'), db.get(K.node + '/F27/B'), waiting(), logged().length], ['denied', null, [], 1]);

    // ── Approve is pressed on a phone that was asleep ──
    // The page may keep its hours live, so they are read from the phone: the site is asked for something first, and then they are up to date.
    await start({ F27: { A: { a1: entry('pending') } } }); db.stalled = function (kind, path) { return path === 'settings/currentTerm'; }; await p.click(p.all('#rv-list .rv-act')[0]);
    eq(t('nothing is written before the site has answered'), [db.get(K.node + '/F27/A/a1/status'), p.all('#rv-list .rv-act')[0].disabled], ['pending', true]);
    db.put(K.node + '/F27/A/a1', null); db.resume(); await settle();
    eq(t('and one that was taken back meanwhile stays away'), [db.get(K.node + '/F27/A/a1'), logged(), /^Ann Example's entry was taken back/.test(p.text('rv-status'))], [null, [], true]);

    // ── The hours cannot be read ──
    var unread = (K.page === 'service' ? 'Service' : 'PD') + ' hours could not be read.', refuse = function (kind, path) { return kind === 'once' && path === K.node + '/F27'; };
    w = world(); w[K.node] = { F27: { A: { a1: entry('pending') } } }; db = makeDb(w); db.fails = refuse; var why = ''; await open(K.page, db, K.chair, { now: NOW }).catch(function (err) { why = err.message; });
    eq(t('a refused read is an error, not "All caught up"'), why, unread);
    await start({ F27: { A: { a1: entry('pending') }, B: { b1: entry('pending') } } }); db.fails = refuse; await p.click(p.all('#rv-list .rv-act')[0]);
    eq(t('also after a decision: the list stays, and the card says why'), [db.get(K.node + '/F27/A/a1/status'), waiting().length, p.all('#rv-list .rv-msg')[0].textContent], ['approved', 2, unread]);

    // ── The photos of a semester that is over may be cleared (Semester setup) ──
    await start({ S27: { A: { l1: entry('denied', { photoIds: ['p1'], vouchedBy: '' }) } } }); await again('S27/A/l1'); card = p.all('#rv-list .rv-item')[0];
    eq(t('a cleared photo says it was removed, not that there was none'), [card.querySelectorAll('.photo-btn').map(function (b) { return b.textContent; }), card.querySelectorAll('.rv-missing').length], [['Photo removed'], 0]);
  }

  // Internal or external can be changed when it is approved again, and is what the chair said until then
  var d = world(); d.service = { F27: { A: { a1: { eventName: 'Food bank', hours: 2, date: '2027-09-10', status: 'approved', kind: 'internal', reviewedAt: '2027-09-12T15:00:00.000Z' } } } }; d = makeDb(d); var q = await open('service', d, 'SV', { now: NOW });
  eq('service: nobody is named who is not known', /Decided by somebody, Sep 12\./.test(q.text('dn-list')), true);
  await q.click(q.all('.dn-again')[0]); eq('service: the kind stays picked', [q.all('.rv-k.selected').map(function (b) { return b.getAttribute('data-v'); }), d.get('service/F27/A/a1/kind')], [['internal'], 'internal']);
  // an offer has no day of its own
  d = world(); d.pdHours = { F27: { A: { a1: { title: 'Acme', kind: 'internship', hours: 5, date: '2027-09-10', status: 'denied', reviewedAt: '2027-09-12T15:00:00.000Z' } } } }; d.settings.pdKinds = { internship: { label: 'Internship', hours: 5, dated: false } }; q = await open('pd-hours', makeDb(d), 'PC', { now: NOW });
  has('pd-hours: the day it was sent is called that', q.text('dn-list'), /sent Sep 10/);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
