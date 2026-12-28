/**
 * What the Firebase database would let somebody do, worked out from firebase-database.rules.json, for the tests:
 *   judge(db, who, writes)   would it take this update? { ok, why: the rules that refused it }
 *   canRead(db, who, path)   may this person read that path?
 *   guard(db, who)           makes the in-memory database (memory-db.js) refuse what the rules refuse, for the page tests
 * Used by scripts/rules-check.js, which explains what each part stands for.
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var R = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'firebase-database.rules.json'), 'utf8')).rules;
var PRELUDE = 'String.prototype.matches = function (re) { return re.test(String(this)); };' +
  'String.prototype.beginsWith = function (x) { return String(this).indexOf(x) === 0; };';
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function segs(p) { return String(p).split('/').filter(Boolean); }
function getAt(tree, ps) {
  var cur = tree;
  for (var i = 0; i < ps.length; i++) { if (!isObj(cur)) return undefined; cur = cur[ps[i]]; }
  return cur === null ? undefined : cur;
}
function prune(v) {   // the database keeps no null and no empty object, and a list as an object with the keys 0, 1, 2
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'object') return v;
  var out = {}, any = false;
  Object.keys(v).forEach(function (k) { var c = prune(v[k]); if (c !== undefined) { out[k] = c; any = true; } });
  return any ? out : undefined;
}
function setAt(tree, ps, value) {
  var top = clone(tree) || {}, cur = top;
  for (var i = 0; i < ps.length - 1; i++) { if (!isObj(cur[ps[i]])) cur[ps[i]] = {}; cur = cur[ps[i]]; }
  cur[ps[ps.length - 1]] = clone(value);
  return prune(top) || {};
}
/** A snapshot of `tree` at path ps that also has parent(). */
function tsnap(tree, ps) {
  var v = getAt(tree, ps), present = v !== undefined;
  var s = {
    val: function () { return present ? clone(v) : null; },
    exists: function () { return present; },
    child: function (p) { return tsnap(tree, ps.concat(segs(p))); },
    parent: function () { return tsnap(tree, ps.slice(0, -1)); },
    hasChild: function (p) { return s.child(p).exists(); },
    hasChildren: function (ks) {
      if (!isObj(v)) return false;
      for (var i = 0; ks && i < ks.length; i++) if (!s.child(ks[i]).exists()) return false;
      return true;
    },
    isString: function () { return typeof v === 'string'; },
    isNumber: function () { return typeof v === 'number'; },
    isBoolean: function () { return typeof v === 'boolean'; }
  };
  return s;
}
/** The server time rules see as `now` (ms). Fixed so the update window checks do not depend on the clock. */
var NOW = Date.parse('2026-12-15T12:00:00.000Z');
function evalAt(rule, auth, oldRoot, newRoot, ps, vars) {
  if (typeof rule === 'boolean') return rule;
  var box = { auth: auth, now: NOW, root: tsnap(oldRoot, []), data: tsnap(oldRoot, ps), newData: tsnap(newRoot, ps) };
  Object.keys(vars).forEach(function (k) { box[k] = vars[k]; });
  try { return vm.runInNewContext(PRELUDE + '\n(' + rule + ')', box) === true; } catch (e) { return false; }   // an error refuses
}
function ruleChild(node, key) {   // a named key wins over a $wildcard sibling
  if (!isObj(node)) return null;
  if (key.charAt(0) !== '$' && Object.prototype.hasOwnProperty.call(node, key)) return { node: node[key], bind: null };
  var w = Object.keys(node).filter(function (k) { return k.charAt(0) === '$'; })[0];
  return w ? { node: node[w], bind: w } : null;
}
/** Would the database take this update? writes: { path: value } at the root; who: a uid of db.users or null.
 * Returns { ok, why: the rules that refused it }. */
function judge(db, who, writes) {
  var auth = who ? { uid: who, token: { email: who.toLowerCase() + '@example.com' } } : null;
  var newRoot = db, why = [];
  Object.keys(writes).forEach(function (p) { newRoot = setAt(newRoot, segs(p), writes[p]); });
  function refuse(r) { if (why.indexOf(r) === -1) why.push(r); }
  function below(node, vars, ps) {
    var v = getAt(newRoot, ps);
    if (!isObj(v)) return;
    Object.keys(v).forEach(function (k) {
      var m = ruleChild(node, k); if (!m || !isObj(m.node)) return;
      var cv = vars, cps = ps.concat([k]);
      if (m.bind) { cv = clone(vars); cv[m.bind] = k; }
      if (m.node['.validate'] !== undefined && !evalAt(m.node['.validate'], auth, db, newRoot, cps, cv)) refuse('/' + cps.join('/') + ' .validate');
      below(m.node, cv, cps);
    });
  }
  Object.keys(writes).forEach(function (p) {
    var ps = segs(p), node = R, vars = {}, granted = false;
    for (var i = 0; i <= ps.length && isObj(node); i++) {
      var here = ps.slice(0, i);
      if (!granted && node['.write'] !== undefined && evalAt(node['.write'], auth, db, newRoot, here, vars)) granted = true;
      if (node['.validate'] !== undefined && getAt(newRoot, here) !== undefined && !evalAt(node['.validate'], auth, db, newRoot, here, vars)) refuse('/' + here.join('/') + ' .validate');
      if (i === ps.length) { below(node, vars, here); break; }
      var m = ruleChild(node, ps[i]);
      if (!m) break;
      if (m.bind) { vars = clone(vars); vars[m.bind] = ps[i]; }
      node = m.node;
    }
    if (!granted) refuse('no .write grants /' + ps.join('/'));
  });
  return { ok: why.length === 0, why: why };
}
/** Would the database let `who` read path p? Like Firebase: the first .read on the way down from the root that grants
 * it allows it (a grant cascades to everything below); a rule further down never grants a read of its parent. */
function canRead(db, who, p) {
  var auth = who ? { uid: who, token: { email: who.toLowerCase() + '@example.com' } } : null;
  var ps = segs(p), node = R, vars = {};
  for (var i = 0; i <= ps.length && isObj(node); i++) {
    if (node['.read'] !== undefined && evalAt(node['.read'], auth, db, db, ps.slice(0, i), vars)) return true;
    if (i === ps.length) break;
    var m = ruleChild(node, ps[i]);
    if (!m) break;
    if (m.bind) { vars = clone(vars); vars[m.bind] = ps[i]; }
    node = m.node;
  }
  return false;
}
/** db: a memory-db. Every read and write a page makes is judged for `who`; what is refused is kept in the list this returns. */
function guard(db, who) {
  var refused = [];
  db.fails = function (kind, p, value) {
    var r = kind === 'once' ? { ok: canRead(db.get(''), who, p), why: ['read'] } : judge(db.get(''), who, writesOf(kind, p, value));
    if (!r.ok) refused.push(kind + ' ' + p + ': ' + r.why.join('; '));
    return !r.ok;
  };
  return refused;
}
function writesOf(kind, p, value) {
  if (kind !== 'update') { var one = {}; one[p] = value === undefined ? null : value; return one; }
  var out = {}; Object.keys(value || {}).forEach(function (k) { out[(p ? p + '/' : '') + k] = value[k]; }); return out;
}
module.exports = { PRELUDE: PRELUDE, NOW: NOW, clone: clone, isObj: isObj, segs: segs, getAt: getAt, prune: prune, setAt: setAt, tsnap: tsnap, evalAt: evalAt, ruleChild: ruleChild, judge: judge, canRead: canRead, guard: guard };
