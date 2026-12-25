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
 *   - userWrites gives the same users, directory and statusHistory paths saveUser writes.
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
var CORE = src('portal/js/ops-core.js'), OPSDB = src('portal/js/ops-db.js'), MEMBERS = src('portal/js/members-db.js'), SEM_JS = src('portal/js/semester.js');
var pass = 0, fail = 0;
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
      set: function (v) { write(p, v); return Promise.resolve(); }
    };
  }
  return { firebase: { database: function () { return { ref: ref }; } }, read: read, log: log,
    release: function () { held.splice(0).forEach(function (go) { go(); }); } };
}


/**
 * Loads Semester Setup for real. opts.me (the signed-in profile), opts.world (the database), opts.denied (paths whose
 * read the rules refuse, or a function (path, log)), opts.confirm (the answer to every confirm, or a function
 * (message, db) that answers it and may change the database while it is open). Resolves once the page has loaded.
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
  var db = makeDb(opts.world, opts.denied, undefined, opts.hold);
  var log = { confirms: [], alerts: [], timers: 0 };
  var me = opts.me;
  var ctx = {
    console: { log: function () {}, error: function () {}, warn: function () {} }, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String,
    Number: Number, RegExp: RegExp, Math: Math, Date: Date, Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt,
    encodeURIComponent: encodeURIComponent, document: doc, firebase: db.firebase,
    confirm: function (m) { log.confirms.push(m); return typeof opts.confirm === 'function' ? opts.confirm(m, db) : opts.confirm !== false; },
    alert: function (m) { log.alerts.push(m); },
    setTimeout: function () { log.timers++; return 0; },   // the reload after Start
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
  vm.runInContext(SEM_JS, ctx, { filename: 'portal/js/semester.js' });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, db: db, log: log, C: ctx.OpsCore, P: ctx.PortalOps,
    text: function (id) { return $(id) ? $(id).textContent : null; },
    hidden: function (id) { return $(id).classList.contains('hidden'); },
    q: function (sel) { return queryAll(rootEl, sel); },
    /** Fills the new term's boxes (S27, starting Jan 11, dues due Feb 1 unless given) and presses Preview. */
    preview: function (o) {
      o = o || {};
      $('nt-id').value = 'S27'; $('nt-label').value = 'Spring 2027'; $('nt-start').value = '2027-01-11'; $('nt-end').value = '2027-05-07';
      $('nt-due').value = o.due === undefined ? '2027-02-01' : o.due;
      if (o.dues === false) { $('nt-dues').checked = false; }
      $('btn-preview-term').fire('click');
      return flush();
    },
    start: function () { $('btn-start-term').fire('click'); return flush(); },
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
var ROWS = ['Avery Quill -> Co-op | Now Active | His update Dec 10', 'Blake Fenn -> Active | Now Co-op | His update Dec 10',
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
      [/^4 statuses change at the start of Spring 2027, .* Start changes them and logs each in his status history\. A graduation comes from the graduation term on his profile: to keep his status, fill in his update on the Brother updates page before Start\.$/.test(p.text('nt-st-line')),
        p.q('#nt-st-line a').map(function (a) { return a.getAttribute('href'); })], [true, ['/portal/brother-updates']]);
    eq('admin preview: dues go by the new statuses (not to Co-op, a graduate, an Early Alumnus or a pledge)',
      p.text('nt-duesline').trim(), '4 brothers would be charged dues of $250, going by the S27 statuses.');
    return p.start();
  }).then(function () {
    var u0 = p.startUpdate(), u = u0 || {}, c = p.log.confirms[p.log.confirms.length - 1];
    eq('admin Start: the confirm names the status changes', / It also changes 4 statuses as the preview lists\./.test(c), true);
    eq('admin Start: ONE update, success', [p.db.log.updates.length, !!u0, /^Started S27\. 4 statuses changed\. Now schedule its events\.$/.test(p.text('nt-status')), p.$('nt-status').className], [1, true, true, 'status-line success']);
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
    eq('admin Start: the change log counts the statuses', /, 4 statuses changed$/.test(line), true);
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
function rollNames(p) { return p.q('#nt-preview .vg-names').map(function (e) { return e.textContent.replace(/ \(.*$/, ''); }).sort(); }
t(function () { return page({ me: ADMIN, world: world() }).then(function (p) {
  return p.preview().then(function () {
    eq('roll-overs: the preview lists the brothers active in F26 whose S27 status takes one (not Blake back from Co-op, Avery going Co-op, Casey graduated, Drew or Indigo approved Early Alumni, or Jules on pledge rules in F26)',
      [rollNames(p), /^2 brothers would carry service shortfall demerits into S27/.test(p.text('nt-lead'))], [['Emery Gale', 'Harper Jun'], true]);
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
        [p.rows().indexOf('Kit Moor -> Active | Now Abroad | His update Dec 10') !== -1, rollNames(p)], [true, ['Emery Gale', 'Harper Jun']]);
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
      eq('minutes in draft: how many, or whom to ask, and the preview is there either way', ps.map(function (p) { return [/till open in F26/.test(p.text('nt-open')), (/\d* drafts? of chapter minutes|ask the Scribe/.exec(p.text('nt-open')) || [''])[0]]; }), [[true, '2 drafts of chapter minutes'], [true, 'ask the Scribe'], [true, '']]);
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
      [/would carry service shortfall demerits into S27/.test(p.text('nt-lead')), /1 PD entry waiting/.test(p.text('nt-open'))], [true, true]);
    return p.start();
  }).then(function () { eq('PD hours: the note then speaks of service only', /PD/.test(p.db.read('rollover/S27/U8').note), false); });
}); });
t(function () { return Promise.all([page({ me: ADMIN, world: pdWorld(0) }), page({ me: ADMIN, world: pdWorld(2) })]).then(function (ps) {
  return ps[0].preview().then(function () { return ps[0].start(); }).then(function () { return ps[1].preview(); }).then(function () {
    eq('PD hours: with a number, the preview says service and PD', /would carry service and PD shortfall demerits into S27/.test(ps[1].text('nt-lead')), true);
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
        [p.db.log.updates.length, p.text('nt-status'), p.db.read('rollover/S27/U8')], [0, 'What Start changes in S27 is different now from the preview, so nothing was started. Press Preview again.', null]);
    });
  });
});

// ── 1c. The hints: a starter without finance is sent to an admin; how to keep a graduate depends on the window ──
var SETTINGS_ONLY = { uid: 'TC1', name: 'Tatum Chair', email: 'tc1@example.com', role: 'brother', perms: { settings: true, members: true } };
t(function () { return page({ me: SETTINGS_ONLY, world: world() }).then(function (p) {
  eq('no finance: the hint asks an admin to start, not the Treasurer', [p.hidden('nt-finance-hint'), p.text('nt-finance-hint')],
    [false, 'Unpaid balances stay in F26 and are not carried. If anyone owes, ask an admin to start the semester. The Treasurer can charge dues after you start.']);
}); });
var GRAD_OPEN = 'A graduation comes from the graduation term on his profile: to keep his status, fill in his update on the Brother updates page before Start.';
var GRAD_CLOSED = 'A graduation comes from the graduation term on his profile. The Spring 2027 update window is not open, so his update cannot be filled in for him yet. To keep his status, open the Spring 2027 update window on this page first (the Brother updates card above), then fill in his update with the new graduation term on the Brother updates page before Start, or set him back on User Management after Start.';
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
      [1, true, 'Started S27. Now schedule its events.', [], [], [], []]);
    eq('exec, no status changes: dues to everyone whose status pays, never the approved Early Alumnus (U9)',
      duesPaths(u), ['ledger/S27/U1/dues_S27', 'ledger/S27/U10/dues_S27', 'ledger/S27/U3/dues_S27', 'ledger/S27/U4/dues_S27', 'ledger/S27/U5/dues_S27', 'ledger/S27/U8/dues_S27']);
  });
}); });

t(function () {
  var w = quietWorld(); w.updates.S27.U1 = { status: 'coop', statusAt: SENT, submittedAt: SENT };
  return page({ me: ADMIN, world: w }).then(function (p) {
    return p.preview().then(function () {
      eq('one change: the lead speaks of it alone', p.text('nt-st-line'), '1 status changes at the start of Spring 2027, from the brothers\' updates, Early Alumnus approvals and graduations. Start changes it and logs it in his status history.');
    });
  });
});

// ── 3. A part that cannot be read: Start is held for everyone, admin included. A Start that cannot read the statuses
// would apply no graduation (listed nowhere afterwards) and charge no dues, and the Treasurer's Charge dues would then
// go by the stored statuses, so nothing is started until they can be read. ──
function blind(cause) { return 'The Spring 2027 status changes cannot be read, so Start is held: without them it cannot tell who graduates or who pays dues. ' + cause + ' Press Preview again once that is fixed.'; }
var BLIND_RULES = blind('The database rules for brother updates may not be published yet, or the read failed.');
var BLIND_ACCESS = blind('Your account does not have Member records access (only an admin can give it), or the database rules for brother updates are not published yet.');
var BLIND_DUES = ' Dues go by the S27 statuses, which cannot be read, so who pays them is not known yet.';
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
      [p.text('nt-st-line'), p.rows(), p.text('nt-duesline').trim()], ['No status changes at the start of Spring 2027.', [], '7 brothers would be charged dues of $250.']);
  });
}); });

// ── 4. Start reads the statuses again and never changes what the officer was not shown: when the changes or the dues
// differ from the preview it stops (nothing written) and asks for a new Preview, which then shows the fresh list ──
var STALE_PREVIEW = 'What Start changes in S27 is different now from the preview, so nothing was started. Press Preview again.';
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
        p.rows(), ['Avery Quill -> Co-op | Now Active | His update Dec 10', 'Casey Dune -> Alumni | Now Active | Graduation passed',
          'Drew Elm -> Alumni | Now Active | Early Alumnus approved Dec 12', 'Harper Jun -> Abroad | Now Active | His update ' + p.C.shortDate(new Date().toISOString())]);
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
        [['Harper Jun -> Alumni | Now Active | His update Dec 10'], 1,
          'His profile says he graduates in Spring 2029. Leaving before graduation is an Early Alumnus vote with its fee: check with him before Start.']);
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
        [0, 'The S27 status changes could not be read again, so nothing was started. Try again.', 'status-line error', false, 'F26']);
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
    [p.text('bu-term'), p.$('bu-opens').value, p.text('btn-open-window')], ['F98', '2098-08-01', 'Open the window']);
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

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
