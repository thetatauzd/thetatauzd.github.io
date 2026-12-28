/**
 * Regent gateway: chapter slides in, minutes and exec's emails out, resumes kept
 * ==============================================================================
 * A Google Apps Script web app of its own (not bound to a Sheet), owned and deployed by regent@thetatauzd.org, because
 * Apps Script reads files and sends mail as the account that owns it.
 *
 * WHAT IT DOES
 *   readSlides   { slides: address }   The text of a chapter deck, for Write minutes. Closed chapter (the oath, ritual
 *                review, decoding, nominations, voting codes) is left out HERE, by the same code the page uses
 *                (MinutesImport.readDeck), so that text never leaves Google. Also the addresses of pictures of the open
 *                slides that have one: the page reads the QR codes in them.
 *   sendMinutes  { term, id, test }    Emails published minutes, as they are in the database, to every Active, Co-op and
 *                Abroad brother who has not had this version. It writes down who got it, so a second press never sends
 *                twice. With test: the draft, to the officer who asks and nobody else.
 *   sendMessage  { id, group, subject, text, test }    An email exec wrote on Email the chapter, to one group of
 *                MessageCore.GROUPS. The page names the group, never addresses. With test: to the officer who asks and
 *                nobody else. With the id alone: goes on with an email that did not reach everyone yet.
 *   messages     What was sent that way, newest first, and how many emails regent@ may still send today.
 *   saveResume, removeResume           A member's PDF for the Resume bank, in regent@'s Drive: RegentResumes.gs.
 *   readCalendar { calendar: id }      The chapter's public Google calendar, for Semester Setup: a page cannot read it itself,
 *                because Google gives that file to no other site. Only the lines the page needs: no descriptions, places or
 *                guests.
 *   ping         The version. No sign-in.
 *
 * WHO MAY
 *   An admin or a holder of the capability in NEEDS: attendance (the Scribe and exec) for slides, minutes and the calendar, members
 *   (exec) for emails. Resumes: every approved member for their own. The page sends the caller's Firebase sign-in; the
 *   script checks it with Google and reads the caller's own record, the minutes and the addresses from the database WITH
 *   THAT SIGN-IN, so the database rules decide. It has no key to the database of its own and never writes there.
 *   It stores, in the script's properties, what went out to whom (account ids, no addresses) and the id of the folder for
 *   the resumes; and in regent@'s Drive the resumes, each marked with its owner's account id.
 *   An officer who may use this can read any deck that regent@ can open, minus the closed part.
 *
 * HOW IT SENDS
 *   Through Gmail itself (send). Apps Script's own MailApp may send only 100 a day from a new Workspace, and its first test
 *   never arrived. Gmail stops at 500 in 24 hours, the newsletter and what is written by hand in regent@ included, and does
 *   not say how many are left: so the script counts its own (sentByHour, numbers only) and stops at MAX_A_DAY.
 *
 * NOT IN THIS FILE: OpsCore, MinutesCore, MinutesImport and MessageCore (portal/js), and RegentResumes.gs.
 * `node scripts/regent-script.js | pbcopy` copies the whole script, those five included, ready to paste. Paste again after a
 * change to any of them.
 *
 * SETUP: portal/apps-script/README.md, "Regent gateway". Tests: scripts/regent-gateway-tests.js and regent-resume-tests.js.
 */

var REGENT_GATEWAY_VERSION = 5;

/** Both are public by design: they are in portal/js/firebase-config.js too. The database rules are the lock. */
var FIREBASE_API_KEY = 'AIzaSyB7hAKBXbY79fd4UDDpV6cWLk_xvflCq8E';
var FIREBASE_DB_URL = 'https://thetatauzd-2ab25-default-rtdb.firebaseio.com';

var REGENT_ADDRESS = 'regent@thetatauzd.org';
var FROM_NAME = 'Theta Tau Zeta Delta';
var MINUTES_PAGE = 'https://www.thetatauzd.org/portal/minutes';

var MAX_BODY_CHARS = 20000;        // a sign-in and a full message. Only saveResume may be larger: MAX_RESUME_BODY
var MAX_PICTURES = 40;             // Google allows 60 slide pictures a minute
var MAX_RECIPIENTS = 250;          // more than this is a mistake, not a chapter
var SEND_TIME_BUDGET_MS = 45000;   // then it answers, the page shows how far it is and asks again
var MAX_REFUSALS_IN_A_ROW = 5;
var MAX_A_DAY = 400;               // in 24 hours. The other 100 are for the newsletter and what is written by hand
var SEND_GAP_MS = 1100;            // Gmail takes 60 a minute
var KEEP_MESSAGES = 15;            // all properties together hold 500 KB
var SAME_AGAIN_DAYS = 7;           // the same words to the same group within a week: a second tab, not a new email
var NEEDS = { readSlides: 'attendance', readCalendar: 'attendance standards pledges', sendMinutes: 'attendance', sendMessage: 'members', messages: 'members' };
var UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
var SERVICE_OFF = /SERVICE_DISABLED|has not been used in project|insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i;   // what Google says when a service or a permission is missing
var GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
var SLIDES_API = 'https://slides.googleapis.com/v1/presentations/';
var DECK_FIELDS = 'title,pageSize,slides(objectId,slideProperties(isSkipped),pageElements(size,transform,image(contentUrl,placeholder(type)),wordArt(renderedText),' +
  'shape(placeholder(type),text(textElements(paragraphMarker(bullet(listId,nestingLevel)),textRun(content,style(link(url)))))),' +
  'table(tableRows(tableCells(text(textElements(paragraphMarker(bullet(listId,nestingLevel)),textRun(content,style(link(url)))))))),elementGroup))';

// -- Entry points -------------------------------------------------------------

function doGet() { return json({ ok: true, version: REGENT_GATEWAY_VERSION }); }

function doPost(e) {
  try {
    var req = parseBody(e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '');
    if (req.action === 'ping') return json({ ok: true, version: REGENT_GATEWAY_VERSION });
    var token = typeof req.idToken === 'string' ? req.idToken.trim() : '';
    if (req.action === 'saveResume') return json(saveResume(req, token));
    if (req.action === 'removeResume') return json(removeResume(req, token));
    if (typeof req.action !== 'string' || !Object.prototype.hasOwnProperty.call(NEEDS, req.action)) throw codedError('bad-request', 'Unknown action.');
    var officer = requireOfficer(token, NEEDS[req.action]);
    return json(req.action === 'readSlides' ? readSlides(req.slides) : req.action === 'readCalendar' ? readCalendar(req.calendar) : req.action === 'sendMinutes' ? sendMinutes(req.term, req.id, req.test === true, token, officer) :
      req.action === 'sendMessage' ? sendMessage(req, req.test === true, token, officer) : messages());
  } catch (err) {
    return json(errorReply(err));
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function parseBody(raw) {
  if (!raw) throw codedError('bad-request', 'Empty request.');
  var req = null, large = raw.length > MAX_BODY_CHARS;
  if (raw.length <= MAX_RESUME_BODY) try { req = JSON.parse(raw); } catch (e) { if (!large) throw codedError('bad-request', 'The request is not JSON.'); }
  if (large && !(req && req.action === 'saveResume')) throw codedError('bad-request', 'Request too large.');
  if (!req || typeof req !== 'object' || Array.isArray(req)) throw codedError('bad-request', 'The request is not an object.');
  return req;
}

// -- Who is asking ------------------------------------------------------------

/** { uid, email, rec } of whoever sent that sign-in. rec: their own record, null when they have none. Throws a coded error for a sign-in that is no good. */
function signedIn(token) {
  if (!token || token.length > 4096) throw codedError('not-signed-in', 'Sign in to the portal first.');
  var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw codedError('not-signed-in', 'Your sign-in has expired. Reload the page and try again.');
  var user = ((JSON.parse(res.getContentText() || '{}').users) || [])[0] || {};
  if (typeof user.localId !== 'string' || !UID_RE.test(user.localId)) throw codedError('not-signed-in', 'Could not read your sign-in. Sign in again.');
  return { uid: user.localId, email: MessageCore.goodEmail(user.email) ? user.email : '', rec: readDb('users/' + user.localId, token, 'your account') };
}
function isApproved(rec) { return !!rec && typeof rec === 'object' && rec.role !== 'pending' && rec.status !== 'pending'; }
function mayUse(rec, perm) { return rec.role === 'admin' || (!!rec.perms && typeof rec.perms === 'object' && rec.perms[perm] === true); }

/** The same for an admin or a holder of that capability. Throws a coded error for anyone else. Several with a space between them: any of them will do. */
function requireOfficer(token, perm) {
  var me = signedIn(token);
  if (!isApproved(me.rec) || !perm.split(' ').some(function (p) { return mayUse(me.rec, p); })) throw codedError('not-allowed', perm === 'members' ? 'Only exec can do this.' : 'Only the Scribe and exec can do this.');
  return me;
}

/** A database read with the caller's own sign-in. The token rides in the address, so an error is logged without it. */
function readDb(path, token, what) {
  var res;
  try {
    res = UrlFetchApp.fetch(FIREBASE_DB_URL + '/' + path + '.json?auth=' + encodeURIComponent(token), { muteHttpExceptions: true });
  } catch (err) {
    console.error('Regent gateway: could not reach the database: ' + redact((err && err.message) || err));
    throw codedError('server-error', 'Could not reach the database to read ' + what + '. Try again.');
  }
  var code = res.getResponseCode();
  if (code === 401 || code === 403) throw codedError('not-allowed', 'Your account may not read ' + what + '. Reload the page and try again.');
  if (code !== 200) throw codedError('server-error', 'Could not read ' + what + ' (' + code + '). Try again.');
  try { return JSON.parse(res.getContentText() || 'null'); } catch (err2) { throw codedError('server-error', 'Could not read ' + what + '. Try again.'); }
}

// -- Slides -------------------------------------------------------------------

function slidesGet(path) {
  return { url: SLIDES_API + path, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
}

function readSlides(address) {
  var id = MinutesImport.deckId(address);
  if (!id) throw codedError('bad-request', 'That is not the address of a Google Slides presentation.');
  var res = UrlFetchApp.fetchAll([slidesGet(id + '?fields=' + encodeURIComponent(DECK_FIELDS))])[0], code = res.getResponseCode();
  if (code !== 200) throw slidesError(code, res.getContentText());
  var deck = MinutesImport.readDeck(JSON.parse(res.getContentText()));   // from here on without closed chapter
  var all = MinutesImport.pictures(deck), pages = all.slice(0, MAX_PICTURES), pictures = [];
  if (pages.length) {
    UrlFetchApp.fetchAll(pages.map(function (page) {
      return slidesGet(id + '/pages/' + encodeURIComponent(page) + '/thumbnail?thumbnailProperties.mimeType=PNG&thumbnailProperties.thumbnailSize=LARGE');
    })).forEach(function (r, i) {
      if (r.getResponseCode() !== 200) return console.warn('Regent gateway: no picture of a slide (' + r.getResponseCode() + ')');
      var url = JSON.parse(r.getContentText() || '{}').contentUrl;
      if (/^https:\/\//.test(url || '')) pictures.push({ page: pages[i], url: url });
    });
  }
  return { ok: true, title: deck.title, day: deck.day, slides: deck.slides, leftOut: deck.leftOut, pictures: pictures, noPicture: all.length - pictures.length };
}

function slidesError(code, body) {
  if (SERVICE_OFF.test(body || '')) {
    console.error('Regent gateway: the Slides service is not on. See the README, Regent gateway, step 4. ' + redact(String(body).slice(0, 500)));
    return codedError('not-set-up', 'The script may not read slides yet. The owner of regent@ has to finish its setup.');
  }
  if (code === 403 || code === 404) return codedError('no-access', REGENT_ADDRESS + ' cannot open these slides. Press Share in Google Slides, add ' + REGENT_ADDRESS + ' as a viewer, and try again.');
  if (code === 429) return codedError('busy', 'Google wants a short break from reading slides. Try again in a minute.');
  console.error('Regent gateway: Slides answered ' + code);
  return codedError('server-error', 'Google Slides did not answer (' + code + '). Try again.');
}

// -- The calendar -------------------------------------------------------------

/** { ics } of a public Google calendar. The page sends its id, never an address, so nothing but a Google calendar is read. */
function readCalendar(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9._%+-]{1,120}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,10}$/.test(id)) throw codedError('bad-request', 'That is not a Google calendar.');
  var res = UrlFetchApp.fetch('https://calendar.google.com/calendar/ical/' + encodeURIComponent(id) + '/public/basic.ics', { muteHttpExceptions: true }), code = res.getResponseCode(), ics = res.getContentText();
  if (code === 404 || code === 403) throw codedError('no-access', 'The chapter calendar is not public, so the site cannot read it. In Google Calendar, signed in as regent@: the settings of the calendar, "Make available to public".');
  if (code !== 200 || !/^\s*BEGIN:VCALENDAR/.test(ics) || !/END:VCALENDAR\s*$/.test(ics)) throw codedError('server-error', 'Google Calendar did not answer (' + code + '). Try again in a minute.');
  return { ok: true, ics: ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(function (l) { return /^(?:BEGIN|END|UID|SUMMARY|DTSTART|RRULE|EXDATE|RECURRENCE-ID|STATUS)[:;]/.test(l); }).join('\n') };
}

// -- Email --------------------------------------------------------------------

/** The settings Stats would use for that term, for the quorum line. */
function settingsFor(term, token) {
  var s = readDb('settings', token, 'the chapter settings') || {}, policy = readDb('terms/' + term + '/policy', token, 'the semester');
  var full = OpsCore.withDefaults({ positions: s.positions, statuses: s.statuses, eventTypes: s.eventTypes, policy: s.policy, pdKinds: s.pdKinds });
  full.sheetPolicy = s.sheetPolicy || null;
  return OpsCore.termSettings(full, term, policy);
}

// -- One email, through Gmail -----------------------------------------------------

var lastSend = 0;

/** mail: { subject, text, html }. An error means that Google did not take it, or very rarely that its answer was lost: then the next
    press sends it to that one person again, which is better than not at all. */
function send(to, mail) {
  if (!MessageCore.goodEmail(to)) throw new Error('Invalid email');   // it becomes a line of the header
  var wait = lastSend + SEND_GAP_MS - Date.now(), res, said;
  if (wait > 0) Utilities.sleep(wait);
  lastSend = Date.now();
  countOne();
  res = UrlFetchApp.fetch(GMAIL_API, { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true, timeoutSeconds: 30,
    payload: JSON.stringify({ raw: Utilities.base64EncodeWebSafe(mime(to, mail), Utilities.Charset.UTF_8) }) });
  if (res.getResponseCode() === 200) return;
  said = parsed(res.getContentText());
  throw new Error('Gmail ' + res.getResponseCode() + ': ' + ((said && said.error && said.error.message) || 'no reason given'));
}

/** The email as Gmail wants it: the text and the same as HTML, both in base64, so nothing that was typed can end a part or start a header. */
function mime(to, mail) {
  function part(type, text) { return ['--part', 'Content-Type: ' + type + '; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Utilities.base64Encode(text.replace(/\r\n?|\n/g, '\r\n'), Utilities.Charset.UTF_8).replace(/.{76}(?=.)/g, '$&\r\n')]; }
  return ['From: ' + FROM_NAME + ' <' + REGENT_ADDRESS + '>', 'To: ' + to, 'Reply-To: ' + REGENT_ADDRESS, 'Subject: ' + subjectLine(mail.subject), 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="part"', '']
    .concat(part('text/plain', mail.text), part('text/html', mail.html), ['--part--', '']).join('\r\n');
}
/** Plain letters as they are. Anything else, a line break too, in base64: pieces of 11 characters, because one may hold 45 bytes and no half character. */
function subjectLine(text) {
  if (/^[ -~]*$/.test(text) && text.indexOf('=?') === -1) return text;
  return text.match(/(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S]){1,11}/g).map(function (x) { return '=?UTF-8?B?' + Utilities.base64Encode(x, Utilities.Charset.UTF_8) + '?='; }).join('\r\n ');
}

/** { hour: how many went out in it }. An hour counts until all of it is a day ago. */
function sentByHour() {
  var had = parsed(PropertiesService.getScriptProperties().getProperty('sentByHour')) || {}, from = Math.floor(Date.now() / 36e5) - 24, out = {};
  Object.keys(had).forEach(function (h) { if (+h >= from) out[h] = had[h]; });
  return out;
}
function emailsLeft() { var h = sentByHour(); return Math.max(0, Object.keys(h).reduce(function (n, k) { return n - h[k]; }, MAX_A_DAY)); }
/** Before it goes out: one that Google refuses counts too, which is the safe side. */
function countOne() {
  var h = sentByHour(), now = Math.floor(Date.now() / 36e5);
  h[now] = (h[now] || 0) + 1;
  try { PropertiesService.getScriptProperties().setProperty('sentByHour', JSON.stringify(h)); } catch (err) { console.warn('Regent gateway: one email was not counted.'); }
}

// -- Sending to people ------------------------------------------------------------

/** To the officer who asks and nobody else. It does not count as sent. */
function sendTest(officer, mail) {
  if (!officer.email) throw codedError('bad-request', 'Your sign-in has no email address.');
  requireQuota();
  try { send(officer.email, { subject: 'Test: ' + mail.subject, text: mail.text, html: mail.html }); } catch (err) { throw sendError(err); }
  return { ok: true, sent: 1, left: 0, failed: 0, total: 1 };
}

/** One at a time: two presses would read the same list of who has had it. */
function withLock(work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw codedError('busy', 'regent@ is still sending emails, these or others. Wait a few minutes.');
  try { return work(); } finally { lock.releaseLock(); }
}

/** One message to each of todo [{ uid, to }], so nobody sees the list. keep(uid) runs after every one: a run that dies repeats at most one. */
function sendEach(todo, mail, keep, what, officer) {
  var sent = 0, failed = 0, inARow = 0, start = Date.now(), i;
  for (i = 0; i < todo.length; i++) {
    if (Date.now() - start > SEND_TIME_BUDGET_MS || inARow >= MAX_REFUSALS_IN_A_ROW || emailsLeft() < 1) break;
    try {
      send(todo[i].to, mail);
    } catch (err) {
      if (isQuotaError(err)) break;
      failed++; inARow++;
      console.warn('Regent gateway: one address was refused: ' + withoutAddresses((err && err.message) || err));
      continue;
    }
    sent++; inARow = 0; keep(todo[i].uid);
  }
  console.log('Regent gateway: ' + what + ' sent to ' + sent + ' of ' + todo.length + ', asked by ' + officer.uid);
  return { sent: sent, left: todo.length - sent - failed, failed: failed, refused: !sent && inARow >= MAX_REFUSALS_IN_A_ROW };
}
function refusedAll() { return codedError('refused', 'Google refused to send. Nothing went out this time. Try again later.'); }
function tooMany(n) { return codedError('too-many', 'That would email ' + n + ' people, which cannot be right. Nothing was sent.'); }

function sendMinutes(term, id, test, token, officer) {
  if (typeof term !== 'string' || !OpsCore.TERM_RE.test(term) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(id)) throw codedError('bad-request', 'Which minutes? Reload the page and try again.');
  var path = term + '/' + id, url = MINUTES_PAGE + '?term=' + term + '#m-' + id, m, mail;
  if (test) {
    m = readDb('minutesDrafts/' + path, token, 'the draft') || readDb('minutes/' + path, token, 'the minutes');
    if (!m) throw codedError('not-found', 'Those minutes are not there any more.');
    return sendTest(officer, MinutesCore.email(m, settingsFor(term, token), url));
  }
  return withLock(function () {
    m = readDb('minutes/' + path, token, 'the minutes');
    if (!m || !m.publishedAt) throw codedError('not-found', 'Those minutes are not published.');
    var version = String(m.correctedAt || m.publishedAt), props = PropertiesService.getScriptProperties(), key = 'sent:' + path, had = readLog(props, key, version);
    var all = MessageCore.recipients(readDb('users', token, 'the brothers'), 'brothers', null), todo;
    if (all.length > MAX_RECIPIENTS) throw tooMany(all.length);
    todo = all.filter(function (p) { return had.indexOf(shortId(p.uid)) === -1; });
    if (!todo.length) return { ok: true, sent: 0, left: 0, failed: 0, total: all.length };
    requireQuota();
    mail = MinutesCore.email(m, settingsFor(term, token), url);
    var r = sendEach(todo, mail, function (uid) { had.push(shortId(uid)); props.setProperty(key, JSON.stringify({ v: version, to: had })); }, 'minutes ' + path, officer);
    if (r.refused) throw refusedAll();
    return { ok: true, sent: r.sent, left: r.left, failed: r.failed, total: all.length };
  });
}

/** Who has had this version. An older version's list does not count: a correction goes to everyone again. */
function readLog(props, key, version) {
  var x = null;
  try { x = JSON.parse(props.getProperty(key) || 'null'); } catch (e) { x = null; }
  return x && x.v === version && Array.isArray(x.to) ? x.to : [];
}
function shortId(uid) { return String(uid).slice(0, 12); }   // a property holds 9 KB

// -- Emails exec writes ---------------------------------------------------------

/** mail:{id} { group, subject, text, by, name, at, total, failed } and mailed:{id} [short ids]: two properties, because one holds 9 KB. */
function parsed(text) { try { return JSON.parse(text || 'null'); } catch (e) { return null; } }
/** Every email that reached someone, newest first: [{ id, m, sent }]. */
function sentMessages(props) {
  var all = props.getProperties();
  return Object.keys(all).filter(function (k) { return k.indexOf('mail:') === 0; }).map(function (k) { return { id: k.slice(5), m: parsed(all[k]), sent: (parsed(all['mailed:' + k.slice(5)]) || []).length }; })
    .filter(function (x) { return x.m && x.m.at && x.sent; }).sort(function (a, b) { return String(b.m.at).localeCompare(String(a.m.at)); });
}

function messages() {
  return { ok: true, quota: emailsLeft(), messages: sentMessages(PropertiesService.getScriptProperties()).map(function (x) {
    return { id: x.id, group: x.m.group, subject: x.m.subject, name: x.m.name, at: x.m.at, sent: x.sent, failed: x.m.failed, left: Math.max(0, x.m.total - x.sent) };   // a refused address is asked again: it may have been Google
  }) };
}

/** Once an email has reached someone, the answer always says how many have it (reached) and how many do not (waiting); an error
    then never hides that. An error on one that reached nobody means that nothing went out. */
function sendMessage(req, test, token, officer) {
  var positions = { positions: readDb('settings/positions', token, 'the positions') }, asked = MessageCore.clean(req), wrong;
  if (test) {
    wrong = MessageCore.problems(asked);
    if (wrong.length) throw codedError('bad-request', wrong.join(' '));
    return sendTest(officer, MessageCore.email(asked, MessageCore.sender(officer.rec, positions)));
  }
  if (typeof req.id !== 'string' || !/^[A-Za-z0-9]{10,40}$/.test(req.id)) throw codedError('bad-request', 'Which email? Reload the page and try again.');
  return withLock(function () {
    var props = PropertiesService.getScriptProperties(), key = 'mail:' + req.id, m = parsed(props.getProperty(key)), had = parsed(props.getProperty('mailed:' + req.id)) || [], now = new Date().toISOString();
    if (!m || !had.length) {
      if (!asked.text && !asked.subject) throw codedError('not-found', 'That email is not in the list any more.');
      wrong = MessageCore.problems(asked);
      if (wrong.length) throw codedError('bad-request', wrong.join(' '));
      if (sentMessages(props).some(function (x) { return same(x.m, asked) && Date.parse(now) - Date.parse(x.m.at) < SAME_AGAIN_DAYS * 864e5; })) {
        throw codedError('already-sent', 'This same email already went out to the same people this week. See the list under Sent. If you mean to send it again, change something in it.');
      }
      m = { group: asked.group, subject: asked.subject, text: asked.text, by: officer.uid, name: MessageCore.sender(officer.rec, positions), at: now, total: 0, failed: 0 };
    } else if ((asked.text || asked.subject) && !same(m, asked)) {
      throw codedError('changed', 'An earlier version of this email already went out to ' + had.length + (had.length === 1 ? ' person.' : ' people.'));
    }
    function answer(r) { return { ok: true, sent: r.sent, left: r.left, failed: r.failed, total: m.total, reached: had.length, waiting: Math.max(0, m.total - had.length) }; }
    var all = MessageCore.recipients(readDb('users', token, 'the brothers'), m.group, positions);
    var todo = fromBothEnds(all.filter(function (p) { return had.indexOf(shortId(p.uid)) === -1; }));
    if (!all.length && !had.length) throw codedError('nobody', 'Nobody with an email address is in that group.');
    if (all.length > MAX_RECIPIENTS) throw tooMany(all.length);
    if (!todo.length) {   // whoever was still waiting is not in the group any more
      if (m.total !== had.length || m.failed) { m.total = had.length; m.failed = 0; props.setProperty(key, JSON.stringify(m)); }
      return answer({ sent: 0, left: 0, failed: 0 });
    }
    if (!had.length) requireQuota();
    // Written down before the first one goes out, so a press after a lost answer finds it and goes on instead of starting over, and a full store stops it here.
    var log = 'mailed:' + req.id;
    m.total = had.length + todo.length; m.failed = 0; props.setProperty(key, JSON.stringify(m)); props.setProperty(log, JSON.stringify(had));
    var r = sendEach(todo, MessageCore.email(m, m.name), function (uid) {
      had.push(shortId(uid));
      try { props.setProperty(log, JSON.stringify(had)); } catch (err) { props.setProperty(log, JSON.stringify(had)); }   // once more: without it he would get it twice
    }, 'email ' + req.id, officer);
    if (!had.length) {   // it reached nobody: not an email that was sent, and the page has to keep the text
      props.deleteProperty(key); props.deleteProperty(log);
      if (r.failed) throw refusedAll();
      requireQuota(); throw codedError('quota', 'Google sends no more emails for regent@ right now. Try again in a few hours.');
    }
    if (r.failed) { m.failed = r.failed; props.setProperty(key, JSON.stringify(m)); }
    var kept = sentMessages(props).slice(0, KEEP_MESSAGES).map(function (x) { return x.id; });
    Object.keys(props.getProperties()).forEach(function (k) { var x = /^mail(?:ed)?:(.+)$/.exec(k); if (x && x[1] !== req.id && kept.indexOf(x[1]) === -1) props.deleteProperty(k); });
    return answer(r);
  });
}
/** Five refusals in a row stop a run. Taken from both ends in turn, the same few bad addresses cannot stop every run at the start. */
function fromBothEnds(list) { var out = [], i = 0, j = list.length - 1; while (i <= j) { out.push(list[i++]); if (i <= j) out.push(list[j--]); } return out; }
function same(a, b) { return a.group === b.group && a.subject === b.subject && a.text === b.text; }

function requireQuota() { if (emailsLeft() < 1) throw codedError('quota', 'regent@ has no emails left today. Try again tomorrow.'); }
function isQuotaError(err) { return /too many times|quota|limit exceeded|^Gmail 429/i.test(withoutAddresses((err && err.message) || err)); }
function sendError(err) {
  if (isQuotaError(err)) return codedError('quota', 'regent@ has no emails left today. Try again tomorrow.');
  console.error('Regent gateway: could not send: ' + withoutAddresses((err && err.message) || err));
  return codedError('server-error', 'Google refused to send it. Try again later.');
}
function withoutAddresses(text) { return String(text || '').replace(/[^\s@<>",;:]+@[^\s@<>",;:]+/g, '<address>'); }

// -- Errors and setup -----------------------------------------------------------

function codedError(code, message) { var err = new Error(message); err.code = code; err.gatewayError = true; return err; }
function errorReply(err) {
  if (err && err.gatewayError && err.code) return { ok: false, code: err.code, error: err.message };
  console.error('Regent gateway error: ' + redact((err && err.stack) || err));
  return { ok: false, code: 'server-error', error: 'Something went wrong in the regent@ script. Try again later.' };
}
/** Text for the log without any sign-in: the value after auth=, and anything shaped like a token. */
function redact(text) {
  return String(text).replace(/([?&]auth=)[^&\s"'<>]*/gi, '$1[hidden]').replace(/eyJ[A-Za-z0-9_\-]*\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]*/g, '[hidden]').replace(/ya29\.[A-Za-z0-9_\-.]+/g, '[hidden]');
}

/**
 * Run once by hand after pasting: Google asks for the permissions, and the log says whether everything is there. It
 * sends nothing, and makes nothing but the empty folder for the resumes. CHECK_DECK: put the address of a chapter deck here first to see that slides can be read too.
 */
var CHECK_DECK = '';
function setup() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);   // a box left unticked on Google's screen: ask again
  var parts = [typeof OpsCore, typeof MinutesCore, typeof MinutesImport, typeof MessageCore].every(function (t) { return t === 'object'; }) && typeof saveResume === 'function';
  console.log(parts ? 'The script is complete.' : 'NOT COMPLETE: copy it again with node scripts/regent-script.js | pbcopy');
  if (typeof Gmail !== 'object') console.log('NOT COMPLETE: it cannot send yet. Paste appsscript.json again too, node scripts/regent-script.js --manifest | pbcopy, and run setup once more.');
  if (typeof Drive !== 'object') console.log('NOT COMPLETE: it cannot save resumes yet. Paste appsscript.json again too, node scripts/regent-script.js --manifest | pbcopy, and run setup once more.');
  console.log('Runs as ' + Session.getEffectiveUser().getEmail() + ' (it should say ' + REGENT_ADDRESS + '). Emails left today: ' + emailsLeft() + ' of ' + MAX_A_DAY + '.');
  console.log(checkResumes());
  if (!CHECK_DECK) return console.log('Slides: not checked. Put the address of a deck in CHECK_DECK to check.');
  try {
    var r = readSlides(CHECK_DECK);
    console.log('Slides: read ' + r.slides.length + ' slides, left out ' + r.leftOut.length + ', ' + r.pictures.length + ' pictures.');
  } catch (err) { console.log('Slides: ' + ((err && err.message) || err)); }
}
