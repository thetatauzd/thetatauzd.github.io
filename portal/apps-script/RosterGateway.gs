/**
 * Chapter roll gateway (RosterGateway)
 * ====================================
 * An Apps Script web app bound to the Brother List spreadsheet, the chapter roll. Its tab BrotherList has the
 * columns PC, Roll Number, Name, Major, Minor(s), Graduation, Executive Roles, Phone, School Email and Personal
 * Email. This is its own Apps Script project with its own /exec URL (ROSTER_GATEWAY_URL in portal/js/roster.js).
 *
 * WHAT IT IS FOR
 *   lookup      Sign-up autofill. A brother registering for the portal types his roll number or his name, and the
 *               other fills itself in, so roll numbers in the portal match the chapter roll instead of being typed
 *               from memory. Any valid Google sign-in may ask: someone signing up has no portal account yet.
 *   rowsFor     The Brother List tab of the portal's Brother updates screen reads the Brother List row of each
 *               brother who sent an update, to show what differs from his update.
 *   updateRows  The same tab writes the changes the officer ticked.
 *   ping        A check with no sign-in: the version, the row count and where the headers are. Never a name.
 *
 * WHAT IT DELIBERATELY WILL NOT DO
 *   - lookup returns a name and a roll number only, one exact match at a time. It never returns contact details,
 *     there is no "list everyone" action, and it answers only so many times: each Google account, and everybody
 *     together, has a limit (countLookup), so asking for one number after another does not pull the roll down.
 *   - rowsFor and updateRows answer only portal admins and officers with the members capability (Member records),
 *     which every exec position holds. rowsFor returns contact details (phone, school and personal email) to them
 *     only, only for roll numbers that belong to portal accounts, and never PC or Executive Roles.
 *   - updateRows writes only Major, Minor(s), Graduation, Phone, School Email and Personal Email, only on the
 *     BrotherList tab. It never adds or deletes a row and never writes Roll Number, Name, PC or Executive Roles. It
 *     writes a cell only when the roll number matches exactly one row, that row still carries the name the officer
 *     saw, and the cell still shows what the officer saw. A value it does not take (empty, over 200 characters, more
 *     than one line, or one that starts like a formula) is refused for that cell alone. It never writes over a cell
 *     that holds a formula, and a cell the Sheet itself refuses (a validation rule, a protected range) is reported
 *     for that cell alone while the other cells are still written.
 *   - lookup, rowsFor and updateRows refuse GET: a GET would put the sign-in token in the URL and in Google's logs.
 *
 * HOW IT KNOWS THE CALLER IS REAL
 *   Every signed-in action checks the Firebase ID token with Google's Identity Toolkit (lookup needs nothing more:
 *   someone signing up has no portal account). rowsFor and updateRows then read the caller's own users/{uid} record
 *   from the Realtime Database with his own token. The database rules let a user read only his own record, so the
 *   database checks the token too. His role must be 'admin', or perms.members must be true, and never 'pending'.
 *
 * SETUP, REDEPLOY AND THE COLUMNS: portal/apps-script/README.md, "Chapter roll gateway".
 * After any change to this file: raise ROSTER_GATEWAY_VERSION, then Deploy, Manage deployments, pencil (Edit),
 * Version: New version, Deploy. That keeps the same /exec URL, and ?action=ping then shows the new version.
 * Tested in node on a fake Brother List by scripts/roster-gateway-tests.js. Run it after any change.
 */

// -- Config -------------------------------------------------------------------

// Version 2 (2026-12) added rowsFor and updateRows. The portal checks it with ping before it uses them. Version 3
// (2026-12) limits lookup and takes it by POST only.
var ROSTER_GATEWAY_VERSION = 3;

// Firebase Web API key, used only to ask Google whether a sign-in token is real.
// Safe to keep here: it is a public client key, already shipped in the site.
var FIREBASE_API_KEY = 'AIzaSyB7hAKBXbY79fd4UDDpV6cWLk_xvflCq8E';

// From portal/js/firebase-config.js (databaseURL). rowsFor and updateRows read the caller's own record here.
var FIREBASE_DB_URL = 'https://thetatauzd-2ab25-default-rtdb.firebaseio.com';

// Sign-up lookup: blank scans every tab and uses the one with the most rows. Set a name if that ever picks wrong.
var ROLL_SHEET_NAME = '';

// The Brother List sync reads and writes this tab only, never another one.
var WRITE_SHEET_NAME = 'BrotherList';

// Header text, matched trimmed and in any case. Roll Number and Name are only ever read, never written.
var ROLL_HEADERS = ['roll number', 'roll #', 'roll no', 'roll', 'rollnumber'];
var NAME_HEADERS = ['name', 'brother name', 'full name'];

// The only columns updateRows may write, by the portal's field name. Nothing else is ever written.
var LIST_FIELDS = {
  major: ['major'],
  minor: ['minor(s)', 'minors', 'minor'],
  graduation: ['graduation'],
  phone: ['phone'],
  schoolEmail: ['school email'],
  personalEmail: ['personal email']
};
var LIST_FIELD_ORDER = ['major', 'minor', 'graduation', 'phone', 'schoolEmail', 'personalEmail'];

var MAX_BODY_CHARS = 200000;
var MAX_ROWS = 200;           // roll numbers in one rowsFor, rows in one updateRows
var MAX_VALUE_CHARS = 200;    // a value to write (the portal's own limit for these fields)
var MAX_FROM_CHARS = 2000;    // what the officer saw in the cell
var LOCK_WAIT_MS = 10000;

// How often lookup answers in LOOKUP_SPAN_S seconds (6 hours, the longest a script cache keeps anything). A sign-up
// asks one to four times, once each time somebody leaves the name or the roll number box. The total is 40 people who
// each use up all of theirs, so a full room signing up in one evening never goes over it. Over the limit nothing
// breaks: the boxes are filled in by hand.
var LOOKUPS_PER_ACCOUNT = 10;
var LOOKUPS_IN_ALL = 400;
var LOOKUP_SPAN_S = 21600;

// Characters that show nothing: a value made only of these (and spaces) is empty and never written.
var INVISIBLE = /[\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]/g;
// The same characters at the start of a value, and after a leading + - or @ (with more signs), for formulaLike.
var LEADING_INVISIBLE = /^[\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]+/;
var LEADING_SIGNS = /^[+\-@\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]+/;

// -- Entry points -------------------------------------------------------------

function doPost(e) { return handle(e, 'POST'); }
function doGet(e)  { return handle(e, 'GET'); }

function handle(e, method) {
  try {
    var req = parseRequest(e);
    var action = req.action || 'lookup';

    if (action === 'rowsFor' || action === 'updateRows') {
      return json(listAction(action, e, method));
    }
    if (action === 'ping') {
      // Reports where the headers were found so a mis-shaped sheet can be
      // diagnosed without exposing any names.
      var found = locateRoll();
      return json({
        ok: true,
        version: ROSTER_GATEWAY_VERSION,
        rows: found ? found.rows.length : 0,
        tab: found ? found.tabName : null,
        headerRow: found ? found.headerRow : null,
        brotherList: listReport()
      });
    }
    if (action === 'lookup') {
      if (method !== 'POST') return json(fail('use-post', 'Send this as a POST request.'));
      countLookup(requireValidToken(req.idToken).localId);
      return json(lookup(req.rollNumber, req.name));
    }
    return json({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  }
}

function parseRequest(e) {
  if (e && e.postData && e.postData.contents) {
    try { return JSON.parse(e.postData.contents); } catch (ignored) {}
  }
  return (e && e.parameter) || {};
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * rowsFor and updateRows: a POST whose JSON body (at most MAX_BODY_CHARS) holds the action and the token, from an
 * admin or a members holder. A GET is refused before the token is used. Errors are { ok: false, code, error }.
 */
function listAction(action, e, method) {
  try {
    if (method !== 'POST') return fail('use-post', 'Send this as a POST request.');
    var raw = (e && e.postData && typeof e.postData.contents === 'string') ? e.postData.contents : '';
    var req = parseBody(raw);
    var token = typeof req.idToken === 'string' ? req.idToken.trim() : '';
    requireMembers(token);
    return action === 'rowsFor' ? rowsFor(req.rolls, token) : updateRows(req.rows, token);
  } catch (err) {
    return errorReply(err);
  }
}

// -- Identity -----------------------------------------------------------------

/**
 * Confirm the caller holds a real, unexpired Firebase sign-in. Throws otherwise.
 * No portal account is required: someone registering does not have one yet.
 */
function requireValidToken(idToken) {
  if (!idToken) throw codedError('not-signed-in', 'Sign in first.');

  var res = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY,
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }),
      muteHttpExceptions: true
    }
  );

  if (res.getResponseCode() !== 200) {
    throw codedError('not-signed-in', 'Your sign-in has expired. Sign in again.');
  }
  var body = JSON.parse(res.getContentText() || '{}');
  if (!body.users || !body.users.length) {
    throw codedError('not-signed-in', 'Could not verify your sign-in.');
  }
  return body.users[0];
}

/**
 * The caller must be a portal admin or hold the members capability, read from his own users/{uid} with his own
 * token. Returns his uid. Throws a coded error.
 */
function requireMembers(token) {
  if (!token || token.length > 4096) throw codedError('not-signed-in', 'Sign in to the portal first.');
  var uid = (requireValidToken(token) || {}).localId;
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    throw codedError('not-signed-in', 'Could not read your sign-in. Sign in again.');
  }
  var rec = readDb('users/' + encodeURIComponent(uid), token, 'your account',
    codedError('not-signed-in', 'Your sign-in expired. Reload the page and try again.'));
  var ok = !!rec && typeof rec === 'object' && rec.role !== 'pending' &&
    (rec.role === 'admin' || (!!rec.perms && typeof rec.perms === 'object' && rec.perms.members === true));
  if (!ok) throw codedError('not-allowed', 'Only admins and officers with Member records can use the Brother List.');
  return uid;
}

/**
 * A Realtime Database read with the caller's own token: the rules decide. Throws `refused` on 401 or 403. The token
 * rides in the URL, and Apps Script names the URL when it cannot reach the host, so that error is logged without it
 * (redact) and answered with a plain message.
 */
function readDb(path, token, what, refused) {
  var res;
  try {
    res = UrlFetchApp.fetch(
      FIREBASE_DB_URL + '/' + path + '.json?auth=' + encodeURIComponent(token),
      { muteHttpExceptions: true }
    );
  } catch (err) {
    console.error('Roster gateway: could not reach the database: ' + redact((err && err.message) || err));
    throw codedError('server-error', 'Could not reach the database to read ' + what + '. Try again.');
  }
  var code = res.getResponseCode();
  if (code === 401 || code === 403) throw refused;
  if (code !== 200) throw codedError('server-error', 'Could not read ' + what + ' (' + code + '). Try again.');
  try {
    return JSON.parse(res.getContentText() || 'null');
  } catch (err) {
    throw codedError('server-error', 'Could not read ' + what + '. Try again.');
  }
}

/** The roll numbers (listRollKey) of portal accounts: directory/{uid}/rollNumber, a pending sign-up's left out. */
function accountRolls(token) {
  var dir = readDb('directory', token, 'the portal directory',
    codedError('not-allowed', 'Your account cannot read the portal directory, so the Brother List cannot be matched.'));
  var out = {};
  if (!dir || typeof dir !== 'object') return out;
  Object.keys(dir).forEach(function (uid) {
    var d = dir[uid];
    if (!d || typeof d !== 'object' || d.status === 'pending') return;
    var key = listRollKey(typeof d.rollNumber === 'string' || typeof d.rollNumber === 'number' ? d.rollNumber : '');
    if (key) out[key] = true;
  });
  return out;
}

// -- Roll lookup --------------------------------------------------------------

/** Roll numbers appear as 396, "396", and 396.0. Kept as written. */
function normalizeRoll(v) {
  if (v === null || v === undefined) return '';
  var s = String(v).trim();
  if (!s) return '';
  if (/^\d+(\.0+)?$/.test(s)) return String(parseInt(s, 10));
  return s.toUpperCase();
}

/**
 * The digits inside a roll entry, used for matching.
 *
 * About 6% of the roll carries office letters after the number, marking who has
 * held a chapter office:
 *
 *   X  current regent      XX  past regent
 *   YY past vice regent    TT  standards
 *   WW marshal             !   just marks the end of the roll number
 *
 * None of it changes who the brother is, so matching ignores it entirely and
 * compares digits only: "415X!" is roll 415. The sheet keeps its own notation.
 */
function rollCore(v) {
  return String(v === null || v === undefined ? '' : v).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

/**
 * A roll number for the Brother List sync (rowsFor, updateRows): its first run of digits, leading zeros dropped, the
 * same rule as the portal's OpsCore.rollKey. Office letters and anything after the number are ignored: "415X!" is 415,
 * "0505" is 505, the text "396.0" is 396 (as lookup's normalizeRoll reads it), and a portal roll "501 (F23)" is 501.
 * (lookup keeps rollCore, unchanged.)
 */
function listRollKey(v) {
  var m = String(v === null || v === undefined ? '' : v).match(/\d+/);
  return m ? m[0].replace(/^0+(?=\d)/, '') : '';
}

function normalizeName(v) {
  return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Find the roll wherever it actually lives. The header is not reliably on row 1
 * of the first tab (sheets pick up title rows and get reordered), so every tab
 * is scanned for the first row carrying both a roll-number and a name column.
 * Returns null if no tab looks like a roll.
 */
function locateRoll() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ROLL_SHEET_NAME
    ? [ss.getSheetByName(ROLL_SHEET_NAME)].filter(Boolean)
    : ss.getSheets();

  var best = null;

  for (var s = 0; s < sheets.length; s++) {
    var sheet = sheets[s];
    var values;
    try { values = sheet.getDataRange().getValues(); } catch (ignored) { continue; }
    if (!values || !values.length) continue;

    var limit = Math.min(values.length, 20);
    for (var r = 0; r < limit; r++) {
      var headers = values[r].map(function (h) {
        return String(h || '').trim().toLowerCase();
      });

      // Accept a few spellings; "roll #" and "roll" show up as often as the full name.
      var rollCol = indexOfAny(headers, ROLL_HEADERS);
      var nameCol = indexOfAny(headers, NAME_HEADERS);
      if (rollCol === -1 || nameCol === -1) continue;

      // Only these two fields are kept for lookup, so nothing else can leak from it.
      var out = [];
      for (var i = r + 1; i < values.length; i++) {
        var roll = normalizeRoll(values[i][rollCol]);
        var nm = String(values[i][nameCol] || '').trim();
        if (roll || nm) out.push({ roll: roll, name: nm });
      }

      // Keep the richest match rather than the first. A lookup/search tab can
      // carry the same headers as the roll while holding no data underneath, and
      // taking the first hit would return an empty roster.
      if (!best || out.length > best.rows.length) {
        best = { rows: out, tabName: sheet.getName(), headerRow: r + 1 };
      }
      break;   // one header row per tab is enough
    }
  }
  return best;
}

function indexOfAny(headers, candidates) {
  for (var c = 0; c < candidates.length; c++) {
    var i = headers.indexOf(candidates[c]);
    if (i !== -1) return i;
  }
  return -1;
}

/** Cached so repeated lookups during one sign-up don't re-read 600+ rows. */
function rollTable() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('rollTable');
  if (hit) {
    try { return JSON.parse(hit); } catch (ignored) {}
  }

  var found = locateRoll();
  if (!found) {
    throw new Error('No tab has both a roll-number column and a name column. ' +
      'Check the header row of the Brother List.');
  }

  cache.put('rollTable', JSON.stringify(found.rows), 900);   // 15 minutes
  return found.rows;
}

/**
 * Counts one lookup for this Google account and one for everybody, and throws once either has reached its limit. The
 * counts start again every LOOKUP_SPAN_S, by the clock. Under the lock: calls sent all at once would read the same count.
 */
function countLookup(account) {
  var over = codedError('busy', 'Too many lookups. Type your roll number and name yourself.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) throw over;
  try {
    var cache = CacheService.getScriptCache();
    var all = 'lookups:' + Math.floor(Date.now() / (LOOKUP_SPAN_S * 1000)), mine = all + ':' + account;
    var asked = Number(cache.get(mine)) || 0, askedInAll = Number(cache.get(all)) || 0;
    if (asked >= LOOKUPS_PER_ACCOUNT || askedInAll >= LOOKUPS_IN_ALL) throw over;
    cache.put(mine, String(asked + 1), LOOKUP_SPAN_S);
    cache.put(all, String(askedInAll + 1), LOOKUP_SPAN_S);
  } finally {
    lock.releaseLock();
  }
}

/**
 * One exact match, either direction. Returns name and roll number only.
 * There is no partial or prefix matching on purpose: that would let the roll be
 * walked a letter at a time.
 */
function lookup(rollNumber, name) {
  var rows = rollTable();

  // rollNumber is the plain number the portal stores, without the sheet's status letters.
  function result(row) {
    return {
      ok: true,
      found: true,
      rollNumber: rollCore(row.roll) || row.roll,
      name: row.name
    };
  }

  var wantRoll = rollCore(rollNumber);
  if (wantRoll) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].roll && rollCore(rows[i].roll) === wantRoll) return result(rows[i]);
    }
    return { ok: true, found: false };
  }

  var wantName = normalizeName(name);
  if (wantName) {
    var matches = rows.filter(function (r) { return normalizeName(r.name) === wantName; });
    if (matches.length === 1) return result(matches[0]);
    // Two brothers with the same name: make them pick by roll number instead of
    // guessing wrong and stamping the wrong roll onto their portal account.
    if (matches.length > 1) {
      return { ok: true, found: false, ambiguous: true, count: matches.length };
    }
    return { ok: true, found: false };
  }

  return { ok: true, found: false };
}

// -- Brother List sync (rowsFor, updateRows) ----------------------------------

/**
 * The BrotherList tab, read fresh: { sheet, headerRow (1-based), rollCol, nameCol, cols: { field: 0-based column,
 * or -1 }, missing: [fields with no column], values, display }. values[i] and display[i] are sheet row i + 1, so a
 * row never loses its place (empty rows included). Throws 'no-sheet' when the tab or its header is missing: it never
 * falls back to another tab.
 */
function readList() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(WRITE_SHEET_NAME);
  if (!sheet) throw codedError('no-sheet', 'The Brother List has no tab named ' + WRITE_SHEET_NAME + '. The owner can check it with ?action=ping.');
  var range = sheet.getDataRange();
  var values = range.getValues();
  var display = range.getDisplayValues();
  var limit = Math.min(values.length, 20);
  for (var r = 0; r < limit; r++) {
    var headers = values[r].map(function (h) {
      return String(h === null || h === undefined ? '' : h).trim().toLowerCase();
    });
    var rollCol = indexOfAny(headers, ROLL_HEADERS);
    var nameCol = indexOfAny(headers, NAME_HEADERS);
    if (rollCol === -1 || nameCol === -1) continue;
    var cols = {}, missing = [];
    LIST_FIELD_ORDER.forEach(function (f) {
      var c = indexOfAny(headers, LIST_FIELDS[f]);
      if (c === rollCol || c === nameCol) c = -1;   // a roll number or a name is never written
      cols[f] = c;
      if (c === -1) missing.push(f);
    });
    return { sheet: sheet, headerRow: r + 1, rollCol: rollCol, nameCol: nameCol, cols: cols, missing: missing, values: values, display: display };
  }
  throw codedError('no-sheet', 'The ' + WRITE_SHEET_NAME + ' tab has no header row with Roll Number and Name.');
}

/** For ping: the BrotherList header row and the columns it lacks. No values. null without the tab or its header. */
function listReport() {
  try {
    var list = readList();
    return { tab: WRITE_SHEET_NAME, headerRow: list.headerRow, missing: list.missing };
  } catch (err) {
    return null;
  }
}

/** The 0-based indexes of the rows under the header whose roll number (listRollKey) is this one. A date or a tick box is no roll. */
function rowsWithRoll(list, key) {
  var out = [];
  for (var i = list.headerRow; i < list.values.length; i++) {
    var v = list.values[i][list.rollCol];
    if ((typeof v === 'string' || typeof v === 'number') && listRollKey(v) === key) out.push(i);
  }
  return out;
}

/**
 * { roll (as sent, trimmed), key, ok }. ok is false for a roll the Brother List cannot hold: no number of 1 to 6
 * digits, or over 20 characters. A roll that is not text or a number is a bad request.
 */
function readRoll(v) {
  if (typeof v !== 'string' && typeof v !== 'number') throw codedError('bad-request', 'A roll number is missing.');
  var roll = String(v).trim(), key = listRollKey(roll);
  return { roll: roll, key: key, ok: !!roll && roll.length <= 20 && /^[0-9]{1,6}$/.test(key) };
}

/** A roll to write: readRoll, or a bad-request error when the Brother List cannot hold it. */
function cleanRoll(v) {
  var r = readRoll(v);
  if (!r.ok) throw codedError('bad-request', 'That is not a roll number: ' + r.roll.slice(0, 20) + '.');
  return r;
}

function cleanList(v, what) {
  if (!Array.isArray(v) || !v.length) throw codedError('bad-request', 'Send at least one ' + what + '.');
  if (v.length > MAX_ROWS) throw codedError('bad-request', 'Send at most ' + MAX_ROWS + ' ' + what + 's at a time.');
  return v;
}

/**
 * { action:'rowsFor', idToken, rolls: ['501', ...] } (at most MAX_ROWS)
 * -> { ok:true, rows: [one per roll asked, in order] }, each
 *    { roll, found:true, result:'found', name, missing: [fields with no column], major, minor, graduation, phone,
 *      schoolEmail, personalEmail }, or { roll, found:false, result:'not found' }, or
 *    { roll, found:false, result:'ambiguous', count } (the roll is on 2 or more rows: nothing from any of them), or
 *    { roll, found:false, result:'bad roll' } (no number of 1 to 6 digits, or over 20 characters: only that roll).
 * Values are the cells as the Sheet shows them (display values), not trimmed, so updateRows can tell whether a cell
 * (or the row's name) changed since. A roll number that belongs to no portal account is 'not found', whatever the
 * Sheet holds. Roll numbers match on listRollKey.
 */
function rowsFor(rolls, token) {
  var wanted = cleanList(rolls, 'roll number').map(readRoll);
  var accounts = accountRolls(token);
  var list = readList();
  return {
    ok: true,
    rows: wanted.map(function (w) {
      if (!w.ok) return { roll: w.roll, found: false, result: 'bad roll' };
      var hits = accounts[w.key] === true ? rowsWithRoll(list, w.key) : [];
      if (hits.length > 1) return { roll: w.roll, found: false, result: 'ambiguous', count: hits.length };
      if (!hits.length) return { roll: w.roll, found: false, result: 'not found' };
      var i = hits[0];
      var out = { roll: w.roll, found: true, result: 'found', name: list.display[i][list.nameCol], missing: list.missing.slice() };
      LIST_FIELD_ORDER.forEach(function (f) {
        out[f] = list.cols[f] === -1 ? '' : list.display[i][list.cols[f]];
      });
      return out;
    })
  };
}

/**
 * True when a Sheet could read the value as a formula: its first visible character is '=', or it starts with '+', '-'
 * or '@' and then either the first character after the signs and spaces is '(' or the value holds anything but digits,
 * spaces and punctuation (a letter: a function or a cell name). A phone such as '+1 (803) 555-0199', '-5' or a lone
 * '-' is plain text. The same test as OpsCore.formulaLike, which keeps such values out of the portal in the first place.
 */
function formulaLike(v) {
  var t = String(v).replace(LEADING_INVISIBLE, ''), c = t.charAt(0);
  if (c === '=') return true;
  if (c !== '+' && c !== '-' && c !== '@') return false;
  return t.replace(LEADING_SIGNS, '').charAt(0) === '(' || /[^0-9\s\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(t);
}

/**
 * A value to write, trimmed: { to, bad }. bad is true when the Brother List does not take it: nothing visible in it (an
 * empty value never clears a cell), over MAX_VALUE_CHARS characters, a line break, tab, line or paragraph separator or
 * other control character, or a value that starts like a formula (formulaLike). A bad value is refused for its cell
 * alone ('bad value'). A value that is not text is a bad request.
 */
function cleanValue(v) {
  if (typeof v !== 'string') throw codedError('bad-request', 'Each value must be text.');
  var s = v.trim();
  return { to: s, bad: !s.replace(INVISIBLE, '') || s.length > MAX_VALUE_CHARS || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s) || formulaLike(s) };
}

/** The rows of an updateRows request, checked whole before anything is read or written. */
function cleanUpdateRows(rows) {
  var seen = {};
  return cleanList(rows, 'row').map(function (r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw codedError('bad-request', 'Each row must be { roll, name, fields }.');
    var roll = cleanRoll(r.roll);
    if (seen[roll.key]) throw codedError('bad-request', 'Roll ' + roll.roll + ' is in the request twice.');
    seen[roll.key] = true;
    if (typeof r.name !== 'string' || r.name.length > MAX_FROM_CHARS) throw codedError('bad-request', 'Each row must say the name its row showed (name).');
    var f = r.fields;
    if (!f || typeof f !== 'object' || Array.isArray(f)) throw codedError('bad-request', 'Row ' + roll.roll + ' has no fields.');
    var keys = Object.keys(f);
    if (!keys.length) throw codedError('bad-request', 'Row ' + roll.roll + ' has no fields.');
    var fields = {};
    keys.forEach(function (k) {
      // Only the six columns, never Roll Number, Name, PC or Executive Roles (nor __proto__ and friends).
      if (!Object.prototype.hasOwnProperty.call(LIST_FIELDS, k)) {
        throw codedError('bad-request', 'The Brother List script does not write ' + String(k).slice(0, 40) + '.');
      }
      var v = f[k];
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw codedError('bad-request', 'Each field must be { to, from }.');
      if (typeof v.from !== 'string' || v.from.length > MAX_FROM_CHARS) throw codedError('bad-request', 'Each field must say what the cell showed (from).');
      var to = cleanValue(v.to);
      fields[k] = { to: to.to, bad: to.bad, from: v.from };
    });
    return { roll: roll.roll, key: roll.key, name: r.name, fields: fields };
  });
}

/**
 * { action:'updateRows', idToken, rows: [{ roll, name, fields: { major: { to, from }, ... } }] } (at most MAX_ROWS);
 * name is the row's Name as rowsFor showed it.
 * -> { ok:true, results: [one per row, in order] }, each { roll, result, fields }:
 *    result 'updated' (one row matched and at least one cell was written), 'skipped' (it matched, nothing written),
 *    'not found' (no row, or not a portal account's roll), 'ambiguous' (2 or more rows: nothing written; count),
 *    'changed since' (the row's Name is no longer the name sent, in any case or spacing: the roll may have moved to
 *    another brother's row, so nothing is written on it);
 *    fields { field: 'updated' | 'bad value' (a value the Brother List does not take, see cleanValue: not written) |
 *    'no column' | 'same' (the cell already shows the new value) | 'formula' (the cell holds a formula: never written
 *    over) | 'changed since' (the cell no longer shows from: not written) | 'refused' (the Sheet refused the write: a
 *    data validation rule, a protected range or a Sheets error; the cell is left as it was) }.
 * A row is 'updated' when at least one of its cells was written. Everything is read again inside the lock (rows can
 * be sorted or inserted at any time), each cell is written on its own (never a whole row), a cell the Sheet refuses
 * never stops the others, and the Sheet is flushed before the lock is released.
 */
function updateRows(rows, token) {
  var asked = cleanUpdateRows(rows);
  var accounts = accountRolls(token);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_WAIT_MS)) return fail('busy', 'Someone else is updating the Brother List right now. Try again in a minute.');
  try {
    var list = readList();
    var formulas = list.sheet.getDataRange().getFormulas();   // same rows as list.values: read inside the lock too
    var writes = [];
    var results = asked.map(function (r) {
      var hits = accounts[r.key] === true ? rowsWithRoll(list, r.key) : [];
      if (hits.length > 1) return { roll: r.roll, result: 'ambiguous', count: hits.length, fields: {} };
      if (!hits.length) return { roll: r.roll, result: 'not found', fields: {} };
      var i = hits[0], res = { roll: r.roll, result: 'skipped', fields: {} };
      if (normalizeName(list.display[i][list.nameCol]) !== normalizeName(r.name)) return { roll: r.roll, result: 'changed since', fields: {} };
      LIST_FIELD_ORDER.forEach(function (f) {
        var want = r.fields[f];
        if (!want) return;
        if (want.bad) { res.fields[f] = 'bad value'; return; }
        var col = list.cols[f];
        if (col === -1) { res.fields[f] = 'no column'; return; }
        var now = String(list.display[i][col]);
        if (now === want.to) { res.fields[f] = 'same'; return; }
        if (formulas[i] && formulas[i][col]) { res.fields[f] = 'formula'; return; }
        if (now !== want.from) { res.fields[f] = 'changed since'; return; }
        writes.push({ row: i + 1, col: col, value: want.to, old: list.values[i][col], res: res, field: f });
        res.fields[f] = 'updated';
      });
      return res;
    });
    writeText(list.sheet, writes);   // marks each cell the Sheet refused
    results.forEach(function (res) {
      var f = res.fields;
      if (res.result === 'skipped' && Object.keys(f).some(function (k) { return f[k] === 'updated'; })) res.result = 'updated';
    });
    return { ok: true, results: results };
  } finally {
    SpreadsheetApp.flush();   // every write saved before the next caller can read
    lock.releaseLock();
  }
}

/**
 * Writes each value as plain text: the cell's number format becomes '@' first, so a phone keeps every digit (a
 * leading zero too), a date-like Graduation stays as typed, and text that starts with + - or @ is text, never a
 * formula. Then, as a second guard, any written cell the Sheet still holds as a formula is written again behind an
 * apostrophe (the Sheet's own "this is text" mark), so an update can never put a formula in the Brother List.
 * A cell the Sheet refuses (a data validation rule that rejects input, a protected range, any error from the Sheet)
 * is marked 'refused' (w.res.fields[w.field]) and put back as it was (its number format, and its value when the second
 * guard could not rewrite it); the other cells are still written.
 * writes: [{ row (1-based), col (0-based), value, old (the cell's value before), res, field }].
 */
function writeText(sheet, writes) {
  function refuse(w) { w.res.fields[w.field] = 'refused'; }
  function putBack(range, w, value) {
    try { if (w.fmt !== null) range.setNumberFormat(w.fmt); } catch (ignored) {}
    if (value !== undefined) { try { range.setValue(value); } catch (ignored2) {} }
  }
  var done = [];
  writes.forEach(function (w) {
    var range = null;
    w.fmt = null;
    try {
      range = sheet.getRange(w.row, w.col + 1);
      w.fmt = range.getNumberFormat();
      range.setNumberFormat('@').setValue(w.value);
      done.push(w);
    } catch (err) {
      refuse(w);
      if (range) putBack(range, w);
    }
  });
  if (!done.length) return;
  var formulas = sheet.getDataRange().getFormulas();
  done.forEach(function (w) {
    if (!(formulas[w.row - 1] && formulas[w.row - 1][w.col])) return;
    var range = sheet.getRange(w.row, w.col + 1);
    try {
      range.setValue("'" + w.value);
    } catch (err) {
      refuse(w);
      putBack(range, w, w.old === null || w.old === undefined ? '' : w.old);   // never leave a formula behind
    }
  });
}

// -- Errors and requests ------------------------------------------------------

/** An error whose message is safe to show. Anything else gets a plain message (see errorReply). */
function codedError(code, message) {
  var err = new Error(message);
  err.code = code;
  err.gatewayError = true;
  return err;
}

function errorReply(err) {
  if (err && err.gatewayError && err.code) return fail(err.code, err.message);
  console.error('Roster gateway error: ' + redact((err && err.stack) || err));
  return fail('server-error', 'Something went wrong in the Brother List script. Try again later.');
}

/**
 * Text for the log with every sign-in token taken out: the value after auth= (a database URL carries the caller's
 * token there) and anything shaped like an ID token. The script's logs can be opened by the sheet's editors.
 */
function redact(text) {
  return String(text).replace(/([?&]auth=)[^&\s"'<>]*/gi, '$1[hidden]').replace(/eyJ[A-Za-z0-9_\-]*\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]*/g, '[hidden]');
}

function fail(code, message) {
  return { ok: false, code: code, error: message };
}

function parseBody(raw) {
  if (!raw) throw codedError('bad-request', 'Empty request.');
  if (raw.length > MAX_BODY_CHARS) throw codedError('bad-request', 'Request too large.');
  var req;
  try { req = JSON.parse(raw); } catch (e) { throw codedError('bad-request', 'The request is not JSON.'); }
  if (!req || typeof req !== 'object' || Array.isArray(req)) throw codedError('bad-request', 'The request is not an object.');
  return req;
}
