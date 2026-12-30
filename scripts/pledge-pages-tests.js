/**
 * The pages of a pledge (his Home, the Weekly form) and the Pledge dashboard, on an in-memory database that refuses what the real rules
 * refuse (scripts/lib/rules.js). The officer here is a Pledge Aunt: she holds pledges and nothing else. Every name is invented.
 * Usage: node scripts/pledge-pages-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var OP = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js'), RULES = require('./lib/rules.js'), settle = OP.settle;
var pass = 0, fail = 0;
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });
function eq(name, got, want) { var g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); } }
function ok(name, v) { eq(name, !!v, true); }
var CLS = 'spring_2027_pc', NOW = '2027-02-17T18:00:00';
// The real menus, for Home.
var A = (function () { var N = {}; N.window = N; N.console = console; N.document = { readyState: 'loading', addEventListener: function () {} }; N.firebase = { auth: function () { return {}; }, database: function () { return {}; } }; vm.createContext(N); vm.runInContext(fs.readFileSync(path.join(__dirname, '../portal/js/auth.js'), 'utf8'), N); return N.PortalAuth; })();
var REAL = { NAV: A.NAV, visibleNav: A.visibleNav, chairPages: A.chairPages, execPages: A.execPages, EXEC_PAGES: A.EXEC_PAGES, isOfficer: A.isOfficer, isPledge: A.isPledge, hasPerm: A.hasPerm, canReadMinutes: A.canReadMinutes, canSubmit: A.canSubmit, canLogPd: A.canLogPd };

function person(name, o) { return Object.assign({ name: name, email: name.toLowerCase().replace(/ /g, '.') + '@example.com', rollNumber: '', createdAt: '2027-01-20T12:00:00.000Z' }, o); }
function world() {
  var w = {
    settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-10' } },
    users: {
      AD: person('Ada Admin', { role: 'admin', status: 'active', perms: { admin: true } }), AUNT: person('Indigo Aunt', { role: 'user', status: 'active', positions: { pledge_aunt: true }, perms: { pledges: true } }),
      ST: person('Sam Standards', { role: 'user', status: 'active', perms: { standards: true } }), REG: person('Rory Regent', { role: 'user', status: 'active', positions: { regent: true } }),
      B1: person('Bo Brother', { role: 'user', status: 'active' }), B2: person('Cy Brother', { role: 'user', status: 'active' }), OLD: person('Al Alum', { role: 'user', status: 'alumnus' }),
      P1: person('Pat Pledge', { role: 'pnm', status: 'pnm' }), P2: person('Quinn Pledge', { role: 'pnm', status: 'pnm' }), DONE: person('Nico New', { role: 'user', status: 'active' }), GONE: person('Dana Dropped', { role: 'pnm', status: 'pnm' }),
      W1: person('Wren Waiting', { role: 'pending', requestedStatus: 'pnm' }), W2: person('Xen Waiting', { role: 'pending', requestedStatus: 'pnm' }), W3: person('Val Visitor', { role: 'pending', requestedStatus: 'active' })
    }, directory: {},
    pledgeClasses: {}, pledges: { P1: { classId: CLS, startDate: '2027-02-04' }, P2: { classId: CLS, startDate: '2027-02-04' }, DONE: { classId: CLS, startDate: '2027-02-04' }, GONE: { classId: CLS, startDate: '2027-02-04', depledgedAt: '2027-02-15' } },
    pledgeAttendance: {}, pledgeForms: {}, pledgeWeeks: {},
    ledger: { S27: { P1: { pnmdues_S27: { type: 'charge', item: 'PNM dues', amount: 325, date: '2027-02-04', dueDate: '2027-04-09' }, x: { type: 'payment', chargeId: 'pnmdues_S27', amount: 30, date: '2027-02-07' } }, DONE: { pnmdues_S27: { type: 'charge', item: 'PNM dues', amount: 325, date: '2027-02-04' } } } },
    service: { S27: { P1: { a: { eventName: 'Food bank', hours: 3, date: '2027-02-06', status: 'approved', countsAsEvent: true }, b: { eventName: 'Tutoring', hours: 2, date: '2027-02-12', status: 'pending', countsAsEvent: true } } } }
  };
  Object.keys(w.users).forEach(function (u) { var x = w.users[u]; if (x.role !== 'pending') w.directory[u] = Object.assign({ name: x.name, rollNumber: '', status: x.status, sortOrder: 0 }, x.positions ? { positions: x.positions } : {}); });
  w.pledgeClasses[CLS] = { label: 'Spring 2027 PC', termId: 'S27', startDate: '2027-02-04', targetInitiation: '2027-04-09', time: '7 to 8 PM', place: 'Room 201', note: 'Bring a pen.', updatedAt: 'then',
    meetings: { m0: { title: 'First meeting', date: '2027-02-04', order: 0 }, m1: { title: 'Meeting 1', date: '2027-02-07', order: 1, pay: 30 }, m2: { title: 'Meeting 2', date: '2027-02-21', order: 2, pay: 160, where: '6 PM, Room 5' }, init: { title: 'Initiation', date: '2027-04-09', order: 3, pay: 135 } },
    links: { l0: { label: 'Packet', url: 'https://example.org/packet', order: 0 }, l1: { label: 'No address yet', order: 1 } } };
  w.pledgeAttendance[CLS] = { m0: { P1: { present: true }, P2: { present: true } }, m1: { P1: { present: false }, P2: { present: true } } };
  w.pledgeForms[CLS] = { '2027-02-08': { events: { '2027-02-10_trivia': { title: 'Trivia', date: '2027-02-10' } } }, '2027-02-15': { events: { '2027-02-18_bowling': { title: 'Bowling', date: '2027-02-18' } } } };
  w.pledgeWeeks[CLS] = { P1: { '2027-02-08': { chats: { B1: true, REG: 'exec' }, events: { '2027-02-10_trivia': true }, alumni: 'Old Timer', note: 'I work on Mondays', diet: 'No nuts', sentAt: '2027-02-14T20:00:00.000Z' } } };
  return w;
}
/** A page as one person, with the real rules. o.phone: what the phone keeps. s.no: what the rules refused. s.wrote: the saves. */
async function open(page, uid, w, o) {
  o = o || {};
  var db = makeDb(w || world()), s = { db: db, no: RULES.guard(db, uid), wrote: [], timers: [], phone: o.phone || {} }, judge = db.fails;
  db.fails = function (kind, p, v) { if (kind !== 'once') s.wrote.push([p, v]); return o.off && o.off(kind, p, v) || judge(kind, p, v); };
  var ls = { getItem: function (k) { return Object.prototype.hasOwnProperty.call(s.phone, k) ? s.phone[k] : null; }, setItem: function (k, v) { s.phone[k] = String(v); }, removeItem: function (k) { delete s.phone[k]; } };
  s.p = await OP.open(page, db, uid, { now: o.now || NOW, search: o.search, instead: o.instead, auth: Object.assign({}, o.auth), globals: Object.assign({ localStorage: ls }, o.globals, {
    setTimeout: function (f, ms) { var t = { f: f, ms: ms }; s.timers.push(t); return t; }, clearTimeout: function (t) { s.timers = s.timers.filter(function (x) { return x !== t; }); } }) });
  return s;
}
function box(p, sel, value) { return p.all(sel).filter(function (c) { return c.getAttribute('value') === value; })[0]; }
function tick(p, sel, value, on) { var c = box(p, sel, value); c.checked = on !== false; c.fire('change'); return settle(); }
function type(p, id, v) { p.$(id).value = v; p.$(id).fire('input'); return settle(); }
function pick(p, id, v) { p.$(id).value = v; p.$(id).fire('change'); return settle(); }
function by(p, sel, data) { return p.all(sel).filter(function (e) { return Object.keys(data).every(function (k) { return e.getAttribute('data-' + k) === data[k]; }); })[0]; }
function texts(p, sel) { return p.all(sel).map(function (e) { return e.textContent; }); }

(async function () {
  var s, p, w, x;

  // ── Home of a pledge ──
  function rows(p, id) { return texts(p, '#' + id + ' li'); }
  function homeAs(uid, w, o) { return open('index', uid, w, Object.assign({ auth: REAL, globals: { matchMedia: function () { return { matches: false }; } } }, o)); }
  s = await homeAs('P1'); p = s.p;
  eq('Home: the rules let him read all of it', s.no, []);
  eq('Home: this week, and nothing about a week that was sent; the first week was not', [p.text('week-now'), p.text('week-now-note'), texts(p, '#week-missed a')], ['This week, Feb 15 to 21', 'Not sent yet', ['Feb 1 to 7Not sent yet']]);
  eq('Home: a week that was missed opens itself', p.all('#week-missed a')[0].href, 'pledge-week?week=2027-02-01');
  eq('Home: the next day, its own place and what to bring', p.text('class-next'), 'Meeting 2Sun, Feb 21, 6 PM, Room 5Bring a pen.Can\u2019t come, or coming late? Tell the Marshal as soon as you know.Bring $160.');
  eq('Home: his numbers', rows(p, 'pledge-grid'), ['Coffee chats with brothers2 of 40', 'Coffee chats with exec1 of 1', 'Coffee chats with alumni1 of 3', 'Events1', 'Service hours3 of 12, 2 waiting', 'Internal service hours0 of 4', 'Meetings1 of 2', 'Paid$30 of $325']);
  eq('Home: all the dates, and only links with an address', [rows(p, 'class-dates'), texts(p, '#class-links a')], [['First meetingThu, Feb 4', 'Meeting 1 ($30)Sun, Feb 7', 'Meeting 2 ($160)Sun, Feb 21', 'Initiation ($135)Fri, Apr 9'], ['Packet']]);
  eq('Home: no calendar, no standing of a brother, no votes and excuses', [p.hidden('calendar-card'), p.hidden('stat-grid'), p.hidden('qa-voting'), p.hidden('qa-excuse'), p.hidden('qa-service'), p.text('greeting-term')], [true, true, true, true, false, 'Spring 2027 PC']);
  ok('Home: nothing about the vote on pledges', !/vote|favorable|ballot/i.test(p.text('week-form-card') + p.text('class-next-card') + p.text('greeting-card')));
  s = await homeAs('B1'); eq('Home of a brother: none of it, and the calendar', [s.p.hidden('week-form-card'), s.p.hidden('class-next-card'), s.p.hidden('class-dates-card'), s.p.hidden('pledge-grid'), s.p.hidden('calendar-card')], [true, true, true, true, false]);
  s = await homeAs('GONE'); eq('Home: de-pledged: no class, and nothing of it', [s.no, /not in a pledge class/.test(s.p.text('class-next')), s.p.hidden('class-dates-card'), rows(s.p, 'pledge-grid').length], [[], true, true, 2]);
  eq('Home: nothing written about the semester or the PD project: no empty card', [p.hidden('class-overview-card'), p.hidden('class-project-card')], [true, true]);
  w = world(); w.pledgeClasses[CLS].overview = 'Coffee chats\nPD project <b>'; w.pledgeClasses[CLS].project = '  Pick one topic.  '; w.pledgeAttendance[CLS].m1.P1 = { present: false, excused: true }; w.pledgeAttendance[CLS].m0.P1 = { present: true, late: true }; s = await homeAs('P1', w);
  eq('Home: what the Marshal wrote, as typed, and never as markup', [s.p.hidden('class-overview-card'), s.p.text('class-overview'), s.p.hidden('class-project-card'), s.p.text('class-project')], [false, 'Coffee chats\nPD project <b>', false, 'Pick one topic.']);
  eq('Home: late and excused are said', rows(s.p, 'pledge-grid').filter(function (r) { return /^Meetings/.test(r); }), ['Meetings1 of 2, 1 late, 1 excused']);
  s = await homeAs('P1', null, { now: '2027-01-25T12:00:00' }); eq('Home before the first week: when it starts', [s.p.text('week-now'), s.p.text('week-now-note'), s.p.all('#week-missed a').length], ['Weekly form', 'Starts Mon, Feb 1', 0]);
  s = await homeAs('P1', null, { now: '2027-02-23T12:00:00' }); ok('Home: money that is late', /\$160 was due Sun, Feb 21\./.test(s.p.text('class-next')));
  s = await homeAs('P1', null, { off: function (k, p) { return /^ledger/.test(p); } }); eq('Home: the payments cannot be read: nothing is said about them', [rows(s.p, 'pledge-grid').some(function (r) { return /Paid/.test(r); }), /\$/.test(s.p.text('class-next'))], [false, false]);
  s = await homeAs('P1', null, { off: function (k, p) { return /^pledgeWeeks/.test(p); } }); eq('Home: his answers cannot be read: no number is made up', [s.p.text('stat-status'), s.p.hidden('pledge-grid')], ['Your numbers could not be loaded. Reload the page.', true]);

  w = world(); w.pledgeClasses[CLS].meetings = { m0: { title: 'First meeting', date: '2027-02-04', order: 0 }, m1: { title: 'Meeting 1', order: 1 } }; delete w.pledgeClasses[CLS].targetInitiation; s = await homeAs('P1', w); eq('Home: a date without a day yet', s.p.text('class-next'), 'The next date is not set yet.');
  s = await homeAs('P1', null, { now: '2027-04-12T12:00:00' }); ok('Home: every date is over', /^No more dates\./.test(s.p.text('class-next')));

  // ── Stats and the excuse form, for a pledge ──
  w = world(); w.events = { S27: { c: { title: 'Chapter 3', date: '2027-02-14', type: 'chapter', recorded: true }, v: { title: 'Voting Chapter', date: '2027-02-20', type: 'chapter' }, l: { title: 'Lock In', date: '2027-02-12', type: 'lockin', recorded: true }, q: { title: 'PNM night', date: '2027-02-25', type: 'pledge' } } }; w.myAttendance = { S27: { P1: { l: { present: true } } } };
  function stats(uid) { return open('tracker', uid, JSON.parse(JSON.stringify(w)), { auth: REAL }); }
  s = await stats('P1'); p = s.p; eq('Stats of a pledge: pledge events and what he was marked for; no chapters, no free absences, no excuse', [p.all('#att-tbody tr').map(function (r) { return r.children[0].textContent; }), p.hidden('att-free'), p.$('link-excuse').parentNode.classList.contains('hidden'), p.$('link-service').parentNode.classList.contains('hidden')], [['Lock In', 'PNM night'], true, true, false]);
  s = await stats('B1'); p = s.p; eq('Stats of a brother: all of it', [p.all('#att-tbody tr').length, p.hidden('att-free'), p.$('link-excuse').parentNode.classList.contains('hidden')], [4, false, false]);
  s = await open('excuse', 'P1', null, { auth: REAL }); eq('Excuse form: not for a pledge', [s.p.text('page-status'), s.p.hidden('page-body')], ['The excuse form is for brothers. Talk to the Marshal, the Pledge Aunt or the Pledge Uncle.', true]);

  // ── Waiting for approval ──
  function waiting(uid, o) { return open('pending', uid, null, Object.assign({ auth: { revealPage: function () {}, signOut: function () { return Promise.resolve(); } } }, o)); }
  s = await waiting('W1'); eq('Waiting: a pledge who signed up', [s.p.text('asked-for'), /lets you in/.test(s.p.text('wait-text')), s.p.went], ['You asked to join as a pledge (PNM).', true, []]);
  s = await waiting('NOBODY'); eq('Waiting: signed in with Google but never signed up: to the sign-up form', s.p.went, ['login']);
  s = await waiting('NOBODY', { off: function (k, at) { return at === 'users/NOBODY'; } }); eq('Waiting: a record that cannot be read is not a missing one', s.p.went, []);

  // ── The weekly form ──
  s = await open('pledge-week', 'P1'); p = s.p;
  eq('Form: read under the rules', [s.no, p.text('page-status'), p.hidden('page-body')], [[], '', false]);
  eq('Form: opens this week; the others can be picked', [p.$('pw-week').value, texts(p, '#pw-week option')], ['2027-02-15', ['Feb 15 to 21, this week', 'Feb 8 to 14 (sent)', 'Feb 1 to 7']]);
  eq('Form: exec first, whom he met already last; no pledges, no alumni, nobody waiting', texts(p, '#pw-people .pick-main'), ['Ada Admin', 'Cy Brother', 'Indigo Aunt', 'Nico New', 'Sam Standards', 'Bo BrotherMet before', 'Rory RegentExec, Met before']);
  eq('Form: the events of that week, and his food answer is there', [texts(p, '#pw-events li'), p.$('pw-diet').value], [['BowlingThu, Feb 18'], 'No nuts']);
  await type(p, 'pw-search', 'cy'); eq('Form: finding a brother', p.all('#pw-people li').filter(function (l) { return !l.classList.contains('hidden'); }).length, 1);
  await tick(p, '.pw-chat', 'REG'); await tick(p, '.pw-chat', 'B2'); await tick(p, '.pw-event', '2027-02-18_bowling'); await type(p, 'pw-alumni', 'Jo Old\nKim Older'); await type(p, 'pw-other', 'Game night'); await type(p, 'pw-note', 'All good');
  eq('Form: kept on the phone while it is not sent, and the count', [Object.keys(s.phone), p.text('pw-count')], [['pledge_week_P1_' + CLS + '_2027-02-15'], '2']);
  x = s.phone; s = await open('pledge-week', 'P1', null, { phone: Object.assign({}, x) }); p = s.p;
  eq('Form: opened again, what was filled in is back', [box(p, '.pw-chat', 'B2').checked, p.$('pw-note').value, p.text('pw-state')], [true, 'All good', 'You have changes here that are not sent yet.']);
  await p.click('btn-send'); x = s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15'); x.sentAt = typeof x.sentAt;
  eq('Form: sent, and the rules take it', [s.no, p.text('pw-status'), x, Object.keys(s.phone)], [[], 'Sent.', { chats: { REG: 'exec', B2: true }, events: { '2027-02-18_bowling': true }, alumni: 'Jo Old\nKim Older', other: 'Game night', note: 'All good', diet: 'No nuts', sentAt: 'string' }, []]);
  await tick(p, '.pw-chat', 'B2', false); await type(p, 'pw-diet', ''); await p.click('btn-send');
  eq('Form: sent again with a chat less; food that was emptied is None', [p.text('btn-send'), s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/chats'), s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/diet')], ['Send again', { REG: 'exec' }, 'None']);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-01' }); eq('Form: the link to a week that was missed', s.p.$('pw-week').value, '2027-02-01');
  await s.p.click('btn-send'); eq('Form: an empty week can be sent', [s.no, s.p.text('pw-status')], [[], 'Sent.']);
  // Closed by an officer.
  w = world(); w.pledgeForms[CLS]['2027-02-08'].closed = true; s = await open('pledge-week', 'P1', w, { search: '?week=2027-02-08' }); eq('Form: a closed week is not offered', [s.p.$('pw-week').value, s.p.all('#pw-week option').length], ['2027-02-15', 2]);
  s = await open('pledge-week', 'P1'); await tick(s.p, '.pw-chat', 'B2'); s.db.put('pledgeForms/' + CLS + '/2027-02-15/closed', true); await s.p.click('btn-send');
  eq('Form: closed while he fills it in: it says so, nothing is stored, and it stays on the phone', [/^This week is closed/.test(s.p.text('pw-status')), s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15'), Object.keys(s.phone).length, !!s.p.$('btn-send').disabled], [true, null, 1, false]);
  // No connection.
  s = await open('pledge-week', 'P1'); await tick(s.p, '.pw-chat', 'B2'); s.db.stalled = function (k) { return k !== 'once'; }; await s.p.click('btn-send'); await s.p.click('btn-send');
  x = s.timers.filter(function (t) { return t.ms === 10000; }); eq('Form: pressed twice, sent once', x.length, 1); x[0].f(); ok('Form: no answer yet: it says so', /^Not sent yet/.test(s.p.text('pw-status')));
  await tick(s.p, '.pw-chat', 'AD'); s.db.resume(); await settle();
  eq('Form: it goes out later; what was ticked meanwhile is not sent and not lost, and he is told', [s.p.text('pw-status'), s.p.text('btn-send'), s.p.text('pw-state'), Object.keys(s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/chats')), JSON.parse(s.phone[Object.keys(s.phone)[0]]).chats], ['Sent. What you changed since is not sent yet: press Send again.', 'Send again', 'You have changes here that are not sent yet.', ['B2'], { AD: true }]);
  await s.p.click('btn-send'); eq('Form: ... and the next press sends that too', [s.p.text('pw-status'), Object.keys(s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/chats')).sort(), Object.keys(s.phone)], ['Sent.', ['AD', 'B2'], []]);
  // Two phones, or a draft from before.
  var W8 = 'pledgeWeeks/' + CLS + '/P1/2027-02-08', KEY8 = 'pledge_week_P1_' + CLS + '_2027-02-08', LATER = '2027-02-16T10:00:00.000Z';
  function elsewhere(s, o) { s.db.put(W8, Object.assign({}, world().pledgeWeeks[CLS].P1['2027-02-08'], { sentAt: LATER }, o)); }
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); p = s.p; await tick(p, '.pw-chat', 'AD'); await tick(p, '.pw-chat', 'REG', false); await type(p, 'pw-note', 'From this phone');
  elsewhere(s, { chats: { B1: true, REG: 'exec', B2: true }, alumni: 'Old Timer\nNew Name', note: 'From the other phone' }); await p.click('btn-send');
  eq('Form: sent from another phone meanwhile: nothing is written over, both are shown', [p.text('pw-status'), s.db.get(W8 + '/note'), ['AD', 'B1', 'B2', 'REG'].map(function (u) { return box(p, '.pw-chat', u).checked; }), p.$('pw-alumni').value, p.$('pw-note').value],
    ['This week was also sent from another phone or tab. Both are shown now. Check and send.', 'From the other phone', [true, true, true, false], 'Old Timer\nNew Name', 'From the other phone\nFrom this phone']);
  await p.click('btn-send'); x = s.db.get(W8); eq('Form: ... and the next press sends both', [p.text('pw-status'), Object.keys(x.chats).sort(), x.alumni, x.note, Object.keys(s.phone)], ['Sent.', ['AD', 'B1', 'B2'], 'Old Timer\nNew Name', 'From the other phone\nFrom this phone', []]);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); await tick(s.p, '.pw-chat', 'AD'); x = s.phone;
  w = world(); w.pledgeWeeks[CLS].P1['2027-02-08'] = { chats: { B2: true }, events: { '2027-02-10_trivia': true }, note: 'Newer', diet: 'No fish', sentAt: LATER };
  s = await open('pledge-week', 'P1', w, { search: '?week=2027-02-08', phone: x }); p = s.p;
  eq('Form: an old draft on this phone goes on top of what was sent since', [['AD', 'B1', 'B2', 'REG'].map(function (u) { return box(p, '.pw-chat', u).checked; }), p.$('pw-note').value, p.$('pw-diet').value, p.text('pw-state')], [[true, false, true, false], 'Newer', 'No fish', 'You have changes here that are not sent yet.']);
  await tick(p, '.pw-chat', 'AD', false); eq('Form: a change that was taken back is no draft', Object.keys(s.phone), []);
  // Food: the answer that was sent last, unless he types here.
  s = await open('pledge-week', 'P1'); await tick(s.p, '.pw-chat', 'AD'); x = s.phone; w = world(); w.pledgeWeeks[CLS].P1['2027-02-08'].diet = 'No nuts, no fish';
  s = await open('pledge-week', 'P1', w, { phone: Object.assign({}, x) }); await s.p.click('btn-send'); eq('Form: food: a draft from before it was changed does not bring the old answer back', s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/diet'), 'No nuts, no fish');
  w = world(); delete w.pledgeWeeks[CLS].P1['2027-02-08'].diet; s = await open('pledge-week', 'P1', w); await tick(s.p, '.pw-chat', 'AD'); x = s.phone;
  s = await open('pledge-week', 'P1', null, { phone: Object.assign({}, x) }); await s.p.click('btn-send'); eq('Form: food: a draft from before there was an answer does not make it None', s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/diet'), 'No nuts');
  var W15 = 'pledgeWeeks/' + CLS + '/P1/2027-02-15', FISH = 'No nuts, shellfish allergy';
  s = await open('pledge-week', 'P1'); p = s.p; elsewhere(s, { diet: FISH }); await tick(p, '.pw-chat', 'AD'); await p.click('btn-send'); eq('Form: food: changed with another week on another phone: this page does not bring the old answer back', [p.text('pw-status'), s.db.get(W15 + '/diet'), p.$('pw-diet').value], ['Sent.', FISH, FISH]);
  s = await open('pledge-week', 'P1'); p = s.p; elsewhere(s, { diet: FISH }); await type(p, 'pw-diet', 'Vegetarian'); await p.click('btn-send'); eq('Form: food: changed on both: both', s.db.get(W15 + '/diet'), FISH + ', Vegetarian');
  // The page is closed right after Send, or the connection drops: it had arrived.
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'B2'); await type(p, 'pw-note', 'Busy on Mondays '); await type(p, 'pw-diet', 'No nuts, no fish '); x = Object.assign({}, s.phone); await p.click('btn-send'); w = s.db.get('');
  s = await open('pledge-week', 'P1', w, { phone: x }); eq('Form: closed before the answer came: nothing is doubled, and the draft is gone', [s.p.$('pw-note').value.trim(), s.p.$('pw-diet').value.trim(), /^Sent/.test(s.p.text('pw-state')), Object.keys(s.phone)], ['Busy on Mondays', 'No nuts, no fish', true, []]);
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'B2'); await type(p, 'pw-note', 'One'); s.db.loseAnswer = function (k) { return k === 'transaction'; }; await p.click('btn-send'); x = p.text('pw-status'); await type(p, 'pw-note', 'One and two'); await p.click('btn-send');
  eq('Form: the connection drops before the answer: he is told, and the next press does not take it for another phone', [/^The connection dropped/.test(x), p.text('pw-status'), s.db.get(W15 + '/note'), Object.keys(s.db.get(W15 + '/chats'))], [true, 'Sent.', 'One and two', ['B2']]);
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'AD'); s.db.stalled = function (k) { return k === 'transaction'; }; await p.click('btn-send'); s.db.put(W15, { chats: { B1: true }, note: 'Laptop', sentAt: LATER }); s.db.resume(); await settle();
  eq('Form: sent from a laptop between the read and the save: not written over', [/^This week was also sent/.test(p.text('pw-status')), Object.keys(s.db.get(W15 + '/chats')), box(p, '.pw-chat', 'B1').checked, box(p, '.pw-chat', 'AD').checked, p.$('pw-note').value], [true, ['B1'], true, true, 'Laptop']);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08', globals: { localStorage: { getItem: function () { throw new Error('private'); }, setItem: function () { throw new Error('private'); }, removeItem: function () { throw new Error('private'); } } } }); p = s.p; await tick(p, '.pw-chat', 'AD'); elsewhere(s, {}); await p.click('btn-send'); eq('Form: ... also on a phone that keeps nothing', [/^This week was also sent/.test(p.text('pw-status')), box(p, '.pw-chat', 'AD').checked], [true, true]);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); p = s.p; await tick(p, '.pw-chat', 'AD'); await pick(p, 'pw-week', '2027-02-01'); await tick(p, '.pw-chat', 'AD'); await pick(p, 'pw-week', '2027-02-15'); eq('Form: weeks with something that was never sent say so', texts(p, '#pw-week option'), ['Feb 15 to 21, this week', 'Feb 8 to 14 (changes not sent)', 'Feb 1 to 7 (filled in, not sent)']);
  // Two answers in one box: whole names, nothing cut off.
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); p = s.p; elsewhere(s, { alumni: 'Dana Smithson', other: 'Bowling night 2\nPicnic', diet: 'fish' }); await type(p, 'pw-alumni', 'Dana Smith'); await type(p, 'pw-other', 'picnic\nBowling night'); await type(p, 'pw-diet', 'shellfish'); await p.click('btn-send'); await p.click('btn-send');
  eq('Form: a name that is part of a longer one is its own', [p.text('pw-status'), s.db.get(W8 + '/alumni'), s.db.get(W8 + '/other'), s.db.get(W8 + '/diet')], ['Sent.', 'Dana Smithson\nDana Smith', 'Bowling night 2\nPicnic\nBowling night', 'fish, shellfish']);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); p = s.p; elsewhere(s, { note: new Array(1301).join('a') }); await type(p, 'pw-note', new Array(1301).join('b')); await p.click('btn-send'); x = s.wrote.length; await p.click('btn-send');
  eq('Form: both together are too long: nothing is cut or sent, and it says which box', [p.text('pw-status'), p.$('pw-note').value.length, s.wrote.length - x, !!p.$('btn-send').disabled], ['Anything we should know is too long. Make it shorter and send again.', 2601, 0, false]);
  await type(p, 'pw-note', 'Short'); await p.click('btn-send'); eq('Form: ... shorter: sent', [p.text('pw-status'), s.db.get(W8 + '/note')], ['Sent.', 'Short']);
  s = await open('pledge-week', 'P1'); p = s.p; elsewhere(s, { diet: new Array(251).join('x') }); await type(p, 'pw-diet', new Array(101).join('y')); await p.click('btn-send'); eq('Form: ... also when the food answer came with another week', [p.text('pw-status'), p.$('pw-diet').value.length, s.db.get(W15)], ['Dietary restrictions is too long. Make it shorter and send again.', 352, null]);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-08' }); p = s.p; x = Object.keys(s.db.get(W8 + '/chats')); s.db.stalled = function (k) { return k === 'transaction'; }; await tick(p, '.pw-chat', 'AD'); await p.click('btn-send'); await tick(p, '.pw-chat', x[0], false); await tick(p, '.pw-chat', x[0]); s.db.resume(); await settle(); eq('Form: unticked and ticked again while it was sent: nothing is left to send', p.text('pw-status'), 'Sent.');
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'AD'); s.db.loseAnswer = function (k) { return k === 'transaction'; }; await p.click('btn-send'); elsewhere(s, { diet: FISH, sentAt: '2099-01-01T00:00:00.000Z' }); await p.click('btn-send');
  eq('Form: food changed on another phone after the connection dropped here: the new answer stays', [p.text('pw-status'), s.db.get(W15 + '/diet')], ['Sent.', FISH]);
  w = world(); Object.keys(w.pledgeWeeks[CLS].P1).forEach(function (k) { delete w.pledgeWeeks[CLS].P1[k].diet; }); s = await open('pledge-week', 'P1', w); p = s.p; await tick(p, '.pw-chat', 'AD'); await type(p, 'pw-diet', 'None'); x = Object.assign({}, s.phone); await p.click('btn-send'); s = await open('pledge-week', 'P1', s.db.get(''), { phone: x });
  eq('Form: None is no answer, so nothing is left to send after the page was closed', [/^Sent/.test(s.p.text('pw-state')), Object.keys(s.phone)], [true, []]);
  // Open over Sunday night.
  var WEEK = 5 * 86400000; function back(s) { s.p.keys.visibilitychange(); return settle(); }
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'AD'); s.db.put('pledgeForms/' + CLS + '/2027-02-22', { events: { '2027-02-23_bingo': { title: 'Bingo', date: '2027-02-23' } } }); p.later(WEEK); await back(s);
  eq('Form: back on Monday with something not sent: he is told, and the week stays', [p.$('pw-week').value, texts(p, '#pw-week option')[0], p.text('pw-status'), box(p, '.pw-chat', 'AD').checked], ['2027-02-15', 'Feb 22 to 28, this week', 'A new week has started. These answers are for Feb 15 to 21.', true]);
  await tick(p, '.pw-chat', 'B2'); await back(s); x = s.wrote.length; await p.click('btn-send'); eq('Form: ... and Send asks once more, also after another tick', [p.text('pw-status'), s.wrote.length - x], ['A new week has started. These answers are for Feb 15 to 21. Press again to send them.', 0]);
  await tick(p, '.pw-chat', 'B2', false); await p.click('btn-send'); await pick(p, 'pw-week', '2027-02-22'); eq('Form: ... sent for the week it says, and the new one has its events', [Object.keys(s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/chats')), s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-22'), texts(p, '#pw-events li')], [['AD'], null, ['BingoTue, Feb 23']]);
  s = await open('pledge-week', 'P1'); s.p.later(WEEK); await back(s); eq('Form: back on Monday, nothing waiting: the new week is open', [s.p.$('pw-week').value, s.p.text('pw-status')], ['2027-02-22', '']);
  s = await open('pledge-week', 'P1', null, { search: '?week=2027-02-01' }); s.p.later(WEEK); await back(s); eq('Form: ... but a week he picked himself stays', [s.p.$('pw-week').value, s.p.all('#pw-week option').length], ['2027-02-01', 4]);
  s = await open('pledge-week', 'P1'); p = s.p; await tick(p, '.pw-chat', 'AD'); p.later(WEEK); await p.click('btn-send'); x = [p.text('pw-status'), s.wrote.length]; await p.click('btn-send');
  eq('Form: the first press on Monday says which week it is for, the next one sends', [x, p.text('pw-status'), Object.keys(s.db.get('pledgeWeeks/' + CLS + '/P1/2027-02-15/chats'))], [['A new week has started. These answers are for Feb 15 to 21. Press again to send them.', 0], 'Sent.', ['AD']]);
  s = await open('pledge-week', 'B1'); eq('Form: not for a brother', [/^The weekly form is for pledges/.test(s.p.text('page-status')), s.p.hidden('page-body')], [true, true]);
  s = await open('pledge-week', 'GONE'); eq('Form: not for somebody who was de-pledged', [/not in a pledge class/.test(s.p.text('page-status')), s.p.hidden('page-body')], [true, true]);
  s = await open('pledge-week', 'P1', null, { now: '2027-01-25T12:00:00' }); eq('Form: before the first week', s.p.text('page-status'), 'The first weekly form opens on Mon, Feb 1.');
  eq('Form: every box holds no more than the rules take', ['pw-alumni', 'pw-other', 'pw-note', 'pw-diet'].map(function (id) { return Number(s.p.$(id).getAttribute('maxlength')); }), [1000, 1000, 2000, 300]);

  // ── The dashboard, as the Pledge Aunt ──
  s = await open('marshal', 'AUNT'); p = s.p;
  eq('Dashboard: everything is read with pledges alone', s.no, []);
  function row(p, uid) { var r = p.all('#rd-tbody .pl-row').filter(function (t) { return by({ all: function () { return t.querySelectorAll('.pl-open'); } }, '', { uid: uid }); })[0]; return r && r.children.slice(0, 9).map(function (c) { return c.textContent; }); }
  eq('Dashboard: a pledge\'s numbers are the ones on his Home', row(p, 'P1'), ['Pat PledgeFood: No nuts', '2/40', '1/1', '1/3', '1', '3/120/4 internal', '1/2', '$30/$325', 'Not yet']);
  eq('Dashboard: somebody who is Active already: no payment, and the page works; de-pledged: not on it', [row(p, 'DONE')[7], row(p, 'GONE'), p.all('.pl-row').length], ['\u2014', undefined, 3]);
  await p.click(by(p, '.pl-open', { uid: 'P1' })); x = p.text('pl-P1');
  ok('Dashboard: opened: each week with who, what and when', /Feb 8 to 14Sent Sun, Feb 14Brothers: Bo Brother, Rory RegentAlumni: Old TimerEvents: TriviaWrote: I work on Mondays/.test(x) && /Feb 15 to 21Not sent/.test(x));
  x = by(p, '.exam', { uid: 'P1', e: 'nationalExam' }); x.checked = true; x.fire('change'); await settle(); eq('Dashboard: an exam is saved, and the row stays open', [s.no, s.db.get('pledges/P1/nationalExam/passed'), p.$('pl-P1').classList.contains('hidden')], [[], true, false]);
  await p.click(by(p, '.act', { uid: 'P2', a: 'initiate' })); x = [s.db.get('pledges/P2/initiatedAt'), /initiated/.test(row(p, 'P2')[0]), !!by(p, '.act', { uid: 'P2', a: 'initiate' }), p.asked.length];
  await p.click(by(p, '.act', { uid: 'P2', a: 'undo' })); eq('Dashboard: initiated by mistake: marked, taken back after a question, and it can be pressed again', [x, s.no, s.db.get('pledges/P2/initiatedAt'), s.db.get('pledges/P2/classId'), row(p, 'P2')[0], by(p, '.act', { uid: 'P2', a: 'initiate' }).textContent, p.asked.slice(-1)[0]],
    [['2027-02-17', true, false, 1], [], null, CLS, 'Quinn Pledge', 'Initiated', 'Take back that Quinn Pledge was initiated? Their status on User management stays as it is.']);
  await p.click(by(p, '.act', { uid: 'P2', a: 'depledge' })); eq('Dashboard: de-pledged: gone from the class', [s.no, s.db.get('pledges/P2/depledgedAt'), row(p, 'P2')], [[], '2027-02-17', undefined]);

  // The weekly form tab.
  s = await open('marshal', 'AUNT'); p = s.p;
  eq('Form tab: this week, open, who has not sent it', [p.$('pf-week').value, /^Open/.test(p.text('pf-state')), p.text('pf-sent')], ['2027-02-15', true, '0 of 3 sent. Not yet: Nico New, Pat Pledge, Quinn Pledge.']);
  await p.click('btn-pf-toggle'); eq('Form tab: closed', [s.no, s.db.get('pledgeForms/' + CLS + '/2027-02-15/closed'), p.text('btn-pf-toggle'), p.text('pf-status')], [[], true, 'Open again', 'Closed.']);
  await p.click('btn-pf-toggle'); eq('Form tab: and open again, its events are still there', [s.no, s.db.get('pledgeForms/' + CLS + '/2027-02-15/closed'), Object.keys(s.db.get('pledgeForms/' + CLS + '/2027-02-15/events')), p.text('pf-status')], [[], null, ['2027-02-18_bowling'], 'Open again.']);
  await pick(p, 'pf-week', '2027-02-08'); eq('Form tab: another week: what they wrote', [p.text('pf-sent'), p.text('pf-notes')], ['1 of 3 sent. Not yet: Nico New, Quinn Pledge.', 'Pat PledgeI work on Mondays']);
  await pick(p, 'pf-week', '2027-02-22'); eq('Form tab: a week to come has no button', [p.text('pf-state'), p.$('btn-pf-toggle').classList.contains('hidden'), p.text('pf-sent')], ['Opens by itself on Mon, Feb 22.', true, '']);
  await type(p, 'pf-title', 'Movie night'); await type(p, 'pf-date', '2027-02-26'); await p.click('btn-pf-add'); eq('Form tab: an event is added to its week, also before it opens', [s.no, s.db.get('pledgeForms/' + CLS + '/2027-02-22/events')], [[], { '2027-02-26_movie_night': { title: 'Movie night', date: '2027-02-26' } }]);
  await type(p, 'pf-title', 'Rush'); await type(p, 'pf-date', '2027-05-26'); x = s.wrote.length; await p.click('btn-pf-add'); eq('Form tab: a day outside the weeks', [p.text('pf-cal-status'), s.wrote.length - x], ['That day is in none of the weeks of this class.', 0]);
  await pick(p, 'pf-week', '2027-02-08'); await p.click(by(p, '.pf-drop', { k: '2027-02-10_trivia' })); eq('Form tab: removing an event somebody ticked asks first', [/^1 pledge has ticked it/.test(p.asked.slice(-1)[0]), Object.keys(s.db.get('pledgeForms/' + CLS + '/2027-02-08/events') || {})], [true, []]);
  // From the chapter calendar.
  function ics(list) { return ['BEGIN:VCALENDAR'].concat(list.map(function (e, i) { return 'BEGIN:VEVENT\r\nUID:' + i + '@x\r\nDTSTART:' + e[1] + '\r\nSUMMARY:' + e[0] + '\r\nEND:VEVENT'; }), 'END:VCALENDAR').join('\r\n'); }
  var mail = { RegentMail: { readCalendar: function () { return Promise.resolve({ ics: ics([['Pickleball', '20270220T230000Z'], ['Exec meeting', '20270220T200000Z'], ['Bowling', '20270219T000000Z']]) }); } } };
  s = await open('marshal', 'AUNT', null, { instead: { 'regent-mail': mail } }); p = s.p; await p.click('btn-pf-cal');
  eq('Calendar: what is for everybody and not on the list yet', texts(p, '#pf-cal-list .pick-main'), ['PickleballSat, Feb 20']);
  await p.click('btn-pf-cal-save'); eq('Calendar: saved', [s.no, texts(p, '#pf-events .bro-name'), p.text('pf-cal-status')], [[], ['Bowling Thu, Feb 18', 'Pickleball Sat, Feb 20'], '1 event added.']);

  // The roll.
  s = await open('marshal', 'AUNT'); p = s.p; function mk(uid, v) { return p.click(by(p, '.mk', { uid: uid, v: v })); }
  eq('Roll: the last meeting that has been', p.$('ma-meeting').value, 'm1');
  w = world(); w.pledgeClasses[CLS].meetings.m2.date = '2027-02-17'; x = await open('marshal', 'AUNT', w); eq('Roll: today\'s meeting', x.p.$('ma-meeting').value, 'm2');
  s.db.put('pledgeAttendance/' + CLS + '/m1/P2', { present: false, markedBy: 'AD' }); eq('Roll: four marks for each pledge, everybody starts as Unexcused', [p.all('.mk').filter(function (b) { return b.getAttribute('data-uid') === 'P2'; }).map(function (b) { return b.textContent; }), p.all('.mk').filter(function (b) { return b.getAttribute('data-uid') === 'DONE' && b.getAttribute('aria-pressed') === 'true'; }).map(function (b) { return b.textContent; })], [['Present', 'Late', 'Excused', 'Unexcused'], ['Unexcused']]);
  await mk('P1', 'present'); await p.click('btn-ma-save');
  eq('Roll: only what was marked here is written, Unexcused for whoever has no mark; what another phone saved stays', [s.no, s.db.get('pledgeAttendance/' + CLS + '/m1/P1/present'), s.db.get('pledgeAttendance/' + CLS + '/m1/P2'), s.db.get('pledgeAttendance/' + CLS + '/m1/DONE/present')], [[], true, { present: false, markedBy: 'AD' }, false]);

  // ── Set up: letting them in ──
  s = await open('marshal', 'AUNT'); p = s.p;
  eq('Set up: who asked for Pledge, then who is in no class; nobody who asked for something else', [texts(p, '#su-list .pick-main'), p.text('su-waiting'), p.text('su-class')], [['Wren Waitingwren.waiting@example.com', 'Xen Waitingxen.waiting@example.com', 'Dana DroppedDe-pledged Feb 15, dana.dropped@example.com'], '2', 'They go into Spring 2027 PC. Tick only people you know.']);
  await p.click('btn-su-in'); eq('Set up: nobody ticked', [p.text('su-status'), s.wrote.length], ['Tick who you let in.', 0]);
  await tick(p, '.su-cb', 'W1'); await tick(p, '.su-cb', 'GONE'); await p.click('btn-su-in');
  eq('Set up: let in, under the rules', [s.no, p.text('su-status')], [[], '2 pledges are in the class.']);
  eq('Set up: a pledge now, in the list of members and in the class', [['role', 'status', 'requestedStatus'].map(function (k) { return s.db.get('users/W1/' + k); }), s.db.get('directory/W1/status'), s.db.get('pledges/W1/classId'), s.db.get('pledges/W1/startDate')], [['pnm', 'pnm', null], 'pnm', CLS, '2027-02-04']);
  eq('Set up: back in the class', [s.db.get('pledges/GONE/depledgedAt'), s.db.get('pledges/GONE/classId'), row(p, 'GONE') && row(p, 'GONE')[0]], [null, CLS, 'Dana Dropped']);
  eq('Set up: the first meeting is over, so nobody is marked', s.db.get('pledgeAttendance/' + CLS + '/m0/W1'), null);
  s = await open('marshal', 'AUNT', null, { now: '2027-02-04T19:00:00' }); p = s.p; await p.click('btn-su-all'); await p.click('btn-su-in'); eq('Set up: at the first meeting they are present at once', [s.no, s.db.get('pledgeAttendance/' + CLS + '/m0/W1/present'), s.db.get('pledgeAttendance/' + CLS + '/m0/W2/present'), s.db.get('pledges/GONE/depledgedAt'), texts(p, '#su-list .pick-main').length, p.$('btn-su-all').classList.contains('hidden')], [[], true, true, '2027-02-15', 1, true]);
  await tick(p, '.su-cb', 'GONE'); await p.click('btn-su-in'); eq('Set up: ... all but whoever was de-pledged, who has to be ticked', [s.db.get('pledges/GONE/depledgedAt'), p.$('su-list').textContent], [null, 'Nobody is waiting.']);
  s = await open('marshal', 'AUNT', null, { off: function (k, at, v) { return k === 'update' && !!v && Object.keys(v).some(function (q) { return /^users\/W1/.test(q); }); } }); p = s.p; await tick(p, '.su-cb', 'W1'); await tick(p, '.su-cb', 'W2'); await p.click('btn-su-in');
  eq('Set up: one is refused, the next one still goes in', [/^1 let in\. Not saved: Wren Waiting\./.test(p.text('su-status')), s.db.get('users/W1/status'), s.db.get('users/W2/status')], [true, null, 'pnm']);
  s = await open('marshal', 'AUNT'); p = s.p; await tick(p, '.su-cb', 'W1'); s.db.put('users/W1/role', 'pnm'); s.db.put('users/W1/status', 'pnm'); s.db.put('directory/W1', { name: 'Wren Waiting', status: 'pnm', rollNumber: '', sortOrder: 0 }); await p.click('btn-su-in');
  eq('Set up: let in by somebody else a moment ago: the class is still added', [p.text('su-status'), s.db.get('pledges/W1/classId')], ['1 pledge is in the class.', CLS]);
  // Two officers at the same meeting.
  s = await open('marshal', 'AUNT'); p = s.p; await tick(p, '.su-cb', 'W1'); await tick(p, '.su-cb', 'GONE'); s.db.put('users/W1/role', 'pnm'); s.db.put('users/W1/status', 'pnm'); s.db.put('pledges/W1', { classId: CLS, startDate: '2027-02-04', nationalExam: { passed: true } }); s.db.put('users/GONE/status', 'active'); s.db.put('users/GONE/role', 'user'); x = s.wrote.length; await p.click('btn-su-in');
  eq('Set up: in the class already: nothing is written over; a brother by now: not put into a class', [p.text('su-status'), s.db.get('pledges/W1/nationalExam/passed'), s.db.get('pledges/GONE/depledgedAt'), s.wrote.length - x], ['1 let in. Not saved: Dana Dropped. Try again, or ask an admin to approve them on User management.', true, '2027-02-15', 0]);
  s = await open('marshal', 'AUNT'); p = s.p; await p.click('btn-su-all'); s.db.stalled = function (k) { return k === 'update'; }; await p.click('btn-su-in'); ['W1', 'W2'].forEach(function (u) { s.db.put('users/' + u + '/role', 'pnm'); s.db.put('users/' + u + '/status', 'pnm'); }); s.db.put('directory/W1', { name: 'Wren Waiting', status: 'pnm', rollNumber: '', sortOrder: 0 }); s.db.put('pledges/W1', { classId: CLS, startDate: '2027-02-04' }); s.db.resume(); await settle();
  eq('Set up: the other officer saves between the read and the save: they are in the class, and nobody is reported as not saved', [p.text('su-status'), s.db.get('pledges/W1/classId'), s.db.get('pledges/W2/classId')], ['2 pledges are in the class.', CLS, CLS]);
  w = world(); w.pledges.W1 = { classId: 'fall_2026_pc', depledgedAt: '2026-10-01' }; s = await open('marshal', 'AUNT', w); eq('Set up: a sign-up of somebody who dropped out before says so, because Tick all leaves them out', /^Wren WaitingDe-pledged Oct 1/.test(texts(s.p, '#su-list .pick-main')[0]), true);
  w = world(); x = w.pledgeClasses; w.pledgeClasses = {}; w.pledges = {}; s = await open('marshal', 'AUNT', w); p = s.p; w = p.text('su-class'); s.db.put('pledgeClasses', x); s.db.put('pledges/P1', { classId: CLS, startDate: '2027-02-04' }); await p.click('btn-su-again');
  eq('Set up: the class was made on another phone since: it is there now, and nobody in it is on the list', [w, p.text('su-class'), p.text('pc-title'), /Pat/.test(p.$('su-list').textContent), !!p.$('btn-su-in').disabled], ['Make this semester\u2019s class first, below.', 'They go into Spring 2027 PC. Tick only people you know.', 'The class', false, false]);
  // Last semester's class is there, as it is every time but the first.
  var OLD = { label: 'Fall 2026 PC', termId: 'F26', startDate: '2026-09-10', targetInitiation: '2026-11-20', meetings: { m1: { title: 'Meeting 1', date: '2026-09-13', order: 1 } } };
  function onlyOld() { var o = world(); o.pledgeClasses = { fall_2026_pc: OLD }; o.pledges = {}; return o; }
  s = await open('marshal', 'AUNT', onlyOld()); p = s.p; x = p.text('su-class'); s.db.put('pledgeClasses/' + CLS, world().pledgeClasses[CLS]); await p.click('btn-su-again');
  eq('Set up: ... with last semester\'s class on the page: it changes to the new one', [x, p.$('pc-select').value, p.text('su-class'), p.text('pc-title'), !!p.$('btn-su-in').disabled], ['Make this semester\u2019s class first, below.', CLS, 'They go into Spring 2027 PC. Tick only people you know.', 'The class', false]);
  s = await open('marshal', 'AUNT', onlyOld()); p = s.p; await p.click('btn-pc-new'); await type(p, 'pc-place', 'Room 5'); s.db.put('pledgeClasses/' + CLS, world().pledgeClasses[CLS]); await p.click('btn-su-again'); x = [p.$('pc-select').value, p.text('su-class'), p.$('pc-place').value]; await p.click('btn-pc-save');
  eq('Set up: ... but not under somebody who is typing one: it says where the class is, and no second one is made', [x, p.text('pc-status'), Object.keys(s.db.get('pledgeClasses')).sort()], [['fall_2026_pc', 'Pick Spring 2027 PC at the top first.', 'Room 5'], 'Spring 2027 PC is already there. Pick it at the top.', ['fall_2026_pc', CLS]]);
  s = await open('marshal', 'AUNT'); p = s.p; s.db.put('users/W4', { name: 'Yuri Late', role: 'pnm', status: 'pnm', email: 'y@example.com' }); s.db.put('pledges/W4', { classId: CLS, startDate: '2027-02-04' }); await p.click('btn-su-again'); eq('Set up: put into the class since the page was opened: not on the list of people in no class', /Yuri/.test(p.$('su-list').textContent), false);
  w = world(); w.settings.currentTerm = 'F27'; w.terms.F27 = { startDate: '2027-08-16' }; delete w.pledgeClasses[CLS].targetInitiation; delete w.pledgeClasses[CLS].meetings.init.date; s = await open('marshal', 'AUNT', w, { now: '2027-08-25T12:00:00' }); eq('Set up: last semester\'s class without a day for its initiation takes nobody in', [s.p.text('su-class'), !!s.p.$('btn-su-in').disabled], ['Make this semester\u2019s class first, below.', true]);
  s = await open('marshal', 'AUNT', null, { now: '2027-04-20T12:00:00' }); eq('Set up: after the initiation: a new class first', [s.p.text('su-class'), !!s.p.$('btn-su-in').disabled], ['Make this semester\u2019s class first, below.', true]);

  // ── Set up: the class ──
  s = await open('marshal', 'AUNT'); p = s.p; function f(sel, i, k, v) { var e = by(p, sel, { i: String(i), f: k }); if (v === undefined) return e.value; e.value = v; e.fire('input'); return settle(); }
  eq('Class: filled in with what is stored', [p.$('pc-label').value, p.$('pc-time').value, f('.pc-d', 2, 'pay'), f('.pc-l', 0, 'url'), p.text('pc-pay')], ['Spring 2027 PC', '7 to 8 PM', '160', 'https://example.org/packet', 'Together $325. When the Treasurer charges the pledge dues, the due date is Fri, Apr 9.']);
  await f('.pc-d', 0, 'date', '2027-02-03'); await f('.pc-l', 1, 'url', 'docs.example.org/x'); await type(p, 'pc-place', 'Room 9'); await p.click('btn-pc-save');
  eq('Class: saved under the rules, and the first day goes to each pledge', [s.no, p.text('pc-status'), ['startDate', 'targetInitiation', 'place', 'termId'].map(function (k) { return s.db.get('pledgeClasses/' + CLS + '/' + k); }), s.db.get('pledgeClasses/' + CLS + '/links/l1/url'), s.db.get('pledges/P1/startDate')], [[], 'Saved.', ['2027-02-03', '2027-04-09', 'Room 9', 'S27'], 'https://docs.example.org/x', '2027-02-03']);
  await p.click(by(p, '.pc-drop', { i: '0' })); eq('Class: a date with a saved roll stays', [p.text('pc-status'), p.all('#pc-dates li').length], ['"First meeting" has a saved roll, so it cannot be removed.', 4]);
  await p.click('btn-pc-date'); await f('.pc-d', 3, 'title', 'Retreat'); await f('.pc-d', 3, 'date', '2027-02-26'); await p.click('btn-pc-save'); eq('Class: a new date, before the initiation', [p.text('pc-status'), s.db.get('pledgeClasses/' + CLS + '/meetings/m3'), s.db.get('pledgeClasses/' + CLS + '/meetings/init/order')], ['Saved.', { title: 'Retreat', date: '2027-02-26', order: 3 }, 4]);
  await f('.pc-d', 3, 'date', '2027-05-01'); x = s.wrote.length; await p.click('btn-pc-save'); eq('Class: a day after the initiation is refused', [p.text('pc-status'), s.wrote.length - x], ['A date is after Initiation. Check the days.', 0]);
  await f('.pc-d', 3, 'date', '2027-02-26'); await f('.pc-l', 0, 'url', 'javascript:alert(1)'); await p.click('btn-pc-save'); eq('Class: only web addresses', [p.text('pc-status'), s.wrote.length - x], ['"Packet" needs an address that starts with https://.', 0]);
  s = await open('marshal', 'AUNT'); p = s.p; await type(p, 'pc-place', 'Room 9'); s.db.put('pledgeClasses/' + CLS + '/updatedAt', 'later'); await p.click('btn-pc-save'); eq('Class: changed by somebody else meanwhile: nothing is saved, and what was typed stays', [/^Somebody else changed this class/.test(p.text('pc-status')), s.db.get('pledgeClasses/' + CLS + '/place'), p.$('pc-place').value], [true, 'Room 201', 'Room 9']);
  await p.click('btn-pf-toggle'); eq('Class: what is being typed stays when the page is drawn again', p.$('pc-place').value, 'Room 9');
  // The page has read the class again since (letting somebody in does that): what is typed is still from before.
  await p.click('btn-su-again'); await tick(p, '.su-cb', 'W1'); await p.click('btn-su-in'); await p.click('btn-pc-save'); eq('Class: ... also when the page has read the class again since', [/^Somebody else changed this class/.test(p.text('pc-status')), s.db.get('pledgeClasses/' + CLS + '/place')], [true, 'Room 201']);
  p.answer = function () { return false; }; await p.click('btn-pc-new'); eq('Class: leaving it asks first', [p.asked.length, p.$('pc-place').value], [1, 'Room 9']);
  s = await open('marshal', 'AUNT'); p = s.p; await type(p, 'pc-place', 'Room 9'); await p.click('btn-pc-save'); await type(p, 'pc-place', 'Room 10'); await p.click('btn-pc-save'); eq('Class: saved twice in a row', [p.text('pc-status'), s.db.get('pledgeClasses/' + CLS + '/place')], ['Saved.', 'Room 10']);
  // Two phones at a meeting: the roll is taken on one while the dates are changed on the other.
  s = await open('marshal', 'AUNT'); p = s.p; await p.click(by(p, '.pc-drop', { i: '2' })); s.db.put('pledgeAttendance/' + CLS + '/m2', { P1: { present: true, markedBy: 'AD' } }); await p.click('btn-pc-save');
  eq('Class: a date whose roll was saved on another phone meanwhile is not removed', [p.text('pc-status'), s.db.get('pledgeClasses/' + CLS + '/meetings/m2/title')], ['"Meeting 2" has a saved roll, so it cannot be removed. Reload the page.', 'Meeting 2']);
  s = await open('marshal', 'AUNT'); p = s.p; await p.click(by(p, '.pc-drop', { i: '2' })); await p.click('btn-pc-date'); await f('.pc-d', 2, 'title', 'Retreat'); await f('.pc-d', 2, 'date', '2027-02-26'); await p.click('btn-pc-save'); eq('Class: a new date never gets the key of one that was removed', [p.text('pc-status'), Object.keys(s.db.get('pledgeClasses/' + CLS + '/meetings')).sort()], ['Saved.', ['init', 'm0', 'm1', 'm3']]);
  // Late and excused: what is stored, and what the class table says. Standards sees the word and no buttons.
  s = await open('marshal', 'AUNT'); p = s.p; await p.click(by(p, '.mk', { uid: 'P1', v: 'late' })); await p.click(by(p, '.mk', { uid: 'P2', v: 'excused' })); await p.click('btn-ma-save');
  eq('Roll: late is there, excused is not, and both are stored', [s.no, ['P1/present', 'P1/late', 'P2/present', 'P2/excused', 'DONE/present', 'DONE/excused'].map(function (k) { return s.db.get('pledgeAttendance/' + CLS + '/m1/' + k); })], [[], [true, true, false, true, false, null]]);
  eq('Roll: ... and the class says so', [row(p, 'P1')[6], row(p, 'P2')[6]], ['2/21 late', '1/21 excused']);
  await p.click(by(p, '.mk', { uid: 'P1', v: 'present' })); await p.click('btn-ma-save'); eq('Roll: corrected to Present, the late is gone', [s.db.get('pledgeAttendance/' + CLS + '/m1/P1/present'), s.db.get('pledgeAttendance/' + CLS + '/m1/P1/late'), row(p, 'P1')[6]], [true, null, '2/2']);
  w = world(); w.pledgeAttendance[CLS].m1.P1 = { present: false, excused: true }; s = await open('marshal', 'ST', w); eq('Roll: Standards reads it', [s.p.all('.mk').length, texts(s.p, '#ma-list li').filter(function (r) { return /^Pat/.test(r); })], [0, ['Pat PledgeExcused']]);
  // The two texts of the class.
  s = await open('marshal', 'AUNT'); p = s.p; await type(p, 'pc-overview', ' Coffee chats\nNational exam '); await type(p, 'pc-project', 'Pick one topic.'); await p.click('btn-pc-save');
  eq('Class: the overview and the PD project are saved', [s.no, p.text('pc-status'), s.db.get('pledgeClasses/' + CLS + '/overview'), s.db.get('pledgeClasses/' + CLS + '/project')], [[], 'Saved.', 'Coffee chats\nNational exam', 'Pick one topic.']);
  await type(p, 'pc-overview', ''); await p.click('btn-pc-save'); eq('Class: emptied, it is gone', [s.db.get('pledgeClasses/' + CLS + '/overview'), s.db.get('pledgeClasses/' + CLS + '/project')], [null, 'Pick one topic.']);
  await p.click('btn-pc-new'); eq('New class: starts with the texts of the one before', [p.$('pc-overview').value, p.$('pc-project').value], ['', 'Pick one topic.']);
  w = world(); w.pledgeClasses = {}; w.pledges = {}; s = await open('marshal', 'AUNT', w); eq('The very first class: a row for the handout and one for the contact sheet', [0, 1].map(function (i) { return [by(s.p, '.pc-l', { i: String(i), f: 'label' }).value, by(s.p, '.pc-l', { i: String(i), f: 'url' }).value]; }), [['PNM handout', ''], ['Contact sheet', '']]);
  s = await open('marshal', 'AUNT'); p = s.p; await p.click(by(p, '.mk', { uid: 'P1', v: 'present' })); await type(p, 'pc-place', 'Room 9'); await p.click('btn-pc-save'); eq('Class: saving it leaves the marks of the roll that are not saved yet', [p.text('pc-status'), by(p, '.mk', { uid: 'P1', v: 'present' }).classList.contains('selected')], ['Saved.', true]);
  s = await open('marshal', 'AUNT'); p = s.p; await f('.pc-d', 2, 'date', '2027-02-17'); await p.click('btn-pc-save'); eq('Class: a day moved to today: Meetings is on it', [p.text('pc-status'), p.$('ma-meeting').value], ['Saved.', 'm2']);
  s = await open('marshal', 'AUNT'); p = s.p; await pick(p, 'ma-meeting', 'm0'); await f('.pc-d', 2, 'date', '2027-02-17'); await p.click('btn-pc-save'); eq('Class: ... but one that was picked stays', p.$('ma-meeting').value, 'm0');
  s = await open('marshal', 'AUNT'); p = s.p; p.later(4 * 86400000); await p.click('tab-roll'); eq('Roll: the page was open since the last meeting: today\'s is picked', p.$('ma-meeting').value, 'm2');
  s = await open('marshal', 'AUNT'); p = s.p; await p.click('tab-roll'); x = p.$('ma-meeting').value; p.later(4 * 86400000); p.keys.visibilitychange(); await settle(); eq('Roll: left open on Meetings until the next one: it changes when somebody comes back to the page', [x, p.$('ma-meeting').value], ['m1', 'm2']);
  s = await open('marshal', 'AUNT'); p = s.p; await p.click('tab-roll'); await pick(p, 'ma-meeting', 'm1'); await p.click('btn-ma-save'); x = p.text('ma-status'); p.later(4 * 86400000); p.keys.visibilitychange(); await settle(); eq('Roll: ... also after a roll that was picked by hand is saved, and it no longer says Saved', [x, p.$('ma-meeting').value, p.text('ma-status')], ['Saved.', 'm2', '']);
  s = await open('marshal', 'AUNT'); p = s.p; await p.click('tab-roll'); await p.click(p.$('ma-list').querySelectorAll('.mk')[0]); x = p.$('ma-meeting').value; p.later(4 * 86400000); await p.click('btn-ma-save'); eq('Roll: the meeting that was just saved stays on the page', [x, p.$('ma-meeting').value, p.text('ma-status'), s.db.get('pledgeAttendance/' + CLS + '/m2')], ['m1', 'm1', 'Saved.', null]);
  // Made in January, before the semester was started.
  w = world(); w.settings.currentTerm = 'F26'; w.terms = { F26: { startDate: '2026-08-15' } }; w.pledgeClasses = {}; w.pledges = {}; s = await open('marshal', 'AUNT', w, { now: '2027-01-06T12:00:00' }); p = s.p; x = p.$('pc-label').value;
  await f('.pc-d', 0, 'date', '2027-02-04'); await p.click('btn-pc-save'); eq('New class before Start: named after the semester to come, and filed under it', [x, p.text('pc-status'), s.db.get('pledgeClasses/spring_2027_pc/termId')], ['Spring 2027 PC', 'Created.', 'S27']);
  w = world(); w.pledgeClasses[CLS].termId = 'F26'; s = await open('marshal', 'AUNT', w); await s.p.click('btn-pc-save'); eq('Class: one that was filed under the wrong semester is put right by a save', [s.no, s.db.get('pledgeClasses/' + CLS + '/termId')], [[], 'S27']);
  s = await open('marshal', 'AUNT'); await s.p.click('btn-pc-new'); eq('New class while this semester has one: named after the next', s.p.$('pc-label').value, 'Fall 2027 PC');
  // The first class of a new semester.
  w = world(); w.settings.currentTerm = 'F27'; w.terms.F27 = { startDate: '2027-08-16' }; s = await open('marshal', 'AUNT', w, { now: '2027-08-25T12:00:00' }); p = s.p; await p.click('btn-pc-new');
  eq('New class: named after the semester, the dates of the one before without their days, link names without addresses', [p.$('pc-label').value, texts(p, '#pc-dates .pc-title').length, f('.pc-d', 1, 'title'), f('.pc-d', 1, 'date'), f('.pc-d', 1, 'pay'), f('.pc-l', 0, 'label'), f('.pc-l', 0, 'url')], ['Fall 2027 PC', 4, 'Meeting 1', '', '30', 'Packet', '']);
  await p.click('btn-pc-save'); eq('New class: the first day is needed', [p.text('pc-status'), s.wrote.length], ['Fill in the day of the first meeting.', 0]);
  await f('.pc-d', 0, 'date', '2027-09-09'); await f('.pc-d', 3, 'date', '2027-11-12'); await p.click('btn-pc-save'); eq('New class: created, shown, and it takes people in', [s.no, p.text('pc-status'), p.$('pc-select').value, s.db.get('pledgeClasses/fall_2027_pc/termId'), p.text('su-class')], [[], 'Created.', 'fall_2027_pc', 'F27', 'They go into Fall 2027 PC. Tick only people you know.']);

  // ── Standards sees the same and changes nothing ──
  s = await open('marshal', 'ST'); p = s.p;
  eq('Standards: the class with its payments, all of it readable', [p.all('.pl-row').length, row(p, 'P1')[7], s.no], [3, '$30/$325', []]);
  eq('Standards: no buttons that would be refused', ['btn-pf-toggle', 'btn-pf-add', 'btn-pf-cal', 'btn-su-in', 'btn-pc-save', 'btn-pc-new', 'btn-ma-save'].filter(function (id) { return !p.$(id).classList.contains('hidden'); }), []);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
