#!/usr/bin/env node
/**
 * The Brother updates screen (portal/brother-updates.html + portal/js/brother-updates.js) and the Treasurer's dues flag
 * (portal/treasurer.html + portal/js/treasurer.js), run for real in node on a small tree DOM built from the page, with
 * the real ops-core.js, ops-db.js (PortalOps) and members-db.js (PortalMembers) over an in-memory stand-in for
 * firebase.database() (multi-path updates all or nothing, refused reads, push keys). PortalAuth, confirm and XLSX are
 * stubbed. Every write lands in the in-memory store; nothing touches the live database.
 * Checks (Review Focus 4: every money case, with invented fixtures):
 *   - Early Alumnus approval by an admin in the current term, dues unpaid, partly paid, fully paid and no dues charge:
 *     the decision, the ledger entries (each with createdBy, createdByName, createdAt) and the status in ONE update; no
 *     reversal and the Treasurer instruction when the dues stay charged; a refusal from OpsCore is shown and nothing
 *     is written; no meeting date or a cancelled confirm writes nothing;
 *   - an admin changing an approval to a denial reverses the unpaid fee in the same update;
 *   - an exec with finance who is not an admin: the money and the decision, never the status (users is admin only),
 *     and the status then waits under "Status changes to apply" without an Apply button;
 *   - a members-only holder: Deny only, which reads no ledger; the changes to apply say they cannot be read;
 *   - before the term starts: the changes Start applies, no Apply, and an approval writes no status;
 *   - Apply (admin): the status through saveUser with updateMarks appliedAt/appliedBy in the same update;
 *   - the rules not published (every new read refused): one calm "cannot be read yet" line, no counts, no lists;
 *   - the export: members and admins only (the page), text a spreadsheet could run made safe, refused when a part
 *     cannot be read; brother-typed text is escaped in the page;
 *   - Treasurer: the "Charged dues, now Co-op" chip and the "Dues to fix" filter; the page is the same when every new
 *     node's read is refused (of them it reads only earlyAlum/{term}); Charge dues never charges an approved Early
 *     Alumnus (by his decision, or by his Early Alumnus fee when the decisions cannot be read);
 *   - before the term starts the list is exactly Start's (startStatusChanges), "Graduating" before the graduation term
 *     on his profile is flagged; a denial after an approval with no dues charge in the term says to charge them;
 *   - a tab left open: a decision or Apply after the current term moved (Start since the page loaded, or during the
 *     confirm), or an approval whose brother's ledger changed during the confirm (a payment), writes nothing;
 *   - the window line: a window whose times cannot be read says so, never "closed";
 *   - "Change it" beside an update that was sent, only while the window is open and only for a status the form asks; the real
 *     update page behind it (update.html) opens filled in, and Send keeps the rest and marks it as entered by the officer.
 * Every name, roll, phone and email is invented.
 * Usage: node scripts/brother-updates-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
function src(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var BU_HTML = src('portal/brother-updates.html'), TR_HTML = src('portal/treasurer.html');
var CORE = src('portal/js/ops-core.js'), OPSDB = src('portal/js/ops-db.js'), MEMBERS = src('portal/js/members-db.js');
var BU_JS = src('portal/js/brother-updates.js'), TR_JS = src('portal/js/treasurer.js'), ROSTER_JS = src('portal/js/roster.js');
var GW = require('./lib/roster-gateway-world.js');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL — an unhandled rejection: ' + (e && e.stack || e)); });

var DOM = require('./lib/tiny-dom.js'), El = DOM.El, parseInto = DOM.parseInto, queryAll = DOM.queryAll;

// ── An in-memory firebase.database(): once (refused under a denied path), push, update (all or nothing, no ancestor
// paths, no undefined), set. Every update is kept, in order. ──
function makeDb(world, denied, refuseWrites) {
  var store = JSON.parse(JSON.stringify(world || {})), pushes = 0, log = { updates: [], reads: [] };
  function parts(p) { return String(p || '').split('/').filter(Boolean); }
  function clean(v, where) {
    if (v === undefined) throw new Error('undefined value at ' + where + ' (Firebase refuses it)');
    if (v === null || typeof v !== 'object') return v;
    var out = {}, any = false;
    Object.keys(v).forEach(function (k) { var c = clean(v[k], where + '/' + k); if (c !== null) { out[k] = c; any = true; } });
    return any ? out : null;
  }
  function read(p) {
    var cur = store, ps = parts(p);
    for (var i = 0; i < ps.length; i++) { if (cur == null) return null; cur = cur[ps[i]]; }
    return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
  }
  function write(p, v) {
    var cur = store, ps = parts(p), last = ps[ps.length - 1];
    for (var i = 0; i < ps.length - 1; i++) { if (cur[ps[i]] == null || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; }
    var c = clean(v, p);
    if (c === null) delete cur[last]; else cur[last] = c;
  }
  function isDenied(p) {
    var q = parts(p).join('/');
    if (typeof denied === 'function') return denied(q, log);   // a refusal that depends on what happened so far
    return (denied || []).some(function (d) { return q === d || q.indexOf(d + '/') === 0; });
  }
  function ref(p) {
    p = p || '';
    return {
      on: function () {},   // PortalOps.keepLive: it draws nothing
      once: function () {
        log.reads.push(parts(p).join('/'));
        if (isDenied(p)) { var e = new Error('PERMISSION_DENIED: Permission denied'); e.code = 'PERMISSION_DENIED'; return Promise.reject(e); }
        if (log.hold) return log.hold.then(function () { var h = read(p); return { val: function () { return h; }, exists: function () { return h !== null; } }; });   // a slow connection
        var v = read(p); return Promise.resolve({ val: function () { return v; }, exists: function () { return v !== null; } });
      },
      push: function (v) {
        var k = 'k' + (++pushes);
        if (v !== undefined) write((p ? p + '/' : '') + k, v);
        var pr = Promise.resolve(); pr.key = k; return pr;
      },
      update: function (u) {
        var full = Object.keys(u).map(function (k) { return parts((p ? p + '/' : '') + k).join('/'); });
        var sorted = full.slice().sort();
        for (var i = 0; i + 1 < sorted.length; i++) {
          if (sorted[i] === sorted[i + 1] || sorted[i + 1].indexOf(sorted[i] + '/') === 0) return Promise.reject(new Error('ancestor path ' + sorted[i]));
        }
        try { Object.keys(u).forEach(function (k, j) { clean(u[k], full[j]); }); } catch (e) { return Promise.reject(e); }
        if ((refuseWrites || []).some(function (d) { return full.some(function (q) { return q === d || q.indexOf(d + '/') === 0; }); })) {
          var pe = new Error('PERMISSION_DENIED: Permission denied'); pe.code = 'PERMISSION_DENIED'; return Promise.reject(pe);
        }
        log.updates.push(JSON.parse(JSON.stringify(u)));
        Object.keys(u).forEach(function (k) { write((p ? p + '/' : '') + k, u[k]); });
        return Promise.resolve();
      },
      set: function (v) { write(p, v); return Promise.resolve(); }
    };
  }
  return { firebase: { database: function () { return { ref: ref }; } }, read: read, log: log };
}

/**
 * Loads a page for real. opts.html, opts.scripts (page scripts after ops-core, ops-db and members-db), opts.me (the
 * signed-in profile), opts.world (the database), opts.denied (paths whose read the rules refuse), opts.confirm (the
 * answer to every confirm, or a function (message, db) that answers it, to change the database while it is open),
 * opts.refuseWrites (paths whose writes the rules refuse), opts.setTimeout (the page's own clock; log.hold, a promise, holds every read), opts.fetch (the browser's fetch: the Brother List script)
 * and opts.idToken (the signed-in user's token). Every fetch is kept in log.fetches. Resolves once the page has loaded.
 */
function page(opts) {
  var doc = { readyState: 'complete', activeElement: null, listeners: {} };
  var rootEl = new El(doc, 'html', {});
  var body = opts.html.slice(opts.html.indexOf('<body'), opts.html.lastIndexOf('</body>'));
  parseInto(doc, rootEl, body);
  doc.getElementById = function (id) { return queryAll(rootEl, '#' + id)[0] || null; };
  doc.querySelector = function (sel) { return queryAll(rootEl, sel)[0] || null; };
  doc.querySelectorAll = function (sel) { return queryAll(rootEl, sel); };
  doc.createElement = function (tag) { return new El(doc, tag, {}); };
  doc.addEventListener = function () {};
  var db = makeDb(opts.world, opts.denied, opts.refuseWrites);
  var log = { confirms: [], files: [], alerts: [], fetches: [], tools: [] };
  db.firebase.auth = function () { return { currentUser: { uid: opts.me.uid, getIdToken: function () { return Promise.resolve(opts.idToken || 'no-token'); } } }; };
  var me = opts.me;
  var ctx = {
    console: { log: function () {}, error: function () {}, warn: function () {} }, Promise: Promise, JSON: JSON, Object: Object, Array: Array, String: String,
    Number: Number, RegExp: RegExp, Math: Math, Date: Date, Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt,
    encodeURIComponent: encodeURIComponent, document: doc, firebase: db.firebase, setTimeout: opts.setTimeout || setTimeout, clearTimeout: clearTimeout,
    fetch: function (url, o) {
      var body = null;
      try { body = JSON.parse(o && o.body); } catch (e) { body = null; }
      log.fetches.push({ url: url, method: o && o.method, body: body });
      return opts.fetch ? opts.fetch(url, o) : Promise.reject(new TypeError('Failed to fetch (no gateway in this test)'));
    },
    confirm: function (m) { log.confirms.push(m); return typeof opts.confirm === 'function' ? opts.confirm(m, db) : opts.confirm !== false; },
    alert: function (m) { log.alerts.push(m); }, prompt: function () { return null; },
    PortalAuth: {
      requirePerm: function (perms) {
        var list = Array.isArray(perms) ? perms : [perms];
        return Promise.resolve(list.some(function (p) { return me.role === 'admin' || !!(me.perms && me.perms[p]); }) ? me : null);
      },
      initNav: function () {},
      loadFailed: function (err) { eq('the page loaded', String(err), ''); },
      loadTool: function (key, btn) { log.tools.push([key, btn && btn.id]); return opts.noTool ? Promise.reject(new Error('The Excel tool could not be loaded. Check your connection and try again.')) : Promise.resolve(ctx.XLSX); },
      hasPerm: function (p, perm) { return !!p && (p.role === 'admin' || !!(p.perms && p.perms[perm])); }
    },
    XLSX: {
      utils: {
        book_new: function () { return { sheets: [] }; },
        aoa_to_sheet: function (aoa) { return { aoa: JSON.parse(JSON.stringify(aoa)) }; },
        book_append_sheet: function (wb, ws, nm) { wb.sheets.push({ name: nm, aoa: ws.aoa }); }
      },
      writeFile: function (wb, fn) { log.files.push({ name: fn, sheets: wb.sheets }); }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CORE, ctx, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(OPSDB, ctx, { filename: 'portal/js/ops-db.js' });
  vm.runInContext(MEMBERS, ctx, { filename: 'portal/js/members-db.js' });
  opts.scripts.forEach(function (s) { vm.runInContext(s[1], ctx, { filename: s[0] }); });
  function $(id) { return doc.getElementById(id); }
  var pg = {
    $: $, doc: doc, db: db, log: log, C: ctx.OpsCore,
    text: function (id) { return $(id).textContent; },
    hidden: function (id) { return $(id).classList.contains('hidden'); },
    q: function (sel) { return queryAll(rootEl, sel); },
    /** The Early Alumnus row of a brother, its buttons by decision and its date box. */
    eaRow: function (uid) { return queryAll($('ea-list'), 'li[data-uid="' + uid + '"]')[0] || null; },
    eaButtons: function (uid) { var r = pg.eaRow(uid); return r ? queryAll(r, '.ea-act').map(function (b) { return b.getAttribute('data-d') + ':' + b.textContent; }) : null; },
    decide: function (uid, d, meeting) {
      var r = pg.eaRow(uid), b = queryAll(r, '.ea-act').filter(function (x) { return x.getAttribute('data-d') === d; })[0];
      var box = r.querySelector('.ea-date');
      box.value = meeting === undefined ? TODAY : meeting;
      b.fire('click');
      return flush();
    },
    applyButtons: function () { return queryAll($('apply-list'), '.apply-btn').map(function (b) { return b.getAttribute('data-uid'); }); },
    applyRows: function () { return queryAll($('apply-list'), 'li.stack-row').map(function (li) { return li.querySelector('.stack-row-title').textContent + ' -> ' + li.querySelector('.stack-row-key').textContent; }); },
    lastUpdate: function () { return db.log.updates[db.log.updates.length - 1] || null; }
  };
  return flush().then(function () { return pg; });
}
function flush() {
  var n = 0;
  return new Promise(function (resolve) { (function tick() { if (++n > 8) return resolve(); setImmediate(tick); })(); });
}
var BU_SCRIPTS = [['portal/js/roster.js', ROSTER_JS], ['portal/js/brother-updates.js', BU_JS]];
function buPage(me, world, denied, confirmAnswer) {
  return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: me, world: world, denied: denied, confirm: confirmAnswer });
}

// ── The invented chapter ──
function ymdLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
var TODAY = ymdLocal(new Date());
// The Early Alumnus fee is due 30 days after the later of the decision day and the term's first day (S27: Jan 1, 2027).
var FEE_DUE = (function () { var d = new Date(); d.setHours(0, 0, 0, 0); var first = new Date(2027, 0, 1); if (first > d) d = first; d.setDate(d.getDate() + 30); return ymdLocal(d); })();
var DUE = '2099-02-01';                      // the dues are not late, whatever day the tests run
var SENT = '2026-12-10T15:00:00.000Z';
var ADMIN = { uid: 'AD1', name: 'Jordan Admin', email: 'ad1@example.com', role: 'admin', perms: { admin: true } };
var EXEC = { uid: 'EX1', name: 'Riley Exec', email: 'ex1@example.com', role: 'brother', perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } };
var MEMBERS_ONLY = { uid: 'MB1', name: 'Morgan Records', email: 'mb1@example.com', role: 'brother', perms: { members: true } };
var NEW_NODES = ['updateWindows', 'updates', 'updateMarks', 'memberRecords', 'memberProfiles', 'memberPhotos', 'earlyAlum'];

function dues() { return { type: 'charge', item: 'Dues', amount: 250, dueDate: DUE, date: '2027-01-10', accruesLate: true, demeritsIfLate: 0, createdBy: 'TR1', createdAt: SENT }; }
function pay(amount) { return { type: 'payment', chargeId: 'dues_S27', amount: amount, date: '2027-01-12', method: 'cash', createdBy: 'TR1', createdAt: SENT }; }
function person(nm, roll, status) { return { name: nm, rollNumber: roll, status: status, positions: {}, sortOrder: 0 }; }
function world(current) {
  var dir = {
    U1: person('Avery Quill', '501', 'active'), U2: person('Blake Fenn', '502', 'active'), U3: person('Casey Dune', '503', 'active'),
    U4: person('Drew Elm', '504', 'active'), U5: person('Emery Gale', '505', 'active'), U6: person('Finley Hart', '506', 'pnm'),
    U7: person('Gray Isles', '507', 'alumnus'), U8: person('Harper <b>Jun</b>', '508', 'active'), U9: person('Indigo Kade', '509', 'active')
  };
  var users = {};
  Object.keys(dir).forEach(function (uid) { users[uid] = { name: dir[uid].name, rollNumber: dir[uid].rollNumber, status: dir[uid].status, role: dir[uid].status === 'pnm' ? 'pnm' : 'brother', email: uid.toLowerCase() + '@example.com' }; });
  users.AD1 = { name: 'Jordan Admin', role: 'admin', status: 'active' };
  function asks(status) { return { status: status, earlyAlum: true, submittedAt: SENT }; }
  return {
    settings: { currentTerm: current, policy: { dues: { earlyAlumAmount: 90 } } },
    users: users, directory: dir,
    updateWindows: { S27: { opensAt: '2026-12-01', opensAtMs: Date.parse('2026-12-01T05:00:00.000Z'), createdBy: 'AD1', createdAt: SENT } },
    updates: { S27: {
      U1: asks('active'), U2: asks('active'), U3: asks('active'), U4: asks('active'),
      U5: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' }, submittedAt: SENT },
      U8: { status: 'active', submittedAt: SENT }, U9: { submittedAt: SENT }   // U9: entered by an officer, no status (his graduation decides)
    } },
    updateMarks: { S27: { U9: { enteredBy: 'MB1', enteredByName: 'Morgan Records', enteredAt: SENT } } },
    memberRecords: { U8: { phone: '+1 803 555 0108', schoolEmail: 'u8@school.example', gpa: 3.4 } },
    memberProfiles: { U8: { major: 'Example Engineering', gradTerm: 'S28', bio: '=HYPERLINK("https://example.com","x")' }, U9: { gradTerm: 'F26' } },
    statusHistory: { U5: { h1: { from: 'pnm', to: 'active', at: '2026-09-01T12:00:00.000Z' } } },
    ledger: { S27: {
      U1: { dues_S27: dues() }, U2: { dues_S27: dues(), p1: pay(100) }, U3: { dues_S27: dues(), p1: pay(250) },
      U9: { dues_S27: dues() }
    } }
  };
}
function ledgerPaths(u) { return Object.keys(u || {}).filter(function (k) { return k.indexOf('ledger/') === 0; }).sort(); }
function stamped(u) {   // every ledger entry in an update carries the audit fields
  return ledgerPaths(u).every(function (k) { var e = u[k]; return typeof e.createdBy === 'string' && typeof e.createdByName === 'string' && typeof e.createdAt === 'string'; });
}

var chain = Promise.resolve();
function t(fn) { chain = chain.then(fn); }

// ── Refresh: what was sent since the page opened ──
t(function () {
  var w = world('S27'), key = 'updates/S27/U6';
  return buPage(MEMBERS_ONLY, w).then(function (p) {
    function press(id) { p.$(id).fire('click'); return flush().then(flush); }
    function sentNames() { return p.q('#sent-list .stack-row-title').map(function (x) { return x.textContent; }); }
    function put(path, v) { return p.db.firebase.database().ref(path).set(v); }
    p.$('tab-sent').fire('click');
    p.$('everyone-search').value = 'Finley';
    p.eaRow('U2').querySelector('.ea-date').value = '2027-01-17';
    return press('btn-refresh').then(function () {
      eq('Refresh: nothing came in', [p.text('export-status'), p.text('bu-sent'), p.text('btn-refresh'), !!p.$('btn-refresh').disabled], ['No new updates.', '7', 'Refresh', false]);
      put(key, { submittedAt: '2027-01-15T15:00:00.000Z' }); put('updates/S27/U8/submittedAt', '2027-01-16T15:00:00.000Z');
      return press('btn-refresh');
    }).then(function () {
      eq('Refresh: one new and one sent again, on top of Sent, and the counts follow', [p.text('export-status'), p.text('bu-sent'), p.text('bu-notsent'), sentNames().slice(0, 2)], ['2 new updates.', '8', '0', ['Harper <b>Jun</b> #508', 'Finley Hart #506']]);
      eq('Refresh: the tab, the search and a meeting date being filled in stay', [p.$('tab-sent').getAttribute('aria-selected'), p.hidden('panel-sent'), p.$('everyone-search').value, p.eaRow('U2').querySelector('.ea-date').value, p.eaRow('U1').querySelector('.ea-date').value || ''], ['true', false, 'Finley', '2027-01-17', '']);
      eq('Refresh: writes nothing, and asks the Brother List nothing while its tab is closed', [p.db.log.updates.length, p.log.fetches.length], [0, 0]);
      p.$('btn-refresh').fire('click'); var n = p.db.log.reads.length; p.$('btn-refresh').fire('click');
      eq('Refresh: pressed twice, read once', [p.db.log.reads.length - n, p.text('btn-refresh'), p.$('btn-refresh').disabled], [0, 'Refreshing\u2026', true]);
      return flush().then(flush);
    });
  });
});
t(function () {
  var off = false;
  return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: MEMBERS_ONLY, world: world('S27'), denied: function (q) { return off && q === 'directory'; } }).then(function (p) {
    off = true; p.$('btn-refresh').fire('click');
    return flush().then(flush).then(function () {
      eq('Refresh: no connection: it says so, what was there stays, and it can be pressed again', [p.text('export-status'), p.text('bu-sent'), p.hidden('bu-body'), p.$('btn-refresh').disabled], ['Could not refresh. Check your connection and try again.', '7', false, false]);
    });
  });
});

// ── 1. An admin in the current term (S27 started) ──
t(function () { return buPage(ADMIN, world('S27')).then(function (p) {
  eq('admin: the page shows, no "cannot be read" line', [p.hidden('bu-body'), p.hidden('bu-unread'), p.hidden('bu-loading')], [false, true, true]);
  eq('the page does not call the Brother List script until its tab is opened', p.log.fetches.length, 0);
  eq('admin: the term and the counts (8 asked: 7 brothers and a pledge; 7 sent)', [p.text('bu-term'), p.text('bu-sent'), p.text('bu-sent-hint'), p.text('bu-notsent')], ['Spring 2027', '7', 'of 8 asked', '1']);
  eq('admin: four Early Alumnus requests to decide, each with Approve and Deny',
    [p.text('bu-ea-open'), ['U1', 'U2', 'U3', 'U4'].map(p.eaButtons)], ['4', [['approved:Approve', 'denied:Deny'], ['approved:Approve', 'denied:Deny'], ['approved:Approve', 'denied:Deny'], ['approved:Approve', 'denied:Deny']]]);
  eq('admin: the status changes to apply: the co-op update sent after his last status change, with Apply (a passed graduation waits for Start)',
    [p.text('apply-h'), p.applyRows(), p.applyButtons(), p.text('bu-changes')], ['Status changes to apply', ['Emery Gale #505 -> Co-op'], ['U5'], '1']);
  eq('admin: Not sent yet lists the pledge, with a link to fill it in (the window is open)',
    [p.q('#notsent-list li.stack-row').map(function (li) { return li.querySelector('.stack-row-title').textContent; }), p.q('#notsent-list a').map(function (a) { return a.getAttribute('href'); })],
    [['Finley Hart #506'], ['update?uid=U6']]);
  eq('admin: Sent lists all seven who sent one and nobody else, each with the answer',
    [p.q('#sent-list li.stack-row').length, p.$('sent-list').textContent.indexOf('Finley Hart') === -1, p.q('#sent-list li.stack-row').filter(function (li) { return /Emery Gale/.test(li.textContent); })[0].querySelector('.stack-row-key').textContent],
    [7, true, 'Co-op']);
  eq('Sent: a name with markup is text', p.q('#sent-list b').length, 0);
  var u8 = p.q('#everyone-body tr').filter(function (tr) { return tr.textContent.indexOf('Harper') !== -1; })[0];
  eq('Everyone: the last column\'s phone label is its header (To apply), not a fixed "Next"',
    [p.text('everyone-next-h'), p.q('#everyone-body td').filter(function (td) { return td.getAttribute('data-label') === 'To apply'; }).length > 0, p.q('#everyone-body td[data-label="Next"]').length], ['To apply', true, 0]);
  eq('a name with markup is escaped in the page (text, not elements)', [u8 && u8.querySelector('td').textContent, u8 && u8.querySelector('td').querySelectorAll('b').length, p.$('everyone-body').innerHTML.indexOf('&lt;b&gt;') !== -1], ['Harper <b>Jun</b> #508', 0, true]);

  // Dues unpaid: the decision, the dues reversal, the fee and the status, in ONE update.
  var n0 = p.db.log.updates.length;
  return p.decide('U1', 'approved').then(function () {
    var u = p.lastUpdate(), rec = p.db.read('earlyAlum/S27/U1'), led = p.db.read('ledger/S27/U1');
    var rk = rec && rec.duesReversalKey;
    eq('unpaid: one update', p.db.log.updates.length - n0, 1);
    eq('unpaid: the decision, signed by the admin, with the fee and reversal keys',
      [rec.decision, rec.meetingDate, rec.decidedBy, rec.decidedByName, rec.requestedAt, rec.feeChargeKey, typeof rk], ['approved', TODAY, 'AD1', 'Jordan Admin', SENT, 'earlyalum_S27', 'string']);
    eq('unpaid: his S27 dues are reversed and the $90 fee is charged, due 30 days after the later of today and the term\'s first day',
      [led[rk] && [led[rk].type, led[rk].reverses], led.earlyalum_S27 && [led.earlyalum_S27.item, led.earlyalum_S27.amount, led.earlyalum_S27.dueDate, led.earlyalum_S27.date]],
      [['reversal', 'dues_S27'], ['Early Alumnus fee', 90, FEE_DUE, TODAY]]);
    eq('unpaid: the same update holds the decision, both ledger entries, his status, its history row and the directory',
      [Object.keys(u).indexOf('earlyAlum/S27/U1') !== -1, ledgerPaths(u), u['users/U1'] && u['users/U1'].status, Object.keys(u).some(function (k) { return k.indexOf('statusHistory/U1/') === 0; }), u['directory/U1'] && u['directory/U1'].status],
      [true, ['ledger/S27/U1/' + rk, 'ledger/S27/U1/earlyalum_S27'].sort(), 'alumnus', true, 'alumnus']);
    eq('unpaid: every ledger entry carries createdBy (the admin), createdByName and createdAt', [stamped(u), led.earlyalum_S27.createdBy, led[rk].createdBy], [true, 'AD1', 'AD1']);
    var c = p.log.confirms[p.log.confirms.length - 1];
    eq('unpaid: the confirm names the fee, the dues reversed and the status', [/\$90/.test(c), /reverses the unpaid Spring 2027 dues of \$250/.test(c), /becomes Alumni now/.test(c)], [true, true, true]);
    eq('unpaid: no Treasurer instruction (nothing paid)', [p.hidden('ea-treasurer'), (p.eaRow('U1').querySelector('.ea-note') || null)], [true, null]);
    eq('unpaid: the row now reads Approved; the admin can change it', [p.eaRow('U1').querySelector('.stack-row-key').textContent, p.eaButtons('U1')], ['Approved', ['denied:Deny instead']]);
    n0 = p.db.log.updates.length;
    return p.decide('U2', 'approved');
  }).then(function () {
    var u = p.lastUpdate(), led = p.db.read('ledger/S27/U2'), rec = p.db.read('earlyAlum/S27/U2');
    var TR = 'Dues already paid: reverse the payment and the charge on the Treasurer page, then refund or record it.';
    eq('partly paid: one update with the fee and the status, NO reversal, no reversal key',
      [p.db.log.updates.length - n0, ledgerPaths(u), 'duesReversalKey' in rec, u['users/U2'].status, led.dues_S27 && led.dues_S27.amount], [1, ['ledger/S27/U2/earlyalum_S27'], false, 'alumnus', 250]);
    eq('partly paid: the confirm and his row give the Treasurer instruction, once (no second banner)',
      [p.log.confirms[p.log.confirms.length - 1].indexOf(TR) !== -1, p.eaRow('U2').querySelector('.ea-note').textContent, p.hidden('ea-treasurer')],
      [true, TR, true]);
    n0 = p.db.log.updates.length;
    return p.decide('U3', 'approved');
  }).then(function () {
    var u = p.lastUpdate(), rec = p.db.read('earlyAlum/S27/U3');
    eq('fully paid: the fee and the status, no reversal, and the Treasurer instruction',
      [p.db.log.updates.length - n0, ledgerPaths(u), 'duesReversalKey' in rec, u['users/U3'].status, !!p.eaRow('U3').querySelector('.ea-note')],
      [1, ['ledger/S27/U3/earlyalum_S27'], false, 'alumnus', true]);
    n0 = p.db.log.updates.length;
    return p.decide('U4', 'approved');
  }).then(function () {
    var u = p.lastUpdate(), rec = p.db.read('earlyAlum/S27/U4');
    eq('no dues charge: the fee and the status only, no reversal, no Treasurer instruction',
      [p.db.log.updates.length - n0, ledgerPaths(u), 'duesReversalKey' in rec, rec.feeChargeKey, p.hidden('ea-treasurer'), /no Spring 2027 dues charge/.test(p.log.confirms[p.log.confirms.length - 1])],
      [1, ['ledger/S27/U4/earlyalum_S27'], false, 'earlyalum_S27', true, true]);
    eq('every approval in this term: each ledger entry stamped', p.db.log.updates.slice(-4).map(stamped), [true, true, true, true]);
    eq('the tile counts no request left to decide', p.text('bu-ea-open'), '0');
    // An admin changes U4's approval to a denial: the unpaid fee is reversed in the same update; his status is left alone.
    n0 = p.db.log.updates.length;
    return p.decide('U4', 'denied');
  }).then(function () {
    var u = p.lastUpdate(), rec = p.db.read('earlyAlum/S27/U4'), keys = ledgerPaths(u), rev = u[keys[0]];
    eq('change to denied: one update with the decision and the fee reversal, no status',
      [p.db.log.updates.length - n0, rec.decision, keys.length, rev && [rev.type, rev.reverses, rev.createdBy], Object.keys(u).some(function (k) { return k.indexOf('users/') === 0; }), 'feeChargeKey' in rec],
      [1, 'denied', 1, ['reversal', 'earlyalum_S27', 'AD1'], false, false]);
    eq('change to denied: the confirm says to set his status on User Management', /User Management/.test(p.log.confirms[p.log.confirms.length - 1]), true);
    // He had no S27 dues charge at all (as when he was approved before the dues were charged: Charge dues leaves out an
    // approved Early Alumnus): after the denial he owes none until the Treasurer charges them, so the officer is told.
    eq('change to denied with no dues charge in the term: the confirm and the line after say to charge his dues on the Treasurer page',
      [p.log.confirms[p.log.confirms.length - 1].split('\n').slice(-1)[0], p.text('ea-status')],
      ['There is no Spring 2027 dues charge: if dues are owed, charge them on the Treasurer page once the status pays them.',
        'Recorded: Drew Elm is denied Early Alumnus. The Early Alumnus fee is reversed. There is no Spring 2027 dues charge: charge the dues on the Treasurer page if they are owed.']);
    // Apply U5's co-op update.
    n0 = p.db.log.updates.length;
    p.q('#apply-list .apply-btn')[0].fire('click');
    return flush();
  }).then(function () {
    var u = p.lastUpdate();
    eq('Apply: one update with his status (users, directory, history) and the applied mark signed by the admin',
      [p.db.log.updates.length - n0, u['users/U5'].status, u['directory/U5'].status, Object.keys(u).some(function (k) { return k.indexOf('statusHistory/U5/') === 0; }),
        u['updateMarks/S27/U5/appliedBy'], u['updateMarks/S27/U5/appliedStatus'], typeof u['updateMarks/S27/U5/appliedAt'], u['updateMarks/S27/U5/appliedByName']],
      [1, 'coop', 'coop', true, 'AD1', 'coop', 'string', 'Jordan Admin']);
    eq('Apply: the U5 change is no longer listed (applied after his update)', p.applyRows().filter(function (r) { return /Emery/.test(r); }), []);
    // A refusal from OpsCore (a fee already in the ledger) is shown and nothing is written.
    n0 = p.db.log.updates.length;
    return p.decide('U1', 'denied', '');
  }).then(function () {
    eq('no meeting date: nothing written, the officer is told', [p.db.log.updates.length - n0, /meeting date/.test(p.text('ea-status'))], [0, true]);
  });
}); });

// ── 2. OpsCore refuses (an Early Alumnus fee is already in his ledger), a future meeting date, a cancelled confirm ──
t(function () {
  var w = world('S27');
  w.ledger.S27.U1.earlyalum_S27 = { type: 'charge', item: 'Early Alumnus fee', amount: 90, dueDate: DUE, date: '2027-01-10', accruesLate: true, createdBy: 'TR1', createdAt: SENT };
  return buPage(ADMIN, w).then(function (p) {
    return p.decide('U1', 'approved').then(function () {
      eq('a second fee: the OpsCore message is shown and nothing is written', [p.db.log.updates.length, p.text('ea-status'), p.log.confirms.length], [0, 'There is already an Early Alumnus fee in Spring 2027.', 0]);
      return p.decide('U2', 'approved', '2999-01-01');
    }).then(function () {
      eq('a meeting date after today: refused, nothing written', [p.db.log.updates.length, p.text('ea-status')], [0, 'The meeting date cannot be after today.']);
    });
  }).then(function () { return buPage(ADMIN, world('S27'), [], false); }).then(function (p) {
    return p.decide('U1', 'approved').then(function () {
      eq('a cancelled confirm writes nothing', [p.log.confirms.length, p.db.log.updates.length, p.db.read('earlyAlum/S27/U1')], [1, 0, null]);
    });
  }).then(function () {
    // The approval reads his ledger, then the page cannot read it again: his row cannot show the Treasurer instruction,
    // so the banner under the list says it.
    return buPage(ADMIN, world('S27'), function (q, log) { return log.updates.length > 0 && q.indexOf('ledger') === 0; });
  }).then(function (p) {
    return p.decide('U2', 'approved').then(function () {
      eq('dues kept and the ledger cannot be read again: the instruction shows in the banner',
        [p.db.log.updates.length, !!p.eaRow('U2').querySelector('.ea-note'), p.hidden('ea-treasurer'), p.text('ea-treasurer')],
        [1, false, false, 'Blake Fenn: Dues already paid: reverse the payment and the charge on the Treasurer page, then refund or record it.']);
    });
  }).then(function () { return buPage(ADMIN, world('S27'), ['ledger/S27/U2', 'ledger']); }).then(function (p) {
    return p.decide('U2', 'approved').then(function () {
      eq('the ledger cannot be read: nothing is written (a refused read never counts as "no dues")', [p.db.log.updates.length, /cannot read ledger/.test(p.text('ea-status'))], [0, true]);
    });
  });
});

// ── 3. An exec with members and finance who is not an admin ──
t(function () { return buPage(EXEC, world('S27')).then(function (p) {
  eq('exec: Approve and Deny on a request', p.eaButtons('U1'), ['approved:Approve', 'denied:Deny']);
  eq('exec: no Apply button', p.applyButtons(), []);
  var n0 = p.db.log.updates.length;
  return p.decide('U1', 'approved').then(function () {
    var u = p.lastUpdate();
    eq('exec approval: one update with the decision and the money, signed by him, and NO status paths (users is admin only)',
      [p.db.log.updates.length - n0, u['earlyAlum/S27/U1'].decidedBy, ledgerPaths(u).length, stamped(u), u['ledger/S27/U1/earlyalum_S27'].createdBy,
        Object.keys(u).some(function (k) { return /^(users|directory|statusHistory)\//.test(k); })],
      [1, 'EX1', 2, true, 'EX1', false]);
    eq('exec approval: the confirm says an admin applies the status', /An admin applies the status/.test(p.log.confirms[p.log.confirms.length - 1]), true);
    eq('exec approval: the status now waits under Status changes to apply, with no button for him',
      [p.applyRows().filter(function (r) { return /Avery/.test(r); }), p.applyButtons(), /An admin applies them/.test(p.text('apply-hint'))], [['Avery Quill #501 -> Alumni'], [], true]);
    eq('exec: a recorded decision has no change button for him', p.eaButtons('U1'), []);
    // A button forged into his row (the console) still writes nothing: only an admin may change a recorded decision.
    var row = p.eaRow('U1'), n1 = p.db.log.updates.length;
    row.innerHTML = row.innerHTML + '<input type="date" class="field ea-date" id="ea-date-99"><button type="button" class="btn ea-act" data-uid="U1" data-i="99" data-d="denied">Deny</button>';
    p.$('ea-date-99').value = TODAY;
    queryAll(row, '.ea-act')[0].fire('click');
    return flush().then(function () { eq('exec: a forged Deny on a recorded decision writes nothing', [p.db.log.updates.length - n1, p.db.read('earlyAlum/S27/U1').decision], [0, 'approved']); });
  });
}); });

// ── 4. A members-only holder ──
t(function () { return buPage(MEMBERS_ONLY, world('S27'), ['ledger', 'statusHistory']).then(function (p) {
  eq('members only: Deny, no Approve', p.eaButtons('U1'), ['denied:Deny']);
  eq('members only: the changes to apply cannot be listed (no status history), the tile says so',
    [p.applyRows(), /cannot be read with your access/.test(p.text('apply-hint')), p.text('bu-changes')], [[], true, '—']);
  var reads0 = p.db.log.reads.length;
  return p.decide('U1', 'denied').then(function () {
    var u = p.lastUpdate();
    eq('members only: a denial writes the decision alone and reads no ledger',
      [Object.keys(u), u['earlyAlum/S27/U1'].decision, u['earlyAlum/S27/U1'].decidedBy, p.db.log.reads.slice(reads0).some(function (r) { return r.indexOf('ledger') === 0; })],
      [['earlyAlum/S27/U1'], 'denied', 'MB1', false]);
    eq('members only: no change button after the decision', p.eaButtons('U1'), []);
    p.$('btn-export').fire('click');
    return flush();
  }).then(function () {
    eq('members only: Export works for him (the page is members and admins only)', [p.log.files.length, p.log.files[0] && p.log.files[0].name], [1, 'brother-updates_S27.xlsx']);
  });
}); });

// ── 5. Before the term starts (F26 current, the S27 window open) ──
t(function () { return buPage(ADMIN, world('F26')).then(function (p) {
  eq('before Start: the changes Start applies (an update and a passed graduation), no Apply',
    [p.text('apply-h'), p.applyRows(), p.applyButtons(), p.text('bu-changes-label')], ['Changes at the start of Spring 2027', ['Emery Gale #505 -> Co-op', 'Indigo Kade #509 -> Alumni'], [], 'Changes at Start']);
  return p.decide('U1', 'approved').then(function () {
    var u = p.lastUpdate();
    eq('before Start: an admin approval writes the decision and the S27 money, but no status (Start applies it)',
      [Object.keys(u).some(function (k) { return /^(users|directory|statusHistory)\//.test(k); }), ledgerPaths(u).length, /when Spring 2027 starts/.test(p.log.confirms[p.log.confirms.length - 1])], [false, 2, true]);
    eq('before Start: the approval now shows in the changes at Start', p.applyRows().indexOf('Avery Quill #501 -> Alumni') !== -1, true);
    eq('before Start: the fee goes to the S27 ledger, due 30 days after the term\'s first day at the earliest (never late before the Treasurer can see it)',
      [p.db.read('ledger/S27/U1/earlyalum_S27').dueDate, FEE_DUE >= '2027-01-31', p.db.read('ledger/F26')], [FEE_DUE, true, null]);
  });
}); });

// ── 5a. Before the term starts the list is exactly what Start applies (OpsCore.startStatusChanges): an update older than
// a later change by hand is left out, as Start leaves it out; "Graduating" before his profile's term is flagged ──
t(function () {
  var w = world('F26');
  w.statusHistory.U5.h2 = { from: 'coop', to: 'active', at: '2026-12-11T12:00:00.000Z', by: 'AD1' };   // set by hand after his Dec 10 update
  w.updates.S27.U8 = { status: 'alumnus', submittedAt: SENT };                                          // "Graduating", but his profile says S28
  return buPage(ADMIN, w).then(function (p) {
    var start = p.C.startStatusChanges(w.directory, w.updates.S27, w.memberProfiles, null, w.updateMarks.S27, w.statusHistory, 'S27').map(function (c) { return c.uid; });
    eq('before Start: the list is what Start applies (Emery Gale\'s update is older than a change by hand, so it is left out)',
      [p.applyRows(), start, p.text('bu-changes')], [['Harper <b>Jun</b> #508 -> Alumni', 'Indigo Kade #509 -> Alumni'], ['U8', 'U9'], '2']);
    var li = queryAll(p.$('apply-list'), 'li.stack-row')[0];
    eq('before Start: "Graduating" before his profile\'s graduation term is flagged, as in the Start preview',
      [li.querySelectorAll('.chip--warn').length, li.querySelectorAll('.stack-row-meta span').length, (li.querySelector('.stack-row-note') || { textContent: '' }).textContent],
      [1, 2, 'The profile says graduation is in Spring 2028. Leaving before graduation is an Early Alumnus vote with its fee: check with the brother before Start.']);
    eq('before Start: no other row is flagged', queryAll(p.$('apply-list'), 'li.stack-row').slice(1).map(function (x) { return !!x.querySelector('.stack-row-note') || x.querySelectorAll('.chip--warn').length > 0; }), [false]);
  });
});
t(function () { return buPage(MEMBERS_ONLY, world('F26'), ['ledger', 'statusHistory']).then(function (p) {
  eq('before Start, members only (no status history): the changes at Start cannot be listed, and the hint says so',
    [p.applyRows(), /cannot be read with your access/.test(p.text('apply-hint')), p.text('bu-changes')], [[], true, '—']);
}); });

// ── 5b. A page left open (a phone, two officers): Apply and the decisions read his data again, before the confirm and
// again before the write, and refuse when it changed since the page loaded ──
var STALE_STATUS = 'This status changed since the page loaded. Reload the page.';
var STALE_EA = 'This Early Alumnus request or decision changed since the page loaded. Reload the page.';
function handChange(db) {   // another admin sets U5 Abroad on User Management (saveUser: users, directory, a history row)
  return db.firebase.database().ref().update({ 'users/U5/status': 'abroad', 'directory/U5/status': 'abroad',
    'statusHistory/U5/h9': { from: 'active', to: 'abroad', at: new Date().toISOString(), by: 'AD2', byName: 'Other Admin' } });
}
t(function () { return buPage(ADMIN, world('S27')).then(function (p) {
  return handChange(p.db).then(function () {
    var n0 = p.db.log.updates.length, c0 = p.log.confirms.length;
    eq('stale Apply: the change is still listed from page load', p.applyButtons(), ['U5']);
    p.q('#apply-list .apply-btn')[0].fire('click');
    return flush().then(function () {
      eq('stale Apply: his status changed since the page loaded: nothing written, no confirm, he keeps the newer status, the officer is told to reload',
        [p.db.log.updates.length - n0, p.log.confirms.length - c0, p.text('apply-status'), p.db.read('users/U5').status], [0, 0, STALE_STATUS, 'abroad']);
    });
  });
}); });
t(function () {
  var once = false;
  return buPage(ADMIN, world('S27'), [], function (m, db) { if (!once && /^Change Emery Gale/.test(m)) { once = true; handChange(db); } return true; }).then(function (p) {
    var n0 = p.db.log.updates.length;
    p.q('#apply-list .apply-btn')[0].fire('click');
    return flush().then(function () {
      eq('stale Apply: a hand change while the confirm was open: nothing written by the page, the newer status stays',
        [p.db.log.updates.length - n0 - 1, p.text('apply-status'), p.db.read('users/U5').status, p.db.read('updateMarks/S27/U5')], [0, STALE_STATUS, 'abroad', null]);
    });
  });
});
t(function () {
  // U5 sent Co-op (statusAt Dec 10), it was applied, then an admin set him Active by hand (Dec 12); he re-sent the
  // same answer today to fix his company name: PortalMembers.send kept statusAt, so nothing is offered.
  var w = world('S27');
  w.statusHistory.U5 = { h1: { from: 'active', to: 'coop', at: '2026-12-11T12:00:00.000Z', by: 'AD1' }, h2: { from: 'coop', to: 'active', at: '2026-12-12T12:00:00.000Z', by: 'AD1' } };
  w.updates.S27.U5.statusAt = SENT;
  w.updates.S27.U5.submittedAt = new Date().toISOString();
  w.updates.S27.U5.away.org = 'Example Works LLC';
  return buPage(ADMIN, w).then(function (p) {
    eq('re-sent with the same status: nothing to apply over the newer hand change', [p.applyRows(), p.applyButtons(), p.text('bu-changes')], [[], [], '0']);
  });
});
t(function () {
  // An exec approves U1 after the admin's page loaded; the admin's row still says To decide.
  var w = world('S27');
  return Promise.all([buPage(ADMIN, w), buPage(EXEC, w)]).then(function (pp) {
    var ad = pp[0], ex = pp[1];
    return ex.decide('U1', 'approved').then(function () { return ad.db.firebase.database().ref().update(ex.lastUpdate()); }).then(function () {
      var n0 = ad.db.log.updates.length, c0 = ad.log.confirms.length;
      eq('stale decision: the admin page loaded before the exec approved still offers Approve and Deny', ad.eaButtons('U1'), ['approved:Approve', 'denied:Deny']);
      return ad.decide('U1', 'denied').then(function () {
        eq('stale denial over an approval: nothing written, no confirm, the approval and its fee stand, the officer is told to reload',
          [ad.db.log.updates.length - n0, ad.log.confirms.length - c0, ad.text('ea-status'), ad.db.read('earlyAlum/S27/U1').decision, !!ad.db.read('ledger/S27/U1/earlyalum_S27')],
          [0, 0, STALE_EA, 'approved', true]);
        return ad.decide('U1', 'approved');
      }).then(function () {
        eq('stale approval over an approval: refused the same way', [ad.db.log.updates.length - n0, ad.text('ea-status')], [0, STALE_EA]);
      });
    });
  });
});
t(function () {
  var w = world('S27'), execWrite = null;
  return buPage(EXEC, w).then(function (ex) { return ex.decide('U1', 'approved').then(function () { execWrite = ex.lastUpdate(); }); }).then(function () {
    var once = false;
    return buPage(ADMIN, w, [], function (m, db) { if (!once && /^Record a denial for Avery/.test(m)) { once = true; db.firebase.database().ref().update(execWrite); } return true; });
  }).then(function (p) {
    var n0 = p.db.log.updates.length;
    return p.decide('U1', 'denied').then(function () {
      eq('a decision recorded while the confirm was open: the denial writes nothing over it',
        [p.db.log.updates.length - n0 - 1, p.text('ea-status'), p.db.read('earlyAlum/S27/U1').decision], [0, STALE_EA, 'approved']);
    });
  });
});
t(function () { return buPage(ADMIN, world('S27')).then(function (p) {
  // He re-sends his update without Early Alumnus after the page loaded.
  return p.db.firebase.database().ref().update({ 'updates/S27/U4': { status: 'active', earlyAlum: false, submittedAt: new Date().toISOString() } }).then(function () {
    var n0 = p.db.log.updates.length;
    return p.decide('U4', 'approved').then(function () {
      eq('a withdrawn request: approving from the page loaded before writes nothing', [p.db.log.updates.length - n0, p.text('ea-status'), p.db.read('earlyAlum/S27/U4'), p.db.read('ledger/S27/U4')], [0, STALE_EA, null, null]);
    });
  });
}); });
t(function () {
  // A good write, then the page cannot load again: the officer is told it was saved, never "nothing was saved".
  return buPage(ADMIN, world('S27'), function (q, log) { return log.updates.length > 0 && q === 'directory'; }).then(function (p) {
    p.q('#apply-list .apply-btn')[0].fire('click');
    return flush().then(function () {
      eq('Apply saved, then the reload fails: says it was saved', [p.db.read('users/U5').status, p.text('apply-status')], ['coop', 'Emery Gale is now Co-op. Reload the page to see it.']);
    });
  });
});

// ── 5b2. The semester or his money changed since the page read them: a tab opened before Start and used after it, or a
// payment recorded while the confirm is open, stops the decision with nothing written ──
var STALE_TERM = 'Spring 2027 has started. Reload this page, then send it again.';
var STALE_LEDGER = 'The Spring 2027 charges or payments changed since this page read them. Reload the page.';
function startS27(db) { return db.firebase.database().ref().update({ 'settings/currentTerm': 'S27' }); }
t(function () { return buPage(ADMIN, world('F26')).then(function (p) {
  return startS27(p.db).then(function () {
    var n0 = p.db.log.updates.length;
    return p.decide('U1', 'approved').then(function () {
      eq('a tab opened before Start, used after it: no confirm (it would say "when Spring 2027 starts"), nothing written, reload',
        [p.log.confirms.length, p.db.log.updates.length - n0, p.text('ea-status'), p.db.read('earlyAlum/S27/U1'), p.db.read('ledger/S27/U1/earlyalum_S27')], [0, 0, STALE_TERM, null, null]);
    });
  });
}); });
t(function () {
  var once = false;
  return buPage(ADMIN, world('F26'), [], function (m, db) { if (!once && /^Approve Early Alumnus/.test(m)) { once = true; startS27(db); } return true; }).then(function (p) {
    var n0 = p.db.log.updates.length;
    return p.decide('U1', 'approved').then(function () {
      eq('Start pressed while the confirm was open: nothing written by the page, reload',
        [p.db.log.updates.length - n0 - 1, p.text('ea-status'), p.db.read('earlyAlum/S27/U1')], [0, STALE_TERM, null]);
    });
  });
});
t(function () {
  var once = false;
  return buPage(ADMIN, world('S27'), [], function (m, db) {
    if (!once && /^Approve Early Alumnus for Avery/.test(m)) { once = true; db.firebase.database().ref('ledger/S27/U1/p9').set(pay(250)); }   // the Treasurer records his payment
    return true;
  }).then(function (p) {
    var n0 = p.db.log.updates.length;
    return p.decide('U1', 'approved').then(function () {
      eq('a payment recorded while the approval\'s confirm was open: nothing written (his now paid dues are never reversed), reload',
        [p.db.log.updates.length - n0, p.text('ea-status'), p.db.read('earlyAlum/S27/U1'), p.db.read('ledger/S27/U1/earlyalum_S27'), Object.keys(p.db.read('ledger/S27/U1')).sort()],
        [0, STALE_LEDGER, null, null, ['dues_S27', 'p9']]);
    });
  });
});
t(function () {
  // The same approval with nothing changed during the confirm goes through (the check compares, it does not just refuse).
  return buPage(ADMIN, world('S27')).then(function (p) {
    return p.decide('U1', 'approved').then(function () {
      eq('nothing changed during the confirm: the approval is written', [p.db.read('earlyAlum/S27/U1').decision, !!p.db.read('ledger/S27/U1/earlyalum_S27')], ['approved', true]);
    });
  });
});
t(function () { return buPage(ADMIN, world('S27')).then(function (p) {
  return p.db.firebase.database().ref().update({ 'settings/currentTerm': 'F27' }).then(function () {
    var n0 = p.db.log.updates.length;
    p.q('#apply-list .apply-btn')[0].fire('click');
    return flush().then(function () {
      eq('Apply from a tab opened before a later term started: nothing written, reload',
        [p.db.log.updates.length - n0, p.text('apply-status'), p.db.read('users/U5').status], [0, STALE_TERM.replace('Spring', 'Fall'), 'active']);
    });
  });
}); });

// ── 5c. What the approval names: a fee called "... dues" stays; late dues are reversed with their late fee ──
t(function () {
  var w = world('S27');
  w.ledger.S27.U1.fee_national_dues_x = { type: 'charge', item: 'National dues', amount: 45, dueDate: null, date: '2027-01-05', accruesLate: false, demeritsIfLate: 0, createdBy: 'TR1', createdAt: SENT };
  return buPage(ADMIN, w).then(function (p) {
    return p.decide('U1', 'approved').then(function () {
      var led = p.db.read('ledger/S27/U1'), rec = p.db.read('earlyAlum/S27/U1'), c = p.log.confirms[p.log.confirms.length - 1];
      eq('a fee named "National dues": the approval reverses his chapter dues (dues_S27), never the fee',
        [led[rec.duesReversalKey] && led[rec.duesReversalKey].reverses, /reverses the unpaid Spring 2027 dues of \$250\./.test(c), led.fee_national_dues_x.amount], ['dues_S27', true, 45]);
      eq('a fee named "National dues": the confirm says it stays; his row has no Treasurer note',
        [/National dues \(\$45 owed\) stays/.test(c), !!p.eaRow('U1').querySelector('.ea-note')], [true, false]);
    });
  });
});
t(function () {
  var w = world('S27');
  w.ledger.S27.U1.dues_S27.dueDate = '2026-11-01';
  return buPage(ADMIN, w).then(function (p) {
    var C = p.C, d = C.ledgerSummary(w.ledger.S27.U1, C.withDefaults(w.settings), { asOf: TODAY }).charges[0];
    return p.decide('U1', 'approved').then(function () {
      var c = p.log.confirms[p.log.confirms.length - 1];
      eq('late dues: the confirm names what he owed on them, the late fee included',
        [d.lateFee > 0, c.split('\n')[2]], [true, 'It reverses the unpaid Spring 2027 dues of ' + C.money(d.owed) + ' (' + C.money(250) + ' plus ' + C.money(d.lateFee) + ' in late fees).']);
    });
  });
});
t(function () {
  // Dues charged after the approval (nothing paid): his row says they are still charged, not "already paid".
  var w = world('S27');
  w.earlyAlum = { S27: { U4: { decision: 'approved', meetingDate: '2026-12-01', decidedBy: 'AD1', decidedByName: 'Jordan Admin', decidedAt: SENT, feeChargeKey: 'earlyalum_S27' } } };
  w.ledger.S27.U4 = { dues_S27: dues() };
  return buPage(ADMIN, w).then(function (p) {
    eq('approved, his dues charged since and unpaid: the row says they are still charged, not that they were paid',
      p.eaRow('U4').querySelector('.ea-note').textContent, 'Spring 2027 dues are still charged: reverse them on the Treasurer page if they are no longer owed.');
  });
});

// ── 6. The rules not published yet: every new read is refused ──
t(function () { return buPage(ADMIN, world('S27'), NEW_NODES).then(function (p) {
  eq('not published: one calm line, no counts, no lists, nothing written',
    [p.hidden('bu-unread'), p.text('bu-unread'), p.hidden('bu-body'), p.text('bu-sent'), p.q('#ea-list li').length, p.db.log.updates.length, p.hidden('page-status')],
    [false, 'The Brother updates cannot be read yet, so there is nothing to show here. Everything else in the portal works as usual.', true, '—', 0, 0, true]);
}); });
t(function () { return buPage(ADMIN, world('S27'), ['updates']).then(function (p) {
  eq('the updates refused (the window readable): the calm line names the term, no counts',
    [p.hidden('bu-unread'), /Spring 2027 updates cannot be read yet/.test(p.text('bu-unread')), p.hidden('bu-body')], [false, true, true]);
}); });
t(function () { return buPage(ADMIN, world('S27'), ['earlyAlum']).then(function (p) {
  eq('the Early Alumnus decisions refused: no list and no count that look real',
    [/cannot be read yet/.test(p.text('ea-hint')), p.q('#ea-list li').length, p.text('bu-ea-open'), p.text('bu-changes')], [true, 0, '—', '—']);
  p.$('btn-export').fire('click');
  return flush().then(function () { eq('... and the export is refused rather than missing data', [p.log.files.length, /Nothing was exported/.test(p.text('export-status'))], [0, true]); });
}); });
t(function () { var w = world('S27'); delete w.updateWindows; return buPage(ADMIN, w).then(function (p) {
  eq('no window opened yet: says so plainly', [p.hidden('bu-unread'), /No update window has been opened yet/.test(p.text('bu-unread'))], [false, true]);
}); });
t(function () { return buPage(ADMIN, world('F26')).then(function (p) {
  eq('the window line: open now', p.text('bu-window'), 'Update window: opens ' + p.C.fmtDate('2026-12-01') + ', open now. Spring 2027 has not started: Start on Semester Setup applies the statuses.');
}); });
t(function () { var w = world('F26'); delete w.updateWindows.S27.opensAtMs; return buPage(ADMIN, w).then(function (p) {
  eq('the window line: a window with no opening time says its times cannot be read, not "closed"', p.text('bu-window'),
    'Update window: opens ' + p.C.fmtDate('2026-12-01') + '. Its open and close times cannot be read, so brothers are not asked. Spring 2027 has not started: Start on Semester Setup applies the statuses.');
}); });
// A later semester (F27) started without its own window: Semester Setup's card opens only the next semester's window
// (OpsCore.nextTerm of the current term, S28), never F27, so the line names the window the officer can open.
t(function () { return buPage(ADMIN, world('F27')).then(function (p) {
  eq('the window line after a later semester started without its own window: it names the next window (the one the card opens), never "open its window"',
    [p.text('bu-window'), p.C.nextTerm('F27')],
    ['Update window: opens ' + p.C.fmtDate('2026-12-01') + ', open now. Fall 2027 started without its own update window, and Semester Setup opens only the next semester\'s: ' +
      'open the Spring 2028 window there before Spring 2028 starts. Until a later window opens, a brother who has not sent a Spring 2027 update is still asked for it.', 'S28']);
  eq('... nothing is applied from the older updates', p.text('apply-h') + ' | ' + /A later semester has started/.test(p.text('apply-hint')), 'Status changes to apply | true');
}); });
t(function () { var w = world('F27'); delete w.updateWindows.S27.opensAtMs; return buPage(ADMIN, w).then(function (p) {
  eq('... a window whose times cannot be read: brothers are not asked, so the line does not say they still are', p.text('bu-window'),
    'Update window: opens ' + p.C.fmtDate('2026-12-01') + '. Its open and close times cannot be read, so brothers are not asked. Fall 2027 started without its own update window, and ' +
    'Semester Setup opens only the next semester\'s: open the Spring 2028 window there before Spring 2028 starts.');
}); });

// ── 7. The export ──
t(function () { return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: ADMIN, world: world('S27'), noTool: true }).then(function (p) {
  eq('the Excel tool is not loaded with the page', p.log.tools, []);
  p.$('btn-export').fire('click');
  return flush().then(function () {
    eq('export: the tool is asked for with the button that waits for it, and when it does not come the page says what to do', [p.log.tools, p.log.files.length, p.text('export-status')],
      [[['xlsx', 'btn-export']], 0, 'The Excel tool could not be loaded. Check your connection and try again.']);
  });
}); });
t(function () { return buPage(ADMIN, world('S27')).then(function (p) { p.$('btn-export').fire('click'); return flush().then(function () { return p; }); }).then(function (p) {
  var f = p.log.files[0], aoa = f && f.sheets[0].aoa, head = aoa && aoa[0];
  var row = aoa && aoa.filter(function (r) { return /^Harper/.test(r[0]); })[0];
  function col(nm) { return row[head.indexOf(nm)]; }
  eq('export: one sheet named for the term, a row per asked brother or sender (8 asked, U7 alumnus not)', [f.name, f.sheets[0].name, aoa.length - 1], ['brother-updates_S27.xlsx', 'Updates S27', 8]);
  eq('export: text a spreadsheet could run is made safe (a leading apostrophe); numbers stay numbers; markup stays text',
    [col('Phone'), col('Bio'), col('GPA'), col('Name'), col('Graduation'), col('School email')],
    ["'+1 803 555 0108", '\'=HYPERLINK("https://example.com","x")', 3.4, 'Harper <b>Jun</b>', 'Spring 2028', 'u8@school.example']);
  var u9 = aoa.filter(function (r) { return /^Indigo/.test(r[0]); })[0];
  eq('export: who entered an update for him', u9[head.indexOf('Entered by')], 'Morgan Records');
  var cells = []; aoa.forEach(function (r) { r.forEach(function (c) { cells.push(c); }); });
  eq('export: no cell starts with = + - @ unguarded', cells.filter(function (c) { return typeof c === 'string' && /^[=+\-@\t\r]/.test(c); }), []);
}); });

// ── 8. Treasurer: the dues flag, and nothing changes when the new reads are refused ──
function trPage(world, denied) {
  return page({ html: TR_HTML, scripts: [['portal/js/treasurer.js', TR_JS]], me: { uid: 'TR1', name: 'Taylor Treasurer', role: 'brother', perms: { finance: true } }, world: world, denied: denied });
}
function trWorld() {
  var w = world('S27');
  w.directory.U2.status = 'coop';     // paid part of his dues, now co-op: refund
  w.directory.U9.status = 'alumnus';  // owes his dues, now Alumni: reverse
  w.ledger.S27.U5 = { dues_S27: dues() };   // active, owes: no flag
  return w;
}
function rows(p) { return p.q('#bal-list details.bal-row').map(function (d) { return d.getAttribute('data-uid'); }).sort(); }
t(function () { return trPage(trWorld()).then(function (p) {
  function chip(uid) { var d = p.q('#bal-list details.bal-row').filter(function (x) { return x.getAttribute('data-uid') === uid; })[0]; return d ? d.querySelectorAll('.chip').map(function (c) { return c.textContent; }).filter(function (x) { return /Charged dues/.test(x); }) : null; }
  eq('Treasurer: "Charged dues, now ..." on a co-op who paid and an Alumni who owes, not on an active brother', [chip('U2'), chip('U9'), chip('U5'), chip('U1')], [['Charged dues, now Co-op'], ['Charged dues, now Alumni'], [], []]);
  var note = p.q('#bal-list details.bal-row').filter(function (x) { return x.getAttribute('data-uid') === 'U2'; })[0].querySelector('.rd--warn').textContent;
  eq('Treasurer: the refund case says to reverse the payment and the charge, then refund or record it', /reverse the payment and the dues charge, then refund or record it/.test(note), true);
  var all = rows(p);
  p.$('bal-filter').value = 'duesfix';
  p.$('bal-filter').fire('change');
  eq('Treasurer: the "Dues to fix" filter lists only the flagged brothers', rows(p), ['U2', 'U9']);
  eq('Treasurer: the filter is offered', p.q('#bal-filter option').map(function (o) { return o.getAttribute('value') + ':' + o.textContent; }).indexOf('duesfix:Dues to fix') !== -1, true);
  return trPage(trWorld(), NEW_NODES).then(function (p2) {
    eq('Treasurer: with every new node refused the page is the same (of them it reads only earlyAlum/S27, and a refusal there changes nothing)',
      [rows(p2), all.length > 0, p2.hidden('page-status'), p2.db.log.reads.filter(function (r) { return NEW_NODES.some(function (n) { return r.indexOf(n) === 0; }); })], [all, true, true, ['earlyAlum/S27']]);
  });
}); });
// Charge dues never charges an approved Early Alumnus (OpsCore.earlyAlumApproved): by his decision
// when it can be read, else by his unreversed Early Alumnus fee. U4: approved with his fee; U8: approved, a $0 fee.
function eaTrWorld() {
  var w = world('S27');
  w.ledger.S27.U4 = { earlyalum_S27: { type: 'charge', item: 'Early Alumnus fee', amount: 90, dueDate: DUE, date: '2027-01-02', accruesLate: true, demeritsIfLate: 0, createdBy: 'AD1', createdAt: SENT } };
  w.earlyAlum = { S27: { U4: { decision: 'approved', meetingDate: '2026-12-12', decidedBy: 'AD1', decidedAt: SENT }, U8: { decision: 'approved', meetingDate: '2026-12-12', decidedBy: 'AD1', decidedAt: SENT } } };
  return w;
}
function chargeDuesOn(p) {
  p.$('tr-due').value = DUE;
  p.$('btn-charge-dues').fire('click');
  return flush().then(function () {
    var u = p.db.log.updates[p.db.log.updates.length - 1] || {};
    return Object.keys(u).filter(function (k) { return /\/dues_S27$/.test(k); }).map(function (k) { return k.split('/')[2]; }).sort();
  });
}
t(function () { return trPage(eaTrWorld()).then(function (p) {
  eq('Treasurer: the dues note leaves the approved Early Alumni out of who pays dues', p.text('tr-dues-note'), 'Already charged this term: 4 of 5 brothers who pay dues.');
  return chargeDuesOn(p).then(function (charged) {
    eq('Treasurer: Charge dues skips both approved Early Alumni and says so', [charged, /2 approved Early Alumni pay the Early Alumnus fee instead\. They are skipped\./.test(p.log.confirms[0])], [['U5'], true]);
  });
}); });
t(function () { return trPage(eaTrWorld(), ['earlyAlum']).then(function (p) {
  return chargeDuesOn(p).then(function (charged) {
    eq('Treasurer, the decisions cannot be read: his Early Alumnus fee still keeps U4 out (U8, with a $0 fee, cannot be told apart)', charged, ['U5', 'U8']);
  });
}); });

// ── 9. Changes for the Brother List: the real roster.js and RosterGateway.gs (on a fake Brother List) ──
var OLD_SCRIPT = 'The Brother List script needs the new version (owner step).';
function listWorld() {
  var w = world('S27');
  w.directory.U10 = person('Jordan Lake', '', 'active');               // sent an update, no roll number on his account
  w.users.U10 = { name: 'Jordan Lake', status: 'active', role: 'brother' };
  w.updates.S27.U10 = { status: 'active', submittedAt: SENT };
  w.memberProfiles.U1 = { major: 'Civil Engineering', gradTerm: 'S27' };
  w.memberRecords.U1 = { phone: '8035550101', schoolEmail: 'aquill@school.example', personalEmail: 'avery.q@example.com' };
  w.memberProfiles.U2 = { major: 'Civil Engineering', minor: 'Physics', gradTerm: 'S28' };
  w.memberProfiles.U3 = { major: 'Data Science' };                     // roll 503 is on two rows: never sent
  w.memberProfiles.U4 = { major: 'Data Science' };                     // roll 504 is not on the list
  w.memberRecords.U5 = { phone: '803-555-0115' };
  w.updateMarks.S27.U9.brotherList = { sentAt: '2026-12-12T15:00:00.000Z', sentBy: 'AD1', sentByName: 'Jordan Admin', fields: { graduation: 'Fall 2026' } };
  return w;
}
/** The Brother List the gateway sees (row 1 is the header). U8's row carries markup in its name and Major. */
function listSheet() {
  return [GW.HEADER.slice(),
    ['Alpha', 501, 'Avery Quill', 'Mechanical Engineering', '', 'Spring 2027', '', '803-555-0101', 'aquill@school.example', ''],
    ['Alpha', '502', 'Blake Fenn', 'Civil Engineering', 'Mathematics', 'May 2028', '', '', '', ''],
    ['Beta', 503, 'Casey Dune', 'Electrical Engineering', '', '', '', '', '', ''],
    ['Beta', '503', 'Casey Dune', 'Electrical Engineering', '', '', '', '', '', ''],
    ['Gamma', '0505', 'Emery Gale', 'Biomedical Engineering', '', '', '', 8035550105, '', ''],
    ['Gamma', '508X', '<img src=x onerror=alert(1)>Harper Jun', '<b>Old</b> Major', '', 'Spring 2028', '', '(803) 555-0108', 'U8@School.Example', ''],
    ['Delta', 509, 'Indigo Kade', 'Undeclared', '', 'Fall 2026', '', '', '', '']];
}
function gatewayFor(w, me, sheet) {
  var gw = GW.makeWorld({ brotherList: sheet || listSheet(), directory: JSON.parse(JSON.stringify(w.directory)) });
  gw.tok = gw.user(me.uid, { name: me.name, role: me.role, status: 'active', perms: me.perms });
  return gw;
}
/** The browser's fetch, answered by the gateway in its sandbox: a plain-text POST with no query string, as Apps Script gets it. */
function gwFetch(gw) {
  return function (url, o) {
    if (!o || o.method !== 'POST' || String(url).indexOf('?') !== -1) return Promise.reject(new Error('not a plain POST to the /exec URL'));
    var out = JSON.parse(gw.ctx.doPost({ postData: { contents: o.body }, parameter: {} }).getContent());
    return Promise.resolve({ json: function () { return Promise.resolve(out); } });
  };
}
/** A live copy older than version 2: its ping has no version (or says pingVersion) and it knows no rowsFor or updateRows. */
function oldFetch(pingVersion) {
  return function (url, o) {
    var b = JSON.parse(o.body);
    var out = b.action === 'ping' ? { ok: true, rows: 7, tab: 'BrotherList', headerRow: 1, tabsSeen: ['BrotherList'] } : { ok: false, error: 'Unknown action: ' + b.action };
    if (b.action === 'ping' && pingVersion) out.version = pingVersion;
    return Promise.resolve({ json: function () { return Promise.resolve(out); } });
  };
}
/** The page with the Brother List tab opened (clicked). extra: { denied, confirm, refuseWrites, fetch }. */
function listPage(me, w, gw, extra) {
  extra = extra || {};
  return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: me, world: w, denied: extra.denied, confirm: extra.confirm, refuseWrites: extra.refuseWrites,
    fetch: extra.fetch || gwFetch(gw), idToken: gw ? gw.tok : 'tok.none' }).then(function (p) {
    p.$('tab-list').fire('click');
    return flush().then(function () { return p; });
  });
}
function listRows(p) {
  return p.q('#list-items li.bl-row').map(function (li) {
    return [li.querySelector('.stack-row-title').textContent].concat(li.querySelectorAll('.bl-change').map(function (c) {
      return [c.querySelector('.bl-name').textContent, c.querySelector('.bl-from').textContent, c.querySelector('.bl-to').textContent];
    }));
  });
}
function listChips(p) {
  return p.q('#list-items li.bl-row').map(function (li) { return li.querySelectorAll('.bl-change').map(function (c) { var x = c.querySelector('.chip'); return x ? x.textContent : ''; }); });
}
function boxes(p) { return p.q('#list-body .bl-tick'); }
function actions(p) { return p.log.fetches.map(function (f) { return f.body && f.body.action; }); }
function changed(before, after) {   // cells of the fake Brother List that differ, as 'row:Header'
  var a = JSON.parse(before), b = JSON.parse(after), out = [];
  for (var r = 0; r < Math.max(a.length, b.length); r++) {
    var ra = a[r] || [], rb = b[r] || [];
    for (var c = 0; c < Math.max(ra.length, rb.length); c++) {
      if (JSON.stringify(ra[c] || ['', '', '']) !== JSON.stringify(rb[c] || ['', '', ''])) out.push((r + 1) + ':' + GW.HEADER[c]);
    }
  }
  return out;
}

t(function () {
  return listPage(MEMBERS_ONLY, listWorld(), null, { fetch: oldFetch(0) }).then(function (p) {
    eq('old script (version 1): the tab says it needs the new version (owner step)', [p.hidden('list-msg'), p.text('list-msg')], [false, OLD_SCRIPT]);
    eq('old script: only a ping went out, with no sign-in token in it', p.log.fetches.map(function (f) { return [f.method, f.body.action, 'idToken' in f.body]; }), [['POST', 'ping', false]]);
    eq('old script: no boxes, no update button, nothing written; it can be checked again after the redeploy',
      [boxes(p).length, p.hidden('btn-list-send'), p.db.log.updates.length, p.hidden('btn-list-load')], [0, true, 0, false]);
  });
});
t(function () {
  return listPage(MEMBERS_ONLY, listWorld(), null, { fetch: oldFetch(2) }).then(function (p) {
    eq('a copy whose rowsFor is an unknown action: the same owner-step line, no updateRows, nothing written',
      [p.text('list-msg'), actions(p), boxes(p).length, p.hidden('btn-list-send'), p.db.log.updates.length], [OLD_SCRIPT, ['ping', 'rowsFor'], 0, true, 0]);
  });
});
t(function () {
  return listPage(MEMBERS_ONLY, listWorld(), null, { fetch: function () { return Promise.reject(new TypeError('Failed to fetch')); } }).then(function (p) {
    eq('the script cannot be reached: says so, nothing written', [p.text('list-msg'), boxes(p).length, p.db.log.updates.length, p.hidden('btn-list-load')],
      ['Could not reach the Brother List script. Check your connection and try again.', 0, 0, false]);
  });
});
t(function () {
  return listPage(MEMBERS_ONLY, listWorld(), null, { denied: ['updateMarks'], fetch: function () { throw new Error('must not be called'); } }).then(function (p) {
    eq('the officer marks cannot be read: one calm line, the script is not asked', [p.text('list-msg'), p.log.fetches.length],
      ['Part of the updates cannot be read yet, so the changes for the Brother List cannot be worked out.', 0]);
  });
});

t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snapBefore = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    var rf = p.log.fetches[1];
    eq('asks: ping (no token), then rowsFor with his token in the body, never in the URL',
      [actions(p), 'idToken' in p.log.fetches[0].body, rf.body.idToken === gw.tok, p.log.fetches.every(function (f) { return f.method === 'POST' && String(f.url).indexOf('?') === -1; })], [['ping', 'rowsFor'], false, true, true]);
    eq('rowsFor asks the roll numbers of the brothers who sent an update (none for a pledge or a sender with no roll)', rf.body.rolls, ['501', '502', '503', '504', '505', '508', '509']);
    eq('the changes per brother, by name: Brother List value, then his update (formatting-only phone and email differences left out)', listRows(p), [
      ['Avery Quill #501', ['Major', 'Mechanical Engineering', 'Civil Engineering'], ['Personal email', 'empty', 'avery.q@example.com']],
      ['Blake Fenn #502', ['Minor', 'Mathematics', 'Physics']],
      ['Emery Gale #505', ['Phone', '8035550105', '803-555-0115']],
      ['Harper <b>Jun</b> #508', ['Major', '<b>Old</b> Major', 'Example Engineering']]]);
    eq('every box is ticked by default; the button counts them',
      [boxes(p).every(function (b) { return b.checked; }), boxes(p).length, p.text('btn-list-send'), p.$('btn-list-send').disabled, p.hidden('btn-list-send')], [true, 5, 'Update Brother List (5 selected)', false, false]);
    var harper = p.q('#list-items li.bl-row')[3];
    eq('every sheet value is escaped: the row\'s name and the old Major show as text, never as elements',
      [harper.querySelector('.stack-row-meta').textContent, p.q('#list-body img').length, p.q('#list-body b').length],
      ['On the Brother List as <img src=x onerror=alert(1)>Harper Jun', 0, 0]);
    eq('not matched: a roll on 2 rows, a roll not on the list, no roll number (nothing offered for them)',
      p.q('#list-body .bl-notes li').map(function (li) { return li.querySelector('.stack-row-title').textContent + ': ' + li.querySelector('.stack-row-note').textContent; }),
      ['Casey Dune #503: Roll #503 is on 2 rows of the Brother List, so nothing is sent. Fix the roll numbers there.',
        'Drew Elm #504: Roll #504 is not on the Brother List.',
        'Jordan Lake: No roll number on the portal account, so it cannot be matched to a Brother List row.']);
    var sent = p.q('#list-body .bl-sent li');
    eq('already sent, nothing new: listed with the officer and the fields', [sent.length, sent[0].querySelector('.stack-row-title').textContent, /by Jordan Admin/.test(sent[0].textContent), /Graduation/.test(sent[0].textContent)],
      [1, 'Indigo Kade #509', true, true]);
    // The officer unticks Blake's minor; meanwhile someone edits Emery's phone on the Brother List.
    var blake = boxes(p)[2];
    blake.checked = false;
    blake.fire('change');
    eq('unticking a box: the count follows', p.text('btn-list-send'), 'Update Brother List (4 selected)');
    gw.list.cellAt(6, 8).v = '803-555-0199';
    snapBefore = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      var up = p.log.fetches[2];
      eq('the confirm counts the ticked cells and brothers', p.log.confirms[p.log.confirms.length - 1],
        'Write 4 changes for 3 brothers to the Brother List? Only the ticked cells are written, and only where the Brother List still shows what this page shows.');
      eq('updateRows sends exactly the ticked cells, each with what the page showed (from), and the name each row showed', [up.body.action, up.body.rows], ['updateRows', [
        { roll: '501', name: 'Avery Quill', fields: { major: { to: 'Civil Engineering', from: 'Mechanical Engineering' }, personalEmail: { to: 'avery.q@example.com', from: '' } } },
        { roll: '505', name: 'Emery Gale', fields: { phone: { to: '803-555-0115', from: '8035550105' } } },
        { roll: '508', name: '<img src=x onerror=alert(1)>Harper Jun', fields: { major: { to: 'Example Engineering', from: '<b>Old</b> Major' } } }]]);
      eq('the Brother List: only the ticked cells that still showed what the officer saw were written (not the unticked minor, not the phone changed since)',
        changed(snapBefore, gw.list.snapshot()), ['2:Major', '2:Personal Email', '7:Major']);
      eq('results per cell', listChips(p), [['Updated', 'Updated'], ['Not ticked: not sent'], ['Changed since you looked: not written'], ['Updated']]);
      eq('after the update: boxes locked, no second press; it can be checked again', [boxes(p).every(function (b) { return b.disabled; }), p.hidden('btn-list-send'), p.hidden('btn-list-load')], [true, true, false]);
      var u = p.lastUpdate();
      eq('one update records what was written for each brother with a cell written (not Emery, nothing written; not Blake, unticked), field by field so an earlier send stays',
        [p.db.log.updates.length, Object.keys(u).sort()], [1, ['updateMarks/S27/U1/brotherList/fields/major', 'updateMarks/S27/U1/brotherList/fields/personalEmail', 'updateMarks/S27/U1/brotherList/sentAt',
          'updateMarks/S27/U1/brotherList/sentBy', 'updateMarks/S27/U1/brotherList/sentByName', 'updateMarks/S27/U8/brotherList/fields/major', 'updateMarks/S27/U8/brotherList/sentAt',
          'updateMarks/S27/U8/brotherList/sentBy', 'updateMarks/S27/U8/brotherList/sentByName']]);
      var m = p.db.read('updateMarks/S27/U1/brotherList');
      eq('the mark: sentAt, sentBy (him), sentByName, and only the fields written, with their values',
        [typeof m.sentAt, m.sentBy, m.sentByName, m.fields], ['string', 'MB1', 'Morgan Records', { major: 'Civil Engineering', personalEmail: 'avery.q@example.com' }]);
      eq('the status line says what happened',
        p.text('list-status'), 'Updated 3 cells for 2 brothers on the Brother List. 1 cell changed on the Brother List since you looked and was not written: check the Brother List again.');
      locksCleanGw(gw);
      p.$('btn-list-load').fire('click');
      return flush();
    }).then(function () {
      eq('checked again: only what still differs (Blake\'s unticked minor; Emery\'s phone, from its new value)', listRows(p), [
        ['Blake Fenn #502', ['Minor', 'Mathematics', 'Physics']],
        ['Emery Gale #505', ['Phone', '803-555-0199', '803-555-0115']]]);
      eq('checked again: the brothers sent show as sent', p.q('#list-body .bl-sent li .stack-row-title').map(function (x) { return x.textContent; }),
        ['Avery Quill #501', 'Harper <b>Jun</b> #508', 'Indigo Kade #509']);
      // Avery sends the update again while the page is open: checking again brings the new answer in, without a reload.
      p.db.firebase.database().ref('memberProfiles/U1/major').set('Nuclear Engineering');
      p.db.firebase.database().ref('updates/S27/U1/submittedAt').set('2027-01-20T15:00:00.000Z');
      p.$('btn-list-load').fire('click');
      return flush().then(flush);
    }).then(function () {
      eq('checked again: an update that came in meanwhile is on the list', [listRows(p)[0], p.text('list-status'), p.$('btn-list-load').disabled], [['Avery Quill #501', ['Major', 'Civil Engineering', 'Nuclear Engineering']], '1 new update.', false]);
      // He edits his update again later: he comes back with only the new difference.
      var w2 = listWorld();
      w2.updateMarks = p.db.read('updateMarks');
      w2.memberProfiles.U1.major = 'Systems Engineering';
      return listPage(MEMBERS_ONLY, w2, gw);
    }).then(function (p2) {
      eq('a brother who edits again reappears with only the new difference, and when he was last sent',
        [listRows(p2)[0], /Last sent .* by Morgan Records/.test(p2.q('#list-items li.bl-row')[0].querySelector('.stack-row-meta').textContent)],
        [['Avery Quill #501', ['Major', 'Civil Engineering', 'Systems Engineering']], true]);
    });
  });
});
function locksCleanGw(gw) {
  eq('the gateway released its lock and saved before it', [gw.lock.held, gw.lock.unsaved, gw.lock.writesOutsideLock], [0, 0, 0]);
}
t(function () {
  var w = listWorld(), gw = gatewayFor(w, ADMIN), snap = null;
  return listPage(ADMIN, w, gw, { confirm: false }).then(function (p) {
    eq('an admin sees the same changes', listRows(p).length, 4);
    snap = gw.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('a cancelled confirm: no updateRows, nothing written, boxes still open', [actions(p), gw.snapshot() === snap, p.db.log.updates.length, boxes(p).every(function (b) { return !b.disabled; })],
        [['ping', 'rowsFor'], true, 0, true]);
    });
  });
});
// ── Refresh and the Brother List at the same moment ──
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), open = null, snap = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    p.db.log.hold = new Promise(function (ok) { open = ok; }); snap = gw.snapshot();
    p.$('btn-refresh').fire('click');
    eq('a refresh is running: the Brother List cannot be sent', [p.$('btn-list-send').disabled, p.$('btn-refresh').disabled, p.$('btn-list-load').disabled], [true, true, true]);
    p.$('btn-list-send').fire('click');
    p.db.log.hold = null; open();
    return flush().then(flush).then(function () {
      eq('... nothing was sent, and afterwards the list is there again and can be sent', [p.log.confirms.length, gw.snapshot() === snap, actions(p), listRows(p).length > 0, p.$('btn-list-send').disabled, p.$('btn-refresh').disabled, p.text('export-status')],
        [0, true, ['ping', 'rowsFor', 'ping', 'rowsFor'], true, false, false, 'No new updates.']);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), open = null;
  return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: MEMBERS_ONLY, world: w, fetch: gwFetch(gw), idToken: gw.tok }).then(function (p) {
    p.db.log.hold = new Promise(function (ok) { open = ok; });
    p.$('btn-refresh').fire('click'); p.$('tab-list').fire('click');
    eq('the Brother List tab is opened during a refresh: nothing is asked yet', actions(p), []);
    p.db.log.hold = null; open();
    return flush().then(flush).then(function () { eq('... and the list comes up when the refresh is done', [actions(p), listRows(p).length > 0, p.hidden('btn-list-load')], [['ping', 'rowsFor'], true, false]); });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), open = null, wait = new Promise(function (ok) { open = ok; }), real = gwFetch(gw);
  return listPage(MEMBERS_ONLY, w, gw, { fetch: function (u, o) { return wait.then(function () { return real(u, o); }); } }).then(function (p) {
    eq('the Brother List is still being read: Refresh waits', [p.$('btn-refresh').disabled, p.$('btn-list-send').disabled], [true, true]);
    open();
    return flush().then(flush).then(function () { eq('... until it is there', [p.$('btn-refresh').disabled, listRows(p).length > 0], [false, true]); });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY);
  function ticks(p) { return boxes(p).filter(function (b) { return b.checked; }).length; }
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    var all = ticks(p), b = boxes(p)[0]; b.checked = false; p.$('list-body').fire('change', { target: b });
    eq('one box is unticked by hand', p.text('btn-list-send'), 'Update Brother List (' + (all - 1) + ' selected)');
    p.$('btn-refresh').fire('click');
    return flush().then(flush).then(function () {
      eq('... and stays so after Refresh', [ticks(p), boxes(p)[0].checked, p.text('btn-list-send')], [all - 1, false, 'Update Brother List (' + (all - 1) + ' selected)']);
      gw.lock.fail = true; p.$('btn-list-send').fire('click'); return flush();
    }).then(function () {
      var said = p.text('list-status'); gw.lock.fail = false; p.$('btn-refresh').fire('click');
      return flush().then(flush).then(function () { eq('a send that failed: its line goes when Refresh has read the list again', [/Check the Brother List again/.test(said), p.text('list-status')], [true, '']); });
    });
  });
});
t(function () {
  var late = [];
  return page({ html: BU_HTML, scripts: BU_SCRIPTS, me: ADMIN, world: world('S27'), setTimeout: function (fn, ms) { if (ms < 5000) return setTimeout(fn, ms); late.push(fn); return 0; } }).then(function (p) {
    p.db.log.hold = new Promise(function () {}); late = [];
    p.$('btn-refresh').fire('click');
    return p.decide('U2', 'denied').then(function () {
      eq('no connection: a decision pressed during the refresh is told to wait', [p.text('ea-status'), p.log.confirms.length], ['Refreshing. Try again in a moment.', 0]);
      late.forEach(function (fn) { fn(); });
      return flush();
    }).then(function () {
      eq('... the refresh gives up after a while, says so, and the page can be used again', [late.length, p.text('export-status'), p.text('btn-refresh'), p.$('btn-refresh').disabled, p.text('bu-sent')],
        [1, 'Could not refresh. Check your connection and try again.', 'Refresh', false, '7']);
      eq('... and nobody is told to wait any more', p.text('ea-status'), '');
      p.decide('U2', 'denied'); p.$('btn-refresh').fire('click');
      eq('Refresh while a decision is being checked: it says why nothing happens', p.text('export-status'), 'Something is still being saved. Try again in a moment.');
      p.db.log.hold = null; late.forEach(function (fn) { fn(); });
      return flush().then(flush);
    }).then(function () { eq('... and stops saying so when that is over', p.text('export-status'), ''); });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    gw.lock.fail = true;
    snap = gw.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('the script is busy: its message, nothing written, no mark, the boxes stay open to try again',
        [p.text('list-status'), gw.snapshot() === snap, p.db.log.updates.length, boxes(p).every(function (b) { return !b.disabled; }), p.$('btn-list-send').disabled],
        ['Someone else is updating the Brother List right now. Try again in a minute. Check the Brother List again to see what it shows now.', true, 0, true, false]);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  return listPage(MEMBERS_ONLY, w, gw, { refuseWrites: ['updateMarks'] }).then(function (p) {
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('the mark is refused: the Brother List was still written, and the line says the send could not be recorded',
        [changed(snap, gw.list.snapshot()).length, /could not record what was sent \(the database refused it\)/.test(p.text('list-status')), p.db.read('updateMarks/S27/U1/brotherList')], [5, true, null]);
    });
  });
});
t(function () {
  var w = listWorld();
  w.directory.U10.rollNumber = '0501';   // two portal accounts with one roll
  var gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    eq('two portal accounts with one roll number: neither is asked or offered; both are named',
      [p.log.fetches[1].body.rolls.indexOf('501'), listRows(p).map(function (r) { return r[0]; }).indexOf('Avery Quill #501'),
        p.q('#list-body .bl-notes li').filter(function (li) { return /Another portal account has roll number 501/.test(li.textContent); }).length], [-1, -1, 2]);
  });
});
t(function () { return buPage(MEMBERS_ONLY, listWorld()).then(function (p) {
  p.$('bu-tabs').fire('keydown', { key: 'ArrowLeft' });
  eq('the arrow keys reach the last tab (Brother List) and show its panel', [p.$('tab-list').getAttribute('aria-selected'), p.hidden('panel-list'), p.hidden('panel-status')], ['true', false, true]);
}); });


// ── 9b. Sent: the newest first, what differs from now, who entered it ──
t(function () {
  var w = world('S27');
  w.updates.S27.U5.submittedAt = '2027-02-03T15:00:00.000Z';
  w.updates.S27.U1.submittedAt = 'x';
  w.updateMarks.S27.U5 = { enteredBy: 'MB1', enteredByName: 'Morgan <b>Records</b>', enteredAt: '2027-02-03T15:00:00.000Z' };
  w.updateMarks.S27.U9.enteredAt = '2027-02-05T15:00:00.000Z';   // an officer corrected only the phone number later
  w.updateMarks.S27.U2 = { enteredBy: 'MB1', enteredByName: 'Morgan Records', enteredAt: '2026-12-01T15:00:00.000Z' };
  return buPage(ADMIN, w).then(function (p) {
    p.$('tab-sent').fire('click');
    var rows = p.q('#sent-list li.stack-row'), first = rows[0], last = rows[rows.length - 1];
    eq('the Sent tab opens its panel alone', [p.hidden('panel-sent'), p.hidden('panel-status'), p.hidden('panel-notsent')], [false, true, true]);
    eq('Sent: the newest first, with the day, the status now when it is another one, and who entered it (as text)',
      [/Emery Gale/.test(first.textContent), /Sent Feb 3/.test(first.textContent), /Now Active/.test(first.textContent), /Entered by Morgan <b>Records<\/b>/.test(first.textContent), first.querySelectorAll('b').length], [true, true, true, true, 0]);
    eq('Sent: they sent it again themselves after an officer had: no officer is named', rows.filter(function (li) { return /Entered by/.test(li.textContent) && !/Emery Gale|#509/.test(li.textContent); }).length, 0);
    eq('Sent: an officer who later corrected only a phone number is still named', rows.some(function (li) { return /#509/.test(li.textContent) && /Entered by Morgan Records/.test(li.textContent); }), true);
    eq('Sent: a day that cannot be read comes last and says so', /Sent on a day not recorded/.test(last.textContent), true);
    eq('Sent: a link to see or change it while the window is open', first.querySelector('a').getAttribute('href'), 'update?uid=U5');
  });
});
t(function () {
  var w = world('S27'); w.updates.S27 = {}; w.updateMarks.S27 = {};
  return buPage(ADMIN, w).then(function (p) { eq('Sent: nobody yet', p.text('sent-list'), 'Nobody has sent an update yet.'); });
});


// ── 10. Changes for the Brother List: review fixes (odd rolls, another brother's row, values, many senders, marks) ──
function listNotes(p) {
  return p.q('#list-body .bl-notes li').map(function (li) { return li.querySelector('.stack-row-title').textContent + ': ' + li.querySelector('.stack-row-note').textContent; });
}
function rowsAsked(p) { return p.log.fetches.filter(function (f) { return f.body && f.body.action === 'rowsFor'; }).map(function (f) { return f.body.rolls; }); }
t(function () {
  var w = listWorld();
  w.directory.U10.rollNumber = '12345678';   // typed at sign-up: no Brother List roll has 8 digits
  var gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    eq('a sender whose portal roll number the Brother List cannot hold: named under Not matched and never asked; the others are offered',
      [rowsAsked(p), p.text('list-msg'), boxes(p).length, listNotes(p).filter(function (x) { return /Jordan Lake/.test(x); })],
      [[['501', '502', '503', '504', '505', '508', '509']], '', 5,
        ['Jordan Lake #12345678: The roll number on the portal account is not one the Brother List can hold, so nothing is sent. Fix it on User Management.']]);
  });
});
t(function () {
  var w = listWorld();
  w.directory.U10.rollNumber = '510 - Fall 2023 Alpha';   // a note after the number: the portal reads it as #510
  var gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    eq('a portal roll with words after the number is asked by its number, as the rest of the portal reads it; the others are offered',
      [rowsAsked(p), boxes(p).length, listNotes(p).filter(function (x) { return /Jordan Lake/.test(x); })],
      [[['501', '502', '503', '504', '505', '508', '509', '510']], 5, ['Jordan Lake #510 - Fall 2023 Alpha: Roll #510 is not on the Brother List.']]);
  });
});
t(function () {
  var w = listWorld();
  w.directory.U7.rollNumber = '0502';   // Gray Isles (Alumni, sent nothing) has Blake's roll number on his account
  var gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    eq('a sender whose roll number another portal account also has (one that sent nothing): not asked, not offered, named',
      [rowsAsked(p)[0].indexOf('502'), listRows(p).map(function (r) { return r[0]; }).indexOf('Blake Fenn #502'), listNotes(p).filter(function (x) { return /Blake/.test(x); })],
      [-1, -1, ['Blake Fenn #502: Another portal account has roll number 502, so nothing is sent. Fix it on User Management.']]);
  });
});
t(function () {
  var w = listWorld(), sheet = listSheet();
  sheet[1] = ['Alpha', 501, 'Quinn Other', 'Mechanical Engineering', '', 'Spring 2027', '', '803-555-0177', 'qother@school.example', ''];   // 501 on the list is another brother
  var gw = gatewayFor(w, MEMBERS_ONLY, sheet), snap = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    var li = p.q('#list-items li.bl-row')[0];
    eq('a Brother List row with another name: flagged, its boxes start unticked, the count leaves them out',
      [li.querySelector('.stack-row-title').textContent, li.querySelector('.stack-row-key').textContent, li.querySelector('.stack-row-meta').textContent, li.querySelector('.bl-warn').textContent,
        li.querySelectorAll('.bl-tick').map(function (b) { return b.checked; }), p.text('btn-list-send')],
      ['Avery Quill #501', 'Another name on the list', 'On the Brother List as Quinn Other', 'This Brother List row has another name. Its boxes start unticked: tick a box only if it is the right brother.',
        [false, false, false, false], 'Update Brother List (3 selected)']);
    var others = p.q('#list-items li.bl-row').slice(1);
    eq('... the other brothers (names that match) are not flagged and stay ticked',
      [others.map(function (x) { return !!x.querySelector('.bl-warn'); }), others.every(function (x) { return x.querySelectorAll('.bl-tick').every(function (b) { return b.checked; }); })], [[false, false, false], true]);
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('... and an update leaves that row alone', [changed(snap, gw.list.snapshot()), p.db.read('updateMarks/S27/U1/brotherList')], [['3:Minor(s)', '6:Phone', '7:Major'], null]);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    gw.list.cellAt(2, 2).v = '502';   // while the tab is open, the scribe swaps two roll numbers: 501 is now Blake's row
    gw.list.cellAt(3, 2).v = 501;
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      var key = p.q('#list-items li.bl-row').slice(0, 2).map(function (li) { return li.querySelector('.stack-row-key').textContent; });
      eq('a roll that moved to another brother\'s row since the look: nothing written on either row, each says so, no mark for them',
        [changed(snap, gw.list.snapshot()), key, p.db.read('updateMarks/S27/U1/brotherList'), p.db.read('updateMarks/S27/U2/brotherList')],
        [['6:Phone', '7:Major'], ['Another name on the row now: not written', 'Another name on the row now: not written'], null, null]);
      eq('... and the status line says so', p.text('list-status'),
        'Updated 2 cells for 2 brothers on the Brother List. The name on 2 rows changed since you looked, so nothing was written on them: check the Brother List again.');
    });
  });
});
t(function () {
  var w = listWorld();
  w.memberProfiles.U2.minor = 'Mathematics\tPhysics';   // pasted with a tab
  var gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    eq('a value with a tab in it is offered on one line, as the Brother List takes it', listRows(p)[1], ['Blake Fenn #502', ['Minor', 'Mathematics', 'Mathematics Physics']]);
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('... and every ticked cell is written, his too', [changed(snap, gw.list.snapshot()), gw.list.at(3, 'Minor(s)').v],
        [['2:Major', '2:Personal Email', '3:Minor(s)', '6:Phone', '7:Major'], 'Mathematics Physics']);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), real = gwFetch(gw), snap = null;
  var forced = function (url, o) {   // as if a value the Brother List does not take reached the script
    var b = JSON.parse(o.body);
    if (b.action === 'updateRows') { b.rows[0].fields.major.to = 'Civil\nEngineering'; o = { method: o.method, headers: o.headers, body: JSON.stringify(b) }; }
    return real(url, o);
  };
  return listPage(MEMBERS_ONLY, w, gw, { fetch: forced }).then(function (p) {
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('a value the script does not take: that cell says so, the other cells are written, his mark has only what was written',
        [listChips(p)[0], changed(snap, gw.list.snapshot()), p.db.read('updateMarks/S27/U1/brotherList').fields, /1 cell was not written: the Brother List does not take that value/.test(p.text('list-status'))],
        [['Not a value the Brother List takes: not written', 'Updated'], ['2:Personal Email', '3:Minor(s)', '6:Phone', '7:Major'], { personalEmail: 'avery.q@example.com' }, true]);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  gw.refuseCell(2, GW.HEADER.indexOf('Major') + 1, 'validation');      // Avery's Major has a dropdown that rejects input
  gw.list.cellAt(6, GW.HEADER.indexOf('Phone') + 1).f = '=TEXT(8035550105,"0")';   // Emery's Phone is computed
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('a cell the Brother List refuses and a cell that holds a formula: each says so, the other cells are written',
        [listChips(p), changed(snap, gw.list.snapshot())],
        [[['The Brother List refused it: not written', 'Updated'], ['Updated'], ['A formula on the Brother List: not written'], ['Updated']], ['2:Personal Email', '3:Minor(s)', '7:Major']]);
      eq('... the marks hold only the cells written (no Major for Avery, nothing for Emery)',
        [p.db.read('updateMarks/S27/U1/brotherList').fields, p.db.read('updateMarks/S27/U5/brotherList'), p.db.read('updateMarks/S27/U2/brotherList').fields],
        [{ personalEmail: 'avery.q@example.com' }, null, { minor: 'Physics' }]);
      eq('... and the status line names both, as an error',
        [p.text('list-status'), p.$('list-status').className.indexOf('error') !== -1],
        ['Updated 3 cells for 3 brothers on the Brother List. 1 cell was refused by the Brother List (a rule or protection on the cell) and was not written. ' +
          '1 cell holds a formula on the Brother List and was not written: change it there by hand.', true]);
    });
  });
});
/** The gateway as it answered on 2026-12-27: the tab is locked for the account it runs as, so it says "updated" and nothing is written. locked(row): only these. */
function lockedFetch(gw, locked) {
  var real = gwFetch(gw);
  return function (url, o) {
    var b = JSON.parse(o.body);
    if (b.action !== 'updateRows') return real(url, o);
    var free = b.rows.filter(function (r) { return !locked(r); });
    return (free.length ? real(url, { method: o.method, headers: o.headers, body: JSON.stringify(Object.assign({}, b, { rows: free })) }).then(function (r) { return r.json(); }) : Promise.resolve({ ok: true, results: [] })).then(function (d) {
      b.rows.filter(locked).forEach(function (r) { var f = {}; Object.keys(r.fields).forEach(function (k) { f[k] = 'updated'; }); d.results.push({ roll: r.roll, result: 'updated', fields: f }); });
      return { json: function () { return Promise.resolve(d); } };
    });
  };
}
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), snap = null;
  return listPage(MEMBERS_ONLY, w, gw, { fetch: lockedFetch(gw, function () { return true; }) }).then(function (p) {
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('a locked tab, the script says "updated" all the same: the page reads the rows again, believes the list, records nothing as sent',
        [actions(p), listChips(p)[0], p.db.log.updates.length, p.$('list-status').className.indexOf('error') !== -1, changed(snap, gw.list.snapshot())],
        [['ping', 'rowsFor', 'updateRows', 'rowsFor'], ['Not written: the list still shows the old value', 'Not written: the list still shows the old value'], 0, true, []]);
      eq('... and says why, and what to do', p.text('list-status'), 'Updated 0 cells on the Brother List. 5 cells were not written: the Brother List still shows the old value. Most likely the BrotherList tab is locked for regent@thetatauzd.org. ' +
        'In the Sheet, under Data, Protect sheets and ranges, let regent@ edit that tab. Then check the Brother List again here and send once more.');
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw, { fetch: lockedFetch(gw, function (r) { return r.roll === '501'; }) }).then(function (p) {
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('only some cells did not land: the others count as sent', [listChips(p).map(function (c) { return c[0]; }), p.db.read('updateMarks/S27/U1/brotherList'), p.db.read('updateMarks/S27/U2/brotherList').fields],
        [['Not written: the list still shows the old value', 'Updated', 'Updated', 'Updated'], null, { minor: 'Physics' }]);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY), real = gwFetch(gw), sent = false;
  return listPage(MEMBERS_ONLY, w, gw, { fetch: function (url, o) {
    var a = JSON.parse(o.body).action;
    if (a === 'updateRows') sent = true;
    return sent && a === 'rowsFor' ? Promise.reject(new Error('no connection')) : real(url, o);
  } }).then(function (p) {
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      eq('the rows cannot be read again: nothing is called sent, and it says to check', [listChips(p)[1], p.db.log.updates.length, /5 cells got no answer: check the Brother List again\./.test(p.text('list-status'))], [['No answer: check again'], 0, true]);
    });
  });
});
function manyWorld(n) {   // n more brothers who sent an update, each with a Brother List row whose Major differs
  var w = listWorld(), sheet = listSheet();
  for (var i = 0; i < n; i++) {
    var uid = 'X' + i, roll = String(1000 + i), nm = 'Extra Brother' + ' ' + i;
    w.directory[uid] = person(nm, roll, 'active');
    w.users[uid] = { name: nm, rollNumber: roll, status: 'active', role: 'brother' };
    w.updates.S27[uid] = { status: 'active', submittedAt: SENT };
    w.memberProfiles[uid] = { major: 'New Major' };
    sheet.push(['Omega', roll, nm, 'Old Major', '', '', '', '', '', '']);
  }
  return { w: w, sheet: sheet };
}
t(function () {
  var m = manyWorld(205), gw = gatewayFor(m.w, MEMBERS_ONLY, m.sheet), snap = null;
  return listPage(MEMBERS_ONLY, m.w, gw).then(function (p) {
    eq('more than 200 senders: rowsFor is asked in parts of at most 200, and every change is offered',
      [rowsAsked(p).map(function (r) { return r.length; }), p.text('list-msg'), boxes(p).length], [[200, 12], '', 210]);
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      var ups = p.log.fetches.filter(function (f) { return f.body && f.body.action === 'updateRows'; }).map(function (f) { return f.body.rows.length; });
      eq('... and updateRows in parts of at most 200: every ticked cell written, every brother marked',
        [ups, changed(snap, gw.list.snapshot()).length, Object.keys(p.db.read('updateMarks/S27')).filter(function (u) { return p.db.read('updateMarks/S27/' + u + '/brotherList'); }).length],
        [[200, 9], 210, 209 + 1]);
    });
  });
});
t(function () {
  var m = manyWorld(205), gw = gatewayFor(m.w, MEMBERS_ONLY, m.sheet), real = gwFetch(gw), calls = 0, snap = null;
  var busySecond = function (url, o) {   // the second part finds the script busy
    if (JSON.parse(o.body).action === 'updateRows' && ++calls === 2) gw.lock.fail = true;
    return real(url, o);
  };
  return listPage(MEMBERS_ONLY, m.w, gw, { fetch: busySecond }).then(function (p) {
    snap = gw.list.snapshot();
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      var chips = listChips(p), flat = [];
      chips.forEach(function (c) { flat = flat.concat(c); });
      eq('a later part refused (busy): what the first part wrote stands and is marked; the rest say no answer',
        [changed(snap, gw.list.snapshot()).length, flat.filter(function (c) { return c === 'Updated'; }).length, flat.filter(function (c) { return c === 'No answer: check again'; }).length,
          /9 cells got no answer: check the Brother List again/.test(p.text('list-status'))], [201, 201, 9, true]);
      eq('... and the status line keeps the script\'s own reason for the part that failed',
        / The rest was not sent: Someone else is updating the Brother List right now\. Try again in a minute\.$/.test(p.text('list-status')), true);
    });
  });
});
t(function () {
  var w = listWorld(), gw = gatewayFor(w, MEMBERS_ONLY);
  return listPage(MEMBERS_ONLY, w, gw).then(function (p) {
    boxes(p).forEach(function (b, i) { if (i !== 0) { b.checked = false; b.fire('change'); } });   // only Avery's Major
    p.$('btn-list-send').fire('click');
    return flush().then(function () {
      var w2 = listWorld();
      w2.updateMarks = p.db.read('updateMarks');
      return listPage(MEMBERS_ONLY, w2, gw);
    }).then(function (p2) {
      eq('later: only his personal email is still offered', listRows(p2)[0], ['Avery Quill #501', ['Personal email', 'empty', 'avery.q@example.com']]);
      p2.q('#list-body .bl-tick').forEach(function (b) { if (b.getAttribute('data-i') !== '0') { b.checked = false; b.fire('change'); } });
      p2.$('btn-list-send').fire('click');
      return flush().then(function () {
        eq('a second send for him keeps the fields sent the first time', p2.db.read('updateMarks/S27/U1/brotherList').fields, { major: 'Civil Engineering', personalEmail: 'avery.q@example.com' });
        p2.$('btn-list-load').fire('click');
        return flush();
      }).then(function () {
        var row = p2.q('#list-body .bl-sent li').filter(function (li) { return /Avery/.test(li.querySelector('.stack-row-title').textContent); })[0];
        var spans = row.querySelectorAll('.stack-row-meta span');
        eq('... and Already sent lists both, with when it was last sent and by whom', [/^Last sent .+ by Morgan Records$/.test(spans[0].textContent), spans[1].textContent], [true, 'Major, Personal email']);
      });
    });
  });
});
t(function () {
  return page({ html: BU_HTML, scripts: [['portal/js/brother-updates.js', BU_JS]], me: MEMBERS_ONLY, world: listWorld() }).then(function (p) {
    p.$('tab-list').fire('click');
    return flush().then(function () {
      eq('roster.js did not load: the tab says so and can be checked again, never stuck on "Reading"',
        [p.text('list-msg'), p.hidden('list-msg'), p.hidden('btn-list-load'), p.text('list-hint'), p.log.fetches.length],
        ['The page could not load its Brother List code. Reload the page and try again.', false, false, '', 0]);
    });
  });
});

// ── 11. An update that was sent, corrected by an officer ──
var makeLive = require('./lib/memory-db.js'), openPage = require('./lib/open-page.js').open;
/** Who has the link in the Everyone table: name -> where it goes. */
function changeLinks(p) {
  var out = {};
  p.q('#everyone-body tr').forEach(function (tr) { var a = tr.querySelector('a'); if (a) out[tr.querySelector('td').textContent.split(' #')[0]] = a.textContent + ' ' + a.getAttribute('href'); });
  return out;
}
/** The real update page (update.html), opened by one person for somebody (their uid). */
function updateForm(db, me, who) {
  return openPage('update', db, me, { search: '?uid=' + who, instead: { 'regent-mail': {}, 'resume-card': { ResumeCard: { mount: function () { return { busy: function () { return false; }, failed: function () { return false; } }; } } } },
    auth: { hasPerm: function (p, perm) { return !!(p.perms && p.perms[perm]); }, letThroughUpdate: function () {}, openUpdate: function () { return Promise.resolve({ term: 'S27', windowRec: db.get('updateWindows/S27'), nowMs: Date.parse('2027-02-20T15:00:00Z') }); } } });
}
t(function () {
  var w = world('S27'); w.updates.S27.U7 = { status: 'active', submittedAt: SENT };   // Alumni: the form asks them no status
  return buPage(MEMBERS_ONLY, w).then(function (p) {
    eq('everybody who sent one has "Change it" (not the pledge who has not, nor Alumni)', changeLinks(p),
      { 'Avery Quill': 'Change it update?uid=U1', 'Blake Fenn': 'Change it update?uid=U2', 'Casey Dune': 'Change it update?uid=U3', 'Drew Elm': 'Change it update?uid=U4', 'Emery Gale': 'Change it update?uid=U5', 'Harper <b>Jun</b>': 'Change it update?uid=U8', 'Indigo Kade': 'Change it update?uid=U9' });
    eq('the rest of the cell stays', p.q('#everyone-body tr').filter(function (tr) { return /Emery/.test(tr.textContent); })[0].querySelectorAll('td')[2].textContent.replace(/, .*\d /, ', (day) '), 'Co-op, (day) Change it');
  });
});
t(function () { var w = world('S27'); w.updateWindows.S27.closesAtMs = Date.parse('2026-12-02T05:00:00.000Z'); return buPage(ADMIN, w).then(function (p) { eq('the window is closed: no link', changeLinks(p), {}); }); });
t(function () {
  var w = world('S27'), photo = { data: 'data:image/jpeg;base64,AAAA', w: 10, h: 10, bytes: 3, createdAt: SENT, by: 'U5' };
  w.users.MB1 = { name: 'Morgan Records', role: 'brother', status: 'active', perms: { members: true } };
  w.updates.S27.U5.statusAt = SENT; w.updates.S27.U5.earlyAlum = true;
  w.memberPhotos = { U5: photo }; w.memberProfiles.U5 = { major: 'Example Engineering', bio: 'Builds bridges', gradTerm: 'S28' }; w.memberRecords.U5 = { phone: '803 555 0105', gpa: 3.1 };
  var db = makeLive(w), before = db.get('');
  return updateForm(db, 'MB1', 'U5').then(function (p) {
    eq('Change it opens the form filled in with what he sent', [p.text('up-entering'), p.hidden('up-entering'), p.all('input[name="up-status"]:checked').map(function (r) { return r.value; }), p.$('up-org').value, p.$('up-leave').value, p.$('up-early').checked, p.$('up-major').value, p.$('up-bio').value, p.$('up-phone').value, p.$('up-photo-img').src],
      ['Entering for Emery Gale. The update is marked as entered by you.', false, ['coop'], 'Example Works', '2027-01-05', true, 'Example Engineering', 'Builds bridges', '803 555 0105', photo.data]);
    p.$('up-org').value = 'Example Bridge Works';
    return p.click('btn-send').then(function () {
      var up = db.get('updates/S27/U5'), mark = db.get('updateMarks/S27/U5');
      eq('Send: only the corrected answer is other than before, with the day he gave his status kept', [p.text('up-status-line').slice(0, 5), up.status, up.away, up.earlyAlum, up.statusAt],
        ['Sent.', 'coop', { where: 'Greenville', org: 'Example Bridge Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' }, true, SENT]);
      eq('... the photo, the profile and the contact details stay as he sent them', [db.get('memberPhotos/U5'), db.get('memberProfiles/U5'), db.get('memberRecords/U5')], [before.memberPhotos.U5, before.memberProfiles.U5, before.memberRecords.U5]);
      eq('... and it is marked as entered by the officer', [mark.enteredBy, mark.enteredByName, mark.enteredAt === up.submittedAt], ['MB1', 'Morgan Records', true]);
    });
  });
});
// The mark also when the answer for the semester stays the same.
var NOW = '2027-02-20T15:00:00.000Z', MARK = { enteredBy: 'MB1', enteredByName: 'Morgan Records', enteredAt: NOW };
/** What one Send does to the mark of somebody. type(p): fills the form in. -> [the status line up to its first full stop, updateMarks/S27/{who}] */
function markAfter(me, who, type, change) {
  var w = world('S27'); w.users.MB1 = { name: 'Morgan Records', role: 'brother', status: 'active', perms: { members: true } }; w.directory.MB1 = person('Morgan Records', '599', 'active');
  w.users.PL1 = { name: 'Pat Pledge', role: 'brother', status: 'pnm' }; w.directory.PL1 = person('Pat Pledge', '', 'pnm'); w.updates.S27.PL1 = { submittedAt: SENT }; w.updates.S27.MB1 = { status: 'active', submittedAt: SENT };
  w.memberPhotos = { U5: { data: 'data:image/jpeg;base64,AAAA', w: 10, h: 10, bytes: 3, createdAt: SENT, by: 'U5' } };
  if (change) change(w);
  var db = makeLive(w), sent = db.get('updates/S27/' + who);
  return updateForm(db, me, who).then(function (p) {
    type(p);
    return p.click('btn-send').then(function () { return [p.text('up-status-line').split('.')[0], db.get('updateMarks/S27/' + who), JSON.stringify(db.get('updates/S27/' + who)) === JSON.stringify(sent)]; });
  });
}
function phone(p) { p.$('up-phone').value = '803 555 0199'; }
[
  ['only the phone changed: marked, and what was sent stays as it was', 'MB1', 'U5', phone, null, ['Sent', MARK, true]],
  ['only the major', 'MB1', 'U5', function (p) { p.$('up-major').value = 'Example Engineering'; }, null, ['Sent', MARK, true]],
  ['only the photo', 'MB1', 'U5', function (p) { p.$('up-photo-remove').fire('click'); }, null, ['Sent', MARK, true]],
  ['a pledge, who has no status to give', 'MB1', 'PL1', phone, null, ['Sent', MARK, true]],
  ['a pledge who had not sent one: this is it', 'MB1', 'PL1', phone, function (w) { delete w.updates.S27.PL1; }, ['Sent', MARK, false]],
  ['the marks for a status and the Brother List stay', 'MB1', 'U5', phone, function (w) { w.updateMarks = { S27: { U5: { enteredBy: 'ADM', enteredByName: 'Ada Admin', enteredAt: SENT, appliedAt: SENT, appliedBy: 'ADM', appliedByName: 'Ada Admin', appliedStatus: 'coop', brotherList: { sentAt: SENT, sentBy: 'ADM', fields: { major: 'x' } } } } }; },
    ['Sent', { enteredBy: 'MB1', enteredByName: 'Morgan Records', enteredAt: NOW, appliedAt: SENT, appliedBy: 'ADM', appliedByName: 'Ada Admin', appliedStatus: 'coop', brotherList: { sentAt: SENT, sentBy: 'ADM', fields: { major: 'x' } } }, true]],
  ['nothing changed: no mark', 'MB1', 'U5', function () {}, null, ['Nothing changed, so there was nothing to send', null, true]],
  ['nothing but a space: nothing is written, no mark', 'MB1', 'U5', function (p) { p.$('up-phone').value += ' '; }, null, ['Sent', null, true]],
  ['Alumni, who are asked for no update: no mark without one', 'MB1', 'U7', phone, function (w) { delete w.updates.S27.U7; }, ['Sent', null, true]],
  ['their own update: never a mark, an officer too', 'MB1', 'MB1', phone, null, ['Sent', null, true]],
  ['... nor when the answer changed', 'MB1', 'MB1', function (p) { p.$('up-early').checked = true; }, null, ['Sent', null, false]]
].forEach(function (c) { t(function () { return markAfter(c[1], c[2], c[3], c[4]).then(function (got) { eq('entered by: ' + c[0], got, c[5]); }); }); });

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
