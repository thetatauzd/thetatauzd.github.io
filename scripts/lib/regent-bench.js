/**
 * The regent@ script exactly as scripts/regent-script.js prints it, in a sandbox with pretended Google services and a pretended
 * database with invented people: nothing touches Google, Firebase or a real inbox. gateway(options) -> post(body), send, read,
 * to(): the addresses that got something, and mail, props, logs, quota to look at or change. quota: how many the script may
 * still send; what it counts for that is kept apart from props, in counted. For regent-gateway-tests.js and email-page-tests.js.
 * gmail(request, w): the pretended Gmail, for weekly-email-tests.js too. It takes the raw message apart and is strict about it.
 * drive(address, request, w): the pretended Drive, for regent-resume-tests.js. resume(who, pdf, more) and unresume(who, more) are
 * the two actions, opens(link) what somebody without any sign-in gets to see.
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
var FOLDER = 'application/vnd.google-apps.folder', TYPE = 'application/json; charset=UTF-8';
/** What Google sends of an object for that ?fields=: only what was asked for, and an error for a field that does not exist. */
function pick(o, fields) {
  if (Array.isArray(o)) return o.map(function (x) { return pick(x, fields); });
  return fields.match(/[^,()]+(?:\((?:[^()]|\([^()]*\))*\))?/g).reduce(function (out, f) {
    var m = /^(\w+)(?:\((.*)\))?$/.exec(f); if (!m || !(m[1] in o)) throw { code: 400, reason: 'invalidParameter' };
    out[m[1]] = m[2] ? pick(o[m[1]], m[2]) : o[m[1]]; return out;
  }, {});
}
/** The two parts of an upload -> { meta, text: what the file holds then }. */
function readUpload(q) {
  var edge = /^multipart\/related; boundary=([\w-]{1,70})$/.exec(q.contentType)[1], parts = ('\r\n' + q.payload).split('\r\n--' + edge), a, b;
  check(parts.length === 4 && parts[0] === '' && /^--(\r\n)?$/.test(parts[3]) && q.payload.length < 5e7, 'the parts of an upload');
  a = /^\r\n([^]*?)\r\n\r\n([^]*)$/.exec(parts[1]); b = /^\r\n([^]*?)\r\n\r\n/.exec(parts[2]); check(a && b && a[1] === 'Content-Type: ' + TYPE, 'the heads of an upload');
  b = [b[1].split('\r\n'), parts[2].slice(b[0].length)]; check(b[0][0] === 'Content-Type: application/pdf' && b[0].length < 3, 'the head of the file');
  return { meta: JSON.parse(a[2]), text: b[0][1] === 'Content-Transfer-Encoding: base64' ? Buffer.from(b[1], 'base64').toString('latin1') : b[1] };
}
/** w.files: id -> { id, name, mimeType, parents, appProperties, permissions, trashed, modifiedTime, text }. w.drove: what was done, in order.
    w.broken: requests that make no sense, for a check that there were none, since the script may take their error for a silent Drive.
    w.driveSays(what) answers in its place: { code, reason, message }, 'dead' (nothing happened) or 'lost' (it happened, only the answer did not come). */
function drive(url, q, w) {
  var u = new URL(url), ask = {}, m = /^\/(upload\/)?drive\/v3\/files(?:\/([\w-]+))?(\/permissions)?(?:\/(\w+))?$/.exec(u.pathname), files = w.files, f, what, x, no;
  function refuse(code, reason) { throw { code: code, reason: reason }; }
  function inTrash(y) { return y.trashed || y.parents.some(function (p) { return !!files[p] && inTrash(files[p]); }); }
  function seen(y) { return Object.assign({}, y, { trashed: inTrash(y) }); }
  function reply(code, body) { return { getResponseCode: function () { return code; }, getContentText: function () { return body === undefined ? '' : JSON.stringify(body); } }; }
  function make(meta, text) {
    Object.keys(meta).forEach(function (k) { if (['name', 'mimeType', 'parents', 'appProperties'].indexOf(k) === -1) refuse(400, 'invalid'); });
    (meta.parents || []).forEach(function (p) { if (!files[p]) refuse(404, 'notFound'); if (files[p].mimeType !== FOLDER) refuse(403, 'parentNotAFolder'); });
    Object.keys(meta.appProperties || {}).forEach(function (k) { if (Buffer.byteLength(k + meta.appProperties[k]) > 124) refuse(400, 'invalid'); });
    var id = 'file' + (Object.keys(files).length + 1) + '_abcdefghijklmnop';
    return (files[id] = Object.assign({ parents: ['root'], appProperties: {}, permissions: [{ id: 'owner1', type: 'user', role: 'owner' }], trashed: false, modifiedTime: ++w.edits, text: text }, meta, { id: id }));
  }
  function act() {
    if (m[2] && !files[m[2]]) refuse(404, 'notFound');
    if (what === 'list') {
      x = /^appProperties has \{ key='(\w+)' and value='((?:[^'\\]|\\['\\])*)' \}( and trashed = false)?$/.exec(ask.q); if (!x) refuse(400, 'invalid');
      x = Object.keys(files).map(function (id) { return seen(files[id]); }).filter(function (y) { return !(x[3] && y.trashed) && y.appProperties[x[1]] === x[2].replace(/\\(.)/g, '$1'); });
      if (ask.orderBy) { if (ask.orderBy !== 'modifiedTime desc') refuse(400, 'invalid'); x.sort(function (a, b) { return b.modifiedTime - a.modifiedTime; }); }
      return { files: x };
    }
    if (what === 'folder') { x = JSON.parse(q.payload); check(x.mimeType === FOLDER, 'only a folder is made without a file'); return make(x); }
    if (what === 'create') { x = readUpload(q); return make(x.meta, x.text); }
    if (what === 'update') { x = readUpload(q); if ('parents' in x.meta) refuse(403, 'fieldNotWritable'); return Object.assign(f, x.meta, { text: x.text, modifiedTime: ++w.edits }); }
    if (what === 'trash') { x = JSON.parse(q.payload); check(JSON.stringify(x) === '{"trashed":true}', 'only the trash is asked for'); return Object.assign(f, x); }
    if (what === 'share') { x = JSON.parse(q.payload); if (JSON.stringify(x) !== '{"type":"anyone","role":"reader"}') refuse(400, 'invalidSharingRequest'); x.id = 'anyoneWithLink'; f.permissions = f.permissions.filter(function (p) { return p.id !== x.id; }).concat(x); return x; }
    if (what === 'unshare') { if (!f.permissions.some(function (p) { return p.id === m[4]; })) refuse(404, 'notFound'); f.permissions = f.permissions.filter(function (p) { return p.id !== m[4]; }); return; }
    return what === 'permissions' ? { permissions: f.permissions } : seen(f);
  }
  u.searchParams.forEach(function (v, k) { check(['q', 'fields', 'orderBy', 'uploadType'].indexOf(k) !== -1 && !(k in ask), 'what Drive is asked: ' + k); ask[k] = v; });
  check(m && q.headers.Authorization === 'Bearer ya29.secret' && q.muteHttpExceptions === true, 'a request to Drive: ' + url); f = files[m[2]];
  what = m[1] ? { post: !m[2] && 'create', patch: m[2] && 'update' }[q.method] : m[4] ? q.method === 'delete' && 'unshare' : m[3] ? { get: 'permissions', post: 'share' }[q.method] : m[2] ? { get: 'get', patch: 'trash' }[q.method] : { get: 'list', post: 'folder' }[q.method];
  check(what && !!q.payload === /^(folder|create|update|share|trash)$/.test(what) && (ask.uploadType === 'multipart') === !!m[1] && (m[1] || (q.contentType || 'application/json') === 'application/json'), 'a request to Drive: ' + q.method + ' ' + url);
  check(w.userLocked, 'Drive without the lock'); w.drove.push(what);
  no = w.driveSays && w.driveSays(what, m[2]);
  if (no === 'dead') throw new Error('Address unavailable: ' + url);
  try { if (no && no !== 'lost') throw no; x = act(); } catch (e) { if (!e.code) throw e; return reply(e.code, { error: { code: e.code, message: e.message || 'File not found: ' + m[2] + '.', errors: [{ domain: 'global', reason: e.reason }] } }); }
  if (no === 'lost') throw new Error('Timeout: ' + url);
  if (what === 'unshare') return reply(204);
  try { return reply(200, pick(x, ask.fields || 'id')); } catch (e) { return reply(e.code, { error: { code: e.code, errors: [{ reason: e.reason }] } }); }
}
/** Utilities, as far as they are used. sleep(ms) only moves the clock of the pretended world. */
function utilities(sleep) {
  function b64(text, set, how) { if (set !== 'UTF_8' || typeof text !== 'string') throw new Error('which letters?'); return Buffer.from(text, 'utf8').toString(how); }
  return { Charset: { UTF_8: 'UTF_8' }, sleep: sleep, base64Encode: function (t, s) { return b64(t, s, 'base64'); }, base64EncodeWebSafe: function (t, s) { return b64(t, s, 'base64').replace(/\+/g, '-').replace(/\//g, '_'); } };
}

function minutes(more) { return Object.assign({ title: 'Chapter 2', date: '2027-01-24', present: 3, active: 4, publishedAt: '2027-01-25T10:00:00Z', publishedBy: 'SC', sections: { regent: 'Hello <b>all</b>' } }, more); }
function world() {
  var db = {
    users: { SC: { name: 'Sam Scribe', email: 'sam@example.com', status: 'active', role: 'brother', perms: { attendance: true } }, AD: { name: 'Ada Admin', email: 'ada@example.com', status: 'active', role: 'admin' },
      B1: { name: 'Ben Example', email: 'ben@example.com', status: 'active', role: 'brother' }, B2: { name: 'Same Inbox', email: 'BEN@example.com', status: 'active', role: 'brother' }, CO: { name: 'Cora Coop', email: 'cora@example.com', status: 'coop', role: 'brother' }, AB: { name: 'Abe Abroad', email: 'abe@example.com', status: 'abroad', role: 'brother' },
      PN: { name: 'Pat Pledge', email: 'pat@example.com', status: 'pnm', role: 'pnm' }, AL: { name: 'Al Alum', email: 'al@example.com', status: 'alumnus', role: 'brother' }, PD: { name: 'Pia Pending', email: 'pia@example.com', status: 'pending', role: 'pending' }, OD: { name: 'Odd Record', email: 'odd@example.com', status: 'active', role: 'pending' }, NO: { name: 'No Email', status: 'active', role: 'brother' }, BA: { name: 'Bad', email: 'a@example.com, b@example.com', status: 'active', role: 'brother' } },
    settings: { currentTerm: 'S27' }, terms: { S27: { status: 'active' } }, minutes: { S27: { m1: minutes() } }, minutesDrafts: { S27: { d1: { title: 'Draft', sections: { regent: 'Not ready' } } } }
  };
  db.directory = Object.keys(db.users).reduce(function (d, u) { if (db.users[u].status !== 'pending') d[u] = { name: db.users[u].name, status: db.users[u].status }; return d; }, {});
  return db;
}
/** o: { db, sheets: deck json or status code, ics: the calendar file or a status code, quota, refuse(to), slow (ms per email), storeFails [which writes of a property fail], countFails } */
function gateway(o) {
  var w = Object.assign({ db: world(), counted: null, props: {}, mail: [], fetched: [], logs: [], locked: false, userLocked: false, clock: 0, files: {}, drove: [], broken: [], edits: 0 }, o, { quota: undefined });
  function answer(code, body) { return { getResponseCode: function () { return code; }, getContentText: function () { return typeof body === 'string' ? body : JSON.stringify(body); } }; }
  function get(p) { return p.split('/').reduce(function (n, k) { return n && n[k] !== undefined ? n[k] : null; }, w.db); }
  /** The rules that matter here: a user reads himself; attendance and admin read users, drafts and minutes; every approved member settings, terms and the directory. */
  function may(uid, p) { var u = w.db.users[uid] || {}, big = u.role === 'admin' || (u.perms || {}).attendance; return p === 'users/' + uid || (/^(settings|terms|directory)\b/.test(p) ? !!w.db.users[uid] && u.role !== 'pending' : !!big); }
  function fetchOne(url, q) {
    w.fetched.push(url); if (/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\/?#]+\/public\/basic\.ics$/.test(url)) return typeof w.ics === 'number' ? answer(w.ics, '<html>Not here</html>') : answer(200, w.ics);
    if (url === GMAIL) { w.clock += w.slow || 0; return gmail(q, w); }
    if (/^https:\/\/www\.googleapis\.com\//.test(url)) try { return drive(url, q, w); } catch (e) { if (!/^(Address unavailable|Timeout): /.test(e.message)) w.broken.push(e.message); throw e; }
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
    LockService: { getScriptLock: function () { return { tryLock: function () { if (w.locked) return false; w.locked = true; return true; }, releaseLock: function () { w.locked = false; } }; },
      getUserLock: function () { return { tryLock: function (ms) { w.waited = ms; if (w.userLocked) return false; w.userLocked = true; return true; }, releaseLock: function () { w.userLocked = false; } }; } },
    PropertiesService: { getScriptProperties: function () { return { getProperty: function (k) { return k === 'sentByHour' ? w.counted : k in w.props ? w.props[k] : null; }, setProperty: function (k, v) { if (k === 'sentByHour') { if (w.countFails) throw new Error('too big'); w.counted = v; return; } w.writes = (w.writes || 0) + 1; if (v.length > 9000 || (w.storeFails || []).indexOf(w.writes) !== -1) throw new Error('too big'); w.props[k] = v; }, getProperties: function () { return Object.assign(w.counted ? { sentByHour: w.counted } : {}, w.props); }, deleteProperty: function (k) { delete w.props[k]; } }; } },
    Gmail: {}, Drive: {}, Utilities: utilities(function (ms) { w.slept = (w.slept || 0) + 1; w.clock += ms; }) };
  vm.createContext(box); vm.runInContext('(function(){var n=Date.now;Date.now=function(){return n()+__clock()}})()', Object.assign(box, { __clock: function () { return w.clock; } }));
  vm.runInContext(SRC, box, { filename: 'regent-script' });
  Object.defineProperty(w, 'quota', { get: function () { return box.emailsLeft(); }, set: function (n) { var h = {}; h[Math.floor((Date.now() + w.clock) / 36e5)] = box.MAX_A_DAY - n; w.counted = JSON.stringify(h); } });
  if (o && 'quota' in o) w.quota = o.quota;
  w.box = box; w.post = function (body) { return JSON.parse(box.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text); };
  w.send = function (who, more) { return w.post(Object.assign({ action: 'sendMinutes', idToken: 'tok-' + who, term: 'S27', id: 'm1' }, more)); };
  w.read = function (who, address) { return w.post({ action: 'readSlides', idToken: 'tok-' + who, slides: address || DECK }); };
  w.resume = function (who, pdf, more) { return w.post(Object.assign({ action: 'saveResume', idToken: 'tok-' + who, data: Buffer.from(pdf === undefined ? '%PDF-1.7 of ' + who : pdf, 'latin1').toString('base64') }, more)); };
  w.unresume = function (who, more) { return w.post(Object.assign({ action: 'removeResume', idToken: 'tok-' + who }, more)); };
  w.opens = function (link) { var f = w.files[(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view$/.exec(link) || [])[1]]; return f && f.permissions.some(function (p) { return p.type === 'anyone'; }) ? f.text : null; };   // the trash does not close a link
  w.to = function () { return w.mail.map(function (x) { return x.to; }); };
  return w;
}
module.exports = { gateway: gateway, minutes: minutes, gmail: gmail, GMAIL: GMAIL, utilities: utilities };
