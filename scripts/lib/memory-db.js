/**
 * An in-memory stand-in for the Firebase database, for the page tests: once, push, set, update, remove and transactions as
 * Firebase does them (a transaction asks with null first, then again with what is really there).
 *   db.live        true: on() goes on hearing of every write a page makes, as the real one does. Without it only the first answer comes
 *   db.stalled     true, or a function (kind, path): those calls wait until db.resume()
 *   db.early       true, with live: a page hears a write of its own that is stalled at once, and hears it taken back when it is refused, as
 *                  Firebase does. db.get shows it too: what the site itself has is what was there before
 *   db.fails       true, or a function (kind, path, value): those calls are refused (scripts/lib/rules.js, guard: by the real rules)
 *   db.loseAnswer  true, or a function (kind, path): the next such write arrives, but the page is told it did not, once.
 *                  That is what Firebase does to a transaction when the connection drops before the answer. For one tick
 *                  after that it still answers a read there from what it knew before the write, and so does this.
 */
'use strict';
function copy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }

function makeDb(world) {
  var store = copy(world) || {}, n = 0, waiting = [], ears = [], old = null, db = { live: false, stalled: false, early: false, fails: false, loseAnswer: false };
  function parts(p) { return String(p || '').split('/').filter(Boolean); }
  function is(rule, kind, path, value) { return typeof rule === 'function' ? rule(kind, path, value) : !!rule; }
  function strip(v) {   // no null, no empty object or list
    if (v === undefined) throw new Error('undefined in a write (Firebase refuses it)');
    if (v === null || typeof v !== 'object') return v;
    if (v['.sv'] === 'timestamp') return 1800000000000;
    var out = Array.isArray(v) ? [] : {}, any = false;
    Object.keys(v).forEach(function (k) { var c = strip(v[k]); if (c !== null) { out[k] = c; any = true; } });
    return any ? out : null;
  }
  db.get = function (p) { var o = store; parts(p).forEach(function (k) { o = o && typeof o === 'object' ? o[k] : undefined; }); return copy(o); };
  db.put = function (p, v) { var ps = parts(p), last = ps.pop(), o = store; ps.forEach(function (k) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }); v = strip(copy(v)); if (v === null) delete o[last]; else o[last] = v; };
  /** What a read of p gets: for one tick after a lost answer, what was there before the write. */
  function known(p) {
    if (!old || (p + '/').indexOf(old.path + '/') !== 0) return db.get(p);
    var o = old.was; parts(p.slice(old.path.length)).forEach(function (k) { o = o && typeof o === 'object' ? o[k] : undefined; }); return copy(o);
  }
  function tell(path) { ears.forEach(function (e) { if ((e.path + '/').indexOf(path + '/') === 0 || (path + '/').indexOf(e.path + '/') === 0 || !path) e.hear({ val: function () { return db.get(e.path); } }); }); }
  function when(kind, path, run, value) {
    var before = null;
    if (db.early && db.live && kind !== 'once' && is(db.stalled, kind, path)) { before = copy(store); run(); tell(path); }
    return new Promise(function (ok) { if (is(db.stalled, kind, path)) waiting.push(ok); else ok(); }).then(function () {
      var no = is(db.fails, kind, path, typeof value === 'function' ? value() : value);
      if (no && before) { store = before; tell(path); }
      if (no) throw new Error('PERMISSION_DENIED: Permission denied');
      var was = db.get(path), out = run();
      if (kind !== 'once' && is(db.loseAnswer, kind, path)) {
        db.loseAnswer = false;
        if (kind === 'transaction') { old = { path: path, was: was }; setImmediate(function () { old = null; }); }
        throw new Error('disconnect');
      }
      if (kind !== 'once' && db.live) tell(path);
      return out;
    });
  }
  db.resume = function () { db.stalled = false; waiting.splice(0).forEach(function (f) { f(); }); };
  db.ref = function (p) {
    p = parts(p).join('/');
    function set(v) { return when('set', p, function () { db.put(p, v); }, v); }
    return {
      limitToLast: function () { return db.ref(p); },   // a test holds few enough rows
      orderByChild: function (child) {
        var r = db.ref(p);
        r.equalTo = function (want) { return { once: function () { return r.once().then(function (s) { var v = s.val() || {}, out = {}; Object.keys(v).forEach(function (k) { if (v[k] && v[k][child] === want) out[k] = v[k]; }); return { val: function () { return strip(out); } }; }); } }; };
        return r;
      },
      once: function () { return when('once', p, function () { var v = known(p); return { val: function () { return v; }, exists: function () { return v !== null; }, forEach: function (f) { Object.keys(v || {}).forEach(function (k) { f({ key: k, val: function () { return v[k]; } }); }); } }; }); },
      on: function (type, f, no) { db.ref(p).once(type).then(function (s) { if (db.live) ears.push({ path: p, hear: f }); f(s); }, no || function () {}); return f; }, off: function () {},
      push: function (v) { var key = 'new' + (++n), r = db.ref(p + '/' + key), done = v === undefined ? null : r.set(v); return { key: key, set: r.set, then: function (a, b) { return done.then(a, b); }, catch: function (f) { return done.catch(f); } }; },
      set: set, remove: function () { return set(null); },
      update: function (u) { return when('update', p, function () { Object.keys(u).forEach(function (k) { db.put(p + '/' + k, u[k]); }); }, u); },
      transaction: function (f) { return when('transaction', p, function () { var real = db.get(p), v = f(null); if (v !== undefined && real !== null) v = f(real); if (v !== undefined) db.put(p, v); return { committed: v !== undefined, snapshot: { exists: function () { return db.get(p) !== null; } } }; }, function () { var real = db.get(p), v = f(null); if (v !== undefined && real !== null) v = f(real); return v === undefined ? real : v; }); }
    };
  };
  return db;
}
makeDb.copy = copy;
module.exports = makeDb;
