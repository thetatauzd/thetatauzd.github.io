/**
 * Regent gateway: chapter slides in, minutes out
 * ==============================================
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
 *   ping         The version. No sign-in.
 *
 * WHO MAY
 *   An admin or a holder of the attendance capability (the Scribe and exec). The page sends the officer's Firebase
 *   sign-in; the script checks it with Google and reads the officer's own record, the minutes and the addresses from the
 *   database WITH THAT SIGN-IN, so the database rules decide. It has no key to the database of its own and never writes there.
 *   An officer who may use this can read any deck that regent@ can open, minus the closed part.
 *
 * NOT IN THIS FILE: OpsCore, MinutesCore and MinutesImport (portal/js). `node scripts/regent-script.js | pbcopy` copies
 * the whole script, those three included, ready to paste. Paste again after a change to any of them.
 *
 * SETUP: portal/apps-script/README.md, "Regent gateway". Tests: scripts/regent-gateway-tests.js.
 */

var REGENT_GATEWAY_VERSION = 1;

/** Both are public by design: they are in portal/js/firebase-config.js too. The database rules are the lock. */
var FIREBASE_API_KEY = 'AIzaSyB7hAKBXbY79fd4UDDpV6cWLk_xvflCq8E';
var FIREBASE_DB_URL = 'https://thetatauzd-2ab25-default-rtdb.firebaseio.com';

var REGENT_ADDRESS = 'regent@thetatauzd.org';
var FROM_NAME = 'Theta Tau Zeta Delta';
var MINUTES_PAGE = 'https://www.thetatauzd.org/portal/minutes';

var MAX_BODY_CHARS = 5000;
var MAX_PICTURES = 40;             // Google allows 60 slide pictures a minute
var MAX_RECIPIENTS = 250;          // more than this is a mistake, not a chapter
var SEND_TIME_BUDGET_MS = 100000;  // then it answers, and the page asks again
var MAX_REFUSALS_IN_A_ROW = 5;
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
    if (req.action !== 'readSlides' && req.action !== 'sendMinutes') throw codedError('bad-request', 'Unknown action.');
    var token = typeof req.idToken === 'string' ? req.idToken.trim() : '';
    var officer = requireOfficer(token);
    return json(req.action === 'readSlides' ? readSlides(req.slides) : sendMinutes(req.term, req.id, req.test === true, token, officer));
  } catch (err) {
    return json(errorReply(err));
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function parseBody(raw) {
  if (!raw) throw codedError('bad-request', 'Empty request.');
  if (raw.length > MAX_BODY_CHARS) throw codedError('bad-request', 'Request too large.');
  var req;
  try { req = JSON.parse(raw); } catch (e) { throw codedError('bad-request', 'The request is not JSON.'); }
  if (!req || typeof req !== 'object' || Array.isArray(req)) throw codedError('bad-request', 'The request is not an object.');
  return req;
}

// -- Who is asking ------------------------------------------------------------

/** { uid, email } of an admin or attendance holder. Throws a coded error for anyone else. */
function requireOfficer(token) {
  if (!token || token.length > 4096) throw codedError('not-signed-in', 'Sign in to the portal first.');
  var res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw codedError('not-signed-in', 'Your sign-in has expired. Reload the page and try again.');
  var user = ((JSON.parse(res.getContentText() || '{}').users) || [])[0] || {};
  if (typeof user.localId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(user.localId)) throw codedError('not-signed-in', 'Could not read your sign-in. Sign in again.');
  var rec = readDb('users/' + user.localId, token, 'your account');
  var ok = !!rec && typeof rec === 'object' && rec.role !== 'pending' && rec.status !== 'pending' &&
    (rec.role === 'admin' || (!!rec.perms && typeof rec.perms === 'object' && rec.perms.attendance === true));
  if (!ok) throw codedError('not-allowed', 'Only the Scribe and exec can do this.');
  return { uid: user.localId, email: goodEmail(user.email) ? user.email : '' };
}

/** A database read with the officer's own sign-in. The token rides in the address, so an error is logged without it. */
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
  if (/SERVICE_DISABLED|has not been used in project|insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(body || '')) {
    console.error('Regent gateway: the Slides service is not on. See the README, Regent gateway, step 4. ' + redact(String(body).slice(0, 500)));
    return codedError('not-set-up', 'The script may not read slides yet. The owner of regent@ has to finish its setup.');
  }
  if (code === 403 || code === 404) return codedError('no-access', REGENT_ADDRESS + ' cannot open these slides. Press Share in Google Slides, add ' + REGENT_ADDRESS + ' as a viewer, and try again.');
  if (code === 429) return codedError('busy', 'Google wants a short break from reading slides. Try again in a minute.');
  console.error('Regent gateway: Slides answered ' + code);
  return codedError('server-error', 'Google Slides did not answer (' + code + '). Try again.');
}

// -- Email --------------------------------------------------------------------

function goodEmail(v) { return typeof v === 'string' && v.length <= 254 && /^[^\s@<>",;:()\\]+@[^\s@<>",;:()\\]+\.[^\s@<>",;:()\\]+$/.test(v); }

/** The settings Stats would use for that term, for the quorum line. */
function settingsFor(term, token) {
  var s = readDb('settings', token, 'the chapter settings') || {}, policy = readDb('terms/' + term + '/policy', token, 'the semester');
  var full = OpsCore.withDefaults({ positions: s.positions, statuses: s.statuses, eventTypes: s.eventTypes, policy: s.policy, pdKinds: s.pdKinds });
  full.sheetPolicy = s.sheetPolicy || null;
  return OpsCore.termSettings(full, term, policy);
}

function send(to, mail) {
  MailApp.sendEmail({ to: to, subject: mail.subject, body: mail.text, htmlBody: mail.html, name: FROM_NAME, replyTo: REGENT_ADDRESS });
}

function sendMinutes(term, id, test, token, officer) {
  if (typeof term !== 'string' || !OpsCore.TERM_RE.test(term) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(id)) throw codedError('bad-request', 'Which minutes? Reload the page and try again.');
  var path = term + '/' + id, url = MINUTES_PAGE + '?term=' + term + '#m-' + id, m, mail;
  if (test) {
    if (!officer.email) throw codedError('bad-request', 'Your sign-in has no email address.');
    m = readDb('minutesDrafts/' + path, token, 'the draft') || readDb('minutes/' + path, token, 'the minutes');
    if (!m) throw codedError('not-found', 'Those minutes are not there any more.');
    requireQuota();
    mail = MinutesCore.email(m, settingsFor(term, token), url); mail.subject = 'Test: ' + mail.subject;
    try { send(officer.email, mail); } catch (err) { throw sendError(err); }
    return { ok: true, sent: 1, left: 0, failed: 0, total: 1 };
  }

  // One at a time: two presses would read the same list of who has had it.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw codedError('busy', 'These emails are already going out. Wait a few minutes.');
  try {
    m = readDb('minutes/' + path, token, 'the minutes');
    if (!m || !m.publishedAt) throw codedError('not-found', 'Those minutes are not published.');
    var version = String(m.correctedAt || m.publishedAt), props = PropertiesService.getScriptProperties(), key = 'sent:' + path, had = readLog(props, key, version);
    var users = readDb('users', token, 'the brothers'), seen = {}, all = [], todo;
    Object.keys(users || {}).forEach(function (uid) {
      var u = users[uid] || {}, to = typeof u.email === 'string' ? u.email.trim() : '', low = to.toLowerCase();
      if (!MinutesCore.MAIL_TO[u.status] || u.role === 'pending' || u.role === 'pnm' || !goodEmail(to) || seen[low]) return;
      seen[low] = true; all.push({ uid: uid, to: to });
    });
    if (all.length > MAX_RECIPIENTS) throw codedError('too-many', 'That would email ' + all.length + ' people, which cannot be right. Nothing was sent.');
    todo = all.filter(function (p) { return had.indexOf(shortId(p.uid)) === -1; });
    if (!todo.length) return { ok: true, sent: 0, left: 0, failed: 0, total: all.length };
    requireQuota();
    mail = MinutesCore.email(m, settingsFor(term, token), url);

    var sent = 0, failed = 0, inARow = 0, start = Date.now(), i;
    for (i = 0; i < todo.length; i++) {
      if (Date.now() - start > SEND_TIME_BUDGET_MS || inARow >= MAX_REFUSALS_IN_A_ROW) break;
      try {
        send(todo[i].to, mail);   // one message each, so nobody sees the list
      } catch (err2) {
        if (isQuotaError(err2)) break;
        failed++; inARow++;
        console.warn('Regent gateway: one address was refused: ' + withoutAddresses((err2 && err2.message) || err2));
        continue;
      }
      sent++; inARow = 0; had.push(shortId(todo[i].uid));
      props.setProperty(key, JSON.stringify({ v: version, to: had }));   // after every one: a run that dies repeats at most one
    }
    console.log('Regent gateway: minutes ' + path + ' sent to ' + sent + ' of ' + todo.length + ', asked by ' + officer.uid);
    if (!sent && failed && inARow >= MAX_REFUSALS_IN_A_ROW) throw codedError('server-error', 'Google refused to send. Nothing went out. Try again later.');
    return { ok: true, sent: sent, left: todo.length - sent - failed, failed: failed, total: all.length };
  } finally {
    lock.releaseLock();
  }
}

/** Who has had this version. An older version's list does not count: a correction goes to everyone again. */
function readLog(props, key, version) {
  var x = null;
  try { x = JSON.parse(props.getProperty(key) || 'null'); } catch (e) { x = null; }
  return x && x.v === version && Array.isArray(x.to) ? x.to : [];
}
function shortId(uid) { return String(uid).slice(0, 12); }   // a property holds 9 KB

function requireQuota() { if (MailApp.getRemainingDailyQuota() < 1) throw codedError('quota', 'regent@ has no emails left today. Try again tomorrow.'); }
function isQuotaError(err) { return /too many times|quota|limit exceeded/i.test(withoutAddresses((err && err.message) || err)); }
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
 * sends nothing. CHECK_DECK: put the address of a chapter deck here first to see that slides can be read too.
 */
var CHECK_DECK = '';
function setup() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);   // a box left unticked on Google's screen: ask again
  var parts = [typeof OpsCore, typeof MinutesCore, typeof MinutesImport].every(function (t) { return t === 'object'; });
  console.log(parts ? 'The script is complete.' : 'NOT COMPLETE: copy it again with node scripts/regent-script.js | pbcopy');
  console.log('Runs as ' + Session.getEffectiveUser().getEmail() + ' (it should say ' + REGENT_ADDRESS + '). Emails left today: ' + MailApp.getRemainingDailyQuota() + '.');
  if (!CHECK_DECK) return console.log('Slides: not checked. Put the address of a deck in CHECK_DECK to check.');
  try {
    var r = readSlides(CHECK_DECK);
    console.log('Slides: read ' + r.slides.length + ' slides, left out ' + r.leftOut.length + ', ' + r.pictures.length + ' pictures.');
  } catch (err) { console.log('Slides: ' + ((err && err.message) || err)); }
}
