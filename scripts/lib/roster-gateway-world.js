/**
 * An in-memory world for portal/apps-script/RosterGateway.gs, shared by scripts/roster-gateway-tests.js and
 * scripts/brother-updates-tests.js. The script runs in a vm sandbox with stand-ins for SpreadsheetApp, LockService,
 * CacheService, UrlFetchApp and ContentService, so nothing touches Google, Firebase or a real Sheet.
 *
 * The fake Sheet behaves like a real one where it matters for writes:
 *   - a cell in the default (Automatic) number format reads what is written: text that looks like a number becomes a
 *     number (a phone loses a leading zero), text that starts with = + - or @ becomes a formula (its value '#ERROR!'),
 *     and a leading apostrophe marks text and is not kept;
 *   - a cell whose number format is plain text ('@') keeps what is written, character for character, as text;
 *   - with opts.formulasIgnoreTextFormat the Sheet still reads = + - @ as a formula in a plain-text cell (a Sheet
 *     that behaves worse than expected), to test the gateway's second guard;
 *   - w.refuseCell(row, col, kind) makes one cell refuse writes as a real Sheet can: 'validation' (a data validation
 *     rule set to reject input: setValue throws, the number format can still change) or 'protected' (a protected range
 *     the script's account cannot edit: setNumberFormat and setValue both throw). Nothing changes in a refused write.
 * Display values are what the Sheet shows: a number as its digits, a formula as its value.
 *
 * The Realtime Database REST reads (users/{uid}.json and directory.json, each ?auth=<token>) answer only with the
 * right token, as the rules do: a user reads his own record; an approved (not pending) user reads the directory.
 * Identity Toolkit knows every token made by user(). Every name, roll, phone and email is invented.
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..', '..');
var GS_PATH = 'portal/apps-script/RosterGateway.gs';
var DB = 'https://thetatauzd-2ab25-default-rtdb.firebaseio.com';
var IDT = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=';

var HEADER = ['PC', 'Roll Number', 'Name', 'Major', 'Minor(s)', 'Graduation', 'Executive Roles', 'Phone', 'School Email', 'Personal Email'];

/** The invented Brother List: a title row, the header on row 2, an empty row, office letters, a duplicate roll. */
function brotherList() {
  return [
    ['Zeta Delta Brother List (invented)'],
    HEADER.slice(),
    ['Alpha', 501, 'Avery Quill', 'Mechanical Engineering', '', 'Spring 2027', '', 8035550101, 'aquill@school.example', 'avery.q@example.com'],
    ['Alpha', '502', 'Blake Fenn', 'Civil Engineering', 'Mathematics', 'May 2028', 'Scribe', '(803) 555-0102', 'bfenn@school.example', ''],
    [],
    ['Beta', '415X!', 'Casey Dune', 'Electrical Engineering', '', 'Fall 2026', 'Regent', '803-555-0103', 'cdune@school.example', 'casey.d@example.com'],
    ['Beta', 503, 'Drew Elm', 'Computer Science', '', '2029', '', '', '', ''],
    ['Gamma', '503', 'Emery Gale', 'Biomedical Engineering', '', 'Spring 2029', '', '', '', ''],
    ['Gamma', 504, 'Finley Hart', 'Chemical Engineering', '', 'Spring 2028', '', '803-555-0104', 'fhart@school.example', ''],
    ['Delta', '0505', 'Gray Isles', 'Aerospace Engineering', '', 'Fall 2027', '', '', '', '']
  ];
}

/** The portal's directory: U1 to U5 match rows above; 504 belongs to a pending sign-up only; U6 has no roll number. */
function directory() {
  return {
    U1: { name: 'Avery Quill', rollNumber: '501', status: 'active' },
    U2: { name: 'Blake Fenn', rollNumber: '502', status: 'active' },
    U3: { name: 'Casey Dune', rollNumber: '415', status: 'coop' },
    U4: { name: 'Drew Elm', rollNumber: '503', status: 'active' },
    U5: { name: 'Gray Isles', rollNumber: '505', status: 'active' },
    U6: { name: 'Harper Jun', rollNumber: '', status: 'active' },
    PD2: { name: 'Pending Person', rollNumber: '504', status: 'pending' }
  };
}

function isDate(v) { return Object.prototype.toString.call(v) === '[object Date]'; }
function blank(v) { return v === '' || v === null || v === undefined; }

/** What a Sheet does with a written value: { v (the value), f (the formula, '' when none) }. */
function parse(v, plainText, formulasIgnoreTextFormat) {
  if (typeof v !== 'string') return { v: v, f: '' };
  if (plainText && !formulasIgnoreTextFormat) return { v: v, f: '' };
  // Automatic, or (formulasIgnoreTextFormat) a plain-text cell that still reads formulas and the apostrophe mark
  if (v.charAt(0) === "'") return { v: v.slice(1), f: '' };
  if (/^[=+\-@]/.test(v)) return { v: '#ERROR!', f: v };
  if (!plainText && /^\d+(\.\d+)?$/.test(v)) return { v: Number(v), f: '' };
  return { v: v, f: '' };
}
function display(c) {
  if (!c || blank(c.v)) return '';
  if (isDate(c.v)) return (c.v.getMonth() + 1) + '/' + c.v.getDate() + '/' + c.v.getFullYear();
  if (typeof c.v === 'boolean') return c.v ? 'TRUE' : 'FALSE';
  return String(c.v);
}

function FakeSheet(name, rows, world) {
  this.name = name;
  this.world = world;
  this.grid = [];   // grid[r][c] = { v, f, fmt }
  var self = this;
  (rows || []).forEach(function (row, r) {
    (row || []).forEach(function (v, c) { self.cellAt(r + 1, c + 1).v = v; });
  });
}
FakeSheet.prototype.getName = function () { return this.name; };
FakeSheet.prototype.cellAt = function (r, c) {
  while (this.grid.length < r) this.grid.push([]);
  var row = this.grid[r - 1];
  while (row.length < c) row.push({ v: '', f: '', fmt: '' });
  return row[c - 1];
};
FakeSheet.prototype.peek = function (r, c) { var row = this.grid[r - 1]; return (row && row[c - 1]) || { v: '', f: '', fmt: '' }; };
FakeSheet.prototype.getLastRow = function () {
  for (var r = this.grid.length; r >= 1; r--) {
    if (this.grid[r - 1].some(function (c) { return !blank(c.v) || c.f; })) return r;
  }
  return 0;
};
FakeSheet.prototype.getLastColumn = function () {
  var last = 0;
  this.grid.forEach(function (row) {
    for (var c = row.length; c >= 1; c--) { if (!blank(row[c - 1].v) || row[c - 1].f) { if (c > last) last = c; break; } }
  });
  return last;
};
FakeSheet.prototype.getRange = function (r, c, nr, nc) {
  var sheet = this, w = this.world;
  nr = nr || 1; nc = nc || 1;
  if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error('Bad range');
  function each(fn) {
    var out = [];
    for (var i = 0; i < nr; i++) { var row = []; for (var j = 0; j < nc; j++) row.push(fn(sheet.peek(r + i, c + j))); out.push(row); }
    return out;
  }
  function one(what) { if (nr !== 1 || nc !== 1) throw new Error(what + ' on a range bigger than one cell'); }
  var range = {
    getValues: function () { w.reads++; return each(function (x) { return x.v; }); },
    getDisplayValues: function () { w.reads++; return each(display); },
    getFormulas: function () { w.reads++; return each(function (x) { return x.f || ''; }); },
    getFormula: function () { one('getFormula'); return sheet.peek(r, c).f || ''; },
    getNumberFormat: function () { one('getNumberFormat'); return sheet.peek(r, c).fmt || ''; },
    getDisplayValue: function () { one('getDisplayValue'); return display(sheet.peek(r, c)); },
    setNumberFormat: function (fmt) {
      for (var i = 0; i < nr; i++) for (var j = 0; j < nc; j++) {
        if (w.refused[sheet.name + ':' + (r + i) + ':' + (c + j)] === 'protected') throw new Error('You are trying to edit a protected cell or object. Please contact the spreadsheet owner to remove protection if you need to edit.');
      }
      for (var i2 = 0; i2 < nr; i2++) for (var j2 = 0; j2 < nc; j2++) sheet.cellAt(r + i2, c + j2).fmt = fmt;
      w.wrote(sheet, 'format', r, c, fmt);
      return range;
    },
    setValue: function (v) {
      one('setValue');
      var refused = w.refused[sheet.name + ':' + r + ':' + c];
      if (refused === 'protected') throw new Error('You are trying to edit a protected cell or object. Please contact the spreadsheet owner to remove protection if you need to edit.');
      if (refused === 'validation') throw new Error('The data you entered in cell R' + r + 'C' + c + ' violates the data validation rules set on this cell.');
      var cell = sheet.cellAt(r, c), p = parse(v, cell.fmt === '@', w.opts.formulasIgnoreTextFormat);
      cell.v = p.v; cell.f = p.f;
      w.wrote(sheet, 'value', r, c, v);
      return range;
    },
    setValues: function () { throw new Error('The gateway must write one cell at a time (setValue), never a block'); },
    clear: function () { throw new Error('The gateway must never clear a range'); }
  };
  return range;
};
FakeSheet.prototype.getDataRange = function () {
  var lr = this.getLastRow(), lc = this.getLastColumn();
  if (!lr || !lc) return { getValues: function () { return [['']]; }, getDisplayValues: function () { return [['']]; }, getFormulas: function () { return [['']]; } };
  return this.getRange(1, 1, lr, lc);
};
['insertRowBefore', 'insertRowAfter', 'insertRowsBefore', 'insertRowsAfter', 'deleteRow', 'deleteRows', 'appendRow', 'clear', 'clearContents', 'sort'].forEach(function (m) {
  FakeSheet.prototype[m] = function () { throw new Error('The gateway must never ' + m + ' (it never adds or deletes rows)'); };
});
/** Every cell as [value, formula, format], for "nothing changed" checks. */
FakeSheet.prototype.snapshot = function () {
  return JSON.stringify(this.grid.map(function (row) { return row.map(function (c) { return [isDate(c.v) ? 'D' + c.v.getTime() : c.v, c.f, c.fmt]; }); }));
};
/** The cell at a 1-based row and a header name. */
FakeSheet.prototype.at = function (r, header) { return this.peek(r, HEADER.indexOf(header) + 1); };

/**
 * opts: { brotherList (rows), directory, tabs: { name: rows } (more tabs), formulasIgnoreTextFormat, noBrotherList }
 * Returns { ctx (the script's globals), sheets, list (the BrotherList sheet), lock, fetches, logs, user(uid, record)
 * -> token, post(obj), get(params), raw(postData, method), snapshot() }.
 */
function makeWorld(opts) {
  opts = opts || {};
  var src = fs.readFileSync(path.join(root, GS_PATH), 'utf8');
  var w = { opts: opts, reads: 0, writes: [], fetches: [], logs: [], refused: {} };
  /** One BrotherList cell (1-based row and column) refuses writes: 'validation' or 'protected' (see the top). */
  w.refuseCell = function (r, c, kind) { w.refused['BrotherList:' + r + ':' + c] = kind; };
  // dirty: a Sheet write since the last flush. unsaved: locks released with a write not saved yet.
  var lock = { held: 0, taken: 0, fail: false, dirty: false, flushes: 0, unsaved: 0, writesOutsideLock: 0 };
  w.lock = lock;
  w.wrote = function (sheet, kind, r, c, v) {
    lock.dirty = true;
    if (!lock.held) lock.writesOutsideLock++;
    w.writes.push({ sheet: sheet.name, kind: kind, row: r, col: c, value: v });
  };

  var sheets = {};
  if (!opts.noBrotherList) sheets.BrotherList = new FakeSheet('BrotherList', opts.brotherList || brotherList(), w);
  Object.keys(opts.tabs || {}).forEach(function (n) { sheets[n] = new FakeSheet(n, opts.tabs[n], w); });
  var ss = {
    getSheetByName: function (n) { return sheets[n] || null; },
    getSheets: function () { return Object.keys(sheets).map(function (k) { return sheets[k]; }); },
    insertSheet: function () { throw new Error('The gateway must never add a tab'); }
  };

  var cacheStore = {};
  var cache = {
    get: function (k) { return Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null; },
    put: function (k, v, seconds) {
      if (typeof v !== 'string') throw new Error('Cache values must be strings');
      if (!(seconds >= 1 && seconds <= 21600)) throw new Error('A cache keeps a value for 1 to 21600 seconds');
      cacheStore[k] = v;
    },
    remove: function (k) { delete cacheStore[k]; }
  };
  w.cacheStore = cacheStore;

  function took() { if (!lock.held) lock.dirty = false; lock.held++; lock.taken++; }
  var lockService = {
    getScriptLock: function () {
      var mine = false;
      return {
        tryLock: function () { if (lock.fail) return false; took(); mine = true; return true; },
        waitLock: function () { if (lock.fail) throw new Error('Lock timeout'); took(); mine = true; },
        releaseLock: function () {
          if (!mine) return;
          if (lock.dirty) lock.unsaved++;
          lock.held--;
          mine = false;
        },
        hasLock: function () { return mine; }
      };
    }
  };

  var tokens = {};   // token -> uid
  var records = {};  // uid -> users/{uid}
  w.directory = opts.directory || directory();
  w.dbDown = false;
  w.idtDown = false;
  function reply(code, body) { return { getResponseCode: function () { return code; }, getContentText: function () { return body; } }; }
  var urlFetch = {
    fetch: function (url, o) {
      w.fetches.push({ url: url, opts: o });
      if (url.indexOf(IDT) === 0) {
        if (w.idtDown) throw new Error('Address unavailable: ' + url);
        var key = url.slice(IDT.length), body = {};
        try { body = JSON.parse((o && o.payload) || '{}'); } catch (e) { body = {}; }
        if (!o || o.method !== 'post' || !key) return reply(400, '{"error":{"message":"INVALID_REQUEST"}}');
        var uid = tokens[body.idToken];
        return uid ? reply(200, JSON.stringify({ users: [{ localId: uid, email: uid.toLowerCase() + '@example.com' }] })) : reply(400, '{"error":{"message":"INVALID_ID_TOKEN"}}');
      }
      if (url.indexOf(DB + '/') === 0) {
        if (w.dbDown) return reply(500, '{"error":"Internal"}');
        var m = /^https:\/\/thetatauzd-2ab25-default-rtdb\.firebaseio\.com\/(users\/([^.\/?]+)|directory)\.json\?auth=(.+)$/.exec(url);
        if (!m) return reply(404, 'not found');
        var who = tokens[decodeURIComponent(m[3])];
        if (!who) return reply(401, '{"error":"Permission denied"}');
        if (m[2] !== undefined) {
          return decodeURIComponent(m[2]) === who ? reply(200, JSON.stringify(records[who] === undefined ? null : records[who])) : reply(401, '{"error":"Permission denied"}');
        }
        var me = records[who];
        if (!me || me.role === 'pending') return reply(401, '{"error":"Permission denied"}');
        return reply(200, JSON.stringify(w.directory));
      }
      return reply(404, 'not found');
    }
  };
  var quiet = {
    log: function () { w.logs.push(['log'].concat([].slice.call(arguments)).join(' ')); },
    warn: function () { w.logs.push(['warn'].concat([].slice.call(arguments)).join(' ')); },
    error: function () { w.logs.push(['error'].concat([].slice.call(arguments)).join(' ')); }
  };
  var sandbox = {
    console: quiet,
    Date: Date,
    SpreadsheetApp: {
      getActiveSpreadsheet: function () { return ss; },
      flush: function () { lock.dirty = false; lock.flushes++; }
    },
    CacheService: { getScriptCache: function () { return cache; } },
    LockService: lockService,
    UrlFetchApp: urlFetch,
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: function (s) {
        return { content: s, mime: null, setMimeType: function (m) { this.mime = m; return this; }, getContent: function () { return this.content; } };
      }
    }
  };
  var ctx = vm.createContext(sandbox);
  vm.runInContext(src, ctx, { filename: GS_PATH });

  var n = 0;
  w.ctx = ctx;
  w.sheets = sheets;
  w.list = sheets.BrotherList || null;
  w.records = records;
  /** A signed-in user with this users/{uid} record; returns his token. */
  w.user = function (uid, record) {
    var token = 'tok.' + uid + '.' + (++n);
    tokens[token] = uid;
    if (record !== undefined) records[uid] = record;
    return token;
  };
  w.out = function (o) {
    if (!o || o.mime !== 'application/json') throw new Error('Reply is not JSON');
    return JSON.parse(o.getContent());
  };
  w.post = function (obj) { return w.out(ctx.doPost({ postData: { contents: typeof obj === 'string' ? obj : JSON.stringify(obj) }, parameter: {} })); };
  w.get = function (params) { return w.out(ctx.doGet({ parameter: params || {} })); };
  w.raw = function (e, method) { return w.out(method === 'GET' ? ctx.doGet(e) : ctx.doPost(e)); };
  w.snapshot = function () { return Object.keys(sheets).sort().map(function (k) { return k + ':' + sheets[k].snapshot(); }).join('\n'); };
  return w;
}

module.exports = { makeWorld: makeWorld, brotherList: brotherList, directory: directory, HEADER: HEADER, GS_PATH: GS_PATH, display: display };
