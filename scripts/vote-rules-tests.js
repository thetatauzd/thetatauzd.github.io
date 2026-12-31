#!/usr/bin/env node
/**
 * A vote from start to end on the real pages (Session control, Voting, the Regent display, the timer, Home), several people on
 * one in-memory database, and every read and write of theirs judged by the real rules (scripts/lib/rules.js). A ballot the
 * rules refuse during a vote stops the chapter, so every ballot the site can send has to pass here: each kind of poll, choices as
 * an officer may type them, scorecards, elections and runoffs, one ballot for many people. What the rules must refuse:
 * scripts/rules-check.js, section 16. Never touches the live database. Every name is invented.
 * Usage: node scripts/vote-rules-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), OP = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js'), RULES = require('./lib/rules.js'), settle = OP.settle;
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

// The real menus and who is an officer (auth.js), for Home.
var A = (function () { var N = { console: console, document: { readyState: 'loading', addEventListener: function () {} }, firebase: { auth: function () { return {}; }, database: function () { return {}; } } }; N.window = N; vm.createContext(N); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'portal', 'js', 'auth.js'), 'utf8'), N); return N.PortalAuth; })();
var REAL = {}; Object.keys(A).forEach(function (k) { if (/^(NAV|EXEC_PAGES|visibleNav|chairPages|execPages|is[A-Z]\w*|has\w+|can\w+)$/.test(k)) REAL[k] = A[k]; });

/** Firebase's own limit, which stops a write before any rule is asked: a path with all its keys is at most 768 bytes. */
function fits(p, v) {
  if (Buffer.byteLength(p, 'utf8') > 768) throw new Error('key path longer than 768 bytes at ' + p.slice(0, 60) + '...');
  if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { fits(p + '/' + k, v[k]); });
}

/** What one person's phone gets of the shared database: only what the rules let that person read and write. no: what was refused. */
function phone(db, who) {
  var me = { get: db.get, no: [], left: null }, ears = [];
  function clean(p) { return String(p || '').split('/').filter(Boolean).join('/'); }
  function stamped(v) { return JSON.parse(JSON.stringify(v === undefined ? null : v).replace(/\{"\.sv":"timestamp"\}/g, '1800000000000')); }
  function may(kind, p, v) {
    if (/^\.info/.test(p)) return true;
    if (kind !== 'read') fits(p, v);
    var writes = {}, r;
    if (kind === 'update') Object.keys(v).forEach(function (k) { writes[clean(p + '/' + k)] = stamped(v[k]); }); else writes[p] = stamped(v);
    r = kind === 'read' ? { ok: RULES.canRead(db.get(''), who, p), why: [] } : RULES.judge(db.get(''), who, writes);
    if (!r.ok) me.no.push(kind + ' ' + p + (r.why.length ? ': ' + r.why.join('; ') : ''));
    return r.ok;
  }
  function no() { return Promise.reject(new Error('PERMISSION_DENIED: Permission denied')); }
  me.ref = function (path) {
    var p = clean(path), r = db.ref(p);
    return {
      key: p.split('/').pop(),
      child: function (c) { return me.ref(p + '/' + c); },
      once: function (t, f, bad) { var got = may('read', p) ? r.once('value') : no(); if (f) got.then(f, bad || function () {}); return got; },
      on: function (t, f, bad) {
        if (!may('read', p)) { if (bad) setImmediate(function () { bad(new Error('PERMISSION_DENIED: Permission denied')); }); return f; }
        var ear = { p: p, f: f, on: true }; ears.push(ear);
        r.on('value', function (s) { if (ear.on) f({ val: s.val, exists: function () { return s.val() !== null; } }); }); return f;
      },
      off: function (t, f) { ears.forEach(function (e) { if (e.p === p && (!f || e.f === f)) e.on = false; }); },
      set: function (v) { return may('set', p, v) ? r.set(v) : no(); },
      remove: function () { return may('set', p, null) ? r.remove() : no(); },
      update: function (u) { return may('update', p, u) ? r.update(u) : no(); },
      push: function (v) { var c = db.ref(p).push(), out = me.ref(p + '/' + c.key), done = v === undefined ? null : out.set(v); return Object.assign(out, done && { then: done.then.bind(done), catch: done.catch.bind(done) }); },
      transaction: function (f) { var v = f(db.get(p)); return may('read', p) && (v === undefined || may('set', p, v)) ? r.transaction(f) : no(); },
      onDisconnect: function () { return { update: function (u) { me.left = function () { return may('update', p, u) ? r.update(u) : no(); }; return Promise.resolve(); }, cancel: function () { me.left = null; return Promise.resolve(); } }; }
    };
  };
  return me;
}
function storage() { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, key: function (i) { return Object.keys(m)[i] || null; }, get length() { return Object.keys(m).length; } }; }
async function open(page, db, who, o) {
  o = o || {};
  var mine = phone(db, who), me = Object.assign({ uid: who }, db.get('users/' + who)), admin = function () { return Promise.resolve(me.role === 'admin' ? me : null); };
  var p = await OP.open(page, mine, who, {
    auth: Object.assign({}, REAL, { requireStandards: admin, requireRegent: admin }), instead: o.instead,
    globals: { localStorage: o.computer || storage(), sessionStorage: storage(), matchMedia: function () { return { matches: false, addEventListener: function () {} }; }, setInterval: function () {}, clearInterval: function () {}, setTimeout: function (f, ms) { return ms > 1000 ? 0 : setTimeout(f, 0); } },
    before: function (box) { box.location.hash = o.hash || ''; box.history = { replaceState: function () { box.location.hash = ''; } }; box.firebase.auth = function () { return { currentUser: { uid: who } }; }; }
  });
  p.no = mine.no; p.phone = mine; await settle();
  return p;
}
function person(name, o) { return Object.assign({ name: name, role: 'brother', status: 'active' }, o); }
function world() {
  var db = makeDb({ '.info': { connected: true }, settings: { currentTerm: 'S27' }, terms: { S27: { startDate: '2027-01-10' } }, users: {
    AD: person('Ada Admin', { role: 'admin', perms: { admin: true } }), B1: person('Bo Brother'), B2: person('Cy Brother'), OLD: person('Eli Early', { status: undefined }), RC: person('Remy Rush', { role: 'rush_chair' }),
    AL: person('Al Alum', { status: 'alumnus' }), CO: person('Coby Coop', { status: 'coop' }), PL: person('Pat Pledge', { role: 'pnm', status: 'pnm' }) } });
  db.live = true;
  return db;
}
/** The room: Session control, the display, and a phone for each of these people. */
async function room(db, voters, ask) {
  var r = { db: db, desk: await open('standards', db, 'AD', ask), phones: {} };
  r.sid = function () { return db.get('sessionByCode/ROOM1'); };
  r.start = async function (fill) { r.desk.$('session-code').value = 'room 1'; await fill(r.desk); await r.desk.click('btn-create-session'); await settle(); };
  r.enter = async function () {
    r.board = await open('regent', db, 'AD', { hash: '#' + r.sid() });
    for (var i = 0; i < voters.length; i++) { var p = r.phones[voters[i]] = await open('voting', db, voters[i]); p.$('access-code').value = 'room1'; await p.click('btn-join'); await settle(); }
  };
  r.poll = function () { var s = db.get('sessions/' + r.sid()); return s.polls[s.pollOrder[s.currentPollIndex || 0]]; };
  r.refused = function () { return [r.desk, r.board].concat(voters.map(function (v) { return r.phones[v]; })).filter(Boolean).reduce(function (all, p) { return all.concat(p.no); }, []); };
  return r;
}
function pick(p, sel, attr, value) { return p.click(p.all(sel).filter(function (b) { return b.getAttribute(attr) === value; })[0]); }
function choices(p) { return p.all('#vote-options .vote-btn').map(function (b) { return b.textContent; }); }
async function vote(p, label) { var b = p.all('#vote-options .vote-btn').filter(function (x) { return x.textContent === label; })[0]; if (!b) throw new Error('no choice ' + label + ' among ' + choices(p)); await p.click(b); await settle(); }
function said(p) { return p.hidden('vote-error') ? '' : p.text('vote-error'); }

(async function () {
  // ── Choices as an officer may type them ──
  var LONG = new Array(20).join('Very long choice, Núñez 夏 ').slice(0, 150), TYPED = ['Yes', 'No', 'Abstain', 'Renée O\'Neil-Núñez Jr.', '"Plan B" / [50% off] #2, $5.00', 'Party 🎉 (夏)', 'n', LONG];
  var db = world(), r = await room(db, ['B1', 'B2', 'OLD', 'RC', 'AD']), i, who = ['B1', 'B2', 'OLD', 'RC'];
  await r.start(async function (d) {
    await pick(d, '.session-type-btn', 'data-type', 'regular'); await pick(d, '#option-presets .option-preset-btn', 'data-preset', 'custom');
    d.$('custom-options-text').value = '  ' + TYPED.join('  \n \n') + '\n'; d.$('custom-options-text').fire('input');
    await pick(d, '#ballot-presets .option-preset-btn', 'data-source', 'manual');
  });
  r.desk.$('regular-poll-name').value = 'Where to?'; await r.desk.click('btn-add-regular'); await settle();
  await r.enter();
  await r.desk.click('btn-open-poll'); await settle();
  eq('the choices reach the phones as they were typed', choices(r.phones.B1), TYPED);
  for (i = 0; i < TYPED.length; i++) {
    var p = r.phones[who[i % 4]];
    if (i >= 4) { await p.click(p.all('button').filter(function (b) { return b.textContent.trim() === 'Change vote'; })[0]); await settle(); }
    await vote(p, TYPED[i]);
    eq('the vote for ' + TYPED[i].slice(0, 40) + ' is in', [db.get('sessions/' + r.sid() + '/polls/' + db.get('sessions/' + r.sid() + '/pollOrder')[0] + '/votes/' + who[i % 4] + '/vote'), said(p)], [TYPED[i], '']);
  }
  await vote(r.phones.AD, 'Abstain');
  eq('the display shows the poll', r.board.text('regent-poll-name'), 'Where to?');
  await r.desk.click('btn-close-poll'); await settle();
  eq('the poll closes: every choice is counted under its own key', [r.poll().status, Object.keys(r.poll().aggregation.optionCounts).length, r.desk.alert], ['closed', 5, undefined]);
  eq('nobody in the room was refused anything', r.refused(), []);
  // The phone that locks, and the one that comes back.
  await r.phones.B1.phone.left(); await settle();
  eq('a phone that locks is only marked offline', db.get('sessions/' + r.sid() + '/connectedBrothers/B1/online'), false);
  // The Home line of whoever runs it, and the ones it is not for.
  var sid = r.sid(), pc = storage(); pc.setItem('running_votes', JSON.stringify([sid]));
  var home = await open('index', db, 'AD', { computer: pc });
  eq('Home of an admin: the running vote is offered', [home.hidden('running-vote'), home.no.filter(function (n) { return /session/.test(n); })], [false, []]);
  for (i = 0; i < 2; i++) { home = await open('index', db, ['B1', 'RC'][i], { computer: pc }); eq('Home of ' + ['a brother', 'the rush chair'][i] + ': no line, and nothing about votes is asked for', [home.hidden('running-vote'), home.no.concat(home.reads).filter(function (n) { return /session/.test(n); })], [true, []]); }
  // People who may watch, and who may not.
  for (i = 0; i < 2; i++) {
    p = await open('voting', db, ['AL', 'CO'][i]); p.$('access-code').value = 'ROOM1'; await p.click('btn-join'); await settle();
    eq(['an alumnus', 'a brother on co-op'][i] + ' still joins', [p.hidden('step-waiting'), p.no, db.get('sessions/' + sid + '/connectedBrothers/' + ['AL', 'CO'][i] + '/online')], [false, [], true]);
  }
  p = await open('voting', db, 'PL');
  eq('a pledge who opens the page reads that voting is for brothers, and has no box for the code', [p.text('step-enter-code'), p.no, p.hidden('step-waiting')], ['Voting is for brothers.', [], true]);
  // The end.
  await r.desk.click('btn-end-session'); await settle(); await settle();
  eq('the session ends: in the history, no ballot left, the code free', [Object.keys(db.get('sessionHistory/' + sid + '/polls')).length, /"votes"|hasVoted/.test(JSON.stringify(db.get('sessions/' + sid))), db.get('sessionByCode/ROOM1'), r.desk.no], [1, false, null, []]);
  eq('the phones say so', r.phones.B2.hidden('step-ended'), false);
  db.put('sessions/' + sid, null);   // deleted on Session history, with a phone still open
  r.phones.B2.no.length = 0; await r.phones.B2.phone.ref('sessions/' + sid + '/connectedBrothers/B2').update({ online: false }).catch(function () {});
  eq('a phone still open does not bring a deleted session back', [db.get('sessions/' + sid), r.phones.B2.no.length], [null, 1]);

  // ── An election with several positions, and a runoff ──
  db = world(); r = await room(db, ['B1', 'B2', 'RC', 'AD']);
  var LONGNAME = new Array(100).join('Longname ').slice(0, 95);
  await r.start(async function (d) { await pick(d, '.session-type-btn', 'data-type', 'election'); d.$('election-slate').value = 'Regent: Robin Hale-Moss, Renée O\'Neil Jr., ' + LONGNAME + '\nScribe: Kit Moss'; d.$('slides-title').value = 'Spring elections'; });
  await r.enter();
  await r.desk.click('btn-open-poll'); await settle();
  eq('the names of the first position, a long one cut at 80', choices(r.phones.B1), ['Robin Hale-Moss', 'Renée O\'Neil Jr.', LONGNAME.slice(0, 80), 'Abstain']);
  await vote(r.phones.B1, 'Robin Hale-Moss'); await vote(r.phones.B2, 'Renée O\'Neil Jr.'); await vote(r.phones.RC, LONGNAME.slice(0, 80)); await vote(r.phones.AD, 'Abstain');
  await r.desk.click('btn-close-poll'); await settle();
  r.desk.$('runoff-names').value = 'Robin Hale-Moss\nRenée O\'Neil Jr.'; await r.desk.click('btn-add-runoff'); await settle(); await r.desk.click('btn-next-poll'); await settle(); await r.desk.click('btn-open-poll'); await settle();
  eq('the runoff is open on the phones', [r.poll().electionRound, choices(r.phones.B2)], [2, ['Robin Hale-Moss', 'Renée O\'Neil Jr.', 'Abstain']]);
  await vote(r.phones.B1, 'Renée O\'Neil Jr.'); await vote(r.phones.B2, 'Renée O\'Neil Jr.'); await vote(r.phones.RC, 'Abstain');
  await r.desk.click('btn-close-poll'); await settle(); await r.desk.click('btn-next-poll'); await settle(); await r.desk.click('btn-open-poll'); await settle();
  await vote(r.phones.B1, 'Kit Moss'); await vote(r.phones.B2, 'Abstain');
  eq('the next position too', [r.poll().position, Object.keys(r.poll().votes).length], ['Scribe', 2]);
  eq('nobody in the election was refused anything', r.refused(), []);

  // ── A slide deck: one scorecard or one ballot for everybody at their own pace, or a poll for each person ──
  var DECK = [{ name: 'Robin Hale-Moss', number: 1 }, { name: 'Renée O\'Neil Jr.', number: 2 }, { name: 'Sam "Sunny" Patel / Lee', number: 3 }], deck = { slides: { PortalSlides: { parseDeck: function () { return Promise.resolve(JSON.parse(JSON.stringify(DECK))); } } } };
  async function fromDeck(type, pacing, preset) {
    db = world(); r = await room(db, ['B1', 'B2'], { instead: deck });
    await r.start(async function (d) {
      await pick(d, '.session-type-btn', 'data-type', type); if (preset) await pick(d, '#option-presets .option-preset-btn', 'data-preset', preset);
      await pick(d, '#ballot-presets .option-preset-btn', 'data-source', 'slides'); d.$('slides-file').files = [{}]; d.$('slides-file').fire('change'); await settle();
      await pick(d, '#pacing-presets .option-preset-btn', 'data-pacing', pacing);
    });
    await r.enter(); await r.desk.click('btn-open-poll'); await settle();
  }
  var scores = ['-2', '0', '+2'], answers = ['Yes', 'No', "I Don't Know"];
  for (var t = 0; t < 2; t++) {
    var score = t === 0, list = score ? scores : answers;
    await fromDeck(score ? 'ranked' : 'regular', 'self', score ? '' : 'yes_no_idk');
    p = r.phones.B1;
    for (i = 0; i < 3; i++) { await vote(p, list[i]); }
    if (p.$('btn-submit-scorecard') === null) { await p.click(p.all('button').filter(function (b) { return /Review/.test(b.textContent); })[0]); await settle(); }
    await p.click('btn-submit-scorecard'); await settle();
    eq((score ? 'a scorecard' : 'a ballot') + ' for everybody at once is in', [Object.keys(r.poll().votes.B1.vote).length, Object.keys(r.poll().votes.B1.vote).map(function (k) { return r.poll().votes.B1.vote[k]; }).sort(), said(p)], [3, score ? [-2, 0, 2] : answers.slice().sort(), '']);
    await r.desk.click('btn-close-poll'); await settle();
    eq('... it closes, and nobody was refused anything', [r.poll().status, r.refused()], ['closed', []]);
    await fromDeck(score ? 'ranked' : 'regular', 'standards', score ? '' : 'yes_no');
    await vote(r.phones.B1, score ? '-1' : 'No'); await vote(r.phones.B2, score ? '+1' : 'Yes');
    eq((score ? 'a score' : 'a vote') + ' for one person at a time is in', [Object.keys(r.poll().votes).length, r.refused(), said(r.phones.B1)], [2, [], '']);
  }

  // A whole paragraph read as somebody's name could not be counted: said before the vote starts, not on every phone.
  var short = DECK[1].name; DECK[1].name = new Array(24).join('A long line from a slide ').slice(0, 215); db = world(); r = null;
  try { r = await room(db, ['B1'], { instead: deck }); await r.start(async function (d) {
    await pick(d, '.session-type-btn', 'data-type', 'regular'); await pick(d, '#option-presets .option-preset-btn', 'data-preset', 'yes_no_idk'); await pick(d, '#ballot-presets .option-preset-btn', 'data-source', 'slides');
    d.$('slides-file').files = [{}]; d.$('slides-file').fire('change'); await settle(); await pick(d, '#pacing-presets .option-preset-btn', 'data-pacing', 'self');
  }); } catch (e) { /* no session to go on with */ }
  eq('a name that is too long: said, and nothing starts', [/^One name from the slides is too long: "A long line/.test(r.desk.alert), db.get('sessions')], [true, null]); DECK[1].name = short;

  // ── The kinds of poll no page makes any more, which the voting page still shows ──
  var KINDS = { rush_bid: ['Yes', 'No', 'Abstain'], motion: ['Yes', 'No', 'Abstain'], pnm_vote: ['Yes', 'No', 'Abstain'], pnm_depledge: ['Yes', 'No'] };
  for (i = 0; i < 4; i++) {
    var kind = Object.keys(KINDS)[i]; db = world();
    db.put('sessionByCode/ROOM1', 's1'); db.put('sessions/s1', { meta: { status: 'active' }, currentPollIndex: 0, pollOrder: ['p'], polls: { p: { name: 'Robin Hale', type: kind, status: 'open' } } });
    for (var c = 0; c < KINDS[kind].length; c++) { p = await open('voting', db, 'B1'); db.put('sessions/s1/polls/p/votes', null); db.put('sessions/s1/polls/p/hasVoted', null); p.$('access-code').value = 'ROOM1'; await p.click('btn-join'); await settle(); await vote(p, KINDS[kind][c]); eq(kind + ': ' + KINDS[kind][c], [db.get('sessions/s1/polls/p/votes/B1/vote'), p.no], [KINDS[kind][c].toLowerCase(), []]); }
  }
  db.put('sessions/s1/polls/p', { name: 'Round one', type: 'rush_prelim', candidates: ['Robin Hale', 'Kit Moss'], status: 'open' });
  p = await open('voting', db, 'B2'); p.$('access-code').value = 'ROOM1'; await p.click('btn-join'); await settle();
  await vote(p, '-2'); await vote(p, '+2');
  if (p.$('btn-submit-scorecard') === null) { await p.click(p.all('button').filter(function (b) { return /Review/.test(b.textContent); })[0]); await settle(); }
  await p.click('btn-submit-scorecard'); await settle();
  eq('rush_prelim: the scorecard', [db.get('sessions/s1/polls/p/votes/B2/vote'), p.no], [{ 'Robin Hale': -2, 'Kit Moss': 2 }, []]);

  // ── The timer: everybody reads it, an admin and the rush chair run it ──
  for (i = 0; i < 3; i++) {
    who = ['B1', 'RC', 'AD'][i]; p = await open('timer', db, who);
    if (who !== 'B1') { p.$('timer-dur-min').value = '2'; await p.click('btn-timer-start'); await settle(); }
    eq('the timer: ' + who + ' is refused nothing', [p.no, who === 'B1' || db.get('timers/active/status')], [[], who === 'B1' || 'running']);
  }

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
