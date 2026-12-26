#!/usr/bin/env node
/**
 * Semester Setup's Start applies the next semester's statuses (portal/semester.html + portal/js/semester.js), run for
 * real in node on a small tree DOM built from the page, with the real ops-core.js, ops-db.js (PortalOps, its userWrites
 * and saveUser) and members-db.js over an in-memory stand-in for firebase.database() (multi-path updates all or nothing,
 * an update holding a path and its child refused, refused reads, push keys). PortalAuth and confirm are stubbed.
 * Every write lands in the in-memory store; nothing touches the live database, and Start is never pressed on the site.
 * Checks:
 *   - the preview lists OpsCore.startStatusChanges for the new term (an update, an Early Alumnus approval, a passed
 *     graduation), never a change older than a later change by hand, and counts dues on the NEW statuses;
 *   - an admin's Start: ONE update holding users, directory and statusHistory (PortalOps.userWrites) and
 *     updateMarks/{new}/{uid} appliedAt, appliedBy, appliedByName, appliedStatus for each change, beside the closing
 *     writes; dues by the new statuses, never to an approved Early Alumnus; an earlyalum_* entry is left alone; an
 *     officer's earlier mark (enteredBy) stays;
 *   - a non-admin starter (settings, finance, members): while statuses change only an admin can start (no Start
 *     button, and a Start pressed anyway writes nothing), so the statuses, the dues Start charges and the Treasurer page
 *     never disagree; with no status change he starts, with no users, directory, statusHistory or updateMarks path;
 *   - a read that is refused or fails (the rules not published, or a settings holder without members): Start is held
 *     for everyone, admin included, with the cause in plain words (no Start button, and a Start pressed anyway writes
 *     nothing), and nobody is sent to charge dues by hand; a read that fails only at Start stops Start (nothing written);
 *   - roll-overs need the status now and the new status to count as active (OpsCore.startCarryUids): none for a
 *     brother Start makes Co-op or Alumni, an approved Early Alumnus, or one back from Co-op or Abroad (he owed no
 *     service in the closing term); the preview's list is what Start writes;
 *   - Start reads the statuses again and stops (nothing written, Preview again) when the changes, the dues or the
 *     roll-overs differ from the preview, so it never changes what the officer was not shown;
 *   - the hints: a starter without finance is sent to an admin; a graduate is kept by filling in his update while the
 *     window is open, else by opening the window on this page first and then filling it in, or by setting him back on
 *     User Management after Start;
 *   - an update that makes a brother Alumni before the graduation term on his profile is flagged in the preview;
 *   - Start never leaves the portal with no admin;
 *   - userWrites gives the same users, directory and statusHistory paths saveUser writes;
 *   - the semester is always the next one, with suggested days, and wrong days are refused by name;
 *   - the preview names who starts at 0, who stays a pledge, who carries demerits (a tick each, their hours waiting, when
 *     they were away) and the new Alumni who keep access; what is still open includes events with no roll and the update window;
 *   - Start works everything out again and stops when it differs from the preview; the roll-overs it writes for a chapter
 *     with everybody in it are the ones main wrote before all this;
 *   - the days of the current semester can be changed; five semesters in a row fill themselves in, but never the dues date;
 *   - whoever is still away and sent no update is named; an event typed while Create saves stays in the list; a name or a
 *     title with HTML in it is only text; a save the rules refuse can be tried again.
 * Every name and roll is invented.
 * Usage: node scripts/semester-start-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var SEM_HTML = src('portal/semester.html');
var CORE = src('portal/js/ops-core.js'), OPSDB = src('portal/js/ops-db.js'), MEMBERS = src('portal/js/members-db.js'), CALENDAR = src('portal/js/calendar-core.js'), SEM_JS = src('portal/js/semester.js');
var pass = 0, fail = 0;
// The clock every page and check here goes by (Start refuses a dues date that has passed, so the real date would break
// these tests one day). A test of another day sets clock.
var RealDate = global.Date, NOW = '2026-12-28T17:00:00.000Z', clock = NOW;
function Date(a, b, c, d, e, f) {
  var n = arguments.length;
  return n === 0 ? new RealDate(clock) : n === 1 ? new RealDate(a) : new RealDate(a, b, c === undefined ? 1 : c, d || 0, e || 0, f || 0);
}
Date.prototype = RealDate.prototype; Date.parse = RealDate.parse; Date.UTC = RealDate.UTC;
Date.now = function () { return RealDate.parse(clock); };
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK: ' + name); }
  else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

// ── A small tree DOM: elements and text, ids, classes, attributes, innerHTML both ways, events that bubble ──
var VOID = { input: 1, img: 1, br: 1, meta: 1, link: 1, hr: 1, source: 1 };
function decode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); }
function encText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function encAttr(s) { return encText(s).replace(/"/g, '&quot;'); }

function Text(t) { this.nodeType = 3; this.data = t; this.parentNode = null; }
function El(doc, tag, attrs) {
  this.ownerDocument = doc; this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs || {};
  this.childNodes = []; this.parentNode = null; this.listeners = {};
  this.value = this.attrs.value || ''; this.checked = 'checked' in this.attrs; this.disabled = 'disabled' in this.attrs;
  this.validity = { badInput: false };
}
El.prototype = {
  get id() { return this.attrs.id || ''; },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get type() { return (this.attrs.type || '').toLowerCase(); },
  get textContent() { return this.childNodes.map(function (n) { return n.nodeType === 3 ? n.data : n.textContent; }).join(''); },
  set textContent(v) { this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(String(v))); },
  get innerHTML() { return this.childNodes.map(serialize).join(''); },
  set innerHTML(html) { var self = this; this.childNodes = []; parseInto(this.ownerDocument, self, String(html)); },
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
  removeAttribute: function (a) { delete this.attrs[a]; },
  appendChild: function (c) { c.parentNode = this; this.childNodes.push(c); return c; },
  get children() { return this.childNodes.filter(function (n) { return n.nodeType === 1; }); },
  contains: function (n) { for (; n; n = n.parentNode) if (n === this) return true; return false; },
  closest: function (sel) { for (var e = this; e && e.nodeType === 1; e = e.parentNode) if (matchSimple(e, sel)) return e; return null; },
  querySelectorAll: function (sel) { return queryAll(this, sel); },
  querySelector: function (sel) { return queryAll(this, sel)[0] || null; },
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  fire: function (t, extra) {
    var ev = { type: t, target: this, preventDefault: function () {} };
    Object.keys(extra || {}).forEach(function (k) { ev[k] = extra[k]; });
    for (var e = this; e; e = e.parentNode) (e.listeners[t] || []).slice().forEach(function (fn) { fn.call(e, ev); });
  },
  focus: function () { this.ownerDocument.activeElement = this; },
  scrollIntoView: function () {}
};
function serialize(n) {
  if (n.nodeType === 3) return encText(n.data);
  var tag = n.tagName.toLowerCase();
  var a = Object.keys(n.attrs).map(function (k) { return ' ' + k + '="' + encAttr(n.attrs[k]) + '"'; }).join('');
  return '<' + tag + a + '>' + (VOID[tag] ? '' : n.childNodes.map(serialize).join('') + '</' + tag + '>');
}
function descendants(node, out) {
  node.childNodes.forEach(function (c) { if (c.nodeType === 1) { out.push(c); descendants(c, out); } });
  return out;
}
function matchSimple(el, sel) {
  var m = /^([a-z0-9]*)((?:#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(sel.trim());
  if (!m) throw new Error('selector not supported by the test DOM: ' + sel);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  var parts = m[2].match(/#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) || [];
  return parts.every(function (p) {
    if (p[0] === '#') return el.id === p.slice(1);
    if (p[0] === '.') return el.classList.contains(p.slice(1));
    var a = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(p);
    return a[2] === undefined ? el.getAttribute(a[1]) !== null : el.getAttribute(a[1]) === a[2];   // [attr] or [attr="value"]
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

// ── An in-memory firebase.database(): once and on (a read refused under a denied path), push, update (all or nothing,
// no ancestor paths, no undefined), set. Every update is kept, in order. ──
function makeDb(world, denied, refuseWrites, hold) {
  var held = [];   // reads of a path in hold wait here until release(): a slow network
  var store = JSON.parse(JSON.stringify(world || {})), pushes = 0, log = { updates: [], reads: [] };
  function parts(p) { return String(p || '').split('/').filter(Boolean); }
  function clean(v, where) {
    if (v === undefined) throw new Error('undefined value at ' + where + ' (Firebase refuses it)');
    if (v === null || typeof v !== 'object') return v;
    var out = {}, any = false;
    Object.keys(v).forEach(function (k) { var c = clean(v[k], where + '/' + k); if (c !== null) { out[k] = c; any = true; } });
    return any ? out : null;
  }
  function read(p) {
    var cur = store, ps = parts(p);
    for (var i = 0; i < ps.length; i++) { if (cur == null) return null; cur = cur[ps[i]]; }
    return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
  }
  function write(p, v) {
    var cur = store, ps = parts(p), last = ps[ps.length - 1];
    for (var i = 0; i < ps.length - 1; i++) { if (cur[ps[i]] == null || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; }
    var c = clean(v, p);
    if (c === null) delete cur[last]; else cur[last] = c;
  }
  function isDenied(p) {
    var q = parts(p).join('/');
    if (typeof denied === 'function') return denied(q, log);   // a refusal that depends on what happened so far
    return (denied || []).some(function (d) { return q === d || q.indexOf(d + '/') === 0; });
  }
  function ref(p) {
    p = p || '';
    return {
      once: function () {
        log.reads.push(parts(p).join('/'));
        if (isDenied(p)) { var e = new Error('PERMISSION_DENIED: Permission denied'); e.code = 'PERMISSION_DENIED'; return Promise.reject(e); }
        if (hold && hold.indexOf(parts(p).join('/')) !== -1) {
          return new Promise(function (resolve) { held.push(function () { var hv = read(p); resolve({ val: function () { return hv; }, exists: function () { return hv !== null; } }); }); });
        }
        var v = read(p); return Promise.resolve({ val: function () { return v; }, exists: function () { return v !== null; } });
      },
      on: function (ev, cb) { var v = read(p); cb({ val: function () { return v; } }); },
      push: function (v) {
        var k = 'k' + (++pushes);
        if (v !== undefined) write((p ? p + '/' : '') + k, v);
        var pr = Promise.resolve(); pr.key = k; return pr;
      },
      update: function (u) {
        var full = Object.keys(u).map(function (k) { return parts((p ? p + '/' : '') + k).join('/'); });
        var sorted = full.slice().sort();
        for (var i = 0; i + 1 < sorted.length; i++) {
          if (sorted[i] === sorted[i + 1] || sorted[i + 1].indexOf(sorted[i] + '/') === 0) return Promise.reject(new Error('ancestor path ' + sorted[i]));
        }
        try { Object.keys(u).forEach(function (k, j) { clean(u[k], full[j]); }); } catch (e) { return Promise.reject(e); }
        if ((refuseWrites || []).some(function (d) { return full.some(function (q) { return q === d || q.indexOf(d + '/') === 0; }); })) {
          var pe = new Error('PERMISSION_DENIED: Permission denied'); pe.code = 'PERMISSION_DENIED'; return Promise.reject(pe);
        }
        log.updates.push(JSON.parse(JSON.stringify(u)));
        Object.keys(u).forEach(function (k) { write((p ? p + '/' : '') + k, u[k]); });
        return Promise.resolve();
      },
      set: function (v) { write(p, v); return Promise.resolve(); },
      remove: function () { write(p, null); return Promise.resolve(); }
    };
  }
  return { firebase: { database: function () { return { ref: ref }; } }, read: read, log: log,
    release: function () { held.splice(0).forEach(function (go) { go(); }); } };
}


/**
 * Loads Semester Setup for real. opts.me (the signed-in profile), opts.world (the database), opts.denied (paths whose
 * read the rules refuse, or a function (path, log)), opts.confirm (the answer to every confirm, or a function
 * (message, db) that answers it and may change the database while it is open), opts.refuse (paths the rules refuse a write
 * to; empty the list to allow it again). Resolves once the page has loaded.
 */
function page(opts) {
  var doc = { readyState: 'complete', activeElement: null };
  var rootEl = new El(doc, 'html', {});
  parseInto(doc, rootEl, SEM_HTML.slice(SEM_HTML.indexOf('<body'), SEM_HTML.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return queryAll(rootEl, '#' + id)[0] || null; };
  doc.querySelector = function (sel) { return queryAll(rootEl, sel)[0] || null; };
  doc.querySelectorAll = function (sel) { return queryAll(rootEl, sel); };
  doc.createElement = function (tag) { return new El(doc, tag, {}); };
  doc.addEventListener = function () {};
  var db = makeDb(opts.world, opts.denied, opts.refuse, opts.hold);
  var log = { confirms: [], alerts: [], timers: 0 };
  var me = opts.me;
  var ctx = {
    console: { log: function () {}, error: function () {}, warn: function () {} }, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String,
    Number: Number, RegExp: RegExp, Math: Math, Date: Date, Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt,
    encodeURIComponent: encodeURIComponent, document: doc, firebase: db.firebase,
    confirm: function (m) { log.confirms.push(m); return typeof opts.confirm === 'function' ? opts.confirm(m, db) : opts.confirm !== false; },
    alert: function (m) { log.alerts.push(m); },
    setTimeout: function () { log.timers++; return 0; }, clearTimeout: function () {},   // the reload after Start; PortalOps.requireSameTerm's wait
    location: { reload: function () {} },
    PortalAuth: {
      requirePerm: function (perms) {
        var list = Array.isArray(perms) ? perms : [perms];
        return Promise.resolve(list.some(function (p) { return me.role === 'admin' || !!(me.perms && me.perms[p]); }) ? me : null);
      },
      initNav: function () {}
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(OPSDB, ctx, { filename: 'portal/js/ops-db.js' });
  vm.runInContext(MEMBERS, ctx, { filename: 'portal/js/members-db.js' });
  vm.runInContext(CALENDAR, ctx, { filename: 'portal/js/calendar-core.js' });
  vm.runInContext(SEM_JS, ctx, { filename: 'portal/js/semester.js' });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, db: db, log: log, C: ctx.OpsCore, P: ctx.PortalOps,
    text: function (id) { return $(id) ? $(id).textContent : null; },
    hidden: function (id) { return $(id).classList.contains('hidden'); },
    q: function (sel) { return queryAll(rootEl, sel); },
    /** Fills the new term's days (starting Jan 11, dues due Feb 1 unless given) and presses Preview. */
    preview: function (o) {
      o = o || {};
      $('nt-start').value = o.start || '2027-01-11'; $('nt-end').value = o.end || '2027-05-07';
      $('nt-due').value = o.due === undefined ? '2027-02-01' : o.due;
      if (o.dues === false) { $('nt-dues').checked = false; }
      $('btn-preview-term').fire('click');
      return flush();
    },
    start: function () { $('btn-start-term').fire('click'); return flush(); },
    /** The names under one heading of the preview (nt-zero, nt-pledges, nt-carriers, nt-alumni), in order; [] when it is not there. */
    group: function (id) {
      var box = $(id); if (!box) return [];
      var rows = box.querySelectorAll('.stack-row-title');
      return rows.length ? rows.map(function (e) { return e.textContent.trim(); }) : box.querySelectorAll('p')[0].textContent.split(', ');
    },
    /** One carrier's row as text: "name | +points | the hours and events | note". */
    carrier: function (name) {
      var li = queryAll(rootEl, '#nt-carriers li.stack-row').filter(function (x) { return x.querySelector('.stack-row-title').textContent.trim() === name; })[0];
      return li ? [name, li.querySelector('.stack-row-key').textContent].concat(li.querySelectorAll('.stack-row-meta span').map(function (s) { return s.textContent; }), li.querySelectorAll('.stack-row-note').map(function (s) { return s.textContent; })).join(' | ') : null;
    },
    /** Takes the tick off (or puts it back on) for one uid under "Carry demerits in". */
    tick: function (uid, on) { var b = queryAll(rootEl, '.nt-tick[data-uid="' + uid + '"]')[0]; b.checked = on; b.fire('change'); },
    /** The preview's status rows: "name -> new status | now ... | why". */
    rows: function () {
      return queryAll(rootEl, '#nt-st-list li.stack-row').map(function (li) {
        return li.querySelector('.stack-row-title').textContent + ' -> ' + li.querySelector('.stack-row-key').textContent + ' | ' +
          li.querySelectorAll('.stack-row-meta span').map(function (s) { return s.textContent; }).join(' | ');
      });
    },
    /** Start's one update (the one that moves settings/currentTerm), or null. */
    startUpdate: function () { return db.log.updates.filter(function (u) { return 'settings/currentTerm' in u; })[0] || null; }
  };
  return flush().then(function () { return pg; });
}
function flush() {
  var n = 0;
  return new Promise(function (resolve) { (function tick() { if (++n > 12) return resolve(); setImmediate(tick); })(); });
}
function keys(u, prefix) { return Object.keys(u || {}).filter(function (k) { return k.indexOf(prefix) === 0; }).sort(); }
function duesPaths(u) { return keys(u, 'ledger/S27/').filter(function (k) { return /\/dues_S27$/.test(k); }); }
function nested(u) {   // pairs where one path holds another (Firebase refuses the whole update)
  var ks = Object.keys(u || {}).sort(), out = [];
  for (var i = 0; i + 1 < ks.length; i++) if (ks[i] === ks[i + 1] || ks[i + 1].indexOf(ks[i] + '/') === 0) out.push(ks[i] + ' > ' + ks[i + 1]);
  return out;
}

// ── The invented chapter, closing F26 and starting S27 ──
var SENT = '2026-12-10T15:00:00.000Z';
var ADMIN = { uid: 'AD1', name: 'Jordan Admin', email: 'ad1@example.com', role: 'admin', perms: { admin: true } };
var EXEC = { uid: 'EX1', name: 'Riley Exec', email: 'ex1@example.com', role: 'brother', perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } };
var NEW_NODES = ['updates', 'updateMarks', 'earlyAlum', 'memberProfiles'];   // not readable until the owner publishes the rules
function person(nm, roll, status, extra) {
  var p = { name: nm, rollNumber: roll, status: status, positions: {}, sortOrder: 0 };
  Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
  return p;
}
var EA_FEE = { type: 'charge', item: 'Early Alumnus fee', amount: 90, dueDate: '2027-01-31', date: '2026-12-12', accruesLate: true, demeritsIfLate: 0, createdBy: 'AD1', createdByName: 'Jordan Admin', createdAt: '2026-12-12T15:00:00.000Z' };
function world() {
  var dir = {
    U1: person('Avery Quill', '501', 'active'),       // sends Co-op (an officer entered it): Co-op, no dues
    U2: person('Blake Fenn', '502', 'coop'),          // sends Active: Active, dues
    U3: person('Casey Dune', '503', 'active'),        // no update, graduated in F26: Alumni, no dues
    U4: person('Drew Elm', '504', 'active'),          // Early Alumnus approved before Start (his fee is charged): Alumni, no dues
    U5: person('Emery Gale', '505', 'active'),        // sent Abroad, then an admin set his status by hand: stays Active, dues
    U6: person('Finley Hart', '506', 'pnm'),          // pledge: no change, no brother dues
    U7: person('Gray Isles', '507', 'alumnus'),       // Alumni
    U8: person('Harper Jun', '508', 'active'),        // graduates in S28, no update; owes F26 dues (carried): dues
    U9: person('Indigo Kade', '509', 'active'),       // Early Alumnus approved, then set Active by hand: stays Active, still no dues
    U10: person('Jules Lark', '510', 'active', { pledgedIn: 'F26' })   // initiated in F26: dues in S27
  };
  var users = {};
  Object.keys(dir).forEach(function (uid) {
    var d = dir[uid];
    users[uid] = { name: d.name, rollNumber: d.rollNumber, status: d.status, role: d.status === 'pnm' ? 'pnm' : 'brother', email: uid.toLowerCase() + '@example.com', createdAt: '2025-09-01T12:00:00.000Z' };
    if (d.pledgedIn) users[uid].pledgedIn = d.pledgedIn;
  });
  users.AD1 = { name: 'Jordan Admin', role: 'admin', status: 'active', perms: { admin: true } };
  users.EX1 = { name: 'Riley Exec', role: 'brother', status: 'active', perms: EXEC.perms };
  function rec(decidedAt) { return { decision: 'approved', meetingDate: decidedAt.slice(0, 10), decidedBy: 'AD1', decidedByName: 'Jordan Admin', decidedAt: decidedAt, requestedAt: '2026-12-01T15:00:00.000Z' }; }
  var ea4 = rec('2026-12-12T15:00:00.000Z'); ea4.feeChargeKey = 'earlyalum_S27';
  return {
    settings: { currentTerm: 'F26', policy: { dues: { amount: 250, earlyAlumAmount: 90 } } },
    terms: { F26: { label: 'Fall 2026', status: 'active', startDate: '2026-08-20', endDate: '2026-12-12' } },
    users: users, directory: dir,
    updateWindows: { S27: { opensAt: '2026-12-01', opensAtMs: Date.parse('2026-12-01T05:00:00.000Z'), createdBy: 'AD1', createdAt: SENT } },
    updates: { S27: {
      U1: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' }, statusAt: SENT, submittedAt: SENT },
      U2: { status: 'active', submittedAt: SENT },
      U4: { status: 'active', earlyAlum: true, submittedAt: '2026-12-01T15:00:00.000Z' },
      U5: { status: 'abroad', submittedAt: '2026-12-05T15:00:00.000Z' },
      U9: { status: 'active', earlyAlum: true, submittedAt: '2026-12-01T15:00:00.000Z' }
    } },
    updateMarks: { S27: { U1: { enteredBy: 'EX1', enteredByName: 'Riley Exec', enteredAt: SENT } } },
    memberProfiles: { U3: { gradTerm: 'F26', major: 'Example Engineering' }, U8: { gradTerm: 'S28' } },
    earlyAlum: { S27: { U4: ea4, U9: rec('2026-12-02T15:00:00.000Z') } },
    statusHistory: {
      U5: { h1: { from: 'active', to: 'abroad', at: '2026-12-07T15:00:00.000Z' }, h2: { from: 'abroad', to: 'active', at: '2026-12-08T15:00:00.000Z' } },
      U9: { h1: { from: 'alumnus', to: 'active', at: '2026-12-03T15:00:00.000Z' } }
    },
    ledger: {
      F26: { U8: { dues_F26: { type: 'charge', item: 'Dues', amount: 250, dueDate: '2026-09-15', date: '2026-09-01', accruesLate: true, demeritsIfLate: 0, createdBy: 'TR1', createdAt: '2026-09-01T12:00:00.000Z' } } },
      S27: { U4: { earlyalum_S27: EA_FEE } }
    }
  };
}
var DUES_AT_START = ['ledger/S27/U10/dues_S27', 'ledger/S27/U2/dues_S27', 'ledger/S27/U5/dues_S27', 'ledger/S27/U8/dues_S27'];
var ROWS = ['Avery Quill -> Co-op | Now Active | Their update Dec 10', 'Blake Fenn -> Active | Now Co-op | Their update Dec 10',
  'Casey Dune -> Alumni | Now Active | Graduation passed', 'Drew Elm -> Alumni | Now Active | Early Alumnus approved Dec 12'];

var chain = Promise.resolve();
function t(fn) { chain = chain.then(fn); }

// ── 1. An admin: the preview, then Start applies the statuses in its one update ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () {
    eq('admin preview: the Start button shows and nothing is written', [p.hidden('btn-start-term'), p.text('nt-status'), p.db.log.updates.length], [false, '', 0]);
    eq('admin preview: the status changes for Spring 2027, by name: an update, a graduation, an Early Alumnus approval; not one older than a change by hand',
      p.rows(), ROWS);
    eq('admin preview: the lead says Start changes them, and how to keep a graduate\'s status',
      [/^4 statuses change at the start of Spring 2027, .* Start changes them and logs each in the status history\. A graduation comes from the graduation term on their profile: to keep the status, fill in their update on the Brother updates page before Start\.$/.test(p.text('nt-st-line')),
        p.q('#nt-st-line a').map(function (a) { return a.getAttribute('href'); })], [true, ['/portal/brother-updates']]);
    eq('admin preview: dues go by the new statuses (not to Co-op, a graduate, an Early Alumnus or a pledge)',
      p.text('nt-duesline').trim(), '4 brothers would be charged dues of $250, due Feb 1, 2027, going by the Spring 2027 statuses.');
    return p.start();
  }).then(function () {
    var u0 = p.startUpdate(), u = u0 || {}, c = p.log.confirms[p.log.confirms.length - 1];
    eq('admin Start: the question: it cannot be undone, the days, who carries, the dues, the statuses, the balances', c,
      'Close Fall 2026 and start Spring 2027? This cannot be undone.\n\nSpring 2027 runs from Jan 11, 2027 to May 7, 2027.\n2 brothers carry demerits in, everyone else starts at 0.\n' +
      '4 brothers are charged dues of $250, due Feb 1, 2027.\n4 statuses change as the preview lists.\nUnpaid balances move over from Fall 2026.');
    eq('admin Start: ONE update, success', [p.db.log.updates.length, !!u0, /^Started Spring 2027\. 4 statuses changed\. Now schedule its events\.$/.test(p.text('nt-status')), p.$('nt-status').className], [1, true, true, 'status-line success']);
    eq('admin Start: no path in the update holds another', nested(u), []);
    eq('admin Start: users, directory and statusHistory for exactly the four changes',
      [keys(u, 'users/'), keys(u, 'directory/'), keys(u, 'statusHistory/').map(function (k) { return k.split('/')[1]; })],
      [['users/U1', 'users/U2', 'users/U3', 'users/U4'], ['directory/U1', 'directory/U2', 'directory/U3', 'directory/U4'], ['U1', 'U2', 'U3', 'U4']]);
    eq('admin Start: the new statuses are stored, in users and the directory',
      ['U1', 'U2', 'U3', 'U4', 'U5', 'U9'].map(function (uid) { return [p.db.read('users/' + uid + '/status'), p.db.read('directory/' + uid + '/status')]; }),
      [['coop', 'coop'], ['active', 'active'], ['alumnus', 'alumnus'], ['alumnus', 'alumnus'], ['active', 'active'], ['active', 'active']]);
    var u1 = p.db.read('users/U1');
    eq('admin Start: his record keeps its other fields and is signed by the admin', [u1.name, u1.rollNumber, u1.email, u1.createdAt, u1.updatedBy, u1.role], ['Avery Quill', '501', 'u1@example.com', '2025-09-01T12:00:00.000Z', 'AD1', 'brother']);
    var h = p.db.read('statusHistory/U1'), row = h && h[Object.keys(h)[0]];
    eq('admin Start: the status history row: from, to, effective the first day of S27, by the admin',
      row && [row.from, row.to, row.effective, row.by, row.byName, typeof row.at], ['active', 'coop', '2027-01-11', 'AD1', 'Jordan Admin', 'string']);
    eq('admin Start: no history row for a change left out', [Object.keys(p.db.read('statusHistory/U5')).length, Object.keys(p.db.read('statusHistory/U9')).length], [2, 1]);
    var m1 = p.db.read('updateMarks/S27/U1');
    eq('admin Start: the applied mark (appliedBy is the admin) beside the officer\'s earlier mark, which stays',
      [m1.appliedBy, m1.appliedByName, m1.appliedStatus, m1.appliedAt === u['updateMarks/S27/U1/appliedAt'], typeof m1.appliedAt, m1.enteredBy, m1.enteredByName],
      ['AD1', 'Jordan Admin', 'coop', true, 'string', 'EX1', 'Riley Exec']);
    eq('admin Start: an applied mark for each change, leaf paths only', keys(u, 'updateMarks/'),
      ['U1', 'U2', 'U3', 'U4'].reduce(function (a, uid) { return a.concat(['appliedAt', 'appliedBy', 'appliedByName', 'appliedStatus'].map(function (f) { return 'updateMarks/S27/' + uid + '/' + f; })); }, []).sort());
    eq('admin Start: dues by the new statuses, never an approved Early Alumnus (U4, U9)', duesPaths(u), DUES_AT_START);
    eq('admin Start: the Early Alumnus fee in S27 is left alone, and nothing else is written for him or U9 in the ledger',
      [p.db.read('ledger/S27/U4/earlyalum_S27'), keys(u, 'ledger/S27/U4/'), keys(u, 'ledger/S27/U9/')], [EA_FEE, [], []]);
    eq('admin Start: the closing writes are still there (F26 closed, the carried balance, the new term with duesChargedAt)',
      [p.db.read('terms/F26/status'), p.db.read('settings/currentTerm'), !!p.db.read('ledger/S27/U8/balance_F26'), typeof p.db.read('terms/S27/duesChargedAt'), p.db.read('terms/F26/pnm')],
      ['closed', 'S27', true, 'string', { U6: true, U10: true }]);
    var logged = p.db.read('changeLog/S27'), line = logged && logged[Object.keys(logged)[0]].detail;
    eq('admin Start: the change log counts the roll-overs, the balances and the statuses', line, 'Started Spring 2027 from Fall 2026: 2 roll-overs, dues charged, 1 balance carried, 4 statuses changed');
    eq('admin Start: the new semester is stored with its name, which nobody typed', [p.db.read('terms/S27/label'), p.db.read('terms/S27/startDate'), p.db.read('terms/S27/endDate'), p.db.read('terms/S27/duesDueDate')], ['Spring 2027', '2027-01-11', '2027-05-07', '2027-02-01']);
    // After Start the Brother updates screen (statusesToApply on the same data) has nothing left to apply.
    var C = p.C, d = p.db.read('directory'), ups = p.db.read('updates/S27'), ea = p.db.read('earlyAlum/S27');
    eq('after Start the Brother updates screen has nothing to apply',
      C.statusesToApply(C.statusChanges(d, ups, p.db.read('memberProfiles'), ea, 'S27'), ups, ea, p.db.read('updateMarks/S27'), p.db.read('statusHistory')), []);
  });
}); });

// ── 1b. Roll-overs need his status now (the closing term) and his status in S27 to count as active: a brother Start
// makes Co-op, Alumni or an approved Early Alumnus carries no service shortfall into S27, as when his status was set by
// hand before Start, and one Start brings back from Co-op or Abroad carries none either (he owed no service in F26).
// Nobody in the invented chapter logged service in F26, so every brother short of it is listed. ──
var ROLLS = ['rollover/S27/U5', 'rollover/S27/U8'];
function rollNames(p) { return p.group('nt-carriers').sort(); }
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () {
    eq('roll-overs: the preview lists the brothers active in F26 whose S27 status takes one (not Blake back from Co-op, Avery going Co-op, Casey graduated, Drew or Indigo approved Early Alumni, or Jules on pledge rules in F26)',
      [rollNames(p), /^2 brothers would carry service shortfall demerits into Spring 2027/.test(p.text('nt-lead'))], [['Emery Gale', 'Harper Jun'], true]);
    return p.start();
  }).then(function () {
    var u = p.startUpdate();
    eq('roll-overs: Start writes exactly the preview\'s, none for Blake back from Co-op', [keys(u, 'rollover/S27/'), p.db.read('rollover/S27/U2'), p.db.read('users/U2/status')], [ROLLS, null, 'active']);
  });
}); });
t(function () {
  // Kit Moor (invented) was Abroad all of F26, logged no service, and sends Active for S27.
  var w = world();
  w.directory.U11 = person('Kit Moor', '511', 'abroad');
  w.users.U11 = { name: 'Kit Moor', rollNumber: '511', status: 'abroad', role: 'brother', email: 'u11@example.com', createdAt: '2025-09-01T12:00:00.000Z' };
  w.updates.S27.U11 = { status: 'active', statusAt: SENT, submittedAt: SENT };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('roll-overs: back from Abroad, he is listed as a status change but takes no roll-over in the preview',
        [p.rows().indexOf('Kit Moor -> Active | Now Abroad | Their update Dec 10') !== -1, rollNames(p)], [true, ['Emery Gale', 'Harper Jun']]);
      return p.start();
    }).then(function () {
      var u = p.startUpdate() || {};
      eq('roll-overs: Start makes him Active and writes no roll-over for him', [p.db.read('users/U11/status'), keys(u, 'rollover/S27/'), p.db.read('rollover/S27/U11')], ['active', ROLLS, null]);
    });
  });
});
// Minutes still in draft: said in the list of what is open, and someone who may not read them is told to ask.
t(function () { var w = world(); w.minutesDrafts = { F26: { a: { title: 'Chapter 14' }, b: { title: 'Chapter 15' } } };
  return Promise.all([page({ me: ADMIN, world: w }), page({ me: ADMIN, world: w, denied: ['minutesDrafts'] }), page({ me: ADMIN, world: world() })]).then(function (ps) {
    return Promise.all(ps.map(function (p) { return p.preview(); })).then(function () {
      eq('minutes in draft: how many, or whom to ask, and the preview is there either way', ps.map(function (p) { return [/till open in Fall 2026/.test(p.text('nt-open')), (/\d* drafts? of chapter minutes|Ask the Scribe/.exec(p.text('nt-open')) || [''])[0]]; }), [[true, '2 drafts of chapter minutes'], [true, 'Ask the Scribe'], [true, '']]);
    });
  });
});
// PD hours: nothing about them while the closing term has none (F26 above). In a term that counts them and gives a
// shortfall a number, Start carries service and PD together, names both in the note, and needs the PD hours readable.
function pdWorld(perHourShort) {
  var w = world(), done = { kind: 'job_offer', title: 'Example Works', hours: 5, status: 'approved', submittedAt: 1 };
  w.settings.policy = w.settings.policy || {};
  w.settings.policy.pd = { fromTerm: 'F26', hoursRequired: 5, perHourShort: perHourShort };
  if (w.settings.sheetPolicy) w.settings.sheetPolicy.pd = undefined;
  w.settings = JSON.parse(JSON.stringify(w.settings));
  w.pdHours = { F26: { U5: { a: done }, U8: { b: { kind: 'interview', title: 'Example Works', hours: 1, status: 'approved', submittedAt: 1 }, c: { kind: 'interview', title: 'Example Labs', hours: 1, status: 'pending', submittedAt: 2 } } } };
  return w;
}
t(function () { return page({ me: ADMIN, world: pdWorld(0) }).then(function (p) {
  return p.preview().then(function () {
    eq('PD hours: with no number for falling short they carry nothing, and the entry waiting is linked',
      [/would carry service shortfall demerits into Spring 2027/.test(p.text('nt-lead')), /1 PD entry waiting/.test(p.text('nt-open'))], [true, true]);
    return p.start();
  }).then(function () { eq('PD hours: the note then speaks of service only', /PD/.test(p.db.read('rollover/S27/U8').note), false); });
}); });
t(function () { return Promise.all([page({ me: ADMIN, world: pdWorld(0) }), page({ me: ADMIN, world: pdWorld(2) })]).then(function (ps) {
  return ps[0].preview().then(function () { return ps[0].start(); }).then(function () { return ps[1].preview(); }).then(function () {
    eq('PD hours: with a number, the preview says service and PD', /would carry service and PD shortfall demerits into Spring 2027/.test(ps[1].text('nt-lead')), true);
    return ps[1].start();
  }).then(function () {
    var a = ps[0].db.read('rollover/S27'), b = ps[1].db.read('rollover/S27');
    eq('PD hours: 4 hours short at 2 each adds 8 to the service carry; the brother with 5 hours gets the service carry only', [b.U8.points - a.U8.points, b.U5.points - a.U5.points], [8, 0]);
    eq('PD hours: the note names both', [/PD/.test(b.U8.note), /service/i.test(b.U8.note), /PD/.test(b.U5.note)], [true, true, false]);
  });
}); });
t(function () { return Promise.all([page({ me: ADMIN, world: pdWorld(2), denied: ['pdHours/F26'] }), page({ me: ADMIN, world: pdWorld(0), denied: ['pdHours/F26'] })]).then(function (ps) {
  return Promise.all([ps[0].preview(), ps[1].preview()]).then(function () {
    eq('PD hours that cannot be read stop the preview when a shortfall costs demerits, and only then', [ps[0].hidden('btn-start-term'), ps[1].hidden('btn-start-term')], [true, false]);
  });
}); });
t(function () { return page({ me: EXEC, world: quietWorld() }).then(function (p) {
  return p.preview().then(function () { return p.start(); }).then(function () {
    eq('roll-overs with no status change: everyone Active who is short, never the approved Early Alumnus whose change was left out (Indigo)',
      keys(p.startUpdate(), 'rollover/S27/'), ['rollover/S27/U1', 'rollover/S27/U3', 'rollover/S27/U4', 'rollover/S27/U5', 'rollover/S27/U8']);
  });
}); });
t(function () {
  // During the confirm (dues unticked, so who pays is not compared): Harper Jun's Early Alumnus is approved with a date
  // before a change by hand, so his status change is left out and the list is the same, but he no longer takes a roll-over.
  var late = function (m, db) {
    var r = db.firebase.database();
    r.ref('earlyAlum/S27/U8').set({ decision: 'approved', meetingDate: '2026-12-01', decidedBy: 'AD1', decidedByName: 'Jordan Admin', decidedAt: '2026-12-01T15:00:00.000Z' });
    r.ref('statusHistory/U8/hand').set({ from: 'active', to: 'active', at: '2026-12-02T15:00:00.000Z' });
    return true;
  };
  return page({ me: ADMIN, world: world(), confirm: late }).then(function (p) {
    return p.preview({ dues: false }).then(function () { return p.start(); }).then(function () {
      eq('roll-overs: one in the preview that Start would no longer write stops Start (nothing written, Preview again)',
        [p.db.log.updates.length, p.text('nt-status'), p.db.read('rollover/S27/U8')], [0, 'What Start changes in Spring 2027 is different now from the preview, so nothing was started. Press Preview again.', null]);
    });
  });
});

// ── 1c. The hints: a starter without finance is sent to an admin; how to keep a graduate depends on the window ──
var SETTINGS_ONLY = { uid: 'TC1', name: 'Tatum Chair', email: 'tc1@example.com', role: 'brother', perms: { settings: true, members: true } };
t(function () { return page({ me: SETTINGS_ONLY, world: world() }).then(function (p) {
  eq('no finance: the hint asks an admin to start, not the Treasurer', [p.hidden('nt-finance-hint'), p.text('nt-finance-hint')],
    [false, 'Unpaid balances stay in Fall 2026 and are not carried. If anyone owes, ask an admin to start the semester. The Treasurer can charge dues after you start.']);
}); });
var GRAD_OPEN = 'A graduation comes from the graduation term on their profile: to keep the status, fill in their update on the Brother updates page before Start.';
var GRAD_CLOSED = 'A graduation comes from the graduation term on their profile. The Spring 2027 update window is not open, so nobody can fill in an update for them yet. To keep the status, open the Spring 2027 update window on this page first (the Brother updates card above), then fill in their update with the new graduation term on the Brother updates page before Start, or set them back on User Management after Start.';
function gradHint(p) { var s = p.text('nt-st-line'), i = s.indexOf('A graduation comes'); return i === -1 ? null : s.slice(i); }
t(function () {
  var w = world(); w.updateWindows = { S27: { opensAt: '2099-01-01', opensAtMs: Date.parse('2099-01-01T05:00:00.000Z'), createdBy: 'AD1', createdAt: SENT } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('graduation hint, the S27 window not open yet: open it on this page, then fill in his update, or set him back after Start (no link)', [gradHint(p), p.q('#nt-st-line a').length], [GRAD_CLOSED, 0]);
    });
  });
});
t(function () {
  var w = world(); delete w.updateWindows;
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () { eq('graduation hint, no window at all: the same', gradHint(p), GRAD_CLOSED); });
  });
});
t(function () { return page({ me: ADMIN, world: world(), denied: ['updateWindows'] }).then(function (p) {
  return p.preview().then(function () { eq('graduation hint, the windows cannot be read: the same steps (the window card says why it cannot be opened yet)', gradHint(p), GRAD_CLOSED); });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () { eq('graduation hint, the S27 window open: fill in his update', gradHint(p), GRAD_OPEN); });
}); });

// ── 2. A non-admin starter (settings, finance and members). Only an admin may write users, so while statuses change
// only an admin can start: Start changes them and charges dues by them in one step, and the Treasurer page (which
// goes by the stored statuses) never disagrees with what Start charged, nor misses a graduation Start left. ──
var EXEC_HELD = 'Only an admin can change statuses, so only an admin can start Spring 2027: Start changes them and charges dues by them in one step. Ask the Regent, the Vice-Regent or the Standards Chair to start it.';
t(function () { return page({ me: EXEC, world: world() }).then(function (p) {
  return p.preview().then(function () {
    var line = p.text('nt-st-line');
    eq('exec preview: the same four changes', p.rows(), ROWS);
    eq('exec preview: only an admin can start while statuses change, and there is no Start button',
      [line.slice(line.indexOf('Only an admin'), line.indexOf(' A graduation comes')), p.hidden('btn-start-term')], [EXEC_HELD, true]);
    return p.start();   // the hidden button pressed anyway (a stale page, the console)
  }).then(function () {
    eq('exec Start pressed anyway: no confirm, nothing written, the reason shown, statuses and dues unchanged',
      [p.log.confirms.length, p.db.log.updates.length, p.text('nt-status'), p.$('nt-status').className, p.db.read('settings/currentTerm'), p.db.read('ledger/S27/U2')],
      [0, 0, EXEC_HELD, 'status-line error', 'F26', null]);
  });
}); });
function quietWorld() {   // no update, no graduation passed; only U9's Early Alumnus approval, left out by a later change by hand
  var w = world();
  w.updates = { S27: {} }; w.memberProfiles = {}; w.updateMarks = {};
  w.earlyAlum = { S27: { U9: w.earlyAlum.S27.U9 } };
  delete w.ledger.S27;
  return w;
}
t(function () { return page({ me: EXEC, world: quietWorld() }).then(function (p) {
  return p.preview().then(function () {
    eq('exec, no status changes: the preview says so and offers Start', [p.text('nt-st-line'), p.hidden('btn-start-term')], ['No status changes at the start of Spring 2027.', false]);
    return p.start();
  }).then(function () {
    var u = p.startUpdate();
    eq('exec, no status changes: ONE update, success, no users, directory, statusHistory or updateMarks path',
      [p.db.log.updates.length, !!u, p.text('nt-status'), keys(u, 'users/'), keys(u, 'directory/'), keys(u, 'statusHistory/'), keys(u, 'updateMarks/')],
      [1, true, 'Started Spring 2027. Now schedule its events.', [], [], [], []]);
    eq('exec, no status changes: dues to everyone whose status pays, never the approved Early Alumnus (U9)',
      duesPaths(u), ['ledger/S27/U1/dues_S27', 'ledger/S27/U10/dues_S27', 'ledger/S27/U3/dues_S27', 'ledger/S27/U4/dues_S27', 'ledger/S27/U5/dues_S27', 'ledger/S27/U8/dues_S27']);
  });
}); });

t(function () {
  var w = quietWorld(); w.updates.S27.U1 = { status: 'coop', statusAt: SENT, submittedAt: SENT };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('one change: the lead speaks of it alone', p.text('nt-st-line'), '1 status changes at the start of Spring 2027, from the brothers\' updates, Early Alumnus approvals and graduations. Start changes it and logs it in their status history.');
    });
  });
});

// ── 3. A part that cannot be read: Start is held for everyone, admin included. A Start that cannot read the statuses
// would apply no graduation (listed nowhere afterwards) and charge no dues, and the Treasurer's Charge dues would then
// go by the stored statuses, so nothing is started until they can be read. ──
function blind(cause) { return 'The Spring 2027 status changes cannot be read, so Start is held: without them it cannot tell who graduates or who pays dues. ' + cause + ' Press Preview again once that is fixed.'; }
var BLIND_RULES = blind('The database rules for brother updates may not be published yet, or the read failed.');
var BLIND_ACCESS = blind('Your account does not have Member records access (only an admin can give it), or the database rules for brother updates are not published yet.');
var BLIND_DUES = ' Dues go by the Spring 2027 statuses, which cannot be read, so who pays them is not known yet.';
function heldBlind(p, want, label) {
  eq(label + ': the preview says why Start is held, with no list and no Start button',
    [p.hidden('btn-start-term'), p.text('nt-st-line'), p.rows()], [true, want, []]);
  eq(label + ': the dues line does not send anyone to charge dues by hand', p.text('nt-duesline'), BLIND_DUES);
  return p.start().then(function () {   // the hidden button pressed anyway (a stale page, the console)
    eq(label + ': Start pressed anyway: no confirm, nothing written, the reason shown, F26 still current',
      [p.log.confirms.length, p.db.log.updates.length, p.text('nt-status'), p.$('nt-status').className, p.db.read('settings/currentTerm'), p.db.read('users/U3/status')],
      [0, 0, want, 'status-line error', 'F26', 'active']);
  });
}
t(function () { return page({ me: ADMIN, world: world(), denied: NEW_NODES }).then(function (p) {
  return p.preview().then(function () { return heldBlind(p, BLIND_RULES, 'rules not published (admin)'); });
}); });
['updates/S27', 'memberProfiles', 'earlyAlum/S27', 'updateMarks/S27', 'statusHistory'].forEach(function (one) {
  t(function () { return page({ me: ADMIN, world: world(), denied: [one] }).then(function (p) {
    return p.preview().then(function () {
      return p.start();
    }).then(function () {
      eq('only ' + one + ' refused: Start is held, nothing written',
        [p.text('nt-st-line'), p.hidden('btn-start-term'), p.db.log.updates.length, p.text('nt-status')], [BLIND_RULES, true, 0, BLIND_RULES]);
    });
  }); });
});
// The Treasurer with settings and finance but no members (members not ticked for his position, or his permissions not
// recomputed): the rules refuse him updates, updateMarks and earlyAlum of the new term even once they are published.
var TREASURER = { uid: 'TR1', name: 'Taylor Ledger', email: 'tr1@example.com', role: 'brother', perms: { finance: true, settings: true } };
t(function () {
  var w = world(); w.users.TR1 = { name: 'Taylor Ledger', role: 'brother', status: 'active', perms: TREASURER.perms };
  return page({ me: TREASURER, world: w, denied: ['updates/S27', 'updateMarks/S27', 'earlyAlum/S27'] }).then(function (p) {
    return p.preview().then(function () { return heldBlind(p, BLIND_ACCESS, 'settings and finance without members'); }).then(function () {
      eq('settings and finance without members: no dues charged and no graduation lost', [p.db.read('ledger/S27'), p.db.read('users/U3/status'), p.db.read('directory/U3/status')],
        [{ U4: { earlyalum_S27: EA_FEE } }, 'active', 'active']);
    });
  });
});
// A members holder who is not an admin but whose read failed is told the same as an admin.
t(function () { return page({ me: EXEC, world: world(), denied: ['statusHistory'] }).then(function (p) {
  return p.preview().then(function () { return heldBlind(p, BLIND_RULES, 'exec with members, a read failed'); });
}); });
t(function () { return page({ me: ADMIN, world: (function () { var w = world(); delete w.updates; delete w.earlyAlum; delete w.memberProfiles; delete w.updateMarks; return w; })() }).then(function (p) {
  return p.preview().then(function () {
    eq('nothing sent and nothing passed (readable, empty): "No status changes", and dues to everyone whose status pays',
      [p.text('nt-st-line'), p.rows(), p.text('nt-duesline').trim()], ['No status changes at the start of Spring 2027.', [], '7 brothers would be charged dues of $250, due Feb 1, 2027.']);
  });
}); });

// ── 4. Start reads the statuses again and never changes what the officer was not shown: when the changes or the dues
// differ from the preview it stops (nothing written) and asks for a new Preview, which then shows the fresh list ──
var STALE_PREVIEW = 'What Start changes in Spring 2027 is different now from the preview, so nothing was started. Press Preview again.';
t(function () {
  var once = false, later = function (m, db) {
    if (once) return true;
    once = true;
    var now = new Date().toISOString(), r = db.firebase.database();
    // An admin set Blake Fenn to Abroad by hand after the preview; Harper Jun sent an update (Abroad).
    r.ref('users/U2/status').set('abroad'); r.ref('directory/U2/status').set('abroad');
    r.ref('statusHistory/U2/hand').set({ from: 'coop', to: 'abroad', at: now });
    r.ref('updates/S27/U8').set({ status: 'abroad', statusAt: now, submittedAt: now });
    return true;
  };
  return page({ me: ADMIN, world: world(), confirm: later }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('stale preview: Start stops, nothing written, the reason shown, Start can be pressed again',
        [p.db.log.updates.length, p.text('nt-status'), p.$('nt-status').className, p.$('btn-start-term').disabled, p.db.read('settings/currentTerm'), p.db.read('users/U8/status')],
        [0, STALE_PREVIEW, 'status-line error', false, 'F26', 'active']);
      return p.preview();
    }).then(function () {
      eq('stale preview: Preview again shows the fresh list (Harper Jun\'s new update; not Blake Fenn\'s older one)',
        p.rows(), ['Avery Quill -> Co-op | Now Active | Their update Dec 10', 'Casey Dune -> Alumni | Now Active | Graduation passed',
          'Drew Elm -> Alumni | Now Active | Early Alumnus approved Dec 12', 'Harper Jun -> Abroad | Now Active | Their update ' + p.C.shortDate(new Date().toISOString())]);
      return p.start();
    }).then(function () {
      var u = p.startUpdate();
      eq('stale preview: after a new Preview, Start applies that list, and dues follow it',
        [keys(u, 'users/'), p.db.read('users/U8/status'), duesPaths(u)],
        [['users/U1', 'users/U3', 'users/U4', 'users/U8'], 'abroad', ['ledger/S27/U10/dues_S27', 'ledger/S27/U5/dues_S27']]);
    });
  });
});
// The preview listed no change; an update arrives while the confirm is open (or the tab sat for an hour).
t(function () {
  var w = world(); w.updates = { S27: {} }; w.earlyAlum = {}; w.memberProfiles = {}; w.updateMarks = {};
  var late = function (m, db) { var now = new Date().toISOString(); db.firebase.database().ref('updates/S27/U2').set({ status: 'alumnus', statusAt: now, submittedAt: now }); return true; };
  return page({ me: ADMIN, world: w, confirm: late }).then(function (p) {
    return p.preview().then(function () {
      eq('none in the preview: it says so', p.text('nt-st-line'), 'No status changes at the start of Spring 2027.');
      return p.start();
    }).then(function () {
      eq('none in the preview, one at Start: nothing written, Preview again', [p.db.log.updates.length, p.text('nt-status'), p.db.read('users/U2/status')], [0, STALE_PREVIEW, 'coop']);
    });
  });
});
// Four in the preview; one more update and one more Early Alumnus approval land before Start.
t(function () {
  var late = function (m, db) {
    var now = new Date().toISOString(), r = db.firebase.database();
    r.ref('updates/S27/U10').set({ status: 'abroad', statusAt: now, submittedAt: now });
    r.ref('earlyAlum/S27/U8').set({ decision: 'approved', meetingDate: '2026-12-14', decidedBy: 'AD1', decidedByName: 'Jordan Admin', decidedAt: now });
    return true;
  };
  return page({ me: ADMIN, world: world(), confirm: late }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('four in the preview, six at Start: nothing written, Preview again', [p.db.log.updates.length, p.text('nt-status')], [0, STALE_PREVIEW]);
    });
  });
});
// The list is the same but who pays dues is not: an admin set Harper Jun (no update) to Co-op by hand during the confirm.
function handCoop(db) {
  var r = db.firebase.database();
  r.ref('users/U8/status').set('coop'); r.ref('directory/U8/status').set('coop');
  r.ref('statusHistory/U8/hand').set({ from: 'active', to: 'coop', at: new Date().toISOString() });
  return true;
}
t(function () {
  return page({ me: ADMIN, world: world(), confirm: function (m, db) { return handCoop(db); } }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('same changes, different dues: nothing written, Preview again', [p.db.log.updates.length, p.text('nt-status')], [0, STALE_PREVIEW]);
    });
  });
});
t(function () {
  return page({ me: ADMIN, world: world(), confirm: function (m, db) { return handCoop(db); } }).then(function (p) {
    return p.preview({ dues: false }).then(function () { return p.start(); }).then(function () {
      eq('dues unticked, roll-overs ticked: Harper Jun, now Co-op, was shown a roll-over Start would no longer write: nothing written, Preview again',
        [p.db.log.updates.length, p.text('nt-status')], [0, STALE_PREVIEW]);
    });
  });
});
t(function () {
  return page({ me: ADMIN, world: world(), confirm: function (m, db) { return handCoop(db); } }).then(function (p) {
    p.$('nt-rollover').checked = false;
    return p.preview({ dues: false }).then(function () { return p.start(); }).then(function () {
      eq('dues and roll-overs unticked: a change in who would pay does not stop Start (it charges no dues and carries no roll-over)',
        [p.db.log.updates.length, keys(p.startUpdate(), 'users/').length, keys(p.startUpdate(), 'rollover/')], [1, 4, []]);
    });
  });
});

// ── 4b. "Graduating, becoming Alumni" from a brother whose profile says he graduates later: flagged in the preview ──
t(function () {
  var w = world();
  w.updates.S27.U8 = { status: 'alumnus', statusAt: SENT, submittedAt: SENT };
  w.memberProfiles.U8 = { gradTerm: 'S29' };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      var lis = p.q('#nt-st-list li.stack-row');
      var li = lis.filter(function (x) { return /Harper Jun/.test(x.querySelector('.stack-row-title').textContent); })[0];
      var others = lis.filter(function (x) { return x !== li; });
      eq('graduating before his profile\'s graduation term: the row says so, with a warning chip and a note',
        [p.rows().filter(function (r) { return /Harper/.test(r); }), li.querySelectorAll('.chip--warn').length, (li.querySelector('.stack-row-note') || { textContent: '' }).textContent],
        [['Harper Jun -> Alumni | Now Active | Their update Dec 10'], 1,
          'Their profile says they graduate in Spring 2029. Leaving before graduation is an Early Alumnus vote with its fee: check with them before Start.']);
      eq('graduating before his profile\'s graduation term: no other row is flagged',
        others.map(function (x) { return !!x.querySelector('.stack-row-note') || x.querySelectorAll('.chip--warn').length > 0; }), [false, false, false, false]);
    });
  });
});

// ── 4c. Start never leaves the portal with no admin ──
t(function () {
  var w = world();
  var REG = { uid: 'RG1', name: 'Rowan Regent', email: 'rg1@example.com', role: 'admin', adminVia: 'position', status: 'active', positions: { regent: true }, perms: { admin: true } };
  w.users.RG1 = { name: 'Rowan Regent', rollNumber: '520', email: 'rg1@example.com', role: 'admin', adminVia: 'position', status: 'active', positions: { regent: true }, perms: { admin: true } };
  w.directory.RG1 = person('Rowan Regent', '520', 'active', { positions: { regent: true } });
  delete w.users.AD1;
  w.memberProfiles.RG1 = { gradTerm: 'F26' };
  return page({ me: REG, world: w }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('the only admin, a Regent whose graduation passed: nothing written, the reason shown',
        [p.db.log.updates.length, p.text('nt-status'), p.db.read('users/RG1/role'), p.db.read('settings/currentTerm')],
        [0, 'Start would leave the portal with no admin (Rowan Regent would no longer be one), so nothing was started. Make another brother an admin on User Management first.', 'admin', 'F26']);
    });
  });
});
t(function () {
  var w = world();
  w.users.AD1.positions = { regent: true }; w.users.AD1.adminVia = 'position';
  w.directory.AD1 = person('Jordan Admin', '530', 'active', { positions: { regent: true } });
  w.users.AD2 = { name: 'Sam Hand', role: 'admin', status: 'active', perms: { admin: true } };   // a hand-made admin stays one
  w.memberProfiles.AD1 = { gradTerm: 'F26' };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('the Regent graduates but a hand-made admin stays: Start goes ahead',
        [p.db.log.updates.length, p.db.read('users/AD1/status'), p.db.read('users/AD1/role'), p.db.read('users/AD2/role')], [1, 'alumnus', 'regent', 'admin']);   // 'regent': the legacy role, not admin
    });
  });
});

// ── 4d. A statusAt later than his send (typed into the database, or a wrong clock) never beats a later change by hand ──
t(function () {
  var w = world();
  w.updates.S27.U5 = { status: 'abroad', statusAt: '2027-06-01T00:00:00.000Z', submittedAt: '2026-12-05T15:00:00.000Z' };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('statusAt after the send: the preview leaves Emery Gale out (the change by hand on Dec 8 came after his Dec 5 answer)', p.rows(), ROWS);
      return p.start();
    }).then(function () {
      eq('statusAt after the send: he stays Active and pays dues', [p.db.read('users/U5/status'), duesPaths(p.startUpdate()).indexOf('ledger/S27/U5/dues_S27') !== -1], ['active', true]);
    });
  });
});

// ── 5. A read that fails only at Start, or a record gone: nothing is written ──
t(function () {
  var refuse = false;
  return page({ me: ADMIN, world: world(), denied: function (q) { return refuse && q === 'statusHistory'; }, confirm: function () { refuse = true; return true; } }).then(function (p) {
    return p.preview().then(function () {
      eq('read fails at Start: the preview had the list', p.rows().length, 4);
      return p.start();
    }).then(function () {
      eq('read fails at Start: nothing written, the reason shown, Start can be pressed again',
        [p.db.log.updates.length, p.text('nt-status'), p.$('nt-status').className, p.$('btn-start-term').disabled, p.db.read('settings/currentTerm')],
        [0, 'The Spring 2027 status changes could not be read again, so nothing was started. Try again.', 'status-line error', false, 'F26']);
    });
  });
});
t(function () {
  return page({ me: ADMIN, world: world(), confirm: function (m, db) { db.firebase.database().ref('users/U3').set(null); return true; } }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('his account record is gone: nothing written, the reason shown',
        [p.db.log.updates.length, p.text('nt-status'), p.db.read('settings/currentTerm')],
        [0, 'The account of Casey Dune cannot be found, so nothing was started. Reload the page.', 'F26']);
    });
  });
});
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview({ dues: false }).then(function () { return p.start(); }).then(function () {
    var u = p.startUpdate() || { 'terms/S27': { duesChargedAt: 'no update' } };
    eq('dues unticked: the statuses are applied, no dues, no duesChargedAt', [keys(u, 'users/').length, duesPaths(u), 'duesChargedAt' in u['terms/S27']], [4, [], false]);
  });
}); });
t(function () { return page({ me: ADMIN, world: world(), confirm: false }).then(function (p) {
  return p.preview().then(function () { return p.start(); }).then(function () {
    eq('a cancelled confirm writes nothing', [p.db.log.updates.length, p.db.read('users/U1/status')], [0, 'active']);
  });
}); });

// ── 6. userWrites: the same users, directory and statusHistory paths saveUser writes ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  var P = p.P, cur = p.db.read('users/U2'), patch = { status: 'active', statusEffective: '2027-01-11' };
  return P.loadSettings().then(function (S) {
    var w = P.userWrites('U2', cur, patch, ADMIN, S);
    return P.saveUser('U2', patch, ADMIN).then(function () {
      var u = p.db.log.updates[p.db.log.updates.length - 1];
      function norm(m) {
        var o = {};
        Object.keys(m).filter(function (k) { return !/^roster/.test(k); }).forEach(function (k) {
          var v = JSON.parse(JSON.stringify(m[k]));
          if (v && typeof v === 'object') { delete v.updatedAt; delete v.at; }
          o[k.replace(/^statusHistory\/U2\/.+$/, 'statusHistory/U2/*')] = v;
        });
        return o;
      }
      eq('userWrites gives what saveUser writes for users, directory and statusHistory', norm(w), norm(u));
      eq('userWrites: the three paths, the effective day from the patch', [Object.keys(w).map(function (k) { return k.replace(/\/[^/]+$/, '/*').replace(/^(users|directory)\/\*$/, '$1'); }), w['users/U2'].status, w[Object.keys(w)[1]].effective],
        [['users', 'statusHistory/U2/*', 'directory'], 'active', '2027-01-11']);
      eq('userWrites writes nothing itself', p.db.log.updates.length, 1);
    });
  });
}); });

// ── 7. The Brother updates card (the update window): the latest window by its name, a window whose times cannot be
// read says so (never "closed"), and Open the window is off, with the reason, when the windows cannot be read ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  var head = 'Latest window: Spring 2027, opens ' + p.C.shortDate('2026-12-01') + ', open now. 5 of 9 brothers have sent an update ';
  eq('window card: the latest window by its name, open now, and the count', [p.text('bu-current').slice(0, head.length) === head, p.$('btn-open-window').disabled], [true, false]);
}); });
t(function () {
  var w = world(); w.updateWindows = { S27: { opensAt: '2026-12-01', createdBy: 'AD1', createdAt: SENT } };   // no opensAtMs
  return page({ me: ADMIN, world: w }).then(function (p) {
    eq('window card: a window with no opening time says its times cannot be read, not "closed"',
      p.text('bu-current').split(' 5 of ')[0], 'Latest window: Spring 2027, opens ' + p.C.shortDate('2026-12-01') + '. Its open and close times cannot be read, so brothers are not asked.');
  });
});
t(function () {
  var w = world(); w.updateWindows = { S27: { opensAt: '2026-12-01', opensAtMs: Date.parse('2026-12-01T05:00:00.000Z'), closesAtMs: 'soon', createdBy: 'AD1', createdAt: SENT } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    eq('window card: a closing time that is not a number: the same', p.text('bu-current').indexOf('. Its open and close times cannot be read, so brothers are not asked.') !== -1, true);
  });
});
var WINDOWS_UNREAD = 'The update windows cannot be read yet, so a window cannot be opened from here: the database rules for brother updates may not be published yet. Everything else on this page works as usual.';
t(function () { return page({ me: ADMIN, world: world(), denied: ['updateWindows'] }).then(function (p) {
  eq('window card, the windows cannot be read: the reason, and Open the window is off', [p.text('bu-current'), p.$('btn-open-window').disabled], [WINDOWS_UNREAD, true]);
  p.$('btn-open-window').fire('click');   // pressed anyway (a stale page, the console)
  return flush().then(function () {
    eq('window card, the windows cannot be read: Open pressed anyway asks nothing and writes nothing, the reason shown',
      [p.log.confirms.length, p.db.log.updates.length, p.text('bu-status'), p.$('bu-status').className], [0, 0, WINDOWS_UNREAD, 'status-line error']);
  });
}); });

// ── The window card's opening day: today while the next semester has no window, its stored day once it has one,
// so pressing the button again never moves an open window to a later day by accident. ──
function ymdOf(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function localToday() { return ymdOf(new Date()); }
// The default while the term has no window: today in the month before its first day, else that first day. These
// tests run on any date, so the expected day is worked out the same way here.
function defaultFor(start) { var p = start.split('-'), from = ymdOf(new Date(+p[0], +p[1] - 2, +p[2])), today = localToday(); return today >= from && today < start ? today : start; }
t(function () { var w = world(); delete w.updateWindows; return page({ me: ADMIN, world: w }).then(function (p) {
  eq('window card, no window yet: Opens on starts on the default day (today in December), and the button opens it',
    [p.$('bu-opens').value, p.text('btn-open-window'), p.$('btn-open-window').disabled], [defaultFor('2027-01-01'), 'Open the window', false]);
  p.$('bu-opens').value = localToday();
  p.$('btn-open-window').fire('click');
  return flush().then(function () {
    var w2 = p.db.read('updateWindows/S27');
    eq('window card, the first open on today: the plain confirm, the day written, open now, and the box and button follow',
      [p.log.confirms, w2.opensAt, p.C.windowState(w2, Date.now()), p.$('bu-opens').value, p.text('btn-open-window')],
      [['Open the Spring 2027 update window on ' + p.C.shortDate(localToday()) + '? Any earlier window closes when this one opens.'], localToday(), 'open now', localToday(), 'Change the opening day']);
  });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  eq('window card, the S27 window open: Opens on shows its stored day, and the button changes it',
    [p.$('bu-opens').value, p.text('btn-open-window')], ['2026-12-01', 'Change the opening day']);
  p.$('btn-open-window').fire('click');
  return flush().then(function () {
    eq('window card, the same day pressed again: nothing asked or written, and it says so',
      [p.log.confirms.length, p.db.log.updates.length, p.text('bu-status')], [0, 0, 'The Spring 2027 window already opens on ' + p.C.shortDate('2026-12-01') + '.']);
  });
}); });
t(function () { return page({ me: ADMIN, world: world(), confirm: false }).then(function (p) {
  p.$('bu-opens').value = '2099-01-01';
  p.$('btn-open-window').fire('click');
  return flush().then(function () {
    eq('window card, a later day while the window is open: the confirm says it stops the window until then; No writes nothing',
      [p.log.confirms, p.db.log.updates.length],
      [['The Spring 2027 window is open now. Moving its opening day to ' + p.C.shortDate('2099-01-01') + ' stops it until then: brothers are no longer asked, and anyone with the form open cannot send it. Move it?'], 0]);
  });
}); });
t(function () {
  var w = world(); w.updateWindows = { S27: { opensAt: '2099-01-01', opensAtMs: Date.parse('2099-01-01T05:00:00.000Z'), createdBy: 'AD1', createdAt: SENT } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    eq('window card, a window not open yet: Opens on shows its day', p.$('bu-opens').value, '2099-01-01');
    p.$('bu-opens').value = localToday();
    p.$('btn-open-window').fire('click');
    return flush().then(function () {
      eq('window card, moving a window that is not open yet to today: asks plainly, writes the new day, and the box shows it',
        [p.log.confirms, p.db.read('updateWindows/S27/opensAt'), p.$('bu-opens').value],
        [['Change the Spring 2027 update window to open on ' + p.C.shortDate(localToday()) + '?'], localToday(), localToday()]);
    });
  });
});
t(function () { return page({ me: ADMIN, world: world(), denied: ['updateWindows'] }).then(function (p) {
  eq('window card, the windows cannot be read: Opens on shows the default day and the button keeps its name (it is off)',
    [p.$('bu-opens').value, p.text('btn-open-window'), p.$('btn-open-window').disabled], [defaultFor('2027-01-01'), 'Open the window', true]);
}); });
t(function () { return page({ me: ADMIN, world: world(), confirm: true }).then(function (p) {
  p.$('bu-opens').value = localToday();
  p.$('btn-open-window').fire('click');
  return flush().then(function () {
    eq('window card, the open window moved to today: a plain confirm, and it stays open',
      [p.log.confirms, p.db.read('updateWindows/S27/opensAt'), p.C.windowState(p.db.read('updateWindows/S27'), Date.now())],
      [['Change the Spring 2027 update window to open on ' + p.C.shortDate(localToday()) + '?'], localToday(), 'open now']);
    p.$('bu-opens').value = '2099-01-01';
    p.$('btn-open-window').fire('click');
    return flush();
  }).then(function () {
    eq('window card, Yes on the stop warning: the later day is written, the window is not open now, and the box shows it',
      [p.db.read('updateWindows/S27/opensAt'), p.C.windowState(p.db.read('updateWindows/S27'), Date.now()), p.$('bu-opens').value], ['2099-01-01', 'not open yet', '2099-01-01']);
  });
}); });
// A page left open while the semester was started elsewhere: the window it would open, and the event it would remove, belong
// to a semester that is running or closed by now.
t(function () { var w = world(); delete w.updateWindows; w.events = { F26: { a: { title: 'Chapter 15', date: '2026-12-13', type: 'chapter' } } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    p.db.firebase.database().ref('settings/currentTerm').set('S27');
    p.$('btn-open-window').fire('click');
    return flush().then(function () {
      eq('open over Start: the update window is not opened, and the page says why', [p.db.read('updateWindows'), /^Spring 2027 has started\./.test(p.text('bu-status')), p.$('btn-open-window').disabled], [null, true, false]);
      p.q('.ev-del')[0].fire('click');
      return flush();
    }).then(function () {
      eq('open over Start: an event of the old semester is not removed', [p.db.read('events/F26/a/title'), /^Spring 2027 has started\./.test(p.log.alerts[0])], ['Chapter 15', true]);
      p.db.firebase.database().ref('settings/currentTerm').set('F26');
      p.q('.ev-del')[0].fire('click');
      return flush();
    }).then(function () { eq('an event of the current semester is removed', p.db.read('events/F26/a'), null); });
  });
});
// After Start: the current term's window is open and the card offers the next term. Far-future terms (S98, F98) keep
// these checks the same on any date: F98's first day, Aug 1 2098, and its season (July 2098) are always ahead.
function farWorld(extra) {
  var w = world(); w.settings.currentTerm = 'S98';
  w.terms = w.terms || {}; w.terms.S98 = { label: 'Spring 2098', status: 'active', startDate: '2098-01-11', endDate: '2098-05-07' };
  w.updateWindows = { S98: { opensAt: '2026-12-01', opensAtMs: Date.parse('2026-12-01T05:00:00.000Z'), createdBy: 'AD1', createdAt: SENT } };
  Object.keys(extra || {}).forEach(function (k) { w.updateWindows[k] = extra[k]; });
  return w;
}
var EARLY_ASK = 'The Spring 2098 window is open now, and Fall 2098 starts on Aug 1, 2098. Opening Fall 2098 on ' + 'TODAY' +
  ' closes the Spring 2098 window at once, and no page can open it again. Open it anyway?';
function earlyAsk(p) { return EARLY_ASK.replace('TODAY', p.C.shortDate(localToday())); }
t(function () { return page({ me: ADMIN, world: farWorld(), confirm: false }).then(function (p) {
  eq('window card after Start: the next term with its first day, so a press only schedules it',
    [p.text('bu-term'), p.$('bu-opens').value, p.text('btn-open-window')], ['Fall 2098', '2098-08-01', 'Open the window']);
  p.$('bu-opens').value = localToday();
  p.$('btn-open-window').fire('click');
  return flush().then(function () {
    eq('window card after Start, opened today before its season: the confirm says it closes the open window for good; No writes nothing',
      [p.log.confirms, p.db.log.updates.length], [[earlyAsk(p)], 0]);
  });
}); });
t(function () {
  var f98 = { opensAt: '2098-08-01', opensAtMs: new Date(2098, 7, 1).getTime(), createdBy: 'AD1', createdAt: SENT };
  var w = farWorld({ F98: f98 }); w.updateWindows.S98.closesAtMs = f98.opensAtMs;
  return page({ me: ADMIN, world: w, confirm: false }).then(function (p) {
    eq('window card, the next term scheduled: Opens on shows its day', [p.$('bu-opens').value, p.text('btn-open-window')], ['2098-08-01', 'Change the opening day']);
    p.$('bu-opens').value = localToday();
    p.$('btn-open-window').fire('click');
    return flush().then(function () {
      eq('window card, a scheduled window moved to today before its season: the same warning; No writes nothing',
        [p.log.confirms, p.db.log.updates.length], [[earlyAsk(p)], 0]);
    });
  });
});
t(function () { return page({ me: ADMIN, world: world(), hold: ['updateWindows'] }).then(function (p) {
  eq('window card, the windows not read yet: the button is off', p.$('btn-open-window').disabled, true);
  p.$('bu-opens').value = '2027-03-03';
  p.db.release();
  return flush().then(function () {
    eq('window card, the read answers late: the day he typed stays, and the button comes on with the stored window\'s label',
      [p.$('bu-opens').value, p.$('btn-open-window').disabled, p.text('btn-open-window')], ['2027-03-03', false, 'Change the opening day']);
  });
}); });
t(function () { var w = world(); delete w.updateWindows; return page({ me: ADMIN, world: w, hold: ['updateWindows'] }).then(function (p) {
  p.db.release();
  return flush().then(function () {
    p.$('bu-opens').value = localToday();
    p.$('btn-open-window').fire('click');
    return flush();
  }).then(function () {
    p.db.release();   // the open's own read of the windows: it writes, then the card reads them again (held)
    return flush();
  }).then(function () {
    eq('window card, right after a first open: written, and the button stays off until the windows are read again',
      [p.db.read('updateWindows/S27/opensAt'), p.$('btn-open-window').disabled], [localToday(), true]);
    p.db.release();
    return flush();
  }).then(function () {
    eq('window card, the re-read answers: the button is back on, changing the window just opened',
      [p.$('btn-open-window').disabled, p.text('btn-open-window')], [false, 'Change the opening day']);
  });
}); });

// ── 8. The numbers are the ones Start always wrote: a chapter with everybody in it, closing S27 (12 hours split 4 and 8,
// 5 PD hours). WITH_EVENTS is what the Start before the names, ticks and second reading (6a40bd3) wrote for it, copied from a run, when
// every semester asked for 3 service events; only the notes say Spring 2027 now, where they said S27. A semester whose own numbers still
// ask for them has to give exactly that. WAS is the same without the events. ──
function hoursRow(hours, kind, status, date) { return { hours: hours, kind: kind, status: status || 'approved', date: date || '2027-03-10', eventName: 'Example drive', countsAsEvent: true, submittedAt: '2027-03-11T15:00:00.000Z' }; }
function pdRow(hours, status) { return { hours: hours, kind: 'interview', title: 'Example Works', status: status || 'approved', submittedAt: '2027-03-11T15:00:00.000Z' }; }
function everybody() {
  var who = {
    N1: ['Ada Wren', 'active', { pledgedIn: 'S27' }],      // new brother: pledged S27
    P1: ['Bo Yarrow', 'pnm'], P2: ['Cleo Zane', 'pnm'],    // a pledge, and one initiated only after Start
    L1: ['Dov Alder', 'active', { pledgedIn: 'F26' }],     // initiated late, in S27: owes the hours of a brother
    C1: ['Eli Birch', 'active'], C2: ['Fay Cedar', 'coop'],   // leaves for co-op; comes back from co-op by the update
    C3: ['Gus Dogwood', 'active'],                         // came back from co-op in April, set by hand
    A1: ['Hal Ebony', 'abroad'], G1: ['Ivy Fir', 'active'], E1: ['Jan Gum', 'active'],   // abroad, graduating, Early Alumnus
    S1: ['Kai Hazel', 'active'], S2: ['Liv Ironwood', 'active'], S3: ['Mo Juniper', 'active'], S4: ['Nia Koa', 'active'], S5: ['Oz Larch', 'active'],
    S6: ['Pia Maple', 'active'], X1: ['Quin Nutmeg', 'alumnus'], X2: ['Rex Oak', 'pending']
  };
  var w = { settings: { currentTerm: 'S27', policy: { dues: { amount: 250, earlyAlumAmount: 90 } } },
    terms: { F26: { label: 'Fall 2026', status: 'closed', closedAt: '2027-01-05T15:00:00.000Z' }, S27: { label: 'Spring 2027', status: 'active', startDate: '2027-01-11', endDate: '2027-05-07', duesDueDate: '2027-02-01' } },
    users: { AD1: { name: 'Jordan Admin', role: 'admin', status: 'active', perms: { admin: true } } }, directory: {},
    updates: { F27: { C1: { status: 'coop', statusAt: '2027-07-10T15:00:00.000Z', submittedAt: '2027-07-10T15:00:00.000Z' }, C2: { status: 'active', submittedAt: '2027-07-10T15:00:00.000Z' }, S1: { status: 'active', submittedAt: '2027-07-10T15:00:00.000Z' } } },
    updateWindows: { F27: { opensAt: '2027-07-01', opensAtMs: Date.parse('2027-07-01T04:00:00.000Z'), createdBy: 'AD1', createdAt: '2027-07-01T15:00:00.000Z' } },
    memberProfiles: { G1: { gradTerm: 'S27' }, S1: { gradTerm: 'S29' } },
    earlyAlum: { F27: { E1: { decision: 'approved', meetingDate: '2027-04-11', decidedBy: 'AD1', decidedByName: 'Jordan Admin', decidedAt: '2027-04-11T15:00:00.000Z' } } },
    statusHistory: { C3: { a: { from: 'active', to: 'coop', at: '2027-01-04T15:00:00.000Z', effective: '2027-01-04' }, b: { from: 'coop', to: 'active', at: '2027-04-20T15:00:00.000Z' } }, L1: { a: { from: 'pnm', to: 'active', at: '2027-01-24T15:00:00.000Z' } } },
    service: { S27: {
      S1: { a: hoursRow(4, 'internal'), b: hoursRow(4, 'external', 'approved', '2027-03-17'), c: hoursRow(4, 'external', 'approved', '2027-03-24') },   // everything done
      S2: { a: hoursRow(1, 'internal'), b: hoursRow(10, 'external') },                                                       // enough outside, not inside
      S3: { a: hoursRow(3.5, 'internal'), b: hoursRow(7.25, 'external'), c: hoursRow(3, 'external', 'denied') },            // part hours
      S4: { a: hoursRow(4, 'internal'), b: hoursRow(6, 'external'), c: hoursRow(2, 'external', 'pending') },                 // hours still waiting
      S6: { a: hoursRow(12, '') },                                                                                           // approved before the split was asked
      C3: { a: hoursRow(2, 'internal', 'approved', '2027-04-25') }, L1: { a: hoursRow(8, 'external') }, N1: { a: hoursRow(2, 'external') }, P1: { a: hoursRow(1, 'internal') }
    } },
    pdHours: { S27: { S1: { a: pdRow(5) }, S2: { a: pdRow(2) }, S3: { a: pdRow(4.5) }, S4: { a: pdRow(3), b: pdRow(2, 'pending') }, S6: { a: pdRow(6) }, L1: { a: pdRow(5) } } },
    ledger: { S27: { S2: { dues_S27: { type: 'charge', item: 'Dues', amount: 250, dueDate: '2027-02-01', date: '2027-01-11', accruesLate: true, demeritsIfLate: 0, createdBy: 'AD1', createdAt: '2027-01-11T15:00:00.000Z' } } } },
    adjustments: { S27: { S5: { a: { points: 3, reason: 'Example', createdAt: '2027-03-01T15:00:00.000Z' } } } }
  };
  Object.keys(who).forEach(function (uid, i) {
    var p = who[uid];
    w.directory[uid] = person(p[0], String(600 + i), p[1], p[2]);
    w.users[uid] = { name: p[0], rollNumber: String(600 + i), status: p[1], role: p[1] === 'pnm' ? 'pnm' : p[1] === 'pending' ? 'pending' : 'brother', email: uid.toLowerCase() + '@example.com' };
    if (p[2]) w.users[uid].pledgedIn = p[2].pledgedIn;
  });
  return w;
}
var AUG = '2027-08-10T16:00:00.000Z', F27_DAYS = { start: '2027-08-19', end: '2027-12-10', due: '2027-09-02' };
var WAS = {
  C3: [15, 'Service shortfall: 2h (2 internal, 0 external) in Spring 2027; PD hours: 0 of 5 in Spring 2027'],
  L1: [4, 'Service shortfall: 8h (0 internal, 8 external) in Spring 2027'],
  S2: [6, 'Service shortfall: 11h (1 internal, 10 external) in Spring 2027; PD hours: 2 of 5 in Spring 2027'],
  S3: [1.75, 'Service shortfall: 10.75h (3.5 internal, 7.25 external) in Spring 2027; PD hours: 4.5 of 5 in Spring 2027'],
  S4: [4, 'Service shortfall: 10h (4 internal, 6 external) in Spring 2027; PD hours: 3 of 5 in Spring 2027'],
  S5: [17, 'Service shortfall: 0h (0 internal, 0 external) in Spring 2027; PD hours: 0 of 5 in Spring 2027']
};
var WITH_EVENTS = {
  C3: [19, 'Service shortfall: 2h (2 internal, 0 external) / 1 events in Spring 2027; PD hours: 0 of 5 in Spring 2027'],
  L1: [8, 'Service shortfall: 8h (0 internal, 8 external) / 1 events in Spring 2027'],
  S2: [10, 'Service shortfall: 11h (1 internal, 10 external) / 1 events in Spring 2027; PD hours: 2 of 5 in Spring 2027'],
  S3: [5.75, 'Service shortfall: 10.75h (3.5 internal, 7.25 external) / 1 events in Spring 2027; PD hours: 4.5 of 5 in Spring 2027'],
  S4: [8, 'Service shortfall: 10h (4 internal, 6 external) / 1 events in Spring 2027; PD hours: 3 of 5 in Spring 2027'],
  S5: [23, 'Service shortfall: 0h (0 internal, 0 external) / 0 events in Spring 2027; PD hours: 0 of 5 in Spring 2027'],
  S6: [4, 'Service shortfall: 12h (0 internal, 0 external) / 1 events in Spring 2027']
};
/** Sets the clock for one test and puts it back after. */
function at(when, fn) { t(function () { clock = when; return Promise.resolve(fn()).then(function () { clock = NOW; }); }); }
function rollsOf(u, id) { var out = {}; keys(u, 'rollover/' + id + '/').forEach(function (k) { out[k.split('/')[2]] = [u[k].points, u[k].note]; }); return out; }
at(AUG, function () { return page({ me: ADMIN, world: everybody() }).then(function (p) {
  return p.preview(F27_DAYS).then(function () {
    eq('everybody: who pledged in Spring 2027 starts at 0, by name', p.group('nt-zero'), ['Ada Wren']);
    eq('everybody: who stays a pledge, by name', p.group('nt-pledges'), ['Bo Yarrow', 'Cleo Zane']);
    eq('everybody: the note under the pledges', p.q('#nt-pledges .step-hint')[0].textContent,
      'Initiated already? Make them Active on User Management first, then press Preview again. Initiated later? Make them Active then and choose "initiated late". Do not charge them PNM dues again.');
    eq('everybody: who carries demerits in: the one with hours waiting first, then by points and name; not the pledges, who leaves for or comes back from co-op, is abroad, graduates, is an Early Alumnus or has done it all',
      p.group('nt-carriers'), ['Nia Koa', 'Oz Larch', 'Gus Dogwood', 'Liv Ironwood', 'Dov Alder', 'Mo Juniper']);
    eq('everybody: a row: the hours with those waiting, internal and external, PD', p.carrier('Nia Koa'), 'Nia Koa | +4 | 10 h, 2 h waiting | 4 internal, 6 external | 3 h PD, 2 h waiting');
    eq('everybody: what the ticks do, and that hours are still waiting, stands above the list', p.q('#nt-carriers .step-hint')[0].textContent,
      'They fell short of what Spring 2027 asks for. Take the tick off and that person carries nothing. First come those with hours still waiting: approve or deny them, then press Preview again.');
    eq('everybody: a brother set back to Active by hand in April: the row says until when they were away, and leaves it to the officer', p.carrier('Gus Dogwood'),
      'Gus Dogwood | +15 | 2 h | 2 internal, 0 external | 0 h PD | Co-op until Apr 20. They may not have owed these hours: you decide.');
    eq('everybody: initiated late in the closing semester: not called away (a pledge is not), and the row names the semester they are marked with', p.carrier('Dov Alder'), 'Dov Alder | +4 | 8 h | 0 internal, 8 external | Marked as pledged in Fall 2026.');
    eq('everybody: the total', /^6 brothers would carry service and PD shortfall demerits into Fall 2027 \(47\.75 points total\)\./.test(p.text('nt-lead')), true);
    var order = p.$('nt-preview').children.map(function (e) { return e.id; }).filter(function (x) { return /^nt-(open|zero|pledges|carriers|st-list|away|alumni)$/.test(x); });
    eq('everybody: the order: still open, start at 0, still pledges, carry demerits, statuses, still away', order, ['nt-open', 'nt-zero', 'nt-pledges', 'nt-carriers', 'nt-st-list', 'nt-away']);
    return p.start();
  }).then(function () {
    var u = p.startUpdate();
    eq('everybody: the roll-overs Start writes: hours and PD hours, with the name of the semester in the note', rollsOf(u, 'F27'), WAS);
    eq('everybody: the closed semester keeps who was on pledge rules', p.db.read('terms/S27/pnm'), { N1: true, P1: true, P2: true });
    eq('everybody: the log', p.db.read('changeLog/F27/' + Object.keys(p.db.read('changeLog/F27'))[0]).detail, 'Started Fall 2027 from Spring 2027: 6 roll-overs, dues charged, 1 balance carried, 4 statuses changed');
  });
}); });

at(AUG, function () { var w = everybody(); w.settings.sheetPolicy = { term: 'S27', policy: { service: { eventsRequired: 3 } } }; return page({ me: ADMIN, world: w }).then(function (p) {
  return p.preview(F27_DAYS).then(function () { return p.start(); }).then(function () {
    eq('everybody, a semester whose own numbers ask for 3 events: the points and notes Start always wrote', rollsOf(p.startUpdate(), 'F27'), WITH_EVENTS);
    eq('... and it closes with that rule', p.db.read('terms/S27/policy/policy/service/eventsRequired'), 3);
  });
}); });
at(AUG, function () { var w = everybody(); w.settings.policy.service = { eventsRequired: 3 }; return page({ me: ADMIN, world: w }).then(function (p) {
  return p.preview(F27_DAYS).then(function () { return p.start(); }).then(function () {
    eq('everybody, an old 3 that Chapter Settings saved with everything else: nobody pays for events', [rollsOf(p.startUpdate(), 'F27'), p.db.read('terms/S27/policy/policy/service/eventsRequired')], [WAS, 0]);
  });
}); });

// ── 9. Somebody left out: the tick under "Carry demerits in" ──
at(AUG, function () { return page({ me: ADMIN, world: everybody() }).then(function (p) {
  return p.preview(F27_DAYS).then(function () {
    eq('ticks: on for everyone at first', p.q('.nt-tick').map(function (b) { return b.checked; }), [true, true, true, true, true, true]);
    p.tick('C3', false);
    eq('ticks: one off: the line counts them out, with their points', p.text('nt-lead'), '5 brothers would carry service and PD shortfall demerits into Fall 2027 (32.75 points total). 1 is left out and carries nothing.');
    return p.preview(F27_DAYS);
  }).then(function () {
    eq('ticks: Preview again keeps the tick off', [p.q('.nt-tick').filter(function (b) { return !b.checked; }).map(function (b) { return b.getAttribute('data-uid'); }), /1 is left out/.test(p.text('nt-lead'))], [['C3'], true]);
    p.tick('S5', false); p.tick('S5', true);
    return p.start();
  }).then(function () {
    var u = p.startUpdate(), want = JSON.parse(JSON.stringify(WAS)); delete want.C3;
    eq('ticks: Start writes everyone else and nothing for the one left out', rollsOf(u, 'F27'), want);
    eq('ticks: the question says how many were left out', p.log.confirms[0].split('\n')[3], '5 brothers carry demerits in, everyone else starts at 0. You left out 1 person, who carries nothing.');
    eq('ticks: the log counts them, with no name', p.db.read('changeLog/F27/' + Object.keys(p.db.read('changeLog/F27'))[0]).detail, 'Started Fall 2027 from Spring 2027: 5 roll-overs, 1 left out, dues charged, 1 balance carried, 4 statuses changed');
  });
}); });
at(AUG, function () { return page({ me: ADMIN, world: everybody() }).then(function (p) {
  return p.preview(F27_DAYS).then(function () {
    Object.keys(WAS).forEach(function (uid) { p.tick(uid, false); });
    eq('ticks: everybody off', p.text('nt-lead'), 'No brother would carry service and PD shortfall demerits into Fall 2027. 6 are left out and carry nothing.');
    return p.start();
  }).then(function () {
    eq('ticks: everybody off: no roll-over at all, and the question and the log say so', [rollsOf(p.startUpdate(), 'F27'), p.log.confirms[0].split('\n')[3], /: 0 roll-overs, 6 left out,/.test(p.db.read('changeLog/F27/' + Object.keys(p.db.read('changeLog/F27'))[0]).detail)],
      [{}, 'Everyone starts at 0 demerits. You left out 6 people, who carry nothing.', true]);
  });
}); });

// ── 10. The roll-over box not ticked: the preview, the question and the log all say nobody carries demerits in ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () {
    p.$('nt-rollover').checked = false; p.$('nt-rollover').fire('change');
    eq('roll-over box off: the preview says nobody carries, at once, and the ticks cannot be pressed',
      [p.text('nt-lead'), p.q('.nt-tick').map(function (b) { return b.disabled; })], ['The roll-over box is not ticked: nobody carries demerits into Spring 2027. 2 brothers fell short.', [true, true]]);
    return p.start();
  }).then(function () {
    var line = p.db.read('changeLog/S27'), said = line[Object.keys(line)[0]].detail;
    eq('roll-over box off: the question, the log and what is written', [p.log.confirms[0].split('\n')[3], said, keys(p.startUpdate(), 'rollover/')],
      ['The roll-over box is not ticked: nobody carries demerits in, everyone starts at 0.', 'Started Spring 2027 from Fall 2026: nobody carried demerits in (box not ticked), dues charged, 1 balance carried, 4 statuses changed', []]);
  });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () {
    p.$('nt-rollover').checked = false; p.$('nt-rollover').fire('change');
    p.$('nt-rollover').checked = true; p.$('nt-rollover').fire('change');
    eq('roll-over box on again: the ticks and the line are back', [/^2 brothers would carry/.test(p.text('nt-lead')), p.q('.nt-tick').map(function (b) { return b.disabled; })], [true, [false, false]]);
  });
}); });

// The live Fall 2026 record's label is only its code. A brother reads the carried balance on Stats.
t(function () { var w = world(); w.terms.F26.label = 'F26'; return page({ me: ADMIN, world: w }).then(function (p) {
  return p.preview().then(function () { return p.start(); }).then(function () {
    eq('the balance that moves over is named after the semester, not its code', p.db.read('ledger/S27/U8/balance_F26/item'), 'Fall 2026 balance');
  });
}); });

// ── 11. "Pledged Fall 2026: start at 0": for a new brother nobody marked. Admins only ──
t(function () { var w = quietWorld(); w.users.U5.pledgedIn = w.directory.U5.pledgedIn = 'S26'; return page({ me: ADMIN, world: w }).then(function (p) {
  return p.preview().then(function () {
    eq('pledged: not next to somebody marked with another semester (initiated late, a regular brother in this one); he still carries', [p.q('.nt-pledged').length, p.q('.nt-pledged[data-uid="U5"]').length, p.q('.nt-tick[data-uid="U5"]').length, (p.text('nt-carriers').match(/Marked as pledged in Spring 2026\./g) || []).length], [4, 0, 1, 1]);
  });
}); });
t(function () { return Promise.all([page({ me: ADMIN, world: quietWorld() }), page({ me: EXEC, world: quietWorld() })]).then(function (ps) {
  return Promise.all(ps.map(function (p) { return p.preview(); })).then(function () {
    var p = ps[0], b = p.q('.nt-pledged[data-uid="U5"]')[0];
    eq('pledged: an admin has the button in every row, exec without admin does not (only an admin may write accounts)', [p.q('.nt-pledged').length, ps[1].q('.nt-pledged').length, ps[1].q('.nt-tick').length], [5, 0, 5]);
    eq('pledged: its text, and a name for a screen reader', [b.textContent, b.getAttribute('aria-label')], ['Pledged Fall 2026: start at 0', 'Pledged Fall 2026: start at 0, Emery Gale']);
    p.tick('U8', false);
    b.fire('click');
    return flush().then(flush).then(function () {
      eq('pledged: asks, saves Pledged in for the closing semester, and nothing else about them changes',
        [p.log.confirms, p.db.read('users/U5/pledgedIn'), p.db.read('directory/U5/pledgedIn'), p.db.read('users/U5/status'), p.db.read('settings/currentTerm')],
        [['Did Emery Gale pledge in Fall 2026?\n\nThey then start Spring 2027 at 0 demerits, and Fall 2026 asks them for the pledge hours. This is saved now.'], 'F26', 'F26', 'active', 'F26']);
      eq('pledged: the preview is made again: they start at 0 and carry nothing, and the other tick is still off',
        [p.group('nt-zero'), p.group('nt-carriers').indexOf('Emery Gale'), p.q('.nt-tick').filter(function (x) { return !x.checked; }).length, p.hidden('btn-start-term')], [['Emery Gale', 'Jules Lark'], -1, 1, false]);
      return p.start();
    }).then(function () {
      eq('pledged: Start writes no roll-over for them, and Fall 2026 keeps them as a pledge', [p.db.read('rollover/S27/U5'), p.db.read('terms/F26/pnm')], [null, { U5: true, U6: true, U10: true }]);
    });
  });
}); });
t(function () { return page({ me: ADMIN, world: quietWorld(), confirm: function (m, db) { db.firebase.database().ref('settings/currentTerm').set('S27'); return true; } }).then(function (p) {
  return p.preview().then(function () { p.q('.nt-pledged[data-uid="U5"]')[0].fire('click'); return flush(); }).then(function () {
    eq('pledged, on a page left open while the semester was started elsewhere: nothing saved, and it says why', [p.db.read('users/U5/pledgedIn'), p.db.log.updates.length, /^Spring 2027 has started\./.test(p.text('nt-status'))], [null, 0, true]);
  });
}); });
t(function () { return page({ me: ADMIN, world: quietWorld(), confirm: false }).then(function (p) {
  return p.preview().then(function () { p.q('.nt-pledged[data-uid="U5"]')[0].fire('click'); return flush(); }).then(function () {
    eq('pledged: Cancel saves nothing', [p.db.log.updates.length, p.db.read('users/U5/pledgedIn')], [0, null]);
  });
}); });

// ── 12. Alumni who still have access ──
t(function () {
  var w = world();
  w.users.U3.positions = w.directory.U3.positions = { treasurer: true, scribe: true };   // graduates, still Treasurer and Scribe
  w.users.U4.role = 'admin';                                                            // Early Alumnus, made an admin by hand
  w.users.U1.positions = w.directory.U1.positions = { marshal: true };                  // leaves for co-op: not Alumni, not listed
  w.users.U7.positions = w.directory.U7.positions = { historian: true };                // Alumni already: no change at this Start
  return Promise.all([page({ me: ADMIN, world: w }), page({ me: EXEC, world: w }), page({ me: ADMIN, world: world() }), page({ me: ADMIN, world: w, denied: ['users'] })]).then(function (ps) {
    return Promise.all(ps.map(function (p) { return p.preview(); })).then(function () {
      var p = ps[0];
      eq('alumni with access: who becomes Alumni and keeps a position or is an admin, with what they hold',
        p.q('#nt-alumni li').map(function (li) { return li.children.map(function (e) { return e.textContent; }); }), [['Casey Dune', 'Treasurer, Scribe'], ['Drew Elm', 'Admin']]);
      eq('alumni with access: where to take it away', [p.q('#nt-alumni .step-hint')[0].textContent, p.q('#nt-alumni a')[0].getAttribute('href')], ['They keep it after Start until an admin takes it away on User Management.', 'admin']);
      eq('alumni with access: someone who may not read the accounts sees the positions', ps[1].group('nt-alumni'), ['Casey Dune']);
      eq('alumni with access: no group when there is nobody', ps[2].$('nt-alumni'), null);
      eq('alumni with access: the accounts cannot be read now: the preview is still made', [ps[3].group('nt-alumni'), ps[3].hidden('btn-start-term')], [['Casey Dune'], false]);
      return p.start();
    }).then(function () { eq('alumni with access: Start takes nothing away by itself', [ps[0].db.read('users/U3/positions'), ps[0].db.read('users/U3/status')], [{ treasurer: true, scribe: true }, 'alumnus']); });
  });
});

// ── 13. More in the list of what is still open ──
function openLines(p) { return p.q('#nt-open li').map(function (li) { return li.textContent; }); }
t(function () {
  var w = world();
  w.events = { F26: { a: { title: 'Chapter 15', date: '2026-12-13', type: 'chapter' }, b: { title: 'Chapter 14', date: '2026-12-06', type: 'chapter' }, c: { title: 'Chapter 13', date: '2026-11-22', type: 'chapter', recorded: true },
    d: { title: 'Toy drive', date: '2026-12-28', type: 'philanthropy' }, f: { title: 'Retreat', date: '2026-12-29', type: 'chapter' }, e: { title: 'No day yet', type: 'rush' } } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('still open: past events with no saved roll, by date and first in the list; today counts too; not one that is recorded, is still to come or has no day', [openLines(p)[0], p.q('#nt-open a')[0].getAttribute('href')],
        ['3 events have no saved roll (Attendance): Chapter 14 (Dec 6), Chapter 15 (Dec 13), Toy drive (Dec 28). After Start the roll can never be saved. Remove an event that did not take place.', 'attendance']);
    });
  });
});
var ASKED_NOBODY = 'The Spring 2027 update window was never opened, so nobody was asked about co-op, going abroad or graduating: open it in the Brother updates card above. After Start it is too late.';
[['never opened', function (w) { delete w.updateWindows; }, [], ASKED_NOBODY],
  ['opens later', function (w) { w.updateWindows.S27 = { opensAt: '2027-01-02', opensAtMs: Date.parse('2027-01-02T05:00:00.000Z') }; w.updates = {}; }, [], 'The Spring 2027 update window opens on Jan 2, 2027, so nobody has been asked yet.'],
  ['open, and nobody has answered', function (w) { w.updates = {}; }, [], 'Nobody has answered the Spring 2027 update.'],
  ['open, and some have answered', function () {}, [], undefined],
  ['cannot be read (the card above says so)', function (w) { delete w.updateWindows; }, ['updateWindows'], undefined]
].forEach(function (c) {
  t(function () { var w = world(); c[1](w); return page({ me: ADMIN, world: w, denied: c[2] }).then(function (p) {
    return p.preview().then(function () { eq('still open: the update window: ' + c[0], openLines(p).filter(function (x) { return / update( window|\.)/.test(x); })[0], c[3]); });
  }); });
});

// ── 14. The semester is the next one, never typed; the days start as a suggestion and wrong ones are refused by name ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  eq('next semester: its name and code are shown, and there is no box for either', [p.text('nt-next'), p.$('nt-id'), p.$('nt-label')], ['Spring 2027 (S27)', null, null]);
  eq('next semester: suggested days, and none for the dues: late fees would count from a guess', [p.$('nt-start').value, p.$('nt-end').value, p.$('nt-due').value], ['2027-01-11', '2027-05-07', '']);
  return p.preview({ due: '' }).then(function () {
    eq('no Dues due: the preview says that nobody is charged now, and who does it later', p.text('nt-duesline'), ' Dues due is empty, so no dues are charged at Start. The Treasurer can charge them later.');
    return p.start();
  }).then(function () { eq('no Dues due: Start charges nobody and stores no day', [/\nNo dues are charged\./.test(p.log.confirms[0]), duesPaths(p.startUpdate()), p.db.read('terms/S27/duesDueDate')], [true, [], null]); });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  eq('before January 1: no reminder on the page', p.hidden('sm-due'), true);
}); });
[['the year is wrong', { start: '2026-01-12' }, 'Starts: Jan 12, 2026 is not in Spring 2027. Pick a day from January to May 2027.'],
  ['the end before the start', { end: '2027-01-04' }, 'Ends: Jan 4, 2027 is not after the first day, Jan 11, 2027.'],
  ['the end in the next half year', { end: '2027-12-10' }, 'Ends: Dec 10, 2027 is too late for Spring 2027. Pick a day up to June 30, 2027.'],
  ['dues due last year', { due: '2026-02-01' }, 'Dues due: Feb 1, 2026 is not after today. Pick a later day, so that nobody owes late fees at once.'],
  ['dues due today', { due: '2026-12-28' }, 'Dues due: Dec 28, 2026 is not after today. Pick a later day, so that nobody owes late fees at once.'],
  ['dues due before the month it starts in', { due: '2026-12-30' }, 'Dues due: Dec 30, 2026 is before the month Spring 2027 starts in.'],
  ['dues due next year', { due: '2028-02-01' }, 'Dues due: Feb 1, 2028 is after the last day of Spring 2027, May 7, 2027.']
].forEach(function (c) {
  t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
    return p.preview().then(function () { return p.preview(c[1]); }).then(function () {
      eq('days, ' + c[0] + ': Preview names the day and why, and an earlier preview is gone', [p.text('nt-status'), p.$('nt-status').className, p.hidden('btn-start-term'), p.text('nt-preview')], [c[2], 'status-line error', true, '']);
    });
  }); });
  t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
    return p.preview().then(function () {   // the day changed between Preview and Start
      Object.keys(c[1]).forEach(function (k) { p.$('nt-' + k).value = c[1][k]; });
      return p.start();
    }).then(function () { eq('days, ' + c[0] + ': Start refuses the same, asks nothing and writes nothing', [p.text('nt-status'), p.log.confirms.length, p.db.log.updates.length], [c[2], 0, 0]); });
  }); });
});
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  p.$('nt-start').validity.badInput = true; p.$('nt-start').value = '';
  p.$('btn-preview-term').fire('click');
  return flush().then(function () { eq('days: one typed halfway is not taken for an empty one', p.text('nt-status'), 'Starts is not a whole date.'); });
}); });
at('2027-01-03T17:00:00.000Z', function () {
  var chair = { uid: 'SC1', name: 'Sky Scribe', email: 'sc1@example.com', role: 'brother', perms: { attendance: true } };
  return Promise.all([page({ me: ADMIN, world: world() }), page({ me: chair, world: world() })]).then(function (ps) {
    eq('from January 1 until it is started: the page says so, to those who may start it',
      [ps[0].text('sm-due'), ps[0].hidden('sm-due'), ps[1].hidden('sm-due'), ps[1].hidden('card-newterm')], ['Spring 2027 has not been started yet. Until it is, everything counts for Fall 2026.', false, true, true]);
  });
});
t(function () { var w = world(); return page({ me: ADMIN, world: w }).then(function (p) {
  p.db.firebase.database().ref('settings/currentTerm').set('S27'); p.db.firebase.database().ref('terms/S27').set({ label: 'Spring 2027', status: 'active' });
  return p.preview().then(function () { eq('Preview on a page left open after another Start: refused, no Start button', [p.text('nt-status'), p.hidden('btn-start-term')], ['Spring 2027 has already been started. Reload the page.', true]); });
}); });

// ── 15. Start never uses an old number: it reads and works everything out again ──
function between(change) { return function (m, db) { change(db.firebase.database()); return true; }; }
at(AUG, function () { return page({ me: ADMIN, world: everybody(), confirm: between(function (r) { r.ref('service/S27/S4/c/status').set('approved'); }) }).then(function (p) {
  return p.preview(F27_DAYS).then(function () { return p.start(); }).then(function () {
    eq('fresh numbers: hours approved after the preview: nothing written, Preview again', [p.db.log.updates.length, p.text('nt-status'), p.db.read('settings/currentTerm')], [0, 'What Start changes in Fall 2027 is different now from the preview, so nothing was started. Press Preview again.', 'S27']);
    return p.preview(F27_DAYS);
  }).then(function () { eq('fresh numbers: the new preview has the new points, and nobody is waiting for service hours', p.carrier('Nia Koa'), 'Nia Koa | +2 | 12 h | 4 internal, 8 external | 3 h PD, 2 h waiting'); });
}); });
at(AUG, function () { return page({ me: ADMIN, world: everybody(), confirm: between(function (r) { r.ref('service/S27/S5/x').set(hoursRow(1, 'external', 'pending')); }) }).then(function (p) {
  return p.preview(F27_DAYS).then(function () { return p.start(); }).then(function () {
    eq('fresh numbers: an entry only sent after the preview changes no points, so Start goes ahead', [p.db.log.updates.length, rollsOf(p.startUpdate(), 'F27')], [1, WAS]);
  });
}); });
at(AUG, function () { return page({ me: ADMIN, world: everybody(), confirm: between(function (r) { r.ref('directory/S5/pledgedIn').set('S27'); }) }).then(function (p) {
  return p.preview(F27_DAYS).then(function () { return p.start(); }).then(function () { eq('fresh numbers: somebody marked as pledged in Spring 2027 after the preview: nothing written', p.db.log.updates.length, 0); });
}); });
t(function () { return page({ me: ADMIN, world: world(), confirm: between(function (r) { r.ref('settings/policy/dues/amount').set(275); }) }).then(function (p) {
  return p.preview().then(function () { return p.start(); }).then(function () {
    eq('fresh numbers: the dues amount changed in Chapter Settings after the preview: nothing written', [p.db.log.updates.length, p.text('nt-status')], [0, STALE_PREVIEW]);
    return p.preview();
  }).then(function () { eq('fresh numbers: the new preview shows the new amount', /dues of \$275,/.test(p.text('nt-duesline')), true); });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () { p.$('btn-draft-add').fire('click'); return p.start(); }).then(function () {
    eq('fresh numbers: working on the event list after the preview changes nothing: Start goes ahead', [p.db.log.updates.length, p.text('nt-status')], [1, 'Started Spring 2027. 4 statuses changed. Now schedule its events.']);
  });
}); });
t(function () {
  var refuse = false;
  return page({ me: ADMIN, world: world(), denied: function (q) { return refuse && q === 'service/F26'; }, confirm: function () { refuse = true; return true; } }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('fresh numbers: the service hours cannot be read at Start: nothing written (nobody carries a total worked out without them)', [p.db.log.updates.length, p.db.read('settings/currentTerm'), p.$('nt-status').className], [0, 'F26', 'status-line error']);
    });
  });
});
t(function () { return page({ me: ADMIN, world: world(), hold: ['terms'] }).then(function (p) {
  p.db.release();
  return flush().then(function () { return p.preview(); }).then(function () {
    eq('while Preview reads: both buttons are locked', [p.$('btn-preview-term').disabled, p.$('btn-start-term').disabled, p.text('nt-status')], [true, true, 'Computing…']);
    p.db.release(); return flush();
  }).then(function () {
    eq('Preview is in: unlocked', [p.$('btn-preview-term').disabled, p.$('btn-start-term').disabled, p.q('.nt-tick')[0].disabled], [false, false, false]);
    return p.start();
  }).then(function () {
    eq('while Start reads again: everything on the card is locked', [p.$('btn-preview-term').disabled, p.$('btn-start-term').disabled, p.q('.nt-tick')[0].disabled, p.q('.nt-pledged')[0].disabled, p.text('nt-status')], [true, true, true, true, 'Starting Spring 2027…']);
    p.$('btn-start-term').disabled = false; p.$('btn-start-term').fire('click');   // pressed again anyway
    p.db.release(); return flush();
  }).then(function () { p.db.release(); return flush(); }).then(function () {
    eq('Start pressed twice: asked once, written once, and still locked until the page reloads', [p.log.confirms.length, p.db.log.updates.length, p.$('btn-preview-term').disabled], [1, 1, true]);
  });
}); });

function doc(p) { return p.$('page-body').ownerDocument; }
// ── 16. "Change the dates" of the current semester: admin, settings or finance (the terms rule) ──
var FINANCE_ONLY = { uid: 'TR2', name: 'Teo Ledger', email: 'tr2@example.com', role: 'brother', perms: { finance: true, attendance: true } };
var ROLL_ONLY = { uid: 'SC1', name: 'Sky Scribe', email: 'sc1@example.com', role: 'brother', perms: { attendance: true } };
t(function () { return Promise.all([ADMIN, SETTINGS_ONLY, FINANCE_ONLY, ROLL_ONLY].map(function (me) { return page({ me: me, world: world() }); })).then(function (ps) {
  eq('dates: the button for those the rules let write a semester, not for who only takes attendance', ps.map(function (p) { return p.hidden('btn-dates'); }), [false, false, false, true]);
  var p = ps[0];
  p.$('btn-dates').fire('click');
  eq('dates: the keyboard goes on in the form, and back to the button after Cancel', [doc(p).activeElement === p.$('sd-start'), p.$('btn-dates-cancel').fire('click'), doc(p).activeElement === p.$('btn-dates')], [true, undefined, true]);
  eq('dates and Start: a screen reader hears how it went', ['sd-status', 'nt-status'].map(function (id) { return p.$(id).getAttribute('role'); }), ['status', 'status']);
  p.$('btn-dates').fire('click');
  eq('dates: the form opens with the days it has', [p.hidden('sm-dates'), p.hidden('btn-dates'), p.$('sd-start').value, p.$('sd-end').value], [false, true, '2026-08-20', '2026-12-12']);
  function save(start, end) { p.$('sd-start').value = start; p.$('sd-end').value = end; p.$('btn-dates-save').fire('click'); return flush(); }
  return save('2025-08-20', '2026-12-12').then(function () {
    eq('dates: the same checks', [p.text('sd-status'), p.log.confirms.length], ['Starts: Aug 20, 2025 is not in Fall 2026. Pick a day from August to December 2026.', 0]);
    return save('2026-08-20', '2026-12-12');
  }).then(function () { eq('dates: no change asks and writes nothing', [p.text('sd-status'), p.log.confirms.length, p.db.log.updates.length], ['These are the dates it has already.', 0, 0]); return save('2026-08-25', '2026-12-18'); }).then(function () {
    eq('dates: the question says what it does to hours', p.log.confirms, ['Set Fall 2026 to Aug 25, 2026 to Dec 18, 2026?\n\nHours dated before Aug 25, 2026 are then refused.']);
    eq('dates: only the two days are written, nothing else of the semester', [p.db.log.updates, p.db.read('terms/F26')], [[{ 'terms/F26/startDate': '2026-08-25', 'terms/F26/endDate': '2026-12-18' }], { label: 'Fall 2026', status: 'active', startDate: '2026-08-25', endDate: '2026-12-18' }]);
    var l = p.db.read('changeLog/F26'), row = l[Object.keys(l)[0]];
    eq('dates: a line in the change log, old and new', [row.type, row.detail, row.byName], ['term', 'Changed the dates of Fall 2026: starts Aug 25, 2026 (was Aug 20, 2026), ends Dec 18, 2026 (was Dec 12, 2026)', 'Jordan Admin']);
    eq('dates: the form closes and the line above has the new days', [p.text('sd-status'), p.hidden('sm-dates'), p.hidden('btn-dates'), /^From Aug 25 to Dec 18 · /.test(p.text('sm-summary'))], ['Saved.', true, false, true]);
    eq('dates: and the keyboard is at the button again', doc(p).activeElement === p.$('btn-dates'), true);
    p.db.firebase.database().ref('settings/currentTerm').set('S27');
    p.$('btn-dates').fire('click');
    return save('2026-08-26', '2026-12-18');
  }).then(function () { eq('dates, on a page left open after Start: nothing written', [p.db.log.updates.length, /^Spring 2027 has started\./.test(p.text('sd-status')), p.db.read('terms/F26/startDate')], [1, true, '2026-08-25']); });
}); });

// ── 17. Weeks with no meeting: a day that cannot be read is named, and nothing is added ──
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  function fill(skip) { p.$('wk-first').value = '2027-03-01'; p.$('wk-last').value = '2027-03-29'; p.$('wk-day').value = '1'; p.$('wk-skip').value = skip; p.$('btn-wk-fill').fire('click'); return p.q('#draft-tbody tr').filter(function (r) { return r.querySelector('input'); }).length; }
  eq('skipped weeks: the example is a day of this semester', p.$('wk-skip').getAttribute('placeholder'), 'e.g. 2026-11-29');
  eq('skipped weeks: one that cannot be read is named and nothing is added', [fill('2027-03-08, March 15, 2027-02-30'), p.text('draft-status')],
    [0, 'Weeks with no meeting: "March 15", "2027-02-30" cannot be read as a date. Type it like 2027-03-01. Nothing was added.']);
  eq('skipped weeks: a day of a week off that is no meeting day is named: it would skip nothing', [fill('2027-03-08, 2027-03-16, 2027-04-05'), p.text('draft-status')],
    [0, 'Weeks with no meeting: there is no meeting on Mar 16, 2027 or Apr 5, 2027. Type the day the meeting would be. Nothing was added.']);
  eq('skipped weeks: both ways of writing a day are taken', fill('2027-03-08, 3/15/2027'), 3);
}); });

t(function () { return page({ me: ADMIN, world: world(), confirm: true }).then(function (p) {
  p.$('wk-first').value = '2026-12-29'; p.$('wk-last').value = '2026-12-29'; p.$('wk-day').value = '2'; p.$('btn-wk-fill').fire('click');
  p.db.firebase.database().ref('settings/currentTerm').set('S27');
  p.$('btn-draft-create').fire('click');
  return flush().then(function () { eq('creating events on a page left open after Start: nothing lands in the closed semester, and it says why', [p.db.log.updates.length, p.db.read('events/F26'), /^Spring 2027 has started\./.test(p.text('draft-status'))], [0, null, true]); });
}); });
t(function () {
  var refuse = false;
  return page({ me: ADMIN, world: world(), denied: function (q) { return refuse && q === 'users'; }, confirm: function () { refuse = true; return true; } }).then(function (p) {
    return p.preview().then(function () { return p.start(); }).then(function () {
      eq('the accounts cannot be read at Start while statuses change: nothing written, and it says so', [p.db.log.updates.length, p.text('nt-status')], [0, 'The accounts could not be read, so nothing was started. Try again.']);
    });
  });
});

// ── 18. Five semesters in a row through the page: the name, code and days fill themselves in, and whoever pledged in the
// closing semester starts the next one at 0, however few hours they have ──
t(function () {
  var w = world(), chainNames = [['S27', 'Spring 2027', '2026-12-28'], ['F27', 'Fall 2027', '2027-08-05'], ['S28', 'Spring 2028', '2028-01-04'], ['F28', 'Fall 2028', '2028-08-02']];
  var days = { S27: ['2027-01-11', '2027-05-07', ''], F27: ['2027-08-16', '2027-12-10', ''], S28: ['2028-01-10', '2028-05-05', ''], F28: ['2028-08-21', '2028-12-08', ''] };
  w.memberProfiles = {}; w.earlyAlum = {}; w.updateWindows = {}; w.updates = {};
  return chainNames.reduce(function (c, s, i) {
    return c.then(function () {
      clock = s[2] + 'T17:00:00.000Z';
      return page({ me: ADMIN, world: w }).then(function (p) {
        eq('in a row, ' + s[1] + ': the name, the code and the days', [p.text('nt-next'), p.$('nt-start').value, p.$('nt-end').value, p.$('nt-due').value], [s[1] + ' (' + s[0] + ')'].concat(days[s[0]]));
        p.$('btn-preview-term').fire('click');
        return flush().then(function () { return p.start(); }).then(function () {
          var news = p.group('nt-zero'), u = p.startUpdate() || {}, dir = p.db.read('directory'), old = i ? chainNames[i - 1][0] : 'F26';
          var pledged = Object.keys(dir).filter(function (uid) { return dir[uid].pledgedIn === old; });
          eq('in a row, ' + s[1] + ': started with its own name; the brothers who pledged in the closing semester are named and carry nothing; the others do',
            [p.db.read('settings/currentTerm'), p.db.read('terms/' + s[0] + '/label'), news, pledged.filter(function (uid) { return u['rollover/' + s[0] + '/' + uid]; }), keys(u, 'rollover/').length > 0], [s[0], s[1], pledged.map(function (uid) { return dir[uid].name; }).sort(), [], true]);
          w = p.db.read('');
          // The next semester's pledge is initiated in it, with no hours at all.
          var uid = 'NB' + i;
          w.directory[uid] = person('Newt Pledge ' + (i + 1), String(700 + i), 'active', { pledgedIn: s[0] });
          w.users[uid] = { name: 'Newt Pledge ' + (i + 1), rollNumber: String(700 + i), status: 'active', role: 'brother', email: uid.toLowerCase() + '@example.com', pledgedIn: s[0] };
        });
      });
    });
  }, Promise.resolve()).then(function () { clock = NOW; });
});

// ── 19. Still Co-op or Abroad after Start with no update sent: nobody can know whether they are back ──
function away() {
  var w = world();
  [['U11', 'Kim Moss', 'coop'], ['U12', 'Lou Nash', 'abroad'], ['U13', 'Max Orr', 'coop'], ['U14', 'Noa Pell', 'abroad']].forEach(function (x) { w.directory[x[0]] = person(x[1], '5' + x[0].slice(1), x[2]); w.users[x[0]] = { name: x[1], status: x[2], role: 'brother' }; });
  w.updates.S27.U13 = { status: 'coop', submittedAt: SENT }; w.updates.S27.U14 = { status: 'active', submittedAt: SENT };
  return w;
}
t(function () { return Promise.all([page({ me: ADMIN, world: away() }), page({ me: ADMIN, world: world() }), page({ me: ADMIN, world: away(), denied: ['updates'] })]).then(function (ps) {
  return Promise.all(ps.map(function (p) { return p.preview(); })).then(function () {
    var p = ps[0], box = p.$('nt-away');
    eq('still away: who sent no update is named; not who said they stay, nor who comes back', [box.querySelector('h3').textContent, p.group('nt-away')], ['Still Co-op or Abroad: no update sent 2', ['Kim Moss', 'Lou Nash']]);
    eq('still away: what to do, with the page to do it on', [box.querySelector('.step-hint').textContent, box.querySelector('a').getAttribute('href')],
      ['Start leaves them as they are. Is somebody back? Fill in their update on Brother updates (the update window has to be open), then press Preview again.', '/portal/brother-updates']);
    eq('still away: no group when there is nobody, or when the updates cannot be read', [ps[1].$('nt-away'), ps[2].$('nt-away')], [null, null]);
    return p.start();
  }).then(function () { eq('still away: Start leaves them as they are, without dues', [ps[0].db.read('users/U11/status'), ps[0].db.read('users/U12/status'), ps[0].db.read('ledger/S27/U11')], ['coop', 'abroad', null]); });
}); });

// ── 20. A sign-up approved just before Start had no way to send hours: said in their row ──
t(function () {
  var w = quietWorld(); w.statusHistory.U8 = { a: { from: 'pending', to: 'active', at: '2026-12-20T15:00:00.000Z' } };
  w.settings.sheetPolicy = { term: 'F26', policy: { service: { eventsRequired: 3 } } };   // Fall 2026 asked for 3 service events, and closes with its own numbers
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('approved lately: the row says so; the tick stays on, since it is for the officer to decide', [p.carrier('Harper Jun'), p.q('.nt-tick[data-uid="U8"]')[0].checked],
        ['Harper Jun | +18 | 0 h | 0 events | Their sign-up was approved Dec 20, so they could not send hours here before: you decide.', true]);
      eq('approved lately: nobody else has that line', p.q('#nt-carriers .stack-row-note').filter(function (e) { return /sign-up/.test(e.textContent); }).length, 1);
      return p.start();
    }).then(function () {
      eq('Fall 2026 closes with its own numbers: its 3 service events stay with it and count in what is carried', [p.db.read('terms/F26/policy/policy/service/eventsRequired'), p.db.read('rollover/S27/U8/points'), p.db.read('rollover/S27/U8/note')], [3, 18, 'Service shortfall: 0h / 0 events in Fall 2026']);
    });
  });
});

// ── 21. An event typed while Create saves is not lost, and a row on its way cannot be changed ──
t(function () { return page({ me: ADMIN, world: world(), hold: ['settings/currentTerm'] }).then(function (p) {
  function add(title, date) { p.$('btn-draft-add').fire('click'); var r = p.q('#draft-tbody tr'), tr = r[r.length - 1]; tr.querySelector('.d-title').value = title; tr.querySelector('.d-title').fire('input'); tr.querySelector('.d-date').value = date; tr.querySelector('.d-date').fire('change'); }
  function titles() { return p.q('#draft-tbody .d-title').map(function (i) { return [i.value, i.disabled]; }); }
  p.db.release();
  return flush().then(function () {
    add('Rush 1', '2027-01-20'); p.$('btn-draft-create').fire('click');
    add('Rush 2', '2027-01-27');
    eq('while Create saves: the row on its way is locked, a new one is not, and the list cannot be cleared', [titles(), p.$('btn-draft-create').disabled, p.$('btn-draft-clear').disabled, p.q('#draft-tbody .d-del').map(function (b) { return b.disabled; })], [[['Rush 1', true], ['Rush 2', false]], true, true, [true, false]]);
    p.db.release(); return flush();
  }).then(function () {
    eq('Create is done: one event, and the row typed meanwhile is still there', [p.text('draft-status'), Object.keys(p.db.read('events/F26')), titles(), p.$('btn-draft-create').disabled], ['Created 1 event.', ['rush_1'], [['Rush 2', false]], false]);
    var l = p.db.read('changeLog/F26'); eq('... and the log counts it', l[Object.keys(l)[0]].detail, 'Scheduled 1 event from Semester Setup');
  });
}); });
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  p.$('wk-first').value = p.$('wk-last').value = '2027-03-01'; p.$('wk-day').value = '1'; p.$('btn-wk-fill').fire('click');
  eq('one weekly meeting is one meeting', p.text('draft-status'), 'Added 1 meeting to the list. Look it over, then press Save.');
}); });

// ── 22. A save the rules refuse is said, and can be tried again ──
t(function () { var refuse = ['users/U5']; return page({ me: ADMIN, world: quietWorld(), refuse: refuse }).then(function (p) {
  function press() { p.q('.nt-pledged[data-uid="U5"]')[0].fire('click'); return flush().then(flush); }
  return p.preview().then(press).then(function () {
    eq('start at 0, refused: said, nothing saved, and the button works again', [/PERMISSION_DENIED/.test(p.text('nt-status')), p.db.read('users/U5/pledgedIn'), p.q('.nt-pledged[data-uid="U5"]')[0].disabled, p.$('btn-start-term').disabled], [true, null, false, false]);
    refuse.length = 0; return press();
  }).then(function () { eq('start at 0, pressed again: saved', p.db.read('users/U5/pledgedIn'), 'F26'); });
}); });
t(function () { var refuse = ['terms/F26', 'events/F26']; return page({ me: ADMIN, world: world(), refuse: refuse }).then(function (p) {
  function dates() { p.$('btn-dates-save').fire('click'); return flush(); }
  function create() { p.$('btn-draft-create').fire('click'); return flush(); }
  p.$('btn-dates').fire('click'); p.$('sd-end').value = '2026-12-18';
  p.$('wk-first').value = p.$('wk-last').value = '2027-03-01'; p.$('wk-day').value = '1'; p.$('btn-wk-fill').fire('click');
  return dates().then(create).then(function () {
    eq('Save the dates, refused: said, the form stays with what was typed', [/PERMISSION_DENIED/.test(p.text('sd-status')), p.hidden('sm-dates'), p.$('sd-end').value, p.$('btn-dates-save').disabled], [true, false, '2026-12-18', false]);
    eq('Save, refused: said, and the list stays and can be changed', [/PERMISSION_DENIED/.test(p.text('draft-status')), p.q('#draft-tbody .d-edit').map(function (i) { return i.disabled; }), p.$('btn-draft-create').disabled], [true, [false], false]);
    refuse.length = 0; return dates().then(create);
  }).then(function () { eq('both pressed again: saved', [p.text('sd-status'), p.db.read('terms/F26/endDate'), p.text('draft-status')], ['Saved.', '2026-12-18', 'Created 1 event.']); });
}); });

// ── 23. A name comes from a person and a title from a form: both are text, never a piece of the page ──
t(function () {
  var w = quietWorld(), bad = '<img src=x onerror=alert(1)>';
  ['U5', 'U10', 'U6'].forEach(function (uid) { w.directory[uid].name = bad + uid; });
  w.directory.U11 = person(bad + 'U11', '511', 'coop');
  w.events = { F26: { a: { title: bad, date: '2026-12-06', type: 'chapter' } } };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('HTML in a name or a title stays text: in every list of the preview, the calendar and the list to create', [p.q('#nt-preview img').length, p.group('nt-carriers').indexOf(bad + 'U5') !== -1, p.group('nt-zero'), p.group('nt-pledges'), p.group('nt-away'), openLines(p)[0].indexOf(bad) !== -1, p.q('#ev-tbody img').length, p.q('#ev-tbody strong')[0].textContent],
        [0, true, [bad + 'U10'], [bad + 'U6'], [bad + 'U11', 'Blake Fenn'], true, 0, bad]);
      p.$('btn-draft-add').fire('click'); var i = p.q('#draft-tbody .d-title')[0]; i.value = '"' + bad; i.fire('input'); p.$('btn-draft-add').fire('click');
      eq('... also when the list to create is drawn again', [p.q('#draft-tbody img').length, p.q('#draft-tbody .d-title')[0].getAttribute('value')], [0, '"' + bad]);
    });
  });
});

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
