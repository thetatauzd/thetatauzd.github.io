#!/usr/bin/env node
/**
 * The Event timer (portal/timer.html, js/timer.js), run for real on the small test DOM: several people's pages on one in-memory
 * database, each with its own clock.
 *  - where a stored timer is now (EventTimer.at): switch time, rounds, pause, the end, and numbers that make no sense;
 *  - it goes on when no chair's page is open, and a chair who comes back stores where it is by then;
 *  - two chairs' pages at once never skip a round;
 *  - every open page beeps once for every change of phase or round, and for nothing else: not for one it finds late either;
 *  - the line about the sound is there until somebody taps the page.
 * Invented people only. Never touches the live database.
 * Usage: node scripts/timer-tests.js
 */
'use strict';
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), settle = Page.settle;
var pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var T0 = Date.parse('2027-02-20T23:00:00Z'), S = 1000;
/** Speed dating: rounds of 2 minutes, 30 seconds to change tables. */
function timer(more) { return Object.assign({ title: 'Speed dating', duration: 120, switchingTime: 30, currentPhase: 'main', startedAt: T0, elapsed: 0, round: 1, status: 'running', repeat: true, createdBy: 'CH' }, more); }
function world(t) {
  var db = makeDb({ users: { CH: { name: 'Remy Chair', role: 'rush_chair', status: 'active' }, AD: { name: 'Ada Admin', role: 'admin', status: 'active' }, B: { name: 'Ben Example', role: 'brother', status: 'active' } }, timers: { active: t || null } });
  db.live = true;
  return db;
}

/** One person's page. o: at (ms after T0), silent (no tap, so no sound), noAudio (a browser without sound). beeps(): since the last time asked. */
async function open(db, uid, o) {
  o = o || {};
  var ticks = [], sounds = 0, box, p, ctx = null;
  function Audio() { ctx = this; this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
  Audio.prototype = {
    resume: function () { this.state = 'running'; return Promise.resolve(); }, createGain: function () { return { gain: {}, connect: function () {} }; },
    createOscillator: function () { var osc = { frequency: {}, connect: function () {}, start: function () { if (osc.frequency.value === 1100) sounds++; }, stop: function () {} }; return osc; }   // the last of the three
  };
  p = await Page.open('timer', db, uid, { now: new Date(T0 + (o.at || 0)).toISOString(),
    globals: { setInterval: function (f) { ticks.push(f); return ticks.length; }, clearInterval: function () {}, setTimeout: function (f) { f(); return 0; }, AudioContext: o.noAudio ? undefined : Audio },
    before: function (b) {
      box = b; b.firebase.auth = function () { return { currentUser: { uid: uid } }; };
      Object.defineProperty(b.firebase.database.ServerValue, 'TIMESTAMP', { get: function () { return b.Date.now(); } });
    } });
  p.at = box.EventTimer && box.EventTimer.at;
  p.tap = function (how) { if (p.keys[how || 'click']) p.keys[how || 'click']({ type: how || 'click' }); return settle(); };
  p.tick = function () { ticks.forEach(function (f) { f(); }); };
  p.audio = function () { return ctx; };
  p.beeps = function () { var n = sounds; sounds = 0; return n; };
  p.shows = function () { return p.hidden('timer-active') ? 'idle' : [p.text('timer-round-display'), p.text('timer-phase-label'), p.text('timer-countdown')].join(', '); };
  if (!o.silent) await p.tap();
  return p;
}
/** Time goes by on every page, in steps of a fifth of a second as the pages count it (or one step, for a long time). */
async function go(pages, ms, step) {
  for (var t = 0; t < ms; t += step || 200) { pages.forEach(function (p) { p.later(Math.min(step || 200, ms - t)); p.tick(); }); await settle(); }
}
function each(pages, f) { return pages.map(function (p) { return p[f](); }); }
function stored(db) { var t = db.get('timers/active'); return t && [t.status, t.currentPhase, t.round, (t.startedAt - T0) / S, t.elapsed]; }

(async function () {
  var db, a, b, c, n, i;

  // ── Where a stored timer is now ──
  a = await open(world(), 'B');
  function where(t, seconds) { var r = a.at(t, T0 + seconds * S); return [r.status, r.phase, r.round, r.left]; }
  [
    ['just started', {}, 0, ['running', 'main', 1, 120]],
    ['in the first round', {}, 30.5, ['running', 'main', 1, 89.5]],
    ['time to change tables', {}, 120, ['running', 'switching', 1, 30]],
    ['the second round', {}, 150, ['running', 'main', 2, 120]],
    ['three rounds later', {}, 450 + 125, ['running', 'switching', 4, 25]],
    ['on from the switch time that is stored', { currentPhase: 'switching', round: 3 }, 30, ['running', 'main', 4, 120]],
    ['no switch time: one round after the other', { switchingTime: 0 }, 250, ['running', 'main', 3, 110]],
    ['no repeat: the switch time, then the end', { repeat: false }, 149, ['running', 'switching', 1, 1]],
    ['no repeat: over', { repeat: false }, 150, ['stopped', 'switching', 1, 0]],
    ['no repeat, no switch time: over after the round', { repeat: false, switchingTime: 0 }, 9999, ['stopped', 'main', 1, 0]],
    ['time that was counted before a pause counts', { elapsed: 100.25 }, 10, ['running', 'main', 1, 9.75]],
    ['paused: it stands still', { status: 'paused', elapsed: 45.5 }, 5000, ['paused', 'main', 1, 74.5]],
    ['stopped', { status: 'stopped' }, 10, ['stopped', 'main', 1, 120]],
    ['a phone a moment behind the one that started it', {}, -0.4, ['running', 'main', 1, 120]],
    ['no start stored', { startedAt: null }, 60, ['running', 'main', 1, 120]],
    ['no length: stopped, not round after round for ever', { duration: 0 }, 60, ['stopped', 'main', 1, 0]],
    ['the length is missing', { duration: null, switchingTime: 0 }, 60, ['stopped', 'main', 1, 0]],
    ['the length is no number', { duration: 'two' }, 60, ['stopped', 'main', 1, 0]],
    ['left on for a year', { duration: 1, switchingTime: 0 }, 365 * 86400, ['running', 'main', 365 * 86400 + 1, 1]]
  ].forEach(function (x) { eq('timer: ' + x[0], where(timer(x[1]), x[2]), x[3]); });
  eq('timer: none stored', [a.at(null, T0).status, a.at({}, T0).status], ['stopped', 'stopped']);

  // ── Every page beeps once for every change, and for nothing else ──
  db = world(); a = await open(db, 'CH'); b = await open(db, 'B'); c = await open(db, 'AD', { at: 0 }); var all = [a, b, c];
  a.$('timer-title-input').value = 'Speed dating'; a.$('timer-dur-min').value = '2'; a.$('timer-dur-sec').value = '0'; a.$('timer-switch-sec').value = '30'; a.$('timer-repeat').checked = true;
  await a.click('btn-timer-start');
  eq('start: everybody sees it, and nobody hears it', [each(all, 'shows'), each(all, 'beeps')], [['Round 1, Main Timer, 2:00', 'Round 1, Main Timer, 2:00', 'Round 1, Main Timer, 2:00'], [0, 0, 0]]);
  await go(all, 119 * S); eq('during the round: nothing', [b.shows(), each(all, 'beeps')], ['Round 1, Main Timer, 0:01', [0, 0, 0]]);
  await go(all, 1 * S); eq('the end of the round beeps once on every page', [each(all, 'shows'), each(all, 'beeps')], [['Round 1, Switch Tables!, 0:30', 'Round 1, Switch Tables!, 0:30', 'Round 1, Switch Tables!, 0:30'], [1, 1, 1]]);
  eq('... and is stored with the moment it began', stored(db), ['running', 'switching', 1, 120, 0]);
  await go(all, 30 * S); eq('so does the next round', [b.shows(), each(all, 'beeps'), stored(db)], ['Round 2, Main Timer, 2:00', [1, 1, 1], ['running', 'main', 2, 150, 0]]);
  await go(all, 150 * S); eq('and every one after it', [b.shows(), each(all, 'beeps'), stored(db)], ['Round 3, Main Timer, 2:00', [2, 2, 2], ['running', 'main', 3, 300, 0]]);
  await go(all, 20 * S); await a.click('btn-timer-pause'); await go(all, 5 * S); eq('pause: it stands still, no beep', [each(all, 'shows'), each(all, 'beeps'), stored(db)[4]], [['Round 3, Main Timer, 1:40', 'Round 3, Main Timer, 1:40', 'Round 3, Main Timer, 1:40'], [0, 0, 0], 20]);
  await a.click('btn-timer-resume'); await go(all, 10 * S); eq('resume: on from there, no beep', [b.shows(), each(all, 'beeps')], ['Round 3, Main Timer, 1:30', [0, 0, 0]]);
  await go(all, 90 * S); eq('then the round ends as usual', [b.shows(), each(all, 'beeps')], ['Round 3, Switch Tables!, 0:30', [1, 1, 1]]);
  b = await open(db, 'B', { at: 425 * S }); all = [a, b, c]; await go(all, 1 * S); eq('a page that opens in the middle: no beep', [b.shows(), b.beeps()], ['Round 3, Switch Tables!, 0:29', 0]);
  await a.click('btn-timer-reset'); await go(all, 1 * S); eq('reset: round 1, waiting, no beep', [b.shows(), each(all, 'beeps')], ['Round 1, Main Timer, 2:00', [0, 0, 0]]);
  await a.click('btn-timer-stop'); await go(all, 1 * S); eq('stop: no beep', [each(all, 'shows'), each(all, 'beeps')], [['idle', 'idle', 'idle'], [0, 0, 0]]);
  await a.click('btn-timer-start'); await go(all, 119 * S); await a.click('btn-timer-stop'); await a.click('btn-timer-start'); await go(all, 1 * S); eq('stopped a second before the end, and a new one: no beep', [b.shows(), each(all, 'beeps')], ['Round 1, Main Timer, 1:59', [0, 0, 0]]);

  // ── Without repeat ──
  db = world(timer({ repeat: false, switchingTime: 0 })); a = await open(db, 'CH', { at: 118 * S }); b = await open(db, 'B', { at: 118 * S }); c = await open(db, 'B', { at: 117.5 * S }); all = [a, b, c];
  await go(all, 2 * S); eq('the end of the last round beeps too, also on a phone whose clock is behind', [each(all, 'shows'), each(all, 'beeps'), stored(db)[0]], [['idle', 'idle', 'idle'], [1, 1, 1], 'stopped']);
  await go(all, 5 * S); a = await open(db, 'B', { at: 130 * S }); await go([a], 1 * S); eq('once, and not on a page that opens later', [b.beeps(), c.beeps(), a.beeps()], [0, 0, 0]);

  // ── No chair's page is open ──
  db = world(timer()); b = await open(db, 'B', { at: 100 * S }); await go([b], 20 * S); eq('the round ends without a chair', [b.shows(), b.beeps(), stored(db)], ['Round 1, Switch Tables!, 0:30', 1, ['running', 'main', 1, 0, 0]]);
  await go([b], 335 * S); eq('and the next ones start', [b.shows(), b.beeps()], ['Round 4, Main Timer, 1:55', 5]);
  a = await open(db, 'CH', { at: 455 * S }); await go([a, b], 200);
  eq('the chair comes back after three rounds: the database catches up, and nobody sees a jump or hears a beep', [stored(db), a.shows(), b.shows(), a.beeps(), b.beeps()], [['running', 'main', 4, 450, 0], 'Round 4, Main Timer, 1:55', 'Round 4, Main Timer, 1:55', 0, 0]);
  db = world(timer()); a = await open(db, 'CH', { at: 455 * S, silent: true }); await a.click('btn-timer-pause'); eq('Pause as the first thing: paused where everybody saw it', stored(db).filter(function (x, i) { return i !== 3; }), ['paused', 'main', 4, 5]);

  // ── A page that was asleep, or without a connection: no beep for what is over ──
  db = world(timer()); b = await open(db, 'B', { at: 10 * S }); await go([b], 1 * S); await go([b], 499 * S, 499 * S);
  eq('a phone unlocked in the middle of round 4: the right round, no beep', [b.shows(), b.beeps()], ['Round 4, Main Timer, 1:00', 0]);
  await go([b], 60 * S); eq('... and it beeps at the next change', [b.shows(), b.beeps()], ['Round 4, Switch Tables!, 0:30', 1]);
  await go([b], 31 * S, 31 * S); eq('unlocked a second after a change: that is still news, so it beeps', [b.shows(), b.beeps()], ['Round 5, Main Timer, 1:59', 1]);
  await go([b], 125 * S, 125 * S); eq('unlocked six seconds after one: it does not', [b.shows(), b.beeps()], ['Round 5, Switch Tables!, 0:24', 0]);
  db = world(timer()); b = await open(db, 'B', { at: 100 * S }); a = await open(db, 'CH', { at: 100 * S }); await go([a], 20 * S); await go([b], 200);
  eq('a page in a tab behind others, drawn once a minute, beeps when the chair\'s page tells it of the change in time', [b.shows(), b.beeps()], ['Round 1, Switch Tables!, 0:30', 1]);
  db = world(timer({ repeat: false })); b = await open(db, 'B', { at: 100 * S }); await go([b], 3600 * S, 3600 * S); eq('unlocked an hour after the end: idle, no beep', [b.shows(), b.beeps()], ['idle', 0]);
  db = world(timer({ status: 'paused', elapsed: 100 })); b = await open(db, 'B', { at: 500 * S }); await go([b], 60 * S);
  await db.ref('timers/active').set(timer({ elapsed: 100, startedAt: T0 + 500 * S })); await go([b], 200); eq('it hears only now that the timer went on a minute ago: no beep', [b.shows(), b.beeps()], ['Round 2, Main Timer, 1:50', 0]);
  await db.ref('timers/active').set(timer({ status: 'stopped', currentPhase: 'switching', round: 2, elapsed: 30, startedAt: T0 + 520 * S })); await go([b], 200); eq('... or that it ended a while ago', [b.shows(), b.beeps()], ['idle', 0]);

  // ── Two chairs' pages at the same moment ──
  db = world(timer()); a = await open(db, 'CH', { at: 119 * S }); c = await open(db, 'AD', { at: 119 * S }); n = [];
  function held(kind) { return kind === 'transaction'; }   // both ask before either is answered
  for (i of [1, 30, 120, 30]) { db.stalled = held; await go([a, c], i * S); db.resume(); await settle(); n.push(stored(db).slice(1, 4)); }
  eq('both store it, and no round is skipped or cut short', n, [['switching', 1, 120], ['main', 2, 150], ['switching', 2, 270], ['main', 3, 300]]);
  await go([a, c], 119 * S); db.stalled = held; await go([a, c], 1 * S); a.click('btn-timer-pause'); await go([a, c], 2 * S); db.resume(); await settle();
  eq('Pause while the other page is storing the switch: paused where it was pressed', [stored(db).filter(function (x, i) { return i !== 3; }), a.shows(), c.shows()], [['paused', 'switching', 3, 0], 'Round 3, Switch Tables!, 0:30', 'Round 3, Switch Tables!, 0:30']);
  db = world(timer({ repeat: false })); a = await open(db, 'CH', { at: 149 * S }); c = await open(db, 'AD', { at: 149 * S }); db.stalled = held; await go([a, c], 2 * S); await c.click('btn-timer-stop'); await c.click('btn-timer-start'); db.resume(); await settle();
  eq('a new timer started meanwhile is left alone', [stored(db).slice(0, 3), a.shows()], [['running', 'main', 1], 'Round 1, Main Timer, 2:00']);

  // ── What is asked of the database ──
  function asks(db) { var real = db.ref, n = { writes: 0 }; db.ref = function (p) { var r = real(p), t = r.transaction; r.transaction = function (f) { n.writes++; return t(f); }; return r; }; return n; }
  db = world(timer()); n = asks(db); a = await open(db, 'CH', { at: 119 * S }); b = await open(db, 'B', { at: 119 * S }); db.fails = held; await go([a, b], 10 * S);
  eq('refused: asked again after a few seconds, not all the time, and the page goes on', [n.writes, a.shows()], [2, 'Round 1, Switch Tables!, 0:21']);
  db.fails = false; await go([a, b], 2 * S); eq('then it is stored, with the moment it began', [n.writes, stored(db)], [3, ['running', 'switching', 1, 120, 0]]);
  await go([a, b], 19 * S); eq('... and so is the next change, asked once', [n.writes, stored(db)], [4, ['running', 'main', 2, 150, 0]]);
  db.fails = held; await go([a, b], 122 * S); db.fails = false; db.stalled = held; await go([a, b], 8 * S); db.resume(); await settle();
  eq('no answer yet to the second try: not asked over and over', [n.writes, stored(db)], [6, ['running', 'switching', 2, 270, 0]]);
  db = world(timer({ repeat: false, switchingTime: 0 })); a = await open(db, 'CH', { at: 119 * S }); db.fails = held; await go([a], 2 * S); db.fails = false; await go([a], 5 * S);
  eq('the end of a timer that could not be stored at first: a few seconds later the chair can start a new one', [a.shows(), stored(db), a.hidden('btn-timer-start'), a.hidden('btn-timer-pause'), a.$('timer-dur-min').disabled], ['idle', ['stopped', 'main', 1, 0, 120], false, true, false]);
  db = world(timer()); n = asks(db); b = await open(db, 'B', { at: 119 * S }); await go([b], 10 * S); eq('a page that may not write never asks', n.writes, 0);
  db = world(timer({ duration: 0 })); n = asks(db); a = await open(db, 'CH', { at: 5 * S }); await go([a], 10 * S); eq('a timer without a length: put away once, no loop', [n.writes, a.shows(), stored(db)[0], a.hidden('btn-timer-start'), a.beeps()], [1, 'idle', 'stopped', false, 0]);

  // ── A clock that is wrong ──
  db = world(timer()); db.put('.info/serverTimeOffset', 600 * S); b = await open(db, 'B', { at: (30 - 600) * S }); await go([b], 200); eq('the time of the server counts', [b.shows(), b.beeps()], ['Round 1, Main Timer, 1:30', 0]);
  db.ref('.info/serverTimeOffset').set(700 * S); await settle(); await go([b], 200); eq('the clock is set right later: no beep for the jump', [b.shows(), b.beeps()], ['Round 1, Switch Tables!, 0:20', 0]);

  // ── The sound ──
  db = world(timer()); b = await open(db, 'B', { at: 119 * S, silent: true });
  eq('until somebody taps the page it says how to get the sound', [b.hidden('timer-sound'), b.text('timer-sound'), b.audio()], [false, 'Tap anywhere to turn the sound on.', null]);
  await go([b], 1 * S); eq('... and there is none', b.beeps(), 0);
  await b.tap(); eq('a tap: the line goes, and nothing old is played', [b.hidden('timer-sound'), b.audio().state, b.beeps()], [true, 'running', 0]);
  await go([b], 30 * S); eq('from then on it beeps', b.beeps(), 1);
  b.audio().state = 'interrupted'; b.audio().onstatechange(); await go([b], 120 * S); eq('the phone took the sound away: the line is back, and no beep is kept for later', [b.hidden('timer-sound'), b.beeps()], [false, 0]);
  await b.tap('touchend'); eq('and a tap brings it back, on the same audio', [b.hidden('timer-sound'), b.audio().state], [true, 'running']);
  b = await open(db, 'B', { at: 119 * S, silent: true }); await b.tap('keydown'); eq('a key does too', b.hidden('timer-sound'), true);
  b = await open(db, 'B', { at: 119 * S, silent: true, noAudio: true }); n = b.hidden('timer-sound'); await b.tap(); await go([b], 1 * S); eq('a browser without sound: no line, and the timer runs', [n, b.hidden('timer-sound'), b.shows()], [true, true, 'Round 1, Switch Tables!, 0:30']);

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(2); });
