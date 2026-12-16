#!/usr/bin/env node
/**
 * The Family Tree person card with a brother's own profile (portal/js/family-tree.js), run for real in node with the
 * real ops-core.js, ops-photos.js and family-tree-core.js, a permissive stub document and a stub Firebase that answers
 * reads from invented data (every write is refused). Checks:
 *   - a card opened before the directory arrives gets the profile once it does, without being opened again;
 *   - a pledge account whose roll matches a tree member's never puts his profile, photo or resume on that card;
 *   - a brother with no profile and no photo: the card is drawn once (no second redraw when the empty reads land);
 *   - a reopened card reads nothing again (one read per brother per visit);
 *   - technical societies (up to 1000 characters) sit under the card head at full width, not beside the photo.
 * Every name is invented. Never touches the live database.
 * Usage: node scripts/family-tree-card-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(f) { return fs.readFileSync(path.join(root, f), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK: ' + name); }
  else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/** Tags of an html string: [{ tag, attrs }] (double-quoted or bare attributes). */
function tags(html) {
  var out = [], re = /<([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s=>\/]+(?:="[^"]*")?)*)\s*\/?>/g, m;
  while ((m = re.exec(html))) {
    var attrs = {}, ar = /([^\s=]+)(?:="([^"]*)")?/g, a;
    while ((a = ar.exec(m[2]))) attrs[a[1]] = a[2] == null ? '' : a[2];
    out.push({ tag: m[1].toLowerCase(), attrs: attrs });
  }
  return out;
}
/** The markup of the card head (<div class="ft-card-head"> to its own closing tag), or ''. */
function headHtml(html) {
  var start = html.indexOf('<div class="ft-card-head">');
  if (start === -1) return '';
  var re = /<div\b|<\/div>/g, depth = 0, m;
  re.lastIndex = start;
  while ((m = re.exec(html))) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (!depth) return html.slice(start, m.index + 6);
  }
  return '';
}

/** One visit to the page: { tap(id), card(), panelWrites(), reads, imgSrc }. opts: { profile, data, delay: { path: ms } }. */
function visit(opts) {
  var reads = [], imgSrc = [], writes = [];
  function El(id, tag, attrs) {
    var self = this;
    this.id = id || ''; this.tagName = (tag || 'div').toUpperCase(); this._attrs = attrs || {}; this._html = '';
    this.textContent = ''; this.value = ''; this.style = {}; this.children = []; this.scrollTop = 0;
    this.clientWidth = 1000; this.clientHeight = 700; this._ls = {}; this._cls = {};
    this.classList = {
      add: function (c) { self._cls[c] = true; }, remove: function (c) { delete self._cls[c]; },
      toggle: function (c, on) { if (on === undefined) on = !self._cls[c]; if (on) self._cls[c] = true; else delete self._cls[c]; return on; },
      contains: function (c) { return !!self._cls[c]; }
    };
  }
  El.prototype = {
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); writes.push(this.id); this._kids = null; },
    get src() { return this._src || ''; },
    set src(v) { this._src = String(v); imgSrc.push(String(v)); },
    addEventListener: function (t, f) { (this._ls[t] = this._ls[t] || []).push(f); },
    fire: function (t, e) { var self = this; (this._ls[t] || []).forEach(function (f) { f.call(self, e || {}); }); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
    querySelectorAll: function (sel) {
      var m = /^\[([a-z\-]+)\]$/.exec(sel), self = this;
      if (!m) return [];
      if (!this._kids) this._kids = tags(this._html).map(function (t) { var e = new El(t.attrs.id || '', t.tag, t.attrs); e.parentNode = self; return e; });
      return this._kids.filter(function (e) { return Object.prototype.hasOwnProperty.call(e._attrs, m[1]); });
    },
    querySelector: function (sel) { return this.querySelectorAll(sel)[0] || null; },
    appendChild: function (c) { this.children.push(c); return c; },
    closest: function () { return null; }, remove: function () {}, focus: function () {}, setPointerCapture: function () {},
    getBoundingClientRect: function () { return { left: 0, top: 100, width: 1000, height: 700 }; }
  };
  var els = {};
  var document = {
    getElementById: function (id) { return els[id] || (els[id] = new El(id)); },
    querySelector: function () { return null; }, querySelectorAll: function () { return []; },
    addEventListener: function () {}, createElement: function (t) { return new El('', t); }
  };
  document.body = new El('body');

  var data = opts.data;
  function answer(p) {
    return new Promise(function (res) {
      setTimeout(function () { res(Object.prototype.hasOwnProperty.call(data, p) ? JSON.parse(JSON.stringify(data[p])) : null); }, (opts.delay && opts.delay[p]) || 0);
    });
  }
  function ref(p) {
    p = p || '';
    var r = {
      on: function (ev, cb) { reads.push(p); answer(p).then(function (v) { cb({ val: function () { return v; } }); }); },
      once: function () { reads.push(p); return answer(p).then(function (v) { return { val: function () { return v; } }; }); },
      update: function () { return Promise.reject(new Error('writes are refused in this test')); },
      push: function () { return { key: 'k' + reads.length }; },
      child: function (c) { return ref(p + '/' + c); },
      orderByChild: function () { return r; }, equalTo: function () { return r; }
    };
    return r;
  }
  var db = { ref: ref };
  var win = {
    console: console, Promise: Promise, Object: Object, Array: Array, String: String, Number: Number, JSON: JSON, Math: Math, Date: Date,
    RegExp: RegExp, isFinite: isFinite, isNaN: isNaN, parseInt: parseInt, parseFloat: parseFloat, setTimeout: setTimeout, clearTimeout: clearTimeout,
    document: document, innerWidth: 1366, innerHeight: 900, navigator: { userAgent: 'node' }, addEventListener: function () {},
    location: { href: '/portal/family-tree', search: '', pathname: '/portal/family-tree' },
    firebase: { database: function () { return db; }, auth: function () { return {}; } }, confirm: function () { return false; }, alert: function () {}
  };
  win.window = win;
  var ctx = vm.createContext(win);
  vm.runInContext(src('portal/js/ops-core.js'), ctx, { filename: 'ops-core.js' });
  vm.runInContext(src('portal/js/ops-photos.js'), ctx, { filename: 'ops-photos.js' });
  vm.runInContext(src('portal/js/family-tree-core.js'), ctx, { filename: 'family-tree-core.js' });
  win.PortalOps = { db: db };
  win.PortalAuth = {
    requireAuth: function () { return Promise.resolve(opts.profile); }, initNav: function () {},
    hasPerm: function (p, perm) { return p.role === 'admin' || !!(p.perms && p.perms[perm]); }
  };
  vm.runInContext(src('portal/js/family-tree.js'), ctx, { filename: 'family-tree.js' });
  return {
    reads: reads, imgSrc: imgSrc,
    /** A tap on the person's pill on the stage (the way a phone opens a card). */
    tap: function (id) {
      var st = document.getElementById('ft-stage');
      var target = { closest: function (sel) { return sel === '.ft-node' ? { getAttribute: function () { return id; } } : null; } };
      st.fire('pointerdown', { pointerId: 1, clientX: 5, clientY: 5, target: target });
      st.fire('pointerup', { pointerId: 1, clientX: 5, clientY: 5, target: target });
    },
    card: function () { return document.getElementById('ft-panel-body').innerHTML; },
    panelWrites: function () { return writes.filter(function (id) { return id === 'ft-panel-body'; }).length; }
  };
}

function world() {
  return {
    'familyTree/meta': { classes: ['Alpha', 'Beta', 'Omega'] },
    'familyTree/members': {
      m1: { name: 'Riley Sample', roll: 501, pledgeClass: 'Alpha', major: 'Tree ME' },
      m2: { name: 'Avery Example', roll: 502, pledgeClass: 'Beta', bigId: 'm1', major: 'Tree CS' },
      m3: { name: 'Founder Twelve', roll: 12, pledgeClass: 'Alpha', major: 'Tree Founding' },
      m4: { name: 'Quinn Quiet', roll: 503, pledgeClass: 'Beta', bigId: 'm1' },
      m5: { name: 'Parker Pledge', pledgeClass: 'Omega', bigId: 'm2' }
    },
    'familyTree/photos': {},
    directory: {
      u1: { name: 'Riley Sample', rollNumber: '501', status: 'active' },
      u2: { name: 'Avery Example', rollNumber: '0502', status: 'active' },
      u4: { name: 'Quinn Quiet', rollNumber: '503', status: 'alumnus' },
      uP: { name: 'Parker Pledge', rollNumber: '12', status: 'pnm' }
    },
    'memberProfiles/u1': { major: 'Profile ME', societies: new Array(95).join('ASME IEEE ') },
    'memberProfiles/u2': { major: 'Profile CS', bio: 'Avery bio.' },
    'memberPhotos/u2': { data: 'data:image/jpeg;base64,AVERYPHOTO' },
    'memberProfiles/uP': { major: 'Pledge Major', bio: 'PLEDGE BIO', linkedin: 'https://www.linkedin.com/in/parker-pledge', resumeBankOk: true, resumeUrl: 'https://example.org/parker' },
    'memberPhotos/uP': { data: 'data:image/jpeg;base64,PARKERPHOTO' }
  };
}
var brother = { uid: 'uB', role: 'member', status: 'active', name: 'Bo Brother', rollNumber: '999', perms: {}, positions: {} };
function memberReads(v) { return v.reads.filter(function (p) { return /^member/.test(p); }); }

Promise.resolve().then(function () {
  // The directory answers after the card is open.
  var v = visit({ profile: brother, data: world(), delay: { directory: 120 } });
  return wait(40).then(function () {
    v.tap('m2');
    var first = v.card();
    return wait(250).then(function () {
      eq('late directory: the card opened first shows the tree values', /Tree CS/.test(first), true);
      eq('late directory: once it arrives, the open card shows his profile and photo without being opened again',
        [/Profile CS/.test(v.card()), /Avery bio\./.test(v.card()), v.imgSrc.slice(-1)[0]], [true, true, 'data:image/jpeg;base64,AVERYPHOTO']);
      eq('late directory: his profile and photo are read once', memberReads(v), ['memberProfiles/u2', 'memberPhotos/u2']);
      v.tap('m1'); return wait(10);
    }).then(function () { v.tap('m2'); return wait(40); }).then(function () {
      eq('reopened card: nothing is read again', memberReads(v).filter(function (p) { return /u2$/.test(p); }).length, 2);
    });
  });
}).then(function () {
  // A pledge typed a roll that belongs to a founder with no account.
  var v = visit({ profile: brother, data: world() });
  return wait(40).then(function () { v.tap('m3'); return wait(60); }).then(function () {
    var html = v.card();
    eq('pledge roll: the founder\'s card keeps the tree values, with none of the pledge\'s profile, links or photo',
      [/Tree Founding/.test(html), /Pledge Major|PLEDGE BIO|parker/.test(html), v.imgSrc.indexOf('data:image/jpeg;base64,PARKERPHOTO')], [true, false, -1]);
    eq('pledge roll: the pledge\'s profile and photo are never read', memberReads(v), []);
  });
}).then(function () {
  // A brother with no profile and no photo: both reads come back empty.
  var v = visit({ profile: brother, data: world() });
  return wait(40).then(function () { var before = v.panelWrites(); v.tap('m4'); return wait(60).then(function () { return v.panelWrites() - before; }); })
    .then(function (n) {
      eq('no profile, no photo: the card is drawn once (the empty reads do not redraw it)', n, 1);
      eq('no profile, no photo: both were read', memberReads(v), ['memberProfiles/u4', 'memberPhotos/u4']);
    });
}).then(function () {
  // A long technical societies line.
  var v = visit({ profile: brother, data: world() });
  return wait(40).then(function () { v.tap('m1'); return wait(60); }).then(function () {
    var html = v.card(), head = headHtml(html);
    eq('societies: shown on the card', /Technical societies: ASME IEEE/.test(html), true);
    eq('societies: under the head at full width, not in the narrow column beside the photo', [head !== '', /Technical societies/.test(head)], [true, false]);
    eq('profile major in the head', /Profile ME/.test(head), true);
  });
}).catch(function (e) { fail++; console.log('FAIL: the page threw: ' + (e && e.stack || e)); }).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
});
