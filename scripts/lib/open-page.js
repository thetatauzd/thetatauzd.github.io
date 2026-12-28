/**
 * Opens a real portal page for a test: its HTML on the small test DOM, the scripts it loads itself, in its own order, on an
 * in-memory database (memory-db.js). Sign-in is pretended: uid is the person, with users/{uid} from that database.
 *   open(page, db, uid, { search, now, auth }) -> the page: $(id), all(selector), text(id), hidden(id), click(id or element),
 *     and what it did: reads (the paths), warned, alert, asked (every confirm; answer(text) decides, yes without it), copied
 *     (the clipboard), went (location changes)
 *     later(ms) moves its clock on, which otherwise stands still
 *   instead: { 'regent-mail': { RegentMail: ... } }: what the page finds in place of one of its scripts
 *   before(box): called with the page's globals before its scripts run, to add what this has not (fetch, FileReader)
 *   now: the moment the page thinks it is (default February 20, 2027); auth: changes to the pretended PortalAuth
 *   globals: what the browser has besides, or in place of the usual: { localStorage: ..., setTimeout: ..., clearTimeout: ... }
 *   settle(): waits until everything the page started has finished
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./tiny-dom.js');
function src(rel) { return fs.readFileSync(path.join(__dirname, '..', '..', 'portal', rel), 'utf8'); }
function settle() { var n = 0; return new Promise(function (ok) { (function go() { if (++n > 40) ok(); else setImmediate(go); })(); }); }

function open(page, db, uid, o) {
  o = o || {};
  var html = src(page + '.html'), doc = { readyState: 'complete', visibilityState: 'visible' }, root = new DOM.El(doc, 'html', {}), pg = { db: db, reads: [], warned: [], keys: {}, asked: [], copied: [], went: [] };
  DOM.parseInto(doc, root, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(root, '#' + id)[0] || null; };
  doc.querySelectorAll = function (s) { return DOM.queryAll(root, s); }; doc.querySelector = function (s) { return DOM.queryAll(root, s)[0] || null; };
  doc.createElement = function (t) { return new DOM.El(doc, t, {}); }; doc.addEventListener = function (t, f) { pg.keys[t] = f; }; doc.body = root; doc.documentElement = {};
  var me = Object.assign({ uid: uid }, db.get('users/' + uid)), wrap = Object.assign({}, db, { ref: function (p) { pg.reads.push(p || ''); return db.ref(p); } }), database = function () { return wrap; };
  database.ServerValue = { TIMESTAMP: { '.sv': 'timestamp' } };
  var quiet = { log: function () {}, error: function () {}, warn: function (a, b) { pg.warned.push(a + ' ' + b); } };
  var loc = { search: o.search || '', hash: '', origin: 'https://www.thetatauzd.org', pathname: '/portal/' + page };
  Object.defineProperty(loc, 'href', { get: function () { return loc.origin + loc.pathname + loc.search; }, set: function (v) { pg.went.push(v); } });
  loc.replace = function (v) { pg.went.push(v); }; pg.loc = loc;
  var box = { console: quiet, document: doc, navigator: { clipboard: { writeText: function (t) { pg.copied.push(t); return Promise.resolve(); } } }, location: loc, URLSearchParams: URLSearchParams, setTimeout: setTimeout, clearTimeout: clearTimeout,
    firebase: { database: database }, confirm: function (m) { pg.asked.push(m); return pg.answer ? pg.answer(m) : true; }, prompt: function () { return 'why'; }, alert: function (m) { pg.alert = m; }, addEventListener: function (t, f) { pg.keys[t] = f; }, scrollTo: function () {},
    PortalAuth: Object.assign({ requirePerm: function () { return Promise.resolve(me); }, requireAuth: function () { return Promise.resolve(me); }, initNav: function () {}, canSubmit: function () { return true; }, canLogPd: function (p) { return p.status !== 'pnm'; }, isPledge: function (p) { return p.role !== 'admin' && p.status === 'pnm'; }, hasPerm: function (p, k) { return p.role === 'admin' || !!(p.perms || {})[k]; }, isMember: function (p) { return p.status !== 'pending'; }, cannotSubmitText: String, ROW_MORE: '', openRows: function () {},
      isOfficer: function (p) { return p.role === 'admin' || Object.keys(p.positions || {}).length > 0 || Object.keys(p.perms || {}).length > 0; }, loadFailed: function (e) { pg.error = e; } }, o.auth) };
  Object.assign(box, o.globals); box.window = box; vm.createContext(box);
  vm.runInContext('(function(N){var R=Date,T=R.parse(N);function D(a,b,c,d,e,f){var n=arguments.length;return n===0?new R(T):n===1?new R(a):new R(a,b,c,d||0,e||0,f||0)}D.prototype=R.prototype;D.parse=R.parse;D.UTC=R.UTC;D.now=function(){return T};Date=D;__later=function(ms){T+=ms}})(' + JSON.stringify(o.now || '2027-02-20T15:00:00Z') + ')', box);
  if (o.before) o.before(box);
  // The scripts the page itself loads, in its own order: one that is missing from the page is missing here too.
  (html.match(/src="(?:\.\.\/)?js\/[\w-]+\.js/g) || []).map(function (s) { return s.slice(5, -3).replace(/^js\//, ''); }).filter(function (f) { return f !== 'firebase-config' && f !== 'auth' && f !== 'wall'; }).forEach(function (f) { if (o.instead && o.instead[f]) Object.assign(box, o.instead[f]); else vm.runInContext(src(/^\.\./.test(f) ? f + '.js' : 'js/' + f + '.js'), box, { filename: f + '.js' }); });
  // The page's own start (tracker.html has it in the page).
  (html.match(/<script>([\s\S]*?)<\/script>/g) || []).forEach(function (t) { vm.runInContext(t.slice(8, -9), box, { filename: page + '.html' }); });
  pg.later = function (ms) { box.__later(ms); }; pg.ops = box.PortalOps; pg.$ = doc.getElementById; pg.all = doc.querySelectorAll; pg.text = function (id) { return pg.$(id).textContent; }; pg.hidden = function (id) { return pg.$(id).classList.contains('hidden'); };
  pg.click = function (el) { (typeof el === 'string' ? pg.$(el) : el).fire('click'); return settle(); };
  return settle().then(function () { if (pg.error) throw pg.error; return pg; });
}
module.exports = { open: open, settle: settle };
