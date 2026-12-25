/**
 * What the sign-in wall says while a page loads. The first script in the head of every walled page, so it also works
 * when Firebase or auth.js never arrives. It only draws: a bar, a line of text and a Reload button. It never takes the
 * wall down, never signs anyone in or out and never reloads by itself. auth.js tells it how far the page is.
 *
 *   after BAR_MS     a bar under the spinner; it moves with real steps and never goes back
 *   after TEXT_MS    what the page is waiting for
 *   after STUCK_MS   "This is taking longer than usual" and Reload
 *   after HINT_MS    a tip about wifi
 * A script that did not load, a phone that is offline and an account that could not be read are said at once.
 *
 * Once the page is shown, watchReads counts its first reads: while they are slow a thin bar runs along the top, and after
 * STUCK_MS a line with Reload says so. The page stays usable, and the line goes away when the data lands. After a script
 * that did not load the line is there from the start and stays: without it the page cannot finish.
 */
(function (global) {
  'use strict';

  var BAR_MS = 2000, TEXT_MS = 4000, STUCK_MS = 10000, HINT_MS = 20000;
  var IDLE_MS = 300;    // no first read open for this long: the page has its data
  var LOOK_MS = 250;
  var STEPS = { scripts: 35, signin: 55, connected: 65, account: 80, shown: 90 };   // a choice, not measured shares
  var WAITING = { scripts: 'Signing you in…', signin: 'Connecting…', connected: 'Loading your account…', account: 'Opening the page…' };
  var TEXT = {
    slow: 'This is taking longer than usual. Your connection may be weak. You can wait or reload.',
    hint: ' If this keeps happening, switch between wifi and mobile data.',
    script: 'Part of the page did not load. Reload to try again.',
    account: 'We could not load your account. Reload to try again.',
    offline: 'You are offline. Connect to the internet, then reload.',
    data: 'Still loading. Your connection may be slow. You can wait or reload.'
  };
  // Not counted: photos come in after the page and never hold it up; .info is the connection itself.
  var NOT_COUNTED = /\/(memberPhotos|familyTree\/photos|\.info)(\/|$)/;
  // The site's own files and Firebase. The Excel and zip tools come from elsewhere and each says so itself when it is used.
  var NEEDED = /^((\.\.|\/portal)?\/?js\/|https:\/\/www\.gstatic\.com\/firebasejs\/)/;

  var doc = global.document;
  var startedAt = Date.now() - (global.performance && global.performance.now ? global.performance.now() : 0);
  var up = true, step = 'scripts', pct = 0, problem = null, timer = null, box = null;
  var broken = null;    // the line about a script that did not load, once the page is shown
  var reads = null;     // the first reads after the wall: { open, asked, shownAt, quietAt, bar, line }

  function elapsed() { return Date.now() - startedAt; }
  function el(tag, cls) { var e = doc.createElement(tag); e.className = cls; return e; }
  function setText(e, t) { if (e.textContent !== t) e.textContent = t; }   // a screen reader says it once
  function reloadButton() {
    var b = el('button', 'wall-reload');
    b.setAttribute('type', 'button');
    b.textContent = 'Reload';
    b.addEventListener('click', function () { global.location.reload(); });
    return b;
  }

  // ── While the wall is up ──

  function build() {
    var sp = doc.getElementById('auth-spinner');
    if (!sp) return null;
    if (box && box.root.parentNode === sp) return box;
    box = { root: el('div', 'wall-more'), bar: el('div', 'wall-bar'), fill: el('span', ''), text: el('p', 'wall-text'), reload: reloadButton() };
    box.bar.setAttribute('aria-hidden', 'true');
    box.text.setAttribute('role', 'status');
    box.bar.appendChild(box.fill);
    [box.bar, box.text, box.reload].forEach(function (e) { box.root.appendChild(e); });
    sp.appendChild(box.root);
    return box;
  }

  function draw() {
    var ms = elapsed(), offline = global.navigator && global.navigator.onLine === false;
    var why = problem || (offline ? 'offline' : ms >= STUCK_MS ? 'slow' : null);
    if (!why && ms < BAR_MS) return;
    var b = build();
    if (!b) return;
    b.bar.classList.toggle('hidden', !!problem);
    b.fill.style.width = pct + '%';
    setText(b.text, why ? TEXT[why] + (why === 'slow' && ms >= HINT_MS ? TEXT.hint : '') : ms >= TEXT_MS ? WAITING[step] : '');
    b.reload.classList.toggle('hidden', !why);
  }

  /** auth.js: this much is done ('signin', 'connected', 'account'). Never goes back. */
  function setStep(name) {
    if (!up || !(STEPS[name] > (step === 'scripts' ? 0 : STEPS[step]))) return;
    step = name;
    pct = Math.max(pct, STEPS[name]);
    draw();
  }

  /** The page cannot go on by itself: 'script' or 'account'. */
  function stuck(kind) { if (up && TEXT[kind]) { problem = kind; draw(); } }

  /** The wall is up again (Back to a page the browser kept). */
  function lock() {
    startedAt = Date.now(); up = true; step = 'scripts'; pct = 0; problem = null;
    if (!timer) timer = setInterval(look, LOOK_MS);
  }

  /** The page is shown. */
  function done() {
    if (!up) return;
    up = false; box = null;
    if (problem === 'script' && !broken) broken = line(TEXT.script);
    if (reads) { reads.shownAt = Date.now(); look(); } else stop();
  }

  function stop() { clearInterval(timer); timer = null; }

  // ── Once the page is shown ──

  /** A line with Reload along the bottom of the window. */
  function line(text) {
    var l = el('div', 'load-line'), t = el('p', '');
    t.setAttribute('role', 'status');
    l.appendChild(t);
    l.appendChild(reloadButton());
    doc.body.appendChild(l);
    setText(t, text);
    return l;
  }

  /**
   * Counts the reads of the page's first load, through firebase.database.Query.prototype: every once(), and the first
   * answer of every on('value') (a once() on the same place, which shares the listener's download). When none has been
   * open for IDLE_MS after the page is shown, the library's own functions are put back, so later reads and saves are
   * never touched.
   */
  function watchReads(proto) {
    if (reads || !proto || typeof proto.once !== 'function') return;
    var once = proto.once, on = proto.on, r;
    r = reads = { open: 0, asked: 0, shownAt: 0, quietAt: 0, bar: null, line: null, restore: function () { proto.once = once; proto.on = on; } };
    function count(p) {
      function answered() { r.open--; if (!r.open) r.quietAt = Date.now(); }
      r.open++; r.asked++;
      p.then(answered, answered);
    }
    function counted(query) { return reads === r && !NOT_COUNTED.test(String(query)); }
    proto.once = function () {
      var p = once.apply(this, arguments);
      if (counted(this)) count(p);
      return p;
    };
    proto.on = function (type) {
      var cb = on.apply(this, arguments);
      if (type === 'value' && counted(this)) count(once.call(this, 'value'));
      return cb;
    };
  }

  function drawReads() {
    var r = reads, now = Date.now(), waited = now - r.shownAt;
    if (!r.open && now - Math.max(r.quietAt, r.shownAt) >= IDLE_MS) {
      r.restore();
      [r.bar, r.line].forEach(function (e) { if (e) e.remove(); });
      reads = null;
      stop();
      return;
    }
    if (r.open && !r.bar && elapsed() >= BAR_MS) {
      r.bar = el('div', 'load-bar');
      r.bar.setAttribute('aria-hidden', 'true');
      r.bar.appendChild(el('span', ''));
      doc.body.appendChild(r.bar);
    }
    if (r.bar) {
      pct = Math.max(pct, STEPS.shown + Math.round((100 - STEPS.shown) * (r.asked - r.open) / Math.max(r.asked, 1)));
      r.bar.firstChild.style.width = pct + '%';
    }
    if (r.open && !r.line && !broken && waited >= STUCK_MS) r.line = line(TEXT.data);
  }

  function look() { if (up) draw(); else if (reads) drawReads(); else stop(); }

  // A script the page needs did not arrive.
  global.addEventListener('error', function (e) {
    var t = e && e.target;
    if (t && t.tagName === 'SCRIPT' && !t.async && NEEDED.test(t.getAttribute('src') || '')) stuck('script');
  }, true);
  // Each script that arrives moves the bar a little, up to the first real step. On the document: a file's load event never
  // reaches the window.
  doc.addEventListener('load', function (e) {
    if (up && step === 'scripts' && e && e.target && e.target.tagName === 'SCRIPT') pct = Math.min(STEPS.scripts, pct + 4);
  }, true);
  ['online', 'offline'].forEach(function (name) { global.addEventListener(name, look); });
  timer = setInterval(look, LOOK_MS);

  global.PortalWall = { step: setStep, stuck: stuck, lock: lock, done: done, watchReads: watchReads };
})(typeof window !== 'undefined' ? window : this);
