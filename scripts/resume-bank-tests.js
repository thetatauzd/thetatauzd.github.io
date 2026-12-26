#!/usr/bin/env node
/**
 * The Resume bank page (portal/resume-bank.html + portal/js/resume-bank.js), run for real in node with the real
 * ops-core.js and auth.js (its isMember), a stub document and a stub Firebase. Checks:
 *   - a brother, and a pledge too (owner's decision, December 2026), sees the rows OpsCore.resumeBankRows picks (name
 *     order), read through the resumeBankOk index;
 *   - every value goes in as text: a name or major that looks like markup stays text, and no markup is ever written
 *     from data (innerHTML is never set);
 *   - links are https only, open in a new tab with rel="noopener noreferrer"; a bad resume or LinkedIn link is not shown;
 *   - nothing else is shown: no phone, email, status, positions or bio, even when the reads hold them;
 *   - a pending sign-up is left on his way to the pending page (the real requireAuth starts that redirect and still
 *     resolves his profile): no menus, nothing read; an account whose status is pending is sent to the portal home;
 *   - the wording says members (pledges included), not brothers;
 *   - a refused read (the rules not yet published) and an empty bank each say so;
 *   - the card for the member's own resume (a stub here, the real one is in resume-card-tests.js) sits above the list for
 *     every approved member, whatever the list does, and the list is read again when the card has changed the bank.
 * Every name is invented. Never touches the live database.
 * Usage: node scripts/resume-bank-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(root, 'portal/resume-bank.html'), 'utf8');
var CORE = fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8');
var AUTH = fs.readFileSync(path.join(root, 'portal/js/auth.js'), 'utf8');
var PAGE_FILE = path.join(root, 'portal/js/resume-bank.js');
// The one ?v= cache number every portal page carries (CLAUDE.md: every page is bumped together), or null if they differ.
var PAGE_V = (function () {
  var seen = {};
  fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
    (fs.readFileSync(path.join(root, 'portal', f), 'utf8').match(/\?v=\d+/g) || []).forEach(function (m) { seen[m.slice(3)] = true; });
  });
  var all = Object.keys(seen);
  return all.length === 1 ? all[0] : null;
})();
var PAGE = fs.existsSync(PAGE_FILE) ? fs.readFileSync(PAGE_FILE, 'utf8') : '';
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK: ' + name); }
  else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function ok(name, cond) { eq(name, !!cond, true); }

// ── A small DOM: elements, text, ids, classes, attributes. Setting innerHTML is recorded (the page must never do it with data). ──
function Doc() { this.byId = {}; this.created = []; this.innerHtmlWrites = []; }
function El(doc, tag) { this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.text = ''; this.parentNode = null; }
El.prototype = {
  get id() { return this.attrs.id || ''; }, set id(v) { this.attrs.id = String(v); this.ownerDocument.byId[v] = this; },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get href() { return this.attrs.href || ''; }, set href(v) { this.attrs.href = String(v); },
  get target() { return this.attrs.target || ''; }, set target(v) { this.attrs.target = String(v); },
  get rel() { return this.attrs.rel || ''; }, set rel(v) { this.attrs.rel = String(v); },
  get textContent() { return this.text + this.children.map(function (c) { return c.textContent; }).join(''); },
  set textContent(v) { this.children = []; this.text = v == null ? '' : String(v); },
  set innerHTML(v) { this.ownerDocument.innerHtmlWrites.push({ id: this.id, html: String(v) }); this.children = []; this.text = ''; },
  get innerHTML() { return ''; },
  get classList() {
    var self = this;
    function list() { return self.className.split(/\s+/).filter(Boolean); }
    return {
      contains: function (c) { return list().indexOf(c) !== -1; },
      add: function (c) { var a = list(); if (a.indexOf(c) === -1) a.push(c); self.className = a.join(' '); },
      remove: function (c) { self.className = list().filter(function (x) { return x !== c; }).join(' '); },
      toggle: function (c, on) { var has = list().indexOf(c) !== -1; if (on === undefined) on = !has; if (on) this.add(c); else this.remove(c); return on; }
    };
  },
  setAttribute: function (k, v) { if (k === 'id') this.id = v; else this.attrs[k] = String(v); },
  getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
  appendChild: function (c) { c.parentNode = this; this.children.push(c); return c; },
  all: function () { var out = []; this.children.forEach(function (c) { out.push(c); out = out.concat(c.all()); }); return out; }
};
Doc.prototype.createElement = function (tag) { var e = new El(this, tag); this.created.push(e); return e; };
Doc.prototype.getElementById = function (id) { return this.byId[id] || null; };

/** The page's own elements with an id, from resume-bank.html (tag, id and class only). */
function pageDoc() {
  var doc = new Doc(), re = /<([a-z0-9]+)\b([^>]*)\bid="([^"]+)"([^>]*)>/gi, m;
  while ((m = re.exec(HTML))) {
    var el = new El(doc, m[1]), cls = /\bclass="([^"]*)"/.exec(m[2] + m[4]);
    if (cls) el.className = cls[1];
    el.id = m[3];
  }
  return doc;
}

// ── A stub Firebase: the reads the page makes, each answered from `world` (or refused) ──
function stubDb(world, reads) {
  function ref(p) {
    var q = { path: p, order: null, equal: undefined };
    q.orderByChild = function (k) { q.order = k; return q; };
    q.equalTo = function (v) { q.equal = v; return q; };
    q.once = function () {
      reads.push({ path: q.path, order: q.order, equal: q.equal });
      if (world.refuse && world.refuse.indexOf(p) !== -1) {
        var err = new Error('permission_denied at /' + p + ': Client doesn\'t have permission to access the desired data.');
        err.code = 'PERMISSION_DENIED';
        return Promise.reject(err);
      }
      var v = world[p] === undefined ? null : world[p];
      return Promise.resolve({ val: function () { return v; } });
    };
    return q;
  }
  return { ref: ref };
}

/** Runs the page for one profile against one world; resolves with what it did. */
function run(profile, world) {
  var doc = pageDoc(), reads = [], navs = [], cards = [], loc = { href: '/portal/resume-bank' };
  doc.getElementById('page-status').textContent = 'Loading…';   // as in the page
  var ctx = { console: console, Promise: Promise, Object: Object, Array: Array, String: String, JSON: JSON, Math: Math, Date: Date, RegExp: RegExp };
  ctx.window = ctx; ctx.document = doc; ctx.location = loc;
  var db = stubDb(world, reads);
  ctx.firebase = { auth: function () { return { onAuthStateChanged: function () {} }; }, database: function () { return db; } };
  vm.createContext(ctx);
  vm.runInContext(AUTH, ctx, { filename: 'auth.js' });
  vm.runInContext(CORE, ctx, { filename: 'ops-core.js' });
  // As the real one: a pending sign-up is sent to the pending page (redirectByRole), and the profile still comes back.
  ctx.PortalAuth.requireAuth = function () { if (profile && profile.role === 'pending') loc.href = 'pending'; return Promise.resolve(profile); };
  ctx.PortalAuth.initNav = function (p) { navs.push(p); };
  ctx.ResumeCard = { mount: function (host, o) { cards.push({ host: host && host.id, uid: o.uid, me: o.me.uid, changed: o.changed }); return { busy: function () { return false; } }; } };
  if (PAGE) vm.runInContext(PAGE, ctx, { filename: 'resume-bank.js' });
  function settled() { return new Promise(function (r) { setTimeout(r, 20); }); }
  return settled().then(function () {
    return { doc: doc, reads: reads, navs: navs, loc: loc, cards: cards, changed: function () { cards[0].changed(); return settled(); } };
  });
}

function rows(doc) {
  var list = doc.getElementById('rb-list');
  return (list ? list.children : []).map(function (li) {
    return {
      name: li.all().filter(function (e) { return /stack-row-title/.test(e.className); }).map(function (e) { return e.textContent; })[0],
      meta: li.all().filter(function (e) { return e.parentNode && /stack-row-meta/.test(e.parentNode.className); }).map(function (e) { return e.textContent; }),
      links: li.all().filter(function (e) { return e.tagName === 'A'; }).map(function (e) { return [e.textContent, e.href, e.target, e.rel]; })
    };
  });
}

var brother = { uid: 'uB', role: 'member', status: 'active', name: 'Bo Brother' };
var profiles = {
  u1: { resumeBankOk: true, resumeUrl: 'https://drive.google.com/riley', major: 'Mechanical Engineering', gradTerm: 'S28',
    linkedin: 'https://www.linkedin.com/in/riley-sample', bio: 'BIO-SHOULD-NOT-SHOW', societies: 'SOCIETIES-SHOULD-NOT-SHOW' },
  u2: { resumeBankOk: true, resumeUrl: 'https://example.org/cv.pdf', major: '<b>Computer</b> Science', gradTerm: 'F27', linkedin: 'javascript:alert(1)' },
  u3: { resumeBankOk: true, resumeUrl: 'javascript:alert(1)', major: 'Civil' },
  u4: { resumeBankOk: false, resumeUrl: 'https://example.org/4' }
};
var directory = {
  u1: { name: 'Riley Sample', rollNumber: '501', status: 'active', positions: { scribe: true }, phone: '803-555-0101', schoolEmail: 'riley@example.edu' },
  u2: { name: '<img src=x onerror=alert(1)> Avery', rollNumber: '502', status: 'coop' },
  u3: { name: 'Cam Third' }, u4: { name: 'Dee Fourth' }
};

if (!PAGE) { fail++; console.log('FAIL: portal/js/resume-bank.js exists'); }

run(brother, { memberProfiles: profiles, directory: directory }).then(function (r) {
  eq('brother: reads the profiles through the resumeBankOk index (equal to true) and the directory, nothing else',
    r.reads.map(function (x) { return [x.path, x.order, x.equal]; }).sort(), [['directory', null, undefined], ['memberProfiles', 'resumeBankOk', true]]);
  eq('brother: the menus are built for him', r.navs.length, 1);
  eq('brother: one row per shared resume with an https link, in name order', rows(r.doc).map(function (x) { return x.name; }), ['<img src=x onerror=alert(1)> Avery', 'Riley Sample']);
  eq('brother: major and graduation in words on the meta line', rows(r.doc).map(function (x) { return x.meta; }),
    [['<b>Computer</b> Science · Graduation Fall 2027'], ['Mechanical Engineering · Graduation Spring 2028']]);
  eq('brother: links are the https resume (and a linkedin.com LinkedIn), new tab, noopener noreferrer; a bad LinkedIn is left out',
    rows(r.doc).map(function (x) { return x.links; }),
    [[['Resume ↗', 'https://example.org/cv.pdf', '_blank', 'noopener noreferrer']],
      [['Resume ↗', 'https://drive.google.com/riley', '_blank', 'noopener noreferrer'], ['LinkedIn ↗', 'https://www.linkedin.com/in/riley-sample', '_blank', 'noopener noreferrer']]]);
  ok('brother: each link names whose it is for a screen reader', r.doc.created.filter(function (e) { return e.tagName === 'A'; }).every(function (a) { return /^(Resume of|LinkedIn profile of) .+ \(opens in a new tab\)$/.test(a.getAttribute('aria-label') || ''); }));
  eq('brother: nothing is written as markup from data (innerHTML is never set)', r.doc.innerHtmlWrites, []);
  eq('brother: no element is made from a value (only li, div, span, p, a)', r.doc.created.map(function (e) { return e.tagName; }).filter(function (t) { return ['LI', 'DIV', 'SPAN', 'P', 'A'].indexOf(t) === -1; }), []);
  var text = r.doc.getElementById('rb-list').textContent;
  ok('brother: no phone, email, status, bio or societies on the page', ['803-555', 'example.edu', 'active', 'coop', 'BIO-SHOULD', 'SOCIETIES-SHOULD', 'scribe'].every(function (s) { return text.indexOf(s) === -1; }));
  ok('brother: the javascript: resume and the unticked one are not listed', text.indexOf('Cam Third') === -1 && text.indexOf('Dee Fourth') === -1);
  eq('brother: the card shows and says how many', [r.doc.getElementById('rb-card').classList.contains('hidden'), r.doc.getElementById('rb-count').textContent], [false, '2 resumes']);
  eq('brother: the loading line is cleared', r.doc.getElementById('page-status').textContent, '');
  eq('brother: one card, for their own resume', r.cards.map(function (c) { return [c.host, c.uid, c.me]; }), [['resume-card', 'uB', 'uB']]);
  return run({ uid: 'uP', role: 'member', status: 'pnm', name: 'Parker Pledge' }, { memberProfiles: profiles, directory: directory });
}).then(function (r) {
  eq('pledge: sees the bank like a brother (menus built, the same rows, stays on the page)',
    [r.loc.href, r.navs.length, rows(r.doc).map(function (x) { return x.name; })], ['/portal/resume-bank', 1, ['<img src=x onerror=alert(1)> Avery', 'Riley Sample']]);
  eq('pledge: has the card too', r.cards.map(function (c) { return c.uid; }), ['uP']);
  return run({ uid: 'uS', role: 'member', status: 'pending', name: 'Sky Status' }, { memberProfiles: profiles, directory: directory });
}).then(function (r) {
  eq('an account whose status is pending: sent to the portal home, nothing read, no list, no card', [r.loc.href, r.reads.length, r.doc.getElementById('rb-list').children.length, r.cards.length], ['/portal', 0, 0, 0]);
  return run({ uid: 'uPend', role: 'pending', status: 'pending', name: 'Penny Pending' }, { memberProfiles: profiles, directory: directory });
}).then(function (r) {
  eq('pending sign-up: left on his way to the pending page, no menus, nothing read, no list, no card',
    [r.loc.href, r.navs.length, r.reads.length, r.doc.getElementById('rb-list').children.length, r.cards.length], ['pending', 0, 0, 0, 0]);
  return run({ uid: 'uA', role: 'admin', status: 'alumnus', name: 'Ada Admin' }, { memberProfiles: { u1: profiles.u1 }, directory: directory });
}).then(function (r) {
  eq('alumnus admin: sees the bank; one resume reads 1 resume', [rows(r.doc).length, r.doc.getElementById('rb-count').textContent], [1, '1 resume']);
  return run(null, { memberProfiles: profiles, directory: directory });
}).then(function (r) {
  eq('no profile (signed out, sent to sign in by requireAuth): nothing read, nothing shown', [r.reads.length, r.navs.length, r.doc.getElementById('rb-list').children.length], [0, 0, 0]);
  return run(brother, { memberProfiles: profiles, directory: directory, refuse: ['memberProfiles'] });
}).then(function (r) {
  eq('refused read (rules not yet published): says the bank cannot be read yet, no card',
    [r.doc.getElementById('page-status').textContent, r.doc.getElementById('rb-card').classList.contains('hidden')], ['The resume bank cannot be read yet.', true]);
  eq('refused read: the card is there all the same', r.cards.length, 1);
  return run(brother, { memberProfiles: null, directory: directory });
}).then(function (r) {
  eq('empty bank: says nobody has shared one yet, no card',
    [r.doc.getElementById('page-status').textContent, r.doc.getElementById('rb-card').classList.contains('hidden')], ['No member has shared a resume yet.', true]);
  eq('empty bank: the card is there all the same', r.cards.length, 1);
  ok('the card sits above the list and its message, and no text sends anyone to the update page for a link', HTML.indexOf('id="resume-card"') > 0 && HTML.indexOf('id="resume-card"') < HTML.indexOf('id="page-status"') &&
    HTML.indexOf('id="page-status"') < HTML.indexOf('id="rb-card"') && !/semester update/.test(HTML));
  ok('the subtitle says members, pledges included, can share (not brothers)', /<p class="page-title-term">Resumes members chose to share<\/p>/.test(HTML));
  var world = { memberProfiles: { u1: profiles.u1 }, directory: directory };
  return run(brother, world).then(function (p) {
    function shown() { return [rows(p.doc).map(function (x) { return x.name; }), p.doc.getElementById('rb-count').textContent, p.doc.getElementById('rb-card').classList.contains('hidden'), p.doc.getElementById('page-status').textContent]; }
    world.memberProfiles = { u1: profiles.u1, u2: profiles.u2 };
    return p.changed().then(function () {
      eq('the card changed the bank: the list is read again', shown(), [['<img src=x onerror=alert(1)> Avery', 'Riley Sample'], '2 resumes', false, '']);
      world.memberProfiles = null;
      return p.changed();
    }).then(function () {
      eq('the last resume taken off: the list goes and the page says so', [shown()[2], shown()[3]], [true, 'No member has shared a resume yet.']);
      world.memberProfiles = { u1: profiles.u1 };
      return p.changed();
    }).then(function () {
      eq('and it comes back with the next one', shown(), [['Riley Sample'], '1 resume', false, '']);
      world.refuse = ['directory'];
      return p.changed();
    }).then(function () { eq('a list that cannot be read again is not left there as if it were current', [shown()[2], shown()[3]], [true, 'The resume bank cannot be read yet.']); });
  });
}).then(function () {
  return run(brother, { memberProfiles: profiles, directory: directory, refuse: ['directory'] });
}).then(function (r) {
  eq('directory refused: the same "cannot be read yet" line (no names, no rows)',
    [r.doc.getElementById('page-status').textContent, r.doc.getElementById('rb-list').children.length], ['The resume bank cannot be read yet.', 0]);
  ok('the page script is plain ES5 (no arrow functions, let, const, classes or template strings)',
    PAGE && !/=>|\blet\s|\bconst\s|\bclass\s|`/.test(PAGE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')));
  ok('the page loads its scripts at the cache number every portal page uses, the card and what it needs before the page',
    ['auth', 'ops-core', 'members-db', 'regent-mail', 'resume-card', 'resume-bank'].map(function (f) { return HTML.indexOf('js/' + f + '.js?v=' + PAGE_V + '"'); })
      .every(function (at, i, all) { return at > 0 && (i === 0 || at > all[i - 1]); }));
}).catch(function (e) { fail++; console.log('FAIL: the page threw: ' + (e && e.stack || e)); }).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
});
