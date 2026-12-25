/**
 * The regent@ script exactly as scripts/regent-script.js prints it, in a sandbox with pretended Google services and a pretended
 * database with invented people: nothing touches Google, Firebase or a real inbox. gateway(options) -> post(body), send, read,
 * to(): the addresses that got something, and mail, props, logs, quota to look at or change. quota: how many the script may
 * still send; what it counts for that is kept apart from props, in counted. For regent-gateway-tests.js and email-page-tests.js.
 * gmail(request, w): the pretended Gmail, for weekly-email-tests.js too. It takes the raw message apart and is strict about it.
 */
'use strict';
var vm = require('vm'), SRC = require('../regent-script.js').script(), DECK = 'https://docs.google.com/presentation/d/deckdeckdeckdeckdeckdeck01/edit';

var GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
function check(ok, what) { if (!ok) throw new Error('a broken email: ' + what); }
/** A raw message -> { to, subject, body, htmlBody, name, from, replyTo }, and cc or bcc if there is one. */
function readMail(raw) {
  check(/^[\w-]+=*$/.test(raw), 'not base64 for the web');
  var text = Buffer.from(raw, 'base64url').toString('utf8'), cut = text.indexOf('\r\n\r\n'), head = {}, out = {}, edge, parts;
  check(cut > 0 && !/[^\r]\n|\r[^\n]/.test(text) && /^[\x20-\x7e\r\n]*$/.test(text), 'a bare line break, or a sign that is not plain');
  text.slice(0, cut).replace(/\r\n (?=\S)/g, ' ').split('\r\n').forEach(function (l) {
    var m = /^([A-Za-z-]+): (.*)$/.exec(l); check(m && !(m[1].toLowerCase() in head), 'header ' + l); head[m[1].toLowerCase()] = m[2];
  });
  check(text.split('\r\n').every(function (l) { return l.length < 200; }), 'a line that is too long');
  check(Object.keys(head).sort().join() === 'content-type,from,mime-version,reply-to,subject,to' || head.cc || head.bcc, 'headers ' + Object.keys(head));
  edge = /^multipart\/alternative; boundary="([^"]+)"$/.exec(head['content-type'])[1];
  parts = text.slice(cut + 2).split('\r\n--' + edge); check(parts.length === 4 && parts[0] === '' && parts[3] === '--\r\n', 'parts');
  ['text/plain', 'text/html'].forEach(function (type, i) {
    var m = /^\r\nContent-Type: (\S+); charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+\/=\r\n]*)$/.exec(parts[i + 1]);
    check(m && m[1] === type && m[2].split('\r\n').every(function (l) { return l.length <= 76; }), type); var said = Buffer.from(m[2], 'base64').toString('utf8'); check(!/[^\r]\n|^\n|\r(?!\n)/.test(said), 'line breaks'); out[i ? 'htmlBody' : 'body'] = said.replace(/\r\n/g, '\n');
  });
  out.to = head.to; out.replyTo = head['reply-to']; out.from = /^(.*) <(\S+)>$/.exec(head.from)[2]; out.name = /^(.*) <(\S+)>$/.exec(head.from)[1];
  out.subject = /=\?/.test(head.subject) ? head.subject.split(' ').map(function (p) { var m = /^=\?UTF-8\?B\?([A-Za-z0-9+\/=]+)\?=$/.exec(p), t = m && Buffer.from(m[1], 'base64'); check(m && p.length <= 75 && t.toString('utf8').indexOf('\ufffd') === -1, 'subject ' + p); return t.toString('utf8'); }).join('') : head.subject;
  ['cc', 'bcc'].forEach(function (k) { if (head[k]) out[k] = head[k]; });
  return out;
}
/** w: { mail, refuse(to) }, or take(message) for a world that decides itself: it gives back why not. A refusal that speaks of a limit is a 429, as Gmail does it. */
function gmail(q, w) {
  check(q.method === 'post' && q.contentType === 'application/json' && /^Bearer ya29\.\S+$/.test(q.headers.Authorization) && q.muteHttpExceptions && q.timeoutSeconds === 30, 'request');
  var m = readMail(JSON.parse(q.payload).raw), no = w.take ? w.take(m) : w.refuse && w.refuse(m.to), code = !no ? 200 : /limit|too many/i.test(no) ? 429 : 400;
  if (!no) w.mail.push(m);
  return { getResponseCode: function () { return code; }, getContentText: function () { return JSON.stringify(no ? { error: { code: code, message: no } } : { id: 'x', labelIds: ['SENT'] }); } };
}
/** Utilities, as far as they are used. sleep(ms) only moves the clock of the pretended world. */
function utilities(sleep) {
  function b64(text, set, how) { if (set !== 'UTF_8' || typeof text !== 'string') throw new Error('which letters?'); return Buffer.from(text, 'utf8').toString(how); }
  return { Charset: { UTF_8: 'UTF_8' }, sleep: sleep, base64Encode: function (t, s) { return b64(t, s, 'base64'); }, base64EncodeWebSafe: function (t, s) { return b64(t, s, 'base64').replace(/\+/g, '-').replace(/\//g, '_'); } };
}

function minutes(more) { return Object.assign({ title: 'Chapter 2', date: '2027-01-24', present: 3, active: 4, publishedAt: '2027-01-25T10:00:00Z', publishedBy: 'SC', sections: { regent: 'Hello <b>all</b>' } }, more); }
function world() {
  return {
    users: { SC: { name: 'Sam Scribe', email: 'sam@example.com', status: 'active', role: 'brother', perms: { attendance: true } }, AD: { name: 'Ada Admin', email: 'ada@example.com', status: 'active', role: 'admin' },
      B1: { name: 'Ben Example', email: 'ben@example.com', status: 'active', role: 'brother' }, B2: { name: 'Same Inbox', email: 'BEN@example.com', status: 'active', role: 'brother' }, CO: { name: 'Cora Coop', email: 'cora@example.com', status: 'coop', role: 'brother' }, AB: { name: 'Abe Abroad', email: 'abe@example.com', status: 'abroad', role: 'brother' },
      PN: { name: 'Pat Pledge', email: 'pat@example.com', status: 'pnm', role: 'pnm' }, AL: { name: 'Al Alum', email: 'al@example.com', status: 'alumnus', role: 'brother' }, PD: { name: 'Pia Pending', email: 'pia@example.com', status: 'pending', role: 'pending' }, OD: { name: 'Odd Record', email: 'odd@example.com', status: 'active', role: 'pending' }, NO: { name: 'No Email', status: 'active', role: 'brother' }, BA: { name: 'Bad', email: 'a@example.com, b@example.com', status: 'active', role: 'brother' } },
    settings: { currentTerm: 'S27' }, terms: { S27: { status: 'active' } }, minutes: { S27: { m1: minutes() } }, minutesDrafts: { S27: { d1: { title: 'Draft', sections: { regent: 'Not ready' } } } }
  };
}
/** o: { db, sheets: deck json or status code, quota, refuse(to), slow (ms per email), storeFails [which writes of a property fail], countFails } */
function gateway(o) {
  var w = Object.assign({ db: world(), counted: null, props: {}, mail: [], fetched: [], logs: [], locked: false, clock: 0 }, o, { quota: undefined });
  function answer(code, body) { return { getResponseCode: function () { return code; }, getContentText: function () { return typeof body === 'string' ? body : JSON.stringify(body); } }; }
  function get(p) { return p.split('/').reduce(function (n, k) { return n && n[k] !== undefined ? n[k] : null; }, w.db); }
  /** The rules that matter here: a user reads himself; attendance and admin read users, drafts and minutes; members settings and terms. */
  function may(uid, p) { var u = w.db.users[uid] || {}, big = u.role === 'admin' || (u.perms || {}).attendance; return p === 'users/' + uid || (/^(settings|terms)\b/.test(p) ? u.role !== 'pending' : !!big); }
  function fetchOne(url, q) {
    w.fetched.push(url); if (url === GMAIL) { w.clock += w.slow || 0; return gmail(q, w); }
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
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return k === 'sentByHour' ? w.counted : k in w.props ? w.props[k] : null; }, setProperty: function (k, v) { if (k === 'sentByHour') { if (w.countFails) throw new Error('too big'); w.counted = v; return; } w.writes = (w.writes || 0) + 1; if (v.length > 9000 || (w.storeFails || []).indexOf(w.writes) !== -1) throw new Error('too big'); w.props[k] = v; }, getProperties: function () { return Object.assign(w.counted ? { sentByHour: w.counted } : {}, w.props); }, deleteProperty: function (k) { delete w.props[k]; } }; } },
    Gmail: {}, Utilities: utilities(function (ms) { w.slept = (w.slept || 0) + 1; w.clock += ms; }) };
  vm.createContext(box); vm.runInContext('(function(){var n=Date.now;Date.now=function(){return n()+__clock()}})()', Object.assign(box, { __clock: function () { return w.clock; } }));
  vm.runInContext(SRC, box, { filename: 'regent-script' });
  Object.defineProperty(w, 'quota', { get: function () { return box.emailsLeft(); }, set: function (n) { var h = {}; h[Math.floor((Date.now() + w.clock) / 36e5)] = box.MAX_A_DAY - n; w.counted = JSON.stringify(h); } });
  if (o && 'quota' in o) w.quota = o.quota;
  w.box = box; w.post = function (body) { return JSON.parse(box.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text); };
  w.send = function (who, more) { return w.post(Object.assign({ action: 'sendMinutes', idToken: 'tok-' + who, term: 'S27', id: 'm1' }, more)); };
  w.read = function (who, address) { return w.post({ action: 'readSlides', idToken: 'tok-' + who, slides: address || DECK }); };
  w.to = function () { return w.mail.map(function (x) { return x.to; }); };
  return w;
}
module.exports = { gateway: gateway, minutes: minutes, gmail: gmail, GMAIL: GMAIL, utilities: utilities };
