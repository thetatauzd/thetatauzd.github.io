#!/usr/bin/env node
/**
 * Runs the real portal/js/admin.js (User Management) render against a tiny fake DOM and a fake users listener.
 * Any Google account can write its own pending record, and the rules do not check that the name is text, so the
 * page must still list everyone when a pending name is a number, true or an object: one bad record must not stop
 * every admin from approving, editing or deleting anyone. Delete removes the account with his private member record,
 * profile and photo in one update (OpsCore.accountDeleteWrites), and its confirm says what goes and what stays. After that
 * the regent@ script is asked to remove the resume file, for every member; the delete never waits for the script.
 * Each brother's pledge class shows under his name, read from the Family Tree with the Family Tree card's match.
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/admin-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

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
  sandbox.PortalOps = { loadSettings: function () { return Promise.resolve(settings); }, needsUpgrade: function (u) { return !(u && u.status); },
    currentTerm: function () { return 'F26'; } };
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
        ['Delete "Jordan Pike"? Their account, private member record (GPA, phone, emails, birthday), profile, photo and uploaded resume are removed. Ledger, attendance, status history and semester updates stay. This cannot be undone.']);
      eq('Delete: ONE update removes users, directory, memberRecords, memberProfiles and memberPhotos for him, nothing else',
        render.log.updates, [{ 'users/B2': null, 'directory/B2': null, 'memberRecords/B2': null, 'memberProfiles/B2': null, 'memberPhotos/B2': null }]);
      eq('Delete: after it the script is asked for the resume file (it can be there without a link in the profile), and nothing is said', [render.log.order, render.log.alerts], [['delete', 'script B2'], []]);
    });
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
    eq('Delete: a cancelled confirm writes nothing', [render.log.confirms.length, render.log.updates, render.log.order], [1, [], []]);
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
}).then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
}).catch(function (err) { console.error(err); process.exit(2); });
