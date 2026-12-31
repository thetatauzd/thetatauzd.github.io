#!/usr/bin/env node
/**
 * Download term backup (JSON) on the Demerits page (PortalOps.exportTermJson, exportJson in js/standards-board.js): the file
 * can be read without the database, and a part that could not be read is named in the file and to the officer, never saved as
 * empty without a word. The in-memory database refuses the reads that firebase-database.rules.json refuses. Real page and
 * scripts, invented names. Never touches the live database.
 * Usage: node scripts/term-backup-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs'), path = require('path');
var makeDb = require('./lib/memory-db.js'), Page = require('./lib/open-page.js'), pass = 0, fail = 0;
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; console.log('OK: ' + name); } else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
process.on('unhandledRejection', function (e) { process.exitCode = 1; fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

var RULES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'firebase-database.rules.json'), 'utf8')).rules;
function snap(v) { return { val: function () { return v === undefined ? null : v; }, exists: function () { return v !== undefined && v !== null; }, child: function (k) { return snap(v && typeof v === 'object' ? v[k] : null); } }; }
/** May uid read this path? A .read that is true anywhere on the way down is enough, as in Firebase. */
function mayRead(db, uid, at) {
  var rule = RULES, vars = {}, root = snap(db.get(''));
  return at.split('/').some(function (k) {
    var any = Object.keys(rule || {}).filter(function (x) { return x[0] === '$'; })[0];
    if (rule && !rule[k] && any) vars[any] = k;
    rule = rule && (rule[k] || rule[any]);
    if (!rule || rule['.read'] === undefined) return false;
    var names = Object.keys(vars);
    return new Function(['auth', 'root'].concat(names).join(), 'return ' + rule['.read']).apply(null, [{ uid: uid }, root].concat(names.map(function (n) { return vars[n]; }))) === true;
  });
}

function world() {
  function only(name, perm) { var p = {}; p[perm] = true; return { name: name, role: 'brother', status: 'active', perms: p }; }
  return { settings: { currentTerm: 'S27', policy: { service: { hours: 13 } }, history: { h1: { changedByName: 'Ada Admin' } } },
    terms: { S27: { label: 'Spring 2027', startDate: '2027-01-11' }, F26: { status: 'closed' } },
    users: { AD: { name: 'Ada Admin', role: 'admin', status: 'active', email: 'ada@example.com' }, ST: only('Stan Sample', 'standards'), SE: only('Sett Sample', 'settings') },
    directory: { AD: { name: 'Ada Admin', status: 'active', rollNumber: '1', positions: { regent: true }, sortOrder: 1, email: 'ada@example.com', phone: '555-0100' }, C: { name: 'Cole Example', status: 'coop' } },
    events: { S27: { chapter_1: { title: 'Chapter 1', type: 'chapter', date: '2027-01-17', recorded: true } }, F26: { old: { title: 'Old' } } },
    attendance: { S27: { chapter_1: { AD: { present: true }, C: { present: false } } } },
    excuses: { S27: { C: { x1: { reason: 'Invented reason', status: 'approved', eventId: 'chapter_1' } } } }, excuseFlags: { S27: { chapter_1: { C: 'approved' } } },
    adjustments: { S27: { C: { a1: { points: 2, reason: 'Invented', createdBy: 'AD', createdAt: '2027-01-20' } } } }, rollover: { S27: { C: { points: 1 } } },
    ledger: { S27: { C: { l1: { type: 'charge', amount: 250, item: 'Dues', createdBy: 'AD', createdAt: '2027-01-20' } } } },
    service: { S27: { C: { s1: { hours: 2, status: 'approved' } } } }, pdHours: { S27: { C: { p1: { hours: 1, status: 'approved' } } } }, changeLog: { S27: { g1: { type: 'event' } } } };
}
var NODES = ['events', 'attendance', 'excuses', 'excuseFlags', 'adjustments', 'rollover', 'standing', 'ledger', 'service', 'pdHours', 'changeLog'];

/** The page of this officer, the button pressed: { file, name, said (the alert), page, db }. broken(path): a read that fails although it is allowed. */
async function backup(uid, broken, w) {
  var db = makeDb(w || world()), out = { files: [], db: db, timers: [] }, on = false;
  db.fails = function (kind, at) { return kind === 'once' && (!mayRead(db, uid, at) || (on && !!broken && broken(at))); };
  out.page = await Page.open('standards-board', db, uid, { globals: { setTimeout: function (f, ms) { return out.timers.push({ f: f, ms: ms }); }, clearTimeout: function (n) { if (n) out.timers[n - 1] = null; } }, before: function (box) {
    var make = box.document.createElement;
    box.Blob = function (parts) { this.text = parts.join(''); };
    box.URL = { createObjectURL: function (b) { return b.text; } };
    box.document.createElement = function (t) { var el = make(t); el.click = function () { out.files.push([el.download, JSON.parse(el.href)]); }; return el; };
  } });
  on = true;
  out.press = async function (id) { out.files = []; out.page.alert = null; await out.page.click(id || 'btn-export-json'); out.name = (out.files[0] || [])[0]; out.file = (out.files[0] || [])[1]; out.said = out.page.alert; };
  await out.press();
  return out;
}

(async function () {
  var b, w = world();
  b = await backup('AD');
  eq('an admin gets the whole file, and no message', [b.files.length, b.name, 'notRead' in b.file, b.said], [1, 'chapter-ops-S27.json', false, null]);
  eq('every part of the semester is in it as stored', NODES.filter(function (n) { return JSON.stringify(b.file[n]) !== JSON.stringify(w[n] ? w[n].S27 : null); }), []);
  eq('nothing stored for a part (standing): null, and not said to be missing', b.file.standing, null);
  eq('the names behind the ids, and nothing else about anybody', [b.file.people, /example\.com|555-0100/.test(JSON.stringify(b.file))], [{ AD: { name: 'Ada Admin', rollNumber: '1', status: 'active' }, C: { name: 'Cole Example', rollNumber: '', status: 'coop' } }, false]);
  eq('the record of the semester', b.file.termRecord, w.terms.S27);
  eq('the numbers, event types and positions in force, without the history of every save', [b.file.settings.currentTerm, b.file.settings.policy.service.hours, b.file.settings.eventTypes.chapter.label, b.file.settings.positions.scribe.label, b.file.settings.statuses.coop.label, 'history' in b.file.settings], ['S27', 13, 'Chapter Meeting', 'Scribe', 'Co-op', false]);
  b.db.put('settings/policy/service/hours', 14); await b.press();
  eq('changed since the page was opened: the file has the new number', b.file.settings.policy.service.hours, 14);

  b = await backup('ST'); eq('only the standards capability: the rules let them read every part', ['notRead' in b.file, b.said, b.file.excuses], [false, null, w.excuses.S27]);

  b = await backup('SE');
  eq('only the settings capability: everything but the excuses, which the rules refuse. The file is there and says so', [b.files.length, b.file.notRead, b.file.excuses, b.file.ledger], [1, ['excuses'], null, w.ledger.S27]);
  eq('and the officer is told, and what to do', b.said, 'This backup is not complete. These parts could not be read and are missing from the file: excuse requests.\n\nReload this page and download it again. If the same parts are still missing, ask an admin to download it.');

  b = await backup('AD', function (at) { return at === 'ledger/S27' || at === 'directory' || at === 'terms/S27' || at === 'settings/policy'; });
  eq('reads that fail: each is named, null in the file, and the rest is saved', [b.files.length, b.file.notRead.slice().sort(), b.file.people, b.file.termRecord, b.file.settings, b.file.ledger, b.file.events], [1, ['ledger', 'people', 'settings', 'termRecord'], null, null, null, null, w.events.S27]);
  eq('in words, not in the names of the database', ['the names', 'the dates of the semester', 'the chapter settings', 'dues and payments'].filter(function (t) { return b.said.indexOf(t) === -1; }), []);
  b = await backup('AD', function () { return true; });
  eq('nothing could be read: every part has a name on the page', [b.file.notRead.length, /people|termRecord|excuseFlags|rollover|ledger|pdHours|changeLog/.test(b.said)], [NODES.length + 3, false]);

  // The semester before, once it is closed: nothing in it changes any more, so this is the copy to keep. Officer help ticks its step by the log line.
  function logged(db) { var l = db.get('changeLog/S27') || {}; return Object.keys(l).map(function (k) { return l[k]; }).filter(function (x) { return x.type === 'backup'; }).map(function (x) { return x.where; }); }
  w = world(); w.terms.F26 = { status: 'closed', label: 'Fall 2026', policy: { service: { hours: 12 } } }; b = await backup('ST', null, w);
  eq('the running semester: logged', logged(b.db), ['S27']);
  eq('a button with the name of the closed semester', [b.page.hidden('btn-export-last'), b.page.text('btn-export-last')], [false, 'Download the backup of Fall 2026']);
  await b.press('btn-export-last');
  eq('its file has that semester, with the numbers it was closed with', [b.name, b.file.term, b.file.events, b.file.termRecord.policy.service.hours, b.said], ['chapter-ops-F26.json', 'F26', w.events.F26, 12, null]);
  eq('and that is logged', logged(b.db), ['S27', 'F26']);
  b = await backup('SE', null, w); await b.press('btn-export-last');
  eq('an incomplete file is not logged as a backup', [b.file.notRead, logged(b.db)], [['excuses'], []]);
  w = world(); w.terms.F26 = { status: 'active' }; b = await backup('ST', null, w);
  eq('no such button while that semester is not closed', b.page.hidden('btn-export-last'), true);

  // A page that slept hears late what changed meanwhile (keepLive): nothing is read before the settings have been answered
  b = await backup('AD'); var order = [], ref = b.db.ref; b.db.ref = function (at) { var r = ref(at), once = r.once; r.once = function () { order.push(String(at)); return once.apply(r, arguments); }; return r; };
  b.db.stalled = function (kind, at) { return kind === 'once' && /^settings/.test(at); }; await b.press();
  eq('the settings are asked for before the rest', [order.length > 0, order.filter(function (at) { return !/^settings/.test(at); })], [true, []]); b.db.resume(); await Page.settle();
  eq('... then the rest, and the file is whole', [order.length > NODES.length, b.files.length, 'notRead' in b.files[0][1]], [true, 1, false]);

  // Without a connection a read waits for good: the button says so, a second press starts nothing, and the file still comes.
  function button(b) { return [b.page.text('btn-export-json'), !!b.page.$('btn-export-json').disabled]; }
  b = await backup('AD'); eq('done: the button is as before', button(b), ['Download term backup (JSON)', false]);
  b.db.stalled = function (kind) { return kind === 'once'; }; await b.press();
  eq('no answer yet: the button says what it is doing and is locked, and there is no file', [button(b), b.files.length], [['Getting the backup…', true], 0]);
  b.timers.filter(function (t) { return t && t.ms === 12000; }).forEach(function (t) { t.f(); }); await b.press();
  eq('still none after 12 seconds: it says what to check', [button(b), b.files.length, b.said], [['No answer yet. Check your connection.', true], 0, null]);
  b.db.resume(); await Page.settle();
  eq('the connection is back: one file, one line in the log, and the button is as before', [b.files.length, logged(b.db), button(b)], [1, ['S27', 'S27'], ['Download term backup (JSON)', false]]);

  // ── The photos of a semester (Semester Setup): the zip tool comes when Download zip is pressed ──
  w = world(); w.proof = { service: { S27: { C: { s1: { data: 'data:image/jpeg;base64,AAAA', createdAt: 1800000000000 } } } } };
  var zips = [], asked = [], here = false, saved = [];
  function Zip() { var files = []; zips.push(files); this.file = function (name, data) { files.push([name, data]); }; this.generateAsync = function () { return Promise.resolve('zip'); }; }
  b = await Page.open('semester', makeDb(w), 'AD', { auth: { loadTool: function (key) { asked.push(key); return here ? Promise.resolve(Zip) : Promise.reject(new Error('The zip tool could not be loaded.')); } }, before: function (box) {
    var make = box.document.createElement; box.URL = { createObjectURL: function (x) { return x; } };
    box.document.createElement = function (t) { var el = make(t); if (t === 'a') el.click = function () { saved.push([el.download, el.href]); }; return el; };
  } });
  var zip = function () { return b.all('#ph-list .ph-zip').filter(function (x) { return x.getAttribute('data-t') === 'S27'; })[0]; };
  eq('Semester Setup opens without the zip tool', [asked, !!zip()], [[], true]);
  await b.click(zip()); eq('Download zip asks for it; it does not come: said, no file, and the button can be pressed again', [asked, b.text('ph-status'), saved, zip().disabled], [['jszip'], 'The zip tool could not be loaded.', [], false]);
  here = true; await b.click(zip()); eq('the next press: the zip with the photo under the name of who sent it', [zips.length, zips[0].map(function (f) { return [f[0].split('/').slice(0, 2).join('/'), f[1]]; }), saved], [1, [['service/cole_example', 'AAAA']], [['theta-tau-photos-S27.zip', 'zip']]]);

  console.log(fail ? fail + ' FAILED, ' + pass + ' passed.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})();
