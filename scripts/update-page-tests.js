#!/usr/bin/env node
/**
 * The semester update page (portal/update.html + portal/js/update.js), run for real in node on a small tree DOM built
 * from update.html, with the real ops-core.js and stubbed PortalAuth, PortalMembers, PortalPhotos and Firebase.
 * Checks:
 *   - the page's own checks before Send (a brother must choose a status; co-op and abroad need every away detail; a
 *     half-typed date is named; Graduating never sends an Early Alumnus request);
 *   - each of those messages shows right by the field it names (above the box, or above the status choices), tied to
 *     it with aria-describedby, and is scrolled into view, not only in the line under Send far below; it goes away
 *     when he changes that field;
 *   - photo messages show right under the photo, where he picked it;
 *   - errors from the data layer (he tapped Send, nothing moved) stay in the line under Send;
 *   - the page loads strictly (a read that fails shows that it cannot load, never a blank form), sends only the boxes
 *     changed since it loaded, the update only when it changed or none is stored,
 *     and passes what it loaded of his update, so a newer save is never undone; a stale update is said, not let through;
 *   - the resume card (a stub here, the real one is in resume-card-tests.js) is mounted for the right person, also when no
 *     update is open, and is no part of Send; Send does not leave the page while the card is saving or after something went wrong in it;
 *   - a Go to voting link sits at the top, whether or not the form loads.
 * Every name is invented. Never touches the live database.
 * Usage: node scripts/update-page-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(root, 'portal/update.html'), 'utf8');
var CORE = fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8');
var PAGE = fs.readFileSync(path.join(root, 'portal/js/update.js'), 'utf8');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

// ── A small tree DOM: elements and text, ids, classes, attributes, events that bubble, simple selectors ──
var VOID = { input: 1, img: 1, br: 1, meta: 1, link: 1, hr: 1 };

function Text(t) { this.nodeType = 3; this.data = t; this.parentNode = null; }

function El(doc, tag, attrs) {
  this.ownerDocument = doc; this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs || {};
  this.childNodes = []; this.parentNode = null; this.listeners = {};
  this.value = this.attrs.value || ''; this.checked = 'checked' in this.attrs; this.disabled = 'disabled' in this.attrs;
  this.validity = { badInput: false }; this.files = null; this.scrolls = [];
}
El.prototype = {
  get id() { return this.attrs.id || ''; }, set id(v) { this.attrs.id = String(v); },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get type() { return (this.attrs.type || (this.tagName === 'INPUT' ? 'text' : '')).toLowerCase(); },
  get name() { return this.attrs.name || ''; },
  get src() { return this.attrs.src || ''; }, set src(v) { this.attrs.src = String(v); },
  get href() { return this.attrs.href || ''; }, set href(v) { this.attrs.href = String(v); },
  get textContent() { return this.childNodes.map(function (n) { return n.nodeType === 3 ? n.data : n.textContent; }).join(''); },
  set textContent(v) { this.childNodes.forEach(function (n) { n.parentNode = null; }); this.childNodes = []; if (v !== '' && v != null) this.appendChild(new Text(String(v))); },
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
  hasAttribute: function (a) { return Object.prototype.hasOwnProperty.call(this.attrs, a); },
  appendChild: function (c) { return this.insertBefore(c, null); },
  insertBefore: function (c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    var i = ref ? this.childNodes.indexOf(ref) : -1;
    if (ref && i === -1) throw new Error('insertBefore: the reference node is not a child');
    if (i === -1) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    c.parentNode = this;
    return c;
  },
  removeChild: function (c) {
    var i = this.childNodes.indexOf(c);
    if (i === -1) throw new Error('removeChild: not a child');
    this.childNodes.splice(i, 1); c.parentNode = null; return c;
  },
  get children() { return this.childNodes.filter(function (n) { return n.nodeType === 1; }); },
  get nextElementSibling() { if (!this.parentNode) return null; var k = this.parentNode.children; return k[k.indexOf(this) + 1] || null; },
  get previousElementSibling() { if (!this.parentNode) return null; var k = this.parentNode.children; return k[k.indexOf(this) - 1] || null; },
  contains: function (n) { for (; n; n = n.parentNode) if (n === this) return true; return false; },
  matches: function (sel) { return matchSimple(this, sel); },
  closest: function (sel) { for (var e = this; e && e.nodeType === 1; e = e.parentNode) if (matchSimple(e, sel)) return e; return null; },
  querySelectorAll: function (sel) { return queryAll(this, sel); },
  querySelector: function (sel) { return queryAll(this, sel)[0] || null; },
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  // Fires an event that bubbles up to the document.
  fire: function (t) {
    var ev = { type: t, target: this, preventDefault: function () {} };
    for (var e = this; e; e = e.parentNode) {
      (e.listeners[t] || []).slice().forEach(function (fn) { fn.call(e, ev); });
    }
  },
  focus: function () { this.ownerDocument.activeElement = this; },
  scrollIntoView: function (opts) { this.scrolls.push(opts === undefined ? null : opts); }
};

function descendants(node, out) {
  node.childNodes.forEach(function (c) { if (c.nodeType === 1) { out.push(c); descendants(c, out); } });
  return out;
}
// One compound selector: tag, #id, .class, [attr="v"], :checked (enough for the page).
function matchSimple(el, sel) {
  var m = /^([a-z0-9]*)((?:#[\w-]+|\.[\w-]+|\[[\w-]+="[^"]*"\]|:checked)*)$/i.exec(sel.trim());
  if (!m) throw new Error('selector not supported by the test DOM: ' + sel);
  if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
  var parts = m[2].match(/#[\w-]+|\.[\w-]+|\[[\w-]+="[^"]*"\]|:checked/g) || [];
  return parts.every(function (p) {
    if (p[0] === '#') return el.id === p.slice(1);
    if (p[0] === '.') return el.classList.contains(p.slice(1));
    if (p === ':checked') return !!el.checked;
    var a = /^\[([\w-]+)="([^"]*)"\]$/.exec(p);
    return el.getAttribute(a[1]) === a[2];
  });
}
// A descendant selector ("a b c") or a list ("a, b").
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

function parse(doc, html) {
  var body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
  body = body.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  var root = new El(doc, 'html', {}), stack = [root], re = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g, m;
  while ((m = re.exec(body))) {
    var top = stack[stack.length - 1];
    if (m[4] !== undefined) { if (m[4].trim()) top.appendChild(new Text(m[4].replace(/&amp;/g, '&'))); continue; }
    var tag = m[2].toLowerCase();
    if (m[1]) { for (var i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag.toUpperCase()) { stack.length = i; break; } continue; }
    var attrs = {}, a, are = /([\w:-]+)(?:="([^"]*)")?/g;
    while ((a = are.exec(m[3]))) attrs[a[1]] = a[2] === undefined ? '' : a[2].replace(/&amp;/g, '&');
    var el = new El(doc, tag, attrs);
    top.appendChild(el);
    if (!VOID[tag] && !/\/$/.test(m[3])) stack.push(el);
  }
  return root;
}

/**
 * A fresh update page. opts.me: the signed-in account (default an active brother). opts.stored: what
 * PortalMembers.load gives. opts.sendResult(): the promise PortalMembers.send gives. opts.square(): the promise
 * PortalPhotos.square gives. opts.cardBusy: the resume card is saving; opts.cardFailed: it shows an error. Resolves once the page has loaded.
 */
function page(opts) {
  opts = opts || {};
  var doc = { readyState: 'complete', title: '', activeElement: null, listeners: {} };
  var root = parse(doc, HTML);
  doc.root = root;
  doc.getElementById = function (id) { return queryAll(root, '#' + id)[0] || null; };
  doc.querySelector = function (sel) { return queryAll(root, sel)[0] || null; };
  doc.querySelectorAll = function (sel) { return queryAll(root, sel); };
  doc.createElement = function (tag) { return new El(doc, tag, {}); };
  doc.addEventListener = function () {};
  var log = { send: [], sendLoaded: [], loads: [], letThrough: [], replace: [], timers: [], cards: [] };
  var me = opts.me || { uid: 'U1', name: 'Rowan Vale', rollNumber: '501', role: 'member', status: 'active' };
  var stored = opts.stored || { record: { phone: '555-0100' }, profile: { major: 'Example Engineering' }, photo: {}, update: {}, marks: {}, windowRec: {} };
  var ctx = {
    console: console, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp,
    Math: Math, Date: Date, Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, URLSearchParams: URLSearchParams,
    document: doc, innerHeight: 812,
    // Timers are kept, not run: a test fires them with pg.fireTimers() to stand for the wait running out.
    setTimeout: function (fn, ms) { log.timers.push({ fn: fn, ms: ms }); return log.timers.length; },
    location: { search: opts.search || '', pathname: '/portal/update', replace: function (u) { log.replace.push(u); } },
    PortalAuth: {
      requireAuth: function () { return Promise.resolve(me); }, initNav: function () {},
      hasPerm: function (p, perm) { return p.role === 'admin' || !!(p.perms && p.perms[perm]); },
      openUpdate: function () { return opts.openUpdate ? opts.openUpdate() : Promise.resolve({ term: 'S27', windowRec: { opensAtMs: 1 }, nowMs: 2 }); },
      letThroughUpdate: function (uid, term) { log.letThrough.push([uid, term === undefined ? null : term]); }
    },
    PortalMembers: {
      load: function (uid, term, o) {
        log.loads.push([uid, term, o === undefined ? null : JSON.parse(JSON.stringify(o))]);
        return opts.loadFails ? Promise.reject(new Error('Could not read the saved update. Check your connection and try again.')) : Promise.resolve(JSON.parse(JSON.stringify(stored)));
      },
      send: function (uid, term, parts, me, loaded) {
        log.send.push(JSON.parse(JSON.stringify(parts)));
        log.sendLoaded.push(loaded === undefined ? 'none' : JSON.parse(JSON.stringify(loaded)));
        if (opts.sendResult) return opts.sendResult();
        var n = log.send.length;
        return Promise.resolve({ paths: ['x'], update: parts.update ? Object.assign({ submittedAt: 'T' + n }, parts.update) : null });
      }
    },
    ResumeCard: { mount: function (host, o) { log.cards.push([host.id, JSON.parse(JSON.stringify(o))]); return { busy: function () { return !!opts.cardBusy; }, failed: function () { return !!opts.cardFailed; } }; } },
    PortalPhotos: {
      isPhotoData: function (d) { return typeof d === 'string' && d.indexOf('data:image/jpeg;base64,') === 0; },
      square: function () { return opts.square ? opts.square() : new Promise(function () {}); }
    },
    firebase: { database: function () { return { ref: function () { return { once: function () { return Promise.resolve({ val: function () { return { earlyAlumAmount: 90, name: 'Bo Example', status: 'active' }; } }); } }; } }; } }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(PAGE, ctx, { filename: 'portal/js/update.js' });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, log: log, doc: doc,
    pick: function (v) { var r = queryAll(root, 'input[name="up-status"]').filter(function (x) { x.checked = x.value === v; return x.checked; })[0]; r.fire('change'); },
    type: function (id, v) { $(id).value = v; $(id).fire('input'); },
    send: function () { $('btn-send').fire('click'); return flush(); },
    fireTimers: function () { log.timers.splice(0).forEach(function (x) { x.fn(); }); return flush(); },
    under: function () { return $('up-status-line').textContent; },
    // The message shown beside a field: the role="alert" error in the form (null when none).
    beside: function () { return queryAll(root, '#page-body .up-field-error')[0] || null; },
    besideCount: function () { return queryAll(root, '#page-body .up-field-error').length; },
    focused: function () { var a = doc.activeElement; return a ? (a.id || a.name + '=' + a.value) : null; }
  };
  return flush().then(function () { return pg; });
}
function flush() {
  var n = 0;
  return new Promise(function (resolve) { (function tick() { if (++n > 6) return resolve(); setImmediate(tick); })(); });
}
var chain = Promise.resolve();
function t(fn) { chain = chain.then(fn); }

// ── A brother who sends with no status ──
t(function () { return page().then(function (p) {
  eq('brother: the status card shows with nothing chosen', [p.$('card-status').classList.contains('hidden'), p.doc.querySelectorAll('input[name="up-status"]:checked').length], [false, 0]);
  return p.send().then(function () {
    var e = p.beside(), fs_ = p.doc.querySelector('#card-status fieldset');
    eq('no status: nothing is sent', p.log.send.length, 0);
    eq('no status: the message shows by the status choices', e && e.textContent, 'Choose the status for the semester.');
    eq('no status: the message sits inside the choices, after the legend and above the list', e && [e.parentNode === fs_, e.previousElementSibling && e.previousElementSibling.tagName, e.nextElementSibling && e.nextElementSibling.id], [true, 'LEGEND', 'up-status']);
    eq('no status: the choices are described by the message, and it is an alert', [fs_.getAttribute('aria-describedby'), e && e.id, e && e.getAttribute('role')], [e && e.id, 'up-field-error', 'alert']);
    eq('no status: the first choice has focus', p.focused(), 'up-status=active');
    eq('no status: the message is scrolled into view (nearest)', e && e.scrolls, [{ block: 'nearest' }]);
    eq('no status: the line under Send is left empty (it is far below)', p.under(), '');
    p.pick('active');
    eq('choosing a status takes the message away', [p.besideCount(), fs_.getAttribute('aria-describedby')], [0, null]);
    return p.send();
  }).then(function () {
    eq('then Send goes through with the status', p.log.send[0] && p.log.send[0].update, { status: 'active', earlyAlum: false });
    eq('a good Send leaves no message by any field', p.besideCount(), 0);
  });
}); });

// ── Co-op with the away details blank, one by one ──
t(function () { return page().then(function (p) {
  p.pick('coop');
  eq('co-op: the away details show', p.$('up-away').classList.contains('hidden'), false);
  return p.send().then(function () {
    var e = p.beside(), where = p.$('up-where');
    eq('co-op, where blank: nothing is sent', p.log.send.length, 0);
    eq('co-op, where blank: the message is right above the box, under its label', e && [e.textContent, e.nextElementSibling === where, e.previousElementSibling && e.previousElementSibling.getAttribute('for')], ['Fill in where you will be.', true, 'up-where']);
    eq('co-op, where blank: the box has focus, is marked invalid and described by the message', [p.focused(), where.getAttribute('aria-invalid'), where.getAttribute('aria-describedby')], ['up-where', 'true', 'up-field-error']);
    eq('co-op, where blank: the message is scrolled into view', e && e.scrolls, [{ block: 'nearest' }]);
    eq('co-op, where blank: the line under Send is left empty', p.under(), '');
    p.type('up-where', 'Greenville, SC');
    eq('typing in the box takes the message and the marks away', [p.besideCount(), where.getAttribute('aria-invalid'), where.getAttribute('aria-describedby')], [0, null, null]);
    return p.send();
  }).then(function () {
    var e = p.beside();
    eq('co-op, company blank: the one message moves to the company box', [p.besideCount(), e && e.textContent, e && e.nextElementSibling && e.nextElementSibling.id, p.focused()], [1, 'Fill in the company or school.', 'up-org', 'up-org']);
    eq('the box fixed before is no longer marked', p.$('up-where').getAttribute('aria-invalid'), null);
    ['up-org', 'up-distance'].forEach(function (id) { p.$(id).value = 'Example'; });
    p.$('up-leave').value = '2027-01-10';
    p.$('up-return').validity.badInput = true;    // a half-typed return date reads as blank
    return p.send();
  }).then(function () {
    var e = p.beside();
    eq('a half-typed date: named above that box, before anything is sent', [e && e.textContent, e && e.nextElementSibling && e.nextElementSibling.id, p.focused(), p.log.send.length], ['Return date is not complete.', 'up-return', 'up-return', 0]);
    p.$('up-return').validity.badInput = false;
    p.type('up-return', '2027-05-01');
    return p.send();
  }).then(function () {
    eq('every away detail filled: sent once with all five', p.log.send.length === 1 && p.log.send[0].update,
      { status: 'coop', earlyAlum: false, away: { where: 'Greenville, SC', org: 'Example', leaveDate: '2027-01-10', returnDate: '2027-05-01', distance: 'Example' } });
    eq('nothing is left beside a field', p.besideCount(), 0);
  });
}); });

// ── Changing the status takes an away message away (the form changes shape) ──
t(function () { return page().then(function (p) {
  p.pick('abroad');
  return p.send().then(function () {
    eq('abroad, where blank: the message shows', p.beside() && p.beside().textContent, 'Fill in where you will be.');
    p.pick('active');
    eq('then Active: the message and the marks go', [p.besideCount(), p.$('up-where').getAttribute('aria-invalid')], [0, null]);
    return p.send();
  }).then(function () { eq('then Active: sent without away details', p.log.send[0] && p.log.send[0].update, { status: 'active', earlyAlum: false }); });
}); });

// ── Graduating never sends an Early Alumnus request ──
t(function () { return page().then(function (p) {
  p.pick('alumnus'); p.$('up-early').checked = true;
  return p.send().then(function () { eq('graduating with the request still ticked (hidden): sent as false', p.log.send[0] && p.log.send[0].update, { status: 'alumnus', earlyAlum: false }); });
}); });

// ── A pledge: no status, his info only ──
t(function () { return page({ me: { uid: 'U2', name: 'Pat Example', role: 'member', status: 'pnm' } }).then(function (p) {
  eq('pledge: no status card', p.$('card-status').classList.contains('hidden'), true);
  return p.send().then(function () { eq('pledge: sends his info with an empty update part', p.log.send[0] && p.log.send[0].update, {}); });
}); });

// ── An error from the data layer stays under Send, where he tapped ──
t(function () { return page({ sendResult: function () { var e = new Error('GPA must be a number from 0 to 4.'); e.field = true; return Promise.reject(e); } }).then(function (p) {
  p.pick('active');
  return p.send().then(function () {
    eq('data layer field error: shown under Send, nothing beside a field, not let through', [p.under(), p.besideCount(), p.log.letThrough], ['GPA must be a number from 0 to 4.', 0, []]);
  });
}); });

// ── Let through (the takeover leaves this tab alone): only for the term it was set for ──
t(function () { return page({ sendResult: function () { var e = new Error('PERMISSION_DENIED: Permission denied'); e.code = 'PERMISSION_DENIED'; return Promise.reject(e); } }).then(function (p) {
  p.pick('active');
  return p.send().then(function () {
    eq('a send the database refused: he may go on, for the open term (S27)', [p.under(), p.log.letThrough], ['The database would not save this. Try again later. You can also go on and send it later.', [['U1', 'S27']]]);
  });
}); });
t(function () { return page({ openUpdate: function () { return Promise.reject(new Error('PERMISSION_DENIED')); } }).then(function (p) {
  eq('the window cannot be read: he may go on, with no term (the page could not tell it)', [p.$('page-status').textContent, p.log.letThrough],
    ['The semester update could not be loaded right now. Try again later.', [['U1', null]]]);
}); });

// ── Photo messages show under the photo ──
t(function () {
  var settle;
  return page({ square: function () { return new Promise(function (res, rej) { settle = { res: res, rej: rej }; }); } }).then(function (p) {
    var row = p.doc.querySelector('.up-photo-row'), line = p.$('up-photo-status');
    eq('the photo has its own message line right under the photo row, describing the picker',
      [line && line.previousElementSibling === row, p.$('up-photo-file').getAttribute('aria-describedby')], [true, 'up-photo-status']);
    p.$('up-photo-file').files = [{ name: 'notes.txt' }];
    p.$('up-photo-file').fire('change');
    eq('while the photo shrinks: said under the photo, not under Send', [line.textContent, p.under()], ['Shrinking the photo…', '']);
    settle.rej(new Error('That file is not a picture. Take a photo or a screenshot instead.'));
    return flush().then(function () {
      eq('not a picture: said under the photo, as an error, and scrolled into view', [line.textContent, line.classList.contains('error'), p.under(), line.scrolls.length > 0],
        ['That file is not a picture. Take a photo or a screenshot instead.', true, '', true]);
      p.$('up-photo-file').files = [{ name: 'me.jpg' }];
      p.$('up-photo-file').fire('change');
      settle.res({ data: 'data:image/jpeg;base64,AAAA', w: 192, h: 192, bytes: 3 });
      return flush();
    }).then(function () {
      eq('a good picture: the message goes and the photo shows', [line.textContent, p.$('up-photo-img').classList.contains('hidden'), p.$('up-photo-add').textContent], ['', false, 'Change photo']);
      return p.send();
    }).then(function () {
      eq('no status yet: Send still stops at the status (the photo is kept for the next Send)', [p.log.send.length, p.beside() && p.beside().textContent], [0, 'Choose the status for the semester.']);
      p.pick('coop'); p.pick('active');
      return p.send();
    }).then(function () { eq('then the photo goes with Send', p.log.send[0] && p.log.send[0].photo && p.log.send[0].photo.w, 192); });
  });
});

// ── The form as it loaded is what Send compares against: only boxes he changed are sent (PROFILE-1) ──
var FULL = { record: { phone: '803-555-0100', gpa: 3.5, personalEmail: 'rowan@example.com' }, profile: { major: 'Example Engineering', gradTerm: 'S28', resumeBankOk: true, resumeUrl: 'https://drive.example.com/r1' },   // the link is the card's
  photo: {}, update: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' }, submittedAt: 'T0', statusAt: 'T0' }, marks: {}, windowRec: {} };
t(function () { return page({ loadFails: true }).then(function (p) {
  eq('the saved update cannot be read: the calm cannot-load state, never a blank form; he may go on',
    [p.log.loads[0][2], p.$('page-status').textContent, p.$('page-body').classList.contains('hidden'), p.$('up-continue-top').classList.contains('hidden'), p.log.letThrough],
    [{ strict: true }, 'The semester update could not be loaded right now. Try again later.', true, false, [['U1', 'S27']]]);
}); });
t(function () { return page({ stored: { record: {}, profile: {}, photo: {}, update: {}, marks: {}, windowRec: {} } }).then(function (p) {
  p.pick('active');
  return p.send().then(function () {
    eq('a blank form (nothing stored when it loaded): only the update goes, never the blank boxes (a fill-in saved since keeps its values)',
      [Object.keys(p.log.send[0]), p.log.send[0].update, p.log.sendLoaded[0]], [['update'], { status: 'active', earlyAlum: false }, { update: {} }]);
  });
}); });
t(function () { return page({ stored: FULL }).then(function (p) {
  eq('his saved update shows: Co-op with its details, Graduation in words', [p.doc.querySelector('input[name="up-status"]:checked').value, p.$('up-org').value, p.$('up-grad').value, p.$('up-gpa').value], ['coop', 'Example Works', 'Spring 2028', '3.5']);
  return p.send().then(function () {
    eq('nothing changed: nothing is sent, and he is told', [p.log.send.length, p.under()], [0, 'Nothing changed, so there was nothing to send.']);
    p.type('up-phone', '803-555-0199');
    return p.send();
  }).then(function () {
    eq('only the phone changed: only the phone is sent (no update: his answer is stored and the same), with what it loaded of his update',
      [p.log.send[0], p.log.sendLoaded[0]], [{ record: { phone: '803-555-0199' } }, { update: FULL.update }]);
    p.type('up-org', 'Example Works LLC');
    return p.send();
  }).then(function () {
    eq('a changed away detail sends his whole answer for the semester, with what it loaded of it',
      [p.log.send[1], p.log.sendLoaded[1]], [{ update: { status: 'coop', earlyAlum: false, away: { where: 'Greenville', org: 'Example Works LLC', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' } } }, { update: FULL.update }]);
    p.pick('active');
    return p.send();
  }).then(function () {
    eq('his next send passes the update his last send wrote (no reload needed, never refused as his own change)',
      [p.log.send[2], p.log.sendLoaded[2].update.submittedAt, p.log.sendLoaded[2].update.away.org], [{ update: { status: 'active', earlyAlum: false } }, 'T2', 'Example Works LLC']);
  });
}); });
t(function () { return page({ stored: FULL, sendResult: function () { var e = new Error('Your update was saved again since this page opened (in another tab, or by an officer). Reload the page to see it. Nothing was saved.'); e.stale = true; return Promise.reject(e); } }).then(function (p) {
  p.pick('active');
  return p.send().then(function () {
    eq('an update saved since the page opened: said under Send, not let through, no Go on link',
      [p.under(), p.log.letThrough, p.$('up-continue').classList.contains('hidden')],
      ['Your update was saved again since this page opened (in another tab, or by an officer). Reload the page to see it. Nothing was saved.', [], true]);
  });
}); });
t(function () { return page({ me: { uid: 'U2', name: 'Pat Example', role: 'member', status: 'pnm' }, stored: { record: {}, profile: {}, photo: {}, update: { submittedAt: 'T0' }, marks: {}, windowRec: {} } }).then(function (p) {
  p.type('up-major', 'Example Engineering');
  return p.send().then(function () { eq('a pledge who already sent: only the changed box, no update part', p.log.send[0], { profile: { major: 'Example Engineering' } }); });
}); });

// ── Who sees the profile ──
t(function () { return page().then(function (p) {
  eq('the consent line says members see the profile', p.doc.querySelector('#card-info .card-sub').textContent, 'Members see your profile. Only you, exec and admins see your GPA, phone, emails and birthday.');
}); });

// ── Go to voting, at the top (a vote may be live when the window opens) ──
t(function () { return page({ loadFails: true }).then(function (p) {
  var a = p.$('up-voting-link'), top = a && a.closest('p');
  eq('a Go to voting link at the top, outside the form, shown even when the form cannot load',
    [a && a.textContent, a && a.getAttribute('href'), top && top.classList.contains('hidden'), !!(a && a.closest('#page-body')), !!(a && a.closest('.page-head'))],
    ['Go to voting', '/portal/voting', false, false, false]);
}); });

// ── The resume card: on the page in place of the old link box, for the right person, and no part of Send ──
t(function () { return page({ stored: FULL }).then(function (p) {
  var host = p.$('resume-card'), box = host && host.closest('section');
  eq('resume: the card is mounted once, for the member, before Your info', [p.log.cards, box && box.nextElementSibling && box.nextElementSibling.id], [[['resume-card', { uid: 'U1', name: 'Rowan Vale', me: { uid: 'U1', name: 'Rowan Vale' } }]], 'card-info']);
  eq('resume: the page says that it saves right away, and the old link box and tick are gone', [/The resume saves right away, by itself\./.test(box.textContent), p.$('up-resume'), p.$('up-resume-ok')], [true, null, null]);
  // A change inside the card (a picked file) is no change of the form.
  host.appendChild(p.doc.createElement('input')); host.children[0].value = 'C:\\fakepath\\cv.pdf'; host.children[0].fire('change');
  return p.send().then(function () { eq('resume: a file picked in the card is nothing for Send', [p.log.send.length, p.under()], [0, 'Nothing changed, so there was nothing to send.']); });
}); });
t(function () { return page({ search: '?uid=U9', me: { uid: 'U1', name: 'Rowan Vale', role: 'member', status: 'active', perms: { members: true } } }).then(function (p) {
  eq('resume: an officer who fills in for someone gets the card of that person', p.log.cards, [['resume-card', { uid: 'U9', name: 'Bo Example', me: { uid: 'U1', name: 'Rowan Vale' } }]]);
}); });
t(function () { return page({ openUpdate: function () { return Promise.resolve({ term: null, windowRec: null, nowMs: 2 }); } }).then(function (p) {
  function hidden(id) { return p.$(id).classList.contains('hidden'); }
  eq('resume: with no update open the card is there, and nothing of the form', [p.log.cards.length, hidden('page-body'), hidden('card-info'), hidden('card-status'), hidden('up-intro'), hidden('up-entering'), p.$('page-status').textContent],
    [1, false, true, true, true, true, 'There is no semester update to send right now.']);
}); });
t(function () { return page({ stored: FULL, search: '?return=/portal/tracker' }).then(function (p) {
  return p.send().then(function () { eq('resume: nothing on its way, so Send goes back as before', p.log.replace, ['/portal/tracker']); });
}); });
t(function () { return page({ stored: FULL, search: '?return=/portal/tracker', cardBusy: true }).then(function (p) {
  var wait = 'The resume card is still working. Stay on this page until it is done, then go on.';
  return p.send().then(function () {
    eq('resume: still saving and nothing changed in the form: the page stays, says why, and shows Go on', [p.log.replace, p.under(), p.$('up-continue').classList.contains('hidden'), p.$('up-continue-link').href], [[], wait, false, '/portal/tracker']);
    p.type('up-phone', '803-555-0199');
    return p.send();
  }).then(function () {
    eq('resume: still saving: the update is sent all the same, and the page stays', [p.log.send, p.log.replace, p.under()], [[{ record: { phone: '803-555-0199' } }], [], 'Sent. ' + wait]);
  });
}); });
t(function () { return page({ stored: FULL, search: '?return=/portal/tracker', cardFailed: true }).then(function (p) {
  p.type('up-phone', '803-555-0199');
  return p.send().then(function () {
    eq('resume: the card shows an error: the update is sent, and the page stays so that it can be read, with Go on',
      [p.log.send.length, p.log.replace, p.under(), p.$('up-continue').classList.contains('hidden')], [1, [], 'Sent. There is a problem with the resume. See its card above, then go on.', false]);
  });
}); });

// ── A read that never answers (a dropped connection) does not leave him on "Loading…" ──
t(function () { return page({ openUpdate: function () { return new Promise(function () {}); } }).then(function (p) {
  eq('the load is still waiting: Loading stays, one wait is set', [p.$('page-body').classList.contains('hidden'), p.log.timers.length, p.log.timers[0] && p.log.timers[0].ms], [true, 1, 10000]);
  return p.fireTimers().then(function () {
    eq('the wait ran out: the calm cannot-load state with Go on, and he may go on for any term',
      [p.$('page-status').textContent, p.$('page-body').classList.contains('hidden'), p.$('up-continue-top').classList.contains('hidden'), p.log.letThrough],
      ['The semester update could not be loaded right now. Try again later.', true, false, [['U1', null]]]);
  });
}); });
t(function () {
  var answer = null;
  return page({ stored: FULL, openUpdate: function () { return new Promise(function (r) { answer = r; }); } }).then(function (p) {
    return p.fireTimers().then(function () {
      answer({ term: 'S27', windowRec: { opensAtMs: 1 }, nowMs: 2 });
      return flush();
    }).then(function () {
      eq('a load that answers after the wait ran out: the form shows and Go on at the top goes away',
        [p.$('page-body').classList.contains('hidden'), p.$('up-continue-top').classList.contains('hidden'), p.$('page-status').classList.contains('hidden'), p.$('up-gpa').value],
        [false, true, true, '3.5']);
    });
  });
});
t(function () { return page({ stored: FULL }).then(function (p) {
  return p.fireTimers().then(function () {
    eq('the form already showing when the wait runs out: it stays, nothing is let through',
      [p.$('page-body').classList.contains('hidden'), p.$('up-continue-top').classList.contains('hidden'), p.log.letThrough], [false, true, []]);
  });
}); });
t(function () { return page({ openUpdate: function () { return Promise.resolve({ term: null, windowRec: null, nowMs: 2 }); } }).then(function (p) {
  return p.fireTimers().then(function () {
    eq('no semester update open when the wait runs out: its message stays', p.$('page-status').textContent, 'There is no semester update to send right now.');
  });
}); });

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(2); });
