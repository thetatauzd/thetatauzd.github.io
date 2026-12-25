/**
 * The regent@ script exactly as scripts/regent-script.js prints it, in a sandbox with pretended Google services and a pretended
 * database with invented people: nothing touches Google, Firebase or a real inbox. gateway(options) -> post(body), send, read,
 * to(): the addresses that got something, and mail, props, logs, quota to look at or change. For regent-gateway-tests.js and
 * email-page-tests.js.
 */
'use strict';
var vm = require('vm'), SRC = require('../regent-script.js').script(), DECK = 'https://docs.google.com/presentation/d/deckdeckdeckdeckdeckdeck01/edit';

function minutes(more) { return Object.assign({ title: 'Chapter 2', date: '2027-01-24', present: 3, active: 4, publishedAt: '2027-01-25T10:00:00Z', publishedBy: 'SC', sections: { regent: 'Hello <b>all</b>' } }, more); }
function world() {
  return {
    users: { SC: { name: 'Sam Scribe', email: 'sam@example.com', status: 'active', role: 'brother', perms: { attendance: true } }, AD: { name: 'Ada Admin', email: 'ada@example.com', status: 'active', role: 'admin' },
      B1: { name: 'Ben Example', email: 'ben@example.com', status: 'active', role: 'brother' }, B2: { name: 'Same Inbox', email: 'BEN@example.com', status: 'active', role: 'brother' }, CO: { name: 'Cora Coop', email: 'cora@example.com', status: 'coop', role: 'brother' }, AB: { name: 'Abe Abroad', email: 'abe@example.com', status: 'abroad', role: 'brother' },
      PN: { name: 'Pat Pledge', email: 'pat@example.com', status: 'pnm', role: 'pnm' }, AL: { name: 'Al Alum', email: 'al@example.com', status: 'alumnus', role: 'brother' }, PD: { name: 'Pia Pending', email: 'pia@example.com', status: 'pending', role: 'pending' }, OD: { name: 'Odd Record', email: 'odd@example.com', status: 'active', role: 'pending' }, NO: { name: 'No Email', status: 'active', role: 'brother' }, BA: { name: 'Bad', email: 'a@example.com, b@example.com', status: 'active', role: 'brother' } },
    settings: { currentTerm: 'S27' }, terms: { S27: { status: 'active' } }, minutes: { S27: { m1: minutes() } }, minutesDrafts: { S27: { d1: { title: 'Draft', sections: { regent: 'Not ready' } } } }
  };
}
/** o: { db, sheets: deck json or status code, quota, refuse(to), slow (ms per email), storeFails [which writes of a property fail] } */
function gateway(o) {
  var w = Object.assign({ db: world(), quota: 1500, props: {}, mail: [], fetched: [], logs: [], locked: false, clock: 0 }, o);
  function answer(code, body) { return { getResponseCode: function () { return code; }, getContentText: function () { return typeof body === 'string' ? body : JSON.stringify(body); } }; }
  function get(p) { return p.split('/').reduce(function (n, k) { return n && n[k] !== undefined ? n[k] : null; }, w.db); }
  /** The rules that matter here: a user reads himself; attendance and admin read users, drafts and minutes; members settings and terms. */
  function may(uid, p) { var u = w.db.users[uid] || {}, big = u.role === 'admin' || (u.perms || {}).attendance; return p === 'users/' + uid || (/^(settings|terms)\b/.test(p) ? u.role !== 'pending' : !!big); }
  function fetchOne(url, q) {
    w.fetched.push(url);
    if (/identitytoolkit/.test(url)) { var t = JSON.parse(q.payload).idToken, uid = /^tok-(\w+)$/.exec(t); return uid ? answer(200, { users: [{ localId: uid[1], email: (w.db.users[uid[1]] || {}).email || 'new@example.com' }] }) : answer(400, {}); }
    var m = /^https:\/\/thetatauzd-2ab25-default-rtdb\.firebaseio\.com\/(.+)\.json\?auth=tok-(\w+)$/.exec(url);
    if (m) return w.dbDown ? answer(503, '') : may(m[2], m[1]) ? answer(200, JSON.stringify(get(m[1]))) : answer(401, {});
    throw new Error('unexpected address ' + url);
  }
  function slidesOne(q) {
    w.fetched.push(q.url); if (q.headers.Authorization !== 'Bearer ya29.secret') throw new Error('no authorization');
    if (/\/thumbnail\?/.test(q.url)) return w.noPictures ? answer(429, {}) : answer(200, { contentUrl: 'https://pictures.example.com/' + /pages\/([^/]+)\//.exec(q.url)[1] });
    return typeof w.deck === 'number' ? answer(w.deck, w.deckBody || {}) : answer(200, w.deck);
  }
  var box = { console: { log: function (t) { w.logs.push(String(t)); }, warn: function (t) { w.logs.push(String(t)); }, error: function (t) { w.logs.push(String(t)); } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: function (t) { return { setMimeType: function () { return { text: t }; } }; } },
    UrlFetchApp: { fetch: fetchOne, fetchAll: function (list) { return list.map(slidesOne); } }, ScriptApp: { AuthMode: { FULL: 'FULL' }, requireAllScopes: function (m) { w.asked = m; }, getOAuthToken: function () { return 'ya29.secret'; } }, Session: { getEffectiveUser: function () { return { getEmail: function () { return 'regent@thetatauzd.org'; } }; } },
    LockService: { getScriptLock: function () { return { tryLock: function () { if (w.locked) return false; w.locked = true; return true; }, releaseLock: function () { w.locked = false; } }; } },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return k in w.props ? w.props[k] : null; }, setProperty: function (k, v) { w.writes = (w.writes || 0) + 1; if (v.length > 9000 || (w.storeFails || []).indexOf(w.writes) !== -1) throw new Error('too big'); w.props[k] = v; }, getProperties: function () { return Object.assign({}, w.props); }, deleteProperty: function (k) { delete w.props[k]; } }; } },
    MailApp: { getRemainingDailyQuota: function () { return w.quota; }, sendEmail: function (x) { w.clock += w.slow || 0; if (w.refuse && w.refuse(x.to)) throw new Error(w.refuse(x.to)); if (w.quota < 1) throw new Error('Service invoked too many times for one day: email.'); w.quota--; w.mail.push(x); } } };
  vm.createContext(box); vm.runInContext('(function(){var n=Date.now;Date.now=function(){return n()+__clock()}})()', Object.assign(box, { __clock: function () { return w.clock; } }));
  vm.runInContext(SRC, box, { filename: 'regent-script' });
  w.box = box; w.post = function (body) { return JSON.parse(box.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text); };
  w.send = function (who, more) { return w.post(Object.assign({ action: 'sendMinutes', idToken: 'tok-' + who, term: 'S27', id: 'm1' }, more)); };
  w.read = function (who, address) { return w.post({ action: 'readSlides', idToken: 'tok-' + who, slides: address || DECK }); };
  w.to = function () { return w.mail.map(function (x) { return x.to; }); };
  return w;
}
module.exports = { gateway: gateway, minutes: minutes };
