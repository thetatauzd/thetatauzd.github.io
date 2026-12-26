/**
 * The weekly emails of regent@ (portal/apps-script/RegentWeekly.gs, running as a test, no brother gets them) exactly as
 * `node scripts/regent-script.js --weekly` prints them, in a sandbox with pretended Google services and a pretended
 * database: nothing touches Google, Firebase or a real inbox. Above all: off does nothing, a test never reaches a brother,
 * nobody hears old news or the same news twice, and the database is only read. Who hears what: scripts/mail-core-tests.js.
 * Every name and address is invented. Usage: node scripts/weekly-email-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path'), vm = require('vm'), run = require('child_process').execFileSync, R = require('./regent-script.js'), bench = require('./lib/regent-bench.js');
var root = path.join(__dirname, '..'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function printed() { return run(process.execPath, [path.join(__dirname, 'regent-script.js')].concat([].slice.call(arguments)), { encoding: 'utf8', maxBuffer: 1e8 }); }
var SRC = printed('--weekly'), CODE = new vm.Script(SRC, { filename: 'regent-script --weekly' }), REGENT = 'regent@thetatauzd.org';

// January 2027: the 6th, 13th, 20th and 27th are Wednesdays, the 15th and 22nd Fridays.
function brother(name, more) { return Object.assign({ name: name, email: name.split(' ')[0].toLowerCase() + '@example.org', status: 'active', role: 'brother' }, more); }
function world() {
  return {
    users: { uidAnn: brother('Ann Example'), uidBen: brother('Ben Sample'), uidCam: brother('Cam Regent', { role: 'admin', positions: { regent: true } }), uidPat: brother('Pat Pledge', { status: 'pnm', role: 'pnm' }), uidOli: brother('Oli Old', { status: 'alumnus' }) },
    settings: { currentTerm: 'S27', weeklyEmails: { mode: 'on' } }, terms: { S27: { status: 'active' } },
    events: { S27: {} }, attendance: { S27: {} }, excuses: { S27: {} }, adjustments: { S27: { uidAnn: { old: { points: 3, reason: 'Old matter', date: '2027-01-04' } } } }
  };
}
/** o: { db, props, quota, locked, refuse(to), slow (ms per email), down (code of the database), triggers, me } */
function script(o) {
  var w = Object.assign({ db: world(), props: {}, counted: null, quota: 400, mail: [], logs: [], read: [], odd: [], triggers: [], stored: 0, now: 0, me: REGENT }, o);
  function log(t) { w.logs.push(String(t)); }
  function get(p) { return p.split('/').reduce(function (n, k) { return n && n[k] !== undefined ? n[k] : null; }, w.db); }
  function fetchOne(q) {
    var m = /^https:\/\/thetatauzd-2ab25-default-rtdb\.firebaseio\.com\/([\w\/-]+)\.json(\?shallow=true)?$/.exec(q.url), v;
    if (!m || (q.method && q.method !== 'get') || q.payload !== undefined || q.headers.Authorization !== 'Bearer ya29.secret-key' || !q.muteHttpExceptions) { w.odd.push(q); throw new Error('unexpected request ' + q.url); }
    w.read.push(m[1] + (m[2] || '')); v = get(m[1]);
    if (m[2] && v) v = Object.keys(v).reduce(function (a, k) { a[k] = true; return a; }, {});
    return { getResponseCode: function () { return w.down || 200; }, getContentText: function () { return w.down ? '{"error":"Permission denied for ya29.secret-key"}' : JSON.stringify(v); } };
  }
  function store(k, v) { if (typeof v !== 'string' || v.length > 9000) throw new Error('too big'); w.stored++; w.props[k] = v; if (Object.keys(w.props).reduce(function (n, x) { return n + x.length + w.props[x].length; }, 0) > 500000) throw new Error('storage quota'); }
  function onlyGmail(url, q) { if (url !== bench.GMAIL) { w.odd.push('fetch'); throw new Error('unexpected address ' + url); } w.now += w.slow || 0; w.quota--; return bench.gmail(q, w); }
  var box = { console: { log: log, warn: log, error: log }, __now: function () { return w.now; },
    UrlFetchApp: { fetch: onlyGmail, fetchAll: function (list) { return list.map(fetchOne); } }, Session: { getEffectiveUser: function () { return { getEmail: function () { return w.me; } }; } },
    LockService: { getScriptLock: function () { return { tryLock: function (ms) { w.waited = ms; if (w.locked) return false; w.locked = true; return true; }, releaseLock: function () { w.locked = false; } }; } },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return k === 'sentByHour' ? w.counted : k in w.props ? w.props[k] : null; }, getProperties: function () { w.asked = (w.asked || 0) + 1; return Object.assign({}, w.props); }, setProperty: function (k, v) { if (k === 'sentByHour') w.counted = v; else store(k, v); },
      setProperties: function (x, others) { if (others) w.props = {}; Object.keys(x).forEach(function (k) { store(k, x[k]); }); }, deleteProperty: function (k) { w.stored++; delete w.props[k]; } }; } },
    Utilities: bench.utilities(function (ms) { w.now += ms; }),
    ScriptApp: { getOAuthToken: function () { return 'ya29.secret-key'; }, getProjectTriggers: function () { return w.triggers.filter(function (t) { return (t.by || REGENT) === w.me; }); }, deleteTrigger: function (t) { w.triggers.splice(w.triggers.indexOf(t), 1); },
      newTrigger: function (fn) { var t = { fn: fn, by: w.me, getHandlerFunction: function () { return fn; } }, b = { create: function () { w.triggers.push(t); return t; } }; ['timeBased', 'atHour', 'everyDays', 'inTimezone'].forEach(function (k) { b[k] = function (v) { t[k] = v === undefined ? true : v; return b; }; }); return b; } } };
  vm.createContext(box); vm.runInContext('Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } };', box); CODE.runInContext(box);
  w.box = box;
  /** One run, 6 pm on that day of January 2027 (or a whole date), with w.quota emails left. -> who got what in it: [to, subject]. */
  w.on = function (day, fn) { var n = w.mail.length; w.now = new Date((typeof day === 'number' ? '2027-01-' + (day < 10 ? '0' : '') + day : day) + 'T18:20:00').getTime(); var h = {}; h[Math.floor(w.now / 36e5)] = box.MAX_A_DAY - w.quota; w.counted = JSON.stringify(h); try { box[fn || 'weeklyRun'](); w.threw = ''; } catch (e) { w.threw = e.message; } return w.mail.slice(n).map(function (x) { return [x.to, x.subject]; }); };
  w.told = function (uid, mode) { return JSON.parse(w.props['weekly:' + (mode || 'on') + ':' + uid] || 'null'); };
  w.state = function (mode) { return JSON.parse(w.props['weeklyState:' + (mode || 'on')] || 'null'); };
  w.last = function () { return w.logs[w.logs.length - 1]; };
  all.push(w); return w;
}
var all = [], g, r, ANN = ['ann@example.org', 'Your demerits changed'], BEN = ['ben@example.org', 'Your demerits changed'], CAM = ['cam@example.org', 'Entries are waiting for your review'];
function absent(w, id, day, who) { w.db.events.S27[id] = { title: 'Chapter ' + id, date: '2027-01-' + day, type: 'initiation', recorded: true }; w.db.attendance.S27[id] = {}; Object.keys(w.db.users).forEach(function (u) { w.db.attendance.S27[id][u] = { present: who.indexOf(u) === -1 }; }); }
/** Started on Monday the 11th, then an absence of these on Sunday the 17th. */
function started(who, o) { var w = script(o); w.on(11); absent(w, 'c2', '17', who || ['uidAnn']); w.quota = o && o.quota || 400; return w; }

// ── What is pasted today does not change ──
eq('the script of today holds nothing of the weekly emails', /MailCore|weekly(?:Run|Send|Install)|RegentWeekly|WEEKLY_/.test(printed()), false);
eq('nor do its permissions', JSON.parse(printed('--manifest')).oauthScopes, R.MANIFEST.oauthScopes);
eq('--weekly is the same script with two files behind it', [SRC.indexOf(printed().trim()) === 0, /===== portal\/js\/mail-core\.js =====/.test(SRC), /===== portal\/apps-script\/RegentWeekly\.gs =====/.test(SRC), SRC === R.script(true)], [true, true, true, true]);
r = JSON.parse(printed('--manifest', '--weekly')); eq('two more permissions, in either order: read the database, make the trigger', [r.oauthScopes.slice(-2), r.oauthScopes.slice(0, -2), printed('--weekly', '--manifest') === printed('--manifest', '--weekly'), r.timeZone], [['https://www.googleapis.com/auth/firebase.database', 'https://www.googleapis.com/auth/script.scriptapp'], R.MANIFEST.oauthScopes, true, 'America/New_York']);

// ── Off ──
eq('off, nothing set, or anything unknown: nothing sent, stored or read but the switch', [undefined, null, { mode: 'off' }, {}, { mode: 'ON' }, { mode: 'live' }, { mode: true }, { mode: ['on'] }, 'on', true, { kinds: { changes: true } }].map(function (x) {
  g = started(); g.db.settings.weeklyEmails = x; g.stored = 0; g.read = []; g.waited = 0; return [g.on(20).length, g.stored, g.read.join(), g.waited, g.threw].join('|');
}).filter(function (x) { return x !== '0|0|settings/weeklyEmails|0|'; }), []);

// ── On ──
g = script(); absent(g, 'c1', '03', ['uidAnn', 'uidBen']);
eq('the first run: a starting point for everyone who gets mail, and no email', [g.on(6), Object.keys(g.props).sort()], [[], ['weekly:on:uidAnn', 'weekly:on:uidBen', 'weekly:on:uidCam', 'weekly:on:uidPat', 'weeklyState:on']]);
eq('a Wednesday without news', [g.on(13), g.on(13)], [[], []]);
absent(g, 'c2', '17', ['uidAnn']);
eq('a change goes out on Wednesday, once', [18, 19, 20, 20, 21, 22, 27].map(function (d) { return g.on(d); }), [[], [], [ANN], [], [], [], []]);
r = g.box.OpsCore.computeDemerits('uidAnn', { events: g.db.events.S27, attendance: g.db.attendance.S27, adjustments: g.db.adjustments.S27.uidAnn }, g.box.OpsCore.withDefaults({}), { asOf: '2027-01-20', term: 'S27' }).total;
eq('with the total Stats shows', [g.mail[0].body.indexOf('Total now: ' + r + ' demerits (it was ' + (r - 7) + ')') > 0, r, g.told('uidAnn').total], [true, 17, 17]);
eq('from the chapter, answers to regent@, to him alone', [g.mail[0].name, g.mail[0].replyTo, 'cc' in g.mail[0] || 'bcc' in g.mail[0], /<h2/.test(g.mail[0].htmlBody)], ['Theta Tau Zeta Delta', REGENT, false, true]);
eq('only what plan() needs is read: this semester and the hours of the one before', g.read.slice(-16), ['settings/weeklyEmails', 'settings', 'updateWindows', 'users', 'terms/S27/policy', 'events/S27', 'attendance/S27', 'excuses/S27', 'adjustments/S27', 'rollover/S27', 'ledger/S27', 'service/S27', 'pdHours/S27', 'standing/S27', 'service/F26', 'pdHours/F26']);
eq('the memory is read in one go', (g.asked = 0, g.on(28), g.asked), 1);
g = started(); g.db.settings.weeklyEmails.kinds = { changes: false }; eq('a kind that is switched off', [g.on(20), (g.db.settings.weeklyEmails.kinds = { changes: true, dues: false }, g.on(27))], [[], [ANN]]);
eq('something strange as a switch of a kind counts as off', ['no', 0, 'false', {}].map(function (v) { g = started(); g.db.settings.weeklyEmails.kinds = { changes: v }; return g.on(20).length; }).concat(['x', 5].map(function (v) { g = started(); g.db.settings.weeklyEmails.kinds = v; return g.on(20).length; })), [0, 0, 0, 0, 0, 0]);
g = started(); g.db.terms.S27.policy = { eventTypes: { initiation: { unexcused: 4 } } }; g.db.settings.sheetPolicy = { term: 'F26', policy: {} }; g.db.settings.policy = { service: { hoursRequired: 9 } }; g.on(20);
g.box.readDb = function (p) { return p === 'settings' ? g.db.settings : g.db.terms.S27.policy; };
eq('the numbers of the semester, exactly as sendMinutes has them', [/\+4 demerits/.test(g.mail[0].body), JSON.stringify(g.box.weeklySettings(g.db.settings, 'S27', g.db.terms.S27.policy)) === JSON.stringify(g.box.settingsFor('S27', 'x'))], [true, true]);
g = started(); g.db.excuses.S27.uidAnn = { e1: { eventId: 'c2', kind: 'absent', status: 'approved', category: 'Medical', reason: 'SECRET REASON', reviewNote: 'SECRET NOTE' } }; g.on(20);
eq('an excuse: the decision, never why', [/Approved: Chapter c2, Jan 17/.test(g.mail[0].body), /SECRET|Medical/.test(JSON.stringify([g.mail, g.logs, g.props]))], [true, false]);
g = script(); g.db.updateWindows = { S27: { opensAt: '2027-01-04', opensAtMs: new Date('2027-01-04T08:00:00').getTime() } }; g.db.updates = { S27: { uidAnn: { gpa: '3.9' }, uidCam: { gpa: '3.1' }, uidPat: { gpa: '3.2' } } };
g.on(2); eq('the semester update: who has not sent it, without reading what the others sent', [g.on(6), g.read.indexOf('updates/S27?shallow=true') > 0, g.read.indexOf('updates/S27')], [[['ben@example.org', 'Send your Spring 2027 update']], true, -1]);

// ── Test mode ──
g = started(['uidAnn', 'uidBen'], { db: Object.assign(world(), { settings: { currentTerm: 'S27', weeklyEmails: { mode: 'test' } } }) }); r = g.on(20);
eq('a test goes to regent@ alone and says for whom', [r, /Total now/.test(g.mail[0].body)], [[[REGENT, 'Test for Ann Example: Your demerits changed'], [REGENT, 'Test for Ben Sample: Your demerits changed']], true]);
eq('with a memory of its own', Object.keys(g.props).filter(function (k) { return !/^weekly(State)?:test/.test(k); }), []);
g.db.settings.weeklyEmails.mode = 'on'; g.props['sent:S27/m1'] = '{"v":"1","to":[]}'; g.props.resumeFolder = 'folder1';
eq('switched on after that: a new starting point, nobody hears old news, the tests are forgotten', [g.on(21), g.on(27), Object.keys(g.props).sort()], [[], [], ['resumeFolder', 'sent:S27/m1', 'weekly:on:uidAnn', 'weekly:on:uidBen', 'weekly:on:uidCam', 'weekly:on:uidPat', 'weeklyState:on']]);
g = script(); g.on(6); g.db.settings.weeklyEmails.mode = 'test'; g.on(7); absent(g, 'c1', '10', ['uidAnn', 'uidBen']); g.db.adjustments.S27.uidCam = { x: { points: 2, reason: 'Old matter', date: '2027-01-11' } };
r = [g.on(13).length, Object.keys(g.props).filter(function (k) { return !/^weekly(State)?:test/.test(k); })]; g.db.settings.weeklyEmails.mode = 'on';
eq('on, back to test, then on again: a new starting point too, nobody hears what the tests told', [r, g.on(29), g.on('2027-02-03'), (absent(g, 'c3', '31', ['uidAnn']), g.on('2027-02-10'))], [[3, []], [], [], [ANN]]);
function many(n, mode) { var db = world(); for (var i = 0; i < n; i++) db.users['uid' + String(1000 + i)] = brother('P' + i + ' Person'); db.settings.weeklyEmails.mode = mode || 'on'; return db; }
g = script({ db: many(12, 'test') }); g.on(11); absent(g, 'c2', '17', Object.keys(g.db.users)); r = [20, 21, 22].map(function (d) { return g.on(d).length; });
eq('ten tests a run, the rest the next day, never to a brother', [r, g.mail.filter(function (x) { return x.to !== REGENT; }).length], [[10, 6, 0], 0]);

// ── Limits ──
g = started(null, { quota: 100 }); g.props = {}; g.quota = 100; g.stored = 0; r = g.on(20);
eq('the limit of 100 a day: nothing is sent or stored, and one line says why', [r, g.stored, g.last()], [[], 0, 'Weekly emails: nothing sent. regent@ has 100 emails left today, and 200 are kept for the minutes and the email page.']);
g = started(); g.quota = 200; g.stored = 0; r = [g.on(20), g.stored]; g.quota = 201; eq('200 stay for the others; the next day makes up for Wednesday', [r, g.on(21), g.quota], [[[], 0], [ANN], 200]);
g = script({ db: many(6) }); g.on(11); absent(g, 'c2', '17', Object.keys(g.db.users)); g.quota = 204; r = g.on(20).length; var left = Object.keys(g.state().late).length; g.quota = 400;
eq('the limit halfway: the rest hear it the next day, everybody once', [r, left, g.on(21).length, g.state().late, new Set(g.mail.map(function (x) { return x.to; })).size, g.mail.length, g.on(27)], [4, 6, 6, {}, 10, 10, []]);
g = started(['uidAnn', 'uidBen'], { slow: 280000 }); eq('it stops before Google stops it', [g.on(20), /1 of 2 sent, 1 not \(the time is up\), 1 of them tried again tomorrow/.test(g.last()), g.on(21)], [[ANN], true, [BEN]]);
g = started(['uidAnn', 'uidBen'], { refuse: function (to) { return to === 'ann@example.org' ? 'Invalid email: ann@example.org' : ''; } }); r = g.on(20); g.refuse = null;
eq('one refusal does not stop the others, and is tried again the next day', [r, g.on(21), g.on(22)], [[BEN], [ANN], []]);
g = script({ db: many(9) }); g.on(11); absent(g, 'c2', '17', Object.keys(g.db.users)); var tries = 0; g.refuse = function () { tries++; return 'Backend is down'; }; r = g.on(20); g.refuse = null;
eq('five refusals in a row: it stops, and all of them hear it the next day', [r, tries, g.on(21).length], [[], 5, 13]);
g = script({ db: many(20) }); g.on(11); absent(g, 'c2', '17', Object.keys(g.db.users)); tries = 0; g.refuse = function () { return ++tries % 3 ? '' : 'Backend is down'; }; r = g.on(20).length;
eq('refusals here and there: it goes on to the end', [r, tries, Object.keys(g.state().late).length], [16, 24, 8]);
g = script(); g.db.ledger = { S27: { uidAnn: { d: { type: 'charge', item: 'Brother dues', amount: 250, date: '2027-01-02', dueDate: '2027-01-25' } } } }; g.on(6); g.on(13); absent(g, 'c2', '17', ['uidAnn']); g.refuse = function () { return 'Backend is down'; }; r = [g.on(18), g.state().late, /1 of them tried again tomorrow/.test(g.last())]; g.refuse = null;
eq('a dues reminder that was refused comes the next day, and does not bring the changes along', [r, g.on(19), g.on(20)], [[[], {}, true], [['ann@example.org', 'Your dues']], [ANN]]);
g = started(['uidAnn', 'uidBen']); tries = 0; g.refuse = function () { tries++; return 'User-rate limit exceeded.  Retry after 2027-01-21T10:00:00.000Z (Mail sending)'; }; g.on(20); eq('no emails left after all: it stops at the first', tries, 1);
g = script({ db: many(300) }); g.on(11); absent(g, 'c2', '17', Object.keys(g.db.users)); g.stored = 0; r = g.on(20);
eq('more than 250 is a mistake: one email, to regent@, and nothing is remembered', [r, /304 emails/.test(g.mail[0].body), g.stored, g.threw], [[[REGENT, 'The weekly emails stopped: too many']], true, 0, '']);
g = started(); g.db.users.uidAnn.email = 'a@example.org, b@example.org'; eq('an address that is really two gets nothing', [g.on(20), /left out, .*: uidAnn\./.test(g.logs.join())], [[], true]);

// ── Days that were missed, one run at a time ──
g = started(); eq('Wednesday never ran: Thursday makes up for it, once', [g.on(21), g.on(22), g.state().changes, g.on(27), g.state().changes], [[ANN], [], '2027-01-21', [], '2027-01-27']);
g = started(); eq('nor did the days after it', [g.on(25), g.state()], [[ANN], { changes: '2027-01-25', late: {} }]);
g = started(); g.db.settings.weeklyEmails.mode = 'off'; r = [20, 21].map(function (d) { return g.on(d).length; }); g.db.settings.weeklyEmails.mode = 'on'; eq('off for a while, then on again: the first evening tells what changed in between', [r, g.on(25)], [[0, 0], [ANN]]);
g = started(); g.locked = true; g.stored = 0; r = g.on(20); eq('the minutes are going out: it waits half a minute, then leaves it for tomorrow', [r, g.waited, g.stored, g.locked], [[], 30000, 0, true]);
g.locked = false; eq('and tomorrow sends it, and gives the lock back', [g.on(21), g.locked], [[ANN], false]);
eq('it is the lock of the minutes and of the emails exec writes', /withLock\(/.test(String(g.box.sendMinutes)) && /withLock\(/.test(String(g.box.sendMessage)) && /getScriptLock/.test(String(g.box.withLock)) && /getScriptLock/.test(String(g.box.weeklyRun)), true);
g = script(); g.on(11); g.db.excuses.S27.uidAnn = { e1: { eventText: 'x', kind: 'absent', status: 'pending', reason: 'SECRET REASON' } };
eq('the Friday reminder: once, also when Friday runs twice, and again a week later', [15, 15, 16, 20, 22].map(function (d) { return g.on(d); }), [[CAM], [], [], [], [CAM]]);
g.locked = true; r = g.on(29); g.locked = false; g.refuse = function () { return 'Backend is down'; };
eq('a Friday that did not go out waits a week, and the log does not say otherwise', [r, /except a Friday reminder, which waits a week\.$/.test(g.last()), g.on('2027-02-05'), /, 0 of them tried again tomorrow/.test(g.last()), (g.refuse = null, g.on('2027-02-06')), g.on('2027-02-12')], [[], true, [], true, [], [CAM]]);
g = script(); g.db.users.uidBen.positions = { community_service_chair: true, professional_development_chair: true }; g.db.service = { F26: { uidAnn: { s: { status: 'pending', hours: 1 } } } }; g.db.pdHours = { F26: { uidAnn: { p: { status: 'pending', hours: 1 } } } }; g.on(11);
eq('entries of the semester before wait too', [g.on(15), /1 service entry to review\.\n- 1 PD entry to review\./.test(g.mail[0].body)], [[['ben@example.org', CAM[1]]], true]);
[401, 503].forEach(function (code) { g = started(); g.down = code; g.stored = 0; r = g.on(20); eq('the database says ' + code + ': the run fails and says so', [r, g.stored, g.threw, g.locked, /Viewer/.test(g.last())], [[], 0, 'The weekly emails stopped. The log of this run says why.', false, code === 401]); g.down = 0; eq('and the next day makes up for it, after ' + code, g.on(21), [ANN]); });
g = started(['uidAnn', 'uidBen']); var real = g.box.emailsLeft, calls = 0; g.box.emailsLeft = function () { if (++calls === 3) throw new Error('killed'); return 400; }; r = g.on(20); g.box.emailsLeft = real;
eq('a run that dies halfway: what went out is remembered, the others hear it the next day', [r, g.threw !== '', g.on(21)], [[ANN], true, [BEN]]);

// ── Who comes and goes, a new semester ──
g = started(); g.db.users.uidAnn.status = 'alumnus'; delete g.db.users.uidBen; g.db.users.uidNew = brother('Nia New'); g.db.adjustments.S27.uidNew = { x: { points: 2, reason: 'Before', date: '2027-01-18' } };
eq('gone and alumni are forgotten, someone new gets a starting point', [g.on(20), Object.keys(g.props).sort()], [[], ['weekly:on:uidCam', 'weekly:on:uidNew', 'weekly:on:uidPat', 'weeklyState:on']]);
g = started(); g.on(20); g.db.settings.currentTerm = 'F27'; g.db.rollover = { F27: { uidAnn: { points: 2, from: 'S27' } } }; r = g.on('2027-08-18');
eq('a new semester: what was carried in, and nothing about the old entries', [r, /Carried in from Spring 2027\. \+2 demerits/.test(g.mail[1].body), /no longer counted/.test(g.mail[1].body), g.told('uidAnn').term, g.on('2027-08-25')], [[ANN], true, false, 'F27', []]);
g = started(); g.db.settings.currentTerm = 'Spring'; g.on(20); eq('a semester that is none: it stops', [g.mail.length, g.threw !== ''], [0, true]);

// ── The memory fits ──
var big = many(96), node, i, u, id;   // 100 people, every one with a long semester behind him
['ledger', 'service', 'pdHours'].forEach(function (n) { big[n] = { S27: {} }; });
for (i = 0; i < 40; i++) { id = '-Nabcdefghijklmnop' + (100 + i); big.events.S27[id] = { title: 'Event', date: '2027-01-10', type: 'initiation', recorded: true }; big.attendance.S27[id] = {}; }
Object.keys(big.users).forEach(function (uid, k) {
  function put(n, count, x) { node = big[n].S27[uid] = big[n].S27[uid] || {}; for (i = 0; i < count; i++) node['-Nabcdefghijklmnop' + (100 + i)] = Object.assign({}, x, { date: '2027-01-12' }); }
  Object.keys(big.events.S27).forEach(function (e, j) { if (j < 12) big.attendance.S27[e][uid] = { present: false }; });
  put('excuses', 4, { eventId: 'x', status: 'approved' }); put('adjustments', 4, { points: 1, reason: 'x' }); put('service', 15, { status: 'approved', hours: 1 }); put('pdHours', 6, { status: 'approved', hours: 1 }); put('ledger', 8, { type: 'charge', item: 'Dues', amount: 10, dueDate: '2027-01-11' });
});
g = script({ db: big }); g.on(11); var sizes = Object.keys(g.props).map(function (k) { return k.length + g.props[k].length; }), sum = sizes.reduce(function (a, b) { return a + b; }, 0);
eq('100 people after a long semester: under 9 KB each, under 500 KB together, twice over', [sizes.length, Math.max.apply(null, sizes) < 4500, sum * 2 < 480000], [101, true, true]);
g = started(); g.props['sent:old'] = new Array(9000).join('x'); for (i = 0; i < 54; i++) g.props['other' + i] = new Array(8900).join('x'); g.stored = 0; r = g.on(20); eq('no room left: it stops before the first email, or it would go out again every day', [r, g.stored, /nearly full/.test(g.last())], [[], 0, true]);
g = started(); g.db.service = { S27: { uidAnn: {} } }; for (i = 0; i < 400; i++) g.db.service.S27.uidAnn['-Nabcdefghijklmnop' + (1000 + i)] = { status: 'approved', hours: 0, date: '2027-01-18' }; eq('nor does one that cannot be remembered', [g.on(20), /left out, .*: uidAnn\./.test(g.logs.join())], [[], true]);

// ── By hand ──
g = script(); g.box.weeklyInstall(); g.box.weeklyInstall(); r = g.triggers[0];
eq('one trigger, never a second: every day around 6 pm in New York', [g.triggers.length, r.fn, r.timeBased, r.atHour, r.everyDays, r.inTimezone], [1, 'weeklyRun', true, 18, 1, 'America/New_York']);
g.triggers.push({ getHandlerFunction: function () { return 'weeklyRun'; } }, { getHandlerFunction: function () { return 'other'; } }); g.box.weeklyInstall(); eq('two that are there become one, others are left alone', g.triggers.map(function (t) { return t.getHandlerFunction(); }), ['weeklyRun', 'other']);
g.box.weeklyRemove(); eq('weeklyRemove takes it away', g.triggers.map(function (t) { return t.getHandlerFunction(); }), ['other']);
g = script({ me: 'sam@example.org' }); g.on(20, 'weeklyInstall'); eq('only regent@ can install it, or it would send as somebody else', [g.triggers.length, /regent@/.test(g.threw)], [0, true]);
g = started(); g.box.weeklyInstall(); g.me = 'sam@example.org'; g.stored = 0; r = [g.on(20), /regent@/.test(g.last()), g.threw !== '']; g.on(20, 'weeklyRemove');
eq('nor can another editor send with it, or believe that he stopped it', [r, g.stored, /regent@/.test(g.threw), g.triggers.length, /Removed|does not start/.test(g.logs.join())], [[[], true, true], 0, true, 1, false]);
g.me = REGENT; g.box.weeklyRemove(); r = [g.triggers.length, /^Removed: 1\./.test(g.last())]; g.box.weeklyRemove(); eq('regent@ can, and with nothing there it says so', [r, /no trigger/.test(g.last())], [[0, true], true]);
g = started(['uidAnn', 'uidBen']); g.logs = []; g.stored = 0; r = g.on(20, 'weeklyPreview');
eq('the preview: limit, database, mode and how many of which kind; nothing sent or stored', [r, g.stored, g.logs], [[], 0, ['Emails left today: 400.', 'The database can be read. Semester: S27. Mode: on.', '2027-01-20: 2 emails (changes 2), and a starting point without an email for 0. Nothing was sent or stored.']]);
g = script({ quota: 100 }); delete g.db.settings.weeklyEmails; g.on(20, 'weeklyPreview'); eq('also while it is off and the limit is low', [/too few/.test(g.logs[0]), /Mode: off/.test(g.logs[1]), /^If it were on, .*for 4\./.test(g.logs[2])], [true, true, true]);
g = script({ down: 401 }); g.on(20, 'weeklyPreview'); eq('and it says when the database cannot be read', [/may not read the database.*Viewer/.test(g.last()), g.threw], [true, '']);

// ── In every run above ──
eq('the database was only ever read, with the key of regent@ in the header', [all.length > 40, all.filter(function (w) { return w.odd.length; }).length], [true, 0]);
eq('no name, address, word of an email or key in any log', all.map(function (w) { return w.logs.join('\n'); }).join('\n').replace(/regent@(?= )/g, '').match(/\S+@\S+|<address> |Example|Sample|Person|Pledge|Old matter|Chapter|SECRET|ya29|Bearer/g), null);
eq('nor in what is remembered', /@|Example|Sample|Person|Old matter|Chapter|SECRET|ya29/.test(all.map(function (w) { return JSON.stringify(w.props); }).join()), false);
eq('an alumnus never got an email', all.some(function (w) { return w.mail.some(function (x) { return /^oli@/.test(x.to); }); }), false);

// ── House rules ──
var gs = fs.readFileSync(path.join(root, 'portal/apps-script/RegentWeekly.gs'), 'utf8'), readme = fs.readFileSync(path.join(root, 'portal/apps-script/README.md'), 'utf8').split('# Weekly emails')[1] || '';
eq('ES5 like the rest: no arrow, let, const or template string', /=>|\b(?:let|const)\s|`/.test(gs.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), false);
eq('no page loads it', fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f) && /mail-core\.js/.test(fs.readFileSync(path.join(root, 'portal', f), 'utf8')); }), []);
eq('the README says that it is a test which no brother gets, and how to start and stop it', ['No brother gets these emails', 'never paste without it', '--weekly', 'weeklyPreview', 'weeklyInstall', 'weeklyRemove', 'Realtime Database Viewer', '"test"', '"off"'].filter(function (x) { return readme.indexOf(x) === -1; }), []);

r = fs.readFileSync(path.join(root, 'portal/apps-script/README.md'), 'utf8').split('## After a change')[1].split('\n## ')[0];
eq('one command in each block to copy, or the second takes the place of the first', (readme.match(/```bash[\s\S]*?```/g) || []).map(function (b) { return b.split('pbcopy').length - 1 + (/#/.test(b) ? ' and a comment' : ''); }), ['1', '1']);
eq('whoever pastes a change to the minutes is told about --weekly', /--weekly/.test(r), true);
eq('and whoever starts a semester, which day keeps news from getting lost', [readme, fs.readFileSync(path.join(root, 'portal/docs/semester-checklist.md'), 'utf8')].map(function (t) { return /Thursday/.test(t); }), [true, true]);

console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
process.exit(fail ? 1 : 0);
