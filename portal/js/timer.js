/**
 * Synchronized event timer – Firebase-synced countdown with admin/rush_chair controls.
 * Every page listens to timers/active and works out by itself where that timer is now (timerAt): the phase, the round and
 * the seconds left, also when no chair's page is open. It beeps when the phase or the round changes, but not for a change it
 * finds late (a phone that was locked).
 * Only admin / rush_chair can write to timers/active. Their pages store each new phase and round (catchUp).
 */
(function(global) {
  'use strict';

  var db = firebase.database();
  var timerRef = db.ref('timers/active');
  var offsetRef = db.ref('.info/serverTimeOffset');

  var serverOffset = 0;
  offsetRef.on('value', function(snap) {
    if ((snap.val() || 0) === serverOffset) return;
    serverOffset = snap.val() || 0;
    lastStep = null;   // the clock was set right: what jumps now is no change of phase
  });

  function serverNow() {
    return Date.now() + serverOffset;
  }

  function toMs(seconds) { return Math.max(0, Math.round(Number(seconds) * 1000) || 0); }

  /**
   * Where a stored timer is at `now` (server time, ms), from what is stored alone: it goes on through the switch time and,
   * with repeat, the next rounds. Returns { status: 'running', 'paused' or 'stopped', phase, round, left (seconds),
   * startedAt (ms: when this phase began), changed (ms: when it came to this: that, or the end), step }. step goes up by one or
   * more with every change of phase or round, the end of a timer without repeat too. It is null for no timer, and for one that
   * was stopped by hand.
   * A stopped timer that ran out is stored with the whole length of its last phase as elapsed (catchUp).
   */
  function timerAt(data, now) {
    var d = data || {}, main = toMs(d.duration), sw = toMs(d.switchingTime);
    var phase = d.currentPhase === 'switching' ? 'switching' : 'main', round = Number(d.round) || 1, live = d.status === 'running' || d.status === 'paused';
    var into = toMs(d.elapsed) + (d.status === 'running' ? Math.max(0, now - (Number(d.startedAt) || now)) : 0);   // ms into the phase
    function length() { return phase === 'switching' ? sw : main; }
    function at(status, step) {
      var began = d.status === 'stopped' ? Number(d.startedAt) || 0 : now - into;
      return { status: status, phase: phase, round: round, left: Math.max(0, length() - into) / 1000, startedAt: began, changed: began + (status === 'stopped' ? length() : 0), step: step };
    }
    if (!main || (!live && d.status !== 'stopped')) return at('stopped', null);

    if (live && d.repeat) { var cycles = Math.floor(into / (main + sw)); round += cycles; into -= cycles * (main + sw); }
    while (live && into >= length()) {   // twice at most
      if (phase === 'main' && sw) { into -= main; phase = 'switching'; }
      else if (d.repeat) { into -= length(); phase = 'main'; round++; }
      else break;
    }
    var step = round * 2 + (phase === 'switching' ? 1 : 0);
    if (into >= length()) return at('stopped', step + 1);
    return live ? at(d.status, step) : at('stopped', null);
  }

  // ── DOM refs ──
  var idleEl       = document.getElementById('timer-idle');
  var activeEl     = document.getElementById('timer-active');
  var controlsEl   = document.getElementById('timer-controls');
  var displayEl    = document.getElementById('timer-display');
  var countdownEl  = document.getElementById('timer-countdown');
  var titleDisplay = document.getElementById('timer-title-display');
  var roundDisplay = document.getElementById('timer-round-display');
  var phaseLabel   = document.getElementById('timer-phase-label');

  var titleInput   = document.getElementById('timer-title-input');
  var durMinInput  = document.getElementById('timer-dur-min');
  var durSecInput  = document.getElementById('timer-dur-sec');
  var switchInput  = document.getElementById('timer-switch-sec');
  var repeatCheck  = document.getElementById('timer-repeat');

  var btnStart  = document.getElementById('btn-timer-start');
  var btnPause  = document.getElementById('btn-timer-pause');
  var btnResume = document.getElementById('btn-timer-resume');
  var btnReset  = document.getElementById('btn-timer-reset');
  var btnStop   = document.getElementById('btn-timer-stop');
  var soundEl   = document.getElementById('timer-sound');

  var isAdmin = false;
  var currentData = null;
  var lastStep = null;   // timerAt's step when the page was last drawn
  var FRESH_MS = 3000;   // a change found later than this is no news any more: no beep
  var caughtUp = '';     // the last change this page has stored
  var RETRY_MS = 5000, retryAt = 0;   // when that did not work: the moment to try it again
  var audioCtx = null;

  // ── Audio ──
  // Browsers block sound until somebody has tapped the page, and a phone can take it away again (a call, the lock screen).
  var AudioCtx = global.AudioContext || global.webkitAudioContext;

  function soundOn() { return !!audioCtx && audioCtx.state !== 'suspended' && audioCtx.state !== 'interrupted'; }
  function showSound() { soundEl.classList.toggle('hidden', !AudioCtx || soundOn()); }

  function unlockSound() {
    if (!AudioCtx || soundOn()) return;
    try {
      if (!audioCtx) { audioCtx = new AudioCtx(); audioCtx.onstatechange = showSound; }
      if (!soundOn()) audioCtx.resume().then(showSound, function() {});
    } catch (e) { AudioCtx = null; }   // this browser cannot play it
    showSound();
  }

  function beep(freq, durationMs) {
    if (!soundOn()) return;
    try {
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.frequency.value = freq || 880;
      gain.gain.value = 0.3;
      osc.start();
      osc.stop(audioCtx.currentTime + (durationMs || 300) / 1000);
    } catch(e) { /* ignore audio errors */ }
  }

  function tripleBeep() {
    beep(880, 150);
    setTimeout(function() { beep(880, 150); }, 200);
    setTimeout(function() { beep(1100, 300); }, 400);
  }

  // ── Rendering ──
  function formatTime(totalSeconds) {
    var s = Math.max(0, Math.ceil(totalSeconds));
    var m = Math.floor(s / 60);
    var sec = s % 60;
    return m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  /** Shows where the timer is now, and beeps when it has just gone on. A page that was asleep shows it without a beep. */
  function draw() {
    var data = currentData, now = serverNow(), at = timerAt(data, now);

    if (lastStep !== null && at.step !== null && at.step > lastStep && now - at.changed <= FRESH_MS) tripleBeep();
    lastStep = at.step;

    if (at.status === 'stopped') {
      showIdle();
    } else {
      showActive();
      titleDisplay.textContent = data.title || 'Event Timer';
      roundDisplay.textContent = 'Round ' + at.round;
      countdownEl.textContent = formatTime(at.left);
      phaseLabel.textContent = at.phase === 'switching' ? 'Switch Tables!' : 'Main Timer';
      var look = 'timer-display-area timer-phase-' + at.phase + (at.status === 'paused' ? ' timer-paused' : '');
      if (displayEl.className !== look) displayEl.className = look;
    }

    if (isAdmin && data && data.status === 'running') catchUp(data, at);
  }

  /** What the database keeps of where the timer is, or undefined when it says so already. */
  function stored(data, at) {
    if (at.status === data.status && at.phase === (data.currentPhase || 'main') && at.round === (data.round || 1)) return undefined;
    var next = {};
    Object.keys(data).forEach(function(k) { next[k] = data[k]; });
    next.status = at.status;
    next.currentPhase = at.phase;
    next.round = at.round;
    next.startedAt = at.startedAt;
    next.elapsed = at.status === 'stopped' ? (at.phase === 'switching' ? data.switchingTime : data.duration) || 0 : 0;
    return next;
  }

  /**
   * A chair's page stores the new phase and round, with the moment it began, so nobody sees a jump. In a transaction, from
   * what is stored by then: when two chairs' pages do it at the same moment, the second one finds nothing left to change.
   */
  function catchUp(data, at) {
    var change = [at.status, at.phase, at.round, data.startedAt].join(' ');
    if ((change === caughtUp && !(retryAt && serverNow() >= retryAt)) || !stored(data, at)) return;
    caughtUp = change;   // asked once; when that fails, again after a few seconds and not on every draw
    retryAt = 0;
    timerRef.transaction(function(now) {
      if (!now) return now;
      return now.status === 'running' ? stored(now, timerAt(now, serverNow())) : undefined;
    }).catch(function() { retryAt = serverNow() + RETRY_MS; });
  }

  function showIdle() {
    idleEl.classList.remove('hidden');
    activeEl.classList.add('hidden');
  }

  function showActive() {
    idleEl.classList.add('hidden');
    activeEl.classList.remove('hidden');
  }

  // ── Controls ──
  function getInputDuration() {
    var m = parseFloat(durMinInput.value) || 0;
    var s = parseInt(durSecInput.value, 10) || 0;
    return Math.max(1, Math.round(m * 60) + s);
  }

  function onStart() {
    var dur = getInputDuration();
    var sw = parseInt(switchInput.value, 10) || 0;
    timerRef.set({
      title: titleInput.value.trim() || 'Event Timer',
      duration: dur,
      switchingTime: sw,
      currentPhase: 'main',
      startedAt: firebase.database.ServerValue.TIMESTAMP,
      elapsed: 0,
      round: 1,
      status: 'running',
      repeat: !!repeatCheck.checked,
      createdBy: firebase.auth().currentUser ? firebase.auth().currentUser.uid : ''
    });
  }

  function onPause() {
    if (!currentData || currentData.status !== 'running') return;
    var pressed = serverNow();
    // From what is stored by then, like catchUp: another chair's page may just have stored the next phase.
    timerRef.transaction(function(now) {
      if (!now) return now;
      if (now.status !== 'running') return undefined;
      var at = timerAt(now, pressed);
      if (at.status === 'stopped') return stored(now, at);
      now.status = 'paused';
      now.currentPhase = at.phase;
      now.round = at.round;
      now.elapsed = (pressed - at.startedAt) / 1000;
      return now;
    }).catch(function() {});
  }

  function onResume() {
    if (!currentData || currentData.status !== 'paused') return;
    timerRef.update({
      status: 'running',
      startedAt: firebase.database.ServerValue.TIMESTAMP
    });
  }

  function onReset() {
    if (!currentData) return;
    timerRef.update({
      currentPhase: 'main',
      elapsed: 0,
      round: 1,
      status: 'paused',
      startedAt: firebase.database.ServerValue.TIMESTAMP
    });
  }

  function onStop() {
    timerRef.update({ status: 'stopped', elapsed: 0 });
  }

  function updateControlState(data) {
    if (!isAdmin) return;
    var st = data ? data.status : null;
    var running = st === 'running';
    var paused  = st === 'paused';

    btnStart.classList.toggle('hidden', running || paused);
    btnPause.classList.toggle('hidden', !running);
    btnResume.classList.toggle('hidden', !paused);

    var inputs = controlsEl.querySelectorAll('input[type="text"], input[type="number"]');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].disabled = running || paused;
    }
    repeatCheck.disabled = running || paused;
  }

  // ── Firebase listener ──
  function startListening() {
    timerRef.on('value', function(snap) {
      currentData = snap.val();

      if (isAdmin) {
        updateControlState(currentData);
        if (currentData) {
          titleInput.value = currentData.title || '';
          var dur = currentData.duration || 120;
          durMinInput.value = Math.floor(dur / 60);
          durSecInput.value = dur % 60;
          switchInput.value = currentData.switchingTime || 0;
          repeatCheck.checked = !!currentData.repeat;
        }
      }

      draw();
    });
    // Not animation frames: a browser stops those in a tab behind another one, and that page has to beep too.
    setInterval(draw, 200);
  }

  // ── Init ──
  function init() {
    PortalAuth.requireAuth().then(function(profile) {
      if (!profile) return;
      PortalAuth.initNav(profile);

      isAdmin = (profile.role === 'admin' || profile.role === 'rush_chair');
      if (isAdmin) {
        controlsEl.classList.remove('hidden');
        btnStart.addEventListener('click', onStart);
        btnPause.addEventListener('click', onPause);
        btnResume.addEventListener('click', onResume);
        btnReset.addEventListener('click', onReset);
        btnStop.addEventListener('click', onStop);
      }

      ['click', 'touchend', 'keydown'].forEach(function(t) { document.addEventListener(t, unlockSound); });
      showSound();
      startListening();
    });
  }

  global.EventTimer = { at: timerAt };   // for scripts/timer-tests.js

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
