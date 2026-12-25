#!/usr/bin/env node
/**
 * The vote screen (portal/voting.html + portal/js/voting.js), run for real in node on a small tree DOM built from the
 * page, with the real db.js over an in-memory stand-in for firebase.database() (listeners, writes that succeed, hang or
 * are refused). PortalAuth is stubbed and localStorage is a memory map. Every write lands in the in-memory store;
 * nothing touches the live database. Every name is invented.
 * Checks:
 *   - "Up next" after Standards closes a poll names the poll after it (nothing after the last poll), never the poll
 *     that just closed; while a poll is upcoming it still names that poll; a vote answered after the close (before the
 *     next name is in) does not cost the waiting card its "Up next" line;
 *   - Change vote: while the new vote is sending only the new pick is marked; a refused write marks the vote that is
 *     still in again and unlocks the choices;
 *   - Submit with ratings missing on a scorecard: the error is brought into view (on a phone it sits below the long
 *     review list);
 *   - a code pasted with spaces around or inside it (as copied from a group chat) fits the code box and joins;
 *   - names go in as text: a candidate, option or poll named like <img src=x onerror=...> shows as typed on the card,
 *     the "Selected" and "Sending" notes and "Your vote is in", and adds no element or handler;
 *   - the term under the title is settings/currentTerm ('S27' -> 'Spring 2027') once signed in, and the date guess
 *     when it is missing or the read is refused.
 * Usage: node scripts/vote-screen-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var HTML = src('portal/voting.html'), DB_JS = src('portal/js/db.js'), VOTING_JS = src('portal/js/voting.js');

var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK   ' + name); }
  else { fail++; console.log('FAIL ' + name + '\n     got      ' + g + '\n     expected ' + w); }
}
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL an unhandled rejection: ' + (e && e.stack || e)); });

// ── A small tree DOM: elements and text, ids, classes, attributes, innerHTML, style, click listeners ──
var VOID = { input: 1, img: 1, br: 1, meta: 1, link: 1, hr: 1, source: 1 };
function decode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); }
function Text(t) { this.nodeType = 3; this.data = t; this.parentNode = null; }
function El(doc, tag, attrs) {
  this.ownerDocument = doc; this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs || {};
  this.childNodes = []; this.parentNode = null; this.listeners = {}; this.style = {}; this.scrolledIntoView = 0;
  this.value = this.attrs.value || ''; this.disabled = 'disabled' in this.attrs;
}
El.prototype = {
  get id() { return this.attrs.id || ''; }, set id(v) { this.attrs.id = String(v); },
  get type() { return (this.attrs.type || '').toLowerCase(); }, set type(v) { this.attrs.type = String(v); },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get textContent() { return this.childNodes.map(function (n) { return n.nodeType === 3 ? n.data : n.textContent; }).join(''); },
  set textContent(v) { this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(String(v))); },
  set innerHTML(html) { this.childNodes = []; parseInto(this.ownerDocument, this, String(html)); },
  get classList() {
    var self = this;
    function list() { return self.className.split(/\s+/).filter(Boolean); }
    function set(a) { self.className = a.join(' '); }
    return {
      contains: function (c) { return list().indexOf(c) !== -1; },
      add: function (c) { var a = list(); if (a.indexOf(c) === -1) a.push(c); set(a); },
      remove: function (c) { set(list().filter(function (x) { return x !== c; })); },
      toggle: function (c, on) { var has = list().indexOf(c) !== -1; if (on === undefined) on = !has; if (on) this.add(c); else this.remove(c); return on; }
    };
  },
  getAttribute: function (a) { return Object.prototype.hasOwnProperty.call(this.attrs, a) ? this.attrs[a] : null; },
  setAttribute: function (a, v) { this.attrs[a] = String(v); },
  appendChild: function (c) { c.parentNode = this; this.childNodes.push(c); return c; },
  removeChild: function (c) { this.childNodes = this.childNodes.filter(function (n) { return n !== c; }); c.parentNode = null; return c; },
  querySelectorAll: function (sel) { return queryAll(this, sel); },
  querySelector: function (sel) { return queryAll(this, sel)[0] || null; },
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  fire: function (t, extra) {
    var ev = { type: t, target: this, preventDefault: function () {} };
    Object.keys(extra || {}).forEach(function (k) { ev[k] = extra[k]; });
    var self = this;
    (this.listeners[t] || []).slice().forEach(function (fn) { fn.call(self, ev); });
  },
  click: function () { if (!this.disabled) this.fire('click'); },
  focus: function () {},
  scrollIntoView: function () { this.scrolledIntoView++; }
};
function descendants(node, out) {
  node.childNodes.forEach(function (c) { if (c.nodeType === 1) { out.push(c); descendants(c, out); } });
  return out;
}
function matchSimple(el, sel) {
  var m = /^([a-z0-9]*)((?:#[\w-]+|\.[\w-]+)*)$/i.exec(sel.trim());
  if (!m) throw new Error('selector not supported by the test DOM: ' + sel);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  return (m[2].match(/#[\w-]+|\.[\w-]+/g) || []).every(function (p) {
    return p[0] === '#' ? el.id === p.slice(1) : el.classList.contains(p.slice(1));
  });
}
function queryAll(scope, sel) {
  var lists = sel.split(',').map(function (s) { return s.trim().split(/\s+/); });
  return descendants(scope, []).filter(function (el) {
    return lists.some(function (parts) {
      if (!matchSimple(el, parts[parts.length - 1])) return false;
      var i = parts.length - 2;
      for (var a = el.parentNode; a && i >= 0 && a.nodeType === 1; a = a.parentNode) if (matchSimple(a, parts[i])) i--;
      return i < 0;
    });
  });
}
function parseInto(doc, top0, html) {
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  var stack = [top0], re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g, m;
  while ((m = re.exec(html))) {
    var top = stack[stack.length - 1];
    if (m[4] !== undefined) { if (m[4].trim()) top.appendChild(new Text(decode(m[4]))); continue; }
    var tag = m[2].toLowerCase();
    if (m[1]) { for (var i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag.toUpperCase()) { stack.length = i; break; } continue; }
    var attrs = {}, a, are = /([\w:-]+)(?:="([^"]*)")?/g;
    while ((a = are.exec(m[3]))) attrs[a[1]] = a[2] === undefined ? '' : decode(a[2]);
    var el = new El(doc, tag, attrs);
    top.appendChild(el);
    if (!VOID[tag] && !/\/$/.test(m[3])) stack.push(el);
  }
}

// ── An in-memory firebase: once, on/off (listeners told of every change under or over their path), set, update,
// remove, onDisconnect. world.writeMode: 'ok', 'hang' (the write never comes back, as offline), 'held' (the write lands,
// its answer waits in world.heldWrites until the test releases it) or 'fail' (refused).
// world.hold = { path: p, queue: [] } holds the next read of p (a slow network) until the test releases it. ──
function makeFirebase(data, world) {
  var listeners = [];
  function parts(p) { return String(p || '').split('/').filter(Boolean); }
  function norm(p) { return parts(p).join('/'); }
  function get(p) {
    var cur = data;
    parts(p).forEach(function (k) { cur = (cur == null || typeof cur !== 'object' || cur[k] === undefined) ? null : cur[k]; });
    return cur === undefined ? null : cur;
  }
  function setRaw(p, v) {
    var ks = parts(p), cur = data;
    for (var i = 0; i < ks.length - 1; i++) { if (cur[ks[i]] == null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {}; cur = cur[ks[i]]; }
    if (v === null || v === undefined) delete cur[ks[ks.length - 1]]; else cur[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  }
  function snap(p) { var v = get(p); v = v == null ? null : JSON.parse(JSON.stringify(v)); return { val: function () { return v; }, exists: function () { return v !== null; } }; }
  function related(a, b) { return a === b || a.indexOf(b + '/') === 0 || b.indexOf(a + '/') === 0; }
  function notify(p) {
    listeners.slice().forEach(function (l) {
      if (related(l.path, p)) setImmediate(function () { if (listeners.indexOf(l) !== -1) l.cb(snap(l.path)); });
    });
  }
  function done() {
    if (world.writeMode === 'hang') return new Promise(function () {});
    if (world.writeMode === 'held') return new Promise(function (res) { (world.heldWrites = world.heldWrites || []).push(res); });
    if (world.writeMode === 'fail') return Promise.reject(new Error('PERMISSION_DENIED: test'));
    return Promise.resolve();
  }
  function ref(p) {
    p = norm(p);
    return {
      child: function (c) { return ref(p + '/' + c); },
      once: function () {
        if (world.denyRead && world.denyRead === p) return Promise.reject(new Error('PERMISSION_DENIED: test'));
        if (world.hold && world.hold.path === p) {
          var h = world.hold; world.hold = null;
          return new Promise(function (res) { h.queue.push(function () { res(snap(p)); }); });
        }
        return new Promise(function (res) { setImmediate(function () { res(snap(p)); }); });
      },
      on: function (ev, cb) {
        var l = { path: p, cb: cb };
        listeners.push(l);
        setImmediate(function () { if (listeners.indexOf(l) !== -1) cb(snap(p)); });
        return cb;
      },
      off: function (ev, cb) { listeners = listeners.filter(function (l) { return !(l.path === p && (!cb || l.cb === cb)); }); },
      set: function (v) { if (world.writeMode === 'ok' || world.writeMode === 'held') { setRaw(p, v); notify(p); } return done(); },
      update: function (u) {
        if (world.writeMode === 'ok' || world.writeMode === 'held') Object.keys(u).forEach(function (k) { var q = norm(p + '/' + k); setRaw(q, u[k]); notify(q); });
        return done();
      },
      remove: function () { setRaw(p, null); notify(p); return Promise.resolve(); },
      onDisconnect: function () { var r = function () { return Promise.resolve(); }; return { update: r, set: r, remove: r, cancel: r }; }
    };
  }
  var database = function () { return { ref: function (q) { return ref(q || ''); } }; };
  database.ServerValue = { TIMESTAMP: { '.sv': 'timestamp' } };
  return {
    firebase: { database: database, auth: function () { return { currentUser: { uid: 'u-test' } }; } },
    set: function (p, v) { setRaw(p, v); notify(norm(p)); },
    get: function (p) { var v = get(p); return v == null ? null : JSON.parse(JSON.stringify(v)); }
  };
}

function settle(n) {
  return new Promise(function (resolve) { var i = 0; (function tick() { if (++i > (n || 30)) return resolve(); setImmediate(tick); })(); });
}

// ── The invented session ──
function fixture() {
  return {
    '.info': { connected: true },
    sessionByCode: { TEST1: 's1', SPRINGRUSH26: 's1' },
    sessions: { s1: {
      meta: { status: 'active', sessionTitle: 'Spring rush', voteOptions: ['Yes', 'No', 'Abstain'] },
      currentPollIndex: 0,
      pollOrder: ['p1', 'p2', 'p3', 'p4'],
      roster: [{ name: 'Casey Vale', number: 4 }, { name: 'Drew Ford', number: 9 }],
      connectedBrothers: {},
      polls: {
        p1: { name: 'Casey Vale', type: 'regular', options: ['Yes', 'No', 'Abstain'], rosterIndex: 0, status: 'upcoming' },
        p2: { name: 'Drew Ford', type: 'regular', options: ['Yes', 'No', 'Abstain'], rosterIndex: 1, status: 'upcoming' },
        p3: { name: 'Motion to approve the spring calendar', type: 'motion', status: 'upcoming' },
        p4: { name: 'Round one ratings', type: 'rush_prelim', candidates: ['Casey Vale', 'Drew Ford', 'Robin Hale'], status: 'upcoming' }
      }
    } }
  };
}

/** Loads voting.html with the real db.js and voting.js (on `data`, the invented session by default; `denyRead` refuses
 *  one path's reads). Resolves once the page has started. */
function page(data, denyRead) {
  var world = { writeMode: 'ok', denyRead: denyRead || null };
  var fb = makeFirebase(data || fixture(), world);
  var doc = { readyState: 'complete', listeners: {} };
  var rootEl = new El(doc, 'html', {});
  parseInto(doc, rootEl, HTML.slice(HTML.indexOf('<body'), HTML.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return queryAll(rootEl, '#' + id)[0] || null; };
  doc.querySelector = function (sel) { return queryAll(rootEl, sel)[0] || null; };
  doc.querySelectorAll = function (sel) { return queryAll(rootEl, sel); };
  doc.createElement = function (tag) { return new El(doc, tag, {}); };
  doc.addEventListener = function () {};
  var mem = {};
  var ls = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = String(v); },
    removeItem: function (k) { delete mem[k]; },
    key: function (i) { return Object.keys(mem)[i] || null; }
  };
  Object.defineProperty(ls, 'length', { get: function () { return Object.keys(mem).length; } });
  var ctx = {
    console: { log: function () {}, error: function () {}, warn: function () {} },
    setTimeout: setTimeout, clearTimeout: clearTimeout, Promise: Promise, JSON: JSON, Object: Object, Array: Array,
    String: String, Number: Number, Math: Math, Date: Date, Error: Error, parseInt: parseInt,
    document: doc, firebase: fb.firebase, localStorage: ls, addEventListener: function () {},
    PortalAuth: {
      requireAuth: function () { return Promise.resolve({ uid: 'u-test', role: 'brother', name: 'Test Brother' }); },
      initNav: function () {}
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(DB_JS, ctx, { filename: 'portal/js/db.js' });
  vm.runInContext(VOTING_JS, ctx, { filename: 'portal/js/voting.js' });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, fb: fb, world: world,
    hidden: function (id) { return $(id).classList.contains('hidden'); },
    q: function (sel) { return queryAll(rootEl, sel); },
    /** Every element on the page. */
    all: function () { return descendants(rootEl, []); },
    /** The choice buttons on the ballot, as "label" or "label*" when marked as the pick. */
    choices: function () { return queryAll($('vote-options'), '.vote-btn').map(function (b) { return b.textContent + (b.classList.contains('voted') ? '*' : ''); }); },
    tap: function (label) {
      var b = queryAll($('vote-options'), '.vote-btn').filter(function (x) { return x.textContent === label; })[0];
      if (!b) throw new Error('no choice ' + label);
      b.click();
      return settle();
    },
    button: function (text) { return pg.q('button').filter(function (b) { return b.textContent.trim() === text; })[0] || null; },
    join: function (typed) { $('access-code').value = typed; $('access-code').fire('keydown', { key: 'Enter' }); return settle(); },
    /** Standards moves the session to a poll and sets its status. */
    poll: function (pid, status) {
      fb.set('sessions/s1/polls/' + pid + '/status', status);
      fb.set('sessions/s1/currentPollIndex', fb.get('sessions/s1/pollOrder').indexOf(pid));
      return settle();
    }
  };
  return settle().then(function () { return pg; });
}

/** What a browser puts in a box with a maxlength when this text is pasted: the text, cut at maxlength. */
function pasted(box, text) {
  var max = parseInt(box.getAttribute('maxlength'), 10);
  return isFinite(max) ? text.slice(0, max) : text;
}

page().then(function (pg) {
  // ── "Up next" never names the poll that just closed ──
  return pg.join('TEST1').then(function () {
    eq('joined: the waiting card shows', pg.hidden('step-waiting'), false);
    return pg.poll('p1', 'upcoming');
  }).then(function () {
    eq('an upcoming candidate: the card is up, "Up next" is not repeated under it', pg.hidden('waiting-next'), true);
    return pg.poll('p1', 'open');
  }).then(function () {
    eq('the poll opens: the ballot shows', pg.hidden('step-vote'), false);
    return pg.poll('p1', 'closed');
  }).then(function () {
    eq('Standards closes the poll: the waiting card says so', pg.$('waiting-msg').textContent, 'Voting on this candidate is closed.');
    eq('...and "Up next" names the poll after it, not the one that closed',
      [pg.$('waiting-next').textContent, pg.hidden('waiting-next')], ['Up next: Drew Ford', false]);
    return pg.poll('p3', 'upcoming');
  }).then(function () {
    eq('an upcoming poll with no candidate card: "Up next" names that poll',
      [pg.$('waiting-next').textContent, pg.hidden('waiting-next')], ['Up next: Motion to approve the spring calendar', false]);
    return pg.poll('p4', 'closed');
  }).then(function () {
    eq('the last poll closed: no "Up next" line (nothing comes after it)',
      [pg.$('waiting-next').textContent, pg.hidden('waiting-next')], ['', true]);
  });
}).then(function () {
  // A slow read of the next poll's name that comes back after Standards has already moved on is dropped
  return page().then(function (pg) {
    var hold = { path: 'sessions/s1/polls/p2/name', queue: [] };
    return pg.join('TEST1').then(function () { return pg.poll('p1', 'open'); }).then(function () {
      pg.world.hold = hold;
      return pg.poll('p1', 'closed');
    }).then(function () {
      eq('closed, the next name still on its way: no "Up next" line yet (not the closed poll)',
        [pg.$('waiting-next').textContent, pg.hidden('waiting-next')], ['', true]);
      return pg.poll('p2', 'upcoming');
    }).then(function () {
      eq('Standards moves on to the next candidate: his card, no "Up next" under it', pg.hidden('waiting-next'), true);
      hold.queue.forEach(function (release) { release(); });
      return settle();
    }).then(function () {
      eq('...and the late answer does not bring "Up next" back under his card', pg.hidden('waiting-next'), true);
    });
  });
}).then(function () {
  // A vote sent just before Standards closes the poll, answered after the close but before the next poll's name is in:
  // the answer redraws the (hidden) ballot, and that must not cost the waiting card its "Up next" line
  return page().then(function (pg) {
    var hold = { path: 'sessions/s1/polls/p2/name', queue: [] };
    return pg.join('TEST1').then(function () { return pg.poll('p1', 'open'); }).then(function () {
      pg.world.writeMode = 'held';
      return pg.tap('Yes');
    }).then(function () {
      pg.world.hold = hold;
      pg.fb.set('sessions/s1/polls/p1/status', 'closed');
      return settle();
    }).then(function () {
      eq('closed with the vote still on its way: the waiting card shows', pg.hidden('step-waiting'), false);
      (pg.world.heldWrites || []).forEach(function (release) { release(); });
      return settle();
    }).then(function () {
      hold.queue.forEach(function (release) { release(); });
      return settle();
    }).then(function () {
      eq('...the vote is in', pg.fb.get('sessions/s1/polls/p1/votes/u-test/vote'), 'Yes');
      eq('...and once the next name is in, "Up next" names it on the waiting card',
        [pg.$('waiting-next').textContent, pg.hidden('waiting-next')], ['Up next: Drew Ford', false]);
    });
  });
}).then(function () {
  // ── Change vote: one pick at a time while the new vote is sending ──
  return page().then(function (pg) {
    return pg.join('TEST1').then(function () { return pg.poll('p3', 'open'); }).then(function () {
      eq('a motion: Yes, No and Abstain, none picked', pg.choices(), ['Yes', 'No', 'Abstain']);
      return pg.tap('No');
    }).then(function () {
      eq('voted No: the vote is in', pg.fb.get('sessions/s1/polls/p3/votes/u-test/vote'), 'no');
      pg.button('Change vote').click();
      return settle();
    }).then(function () {
      eq('Change vote: the vote that is in is marked', pg.choices(), ['Yes', 'No*', 'Abstain']);
      pg.world.writeMode = 'hang';
      return pg.tap('Yes');
    }).then(function () {
      eq('tapping Yes while the new vote is sending: only Yes is marked', pg.choices(), ['Yes*', 'No', 'Abstain']);
    });
  });
}).then(function () {
  return page().then(function (pg) {
    return pg.join('TEST1').then(function () { return pg.poll('p3', 'open'); }).then(function () {
      return pg.tap('No');
    }).then(function () {
      pg.button('Change vote').click();
      return settle();
    }).then(function () {
      pg.world.writeMode = 'fail';
      return pg.tap('Yes');
    }).then(function () {
      eq('a refused change: No (still the vote that is in) is marked again, Yes is not', pg.choices(), ['Yes', 'No*', 'Abstain']);
      eq('...the choices are unlocked', pg.q('#vote-options .vote-btn').map(function (b) { return b.disabled; }), [false, false, false]);
      eq('...and the error shows', pg.hidden('vote-error'), false);
      eq('...the vote in the database is still No', pg.fb.get('sessions/s1/polls/p3/votes/u-test/vote'), 'no');
    });
  });
}).then(function () {
  // ── Submit with ratings missing: the error is brought into view ──
  return page().then(function (pg) {
    return pg.join('TEST1').then(function () { return pg.poll('p4', 'open'); }).then(function () {
      eq('a scorecard of three: the first candidate is up', pg.choices(), ['-2', '-1', '0', '+1', '+2']);
      return pg.tap('+1');
    }).then(function () {
      pg.button('Review all').click();
      return settle();
    }).then(function () {
      eq('the review screen: one of three rated', pg.q('#quiz-host .quiz-counter')[0].textContent, 'Review: 1 of 3 rated');
      pg.$('btn-submit-scorecard').click();
      return settle();
    }).then(function () {
      eq('Submit with two missing: the error says so', [pg.$('vote-error').textContent, pg.hidden('vote-error')],
        ['You must answer for all 3 candidates. 2 remaining.', false]);
      eq('...and it is brought into view (on a phone it is below the review list)', pg.$('vote-error').scrolledIntoView > 0, true);
      eq('...nothing was sent', pg.fb.get('sessions/s1/polls/p4/votes'), null);
    });
  });
}).then(function () {
  // ── A pasted code with spaces still joins ──
  var cases = [' SPRINGRUSH26', 'SPRINGRUSH26 ', 'spring rush 26', '  SPRINGRUSH26  '];
  return cases.reduce(function (chain, text) {
    return chain.then(function () {
      return page().then(function (pg) {
        return pg.join(pasted(pg.$('access-code'), text)).then(function () {
          eq('the code pasted as ' + JSON.stringify(text) + ' joins the session', [pg.hidden('step-waiting'), pg.hidden('join-error')], [false, true]);
        });
      });
    });
  }, Promise.resolve()).then(function () {
    return page().then(function (pg) {
      var max = parseInt(pg.$('access-code').getAttribute('maxlength'), 10);
      eq('the code box still has a length limit', isFinite(max) && max >= 12 && max <= 32, true);
    });
  });
}).then(function () {
  // ── Names go in as text ──
  var IMG = '<img src=x onerror=window.__xss=1>';
  var data = fixture(), s1 = data.sessions.s1;
  s1.meta.sessionTitle = 'Spring "rush" <b>night</b> & more';
  s1.roster[0].name = IMG;
  s1.polls.p1 = { name: IMG, type: 'regular', options: [IMG, 'Abstain'], rosterIndex: 0, status: 'upcoming' };
  return page(data).then(function (pg) {
    /** Elements a name could have brought in: an event handler attribute, the name's img, or a b, svg or script tag. */
    function injected() {
      return pg.all().filter(function (e) {
        return /^(B|SVG|SCRIPT)$/.test(e.tagName) || (e.tagName === 'IMG' && e.getAttribute('src') === 'x') ||
          Object.keys(e.attrs).some(function (a) { return /^on/i.test(a); });
      }).length;
    }
    function waitingChoice(label) {
      var b = pg.q('#waiting-candidate .vote-btn').filter(function (x) { return x.textContent === label; })[0];
      if (!b) throw new Error('no choice ' + label);
      b.click();
      return settle();
    }
    return pg.join('TEST1').then(function () { return pg.poll('p1', 'upcoming'); }).then(function () {
      eq('a candidate named like a tag: his card shows the name as typed', pg.q('#waiting-candidate .candidate-name')[0].textContent, '#4  ' + IMG);
      eq('...and so does his choice button', pg.q('#waiting-candidate .vote-btn').map(function (b) { return b.textContent; }), [IMG, 'Abstain']);
      return waitingChoice(IMG);
    }).then(function () {
      eq('picked before the poll opens: "Selected" names the pick as typed',
        pg.q('#waiting-candidate .lockin-selected')[0].textContent, 'Selected: ' + IMG + '. It will be sent automatically when the poll opens. Tap another to change.');
      eq('...and nothing was added to the page', injected(), 0);
      return pg.poll('p1', 'open');
    }).then(function () {
      eq('the poll opens: the pick is sent, and "Your vote is in" names it as typed',
        pg.$('vote-confirm').textContent, 'Your vote is in: ' + IMG + '. You can change it while the poll is open.');
      eq('...the poll and session titles show as typed', [pg.$('poll-title').textContent, pg.$('session-title').textContent], [IMG, s1.meta.sessionTitle]);
      eq('...the vote that went in is the name itself', pg.fb.get('sessions/s1/polls/p1/votes/u-test/vote'), IMG);
      eq('...and nothing was added to the page', injected(), 0);
    });
  });
}).then(function () {
  // ── The term under the title ──
  var d = new Date(), guess = (d.getMonth() >= 6 ? 'Fall ' : 'Spring ') + d.getFullYear();
  return page().then(function (pg) {
    eq('no settings/currentTerm: the term is the date guess', pg.$('vote-term').textContent, guess);
    var data = fixture();
    data.settings = { currentTerm: 'S27' };
    return page(data);
  }).then(function (pg) {
    eq('settings/currentTerm S27: the term reads Spring 2027 (as on every other page)', pg.$('vote-term').textContent, 'Spring 2027');
    var data = fixture();
    data.settings = { currentTerm: 'F26' };
    return page(data, 'settings/currentTerm');
  }).then(function (pg) {
    eq('a refused read: the date guess stays, and the page still works', [pg.$('vote-term').textContent, pg.hidden('step-enter-code')], [guess, false]);
  });
}).then(function () {
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}, function (e) {
  console.log('FAIL the run stopped: ' + (e && e.stack || e));
  process.exit(1);
});
