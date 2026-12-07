#!/usr/bin/env node
/**
 * Tests the election helpers in portal/js/db.js (PortalDb.parseSlate, electionTally, runoffChoices) and
 * that a regular poll's vote counts are stored under storage-safe keys. db.js is loaded in a vm with no
 * Firebase, so nothing touches the live database. Names are invented.
 * Usage: node scripts/election-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var ctx = {};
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

// ── The slate as typed ──
var s = D.parseSlate('Regent vote: Alex Smith, Jordan Lee\nVice Regent vote: Sam Patel; Chris Moore\n\nScribe vote: Morgan Diaz', true);
eq(s.positions.map(function (p) { return p.name; }), ['Regent vote', 'Vice Regent vote', 'Scribe vote'], 'one poll per line, in order, blank lines skipped');
eq(s.positions[0].options, ['Alex Smith', 'Jordan Lee', 'Abstain'], 'each position gets its own names, Abstain last');
eq(s.positions[1].options, ['Sam Patel', 'Chris Moore', 'Abstain'], 'semicolons split names too');
eq(s.positions[2].options, ['Morgan Diaz', 'Abstain'], 'one person running still gets a ballot (with Abstain)');
eq(s.errors, [], 'no errors');
eq(D.parseSlate('Regent vote: Alex Smith, Jordan Lee', false).positions[0].options, ['Alex Smith', 'Jordan Lee'], 'Abstain can be left off');
eq(D.parseSlate('Regent vote: Alex Smith,  alex   SMITH , abstain, Jordan Lee', true).positions[0].options, ['Alex Smith', 'Jordan Lee', 'Abstain'],
  'repeats (any case or spacing) and a typed Abstain are dropped');
var bad = D.parseSlate('Regent vote Alex Smith\nTreasurer vote:  , \nScribe vote: Morgan Diaz', true);
eq(bad.errors.length, 2, 'a line with no colon and a line with no names are errors');
eq(bad.positions.length, 1, 'the good line still parses');
ok(/Line 1: put a colon/.test(bad.errors[0]) && /Line 2: no names/.test(bad.errors[1]), 'errors name the line');
var many = []; for (var i = 1; i <= 21; i++) many.push('Person ' + i);
eq(D.parseSlate('Regent vote: ' + many.join(', '), true).errors.length, 1, 'more than 20 names on one ballot is refused');
eq(D.parseSlate('Regent vote: ' + new Array(100).join('x'), false).positions[0].options[0].length, 80, 'a name is cut at 80 characters');
eq(D.parseSlate('', true), { positions: [], errors: [] }, 'empty slate: nothing');
eq(D.parseSlate(null, true), { positions: [], errors: [] }, 'missing slate: nothing');

// ── Counting: names with a period are legal Firebase keys ──
var agg = D.computeAggregation('regular', {
  u1: { vote: 'Jorge Rivera Jr.' }, u2: { vote: 'Jorge Rivera Jr.' }, u3: { vote: 'Abstain' }, u4: { vote: 'Sam Patel' }
});
eq(agg.optionCounts, { 'Jorge Rivera Jr_': 2, 'Abstain': 1, 'Sam Patel': 1 }, 'counts are stored under storage-safe keys (no period in a key)');
ok(Object.keys(agg.optionCounts).every(function (k) { return !/[.#$\[\]\/]/.test(k); }), 'no illegal key characters');
eq(D.computeAggregation('regular', { a: { vote: 'Yes' }, b: { vote: 'No' }, c: { vote: 'Yes' } }).optionCounts, { Yes: 2, No: 1 },
  'Yes / No polls are counted exactly as before');

// ── The bylaws' majority: more than half of all ballots, Abstain included ──
var t = D.electionTally(['Jorge Rivera Jr.', 'Sam Patel', 'Abstain'], agg);
eq([t.cast, t.needed, t.winner], [4, 3, null], '2 of 4 is not more than half: no winner');
eq(t.rows.map(function (r) { return r.name + ':' + r.votes; }), ['Jorge Rivera Jr.:2', 'Sam Patel:1', 'Abstain:1'], 'rows decode names and sort by votes, Abstain last');
var t2 = D.electionTally(['Alex Smith', 'Jordan Lee', 'Abstain'], { optionCounts: { 'Alex Smith': 5, 'Jordan Lee': 3, Abstain: 1 } });
eq([t2.cast, t2.needed, t2.winner], [9, 5, 'Alex Smith'], '5 of 9 is a majority');
eq(t2.rows.map(function (r) { return r.pct; }), [56, 33, 11], 'shares are whole percents');
var t3 = D.electionTally(['Alex Smith', 'Jordan Lee', 'Abstain'], { optionCounts: { 'Alex Smith': 4, 'Jordan Lee': 0, Abstain: 4 } });
eq([t3.needed, t3.winner], [5, null], 'Abstain counts toward the total: 4 of 8 is not a majority');
var t4 = D.electionTally(['Alex Smith', 'Jordan Lee'], { optionCounts: { 'Alex Smith': 3, 'Jordan Lee': 3 } });
eq([t4.needed, t4.winner], [4, null], 'a tie is no majority');
var t5 = D.electionTally(['Alex Smith', 'Jordan Lee', 'Abstain'], {});
eq([t5.cast, t5.winner, t5.rows.length], [0, null, 3], 'no ballots: no winner, every name listed at 0');
var t6 = D.electionTally(['Abstain', 'Alex Smith'], { optionCounts: { Abstain: 9, 'Alex Smith': 1 } });
eq(t6.winner, null, 'Abstain never wins');
var t7 = D.electionTally(['Alex Smith'], { optionCounts: { 'Alex Smith': 2, 'Old Name': 1 } });
eq([t7.cast, t7.rows[1].name], [3, 'Old Name'], 'a ballot for a name no longer listed still counts');

// ── Runoff names ──
var r = D.electionTally(['A Person', 'B Person', 'C Person', 'D Person', 'Abstain'],
  { optionCounts: { 'A Person': 5, 'B Person': 3, 'C Person': 3, 'D Person': 1, Abstain: 2 } });
eq(D.runoffChoices(r), ['A Person', 'B Person', 'C Person'], 'top two plus anyone tied for second');
eq(D.runoffChoices(t2), ['Alex Smith', 'Jordan Lee'], 'two names: both');
eq(D.runoffChoices(D.electionTally(['Solo Person', 'Abstain'], { optionCounts: { 'Solo Person': 1, Abstain: 3 } })), ['Solo Person'], 'never Abstain');
eq(D.runoffChoices(null), [], 'nothing to run off');

function ok(cond, label) { eq(!!cond, true, label); }

// ── House rules for the new code ──
var std = fs.readFileSync(path.join(root, 'portal/js/standards.js'), 'utf8');
var start = std.indexOf('// ── Elections ──'), end = std.indexOf('// ── Setup flow');
var electionCode = start !== -1 && end > start ? std.slice(start, end) : '';
ok(electionCode.length > 0, 'standards.js has the Elections block');
ok(!/=>|`|^\s*(let|const|class)\s/m.test(electionCode), 'the Standards election code is plain ES5');
var dbSrc = fs.readFileSync(path.join(root, 'portal/js/db.js'), 'utf8');
var dbElection = dbSrc.slice(dbSrc.indexOf('// ── Elections ──'), dbSrc.indexOf('global.PortalDb'));
ok(!/=>|`|^\s*(let|const|class)\s/m.test(dbElection), 'the db.js election helpers are plain ES5');
ok(std.indexOf("if (p.election) {\n        renderElectionResults") !== -1, 'election results never show the "Who voted what" table');
ok(std.indexOf('pollSnap.voters') === -1 && std.indexOf('secret: true') !== -1 && /ballots: useSaved/.test(std), 'history keeps no per-person ballots (election polls or any other), only the count');
ok(std.indexOf("updates[base + '/votes'] = null;") !== -1 && std.indexOf("updates[base + '/aggregation'] = kept.aggregation || null;") !== -1,
  'election ballots are deleted when the session ends, and the poll keeps its totals');
var rer = std.slice(std.indexOf('function renderElectionResults'), std.indexOf('function addRunoff'));
ok(/if \(!closed\) \{[\s\S]*?return;\s*\}/.test(rer) && rer.indexOf('box.classList.add(\'hidden\');') !== -1 &&
  rer.indexOf('runoffFor = null;') !== -1, 'while a poll is open: ballot count only, no per-name totals, runoff names refilled after a reopen');
ok(/if \(!closed\) \{[^}]*The names and totals show when you close the poll/.test(rer), 'the open-poll message says the totals come at close');
ok(std.indexOf("closePoll(!(getCurrentPollData() || {}).election)") !== -1, 'Close stays on an election poll (no jump to the next position)');
ok(std.indexOf("update({ status: 'open', aggregation: null })") !== -1, 'reopening a poll drops its saved totals');
ok(/function endSession\(\) \{[\s\S]*?meta\/status'\)\.once\('value'\)[\s\S]*?if \(snap\.val\(\) !== 'ended'\) \{ endSessionNow\(\); return; \}[\s\S]*?finishEnding\(checkSid, checkCode\)/.test(std),
  'ending a session that is already ended does not end it again: it keeps the saved history and only finishes what did not complete');
var vjs = fs.readFileSync(path.join(root, 'portal/js/voting.js'), 'utf8');
ok(vjs.indexOf("group.style.gridTemplateColumns = long ? '1fr'") !== -1, 'a long or crowded ballot stacks one name per row on a phone');
var hist = fs.readFileSync(path.join(root, 'portal/history.html'), 'utf8');
ok(hist.indexOf("if (p.election) return renderElectionPoll(p);") !== -1 && hist.indexOf("erows.push(['Secret ballot: '") !== -1,
  'History shows and exports election polls as totals only');

console.log('\n' + (fail ? fail + ' FAILED, ' : 'All ') + pass + ' tests ' + (fail ? 'passed' : 'passed'));
process.exit(fail ? 1 : 0);
