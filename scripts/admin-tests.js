#!/usr/bin/env node
/**
 * Runs the real portal/js/admin.js (User Management) render against a tiny fake DOM and a fake users listener.
 * Any Google account can write its own pending record, and the rules do not check that the name is text, so the
 * page must still list everyone when a pending name is a number, true or an object: one bad record must not stop
 * every admin from approving, editing or deleting anyone. Delete removes the account with his private member record,
 * profile and photo in one update (OpsCore.accountDeleteWrites), and its confirm says what goes and what stays. After that
 * the regent@ script is asked to remove the resume file, for every member; the delete never waits for the script.
 * Each brother's pledge class shows under his name, read from the Family Tree with the Family Tree card's match.
 * The second half opens the real page (lib/open-page.js) after a semester switch and asks who pledged when: a pledge made
 * Active, a sign-up approved, "Pledged in" set afterwards, each followed into the semester after; and the last admin stays.
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/admin-tests.js
 */
'use strict';
process.env.TZ = 'America/New_York';
var fs = require('fs');
var path = require('path');
var vm = require('vm');
var OP = require('./lib/open-page.js'), makeDb = require('./lib/memory-db.js');

var root = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

/**
 * Loads admin.js on a fresh fake page and resolves with render(users) for that page. render.deleteButton(uid, name)
 * hands back the Delete button's click handler the page attached for that uid; render.log holds the confirm texts and
 * the multi-path updates the page sent (opts.confirm: the answer to every confirm, default yes). opts.tree is what the
 * familyTree/members read gives (default nothing); opts.treeFail makes that read fail. opts.deleteFails refuses the
 * delete; opts.script() is what the regent@ script answers (default { removed: 1 }). log.order is what happened, in order. render.rows(name) gives the HTML
 * of the member rows that hold that text; render.search(q) types q into the search box.
 */
function page(opts) {
  opts = opts || {};
  var els = {}, log = { confirms: [], updates: [], alerts: [], order: [] }, buttons = {};
  // A fake element: enough for admin.js to fill tables and keep the Show select's options (the "Show: Other"
  // option is added or removed by value, ahead of the "positions" option).
  function node(props) {
    var n = { innerHTML: '', textContent: '', value: '', className: '', style: {}, children: [],
      classList: { add: function () {}, remove: function () {}, toggle: function () {} },
      setAttribute: function () {}, addEventListener: function () {},
      appendChild: function (c) { this.children.push(c); return c; },
      insertBefore: function (c, ref) { var i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; },
      removeChild: function (c) { var i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
      querySelector: function (sel) {
        var m = /^option\[value="([^"]*)"\]$/.exec(sel);
        if (!m) return null;
        for (var i = 0; i < this.children.length; i++) if (this.children[i].value === m[1]) return this.children[i];
        return null;
      } };
    Object.keys(props || {}).forEach(function (k) { n[k] = props[k]; });
    return n;
  }
  function el(id) {
    if (els[id]) return els[id];
    els[id] = node({ id: id });
    // The Show select as admin.html has it: everyone, the four groups, then officers and chairs.
    if (id === 'member-filter') ['', 'active', 'coop', 'pnm', 'alumni', 'positions'].forEach(function (v) { els[id].appendChild(node({ value: v })); });
    return els[id];
  }
  var listener = null;
  var sandbox = {
    console: console, Promise: Promise, Object: Object, JSON: JSON, Math: Math, Date: Date, String: String, Number: Number,
    Array: Array, RegExp: RegExp, isNaN: isNaN, isFinite: isFinite, parseInt: parseInt, parseFloat: parseFloat,
    document: {
      readyState: 'complete', addEventListener: function () {},
      getElementById: el, querySelector: function () { return null; },
      // The Delete buttons the rows hold, one per uid in the last render (the fake DOM does not parse the rows' HTML).
      querySelectorAll: function (sel) {
        if (sel !== '.btn-delete-user') return [];
        return Object.keys(buttons).map(function (uid) {
          var b = buttons[uid];
          return { getAttribute: function (a) { return a === 'data-uid' ? uid : (a === 'data-name' ? b.name : null); },
            addEventListener: function (ev, fn) { if (ev === 'click') b.click = fn; } };
        });
      },
      createElement: function () { return node(); }
    },
    confirm: function (m) { log.confirms.push(m); return opts.confirm !== false; },
    alert: function (m) { log.alerts.push(m); },
    firebase: { database: function () { return { ref: function (at) {
      if (at === 'familyTree/members') return { once: function () {
        return opts.treeFail ? Promise.reject(new Error('PERMISSION_DENIED')) : Promise.resolve({ val: function () { return opts.tree || null; } });
      } };
      if (/^pledges\//.test(at) || at === 'pledgeClasses') return { once: function () {
        if (at === opts.noRead) return Promise.reject(new Error('PERMISSION_DENIED: Permission denied'));
        return Promise.resolve({ val: function () { return at === 'pledgeClasses' ? opts.classes || null : at === 'pledges/B2/classId' && opts.classId || null; } });
      } };
      if (/^ledger\/F26\//.test(at)) return { once: function () { return Promise.resolve({ val: function () { return null; } }); } };
      return { on: function (ev, cb) { listener = cb; }, update: function (u) {
        log.order.push('delete');
        if (opts.deleteFails) return Promise.reject(new Error('PERMISSION_DENIED: Permission denied'));
        log.updates.push(JSON.parse(JSON.stringify(u))); return Promise.resolve();
      } };
    } }; } }
  };
  sandbox.window = sandbox;
  var context = vm.createContext(sandbox);
  vm.runInContext(read('portal/js/ops-core.js'), context, { filename: 'portal/js/ops-core.js' });
  vm.runInContext(read('portal/js/family-tree-core.js'), context, { filename: 'portal/js/family-tree-core.js' });
  var settings = sandbox.OpsCore.withDefaults({});
  sandbox.PortalAuth = { requireAdmin: function () { return Promise.resolve({ uid: 'ADMIN', name: 'Test Admin', role: 'admin' }); }, initNav: function () {},
    ROW_MORE: '<button type="button" class="btn-text row-more" aria-expanded="false">Edit</button>', openRows: function (tbody, list) { return list || []; } };
  sandbox.PortalOps = { loadSettings: function () { return Promise.resolve(settings); },
    currentTerm: function () { return 'F26'; }, requireSameTerm: function () { return Promise.resolve(); }, termSettings: function (s) { return s; } };
  sandbox.RegentMail = { removeResume: function (uid) { log.order.push('script ' + uid); return opts.script ? opts.script() : Promise.resolve({ ok: true, removed: 1 }); } };
  vm.runInContext(read('portal/js/admin.js'), context, { filename: 'portal/js/admin.js' });
  return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
    if (!listener) throw new Error('admin.js did not listen to users');
    function render(users) {
      ['count-pending', 'count-members', 'tbody-pending', 'tbody-members'].forEach(function (id) { delete els[id]; });
      buttons = {};
      Object.keys(users || {}).forEach(function (uid) { buttons[uid] = { name: (users[uid] && users[uid].name) || uid, click: null }; });
      try { listener({ val: function () { return users; } }); }
      catch (e) { return 'threw: ' + e.message; }
      // Member rows only: the section heads ("Active 3") are rows too, with the class group-row.
      return { pending: el('count-pending').textContent, members: el('count-members').textContent,
        pendingRows: el('tbody-pending').children.length,
        memberRows: el('tbody-members').children.filter(function (tr) { return tr.className !== 'group-row'; }).length,
        show: el('member-filter').children.map(function (o) { return o.value; }).join(',') };
    }
    render.deleteButton = function (uid) { return buttons[uid] && buttons[uid].click; };
    render.rows = function (text) {
      return el('tbody-members').children.filter(function (tr) { return tr.className !== 'group-row' && tr.innerHTML.indexOf(text) !== -1; })
        .map(function (tr) { return tr.innerHTML; });
    };
    render.search = function (q) { el('member-search').value = q; };
    render.pendingHtml = function () { return el('tbody-pending').children.map(function (tr) { return tr.innerHTML; }).join('\n'); };
    render.log = log;
    return render;
  });
}

// ── The real page, after Spring 2027 was started ──

function person(name, status, more) { return Object.assign({ name: name, role: status === 'pnm' ? 'pnm' : 'brother', status: status, email: 'x@example.com' }, more || {}); }
/** F26 is closed with its list of pledges, S27 runs. Everyone here got into the wrong place in another way. */
function switched() {
  var w = { settings: { currentTerm: 'S27' }, terms: { F26: { label: 'Fall 2026', status: 'closed', closedAt: '2027-01-08T17:00:00.000Z', pnmSaved: true, pnm: { NOW: true, LATE: true } }, S27: { label: 'Spring 2027', status: 'active' } },
    users: { ADM: person('Test Admin', 'active', { role: 'admin', perms: { admin: true } }), NOW: person('Nico Now', 'pnm'), LATE: person('Lana Late', 'pnm'), CAR: person('Cory Carried', 'active'), HALF: person('Hal Half', 'active'),
      WRONG: person('Wren Wrong', 'active', { pledgedIn: 'S27' }), COOP: person('Coby Coop', 'coop', { pledgedIn: 'S27' }), ALUM: person('Alma Alum', 'alumnus', { pledgedIn: 'S27' }), OLD: person('Ollie Older', 'active', { pledgedIn: 'S26' }),
      SBRO: { name: 'Sage Signup', email: 's@example.com', role: 'pending', status: 'pending', requestedStatus: 'active', rollNumber: '911' }, SPLG: { name: 'Piper Pledge', email: 'p@example.com', role: 'pending', requestedStatus: 'pnm' },
      SALU: { name: 'Uma Alumna', email: 'u@example.com', role: 'pending', requestedStatus: 'alumnus' } },
    rollover: { S27: { CAR: { points: 18, from: 'F26', note: 'Service' }, HALF: { points: 4.5, from: 'F26', note: 'Service' } } } };
  w.directory = {};
  Object.keys(w.users).forEach(function (uid) { var u = w.users[uid]; if (u.role !== 'pending') { w.directory[uid] = { name: u.name, status: u.status }; if (u.pledgedIn) w.directory[uid].pledgedIn = u.pledgedIn; } });
  return w;
}
/** The regent@ script is pretended: asks collects the accounts whose resume file it was asked to remove. */
function openAdmin(db, uid, now, asks) {
  return OP.open('admin', db, uid || 'ADM', { now: now || '2027-01-20T15:00:00Z', instead: { 'regent-mail': { RegentMail: { removeResume: function (who) { if (asks) asks.push(who); return Promise.resolve({ removed: 0 }); } } } }, auth: { requireAdmin: function () { return Promise.resolve(Object.assign({ uid: uid || 'ADM' }, db.get('users/' + (uid || 'ADM')))); } } });
}
function one(pg, cls, uid) { return pg.all('.' + cls).filter(function (e) { return e.getAttribute('data-uid') === uid; })[0]; }
function options(el) { return el.querySelectorAll('option').map(function (o) { return o.getAttribute('value') + ' = ' + o.textContent; }); }
function choose(pg, cls, uid, v) { var el = one(pg, cls, uid); el.value = v; el.fire('change'); return OP.settle().then(function () { return el; }); }
/** In S27 and F27: [on pledge rules, pays brother dues, owes PD hours, demerits a semester with no hours at all carries on], by what the directory says now. */
function after(db, uid, core) {
  var d = db.get('directory/' + uid);
  return ['S27', 'F27'].map(function (t) { var p = core.pledgeRules(d, t); return [p, core.paysDues(d, t), core.owesPd(d, t), core.computeDemerits(uid, {}, null, { pnm: p, term: t }).shortfallNext > 0]; });
}
/** The total they have in S27, and whether their Fall 2026 page asks for the pledge hours. */
function standing(db, uid, core) { return [core.computeDemerits(uid, { rollover: db.get('rollover/S27/' + uid) }, null, { term: 'S27' }).total, core.pnmInTerm(db.get('terms/F26'), uid, 'active')]; }
var BROTHER = [[false, true, true, true], [false, true, true, true]], NEW_IN_S27 = [[true, false, false, false], [false, true, true, true]];
var ON_CALL = '\nOn roll call, votes. Takes effect at the next roll call.\n', RULES = 'They are on brother rules this semester: brother dues, the full service hours and PD hours.';
var PLEDGE = 'This semester they have the pledge service hours, no brother dues and no PD hours. They start Fall 2027 at 0 demerits.', DUES = '\nIf the dues of Spring 2027 have been charged already, charge theirs on the Treasurer page, under Charge people you pick. If not, Charge dues to all active includes them.', LISTED = '\nFall 2026 then counts them as a pledge.';

async function whoPledgedWhen() {
  var db = makeDb(switched()), pg = await openAdmin(db), box = { console: console }, core, el;
  box.window = box; vm.runInNewContext(read('portal/js/ops-core.js'), box); core = box.OpsCore;
  function field(uid) { return [db.get('users/' + uid + '/status'), db.get('users/' + uid + '/pledgedIn'), db.get('directory/' + uid + '/pledgedIn')]; }

  // A pledge: never just "Active".
  eq('status list of a pledge: two entries in place of Active, with the names of this semester and the last', options(one(pg, 'status-select', 'NOW')).slice(0, 3),
    ['active:S27 = Active, pledged Spring 2027', 'active:F26 = Active, pledged Fall 2026 (initiated late)', 'coop = Co-op']);
  eq('status list of anybody else has the plain Active', options(one(pg, 'status-select', 'CAR'))[0], 'active = Active');
  await choose(pg, 'status-select', 'NOW', 'active:S27');
  eq('pledge made Active this semester: the question says what it means, and that the last semester has them as a pledge already', pg.asked,
    ['Change Nico Now to Active, pledged Spring 2027?' + ON_CALL + PLEDGE + '\nThey were a pledge in Fall 2026 already. If they pledged then, press Cancel and choose Fall 2026.']);
  eq('... stored with this semester; no dues, no PD and nothing carried out of S27, a plain brother in F27', [field('NOW'), after(db, 'NOW', core)], [['active', 'S27', 'S27'], NEW_IN_S27]);
  await choose(pg, 'status-select', 'LATE', 'active:F26');
  eq('pledge initiated late: the question says brother rules now, and to charge the dues', pg.asked[1], 'Change Lana Late to Active, pledged Fall 2026 (initiated late)?' + ON_CALL + RULES + DUES);
  eq('... stored with the last semester; a plain brother in S27 and F27, at 0, still a pledge in Fall 2026', [field('LATE'), after(db, 'LATE', core), standing(db, 'LATE', core), db.get('rollover/S27/LATE')], [['active', 'F26', 'F26'], BROTHER, [0, true], null]);
  eq('... with one history row, pledge to Active', Object.values(db.get('statusHistory/LATE')).map(function (r) { return [r.from, r.to]; }), [['pnm', 'active']]);

  eq('... and the next Start saves only who pledged in S27 as a pledge of S27', Object.keys(core.closingWrites({ old: 'S27', id: 'F27', now: '2027-08-20T15:00:00.000Z', directory: db.get('directory') })['terms/S27/pnm']).sort(), ['ALUM', 'COOP', 'NOW', 'WRONG']);

  // Said no: nothing is saved and the list goes back.
  db = makeDb(switched()); pg = await openAdmin(db); pg.answer = function () { return false; };
  el = await choose(pg, 'status-select', 'LATE', 'active:F26'); var el2 = await choose(pg, 'pledged-select', 'CAR', 'F26');
  eq('said no: nothing is saved and both lists go back to what is stored', [el.value, field('LATE')[0], el2.value, db.get('users/CAR/pledgedIn'), db.get('rollover/S27/CAR/points')], ['pnm', 'pnm', '', null, 18]);

  // "Pledged in", after the switch.
  pg = await openAdmin(db);
  eq('Pledged in: none, this semester and the last one, by name; an older one that is stored still shows', [options(one(pg, 'pledged-select', 'CAR')), options(one(pg, 'pledged-select', 'OLD')).slice(3), one(pg, 'pledged-select', 'OLD').value],
    [[' = none', 'S27 = Spring 2027', 'F26 = Fall 2026'], ['S26 = Spring 2026'], 'S26']);
  await choose(pg, 'pledged-select', 'CAR', 'F26');
  eq('carried 18 in, now marked: the question says so and that it is set to 0', pg.asked, ['Save that Cory Carried pledged in Fall 2026?\n' + RULES + '\nThey carried 18 demerits into Spring 2027. That is set to 0.' + LISTED]);
  eq('... they are at 0 with the reason on the roll-over, a pledge in Fall 2026, a plain brother in S27 and F27', [field('CAR'), standing(db, 'CAR', core), db.get('rollover/S27/CAR/note'), db.get('rollover/S27/CAR/updatedBy'), after(db, 'CAR', core)],
    [['active', 'F26', 'F26'], [0, true], 'Set to 0: pledged in Fall 2026 (was 18)', 'ADM', BROTHER]);
  eq('... and the change log has the roll-over', Object.values(db.get('changeLog/S27')).map(function (l) { return [l.type, l.where, l.detail]; }), [['rollover', 'CAR', 'Roll-over for Cory Carried changed 18 → 0: pledged in Fall 2026']]);
  db.put('adjustments/S27/HALF/a1', { points: -4.5, reason: 'Pledged in the fall', createdBy: 'ADM', createdAt: '2027-01-15T15:00:00.000Z' });
  await choose(pg, 'pledged-select', 'HALF', 'F26');
  eq('the same with half demerits; an adjustment that may have been for the same ones is pointed at',
    [/They carried 4\.5 demerits into Spring 2027\. That is set to 0\.\nThey also have adjustments of -4\.5 this semester\. Check their total on the Demerits page afterwards\./.test(pg.asked[1]), standing(db, 'HALF', core), after(db, 'HALF', core)], [true, [0, true], BROTHER]);
  await choose(pg, 'pledged-select', 'WRONG', 'F26');
  eq('marked with this semester by mistake, moved to the last one: brother rules now, charge the dues', [pg.asked[2], field('WRONG'), standing(db, 'WRONG', core), after(db, 'WRONG', core)],
    ['Save that Wren Wrong pledged in Fall 2026?\n' + RULES + DUES + LISTED, ['active', 'F26', 'F26'], [0, true], BROTHER]);
  await choose(pg, 'pledged-select', 'COOP', 'F26'); await choose(pg, 'pledged-select', 'ALUM', 'F26');
  eq('Co-op and Alumni with a pledge semester: they owe nothing now, and no dues are asked for', pg.asked.slice(3),
    ['Save that Coby Coop pledged in Fall 2026?\nThey owe no dues or hours while they are Co-op.' + LISTED, 'Save that Alma Alum pledged in Fall 2026?\nThey owe no dues or hours while they are Alumni.' + LISTED]);
  eq('... and in F27 nothing asks them for dues, PD hours or pledge hours either', ['COOP', 'ALUM'].map(function (u) { return after(db, u, core).map(function (x) { return x.slice(0, 3); }); }), [[[false, false, false], [false, false, false]], [[false, false, false], [false, false, false]]]);
  eq('the closed semester keeps everything else it had', [db.get('terms/F26/status'), db.get('terms/F26/pnmSaved'), Object.keys(db.get('terms/F26/pnm')).sort()], ['closed', true, ['ALUM', 'CAR', 'COOP', 'HALF', 'LATE', 'NOW', 'WRONG']]);
  // Marked by mistake, and taken away again: the closed semester must not go on counting them as a pledge.
  pg = await openAdmin(db); await choose(pg, 'pledged-select', 'CAR', '');
  eq('taken away again: off the list of Fall 2026, and said plainly that the roll-over stays 0 and what it was', [pg.asked, field('CAR'), db.get('rollover/S27/CAR/points'), Object.keys(db.get('terms/F26/pnm')).sort()],
    [['Take the pledge semester away from Cory Carried?\n' + RULES + '\nFall 2026 then no longer counts them as a pledge.\nTheir roll-over was set to 0 for it (it was 18) and stays 0. Change it on the Demerits page.'], ['active', null, null], 0, ['ALUM', 'COOP', 'HALF', 'LATE', 'NOW', 'WRONG']]);
  await choose(pg, 'pledged-select', 'WRONG', '');
  eq('... the same for somebody who carried nothing: not a word about a roll-over', [pg.asked[1], db.get('terms/F26/pnm/WRONG'), db.get('rollover/S27/WRONG')], ['Take the pledge semester away from Wren Wrong?\n' + RULES + '\nFall 2026 then no longer counts them as a pledge.', null, null]);
  await choose(pg, 'pledged-select', 'HALF', 'S27');
  eq('... moved on to this semester: Fall 2026 keeps them, since they may have been a pledge in both, and the roll-over is named', [/no longer counts/.test(pg.asked[2]), /They were a pledge in Fall 2026 already\./.test(pg.asked[2]), /it was 4\.5\) and stays 0/.test(pg.asked[2]), db.get('terms/F26/pnm/HALF'), field('HALF')], [false, true, true, true, ['active', 'S27', 'S27']]);
  await choose(pg, 'pledged-select', 'OLD', '');
  eq('... an older semester taken away: nothing about Fall 2026', [pg.asked[3], db.get('terms/F26/pnm/LATE')], ['Take the pledge semester away from Ollie Older?\n' + RULES, true]);

  // The wrong answer, noticed when he is away already: he can still be put right without touching his status.
  db = makeDb(switched()); db.put('users/CAR/status', 'coop'); db.put('users/HALF/status', 'alumnus'); pg = await openAdmin(db);
  eq('Pledged in: a Co-op brother has the box, an alumnus without a pledge semester does not', [!!one(pg, 'pledged-select', 'CAR'), !!one(pg, 'pledged-select', 'HALF')], [true, false]);
  await choose(pg, 'pledged-select', 'CAR', 'F26');
  eq('... the question fits, he starts at 0, and he stays Co-op', [pg.asked, field('CAR'), standing(db, 'CAR', core), db.get('statusHistory/CAR')],
    [['Save that Cory Carried pledged in Fall 2026?\nThey owe no dues or hours while they are Co-op.\nThey carried 18 demerits into Spring 2027. That is set to 0.' + LISTED], ['coop', 'F26', 'F26'], [0, true], null]);

  // Co-op or Abroad: a pledge initiated and gone at once must not come back as an old brother who owes all hours.
  db = makeDb(switched()); pg = await openAdmin(db); await choose(pg, 'status-select', 'NOW', 'coop');
  eq('a pledge made Co-op: the question says which semester is saved', pg.asked, ['Change Nico Now to Co-op?\nNOT on roll call, no dues, cannot vote. Takes effect at the next roll call.\nThey are saved as pledged in Spring 2027. If they pledged before that, change Pledged in afterwards.']);
  pg = await openAdmin(db); await choose(pg, 'status-select', 'NOW', 'active');
  eq('... and Active again in the same semester: still a new brother, so nothing is carried out of it and no dues are asked for', [field('NOW'), after(db, 'NOW', core), /dues/.test(pg.asked[0].split('\n')[2] || '')], [['active', 'S27', 'S27'], NEW_IN_S27, false]);
  db = makeDb(switched()); db.put('users/OLD/status', 'coop'); pg = await openAdmin(db); await choose(pg, 'status-select', 'OLD', 'active');
  eq('back from Co-op in the middle of a semester: Charge dues left them out, so it is said', pg.asked, ['Change Ollie Older to Active?\nOn roll call, charged dues, votes. Takes effect at the next roll call.\nIf the dues of Spring 2027 have been charged already and they owe them, charge theirs on the Treasurer page, under Charge people you pick. If not, Charge dues to all active includes them.']);
  pg = await openAdmin(db); await choose(pg, 'status-select', 'OLD', 'coop'); eq('... who goes away: nothing about dues to charge', /Treasurer/.test(pg.asked[0]), false);

  // The day a status counts from is the day on the calendar here, also late in the evening.
  db = makeDb(switched()); pg = await openAdmin(db, null, '2027-01-21T01:30:00Z'); await choose(pg, 'status-select', 'OLD', 'coop');
  eq('a status changed at 8:30 in the evening counts from that day, not from the next', [Object.values(db.get('statusHistory/OLD'))[0].effective, db.get('users/OLD/inactiveSince')], ['2027-01-20', '2027-01-20']);

  // Approving a sign-up.
  db = makeDb(switched()); pg = await openAdmin(db);
  eq('Approve as: every answer, by name, and nothing chosen for somebody who asks to be a brother', [options(one(pg, 'approve-as', 'SBRO')), one(pg, 'approve-as', 'SBRO').value],
    [[' = Choose…', 'active = Brother, pledged before Spring 2027', 'active:S27 = New brother, pledged Spring 2027', 'active:F26 = New brother, pledged Fall 2026 (initiated late)', 'pnm = Pledge', 'alumnus = Alumnus'], '']);
  eq('... who asked for Pledge or Alumnus starts on that, and what they asked for shows', [one(pg, 'approve-as', 'SPLG').value, one(pg, 'approve-as', 'SALU').value, pg.all('.asked-for').map(function (e) { return e.textContent; }).sort()],
    ['pnm', 'alumnus', ['Asked for: Active brother', 'Asked for: Alumnus', 'Asked for: Pledge (PNM)']]);
  await pg.click(one(pg, 'btn-approve', 'SBRO'));
  eq('Approve without an answer: says to choose first and saves nothing', [pg.alert, db.get('users/SBRO/status'), db.get('directory/SBRO'), one(pg, 'btn-approve', 'SBRO').disabled], ['Choose an answer for Sage Signup under Approve as first.', 'pending', null, false]);
  async function approve(v) { db = makeDb(switched()); pg = await openAdmin(db); await choose(pg, 'approve-as', 'SBRO', v); await pg.click(one(pg, 'btn-approve', 'SBRO')); return [pg.asked.length].concat(field('SBRO')); }
  eq('approved as a brother from before: no pledge semester, Fall 2026 unchanged', [await approve('active'), after(db, 'SBRO', core), standing(db, 'SBRO', core)], [[0, 'active', null, null], BROTHER, [0, false]]);
  eq('approved as new this semester: pledge rules in S27, a plain brother in F27', [await approve('active:S27'), after(db, 'SBRO', core)], [[0, 'active', 'S27', 'S27'], NEW_IN_S27]);
  eq('approved after the switch, pledged last semester: a plain brother from now on, a pledge in Fall 2026', [await approve('active:F26'), after(db, 'SBRO', core), standing(db, 'SBRO', core)], [[0, 'active', 'F26', 'F26'], BROTHER, [0, true]]);
  eq('approved as Pledge or Alumnus: no pledge semester', [await approve('pnm'), await approve('alumnus')], [[0, 'pnm', null, null], [0, 'alumnus', null, null]]);
  db = makeDb(switched()); db.put('rollover/S27/SBRO', { points: 1, from: 'F26' }); pg = await openAdmin(db); await choose(pg, 'approve-as', 'SBRO', 'active:F26'); await pg.click(one(pg, 'btn-approve', 'SBRO'));
  eq('a deleted account that signs up again still has a roll-over: asked, then 0', [pg.asked, standing(db, 'SBRO', core)], [['Approve Sage Signup?\nThey carried 1 demerit into Spring 2027. That is set to 0.' + LISTED], [0, true]]);
  db.put('users/SBRO', switched().users.SBRO); db.put('rollover/S27/SBRO/points', 1); pg = await openAdmin(db); pg.answer = function () { return false; }; await choose(pg, 'approve-as', 'SBRO', 'active:F26'); await pg.click(one(pg, 'btn-approve', 'SBRO'));
  eq('... said no: not approved, and Approve can be pressed again', [db.get('users/SBRO/status'), one(pg, 'btn-approve', 'SBRO').disabled], ['pending', false]);
  db = makeDb(switched()); pg = await openAdmin(db); await choose(pg, 'approve-as', 'SBRO', 'active'); db.fails = function (kind) { return kind !== 'once'; }; await pg.click(one(pg, 'btn-approve', 'SBRO'));
  eq('an approval the database refuses: said, and Approve can be pressed again', [/PERMISSION_DENIED/.test(pg.alert), db.get('users/SBRO/status'), one(pg, 'btn-approve', 'SBRO').disabled], [true, 'pending', false]);
  // Any save redraws the list: an answer picked for one sign-up must not go back while another is approved.
  db = makeDb(switched()); var hear = null, plain = db.ref; db.ref = function (p) { var r = plain(p); if (p === 'users') { var on = r.on; r.on = function (t, f) { hear = f; return on(t, f); }; } return r; };
  pg = await openAdmin(db); await choose(pg, 'approve-as', 'SBRO', 'active:F26'); hear({ val: function () { return db.get('users'); } });
  eq('Approve as: the answer picked stays when the list is redrawn', one(pg, 'approve-as', 'SBRO').value, 'active:F26');

  // Never half a save, never from a page of the semester before.
  db = makeDb(switched()); pg = await openAdmin(db); db.fails = function (kind, p) { return kind === 'once' && p.indexOf('rollover/') === 0; };
  el = await choose(pg, 'pledged-select', 'CAR', 'F26');
  eq('the roll-over cannot be read: nothing is asked or saved', [pg.asked.length, /PERMISSION_DENIED/.test(pg.alert), el.value, db.get('users/CAR/pledgedIn')], [0, true, '', null]);
  db = makeDb(switched()); pg = await openAdmin(db); db.put('settings/currentTerm', 'F27');
  el = await choose(pg, 'status-select', 'LATE', 'active:F26'); var said = pg.alert; await choose(pg, 'approve-as', 'SBRO', 'active:S27'); await pg.click(one(pg, 'btn-approve', 'SBRO'));
  eq('a page left open over a switch names the wrong semesters: refused, nothing saved', [said, el.value, field('LATE')[0], pg.alert === said, db.get('users/SBRO/status')], ['Fall 2027 has started. Reload this page, then send it again.', 'pnm', 'pnm', true, 'pending']);

  // The question can stay open as long as the page: the semester is asked for again once it is answered.
  db = makeDb(switched()); pg = await openAdmin(db); pg.answer = function () { db.put('settings/currentTerm', 'F27'); return true; };
  el = await choose(pg, 'pledged-select', 'CAR', 'F26');
  eq('the next semester starts while the question is open: refused, nothing saved', [pg.asked.length, pg.alert, el.value, db.get('users/CAR/pledgedIn'), db.get('rollover/S27/CAR/points'), db.get('terms/F26/pnm/CAR')], [1, 'Fall 2027 has started. Reload this page, then send it again.', '', null, 18, null]);

  // Before the switch: S26 was never on the site, so F26 numbers and the list of semesters stay as they are.
  var w = switched(); w.settings.currentTerm = 'F26'; w.terms = { F26: { label: 'F26', status: 'active' } }; w.rollover = { F26: { CAR: { points: 7, from: 'S26' } } }; db = makeDb(w); pg = await openAdmin(db);
  await choose(pg, 'pledged-select', 'CAR', 'S26');
  eq('the last semester is not on the site: only Pledged in is saved, the roll-over and the semesters stay', [db.get('users/CAR/pledgedIn'), db.get('rollover/F26/CAR/points'), Object.keys(db.get('terms')), /set to 0/.test(pg.asked[0])], ['S26', 7, ['F26'], false]);
}

async function lastAdmin() {
  var NO = 'That would leave the portal without an admin, so nothing was changed. Make another person an admin first.';
  function world(two) {
    var w = { settings: { currentTerm: 'S27' }, terms: { S27: { status: 'active' } }, directory: {}, users: { REG: person('Taylor Brooks', 'active', { role: 'admin', adminVia: 'position', positions: { regent: true }, perms: { admin: true } }), BRO: person('Milo Brandt', 'active') } };
    if (two) w.users.TWO = person('Ezra Pike', 'active', { role: 'admin', perms: { admin: true } });
    return makeDb(w);
  }
  async function run(two) {
    var asks = [], db = world(two), pg = await openAdmin(db, 'REG'), out = [], edit;
    await choose(pg, 'status-select', 'REG', 'alumnus'); out.push(pg.alert || null, db.get('users/REG/status'), one(pg, 'status-select', 'REG').value);
    db = world(two); pg = await openAdmin(db, 'REG', null, asks); await pg.click(one(pg, 'btn-delete-user', 'REG')); out.push(pg.alert || null, pg.asked.length, !!db.get('users/REG'), asks.join());
    db = world(two); pg = await openAdmin(db, 'REG'); edit = one(pg, 'pos-edit', 'REG'); edit.getBoundingClientRect = function () { return { bottom: 0, left: 0 }; };
    edit.fire('click', { stopPropagation: function () {} }); await OP.settle();
    pg.all('.pos-panel input').forEach(function (i) { i.checked = false; }); await pg.click('pos-save'); out.push(pg.alert || null, db.get('users/REG/role'));
    return out;
  }
  eq('the only admin: made Alumni, deleted, position taken away: each refused, nothing changes, the list goes back', await run(false), [NO, 'active', 'active', NO, 0, true, '', NO, 'admin']);
  eq('with a second admin all three work as before, and the resume file goes with the account', await run(true), [null, 'alumnus', 'alumnus', null, 1, false, 'REG', null, 'brother']);
}

/** Delete of somebody who owes money: only people with an account are on the Treasurer page, so it has to be settled before. */
async function owesMoney() {
  function charge(amount, more) { return Object.assign({ type: 'charge', item: 'Dues', amount: amount, date: '2027-01-10', dueDate: '2027-03-01', accruesLate: true }, more); }
  async function press(ledger, prepare, uid, waiting) {
    var w = switched(); w.ledger = { S27: { OLD: ledger } };
    if (waiting) w.users.OLD = { name: 'Ollie Older', email: 'ollie@example.com', role: 'pending', requestedStatus: 'active' };
    var db = makeDb(w), asks = [], pg = await openAdmin(db, null, null, asks); if (prepare) prepare(db, pg);
    var btn = one(pg, 'btn-delete-user', uid || 'OLD'); await pg.click(btn);
    return { said: pg.alert || null, asked: pg.asked.length, there: !!db.get('users/' + (uid || 'OLD')), resume: asks.join(), off: btn.disabled, db: db, pg: pg, btn: btn };
  }
  function got(r) { return [r.said, r.asked, r.there, r.resume, r.off]; }
  function owes(m) { return ['"Ollie Older" still owes ' + m + ' this semester. Record the payment or waive it on the Treasurer page first, then delete the account.', 0, true, '', false]; }
  var GONE = [null, 1, false, 'OLD', false], CHECK = ['It could not be checked whether "Ollie Older" still owes money, so nothing was deleted. Check your connection and try again.', 0, true, '', false];
  eq('Delete of somebody who owes money: refused before the question, with the amount and where to settle it', got(await press({ dues_S27: charge(1250) })), owes('$1,250'));
  eq('... with cents when there are some, and the late fee in it, as on the Treasurer page', [got(await press({ dues_S27: charge(80.5) })), got(await press({ dues_S27: charge(250, { dueDate: '2027-01-15' }) }))], [owes('$80.50'), owes('$255')]);
  eq('... part paid: the rest', got(await press({ dues_S27: charge(250), p: { type: 'payment', chargeId: 'dues_S27', amount: 100, date: '2027-01-12' } })), owes('$150'));
  eq('Delete of somebody who has paid, whose charge was waived, or who was never charged goes on as before', [got(await press({ dues_S27: charge(250), p: { type: 'payment', chargeId: 'dues_S27', amount: 250, date: '2027-01-12' } })), got(await press({ dues_S27: charge(250), w: { type: 'waiver', chargeId: 'dues_S27', amount: 0, date: '2027-01-12' } })), got(await press(null))], [GONE, GONE, GONE]);
  // Turned away, signed up again: what the deleted account owed is no reason to keep a sign-up nobody approved, and the Treasurer page does not list it
  eq('Delete of a waiting sign-up with an old balance goes on as before', got(await press({ dues_S27: charge(250) }, null, 'OLD', true)), [null, 1, false, '', false]);
  function noLedger(db) { db.fails = function (kind, path) { return kind === 'once' && path.indexOf('ledger/') === 0; }; }
  eq('the ledger cannot be read: said, and nothing is deleted', got(await press({ dues_S27: charge(250) }, noLedger)), CHECK);
  eq('... the same when it could not be read for somebody who owes nothing', got(await press(null, noLedger)), CHECK);
  eq('a page left open over a switch would look at the balance of the old semester: refused', got(await press(null, function (db) { db.put('settings/currentTerm', 'F27'); })), ['Fall 2027 has started. Reload this page, then send it again.', 0, true, '', false]);
  var r = await press(null, function (db) { db.stalled = function (kind, path) { return kind === 'once' && path.indexOf('ledger/') === 0; }; });
  eq('while it is checked the button is off, so there is one question', [r.off, r.asked, r.there], [true, 0, true]);
  r.db.resume(); await OP.settle(); eq('... then it asks', [r.btn.disabled, r.pg.asked.length, !!r.db.get('users/OLD')], [false, 1, false]);
}

/** The first admin, made by hand in the console as portal/README.md says (a sign-up with role and status changed), and somebody who signed up just now. */
async function firstAdmin() {
  var db = makeDb({ settings: { currentTerm: 'S27' }, terms: { S27: { status: 'active' } }, users: {
    ADM: { name: 'Ada Admin', email: 'ada@example.com', rollNumber: '1', createdAt: '2027-01-02T00:00:00.000Z', role: 'admin', status: 'active', requestedStatus: 'active' },
    NEW: { name: 'Rowan Vale', email: 'rowan@example.com', rollNumber: '901', createdAt: '2027-01-18T00:00:00.000Z', role: 'pending', requestedStatus: 'active' } } });
  var pg = await openAdmin(db);
  eq('somebody who just signed up is there to approve, and no card about old member records shows up beside it', [pg.text('count-pending'), pg.hidden('card-pending'), pg.all('.portal-card h2').filter(function (h) { return /Upgrade/.test(h.textContent); }).length], ['1', false, 0]);
  await pg.click('btn-perms');
  eq('Recompute permissions from positions puts the first admin in the directory, and changes nothing about the sign-up', [db.get('directory/ADM/name'), db.get('users/ADM/role'), db.get('users/ADM/status'), db.get('users/ADM/perms'), db.get('directory/NEW'), db.get('users/NEW/role')],
    ['Ada Admin', 'admin', 'active', { admin: true }, null, 'pending']);
}

function users(pendingName) {
  return {
    ADMIN: { name: 'Test Admin', role: 'admin', status: 'active', perms: { admin: true } },
    B1: { name: 'Avery Holt', role: 'brother', status: 'active', rollNumber: '101' },
    B2: { name: 'Jordan Pike', role: 'brother', status: 'active', rollNumber: '102' },
    P1: { name: 'Cal Lowe', email: 'cal.lowe@example.com', role: 'pending', rollNumber: '960', createdAt: '2026-12-01T00:00:00.000Z' },
    NEW: { name: pendingName, email: 'rowan.vale@example.com', rollNumber: '901', role: 'pending', createdAt: '2026-12-15T00:00:00.000Z' }
  };
}

var SHOW = ',active,coop,pnm,alumni,positions';
var WANT = { pending: 2, members: 3, pendingRows: 2, memberRows: 3, show: SHOW };
page().then(function (render) {
  eq('User Management lists two pending sign-ups and three members', render(users('Rowan Vale')), WANT);
  eq('a pending name that is a number does not stop the page', render(users(12345)), WANT);
  eq('a pending name that is true does not stop the page', render(users(true)), WANT);
  eq('a pending name that is an object does not stop the page', render(users({ first: 'Rowan', last: 'Vale' })), WANT);
  var noName = users('x'); delete noName.NEW.name;
  eq('a pending sign-up with no name is listed', render(noName), WANT);
  var odd = users('Rowan Vale'); odd.B2.status = 'retired';
  eq('a member with an unknown status is listed, and Show offers Other before Officers', render(odd),
    { pending: 2, members: 3, pendingRows: 2, memberRows: 3, show: ',active,coop,pnm,alumni,other,positions' });
  eq('Show drops Other again once nobody needs it', render(users('Rowan Vale')), WANT);
}).then(function () {
  // Delete removes the account with the private member record, the profile and the photo (readable by members holders
  // and every approved member otherwise); ledger, attendance and status history stay.
  return page().then(function (render) {
    render(users('Rowan Vale'));
    var click = render.deleteButton('B2');
    eq('Delete: each row has its button', typeof click, 'function');
    click.call({ getAttribute: function (a) { return a === 'data-uid' ? 'B2' : 'Jordan Pike'; } });
    return new Promise(function (r) { setTimeout(r, 5); }).then(function () {
      eq('Delete: the confirm names what is removed and what stays', render.log.confirms,
        ['Delete "Jordan Pike"? Their account, private member record (GPA, phone, emails, birthday), profile, photo, uploaded resume and weekly forms as a pledge are removed. Ledger, attendance, status history and semester updates stay. This cannot be undone.']);
      eq('Delete: ONE update removes users, directory, memberRecords, memberProfiles and memberPhotos for him, nothing else',
        render.log.updates, [{ 'users/B2': null, 'directory/B2': null, 'memberRecords/B2': null, 'memberProfiles/B2': null, 'memberPhotos/B2': null }]);
      eq('Delete: after it the script is asked for the resume file (it can be there without a link in the profile), and nothing is said', [render.log.order, render.log.alerts], [['delete', 'script B2'], []]);
    });
  });
}).then(function () {
  return page({ classId: 'fall_2027_pc', classes: { spring_2027_pc: { label: 'x' }, fall_2027_pc: { label: 'y' } } }).then(function (render) {
    render(users('Rowan Vale'));
    render.deleteButton('B2').call({ getAttribute: function (a) { return a === 'data-uid' ? 'B2' : 'Jordan Pike'; } });
    return new Promise(function (r) { setTimeout(r, 5); }).then(function () {
      eq('Delete: the weekly forms go in the same update, also those of a class he was in before', [render.log.updates.length, render.log.updates[0]['pledgeWeeks/spring_2027_pc/B2'], render.log.updates[0]['pledgeWeeks/fall_2027_pc/B2'], Object.keys(render.log.updates[0]).length], [1, null, null, 7]);
    });
  });
}).then(function () {
  return page({ noRead: 'pledgeClasses' }).then(function (render) {
    render(users('Rowan Vale'));
    render.deleteButton('B2').call({ getAttribute: function (a) { return a === 'data-uid' ? 'B2' : 'Jordan Pike'; } });
    return new Promise(function (r) { setTimeout(r, 5); }).then(function () { eq('Delete: the classes cannot be read: nothing is deleted, and it says so', [render.log.updates.length, render.log.alerts], [0, ['PERMISSION_DENIED: Permission denied']]); });
  });
}).then(function () {
  // The resume file is in the chapter Drive: the script takes it away, after the account is gone.
  function remove(opts, uid, name) {
    return page(opts).then(function (render) {
      render(users('Rowan Vale'));
      render.deleteButton(uid || 'B2').call({ getAttribute: function (a) { return a === 'data-uid' ? uid || 'B2' : name || 'Jordan Pike'; } });
      return new Promise(function (r) { setTimeout(r, 5); }).then(function () { return render.log; });
    });
  }
  var told = ['The account of "Jordan Pike" is deleted. If there was an uploaded resume, the file may still be in the folder "Resume bank" in the Drive of regent@thetatauzd.org. Stop sharing it there first, then delete it: a file in the trash still opens for whoever has its link.'];
  function down() { return Promise.reject(new Error('Google did not answer.')); }
  return remove({ script: down }).then(function (log) {
    eq('Delete with the script down: the account is deleted all the same, and the admin is told how to close the file', [log.order, log.updates.length, log.alerts], [['delete', 'script B2'], 1, told]);
    return remove({ script: function () { return new Promise(function () {}); } });
  }).then(function (log) {
    eq('Delete with a script that never answers: deleted all the same', [log.updates.length, log.alerts], [1, []]);
    return remove({ script: down }, 'P1', 'Cal Lowe');
  }).then(function (log) {
    eq('Delete of a sign-up that waits for approval: it cannot have a resume, so the script is not asked', [log.order, log.updates.length, log.alerts], [['delete'], 1, []]);
    return remove({ deleteFails: true });
  }).then(function (log) {
    eq('Delete refused by the database: said as before, and the resume file stays', [log.order, log.updates.length, log.alerts], [['delete'], 0, ['PERMISSION_DENIED: Permission denied']]);
    var html = read('portal/admin.html'), mail = html.indexOf('src="js/regent-mail.js?v=');
    eq('the page loads regent-mail.js before its own script, or Delete could not ask', mail > 0 && mail < html.indexOf('src="js/admin.js?v='), true);
  });
}).then(function () {
  return page({ confirm: false }).then(function (render) {
    render(users('Rowan Vale'));
    render.deleteButton('P1').call({ getAttribute: function (a) { return a === 'data-uid' ? 'P1' : 'Cal Lowe'; } });
    return new Promise(function (r) { setTimeout(r, 5); }).then(function () { eq('Delete: a cancelled confirm writes nothing', [render.log.confirms.length, render.log.updates, render.log.order], [1, [], []]); });
  });
}).then(function () {
  // The pledge class comes from the Family Tree, matched by roll number with the card's rule (the names must agree).
  var tree = {
    t1: { name: 'Avery Holt', roll: 101, pledgeClass: 'Beta Lambda' },
    t2: { name: 'Quinn Marlow', roll: 102, pledgeClass: 'Beta Kappa' },
    t3: { name: 'Cal Lowe', roll: 960, pledgeClass: 'Beta Iota' }
  };
  return page({ tree: tree }).then(function (render) {
    eq('class: the page still lists everyone with the tree read', render(users('Rowan Vale')), WANT);
    var avery = render.rows('Avery Holt'), jordan = render.rows('Jordan Pike');
    eq('class: a brother whose roll and name match a tree member shows his class under his name',
      [avery.length, avery[0].indexOf('<span class="member-class">Beta Lambda class</span>') !== -1], [1, true]);
    eq('class: a roll whose tree name does not agree (a typo in the roll) shows no class', jordan[0].indexOf('member-class'), -1);
    eq('class: a pending sign-up shows no class, even on a roll and name the tree holds',
      [render.pendingHtml().indexOf('Cal Lowe') !== -1, render.pendingHtml().indexOf('Beta Iota')], [true, -1]);
    render.search('beta lambda');
    var found = render(users('Rowan Vale'));
    eq('class: searching a class lists that class', [found.memberRows, render.rows('Avery Holt').length], [1, 1]);
    render.search('');
  }).then(function () {
    return page({ tree: { t1: { name: 'Avery Holt', roll: 101, pledgeClass: '<b>Beta</b>' } } }).then(function (render) {
      render(users('Rowan Vale'));
      eq('class: the class is shown as text, never as markup', render.rows('Avery Holt')[0].indexOf('&lt;b&gt;Beta&lt;/b&gt; class') !== -1, true);
    });
  }).then(function () {
    return page({ treeFail: true }).then(function (render) {
      eq('class: a refused tree read leaves the list as it was, with no class and no alert',
        [render(users('Rowan Vale')), render.rows('member-class').length, render.log.alerts], [WANT, 0, []]);
    });
  });
}).then(whoPledgedWhen).then(lastAdmin).then(owesMoney).then(firstAdmin).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
