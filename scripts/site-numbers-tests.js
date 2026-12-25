#!/usr/bin/env node
/**
 * The numbers on the public pages, end to end and offline: the real ops-core.js and ops-db.js over a stand-in database
 * (who recounts, when, what is saved, what happens when a read or the save is refused), then the real js/site-stats.js
 * with a stand-in page (typed values first, the saved totals over them, odd values ignored).
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/site-numbers-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var root = path.join(__dirname, '..'), pass = 0, fail = 0;
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function box(extra) {
  var b = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, Promise: Promise, Error: Error,
    isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
  Object.keys(extra || {}).forEach(function (k) { b[k] = extra[k]; });
  b.window = b;
  return vm.createContext(b);
}

// ── The portal side ──
function people(n) { var o = {}; for (var i = 1; i <= n; i++) o['u' + i] = { name: 'Test Person ' + i, status: 'active', rollNumber: String(500 + i) }; return o; }
function world(savedAt) {
  var dir = people(24), records = {};
  Object.keys(dir).forEach(function (u) { records[u] = { gpa: 3.5, phone: '803-555-0100', personalEmail: u + '@example.com' }; });
  return { site: savedAt ? { stats: { activeMembers: 20, updatedAt: savedAt } } : {}, directory: dir, memberRecords: records, settings: { currentTerm: 'S27' },
    familyTree: { members: { a: { roll: 524, name: 'Test Person' } } }, terms: { F26: { closedAt: 'x' }, S26: { closedAt: 'x' } },
    service: { F26: { u1: { a: { status: 'approved', hours: 300, eventName: 'Cleanup' } } }, S27: { u2: { a: { status: 'approved', hours: 4 } } } } };
}
function portal(data, denied) {
  var log = { reads: [], writes: [] };
  function refuse(p) { return (denied || []).some(function (d) { return p === d; }); }
  function ref(p) {
    return {
      child: function (c) { return ref(p + '/' + c); },
      once: function () {
        log.reads.push(p);
        if (refuse(p)) return Promise.reject(new Error('permission_denied at /' + p));
        var v = p.split('/').reduce(function (o, k) { return o && typeof o === 'object' ? o[k] : undefined; }, data);
        return Promise.resolve({ val: function () { return v === undefined ? null : JSON.parse(JSON.stringify(v)); } });
      },
      set: function (v) { if (refuse('write ' + p)) return Promise.reject(new Error('PERMISSION_DENIED')); log.writes.push([p, JSON.parse(JSON.stringify(v))]); return Promise.resolve(); }
    };
  }
  var b = box({ firebase: { database: function () { return { ref: ref }; } } });
  ['portal/js/ops-core.js', 'portal/js/ops-db.js'].forEach(function (f) { vm.runInContext(read(f), b, { filename: f }); });
  b.log = log;
  return b;
}
var EXEC = { uid: 'e1', role: 'brother', perms: { members: true, service: true } }, ADMIN = { uid: 'a1', role: 'admin' }, BROTHER = { uid: 'b1', role: 'brother', perms: {} };
var HOUR = 3600000, NOW = Date.now();
function ago(h) { return new Date(NOW - h * HOUR).toISOString(); }
function run(data, who, force, denied) {
  var p = portal(data, denied);
  return p.PortalOps.updateSiteNumbers(who, force).then(function (n) { return { n: n, log: p.log }; }, function (e) { return { err: e.message, log: p.log }; });
}

// ── The public side ──
var KEYS = ['activeMembers', 'brothersAllTime', 'serviceHoursSince2026', 'serviceHoursLatest', 'serviceHoursLatestTerm', 'averageGpa', 'studentsReached'];
function publicPage(answer, noStats) {
  var els = noStats ? [] : KEYS.map(function (k) { return { textContent: 'typed', getAttribute: function () { return k; } }; }), log = { urls: [], first: null };
  var b = box({ document: { readyState: 'complete', querySelectorAll: function () { return els; }, querySelector: function () { return els[0] || null; } } });
  b.fetch = function (url) { log.urls.push(url); log.first = els.map(function (e) { return e.textContent; }); return answer(); };
  vm.runInContext(read('js/site-stats.js'), b, { filename: 'site-stats.js' });
  return new Promise(function (r) { setTimeout(function () { r({ text: els.map(function (e) { return e.textContent; }), log: log }); }, 20); });
}
function json(v) { return function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve(v); } }); }; }

Promise.all([
  run(world(ago(30)), EXEC), run(world(ago(3)), EXEC), run(world(ago(3)), ADMIN, true), run(world(), ADMIN), run(world(ago(30)), BROTHER), run(world(ago(30)), null),
  run(world(ago(30)), EXEC, false, ['memberRecords']), run(world(ago(30)), EXEC, false, ['service/F26']), run(world(ago(30)), EXEC, true, ['write site/stats']),
  run(Object.assign(world(), { directory: people(5) }), ADMIN, true), run(world(), EXEC, false, ['site/stats/updatedAt'])
]).then(function (r) {
  var w = r[0].log.writes;
  eq('exec, last counted 30 hours ago: one save, to site/stats', w.map(function (x) { return x[0]; }), ['site/stats']);
  var saved = w[0][1], when = saved.updatedAt; delete saved.updatedAt;
  eq('the save is the totals: 24 actives, top roll 524, F26 and S27 hours on 911.5, F26 as the latest term', saved,
    { activeMembers: 24, brothersAllTime: 524, serviceHoursLatest: 300, serviceHoursLatestTerm: 'Fall 2026', serviceHoursSince2026: 1215, averageGpa: 3.5 });
  eq('the save is stamped now', Math.abs(Date.parse(when) - Date.now()) < 60000, true);
  eq('nothing private is in the save', /Test|555|example|Cleanup|u1/.test(JSON.stringify(w)), false);
  eq('Spring 2026 is not read (its hours are the typed 911.5)', r[0].log.reads.filter(function (p) { return p.indexOf('service/') === 0; }), ['service/F26', 'service/S27']);
  eq('counted 3 hours ago: one small read, no save', [r[1].n, r[1].log.reads, r[1].log.writes], [null, ['site/stats/updatedAt'], []]);
  eq('Update now counts again whatever the time', [r[2].log.writes.length, r[2].n.activeMembers], [1, 24]);
  eq('never counted: the first admin visit saves them', r[3].log.writes.length, 1);
  eq('a brother without the members capability: no read and no save', [r[4].n, r[4].log.reads, r[4].log.writes], [null, [], []]);
  eq('no profile: nothing happens', [r[5].n, r[5].log.reads], [null, []]);
  eq('a refused read of the member records saves nothing', [/permission_denied/.test(r[6].err), r[6].log.writes], [true, []]);
  eq('a refused read of the service hours saves nothing', [/permission_denied/.test(r[7].err), r[7].log.writes], [true, []]);
  eq('a refused save is reported', /PERMISSION_DENIED/.test(r[8].err), true);
  eq('5 actives: nothing is saved and the message says why', [r[9].err, r[9].log.writes], ['The counts look wrong, so nothing was changed.', []]);
  eq('before the rules are published the daily check stops at its first read', [r[10].log.reads, r[10].log.writes], [['site/stats/updatedAt'], []]);
  var typed;
  return publicPage(json({ activeMembers: 91, brothersAllTime: 536, serviceHoursSince2026: 2013, serviceHoursLatest: 1100, serviceHoursLatestTerm: 'Spring 2027', averageGpa: 4 })).then(function (p) {
    typed = p.log.first;
    eq('public page: the typed values show before the answer', typed, ['87', '520+', '2,000+', '1,134', 'Fall 2026', '3.8', '1,000+']);
    eq('public page: it asks for the totals only', p.log.urls, ['https://thetatauzd-2ab25-default-rtdb.firebaseio.com/site/stats.json']);
    eq('public page: the saved totals replace them; K-12 students stays typed', p.text, ['91', '530+', '2,000+', '1,100', 'Spring 2027', '4.0', '1,000+']);
    return publicPage(json(null));
  }).then(function (p) {
    eq('public page: nothing saved yet keeps the typed values', p.text, typed);
    return publicPage(json({ activeMembers: 0, brothersAllTime: '900', serviceHoursSince2026: null, serviceHoursLatest: 50, serviceHoursLatestTerm: '<b>x</b>', averageGpa: 12 }));
  }).then(function (p) {
    eq('public page: odd values keep the typed ones', p.text, typed);
    return publicPage(function () { return Promise.reject(new Error('offline')); });
  }).then(function (p) {
    eq('public page: offline keeps the typed values', p.text, typed);
    return publicPage(function () { return Promise.resolve({ ok: false }); });
  }).then(function (p) {
    eq('public page: a refused read keeps the typed values', p.text, typed);
    return publicPage(json(null), true);
  }).then(function (p) { eq('a page with no numbers asks for nothing', p.log.urls, []); });
}).then(function () {
  console.log('\n' + (fail ? fail + ' failed, ' : 'All ') + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (e) { console.error(e); process.exit(1); });
