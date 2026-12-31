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
 *     when it is missing or the read is refused;
 *   - the deck with the photos is asked for once, after the first poll's fields and status: the ballot is there without it, the
 *     photos come in when it arrives and change nothing already done (voted, a quiz half way, a reload, another poll);
 *   - a pledge gets one plain sentence and no code box, and nothing of a vote is read.
 * And the Regent display (portal/regent.html + portal/js/regent.js) on the same database: it draws the poll that is up, its
 * candidate and who has not voted, reads no ballot, and listens to one poll at a time.
 * Usage: node scripts/vote-screen-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var DB_JS = src('portal/js/db.js'), AUTH_JS = src('portal/js/auth.js');

var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK   ' + name); }
  else { fail++; console.log('FAIL ' + name + '\n     got      ' + g + '\n     expected ' + w); }
}
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL an unhandled rejection: ' + (e && e.stack || e)); });

var DOM = require('./lib/tiny-dom.js'), El = DOM.El, queryAll = DOM.queryAll, parseInto = DOM.parseInto;

// ── An in-memory firebase: once, on/off (listeners told of every change under or over their path), set, update,
// remove, onDisconnect. world.writeMode: 'ok', 'hang' (the write never comes back, as offline), 'held' (the write lands,
// its answer waits in world.heldWrites until the test releases it) or 'fail' (refused).
// world.hold = { path: p, queue: [] } holds the next read of p (a slow network) until the test releases it. world.asked is every
// path read or listened to, in order; listening() is what is listened to now. ──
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
    function read() {
      if (world.denyRead && world.denyRead === p) return Promise.reject(new Error('PERMISSION_DENIED: test'));
      if (world.hold && world.hold.path === p) {
        var h = world.hold; world.hold = null;
        return new Promise(function (res) { h.queue.push(function () { res(snap(p)); }); });
      }
      return new Promise(function (res) { setImmediate(function () { res(snap(p)); }); });
    }
    return {
      child: function (c) { return ref(p + '/' + c); },
      once: function (ev, cb) {
        world.asked.push(p);
        var got = read();
        if (cb) got.then(cb);
        return got;
      },
      on: function (ev, cb) {
        world.asked.push(p);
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
    /** One write in several places, as Standards sends it: whoever listens sees all of it at once. */
    update: function (u) { Object.keys(u).forEach(function (k) { setRaw(k, u[k]); }); Object.keys(u).forEach(function (k) { notify(norm(k)); }); },
    listening: function () { return listeners.map(function (l) { return l.path; }); },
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
      roster: [{ name: 'Casey Vale', number: 4, photo: 'casey.jpg' }, { name: 'Drew Ford', number: 9, photo: 'drew.jpg' }],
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
 *  one path's reads). o: { page: 'regent' for that page instead, me: who is signed in, mem: what this phone has saved (the
 *  mem of an earlier page is a reload), hold: a read to hold from the start }. Resolves once the page has started. */
function page(data, denyRead, o) {
  o = o || {};
  var name = o.page || 'voting', HTML = src('portal/' + name + '.html');
  var world = { writeMode: 'ok', denyRead: denyRead || null, hold: o.hold || null, asked: [] };
  var fb = makeFirebase(data || fixture(), world);
  var doc = { readyState: 'complete', listeners: {} };
  var rootEl = new El(doc, 'html', {});
  parseInto(doc, rootEl, HTML.slice(HTML.indexOf('<body'), HTML.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return queryAll(rootEl, '#' + id)[0] || null; };
  doc.querySelector = function (sel) { return queryAll(rootEl, sel)[0] || null; };
  doc.querySelectorAll = function (sel) { return queryAll(rootEl, sel); };
  doc.createElement = function (tag) { return new El(doc, tag, {}); };
  doc.addEventListener = function () {};
  var mem = o.mem || {};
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
    document: doc, firebase: fb.firebase, localStorage: ls, addEventListener: function () {}, location: { hash: '' }
  };
  function me() { return Promise.resolve(Object.assign({ uid: 'u-test', role: 'brother', name: 'Test Brother' }, o.me)); }
  ctx.PortalAuth = { requireAuth: me, requireRegent: me, initNav: function () {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(/  function isPledge\([\s\S]*?\n  }\n/.exec(AUTH_JS)[0] + 'PortalAuth.isPledge = isPledge;', ctx);   // the real one
  vm.runInContext(DB_JS, ctx, { filename: 'portal/js/db.js' });
  vm.runInContext(src('portal/js/' + name + '.js'), ctx, { filename: 'portal/js/' + name + '.js' });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, fb: fb, world: world, mem: mem,
    text: function (id) { return $(id).textContent; },
    /** The photo on a card inside this element ('No photo', or null without a card). */
    photo: function (id) {
      var box = queryAll($(id), '.candidate-photo')[0];
      return !box ? null : box.tagName === 'IMG' ? box.getAttribute('src') : box.textContent;
    },
    hidden: function (id) { return $(id).classList.contains('hidden'); },
    q: function (sel) { return queryAll(rootEl, sel); },
    /** Every element on the page. */
    all: function () { return DOM.descendants(rootEl, []); },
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
      eq('...and it is brought into view (on a phone it is below the review list)', pg.$('vote-error').scrolls.length > 0, true);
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
}).then(async function () {
  // ── The ballot first, the deck with the photos after it ──
  var DECK = 'sessions/s1/roster', YNA = ['Yes', 'No', 'Abstain'];
  function slow(p) { return { path: p, queue: [] }; }
  function release(hold) { hold.queue.splice(0).forEach(function (go) { go(); }); return settle(); }
  function deckReads(pg) { return pg.world.asked.filter(function (p) { return p === DECK; }).length; }
  function vote(pg, pid) { return pg.fb.get('sessions/s1/polls/' + pid + '/votes/u-test/vote'); }
  function status(data, pid, to) { data.sessions.s1.polls[pid].status = to; return data; }

  var deck = slow(DECK), pg = await page(status(fixture(), 'p1', 'open'), null, { hold: deck });
  await pg.join('TEST1');
  eq('the deck is still on its way: the ballot is there, without a photo', [pg.hidden('step-vote'), pg.text('poll-title'), pg.choices(), pg.photo('vote-options')], [false, 'Casey Vale', YNA, null]);
  await release(deck);
  eq('it arrives: the photo is above the same choices', [pg.photo('vote-options'), pg.choices()], ['casey.jpg', YNA]);
  await pg.tap('Yes');
  eq('...and the vote goes in as always', [vote(pg, 'p1'), pg.text('vote-confirm')], ['Yes', 'Your vote is in: Yes. You can change it while the poll is open.']);
  await pg.poll('p1', 'closed'); await pg.poll('p2', 'upcoming');
  eq('the next candidate has the photo at once', pg.photo('waiting-candidate'), 'drew.jpg');
  await pg.poll('p2', 'open'); await pg.poll('p3', 'open'); await pg.poll('p1', 'open');
  eq('the deck was asked for once in all', deckReads(pg), 1);

  // Voted before the deck is there: it brings no fresh choices back, not in the middle of Change vote either
  deck = slow(DECK); pg = await page(status(fixture(), 'p1', 'open'), null, { hold: deck });
  await pg.join('TEST1'); await pg.tap('No'); await release(deck);
  eq('voted before the deck was there: still voted, nothing to choose', [vote(pg, 'p1'), pg.choices(), !!pg.button('Change vote'), pg.hidden('vote-confirm')], ['No', [], true, false]);
  deck = slow(DECK); pg = await page(status(fixture(), 'p1', 'open'), null, { hold: deck });
  await pg.join('TEST1'); await pg.tap('No'); pg.button('Change vote').click(); await settle(); await release(deck);
  eq('Change vote was pressed: the choices stay as they are, the vote that is in marked', pg.choices(), ['Yes', 'No*', 'Abstain']);

  // A reload in the middle of a vote
  var data = status(fixture(), 'p1', 'open'), first = await page(data);
  await first.join('TEST1');
  deck = slow(DECK); pg = await page(data, null, { mem: first.mem, hold: deck });
  eq('a reload before voting: back on the ballot, the deck not there yet', [pg.hidden('step-vote'), pg.choices(), pg.photo('vote-options')], [false, YNA, null]);
  await release(deck);
  eq('...then with the photo', [pg.choices(), pg.photo('vote-options')], [YNA, 'casey.jpg']);
  await pg.tap('Abstain');
  deck = slow(DECK); pg = await page(data, null, { mem: first.mem, hold: deck });
  var said = 'Your vote is in: Abstain. You can change it while the poll is open.';
  eq('a reload after voting: it says the vote is in', [pg.text('vote-confirm'), pg.choices()], [said, []]);
  await release(deck);
  eq('...and the deck changes nothing there', [pg.text('vote-confirm'), pg.choices(), vote(pg, 'p1')], [said, [], 'Abstain']);

  // Up next: the card and the early pick come with the deck
  deck = slow(DECK); pg = await page(null, null, { hold: deck });
  await pg.join('TEST1');
  eq('an upcoming candidate before the deck is there: named, no card', [pg.hidden('step-waiting'), pg.text('waiting-next'), pg.hidden('waiting-candidate')], [false, 'Up next: Casey Vale', true]);
  await release(deck);
  eq('...then the card, with the choices to pick early', [pg.photo('waiting-candidate'), pg.q('#waiting-candidate .vote-btn').length, pg.hidden('waiting-next')], ['casey.jpg', 3, true]);
  pg.q('#waiting-candidate .vote-btn')[1].click(); await settle(); await pg.poll('p1', 'open');
  eq('...and the early pick is sent when the poll opens', vote(pg, 'p1'), 'No');

  // A self-paced quiz: the step that is up is drawn again in its place
  data = fixture(); data.sessions.s1.currentPollIndex = 3; status(data, 'p4', 'open');
  deck = slow(DECK); pg = await page(data, null, { hold: deck });
  await pg.join('TEST1');
  eq('a quiz without the deck yet: the first candidate can be rated', [pg.q('.candidate-name')[0].textContent, pg.photo('vote-options'), pg.choices().length], ['Casey Vale', 'No photo', 5]);
  await pg.tap('+2'); await release(deck);
  eq('the deck arrives at the second: still the second, now with number and photo', [pg.q('.candidate-name')[0].textContent, pg.photo('vote-options'), pg.q('.quiz-counter')[0].textContent],
    ['#9  Drew Ford', 'drew.jpg', '2 of 3  ·  1 rated']);
  await pg.tap('-1'); await pg.tap('0'); pg.$('btn-submit-scorecard').click(); await settle();
  eq('...and every rating goes in, the one from before too', vote(pg, 'p4'), { 'Casey Vale': 2, 'Drew Ford': -1, 'Robin Hale': 0 });

  // The deck arrives after the poll changed
  deck = slow(DECK); pg = await page(status(fixture(), 'p1', 'open'), null, { hold: deck });
  await pg.join('TEST1'); await pg.poll('p1', 'closed'); await pg.poll('p2', 'open'); await release(deck);
  eq('the deck arrives one poll later: the photo of the one that is up', [pg.text('poll-title'), pg.photo('vote-options'), pg.choices()], ['Drew Ford', 'drew.jpg', YNA]);
  deck = slow(DECK); pg = await page(status(fixture(), 'p1', 'open'), null, { hold: deck });
  await pg.join('TEST1'); await pg.poll('p3', 'open'); await release(deck);
  eq('...a motion is up by then: no card, the same choices', [pg.text('poll-title'), pg.photo('vote-options'), pg.choices()], ['Motion to approve the spring calendar', null, YNA]);
  // ...and while the page is asking whether this phone has voted: nothing of the next poll may be drawn or sent before it opens
  data = status(fixture(), 'p1', 'open'); deck = slow(DECK);
  pg = await page(data, null, { hold: deck, mem: { pending_s1_p2: JSON.stringify({ choice: 'Yes' }) } });
  await pg.join('TEST1');
  var voted = pg.world.hold = slow('sessions/s1/polls/p1/hasVoted/u-test');
  await release(deck); await pg.poll('p1', 'closed'); await pg.poll('p2', 'upcoming'); await release(voted);
  eq('the next candidate is up by the answer: the early pick saved for that poll is not sent before it opens', vote(pg, 'p2'), null);
  await pg.poll('p2', 'open');
  eq('...it goes in when it opens, under the right title', [vote(pg, 'p2'), pg.text('poll-title')], ['Yes', 'Drew Ford']);

  // No deck, a deck that does not load, a session without a poll yet, another session meanwhile
  data = fixture(); delete data.sessions.s1.roster; pg = await page(data);
  await pg.join('TEST1'); await pg.poll('p3', 'open'); await pg.tap('Yes');
  eq('a session without a deck: a vote like any other, and the deck is not asked for again', [vote(pg, 'p3'), deckReads(pg)], ['yes', 1]);
  pg = await page(status(fixture(), 'p1', 'open'), DECK);
  await pg.join('TEST1');
  eq('the deck does not load: the ballot is there without a photo', [pg.hidden('step-vote'), pg.choices(), pg.photo('vote-options')], [false, YNA, null]);
  await pg.tap('Yes'); await pg.poll('p1', 'closed'); await pg.poll('p2', 'open'); await pg.tap('No');
  eq('...and votes go in as always', [vote(pg, 'p1'), vote(pg, 'p2')], ['Yes', 'No']);
  data = status(fixture(), 'p1', 'open'); data.sessionByCode.TEST2 = 's2';
  data.sessions.s2 = { meta: { status: 'active' }, currentPollIndex: 0, pollOrder: ['q1'], roster: [{ name: 'Robin Hale', number: 1, photo: 'robin.jpg' }],
    polls: { q1: { name: 'Robin Hale', type: 'regular', options: ['Yes', 'No'], rosterIndex: 0, status: 'open' } } };
  deck = slow(DECK); pg = await page(data, null, { hold: deck });
  await pg.join('TEST1'); pg.fb.set('sessions/s1/meta/status', 'ended'); await settle();
  pg.$('btn-rejoin-ended').click(); await pg.join('TEST2'); await release(deck); await pg.poll('p1', 'closed');
  pg.fb.set('sessions/s2/polls/q1/status', 'closed'); await settle();
  eq('the deck of a session that is over arrives in the next one: its photos stay out', pg.photo('waiting-candidate'), 'robin.jpg');

  // ── A pledge ──
  async function pledge(me) {
    var d = fixture(); d.sessions.s1.currentPollIndex = 0; status(d, 'p1', 'open');
    var p = await page(d, null, { me: me, mem: { voting_session: JSON.stringify({ sid: 's1' }) } });
    return [p.q('.portal-card').filter(function (c) { return !c.classList.contains('hidden'); }).map(function (c) { return c.textContent; }), !!p.$('access-code'), !!p.$('btn-join'),
      p.world.asked.filter(function (x) { return /^session/.test(x); })];
  }
  var no = [['Voting is for brothers.'], false, false, []];
  eq('a pledge who opens the page: one sentence, no code box, and nothing of a vote is read, also with a session saved on the phone', await pledge({ role: 'pnm', status: 'pnm' }), no);
  eq('...the same with only the status, or only the old role', [await pledge({ role: 'brother', status: 'pnm' }), await pledge({ role: 'pnm' })], [no, no]);
  eq('a brother and an admin go on as before', [(await pledge({ role: 'brother', status: 'active' })).slice(1, 3), (await pledge({ role: 'admin', status: 'pnm' })).slice(1, 3)], [[true, true], [true, true]]);
}).then(async function () {
  // ── The Regent display ──
  function crowd() {
    var d = fixture(), s = d.sessions.s1;
    d.users = { a: { name: 'Alex Reed' }, b: { name: 'Jo Lane' } };
    s.connectedBrothers = { a: { online: true }, b: { online: false } };
    s.pollOrder = ['p1', 'p2', 'p3', 'e1', 'd1'];
    s.polls.e1 = { name: 'Regent', type: 'regular', election: true, position: 'Regent', options: ['Robin Hale', 'Kit Moss', 'Abstain'], status: 'upcoming' };
    s.polls.d1 = { name: 'De-pledge: Drew Ford', type: 'pnm_depledge', status: 'upcoming' };
    return d;
  }
  async function board(d, hold) {
    var pg = await page(d, null, { page: 'regent', me: { role: 'admin' }, hold: hold });
    pg.$('regent-code').value = 'test 1'; pg.$('btn-regent-join').click(); await settle();
    return pg;
  }
  /** What the board shows: heading, poll, the photo, then the waiting card or the tally. */
  function shows(pg) {
    var card = pg.q('#regent-candidate img')[0];
    return [pg.text('regent-heading'), pg.text('regent-poll-name'), pg.hidden('regent-candidate') ? null : card.getAttribute('src'),
      pg.hidden('regent-live-board') ? pg.text('regent-waiting-title') : [pg.text('regent-counter')].concat(pg.q('#regent-not-voted li').map(function (l) { return l.children.map(function (c) { return c.textContent; }).join(' '); }), pg.hidden('regent-banner-complete') ? [] : ['all'])];
  }
  /** The polls it listens to: everything under a poll but who has voted. */
  function polls(pg) { return pg.fb.listening().filter(function (p) { return /\/polls\//.test(p) && !/\/hasVoted$/.test(p); }).map(function (p) { return p.replace('sessions/s1/polls/', ''); }); }
  function has(pg, pid, uid) { pg.fb.update({ ['sessions/s1/polls/' + pid + '/votes/' + uid]: { vote: 'Yes' }, ['sessions/s1/polls/' + pid + '/hasVoted/' + uid]: true }); return settle(); }

  var pg = await board(crowd());
  eq('display: the first candidate before the poll opens', [shows(pg), pg.hidden('regent-join')], [['Next poll', 'Casey Vale', 'casey.jpg', "Poll hasn't opened yet"], true]);
  await pg.poll('p1', 'open');
  eq('open: who has not voted', [shows(pg), pg.text('regent-not-voted-heading')], [['Current poll', 'Casey Vale', 'casey.jpg', ['0 / 2', 'Alex Reed', 'Jo Lane offline']], 'Still need to vote (2)']);
  await has(pg, 'p1', 'a');
  eq('a vote comes in: the count and the names follow', shows(pg)[3], ['1 / 2', 'Jo Lane offline']);
  await has(pg, 'p1', 'b');
  eq('everybody has voted', shows(pg)[3], ['2 / 2', 'all']);
  pg.fb.set('sessions/s1/connectedBrothers/c', { online: true }); pg.fb.set('users/c', { name: 'Sam Ortiz' }); await settle();
  eq('somebody joins late: missing again', shows(pg)[3], ['2 / 3', 'Sam Ortiz']);
  eq('one poll is listened to, and only whether it is open', polls(pg), ['p1/status']);
  await pg.poll('p1', 'closed');
  eq('closed: the same poll, and no result', shows(pg), ['Current poll', 'Casey Vale', 'casey.jpg', 'Voting is closed']);
  await pg.poll('p1', 'open');
  eq('opened again: the count again', shows(pg)[3], ['2 / 3', 'Sam Ortiz']);
  pg.fb.update({ 'sessions/s1/polls/p1/status': 'closed', 'sessions/s1/currentPollIndex': 1 }); await settle();
  eq('the next candidate, and still one poll is listened to', [shows(pg), polls(pg)], [['Next poll', 'Drew Ford', 'drew.jpg', "Poll hasn't opened yet"], ['p2/status']]);
  await pg.poll('p2', 'open'); pg.fb.set('sessions/s1/pollOrder', ['p1', 'p2', 'p3', 'e1', 'd1', 'p4']); await settle();
  eq('a poll added at the end changes nothing on the board', [shows(pg), polls(pg)], [['Current poll', 'Drew Ford', 'drew.jpg', ['0 / 3', 'Alex Reed', 'Jo Lane offline', 'Sam Ortiz']], ['p2/status']]);
  await pg.poll('p3', 'open');
  eq('a motion: no candidate', shows(pg).slice(0, 3), ['Current poll', 'Motion to approve the spring calendar', null]);
  await pg.poll('e1', 'open'); await has(pg, 'e1', 'a');
  eq('an election: the position and who is missing, no names of the ballot', [shows(pg), /Robin|Kit/.test(pg.text('regent-board'))], [['Current poll', 'Regent', null, ['1 / 3', 'Jo Lane offline', 'Sam Ortiz']], false]);
  await pg.poll('e1', 'closed');
  eq('...closed: it stays there for the runoff', shows(pg), ['Current poll', 'Regent', null, 'Voting is closed']);
  await pg.poll('d1', 'open');
  eq('de-pledging: no names', [pg.q('#regent-not-voted li').map(function (l) { return l.textContent; }), pg.text('regent-counter'), pg.fb.listening().filter(function (p) { return /hasVoted$/.test(p); })],
    [['Closed vote, details hidden'], '', []]);
  pg.fb.set('sessions/s1/currentPollIndex', 0); pg.fb.set('sessions/s1/currentPollIndex', 1); pg.fb.set('sessions/s1/currentPollIndex', 2); await settle();
  eq('three jumps at once: the last one counts, one poll is listened to', [pg.text('regent-poll-name'), polls(pg)], ['Motion to approve the spring calendar', ['p3/status']]);
  pg.fb.set('sessions/s1/currentPollIndex', 17); await settle();
  eq('no poll: nothing is listened to', [pg.text('regent-poll-name'), pg.text('regent-counter'), polls(pg)], ['—', '', []]);
  await pg.poll('p1', 'open');
  pg.fb.update({ 'sessions/s1/meta/status': 'ended', 'sessions/s1/connectedBrothers': null }); await settle();
  eq('the end: it says so, and nothing of a poll is listened to any more', [pg.hidden('regent-session-ended'), pg.hidden('regent-board'), pg.fb.listening().filter(function (p) { return /\/polls\/|currentPollIndex|pollOrder/.test(p); })], [false, true, []]);
  eq('in all that time no ballot was read, nor a whole poll with the ballots in it', pg.world.asked.filter(function (p) { return /^sessions\/s1(\/polls(\/[^/]+(\/votes.*)?)?)?$/.test(p); }), []);

  var deck = { path: 'sessions/s1/roster', queue: [] };
  pg = await board(crowd(), deck);
  await pg.poll('p1', 'open');
  eq('the deck is late: the board without the photo', shows(pg), ['Current poll', 'Casey Vale', null, ['0 / 2', 'Alex Reed', 'Jo Lane offline']]);
  deck.queue.forEach(function (go) { go(); }); await settle();
  eq('it arrives: the photo of whoever is up', shows(pg), ['Current poll', 'Casey Vale', 'casey.jpg', ['0 / 2', 'Alex Reed', 'Jo Lane offline']]);
  var late = pg.world.hold = { path: 'sessions/s1/polls/p2/name', queue: [] };
  await pg.poll('p2', 'open'); await pg.poll('p3', 'open'); late.queue.forEach(function (go) { go(); }); await settle();
  eq('a slow answer about a poll that is over: the board stays on the one that is up', [pg.text('regent-poll-name'), polls(pg)], ['Motion to approve the spring calendar', ['p3/status']]);
  // Two ballots right after each other while a name is still loading: the older drawing must not end up over the newer one
  var names = { path: 'users/a/name', queue: [] }, d = crowd(); d.sessions.s1.polls.p1.status = 'open'; pg = await board(d, names);
  await has(pg, 'p1', 'a'); names.queue.forEach(function (go) { go(); }); await settle();
  eq('a name that comes late does not bring an old count back', shows(pg)[3], ['1 / 2', 'Jo Lane offline']);
}).then(function () {
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}, function (e) {
  console.log('FAIL the run stopped: ' + (e && e.stack || e));
  process.exit(1);
});
