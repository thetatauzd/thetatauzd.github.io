#!/usr/bin/env node
/**
 * Chapter settings (portal/settings.html, js/settings.js), run for real with the real ops-core.js and ops-db.js on the small
 * test DOM and an in-memory database:
 *  - saving one group or table leaves what is typed in all others, a row that was added and not saved too;
 *  - a save is built on what is stored at that moment, by this page and by anybody else: in the same row of a table, and while
 *    the question is open, too;
 *  - a number box that is empty or holds no number is named, and nothing is saved.
 * Invented people only. Never touches the live database.
 * Usage: node scripts/settings-page-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), settle = Page.settle;
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

function world() {
  return { settings: { currentTerm: 'S27', policy: { warningThreshold: 5 } }, users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, OF: { name: 'Otis Officer', role: 'brother', status: 'active', perms: { settings: true } } } };
}
/** The open rows of a table on a phone, as PortalAuth.openRows does it. */
function openRows(body, list) {
  var rows = body.querySelectorAll('tr');
  if (!list) return rows.filter(function (t) { return t.classList.contains('is-open'); }).map(function (t) { return t.getAttribute('data-key'); });
  rows.forEach(function (t) { if (list.indexOf(t.getAttribute('data-key')) !== -1) t.classList.add('is-open'); });
}
/** The page. p.why: every question it asked before a save; p.meanwhile: what happens while one is open; note: the answer (null is Cancel). */
async function open(db, uid, note) {
  var why = [], p = await Page.open('settings', db, uid || 'AD', { auth: { openRows: openRows }, globals: { prompt: function (m) { why.push(m); if (p.meanwhile) p.meanwhile(); return note === undefined ? 'a vote' : note; } } });
  p.why = why;
  p.box = function (path) { return p.$('pf-' + path.replace(/\./g, '-')); };
  p.save = function (group) { return p.click(p.all('.pol-save').filter(function (b) { return b.getAttribute('data-g') === group; })[0]); };
  p.says = function (group) { return p.text('pol-status-' + group); };
  p.row = function (body, key) { return p.all('#' + body + ' tr').filter(function (t) { return t.getAttribute('data-key') === key; })[0]; };
  p.cell = function (body, key, cls) { return p.row(body, key).querySelector('.' + cls); };
  p.perm = function (key, perm) { return p.row('pos-tbody', key).querySelectorAll('.pos-perm').filter(function (b) { return b.getAttribute('data-p') === perm; })[0]; };
  p.keys = function (body) { return p.all('#' + body + ' tr').map(function (t) { return t.getAttribute('data-key'); }); };
  return p;
}
function history(db) { return Object.values(db.get('settings/history') || {}).map(function (h) { return h.group; }); }

(async function () {
  var db, p, dues, stored;

  // ── Saving one leaves what is typed in the others ──
  db = makeDb(world()); p = await open(db); dues = p.box('dues.amount').value;
  /** Types something in every group and table but Standing. */
  async function typeEverywhere() {
    p.box('dues.amount').value = '275'; p.box('dues.lateLadder').value = '7, 8'; p.box('pd.fromTerm').value = 'F27'; p.box('pledge.chapterExam').checked = !p.box('pledge.chapterExam').checked;
    p.box('pledge.minWeeks').value = '';   // half typed
    p.cell('et-tbody', 'chapter', 'et-un').value = '9'; p.cell('pk-tbody', 'workshop', 'pk-hours').value = '3'; p.cell('pk-tbody', 'workshop', 'pk-on').checked = false;
    p.cell('pos-tbody', 'scribe', 'pos-label').value = 'The Scribe'; p.cell('pos-tbody', 'scribe', 'pos-group').value = 'board'; p.cell('st-tbody', 'coop', 'st-votes').checked = true;
    p.$('et-new').value = 'Retreat'; await p.click('btn-et-add'); p.cell('et-tbody', 'retreat', 'et-un').value = '4';
    p.$('pos-new').value = 'Historian'; await p.click('btn-pos-add');
  }
  function typed() {
    return [p.box('dues.amount').value, p.box('dues.lateLadder').value, p.box('pd.fromTerm').value, p.box('pledge.chapterExam').checked, p.box('pledge.minWeeks').value,
      p.cell('et-tbody', 'chapter', 'et-un').value, p.cell('pk-tbody', 'workshop', 'pk-hours').value, p.cell('pk-tbody', 'workshop', 'pk-on').checked,
      p.cell('pos-tbody', 'scribe', 'pos-label').value, p.cell('pos-tbody', 'scribe', 'pos-group').value, p.cell('st-tbody', 'coop', 'st-votes').checked,
      p.row('et-tbody', 'retreat') && p.cell('et-tbody', 'retreat', 'et-un').value, !!p.row('pos-tbody', 'historian'), p.$('et-new').value];
  }
  await typeEverywhere(); var before = typed();
  p.box('warningThreshold').value = '6';
  await p.save('standing');
  eq('the group is saved, and says so', [db.get('settings/policy/warningThreshold'), p.says('standing'), p.box('warningThreshold').value], [6, 'Saved.', '6']);
  eq('what is typed in the other groups and tables is still there', typed(), before);
  eq('and only that one group was saved, with its line in the history', [String(db.get('settings/policy/dues/amount')), db.get('settings/eventTypes'), db.get('settings/positions'), history(db), p.all('#hist-list details').length], [dues, null, null, ['policy'], 1]);

  // ── Then the others, one after another ──
  await p.save('dues');
  eq('the next group: only its own changes are named', p.why[1].split('\n').slice(2).map(function (l) { return l.split(':')[0]; }), ['Brother dues ($)', 'Late fee per week, first weeks ($, comma-separated)']);
  eq('it is stored on top of the first', [db.get('settings/policy/dues/amount'), db.get('settings/policy/dues/lateLadder'), db.get('settings/policy/warningThreshold'), p.says('standing'), p.says('dues')], [275, [7, 8], 6, 'Saved.', 'Saved.']);
  await p.click('btn-et-save');
  eq('a table: the typed number and the added row', [p.text('et-status'), db.get('settings/eventTypes/chapter/unexcused'), db.get('settings/eventTypes/retreat')], ['Saved.', 9, { label: 'Retreat', order: 50, unexcused: 4, excused: 0, freePerTerm: 0, attended: 0, source: '' }]);
  eq('... and the other tables still have theirs', typed().slice(6, 11), before.slice(6, 11));
  await p.click('btn-pk-save'); await p.click('btn-pos-save'); await p.click('btn-st-save');
  eq('all of them are stored at the end', [db.get('settings/pdKinds/workshop/hours'), db.get('settings/pdKinds/workshop/off'), db.get('settings/positions/scribe/label'), db.get('settings/positions/scribe/group'), db.get('settings/positions/historian/label'), db.get('settings/statuses/coop/votes')], [3, true, 'The Scribe', 'board', 'Historian', true]);
  eq('no row is there twice', ['et-tbody', 'pk-tbody', 'pos-tbody', 'st-tbody'].map(function (b) { var k = p.keys(b); return k.length === new Set(k).size; }), [true, true, true, true]);

  // ── Somebody else saved meanwhile ──
  db = makeDb(world()); p = await open(db);
  p.box('dues.amount').value = '275'; p.cell('et-tbody', 'chapter', 'et-ex').value = '8'; p.$('et-new').value = 'Retreat'; await p.click('btn-et-add');
  db.put('settings/policy/dues/pnmAmount', 400); db.put('settings/policy/pd/hoursRequired', 7); db.put('settings/policy/dues/amount', 260);
  db.put('settings/eventTypes', { chapter: { label: 'Chapter', unexcused: 7 }, philanthropy: { label: 'Philanthropy', unexcused: 6 }, car_wash: { label: 'Car wash', order: 60, unexcused: 1 } });
  p.box('warningThreshold').value = '6'; await p.save('standing');
  eq('the save undoes none of it', [db.get('settings/policy/warningThreshold'), db.get('settings/policy/dues/pnmAmount'), db.get('settings/policy/dues/amount')], [6, 400, 260]);
  eq('a box nobody typed in shows what is stored now', [p.box('dues.pnmAmount').value, p.box('pd.hoursRequired').value, p.cell('et-tbody', 'philanthropy', 'et-un').value, !!p.row('et-tbody', 'car_wash')], ['400', '7', '6', true]);
  eq('a box somebody typed in keeps that', [p.box('dues.amount').value, p.cell('et-tbody', 'chapter', 'et-ex').value], ['275', '8']);
  await p.save('dues');
  eq('the question names only what this officer changed, against what is stored now', [p.why[1].split('\n').slice(2), db.get('settings/policy/dues/pnmAmount'), db.get('settings/policy/pd/hoursRequired')], [['Brother dues ($): 260 → 275'], 400, 7]);
  p.$('et-new').value = 'Retreat'; await p.click('btn-et-add');
  eq('a row that is on the page and not saved cannot be added a second time', [p.text('et-status'), p.keys('et-tbody').filter(function (k) { return k === 'retreat'; }).length], ['That key already exists.', 1]);
  await p.click('btn-et-save');
  eq('a type somebody else added stays', [db.get('settings/eventTypes/car_wash/unexcused'), db.get('settings/eventTypes/philanthropy/unexcused'), db.get('settings/eventTypes/chapter/excused')], [1, 6, 8]);

  // ── ... in the same row, in another box ──
  db = makeDb(world()); p = await open(db);
  p.cell('et-tbody', 'chapter', 'et-src').value = 'Bylaws Art. II'; db.put('settings/eventTypes', { chapter: { label: 'Chapter', unexcused: 7, excused: 3 } });
  await p.click('btn-et-save');
  eq('event types: the typed box is saved, and the numbers somebody else saved in that row stay', [p.text('et-status'), db.get('settings/eventTypes/chapter/source'), db.get('settings/eventTypes/chapter/label'), db.get('settings/eventTypes/chapter/unexcused'), db.get('settings/eventTypes/chapter/excused')], ['Saved.', 'Bylaws Art. II', 'Chapter', 7, 3]);
  db = makeDb(world()); p = await open(db, 'OF');
  p.cell('pos-tbody', 'scribe', 'pos-label').value = 'The Scribe'; p.cell('pos-tbody', 'scribe', 'pos-group').value = 'board'; p.perm('scribe', 'pledges').checked = false; p.row('pos-tbody', 'scribe').classList.add('is-open');
  before = [p.perm('scribe', 'finance').checked, p.perm('scribe', 'tree').checked]; db.put('settings/positions', { scribe: { label: 'Scribe', order: 9, perms: { finance: false, tree: false } } });
  p.box('warningThreshold').value = '6'; await p.save('standing');
  eq('positions: a capability an admin took away is unticked in the row somebody types in, and what is typed there stays', [before, p.perm('scribe', 'finance').checked, p.perm('scribe', 'tree').checked, p.cell('pos-tbody', 'scribe', 'pos-order').value, p.cell('pos-tbody', 'scribe', 'pos-label').value, p.cell('pos-tbody', 'scribe', 'pos-group').value, p.perm('scribe', 'pledges').checked], [[true, true], false, false, '9', 'The Scribe', 'board', false]);
  eq('... and on a phone the row stays open', openRows(p.$('pos-tbody')), ['scribe']);
  await p.click('btn-pos-save'); stored = db.get('settings/positions/scribe');
  eq('... and saving the row does not give it back', [stored.label, stored.group, stored.order, stored.perms.finance, stored.perms.tree, stored.perms.pledges, stored.perms.attendance], ['The Scribe', 'board', 9, false, false, false, true]);

  // ── While its own save is on its way, a table or group is locked: what is typed then would be lost ──
  function reads(kind, path) { return kind === 'once' && path.indexOf('settings') === 0; }
  for (var how of ['saved', 'cannot be read', 'refused']) {
    db = makeDb(world()); p = await open(db); p.meanwhile = (function (d) { return function () { d.stalled = reads; }; })(db);
    p.cell('et-tbody', 'chapter', 'et-un').value = '4'; await p.click('btn-et-save');
    var held = [p.cell('et-tbody', 'rush', 'et-un').disabled, p.$('btn-et-add').disabled, p.$('btn-et-save').disabled], free = [!!p.cell('pk-tbody', 'workshop', 'pk-hours').disabled, !!p.box('dues.amount').disabled];
    if (how === 'cannot be read') db.fails = reads; if (how === 'refused') db.fails = function (kind) { return kind !== 'once'; };
    db.resume(); await settle();
    eq('locked until it is ' + how + ', the others are not', [held, free], [[true, true, true], [false, false]]);
    eq('... then free again: ' + how, [!!p.cell('et-tbody', 'rush', 'et-un').disabled, !!p.cell('et-tbody', 'chapter', 'et-un').disabled, !!p.$('btn-et-add').disabled, !!p.$('btn-et-save').disabled, db.get('settings/eventTypes/chapter/unexcused')], [false, false, false, false, how === 'saved' ? 4 : null]);
  }
  db = makeDb(world()); p = await open(db, 'OF'); var no = p.all('.pos-perm').filter(function (b) { return b.disabled; }).length; p.cell('pos-tbody', 'scribe', 'pos-label').value = 'The Scribe'; await p.click('btn-pos-save');
  eq('a box that only an admin may tick stays locked after a save', [p.text('pos-status').slice(0, 6), no > 0, p.all('.pos-perm').filter(function (b) { return b.disabled; }).length === no], ['Saved.', true, true]);

  // ── ... and while the question is open ──
  db = makeDb(world()); p = await open(db); p.box('warningThreshold').value = '6'; p.meanwhile = function () { db.put('settings/policy/dues/amount', 300); };
  await p.save('standing');
  eq('something else was saved while the question was open: nothing is saved, and it says so', [p.says('standing'), db.get('settings/policy/dues/amount'), db.get('settings/policy/warningThreshold'), history(db)], ['Somebody else saved a change just now, so nothing was saved. Press Save again.', 300, 5, []]);
  p.meanwhile = null; eq('... what is typed stays, the rest is up to date', [p.box('warningThreshold').value, p.box('dues.amount').value], ['6', '300']);
  await p.save('standing'); eq('... and Save again stores it on top', [p.says('standing'), db.get('settings/policy/dues/amount'), db.get('settings/policy/warningThreshold')], ['Saved.', 300, 6]);
  p.meanwhile = function () { db.put('settings/statuses', { coop: { label: 'Co-op', votes: true } }); }; p.cell('et-tbody', 'chapter', 'et-un').value = '4'; await p.click('btn-et-save');
  eq('another table saved meanwhile is no reason to stop', [p.text('et-status'), db.get('settings/eventTypes/chapter/unexcused'), db.get('settings/statuses/coop/votes')], ['Saved.', 4, true]);
  p.meanwhile = function () { db.fails = true; }; p.cell('et-tbody', 'chapter', 'et-un').value = '5'; await p.click('btn-et-save'); db.fails = false; p.meanwhile = null;
  eq('the stored numbers cannot be read after the question: nothing is saved', [p.text('et-status'), db.get('settings/eventTypes/chapter/unexcused')], ['The stored numbers could not be read, so nothing was saved. Try again.', 4]);

  // ── An officer who is no admin: the boxes only an admin may change keep what is stored ──
  db = makeDb(world()); p = await open(db, 'OF');
  db.put('settings/positions', { scribe: { label: 'Scribe', perms: { settings: false, attendance: true } } });
  p.cell('pos-tbody', 'scribe', 'pos-label').value = 'The Scribe'; p.box('warningThreshold').value = '6'; await p.save('standing'); await p.click('btn-pos-save');
  eq('positions: the newest stored permission is sent back, not the one on the page', [db.get('settings/positions/scribe/label'), db.get('settings/positions/scribe/perms/settings'), p.hidden('pos-admin-hint')], ['The Scribe', false, false]);

  // ── A box with no number in it ──
  var asked;
  async function refused(name, path, text, group, says) {
    db = makeDb(world()); p = await open(db); asked = p.why.length; stored = JSON.stringify(db.get('settings'));
    p.box(path).value = text; await p.save(group);
    eq(name, [p.says(group), p.why.length - asked, JSON.stringify(db.get('settings')) === stored, p.box(path).value], [says, 0, true, text]);
  }
  await refused('an empty number is named, nothing is asked or saved, and the box stays', 'badStandingThreshold', '', 'standing', 'Bad standing at (demerits): type a number.');
  await refused('letters too', 'dues.amount', 'abc', 'dues', 'Brother dues ($): type a number.');
  await refused('a part where only whole ones count', 'buyout.baseDemerits', '2.5', 'buyout', 'At demerits: type a whole number.');
  await refused('an empty list', 'dues.lateLadder', ' ', 'dues', 'Late fee per week, first weeks ($, comma-separated): type a number.');
  await refused('letters in a list', 'dues.lateLadder', '5, x', 'dues', 'Late fee per week, first weeks ($, comma-separated): type a number.');
  await refused('a wrong term code, as before', 'pd.fromTerm', '27', 'pd', 'First term they count (like S27): type a term code like S27 or F27.');
  await refused('a name with a comma in it', 'service.internalRequired', '', 'service', 'Of those, internal: type a number.');
  async function refusedCell(name, body, key, cls, text, button, line, says) {
    db = makeDb(world()); p = await open(db); p.cell(body, key, cls).value = text; await p.click(button);
    eq(name, [p.text(line), p.why.length, db.get('settings/history'), p.cell(body, key, cls).value], [says, 0, null, text]);
  }
  await refusedCell('event types: an empty box is named with its row, not saved as 0', 'et-tbody', 'chapter', 'et-un', '', 'btn-et-save', 'et-status', 'Chapter Meeting: type a whole number for Unexcused.');
  await refusedCell('... each number box', 'et-tbody', 'rush', 'et-ex', '', 'btn-et-save', 'et-status', 'Rush Event: type a whole number for Excused.');
  await refusedCell('... letters', 'et-tbody', 'chapter', 'et-free', 'two', 'btn-et-save', 'et-status', 'Chapter Meeting: type a whole number for Free / term.');
  await refusedCell('... a part', 'et-tbody', 'lockin', 'et-att', '-1.5', 'btn-et-save', 'et-status', 'Lock In: type a whole number for Attended.');
  await refusedCell('PD hours: an empty box', 'pk-tbody', 'workshop', 'pk-hours', '', 'btn-pk-save', 'pk-status', 'Workshop: type a number for Hours.');
  await refusedCell('... letters', 'pk-tbody', 'workshop', 'pk-hours', '1 h', 'btn-pk-save', 'pk-status', 'Workshop: type a number for Hours.');
  await refusedCell('... too many, as before', 'pk-tbody', 'workshop', 'pk-hours', '25', 'btn-pk-save', 'pk-status', 'Workshop: hours must be between 0 and 24.');
  db = makeDb(world()); db.put('settings/eventTypes', { car_wash: { label: 'Car wash', order: 60, unexcused: 1 } }); p = await open(db); p.cell('et-tbody', 'chapter', 'et-un').value = '0'; p.cell('pk-tbody', 'workshop', 'pk-hours').value = '0'; await p.click('btn-et-save'); await p.click('btn-pk-save');
  eq('a typed 0 is a number, and a number that was never stored counts as 0', [p.text('et-status'), db.get('settings/eventTypes/chapter/unexcused'), db.get('settings/eventTypes/lockin/attended'), db.get('settings/eventTypes/car_wash/excused'), p.text('pk-status'), db.get('settings/pdKinds/workshop/hours')], ['Saved.', 0, -2, 0, 'Saved. Entries already sent keep their hours.', 0]);
  p = await open(makeDb(world())); p.box('service.internalRequired').value = '0'; p.box('service.externalRequired').value = '0.5'; await p.save('service');
  eq('0 and a part of an hour are numbers', [p.says('service'), p.db.get('settings/policy/service/internalRequired'), p.db.get('settings/policy/service/externalRequired')], ['Saved.', 0, 0.5]);
  p = await open(makeDb(world())); p.box('service.pnmInternal').value = '13'; await p.save('service'); eq('more internal hours than a PNM owes at all: not saved', [p.says('service'), p.db.get('settings/policy/service/pnmInternal')], ['The internal hours of a PNM are more than the PNM hours.', null]);

  // ── Two saves right after each other, and saves that do not work ──
  db = makeDb(world()); p = await open(db); p.box('warningThreshold').value = '6'; p.box('dues.amount').value = '275';
  db.stalled = function (kind) { return kind === 'update'; }; await p.save('standing'); eq('while it is on its way', p.says('standing'), 'Saving…');
  await p.save('dues'); eq('a second save waits for the first: said, not lost', [p.says('dues'), p.why.length, p.box('dues.amount').value], ['Another change is still being saved. Press Save again in a moment.', 1, '275']);
  await p.save('standing'); eq('the same button pressed twice: nothing to say, it is on its way', [p.says('standing'), p.why.length], ['Saving…', 1]);
  db.resume(); await settle(); eq('... and it is saved once', [p.says('standing'), p.why.length, history(db)], ['Saved.', 1, ['policy']]); await p.save('dues');
  eq('then it works, and both are stored', [p.says('dues'), db.get('settings/policy/warningThreshold'), db.get('settings/policy/dues/amount')], ['Saved.', 6, 275]);
  db = makeDb(world()); p = await open(db); p.box('dues.amount').value = '275'; db.fails = function (kind) { return kind === 'update'; }; await p.save('dues');
  eq('refused: the reason, and what is typed stays', [/PERMISSION_DENIED/.test(p.says('dues')), p.box('dues.amount').value, history(db)], [true, '275', []]);
  db.fails = false; await p.save('dues'); eq('... and it can be saved again', [p.says('dues'), db.get('settings/policy/dues/amount')], ['Saved.', 275]);
  db = makeDb(world()); p = await open(db); p.box('dues.amount').value = '275'; db.fails = true; await p.save('dues'); db.fails = false;
  eq('the stored numbers cannot be read: nothing is asked or saved', [p.says('dues'), p.why.length, db.get('settings/policy/dues')], ['The stored numbers could not be read, so nothing was saved. Try again.', 0, null]);
  var sent = false; db.fails = function (kind) { if (kind === 'update') sent = true; return kind === 'once' && sent; }; await p.save('dues'); db.fails = false;
  eq('saved, but not read again: it still says saved', [p.says('dues'), db.get('settings/policy/dues/amount')], ['Saved. The page could not read the numbers again: reload it to see them.', 275]);
  p.box('warningThreshold').value = '6'; await p.save('standing'); eq('... and the next save undoes nothing', [db.get('settings/policy/warningThreshold'), db.get('settings/policy/dues/amount')], [6, 275]);
  db = makeDb(world()); p = await open(db, 'AD', null); p.box('dues.amount').value = '275'; await p.save('dues');
  eq('Cancel at the question: nothing is saved, what is typed stays, and nothing is left saying it is', [p.says('dues'), p.box('dues.amount').value, history(db)], ['', '275', []]);
  await p.save('dues'); eq('... and Save asks again', p.why.length, 2);

  // ── Every number on the page does something ──
  // A box that nothing reads looks like a rule: somebody changes it and wonders why nothing happens.
  var fs = require('fs'), path = require('path'), JS = path.join(__dirname, '..', 'portal', 'js');
  // Only in the scripts that read these numbers at all: elsewhere .member or .amount is something else.
  var code = fs.readdirSync(JS).filter(function (f) { return /\.js$/.test(f) && f !== 'settings.js' && f !== 'help-guides.js'; }).map(function (f) { return fs.readFileSync(path.join(JS, f), 'utf8'); }).filter(function (t) { return /\.policy\b/.test(t); }).join('\n');
  var boxes = p.all('[id]').map(function (e) { return e.getAttribute('id'); }).filter(function (id) { return /^pf-/.test(id); }).map(function (id) { return id.split('-').pop(); });
  eq('every box is read by a page, but for the two fees that say they are for information', [boxes.length > 30, boxes.filter(function (k) { return !new RegExp('\\.' + k + '\\b').test(code); }).sort()], [true, ['initiationFee', 'pinningFee']]);
  stored = world(); stored.settings.policy.pledge = { bidPct: 80 }; db = makeDb(stored); p = await open(db); p.box('pledge.minWeeks').value = '9'; await p.save('pledge');
  eq('a stored number that has no box any more is left alone by a save', [db.get('settings/policy/pledge/minWeeks'), db.get('settings/policy/pledge/bidPct')], [9, 80]);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(2); });
