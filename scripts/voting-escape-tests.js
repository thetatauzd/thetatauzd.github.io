#!/usr/bin/env node
/**
 * Names reach the voting pages' markup as text, never as HTML. A poll, option, section or candidate name can come from
 * a slide deck or anything typed, so one like <img src=x onerror=window.__xss=1> must show as those characters and
 * never run. This runs the code that builds markup from names on the session console (portal/js/standards.js: the
 * poll queue, the deck round picker, the results), Session history (portal/history.html), Chapter results
 * (portal/chapter-results.html) and the Regent board (portal/js/regent.js) in node, cut out of the page files at fixed
 * markers, with the real db.js and stand-ins for the page elements. The vote screen (voting.js) is checked on the real
 * page in scripts/vote-screen-tests.js. Also: the console's "Waiting on" line keeps each name's text direction to itself
 * (a right-to-left override in one name does not turn the names after it backwards). No Firebase is loaded, so nothing
 * touches the live database. Every name is invented.
 * Usage: node scripts/voting-escape-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var DB_JS = src('portal/js/db.js'), STD = src('portal/js/standards.js'), REGENT = src('portal/js/regent.js');
var HIST = src('portal/history.html'), CR = src('portal/chapter-results.html');

var pass = 0, fail = 0;
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('OK   ' + label); }
  else { fail++; console.log('FAIL ' + label + '\n     got      ' + a + '\n     expected ' + e); }
}
function ok(cond, label) { eq(!!cond, true, label); }

var IMG = '<img src=x onerror=window.__xss=1>';
var QUOTED = 'Sam "Ace" O\'Neil & <b>Co</b>';
var BREAKOUT = '"><svg onload=window.__xss=1>';

/** Code between two markers of a page file (fails the run if either marker has moved). */
function cut(text, from, to, label) {
  var a = text.indexOf(from), b = a < 0 ? -1 : text.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error('marker not found for ' + label + ': ' + (a < 0 ? from : to));
  return text.slice(a, b);
}
/** The markup has no tag a name could have brought in (img, svg, b, script) and no event handler attribute (quoted
 *  attribute values are text, so an escaped " onerror=" inside a title does not count). */
function noTags(html) {
  if (/<\s*(img|svg|b|script)\b/i.test(html)) return false;
  return (String(html).match(/<[^>]*>/g) || []).every(function (tag) { return !/\son[a-z]+\s*=/i.test(tag.replace(/"[^"]*"/g, '""')); });
}
/** What the markup shows: tags dropped, entities decoded. */
function text(html) {
  return String(html).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
/** Every value of one attribute in the markup, decoded. */
function attrs(html, name) {
  var re = new RegExp('\\s' + name + '="([^"]*)"', 'g'), out = [], m;
  while ((m = re.exec(html))) out.push(text(m[1]));
  return out;
}

function el() {
  return { innerHTML: '', textContent: '', value: '', className: '', style: {}, open: false, onclick: null,
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } } };
}
function context(extra) {
  var ctx = { console: console, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, Math: Math, Date: Date, isNaN: isNaN, parseInt: parseInt };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(DB_JS, ctx, { filename: 'portal/js/db.js' });
  Object.keys(extra || {}).forEach(function (k) { ctx[k] = extra[k]; });
  return ctx;
}

// ── Session console (standards.js) ──
var stdEsc = cut(STD, '  function esc(v) {', '  function renderElectionPreview', 'standards esc');
var stdType = cut(STD, '  function typeLabel(t) {', '\n  }\n', 'standards typeLabel') + '\n  }\n';

(function queue() {
  var els = { 'poll-queue-list': el(), 'queue-count': el(), 'add-polls-details': el() };
  var ctx = context({ $: function (id) { return els[id] || null; }, refreshNextRoundPanel: function () {},
    pollOrder: ['p1', 'p2', 'p3'], currentIndex: 0,
    pollsMeta: {
      p1: { name: IMG, type: 'motion', status: 'open' },
      p2: { name: QUOTED, type: '<b>odd type</b>', status: 'upcoming', round: '2<img src=x onerror=1>' },
      p3: { name: 'Bid: ' + BREAKOUT, type: 'rush_bid', status: 'upcoming"><img src=x onerror=1>' } } });
  vm.runInContext(stdEsc + stdType + cut(STD, '  function renderQueue() {', '  // Jump the room to any poll', 'renderQueue') + '\nrenderQueue();', ctx);
  var html = els['poll-queue-list'].innerHTML;
  ok(html.indexOf('qi-name') !== -1, 'console queue: the queue was drawn');
  ok(noTags(html), 'console queue: a poll name like ' + IMG + ' adds no tag or handler (it used to run on the admin console)');
  var shown = text(html);
  ok(shown.indexOf('1. ' + IMG) !== -1 && shown.indexOf('2. ' + QUOTED) !== -1 && shown.indexOf('3. Bid: ' + BREAKOUT) !== -1,
    'console queue: each poll name shows as typed, quotes and ampersands included');
  ok(shown.indexOf('<b>odd type</b>') !== -1, 'console queue: an unknown poll type shows as text');
  eq(attrs(html, 'data-pid'), ['p1', 'p2', 'p3'], 'console queue: the remove buttons still carry each poll id');
})();

(function deckRounds() {
  var els = { 'slides-section-wrap': el(), 'slides-section': el() };
  var ctx = context({ $: function (id) { return els[id] || null; }, parsedRoster: [] });
  vm.runInContext(stdEsc + cut(STD, '  var parsedDeck = [];', '  function initSlideUpload', 'applyDeckSection') +
    '\nparsedDeck = [{ section: ' + JSON.stringify(IMG) + ', photo: "p" }, { section: ' + JSON.stringify(BREAKOUT) + ' }, { section: "Final round", photo: "p" }];' +
    '\nthis.kept = applyDeckSection(' + JSON.stringify(BREAKOUT) + ');', ctx);
  var html = els['slides-section'].innerHTML;
  ok(noTags(html), 'deck rounds: a section name from the deck adds no tag or handler');
  eq(attrs(html, 'value'), [IMG, BREAKOUT, 'Final round'], 'deck rounds: each option\'s value is the section name exactly (the picker still matches it)');
  ok(text(html).indexOf(IMG + ' (1)') !== -1, 'deck rounds: the section name shows as text');
  eq(ctx.kept.length, 1, 'deck rounds: picking a round with a quote in its name keeps its slides');
})();

(function results() {
  var els = { 'results-summary': el(), 'results-leaderboard': el(), 'election-runoff': el(), 'runoff-names': el(), 'runoff-hint': el() };
  var poll;
  var ctx = context({ $: function (id) { return els[id] || null; }, sessionId: 's1', runoffFor: null,
    getCurrentPollId: function () { return 'p1'; },
    db: { ref: function () { return { once: function (ev, cb) { cb({ val: function () { return poll; } }); } }; } } });
  vm.runInContext(stdEsc + cut(STD, '  function renderElectionResults', '  /** A new ballot for the current poll', 'renderElectionResults') +
    cut(STD, '  function updateResults() {', '  // ── Export ──', 'updateResults'), ctx);
  var D = ctx.PortalDb;
  function scores(names) { var o = {}; names.forEach(function (n, i) { o[D.ballotKey(n)] = { name: n, total: 5 - i, count: 3 }; }); return o; }

  poll = { name: 'Round one', type: 'rush_prelim', status: 'closed', candidates: [IMG, QUOTED], minimumScore: '1<img src=x onerror=1>',
    aggregation: { candidateScores: scores([IMG, QUOTED]), totalVoters: '3<svg onload=1>' } };
  ctx.updateResults();
  var both = els['results-summary'].innerHTML + els['results-leaderboard'].innerHTML;
  ok(noTags(both), 'console results, scorecard: candidate names, the cutoff and the voter count add no tag or handler');
  ok(text(els['results-leaderboard'].innerHTML).indexOf(IMG) !== -1 && text(els['results-leaderboard'].innerHTML).indexOf(QUOTED) !== -1,
    'console results, scorecard: each candidate name shows as text');

  poll = { name: 'Bid', type: 'rush_bid', status: 'closed', threshold: '75<img src=x onerror=1>', aggregation: { yes: 3, no: 1 } };
  ctx.updateResults();
  ok(noTags(els['results-summary'].innerHTML) && text(els['results-summary'].innerHTML).indexOf('need 75<img src=x onerror=1>%') !== -1,
    'console results, yes/no: the threshold goes in as text');

  poll = { name: 'Regent', type: 'regular', election: true, status: 'closed', options: [IMG, QUOTED, 'Abstain'],
    aggregation: { optionCounts: (function () { var o = {}; o[D.ballotKey(IMG)] = 3; o[D.ballotKey(QUOTED)] = 1; return o; })(), totalVoters: 4 } };
  ctx.updateResults();
  both = els['results-summary'].innerHTML + els['results-leaderboard'].innerHTML;
  ok(noTags(both) && text(both).indexOf(IMG + ' has a majority.') !== -1, 'console results, election: names go in as text');

  poll = { name: 'Retreat', type: 'regular', status: 'closed', options: [IMG, 'Lake'], aggregation: { optionCounts: (function () { var o = {}; o[D.ballotKey(IMG)] = 2; o.Lake = 1; return o; })(), totalVoters: 3 } };
  ctx.updateResults();
  ok(noTags(els['results-summary'].innerHTML), 'console results, custom options: option names go in as text');

  poll = { name: 'Quiz', type: 'regular', status: 'closed', options: ['Yes', 'No'], candidates: [IMG],
    aggregation: { candidateOptions: (function () { var o = {}; o[D.ballotKey(IMG)] = { name: IMG, counts: { Yes: 2, No: 1 } }; return o; })(), totalVoters: 3 } };
  ctx.updateResults();
  ok(noTags(els['results-leaderboard'].innerHTML) && text(els['results-leaderboard'].innerHTML).indexOf(IMG) !== -1,
    'console results, per-candidate table (db.js): names go in as text');
})();

// ── Session history (history.html) ──
(function history() {
  var script = cut(HIST, '    var TYPE_LABELS = {', '    /** Rename a past session', 'history render code');
  function stub() {
    var e = el();
    e.addEventListener = function () {};
    e.querySelector = function () { return stub(); };
    e.querySelectorAll = function () { return []; };
    return e;
  }
  var ctx = context({ document: { createElement: function () { return stub(); } } });
  vm.runInContext(script + '\nthis.renderSession = renderSession;', ctx);
  var D = ctx.PortalDb;
  var cs = {}; cs[D.ballotKey(IMG)] = { name: IMG, total: 4, count: 3, dist: { s2: 2, 's-1': 1 } };
  var s = {
    sessionTitle: QUOTED, label: BREAKOUT, accessCode: '<b>AB12</b>', sessionType: '<svg onload=1>', endedAt: Date.UTC(2026, 11, 10, 23),
    polls: {
      a: { name: 'Round one', type: 'rush_prelim', round: '2<img src=x onerror=1>', minimumScore: '1<svg onload=1>', candidates: [IMG],
        aggregation: { candidateScores: cs, totalVoters: 3 } },
      b: { name: '#4 ' + QUOTED, type: '<b>odd</b>', rosterIndex: 0, options: ['Yes', 'No'], aggregation: { optionCounts: { Yes: 2, No: 1 } } },
      c: { name: IMG, type: 'unknown<img src=x onerror=1>', options: [IMG, 'Lake'],
        aggregation: { optionCounts: (function () { var o = {}; o[D.ballotKey(IMG)] = 2; o.Lake = 1; return o; })() } },
      d: { name: 'Regent', type: 'regular', election: true, options: [IMG, 'Abstain'],
        aggregation: { optionCounts: (function () { var o = {}; o[D.ballotKey(IMG)] = 3; return o; })(), totalVoters: 3 } }
    }
  };
  var html = ctx.renderSession('h1', s).innerHTML;
  ok(html.indexOf('cand-list') !== -1 && html.indexOf('other-poll') !== -1, 'history: the card was drawn with candidates and other votes');
  ok(noTags(html), 'history: names, labels, poll types, rounds and cutoffs add no tag or handler');
  var shown = text(html);
  ok([QUOTED, BREAKOUT, '<b>AB12</b>', IMG, '<b>odd</b>', 'unknown<img src=x onerror=1>', 'Round 2<img src=x onerror=1>', 'cutoff 1<svg onload=1>']
    .every(function (t) { return shown.indexOf(t) !== -1; }), 'history: each one shows as text');
  ok(attrs(html, 'data-name').indexOf(IMG.toLowerCase()) !== -1, 'history: the candidate finder still matches the name');
})();

// ── Chapter results (chapter-results.html) ──
(function chapterResults() {
  var written = [];
  function node(tag) {
    var n = el();
    n.tagName = tag;
    n.children = [];
    n.appendChild = function (c) { n.children.push(c); return c; };
    Object.defineProperty(n, 'innerHTML', { get: function () { return n._h || ''; }, set: function (v) { n._h = v; written.push(v); } });
    return n;
  }
  var ctx = context({ document: { createElement: node }, URL: URL });
  vm.runInContext(cut(CR, '    function formatDate(d) {', '    function renderResults', 'chapter results builders') +
    '\nthis.buildRankedSection = buildRankedSection; this.buildYesNoSection = buildYesNoSection; this.buildRegularSection = buildRegularSection;', ctx);
  var D = ctx.PortalDb, box = node('div');
  var cs = {}; cs[D.ballotKey(IMG)] = { name: IMG, total: '3<svg onload=1>', count: 3 };
  ctx.buildRankedSection([{ pid: 'p1', poll: { name: QUOTED, candidates: [IMG], aggregation: { candidateScores: cs, totalVoters: '4<b>x</b>' } } }], {}, box);
  ctx.buildYesNoSection([{ poll: { name: IMG, type: 'rush_bid', aggregation: { yes: 3, no: 1 } } }], 75, box);
  ctx.buildRegularSection([{ poll: { name: IMG, type: 'regular', options: ['Yes', 'No'], candidates: [IMG],
    aggregation: { candidateOptions: (function () { var o = {}; o[D.ballotKey(IMG)] = { name: IMG, counts: { Yes: 2, No: 1 } }; return o; })(), totalVoters: 3 } } }], box);
  ok(written.length >= 4, 'chapter results: the sections were drawn');
  ok(written.every(noTags), 'chapter results: names, scores and counts add no tag or handler');
  ok(text(written.join('')).indexOf(IMG) !== -1, 'chapter results: a candidate name shows as text');
})();

// ── Console "Waiting on" line (standards.js): one text line of names, so a name with a right-to-left override in it
// (U+202E, typed by an applicant into his own name) must not turn every name after it backwards ──
(function waitingOn() {
  var line = el();
  var names = { u1: 'Alex \u202EMoreno', u2: 'Riley Chen', u3: 'Sam \u2069\u202EFox', u4: 'Avery Lane' };
  var ctx = context({ $: function (id) { return id === 'ap-waiting' ? line : null; },
    getCurrentPollData: function () { return { status: 'open', progress: { u2: { answered: 3, total: 5 } } }; },
    connectedBrothersData: { u1: true, u2: true, u3: { online: false }, u4: true }, cachedVotedMap: {}, connectedCount: 4,
    getName: function (uid, cb) { cb(names[uid]); },
    isOnline: function (uid) { return uid !== 'u3'; } });
  vm.runInContext(cut(STD, '  function renderWaitingOn() {', '  // ── Connected brothers list', 'renderWaitingOn') +
    '\nthis.renderWaitingOn = renderWaitingOn;', ctx);
  ctx.renderWaitingOn();
  var t = line.textContent;
  ok(!/[\u202A-\u202E]/.test(t), 'waiting on: no embedding or override character from a name reaches the line');
  eq([(t.match(/\u2068/g) || []).length, (t.match(/\u2069/g) || []).length, /[\u2066\u2067]/.test(t)], [4, 4, false],
    'waiting on: each name sits in its own isolate (one FSI and one PDI per name, nothing else)');
  eq(t.replace(/[\u2068\u2069]/g, ''), 'Waiting on 4: Alex Moreno, Riley Chen (3/5), Sam Fox · offline, Avery Lane',
    'waiting on: the names, progress and offline marks read as typed');
})();

// ── Regent board (regent.js) ──
(function regent() {
  var els = { 'regent-not-voted': el(), 'regent-counter': el(), 'regent-banner-complete': el(), 'regent-not-voted-heading': el() };
  var ctx = context({ document: { getElementById: function (id) { return els[id] || null; } },
    loadUserNames: function (uids, cb) { cb(); }, showLiveBoard: function () {},
    userNames: { u1: IMG, u2: QUOTED, u3: BREAKOUT } });
  vm.runInContext(cut(REGENT, '  function esc(s) {', '  function loadUserNames', 'regent esc') +
    cut(REGENT, '  function renderBoard(', '  /**', 'renderBoard') + '\nthis.renderBoard = renderBoard;', ctx);
  ctx.renderBoard(['u1', 'u2', 'u3'], {}, { u2: { online: false } });
  var html = els['regent-not-voted'].innerHTML;
  ok(noTags(html), 'regent board: names add no tag or handler');
  ok([IMG, QUOTED, BREAKOUT].every(function (t) { return text(html).indexOf(t) !== -1; }), 'regent board: each name shows as text');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
