#!/usr/bin/env node
/**
 * Tests the secret ballot: every vote keeps totals only, never who voted what.
 * - portal/js/db.js helpers (savedTotals, ballotCount, optionShares, candidateTotals, the score spread)
 * - portal/history.html reads results from totals and never prints a voter's name
 * - portal/js/standards.js saves no per-voter records and deletes every ballot at the end, and the photo deck with them
 * db.js and the history script run in a vm with no Firebase, so nothing touches the live database.
 * All names are invented.
 * Usage: node scripts/secret-ballot-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var ctx = { console: console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'portal/js/db.js'), 'utf8'), ctx, { filename: 'portal/js/db.js' });
var D = ctx.PortalDb;

var pass = 0, fail = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('OK   ' + label); }
  else { fail++; console.log('FAIL ' + label + '\n     got      ' + a + '\n     expected ' + e); }
}
function ok(cond, label) { eq(!!cond, true, label); }
function plain(x) { return JSON.parse(JSON.stringify(x)); }

// ── The score spread survives without the ballots ──
var rankedVotes = {
  u1: { vote: { 'Casey Vale': 2, 'Drew Ford Jr.': -1 } },
  u2: { vote: { 'Casey Vale': 2, 'Drew Ford Jr.': 0 } },
  u3: { vote: { 'Casey Vale': -2 } }
};
var ra = plain(D.computeAggregation('ranked', rankedVotes, ['Casey Vale', 'Drew Ford Jr.']));
eq(ra.candidateScores['Casey Vale'], { name: 'Casey Vale', total: 2, count: 3, dist: { s2: 2, 's-2': 1 } }, 'ranked totals keep how many gave each score');
eq(ra.candidateScores['Drew Ford Jr_'].dist, { 's-1': 1, s0: 1 }, 'the spread is stored under the storage-safe name key');
ok(Object.keys(ra.candidateScores['Casey Vale'].dist).every(function (k) { return /^s-?\d$/.test(k); }), 'spread keys are never plain numbers (Firebase would turn them into an array)');
var ct = D.candidateTotals({ type: 'ranked', candidates: ['Casey Vale', 'Drew Ford Jr.'] }, ra, 'Drew Ford Jr.');
eq([ct.kind, ct.total, ct.count, ct.avg, ct.dist], ['score', -1, 2, -0.5, { '2': 0, '1': 0, '0': 1, '-1': 1, '-2': 0 }], 'a candidate\'s score, average and spread come from the totals');
eq(D.candidateTotals({ type: 'ranked', candidates: ['Casey Vale'] }, { candidateScores: { 'Casey Vale': { name: 'Casey Vale', total: 3, count: 2 } } }, 'Casey Vale').dist,
  null, 'totals saved before the spread existed show no spread instead of a wrong one');

// ── Odd ballots never produce an illegal Firebase key ──
var odd = plain(D.computeAggregation('ranked', { a: { vote: { 'Casey Vale': 1.5 } }, b: { vote: { 'Casey Vale': 'x' } }, c: { vote: { 'Casey Vale': 2 } } }, ['Casey Vale']));
eq(odd.candidateScores['Casey Vale'], { name: 'Casey Vale', total: 3.5, count: 3, dist: { s0: 1, s2: 1 } },
  'a score that is not a scorecard step counts in the total but gets no spread key (no "s1.5"); junk counts as 0, as before');
var na = plain(D.computeAggregation('regular', { a: { vote: { 'Casey Vale': 'N/A' } }, b: { vote: { 'Casey Vale': 'Yes' } } }, ['Casey Vale']));
ok(JSON.stringify(na).indexOf('N/A') === -1 || !/"N\/A":/.test(JSON.stringify(na)), 'a custom option like "N/A" is stored under a legal key');
var naCounts = D.candidateOptionRows(na, ['Casey Vale'], ['Yes', 'No', 'N/A']).rows[0].counts;
eq([naCounts.Yes, naCounts['N/A'], Object.keys(naCounts).length], [1, 1, 2], 'the quiz table reads it back as "N/A"');
eq(D.candidateTotals({ type: 'regular', candidates: ['Casey Vale'], options: ['Yes', 'No', 'N/A'] }, na, 'Casey Vale').counts,
  { Yes: 1, No: 0, 'N/A': 1 }, 'history reads it back as "N/A" too');
eq(D.candidateOptionRows({ candidateOptions: { 'Casey Vale': { name: 'Casey Vale', counts: { Yes: 2, No: 1 } } } }, ['Casey Vale'], ['Yes', 'No']).rows[0].yesPct,
  67, 'quiz totals saved before this change still read the same');

// ── Saved totals: legacy per-voter records are only counted ──
var legacy = { type: 'regular', options: ['Yes', 'No'], voters: { a: { name: 'Robin Hale', vote: 'Yes' }, b: { name: 'Kit Moss', vote: 'No' }, c: { name: 'Lee Park', vote: 'Yes' } },
  aggregation: { optionCounts: { Yes: 1 } } };
eq(plain(D.savedTotals(legacy)).optionCounts, { Yes: 2, No: 1 }, 'old history with per-voter records: totals are counted from them');
eq(D.savedTotals({ type: 'regular', aggregation: { optionCounts: { Yes: 4 } } }), { optionCounts: { Yes: 4 } }, 'new history: the saved totals as they are');
eq(D.savedTotals({ type: 'regular' }), {}, 'no totals at all: empty, no crash');

// ── Ballot counts ──
eq(D.ballotCount({ ballots: 7, voters: { a: 1 } }), 7, 'a saved ballot count wins');
eq(D.ballotCount(legacy), 3, 'old history: one ballot per voter record');
eq(D.ballotCount({ votes: { a: {}, b: {} } }), 2, 'live poll: one ballot per vote');
eq(D.ballotCount({}, { totalVoters: 9 }), 9, 'from totals: totalVoters');
eq(D.ballotCount({}, { optionCounts: { Yes: 3, No: 2 } }), 5, 'from totals: option counts added up');
eq(D.ballotCount({}, { yes: 3, no: 1, abstain: 2 }), 6, 'from totals: yes, no and abstain added up');

// ── Shares ──
var sh = D.optionShares({ 'Jordan Reyes Jr_': 3, Yes: 1 }, ['Yes', 'No', 'Jordan Reyes Jr.']);
eq(sh.rows.map(function (r) { return r.option + ':' + r.votes + ':' + r.pct; }), ['Yes:1:25', 'No:0:0', 'Jordan Reyes Jr.:3:75'],
  'shares follow the option order, decode storage-safe keys and are whole percents');
eq(D.optionShares({ Maybe: 2, constructor: 1 }, ['Yes']).rows.map(function (r) { return r.option; }), ['Yes', 'Maybe', 'constructor'],
  'a choice not in the list is added after it (even an odd name)');
eq(D.optionShares(null, null), { total: 0, rows: [] }, 'nothing at all: no rows');

// ── One candidate's options ──
var quizAgg = plain(D.computeAggregation('regular', { a: { vote: { 'Casey Vale': 'Yes', 'Drew Ford Jr.': 'No' } }, b: { vote: { 'Casey Vale': 'No' } } },
  ['Casey Vale', 'Drew Ford Jr.']));
eq(D.candidateTotals({ type: 'regular', candidates: ['Casey Vale', 'Drew Ford Jr.'], options: ['Yes', 'No'] }, quizAgg, 'Casey Vale').counts,
  { Yes: 1, No: 1 }, 'self-paced quiz: that candidate\'s counts');
var mixed = plain(D.computeAggregation('regular', { a: { vote: 'Yes' }, b: { vote: 'Yes' } }, ['Casey Vale']));
eq(D.candidateTotals({ type: 'regular', candidates: ['Casey Vale'], options: ['Yes', 'No'] }, mixed, 'Casey Vale').counts,
  { Yes: 2, No: 0 }, 'a one-candidate poll with plain Yes/No ballots reads them (not the empty per-candidate table)');
eq(D.candidateTotals({ type: 'pnm_vote' }, { yes: 5, no: 1, abstain: 0 }, 'Casey Vale').counts, { yes: 5, no: 1 }, 'yes / no / abstain poll types');

// ── The history page: results from totals, never a voter's name ──
var hist = fs.readFileSync(path.join(root, 'portal/history.html'), 'utf8');
var script = (hist.match(/<script>\n([\s\S]*?)<\/script>/) || [])[1] || '';
ok(script.length > 0, 'history.html has its page script');
ok(!/=>|`|^\s*(let|const|class)\s/m.test(script), 'the history page script is plain ES5');
var hctx = { console: console, PortalDb: D };
vm.createContext(hctx);
var from = script.indexOf('    var esc = PortalDb.esc, typeLabel'), to = script.indexOf('    var sessionDataCache');
vm.runInContext(script.slice(from, to) + '\nthis.analyzeSession = analyzeSession; this.renderCandidate = renderCandidate; this.renderOtherPoll = renderOtherPoll;', hctx);

var session = { polls: {
  p1: { name: '#1 Casey Vale', type: 'regular', options: ['Yes', 'No'], rosterIndex: 0, round: 1,
        voters: { a: { name: 'Robin Hale', vote: 'Yes' }, b: { name: 'Kit Moss', vote: 'Yes' }, c: { name: 'Lee Park', vote: 'No' } } },
  p2: { name: 'Round 2', type: 'ranked', candidates: ['Casey Vale', 'Drew Ford Jr.'], round: 2, minimumScore: 1,
        voters: { a: { name: 'Robin Hale', vote: { 'Casey Vale': 2, 'Drew Ford Jr_': -2 } }, b: { name: 'Kit Moss', vote: { 'Casey Vale': 1 } } } },
  p3: { name: 'Motion to move the meeting', type: 'regular', options: ['Yes', 'No'],
        voters: { a: { name: 'Robin Hale', vote: 'No' }, b: { name: 'Kit Moss', vote: 'Yes' }, c: { name: 'Lee Park', vote: 'Yes' }, d: { name: 'Sam Ortiz', vote: 'Yes' } } }
} };
var migrated = plain(session);
Object.keys(migrated.polls).forEach(function (pid) {
  var p = migrated.polls[pid];
  p.aggregation = plain(D.computeAggregation(p.type, p.voters, p.candidates));
  p.ballots = Object.keys(p.voters).length; p.secret = true; delete p.voters;
});
function digest(a) {
  return { ballots: a.maxBallots, others: a.others.length, cands: a.candidates.map(function (c) {
    return c.name + '|' + c.rounds.map(function (r) { return r.kind === 'score' ? r.total + '/' + r.count + '/' + D.SCORE_STEPS.map(function (k) { return r.dist[String(k)]; }).join(' ') : r.stats.pct + '%/' + r.stats.total; }).join(',');
  }) };
}
var before = digest(hctx.analyzeSession(session)), after = digest(hctx.analyzeSession(migrated));
eq(after, before, 'old history (per-voter records) and cleaned history (totals only) show the same results');
eq(after.cands, ['Casey Vale|67%/3,3/2/1 1 0 0 0', 'Drew Ford Jr.|-2/1/0 0 0 0 1'],
  'per candidate: yes % in round 1, score and spread in round 2');
var a1 = hctx.analyzeSession(session);
var html = a1.candidates.map(hctx.renderCandidate).join('') + a1.others.map(hctx.renderOtherPoll).join('');
ok(['Robin Hale', 'Kit Moss', 'Lee Park', 'Sam Ortiz'].every(function (n) { return html.indexOf(n) === -1; }),
  'even with old per-voter records, the page never prints a voter\'s name');
ok(html.indexOf('75% yes') !== -1 && html.indexOf('4 ballots') !== -1, 'other votes show the yes % and the ballot count');

vm.runInContext(script.slice(script.indexOf('    function yesNoStats'), script.indexOf('    function analyzeSession')) + '\nthis.yesNoStats = yesNoStats;', hctx);
eq(hctx.yesNoStats({ Yes: 0, No: 0, Abstain: 2 }).hasYN, false, 'a poll with no Yes or No votes gets a neutral chip, not a red 0%');
var mixedHtml = hctx.renderOtherPoll({ p: { name: 'Motion', type: 'regular', options: ['Yes', 'No', 'Abstain'] },
  agg: { optionCounts: { Yes: 2, Abstain: 2 } } });
ok(mixedHtml.indexOf('100% yes') !== -1 && /Yes<\/span>.*?100%/.test(mixedHtml) && mixedHtml.indexOf('Not counted in the yes %: Abstain 2 ballots') !== -1,
  'with Abstain votes, the Yes bar matches the "% yes" headline and Abstain is listed as not counted');

// ── Year groups, rename and label ──
ok(/function sessionYear\(s\)/.test(script) && script.indexOf("group.className = 'year-group'") !== -1 && script.indexOf('if (i === 0) group.open = true;') !== -1,
  'history is grouped by year, newest year open');
ok(script.indexOf("update({ sessionTitle: title || null, label: label || null })") !== -1, 'Edit saves the new name and label (empty clears them)');
var yctx = { console: console };
vm.createContext(yctx);
vm.runInContext(script.slice(script.indexOf('    function sessionYear'), script.indexOf('    function updateYearCount')) + '\nthis.sessionYear = sessionYear;', yctx);
eq([yctx.sessionYear({ endedAt: '2026-11-09T20:00:00.000Z' }), yctx.sessionYear({ createdAt: Date.UTC(2025, 5, 1) }), yctx.sessionYear({})],
  ['2026', '2025', 'Undated'], 'a session\'s year comes from when it ended (or was created)');

// ── Standards: no per-voter record, no live totals, every ballot deleted at the end ──
var std = fs.readFileSync(path.join(root, 'portal/js/standards.js'), 'utf8');
ok(std.indexOf('pollSnap.voters') === -1 && std.indexOf('secret: true') !== -1, 'the history snapshot keeps no per-voter records');
var endFn = std.slice(std.indexOf('function endSessionNow'), std.indexOf('// ── Add poll ──'));
ok(endFn.indexOf('sessionByCode') === -1 && /return finishEnding\(savingSid, savingCode\)\.then\(function\(\) \{\s*clearSavedSessionFor\(savingSid\);/.test(endFn),
  'End session keeps the code and the saved session until the history is saved and the ballots are deleted');
ok(endFn.indexOf("immediateUpdates['sessions/' + savingSid + '/meta/endedAt'] = new Date().toISOString();") !== -1,
  'End session records when it ended, so a later finish keeps the right date');
var upd = std.slice(std.indexOf('function updateResults'), std.indexOf('function renderRankedResults'));
ok(/if \(p\.status !== 'closed'\) \{[\s\S]*?return;\s*\}/.test(upd), 'while a poll is open, Standards sees the ballot count only');
ok(upd.indexOf('decodeBallot') === -1 && upd.indexOf('getName') === -1, 'the live results never list a brother next to a vote');
var snapFn = std.slice(std.indexOf('function buildSessionSnapshot'), std.indexOf('function computeResult'));
ok(/var useSaved = p\.status === 'closed' && !!p\.aggregation;/.test(snapFn), 'a closed poll keeps the totals from when it closed (a late ballot cannot change the record)');
ok(/Reload this page to try again/.test(endFn), 'if ending does not finish, Standards is told how to finish it');
var endOnce = std.slice(std.indexOf('function endSession()'), std.indexOf('function finishEnding'));
ok(/finishEnding\(checkSid, checkCode\)\.then\(function\(\) \{\s*clearSavedSessionFor\(checkSid\);/.test(endOnce) && std.indexOf('dropLeftoverBallots') === -1,
  'End session on an already-ended session finishes whatever did not complete');
ok(/if \(status === 'ended'\) \{[\s\S]*?finishEnding\(saved\.sid, saved\.code\)\.then\(function\(\) \{\s*clearSavedSessionFor\(saved\.sid\);/.test(std),
  'reloading the Standards page finishes a session this tab ended but could not finish');
ok(/if \(statusSnap\.val\(\) === 'ended'\) \{[\s\S]*?return finishEnding\(existingSid, code\)\.then\(function\(\) \{\s*return createNewSession\(code, uid\);\s*\}, function\(err\) \{/.test(std),
  'entering the code of an unfinished ended session finishes it first, and reuses the code only if that worked');
var csf = std.slice(std.indexOf('function clearSavedSessionFor'), std.indexOf('function endSessionNow'));
ok(/if \(saved && saved\.sid === sid\) clearSavedSession\(\);/.test(csf), 'a finish never clears the saved entry of a newer session');
var stdHtml = fs.readFileSync(path.join(root, 'portal/standards.html'), 'utf8');
ok(stdHtml.indexOf('Who voted what') === -1 && stdHtml.indexOf('results-voters') === -1, 'the "Who voted what" table is gone from Standards');
var exp = std.slice(std.indexOf('function exportExcel'), std.indexOf('// ── Real-time listeners'));
ok(exp.indexOf("'Brother'") === -1 && !/voters\[|p\.voters/.test(exp), 'the Standards export has no Brother / Vote columns');
ok(/var liveStatus = \(pollsMeta\[pid\] \|\| \{\}\)\.status;\s*if \(liveStatus !== 'closed'\) \{/.test(exp), 'the Standards export shows no totals for a poll that has not closed');
var authSrc = fs.readFileSync(path.join(root, 'portal/js/auth.js'), 'utf8');
var store = {}, keys = function () { return Object.keys(store); };
var fakeLs = { get length() { return keys().length; }, key: function (i) { return keys()[i]; }, removeItem: function (k) { delete store[k]; } };
store = { 'pending_s1_p1': '{}', 'quiz_s1_p2': '{}', voting_session: '{}', 'pledge_week_P1_spring_2027_pc_2027-02-08': '{}', 'portal-theme': 'dark' };
var actx = { window: { localStorage: fakeLs } };
vm.createContext(actx);
vm.runInContext(authSrc.slice(authSrc.indexOf('  function clearSavedVotes'), authSrc.indexOf('  /**', authSrc.indexOf('  function clearSavedVotes'))) + '\nclearSavedVotes();', actx);
eq(keys(), ['portal-theme'], 'signing out removes unsent picks, quiz progress and an unsent weekly form from the phone, nothing else');
ok(/function signOut\(\) \{\s*clearSavedVotes\(\);/.test(authSrc), 'sign-out calls it');
var dbSrc = fs.readFileSync(path.join(root, 'portal/js/db.js'), 'utf8');
var sec = dbSrc.slice(dbSrc.indexOf('// ── Secret ballot ──'), dbSrc.indexOf('global.PortalDb'));
ok(sec.length > 0 && !/=>|`|^\s*(let|const|class)\s/m.test(sec), 'the db.js secret ballot helpers are plain ES5');


// ── Rules: no ballot in an ended session ──
var rules = JSON.parse(fs.readFileSync(path.join(root, 'firebase-database.rules.json'), 'utf8')).rules;
var pollRules = rules.sessions.$sessionId.polls.$pollId;
var ENDED = "root.child('sessions').child($sessionId).child('meta').child('status').val() !== 'ended'";
ok([pollRules.votes.$voteUid['.validate'], pollRules.hasVoted.$uid['.validate'], pollRules.progress.$uid['.validate']].every(function (r) { return r.slice(-ENDED.length) === ENDED && r.indexOf('||') === -1; }),
  'a .validate rule (which a higher .write grant cannot override, so admins too) refuses a ballot, hasVoted or progress in an ended session');

// ── voting.js: picks kept on the phone go when the session ends ──
var votingSrc = fs.readFileSync(path.join(root, 'portal/js/voting.js'), 'utf8');
store = { 'pending_s1_p1': '{}', 'quiz_s1_p2': '{}', 'pending_s10_p1': '{}', 'quiz_s2_p1': '{}', voting_session: '{}', 'portal-theme': 'dark' };
var vctx = { window: { localStorage: fakeLs } };
vm.createContext(vctx);
vm.runInContext('function store() { return window.localStorage; }\n' +
  votingSrc.slice(votingSrc.indexOf('  function clearSessionPicks'), votingSrc.indexOf('  function getSavedVotingSession')) + '\nclearSessionPicks("s1");', vctx);
eq(keys().sort(), ['pending_s10_p1', 'portal-theme', 'quiz_s2_p1', 'voting_session'], 'when a session ends, only that session\'s saved picks are removed from the phone');
var lse = votingSrc.slice(votingSrc.indexOf('function listenForSessionEnd'), votingSrc.indexOf('// ── Poll listening'));
ok(lse.indexOf('clearSessionPicks(sid);') !== -1 && lse.indexOf('clearTimeout(progressTimer);') !== -1, 'the session-end listener removes them and stops an unsent progress note');
var kick = votingSrc.slice(votingSrc.indexOf('function listenForKick'), votingSrc.indexOf('function listenForSessionEnd'));
ok(kick.indexOf('clearSessionPicks(sid);') !== -1, 'a brother removed from the session loses the saved picks too');

// ── finishEnding: one atomic write saves history and deletes every ballot ──
function fakeDb(tree, failPath) {
  var calls = [];
  function at(p) { return String(p || '').split('/').filter(Boolean).reduce(function (n, k) { return n == null ? null : n[k]; }, tree); }
  return { calls: calls, ref: function (p) { return {
    once: function () {
      if (failPath && String(p).indexOf(failPath) !== -1) return Promise.reject(new Error('denied'));
      var v = at(p); v = v === undefined || v === null ? null : JSON.parse(JSON.stringify(v));
      return Promise.resolve({ val: function () { return v; }, exists: function () { return v !== null; } });
    },
    update: function (u) { calls.push(JSON.parse(JSON.stringify(u))); return Promise.resolve(); },
    transaction: function (fn) { var next = fn(at(p) === undefined ? null : at(p)); calls.push({ tx: p, value: next === undefined ? null : next }); return Promise.resolve(); }
  }; } };
}
var endSrc = std.slice(std.indexOf('  // cb(snapshot, failed, pollIds)'), std.indexOf('  // ── End session ──')) +
  std.slice(std.indexOf('  // Secret ballot: finishes ending'), std.indexOf('  function endSessionNow'));
ok(std.indexOf('  // cb(snapshot, failed, pollIds)') !== -1 && std.indexOf('  // Secret ballot: finishes ending') !== -1 && /function buildSessionSnapshot[\s\S]*function computeResult[\s\S]*function finishEnding[\s\S]*function clearSavedSessionFor/.test(endSrc),
  'the end-session code the tests run was found in standards.js');
function runFinish(tree, failPath, code) {
  var fctx = { console: console, Promise: Promise, JSON: JSON, PortalDb: D, sessionType: null, voteOptions: [], db: fakeDb(tree, failPath) };
  vm.createContext(fctx);
  vm.runInContext(endSrc + '\nthis.finishEnding = finishEnding;', fctx);
  return fctx.finishEnding('S1', code === undefined ? 'ABCD' : code).then(function () { return { ok: true, calls: fctx.db.calls }; },
    function (err) { return { ok: false, err: err.message, calls: fctx.db.calls }; });
}
function liveTree() {
  return {
    sessions: { S1: { meta: { status: 'ended', createdAt: 1, endedAt: '2026-11-09T20:00:00.000Z', sessionType: 'regular' }, pollOrder: ['P1', 'P2'],
      roster: [{ number: 1, name: 'Casey Rowe', photo: 'data:image/jpeg;base64,AAAA', gpa: '3.4', major: 'Civil', heardVia: 'a friend' }], polls: {
      P1: { name: 'Bid: Casey Rowe', type: 'rush_bid', status: 'open', votes: { u1: { vote: 'yes' }, u2: { vote: 'no' }, u3: { vote: 'yes' } }, hasVoted: { u1: true, u2: true, u3: true }, progress: { u1: { answered: 1 } } },
      P2: { name: 'Motion', type: 'motion', status: 'closed', aggregation: { yes: 2, no: 1, abstain: 0, totalVoters: 3 }, votes: { u1: { vote: 'yes' }, u2: { vote: 'yes' }, u3: { vote: 'no' }, u4: { vote: 'yes' } }, hasVoted: { u4: true } },
      P3: { name: 'Off the queue', type: 'motion', status: 'open', votes: { u5: { vote: 'no' } }, hasVoted: { u5: true } },
      P4: { name: 'Stray', type: 'motion', status: 'upcoming', hasVoted: { u6: true } }
    } } },
    sessionByCode: { ABCD: 'S1' }
  };
}
var asyncTests = runFinish(liveTree()).then(function (r) {
  var u = r.calls[0] || {};
  ok(r.ok && r.calls.length === 2 && !r.calls[0].tx, 'ending writes once (history and the deletion together, or nothing), then releases the code');
  var h = u['sessionHistory/S1'] || { polls: {} };
  eq([h.polls.P1 && h.polls.P1.aggregation.yes, h.polls.P1 && h.polls.P1.ballots, h.polls.P1 && h.polls.P1.secret], [2, 3, true], 'history keeps an open poll\'s totals from its ballots');
  eq(h.polls.P2 && [h.polls.P2.aggregation.yes, h.polls.P2.ballots], [2, 3], 'a closed poll keeps the totals from when it closed, not a late ballot');
  ok(JSON.stringify(h).indexOf('u1') === -1 && JSON.stringify(h).indexOf('voters') === -1, 'history names nobody');
  eq(h.endedAt, '2026-11-09T20:00:00.000Z', 'history keeps the time the session ended, not the time it was finished');
  ok(h.polls.P3 && h.polls.P3.ballots === 1 && u['sessions/S1/polls/P3/votes'] === null, 'a poll missing from the queue that holds ballots is saved and its ballots deleted too');
  ok(!h.polls.P4 && u['sessions/S1/polls/P4/hasVoted'] === null && !u.hasOwnProperty('sessions/S1/polls/P4/status'), 'a never-run poll stays out of history, but any who-voted list on it is deleted');
  ok(['P1', 'P2'].every(function (pid) { var b = 'sessions/S1/polls/' + pid + '/';
    return u.hasOwnProperty(b + 'votes') && u[b + 'votes'] === null && u[b + 'hasVoted'] === null && u[b + 'progress'] === null && u[b + 'status'] === 'closed'; }),
    'the same write deletes every poll\'s ballots, who voted and progress, and closes the poll');
  eq(u['sessions/S1/polls/P1/aggregation'], h.polls.P1.aggregation, 'the poll keeps the same totals as history');
  eq(u['sessions/S1/roster'], null, 'the same write deletes the deck with the photos, grades and test results');
  ok(!/base64|3\.4|Civil|a friend/.test(JSON.stringify(h)), 'and nothing of it goes into the history');
  ok(!u.hasOwnProperty('sessionByCode/ABCD') && r.calls[1] && r.calls[1].tx === 'sessionByCode/ABCD' && r.calls[1].value === null, 'the code is released after the write');
  var t = liveTree(); t.sessionByCode.ABCD = 'S2';
  return runFinish(t);
}).then(function (r) {
  ok(r.ok && r.calls[1] && r.calls[1].value === 'S2', 'a code already reused by a newer session is left alone (checked when it is released)');
  var t = liveTree();
  t.sessionHistory = { S1: { endedAt: 'x', sessionTitle: 'Fall bids', label: 'Bid vote', polls: { P1: { name: 'Bid: Casey Rowe', aggregation: { yes: 2, no: 1, abstain: 0 }, ballots: 3, secret: true } } } };
  return runFinish(t);
}).then(function (r) {
  var u = r.calls[0] || {};
  ok(r.ok && !u.hasOwnProperty('sessionHistory/S1') && u.hasOwnProperty('sessionHistory/S1/polls/P2') && !u.hasOwnProperty('sessionHistory/S1/polls/P1'),
    'finishing again keeps the saved history (name, label) and adds only the polls it is missing');
  ok(u['sessions/S1/polls/P1/votes'] === null && u['sessions/S1/polls/P2/votes'] === null && u['sessions/S1/roster'] === null, 'and still deletes every ballot left, and the deck');
  return runFinish(liveTree(), 'S1/polls');
}).then(function (r) {
  ok(!r.ok && r.calls.length === 0 && /the session could not be read, so nothing was saved or deleted/.test(r.err),
    'if the polls cannot be read, nothing is saved or deleted, and the reason is given');
  return runFinish(liveTree(), 'pollOrder');
}).then(function (r) {
  ok(!r.ok && r.calls.length === 0 && /the session could not be read/.test(r.err), 'the same if the session cannot be read');
});

asyncTests.then(function () {
  console.log('\n' + (fail ? fail + ' FAILED, ' : 'All ') + pass + ' tests passed');
  if (fail) process.exitCode = 1;
}, function (err) { console.log('FAIL the async tests threw: ' + (err && err.stack || err)); process.exitCode = 1; });
