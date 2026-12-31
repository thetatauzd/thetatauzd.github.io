#!/usr/bin/env node
/**
 * The way back into a running vote (portal/js/running-vote.js), on the real Session control page over an in-memory database:
 * whoever closes the page during a vote gets a button back into the same vote in any tab of that computer, straight from
 * Home too (#vote=...), and none once it has ended, here or on another computer. Home itself: scripts/home-tests.js.
 * And Session history (portal/history.html): a yes or no vote on a person is green only when it passed; and Show chapter
 * (portal/chapter-results.html) lists a unanimous vote with the others. And the photo deck of a vote goes when the vote ends:
 * the history, its Excel file, Show chapter, the way back into a vote and a phone or Regent display still open do without it.
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/voting-pages-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), OP = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js'), DOM = require('./lib/tiny-dom.js'), RULES = require('./lib/rules.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', 'portal', rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

/** Browser storage: one for the computer (all tabs), a new one for each tab. */
function storage() { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; }, all: m }; }
/** Session control in a tab of this computer. */
function tab(db, computer, own, hash) {
  var me = { uid: 'ADM', role: 'admin', name: 'Ada Admin' };
  return OP.open('standards', db, 'ADM', {
    auth: { requireStandards: function () { return Promise.resolve(me); } },
    globals: { localStorage: computer, sessionStorage: own || storage() },
    before: function (box) {
      box.location.hash = hash || '';
      box.history = { replaceState: function () { box.location.hash = ''; } };
      box.firebase.auth = function () { return { currentUser: { uid: 'ADM' } }; };
    }
  });
}
function world() { return makeDb({ users: { ADM: { name: 'Ada Admin', role: 'admin' } } }); }
async function start(p, code) {
  await p.click(p.all('.session-type-btn').filter(function (b) { return b.getAttribute('data-type') === 'election'; })[0]);
  p.$('election-slate').value = 'Regent: Robin Hale, Kit Moss';
  p.$('slides-title').value = 'Spring elections';
  p.$('session-code').value = code;
  await p.click('btn-create-session');
}
function look(p) { return { offered: !p.hidden('running-vote'), setup: !p.hidden('panel-setup'), live: !p.hidden('session-active-info'), code: p.text('active-code') }; }
var SETUP = { offered: false, setup: true, live: false, code: '' }, LIVE = { offered: false, setup: false, live: true, code: 'CHAPTER1' };

(async function () {
  var db = world(), pc = storage(), first = storage(), p = await tab(db, pc, first), sid, before;
  eq('nothing was started here: the page is as always', look(p), SETUP);
  await start(p, 'chapter 1');
  sid = db.get('sessionByCode/CHAPTER1');
  eq('a vote is started: it is on the screen, and this computer knows which one', [look(p), !!sid, pc.all], [LIVE, true, { running_votes: JSON.stringify([sid]) }]);

  p = await tab(db, pc, first);
  eq('the same tab again: right back in it, as before', look(p), LIVE);

  before = JSON.stringify(db.get(''));
  p = await tab(db, pc);
  eq('a new tab: the button, with the name and the code of the vote', [look(p), p.text('running-vote-text')],
    [{ offered: true, setup: true, live: false, code: '' }, 'A vote is still running: Spring elections (code CHAPTER1).']);
  await p.click('btn-running-vote');
  eq('the button: the same vote with its polls, and the button is gone', [look(p), p.text('active-session-type'), p.all('#poll-queue-list .qi-name').length], [LIVE, 'Election', 1]);
  eq('going back changes nothing in the vote', JSON.stringify(db.get('')) === before, true);

  p = await tab(db, pc, null, '#vote=' + sid);
  eq('from the button on Home: in the vote at once, and the address is clean again', [look(p), p.loc.hash], [LIVE, '']);

  eq('another computer: nothing is offered', look(await tab(db, storage())), SETUP);

  db.fails = function (kind, at) { return /\/meta$/.test(at); };
  p = await tab(db, pc);
  eq('the vote cannot be read: no button, and it is not forgotten', [look(p), pc.all], [SETUP, { running_votes: JSON.stringify([sid]) }]);
  db.fails = false;

  // Two votes on one computer: the newest is offered, Home's button opens the one it named, and ending one leaves the other.
  function remembered() { return JSON.parse(pc.getItem('running_votes') || '[]').map(function (s) { return s === sid ? 'one' : s === sid2 ? 'two' : s; }); }
  var second = storage(), other = await tab(db, pc, second), sid2;
  await start(other, 'second');
  sid2 = db.get('sessionByCode/SECOND');
  eq('a second vote: both are remembered, the newest first', remembered(), ['two', 'one']);
  p = await tab(db, pc);
  eq('the newest is offered', p.text('running-vote-text'), 'A vote is still running: Spring elections (code SECOND).');
  p = await tab(db, pc, first, '#vote=' + sid2);
  eq('Home named the second vote: that one opens, also in the tab of the first', look(p).code, 'SECOND');
  p = await tab(db, pc, first);
  eq('and a reload stays in it', look(p).code, 'SECOND');
  first = storage();
  p = await tab(db, pc, first, '#vote=' + sid);
  var stale = await tab(db, pc);
  eq('a tab that offers the first vote', stale.text('running-vote-text'), 'A vote is still running: Spring elections (code CHAPTER1).');
  await p.click('btn-end-session');
  eq('the first vote ends: saved, its code is free, and only the second is remembered',
    [db.get('sessions/' + sid + '/meta/status'), !!db.get('sessionHistory/' + sid), db.get('sessionByCode/CHAPTER1'), remembered()], ['ended', true, null, ['two']]);
  await stale.click('btn-running-vote');
  eq('the button pressed after that vote ended: it says so and opens nothing', [stale.text('running-vote-text'), stale.hidden('btn-running-vote'), look(stale).live, remembered()],
    ['That vote has ended.', true, false, ['two']]);
  eq('the second vote is offered again', (await tab(db, pc)).text('running-vote-text'), 'A vote is still running: Spring elections (code SECOND).');
  eq('Home named a vote that has ended since: the page offers the one that still runs', look(await tab(db, pc, null, '#vote=' + sid)), { offered: true, setup: true, live: false, code: '' });

  // Answers that come in late.
  p = await tab(db, pc);
  db.stalled = function (kind, at) { return kind === 'update' && !at; };
  await start(p, 'third');
  await p.click('btn-running-vote');
  eq('the button while a new vote is being opened: it does not put the old one there', look(p).live, false);
  db.resume(); await OP.settle();
  eq('the new vote opens', [look(p).code, db.get('sessions/' + db.get('sessionByCode/THIRD') + '/meta/status')], ['THIRD', 'active']);
  await p.click('btn-end-session');
  db.stalled = function (kind, at) { return kind === 'once' && at === 'sessions/' + sid2 + '/meta/status'; };
  p = await tab(db, pc, second);
  await start(p, 'fourth');
  db.resume(); await OP.settle();
  eq('a slow answer about the vote of this tab does not take the place of one opened meanwhile', look(p).code, 'FOURTH');
  await p.click('btn-end-session');
  eq('only the second still runs', remembered(), ['two']);

  // The tab's own vote cannot be read once: it is not given up.
  second = storage(); await (await tab(db, pc, second)).click('btn-running-vote');
  db.fails = function (kind, at) { return kind === 'once' && /\/meta/.test(at); };
  eq('the vote of this tab cannot be read: the setup shows', look(await tab(db, pc, second)), SETUP);
  db.fails = false;
  eq('a reload is back in it', look(await tab(db, pc, second)).code, 'SECOND');

  // Ending stops half way: the tab finishes it on the next visit, also when it comes from Home for another vote.
  p = await tab(db, pc, second);
  db.fails = function (kind, at, v) { return kind === 'update' && !at && Object.keys(v || {}).some(function (k) { return /^sessionHistory/.test(k); }); };
  await p.click('btn-end-session');
  eq('ended, and not in the history yet', [db.get('sessions/' + sid2 + '/meta/status'), db.get('sessionHistory/' + sid2)], ['ended', null]);
  db.fails = false;
  var fifth = await tab(db, pc); await start(fifth, 'fifth');
  p = await tab(db, pc, second, '#vote=' + db.get('sessionByCode/FIFTH'));
  eq('the next visit saves it, and opens the vote Home named', [!!db.get('sessionHistory/' + sid2), db.get('sessionByCode/SECOND'), look(p).code], [true, null, 'FIFTH']);
  await p.click('btn-end-session');
  eq('nothing runs: nothing is remembered or offered', [pc.all, look(await tab(db, pc))], [{}, SETUP]);
  pc.setItem('running_votes', '["gone"]');
  eq('a vote that no longer exists: the same', [look(await tab(db, pc)), pc.all], [SETUP, {}]);
  pc.setItem('running_votes', '{broken');
  eq('something unreadable in the storage: the page is as always', look(await tab(db, pc)), SETUP);

  var shut = { getItem: function () { throw new Error('no storage'); }, setItem: function () { throw new Error('no storage'); }, removeItem: function () { throw new Error('no storage'); } };
  p = await tab(db, shut);
  await start(p, 'sixth');
  eq('a browser that keeps nothing: a vote starts all the same', look(p).live, true);

  // ── The deck with the photos goes when the vote ends, in the write that deletes the ballots ──
  /** A vote on two people from a deck: a poll each, then a quiz about both. Everybody has voted, nothing is closed but the first. */
  function deckVote() {
    var d = world(), yes = { vote: 'Yes', votedAt: 1 }, no = { vote: 'No', votedAt: 1 };
    d.put('users/BR', { name: 'Bo Brother', role: 'brother', status: 'active' });
    d.put('sessionByCode/DECK', 'S');
    d.put('sessions/S', { meta: { accessCode: 'DECK', createdBy: 'ADM', createdAt: 1, status: 'active', sessionType: 'regular', voteOptions: ['Yes', 'No'], sessionTitle: 'Bids' }, currentPollIndex: 2, pollOrder: ['p1', 'p2', 'q'],
      roster: [{ number: 4, name: 'Casey Vale', photo: 'casey.jpg', gpa: '3.4' }, { number: 9, name: 'Drew Ford', photo: 'drew.jpg', stats: { testPct: 81 } }],
      polls: { p1: { name: '#4 Casey Vale', type: 'regular', options: ['Yes', 'No'], useRoster: true, rosterIndex: 0, status: 'closed', votes: { ADM: yes, BR: yes }, hasVoted: { ADM: true, BR: true }, aggregation: { totalVoters: 2, optionCounts: { Yes: 2 } } },
        p2: { name: '#9 Drew Ford', type: 'regular', options: ['Yes', 'No'], useRoster: true, rosterIndex: 1, status: 'open', votes: { ADM: yes, BR: no }, hasVoted: { ADM: true, BR: true } },
        q: { name: 'Round 2', round: 2, type: 'regular', options: ['Yes', 'No'], useRoster: true, candidates: ['Casey Vale', 'Drew Ford'], status: 'open', votes: { BR: { vote: { 'Casey Vale': 'Yes', 'Drew Ford': 'No' }, votedAt: 1 } }, hasVoted: { BR: true }, progress: { ADM: { answered: 1, total: 2 } } } } });
    return d;
  }
  /** What is left of it: is the deck there, how many ballots, is it in the history, does the code still lead to it. */
  function left(d) {
    var polls = d.get('sessions/S/polls');
    return { deck: !!d.get('sessions/S/roster'), ballots: Object.keys(polls).filter(function (k) { return polls[k].votes || polls[k].hasVoted || polls[k].progress; }).length, history: !!d.get('sessionHistory/S'), code: d.get('sessionByCode/DECK') };
  }
  var BEFORE = { deck: true, ballots: 3, history: false, code: 'S' }, OVER = { deck: false, ballots: 0, history: true, code: null };
  /** The database as the other voting pages use it: child, a callback on once, and a listener that can be turned off. */
  function whole(d) {
    function ref(p) {
      var r = d.ref(p), ask = r.once, listen = r.on, on = [];
      function full(s) { return { val: s.val, exists: function () { return s.val() !== null; } }; }
      r.child = function (c) { return ref(p + '/' + c); };
      r.once = function (t, f, no) { var got = ask(t); if (f) got.then(f, no); return got; };
      r.on = function (t, f, no) { on.push(f); listen(t, function (s) { if (on.indexOf(f) !== -1) f(full(s)); }, no); return f; };
      r.off = function (t, f) { on = f ? on.filter(function (x) { return x !== f; }) : []; };
      r.onDisconnect = function () { function ok() { return Promise.resolve(); } return { update: ok, cancel: ok }; };
      return r;
    }
    return Object.assign({}, d, { ref: ref });
  }
  /** A phone on Voting (computer: what it has saved), or the Regent display, on this vote. */
  function join(name, d, computer) {
    var me = name === 'regent' ? { uid: 'ADM', role: 'admin', name: 'Ada Admin' } : { uid: 'BR', role: 'brother', status: 'active', name: 'Bo Brother' };
    return OP.open(name, whole(d), me.uid, { auth: { requireRegent: function () { return Promise.resolve(me); } }, globals: { localStorage: computer, setTimeout: function () { return 0; } },
      before: function (box) { box.location.hash = name === 'regent' ? '#S' : ''; box.firebase.auth = function () { return { currentUser: { uid: me.uid } }; }; } });
  }
  /** Session history with its Excel file, and Show chapter: everything they show of the vote, and what they read. */
  async function after(d) {
    var sheets = [];
    var tool = { utils: { book_new: function () { return sheets; }, aoa_to_sheet: function (rows) { return rows; }, book_append_sheet: function (wb, rows, name) { wb.push([name, rows]); } }, writeFile: function () {} };
    var h = await OP.open('history', whole(d), 'ADM', { auth: { requireAdmin: function () { return Promise.resolve({ uid: 'ADM', role: 'admin', name: 'Ada Admin' }); }, loadTool: function () { return Promise.resolve(tool); } } });
    h.all('.export-btn')[0].closest = function () { return this; };   // the card asks with a list the test DOM does not know
    await h.click(h.all('.export-btn')[0]);
    var c = await OP.open('chapter-results', d, 'ADM', { search: '?sid=S', globals: { URL: URL } });
    return { history: h.$('history-list').innerHTML, sheets: sheets, chapter: c.all('.portal-container')[0].innerHTML, read: h.reads.concat(c.reads) };
  }
  var dv = deckVote(), mine = storage(), refused = RULES.guard(dv, 'ADM');
  p = await tab(dv, pc, mine, '#vote=S');
  var other2 = await tab(dv, pc, storage(), '#vote=S');
  eq('a vote with a deck is running', [look(p).code, left(dv)], ['DECK', BEFORE]);
  await p.click('btn-end-session');
  eq('it ends: the history is saved, and the deck and every ballot are gone (the real rules allow the write)', [left(dv), refused.filter(function (r) { return !/ \.info\//.test(r); }), p.went], [OVER, [], ['history']]);
  eq('...the session keeps what it was: its polls with their totals', [dv.get('sessions/S/meta/status'), dv.get('sessions/S/polls/p1/aggregation/optionCounts'), dv.get('sessions/S/polls/p2/aggregation/optionCounts')], ['ended', { Yes: 2 }, { Yes: 1, No: 1 }]);
  var without = await after(dv);
  dv.put('sessions/S/roster', deckVote().get('sessions/S/roster'));
  var withDeck = await after(dv);
  eq('Session history, the Excel file and Show chapter are the same with and without the deck', [without.history === withDeck.history, JSON.stringify(without.sheets) === JSON.stringify(withDeck.sheets), without.chapter === withDeck.chapter], [true, true, true]);
  eq('...they show both people with their results, and read nothing of the session itself', [/Casey Vale/.test(without.history) && /Drew Ford/.test(without.history), without.sheets.map(function (s) { return s[0]; }), without.sheets[0][1].slice(4).map(function (r) { return r.join(', '); }),
    /Casey Vale/.test(without.chapter) && /Drew Ford/.test(without.chapter), without.read.filter(function (r) { return /^sessions\//.test(r); })],
    [true, ['Overview', 'Casey Vale', 'Drew Ford'], ['#4 Casey Vale, 1, #4 Casey Vale, Regular Vote, 100% yes · 2 ballots · went on to the next round, 2', '#4 Casey Vale, 2, Round 2, Regular Vote, 100% yes · 1 ballot · needed 75%, 1',
      '#9 Drew Ford, 1, #9 Drew Ford, Regular Vote, 50% yes · 2 ballots · went on to the next round, 2', '#9 Drew Ford, 2, Round 2, Regular Vote, 0% yes · 1 ballot · needed 75%, 1'], true, []]);
  var saved = JSON.stringify(dv.get('sessionHistory/S'));
  await other2.click('btn-end-session');
  eq('End session in another tab that still had it open: said to be over, the same history, and the deck put back above is gone again', [/already ended/.test(other2.alert), JSON.stringify(dv.get('sessionHistory/S')) === saved, left(dv)], [true, true, OVER]);
  eq('no way back into it is offered', [look(await tab(dv, pc)), look(await tab(dv, pc, null, '#vote=S')), pc.all], [SETUP, SETUP, {}]);

  // The end fails half way: nothing is gone, and the next visit of that tab finishes it.
  dv = deckVote(); mine = storage(); p = await tab(dv, pc, mine, '#vote=S');
  dv.fails = function (kind, at, v) { return kind === 'update' && !at && Object.keys(v || {}).some(function (k) { return /^sessionHistory/.test(k); }); };
  await p.click('btn-end-session');
  eq('the end is refused half way: the deck and the ballots are all still there', [/Reload this page to try again/.test(p.alert), left(dv)], [true, BEFORE]);
  dv.fails = false;
  await tab(dv, pc, mine);
  eq('the next visit finishes it: both gone at once', left(dv), OVER);

  // A phone and the Regent display that are open when it ends, with the photos on the screen or with the deck still on its way.
  function step(x) { return ['step-enter-code', 'step-waiting', 'step-vote', 'step-kicked', 'step-ended'].filter(function (s) { return !x.hidden(s); }); }
  async function open(late) {
    var d = deckVote(), chair = await tab(d, pc, storage(), '#vote=S'), phone = storage();
    d.live = true; d.put('.info/connected', true); d.put('sessions/S/currentPollIndex', 1); d.put('sessions/S/polls/p2/votes/BR', null); d.put('sessions/S/polls/p2/hasVoted/BR', null);
    phone.setItem('voting_session', JSON.stringify({ sid: 'S' }));
    if (late) d.stalled = function (kind, at) { return kind === 'once' && at === 'sessions/S/roster'; };
    var v = await join('voting', d, phone), r = await join('regent', d, storage());
    var was = [step(v), v.all('.candidate-photo').length, r.hidden('regent-board'), r.all('#regent-candidate img').length];
    await chair.click('btn-end-session');
    d.resume(); await OP.settle();
    return [was, left(d), step(v), phone.all, r.hidden('regent-board'), r.hidden('regent-session-ended'), step(await join('voting', d, phone))];
  }
  eq('the vote ends with a phone and the Regent display open on it: both say it is over, and the phone is back at the code when it reloads', await open(), [[['step-vote'], 1, false, 1], OVER, ['step-ended'], {}, true, false, ['step-enter-code']]);
  eq('...the same while they still wait for the deck: it is gone by the time they are answered', await open(true), [[['step-vote'], 0, false, 0], OVER, ['step-ended'], {}, true, false, ['step-enter-code']]);

  // ── Session history: what is green ──
  var html = src('history.html'), a = html.indexOf('    var esc = PortalDb.esc, typeLabel'), b = html.indexOf('    /** Rename a past session');
  eq('the code of Session history was found', a > 0 && b > a, true);
  var ctx = { console: console, document: {} }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(src('js/db.js'), ctx);
  vm.runInContext(html.slice(a, b) + '\nthis.analyzeSession = analyzeSession; this.renderCandidate = renderCandidate;', ctx);
  /** The chips of one person: [class, text] for each round, then what the page says about each. polls: [yes, no, more fields] */
  function chips(polls) {
    var all = {};
    polls.forEach(function (x, i) { all['p' + i] = Object.assign({ name: '#7 Robin Hale', type: 'regular', options: ['Yes', 'No', 'Abstain'], round: i + 1, aggregation: { optionCounts: { Yes: x[0], No: x[1], Abstain: 2 } } }, x[2]); });
    var out = ctx.renderCandidate(ctx.analyzeSession({ polls: all }).candidates[0]);
    return (out.match(/<span class="chip rchip[^>]*>[^<]*/g) || []).map(function (c) { return [/chip--good/.test(c) ? 'green' : /chip--bad/.test(c) ? 'red' : 'plain', c.replace(/<[^>]*>/, '')]; })
      .concat((out.match(/<p class="rd-line">[^<]*/g) || []).map(function (c) { return c.replace(/<[^>]*>/, ''); }));
  }
  eq('74% yes did not pass', chips([[74, 26]]), [['red', 'R1 74%'], '74% yes · 102 ballots · needed 75%']);
  eq('75% yes passed', chips([[75, 25]]), [['green', 'R1 75%'], '75% yes · 102 ballots · needed 75%']);
  eq('60% yes did not', chips([[6, 4]])[0], ['red', 'R1 60%']);
  eq('a vote with its own mark goes by that', [chips([[6, 4, { threshold: 60 }]]), chips([[8, 2, { threshold: 90 }]])[0], chips([[0, 5, { threshold: 0 }]])[0]],
    [[['green', 'R1 60%'], '60% yes · 12 ballots · needed 60%'], ['red', 'R1 80%'], ['green', 'R1 0%']]);
  eq('nobody voted yes or no: no colour', chips([[0, 0]])[0], ['plain', 'R1 —']);
  /** Several people over several rounds: { name: [chips] } and the lines. rounds: { name: [[yes, no], ...] }, null: not in that round */
  function rounds(people) {
    var all = {}, n = 0;
    Object.keys(people).forEach(function (who) { people[who].forEach(function (x, i) { if (x) all['p' + (++n)] = { name: '#' + n + ' ' + who, type: 'regular', options: ['Yes', 'No'], round: i + 1, aggregation: { optionCounts: { Yes: x[0], No: x[1] } } }; }); });
    var out = {};
    ctx.analyzeSession({ polls: all }).candidates.forEach(function (c) {
      var h = ctx.renderCandidate(c);
      out[c.name] = (h.match(/<span class="chip rchip[^>]*>/g) || []).map(function (k) { return /chip--good/.test(k) ? 'green' : /chip--bad/.test(k) ? 'red' : 'plain'; }).concat((h.match(/<p class="rd-line">[^<]*/g) || []).map(function (l) { return l.replace(/<[^>]*>/, '').split(' · ')[2] || ''; }));
    });
    return Object.keys(people).map(function (who) { return [who].concat(out[who]); });
  }
  eq('two rounds: the first says who went on, whatever its cutoff was; the last one needs 75%', rounds({ Robin: [[16, 4], [17, 3]], Kit: [[12, 8], [14, 6]], Sam: [[9, 11]], Lee: [[18, 2]] }),
    [['Robin', 'green', 'green', 'went on to the next round', 'needed 75%'], ['Kit', 'green', 'red', 'went on to the next round', 'needed 75%'], ['Sam', 'plain', 'not in the next round'], ['Lee', 'plain', 'not in the next round']]);
  eq('a round that was added and never held does not count', rounds({ Robin: [[16, 4], [0, 0]], Kit: [[12, 8], [0, 0]], Sam: [[9, 11]] }),
    [['Robin', 'green', 'plain', 'needed 75%', ''], ['Kit', 'red', 'plain', 'needed 75%', ''], ['Sam', 'red', 'needed 75%']]);
  eq('a next round that stopped half way: whoever was in it did go on', rounds({ Robin: [[16, 4], [17, 3]], Kit: [[15, 5], [0, 0]], Sam: [[6, 14]] }),
    [['Robin', 'green', 'green', 'went on to the next round', 'needed 75%'], ['Kit', 'green', 'plain', 'went on to the next round', ''], ['Sam', 'plain', 'not in the next round']]);
  function custom(options, counts, choices) { return ctx.renderCandidate(ctx.analyzeSession({ voteOptions: choices, polls: { c: { name: '#7 Robin Hale', type: 'regular', options: options, aggregation: { optionCounts: counts } } } }).candidates[0]); }
  eq('Yes and Not yet, or Bid and No, is not a yes or no vote: no colour and no percent of yes', [custom(['Yes', 'Not yet'], { Yes: 3, 'Not yet': 17 }), custom(['Bid', 'No'], { Bid: 17, No: 3 }), custom(null, { Yes: 3, 'Not yet': 17 })]
    .map(function (h) { return /chip--(good|bad)|% yes/.test(h); }), [false, false, false]);
  eq('everybody said yes, or everybody no: still one', [custom(['Yes', 'No'], { Yes: 20 }), custom(null, { Yes: 20, Abstain: 1 }), custom(['Yes', 'No'], { No: 20 })].map(function (h) { return /chip--good/.test(h) ? 'green' : /chip--bad/.test(h) ? 'red' : 'plain'; }), ['green', 'green', 'red']);
  // Decks before September 2026 kept their choices on the session only.
  var IDK = ['Yes', 'No', "I Don't Know"];
  eq('nobody said No and somebody did not know: the choices of the session tell that it is a yes or no vote', [[{ Yes: 19, "I Don't Know": 1 }, IDK], [{ No: 15, "I Don't Know": 5 }, IDK], [{ Yes: 20 }, ['Yes', 'Not yet']]]
    .map(function (v) { var h = custom(null, v[0], v[1]); return [/chip--good/.test(h) ? 'green' : /chip--bad/.test(h) ? 'red' : 'plain', (h.match(/<p class="rd-line">([^<]*)/) || [])[1]]; }),
    [['green', '100% yes · 20 ballots · needed 75%'], ['red', '0% yes · 20 ballots · needed 75%'], ['plain', 'Yes 100% · Not yet 0% · 20 ballots']]);
  var typed = ctx.analyzeSession({ voteOptions: IDK, polls: { a: { name: 'Bid: Robin Hale', type: 'regular', aggregation: { optionCounts: { Yes: 19, "I Don't Know": 1 } } }, e: { name: 'Regent (Robin Hale)', type: 'regular', election: true, options: ['Yes', 'No', 'Abstain'], aggregation: { optionCounts: { Yes: 9, Abstain: 11 } } } } });
  eq('the same for a vote typed by hand, and an election keeps its own count', typed.others.map(function (x) { return ctx.otherPollResult(x.p, x.agg); }), ['100% yes · 20 ballots', 'No majority (needed 11 of 20)']);
  function depledge(yes, no) { return chips([[0, 0, { type: 'pnm_depledge', options: null, aggregation: { yes: yes, no: no } }]]); }
  eq('de-pledging: red from more than half, as on Session control', [depledge(5, 5)[0], depledge(6, 4)], [['green', 'R1 50%'], [['red', 'R1 60%'], '60% yes · 10 ballots']]);
  var quiz = ctx.analyzeSession({ polls: { q: { name: 'Bids', type: 'regular', options: ['Yes', 'No'], candidates: ['Robin Hale', 'Kit Moss'],
    aggregation: { candidateOptions: { a: { name: 'Robin Hale', counts: { Yes: 8, No: 2 } }, b: { name: 'Kit Moss', counts: { Yes: 6, No: 4 } } } } } } });
  eq('one quiz about everybody: each person by the same mark', quiz.candidates.map(function (c) { return [c.name, /chip--good/.test(ctx.renderCandidate(c))]; }), [['Robin Hale', true], ['Kit Moss', false]]);
  var score = ctx.analyzeSession({ polls: { s: { name: 'Prelim', type: 'ranked', candidates: ['Robin Hale'], minimumScore: 5, aggregation: { candidateScores: { a: { name: 'Robin Hale', total: 4, count: 3 } } } } } });
  eq('a scorecard still goes by its cutoff', /chip--bad/.test(ctx.renderCandidate(score.candidates[0])), true);

  // ── Show chapter: which votes are on its Passed / Did not pass list ──
  var cr = src('chapter-results.html'), x = cr.indexOf('    function isYesNoPoll(poll) {'), y = cr.indexOf('    function getYesNoFromRegular');
  eq('the code of Chapter results was found', x > 0 && y > x, true);
  vm.runInContext(cr.slice(x, y) + '\nthis.isYesNoPoll = isYesNoPoll;', ctx);
  eq('Show chapter lists a unanimous vote too (it left them out), not a vote nobody voted in, a quiz or other choices',
    [[{ Yes: 16, No: 4 }, ['Yes', 'No']], [{ Yes: 20 }, ['Yes', 'No']], [{ Yes: 20 }], [{ no: 20, abstain: 1 }], [{}, ['Yes', 'No']], [{ Abstain: 4 }, ['Yes', 'No', 'Abstain']], [{ Lake: 20 }, ['Lake', 'Beach']], [{ Yes: 3, 'Not yet': 17 }]]
      .map(function (v) { return ctx.isYesNoPoll({ options: v[1], aggregation: { optionCounts: v[0] } }); }).concat(ctx.isYesNoPoll({ aggregation: { candidateOptions: {}, optionCounts: { Yes: 1, No: 1 } } })),
    [true, true, true, true, false, false, false, false, false]);

  eq('an election with the choices Yes and No is not on it: it needs more than half of all ballots', [{ Yes: 9, Abstain: 11 }, { Yes: 12, No: 8 }].map(function (c) { return ctx.isYesNoPoll({ election: true, options: ['Yes', 'No', 'Abstain'], aggregation: { optionCounts: c } }); }), [false, false]);
  // The real page. Votes typed by hand keep no choices themselves, only the session does. -> [passed, did not pass, { card: rows }]
  async function chapter(choices, votes) {
    var polls = {}, db = makeDb({ users: { ADM: { name: 'Ada Admin', role: 'admin' } } });
    votes.forEach(function (v, i) { var counts = {}; Object.keys(v[1]).forEach(function (k) { counts[ctx.PortalDb.ballotKey(k)] = v[1][k]; }); polls['p' + i] = Object.assign({ name: v[0], type: 'regular', aggregation: { totalVoters: 20, optionCounts: counts } }, v[2]); });
    db.put('sessionHistory/H', { endedAt: 1, sessionType: 'regular', voteOptions: choices, polls: polls });
    var p = await OP.open('chapter-results', db, 'ADM', { search: '?sid=H', globals: { URL: URL } }), cards = {};
    function texts(s) { return p.all(s).map(function (e) { return e.textContent; }); }
    p.all('.regular-poll-card').forEach(function (c) { cards[DOM.queryAll(c, 'h4')[0].textContent] = DOM.queryAll(c, '.ledger-row').map(function (r) { return r.children[0].textContent + ' ' + r.children[2].textContent; }).join(', '); });
    return [texts('.name-pass'), texts('.name-fail'), cards];
  }
  eq('typed by hand, nobody said No and somebody did not know: on the list with the others', await chapter(IDK, [['Robin', { Yes: 19, "I Don't Know": 1 }], ['Kit', { Yes: 17, No: 3 }], ['Sam', { No: 18, "I Don't Know": 2 }], ['Lee', { "I Don't Know": 4 }]]),
    [['Robin', 'Kit'], ['Sam'], { Lee: "Yes 0, No 0, I Don't Know 4" }]);
  eq('typed by hand with Yes and Not yet: none of them, also when everybody said Yes', await chapter(['Yes', 'Not yet'], [['Robin', { Yes: 20 }], ['Kit', { Yes: 3, 'Not yet': 17 }]]), [[], [], { Robin: 'Yes 20, Not yet 0', Kit: 'Yes 3, Not yet 17' }]);
  eq('choices with a period or a slash read as they were typed, and one nobody picked is there too', await chapter(['Raleigh, N.C.', 'Both / either', 'Neither'], [['Where do we go', { 'Raleigh, N.C.': 12, 'Both / either': 5 }]]),
    [[], [], { 'Where do we go': 'Raleigh, N.C. 12, Both / either 5, Neither 0' }]);
  eq('an election with Yes and No on the page: its own card', await chapter(null, [['Regent (Robin Hale)', { Yes: 9, Abstain: 11 }, { election: true, options: ['Yes', 'No', 'Abstain'] }]]), [[], [], { 'Regent (Robin Hale)': 'Yes 9, No 0, Abstain 11' }]);

  // ── The Excel files: the tool comes when Export is pressed (PortalAuth.loadTool, scripts/wall-tests.js) ──
  /** A pretended loader and tool: asked ([tool, words on the button]), come(i) and gone(i) answer it, books ({ file: sheet names }). */
  function excel() {
    var x = { asked: [], waits: [], books: {} };
    var tool = { utils: { book_new: function () { return []; }, aoa_to_sheet: function (a) { return a; }, book_append_sheet: function (b, s, n) { b.push(n); } }, writeFile: function (b, f) { x.books[f] = b; } };
    x.auth = { loadTool: function (key, btn) { x.asked.push([key, btn && btn.textContent]); return new Promise(function (ok, no) { x.waits.push([ok, no]); }); } };
    x.come = function (i) { x.waits[i][0](tool); return OP.settle(); }; x.gone = function (i) { x.waits[i][1](new Error('The Excel tool could not be loaded.')); return OP.settle(); };
    return x;
  }
  db = world(); var ex = excel(), me = { uid: 'ADM', role: 'admin', name: 'Ada Admin' };
  ex.auth.requireStandards = ex.auth.requireAdmin = function () { return Promise.resolve(me); };
  p = await OP.open('standards', db, 'ADM', { auth: ex.auth, globals: { localStorage: storage(), sessionStorage: storage() }, before: function (box) { box.firebase.auth = function () { return { currentUser: { uid: 'ADM' } }; }; } });
  await start(p, 'export'); eq('Session control opens without the Excel tool', ex.asked, []);
  await p.click('btn-export-excel'); eq('Export asks for it, with the button that waits', ex.asked, [['xlsx', 'Export session to Excel']]);
  await ex.gone(0); eq('it does not come: said, and no file', [p.alert, ex.books], ['The Excel tool could not be loaded.', {}]);
  await p.click('btn-export-excel'); await ex.come(1); eq('the next press: the file', Object.keys(ex.books).map(function (f) { return ex.books[f][0]; }), ['Overview']);
  db = world(); db.put('sessionHistory/H', { endedAt: '2026-12-01T01:00:00Z', sessionTitle: 'Bids', polls: { a: { name: '#7 Robin Hale', type: 'regular', options: ['Yes', 'No'], aggregation: { optionCounts: { Yes: 8, No: 2 } } } } });
  ex = excel(); ex.auth.requireAdmin = function () { return Promise.resolve(me); };
  var plain = db.ref; db.ref = function (at) { var r = plain(at), once = r.once; r.once = function (t, f, no) { var a = once.call(r, t); if (f) a.then(f, no); return a; }; return r; };   // this page reads with a callback
  p = await OP.open('history', db, 'ADM', { auth: ex.auth }); eq('Session history opens without it too', [p.all('.export-btn').length, ex.asked], [1, []]);
  p.all('.export-btn')[0].closest = function () { return this; };   // the card asks what was pressed with a list the test DOM does not know
  await p.click(p.all('.export-btn')[0]); await ex.gone(0); eq('Export asks for it; it does not come: said, and no file', [ex.asked, p.alert, ex.books], [[['xlsx', 'Export Excel']], 'The Excel tool could not be loaded.', {}]);
  await p.click(p.all('.export-btn')[0]); await ex.come(1); eq('the next press: the file of that vote', Object.keys(ex.books).map(function (f) { return ex.books[f][0]; }), ['Overview']);
  // A name with an apostrophe and signs that HTML writes in another way: on the page escaped, in the file as it was typed
  db = world(); db.put('sessionHistory/H', { endedAt: '2026-12-01T01:00:00Z', sessionTitle: 'Elections', polls: { a: { name: 'Scribe', type: 'regular', election: true, position: 'Scribe', options: ['Sean O\'Brien', 'Kit <"M&M"> Moss'], aggregation: { optionCounts: { 'Sean O\'Brien': 8, 'Kit <"M&M"> Moss': 2 } } } } });
  var rows = []; ex = { XLSX: { utils: { book_new: function () { return []; }, aoa_to_sheet: function (a) { rows = rows.concat(a); return a; }, book_append_sheet: function () {} }, writeFile: function () {} } };
  plain = db.ref; db.ref = function (at) { var r = plain(at), once = r.once; r.once = function (t, f, no) { var a = once.call(r, t); if (f) a.then(f, no); return a; }; return r; };
  p = await OP.open('history', db, 'ADM', { auth: { requireAdmin: function () { return Promise.resolve(me); }, loadTool: function () { return Promise.resolve(ex.XLSX); } } });
  p.all('.export-btn')[0].closest = function () { return this; }; await p.click(p.all('.export-btn')[0]);
  eq('an apostrophe in a name: the Excel file has it as typed', [/Sean O'Brien/.test(JSON.stringify(rows)), /&#39;|&amp;|&lt;|&quot;/.test(JSON.stringify(rows))], [true, false]);

  // The three places that say whether a yes or no vote passed use the same mark when a vote has none of its own.
  eq('Session control, Chapter results and Session history: 75% each', [/p\.threshold != null \? p\.threshold : 75/.test(src('js/standards.js')), /isNaN\(threshold\)\) threshold = 75/.test(cr), /p\.threshold != null \? p\.threshold : 75/.test(html)], [true, true, true]);

  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exitCode = 1;
})();
