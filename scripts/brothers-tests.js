/**
 * The Brothers page (portal/brothers.html, js/brothers.js): the pure part, then the page on the small test DOM with an
 * in-memory database. Above all: only what every member may read is asked for and shown, and nobody gets
 * somebody else's photo. Every name is invented. Usage: node scripts/brothers-tests.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm'), DOM = require('./lib/tiny-dom.js'), makeDb = require('./lib/memory-db.js');
var root = path.join(__dirname, '../portal'), pass = 0, fail = 0;
function src(f) { return fs.readFileSync(path.join(root, f), 'utf8'); }
function eq(name, got, want) { var a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) pass++; else { fail++; console.log('FAIL: ' + name + '\n  got  ' + a + '\n  want ' + b); } }
function doc(p) { return p.$('br-list').ownerDocument; }
function settle() { return new Promise(function (ok) { setTimeout(ok, 15); }); }
var JPG = 'data:image/jpeg;base64,';

function world() {
  return {
    settings: { currentTerm: 'S27' },
    directory: {
      u1: { name: 'Ann  Example', rollNumber: '501', status: 'active', positions: { community_service_chair: true, regent: true }, phone: 'PHONE' }, u2: { name: 'Ben Sample Jr.', rollNumber: '502', status: 'coop' }, u3: { name: 'Cam Third', rollNumber: '503', status: 'abroad' },
      u4: { name: 'Dee <b>Fourth</b>', rollNumber: '504', status: 'active' }, u5: { name: 'Eli Fifth', rollNumber: '505', status: 'pnm' }, u6: { name: 'Fay Alum', rollNumber: '400', status: 'alumnus' }, u7: { name: 'Gus Pending', status: 'pending' }, u8: { name: 'Wrong Man', rollNumber: '506', status: 'active' }, u9: null
    },
    memberProfiles: { u1: { major: 'Mechanical Engineering', minor: 'Math', gradTerm: 'S28', bio: 'Line one\nLine two', linkedin: 'https://www.linkedin.com/in/ann', resumeUrl: 'https://example.org/a.pdf', resumeBankOk: true }, u2: { major: 'Computer Science', gradTerm: 'F27', linkedin: 'javascript:alert(1)', resumeUrl: 'https://example.org/b.pdf', resumeBankOk: false }, u6: { major: 'Alum major' } },
    familyTree: {
      meta: { classes: ['Alpha', 'Beta', 'Gamma'] }, private: { t1: { status: 'resigned', note: 'SECRET' } },
      members: { t0: { name: 'Big Example', roll: 300, pledgeClass: 'Alpha' }, t1: { name: 'Ann Example', roll: 501, pledgeClass: 'Beta', bigId: 't0', hasPhoto: true }, t2: { name: 'Ben Sample', roll: 502, pledgeClass: 'Beta', hasPhoto: true, grad: 'Fall 2026' }, t3: { name: 'Cam Third', roll: 503, pledgeClass: 'Gamma', major: 'Civil', grad: 'Fall 2027', hasPhoto: true }, t4: { name: 'Dee Fourth', roll: 504, pledgeClass: 'Gamma', hasPhoto: true }, t5: { name: 'Eli Fifth', roll: 505, pledgeClass: 'Gamma', hasPhoto: true }, t6: { name: 'Someone Else', roll: 506, pledgeClass: 'Alpha', hasPhoto: true } },
      photos: { t1: { data: JPG + 'T1' }, t2: { data: JPG + 'T2' }, t3: { data: 'https://evil.example.com/x.jpg' }, t6: { data: JPG + 'T6' } }
    },
    memberPhotos: { u2: { data: JPG + 'M2' } }
  };
}
function load(opts) {
  var html = src('brothers.html'), doc = {}, top = new DOM.El(doc, 'html', {}), db = makeDb(opts.world || world()), pg = { db: db, reads: [], navs: 0, loc: { href: '/portal/brothers' } };
  DOM.parseInto(doc, top, html.slice(html.indexOf('<body'), html.lastIndexOf('</body>')));
  doc.getElementById = function (id) { return DOM.queryAll(top, '#' + id)[0] || null; }; doc.createElement = function (t) { return new DOM.El(doc, t, {}); };
  var ref = db.ref; db.ref = function (p) { pg.reads.push(p); return ref.call(db, p); }; if (opts.refuse) db.fails = function (k, p) { return opts.refuse.indexOf(p) !== -1; };
  var box = { console: { log: function () {}, error: function () {} }, document: doc, location: pg.loc }; box.window = box; vm.createContext(box);
  ['ops-core.js', 'family-tree-core.js'].forEach(function (f) { vm.runInContext(src('js/' + f), box, { filename: f }); });
  box.PortalAuth = { requireAuth: function () { return Promise.resolve(opts.me); }, isMember: function (p) { return p.status !== 'pending'; }, initNav: function () { pg.navs++; } };
  box.PortalPhotos = { isPhotoData: function (s) { return typeof s === 'string' && /^data:image\/jpeg;base64,/.test(s); } };
  box.PortalOps = { db: db, loadSettings: function () { return Promise.resolve(box.OpsCore.withDefaults({})); } };
  box.Math = Object.create(Math); vm.runInContext('Math.random = function () { return 0; }', box);
  vm.runInContext(src('js/brothers.js'), box, { filename: 'brothers.js' });
  pg.box = box; pg.$ = doc.getElementById; pg.all = function (s) { return DOM.queryAll(top, s); }; pg.texts = function (s) { return pg.all(s).map(function (e) { return e.textContent; }); };
  pg.shown = function (id) { return !pg.$(id).classList.contains('hidden'); };
  return settle().then(function () { return pg; });
}
var ME = { uid: 'u4', name: 'Dee', status: 'active', role: 'brother' };

(async function () {
  var p = await load({ me: ME }), B = p.box.PortalBrothers, C = p.box.OpsCore, w = world();
  var list = B.rows({ directory: w.directory, profiles: w.memberProfiles, members: w.familyTree.members, classes: w.familyTree.meta.classes, settings: C.withDefaults({}) });
  function row(uid) { return list.filter(function (r) { return r.uid === uid; })[0]; }

  // ── Who, and what is said ──
  eq('active, co-op, abroad and pledges, by last name; no alumni, no pending', list.map(function (r) { return r.uid; }), ['u4', 'u1', 'u5', 'u8', 'u2', 'u3'].sort(function (a, b) { return row(a).last.localeCompare(row(b).last); }));
  eq('Jr. is not a last name', row('u2').last, 'Sample');
  eq('class, major, graduation, big and positions in their order', [row('u1').cls, row('u1').major, row('u1').grad, row('u1').big, row('u1').positions.map(function (x) { return x.label; })[0]], ['Beta', 'Mechanical Engineering', 'Spring 2028', 'Big Example', 'Regent']);
  eq('without a profile the tree says it', [row('u3').major, row('u3').grad], ['Civil', 'Fall 2027']);
  eq('a roll number with another name: no class, no photo', [row('u8').cls, row('u8').treePhoto, row('u8').treeId], ['', false, '']);
  eq('nor with the same last name when the first names differ: a wrong roll number', (function () { var d = JSON.parse(JSON.stringify(w.directory)); d.u1.name = 'Sam Example'; var r = B.rows({ directory: d, members: w.familyTree.members, settings: {} }).filter(function (x) { return x.uid === 'u1'; })[0]; return [r.treeId, r.cls]; })(), ['', '']);
  function one(name, member, more) { return B.rows({ directory: { a: { name: name, rollNumber: '4', status: 'active' } }, members: Object.assign({ m: Object.assign({ roll: 4, pledgeClass: 'Beta' }, member) }, more || {}), settings: {} })[0]; }
  eq('another first name, and nobody else in the tree with that last name: his class; with somebody else: only when the tree has the name he goes by', [one('Drew Tester', { name: 'Andrew Tester' }).cls, one('Drew Tester', { name: 'Andrew Tester' }, { n: { name: 'Pat Tester', roll: 9 } }).cls, one('Drew Tester', { name: 'Drew Tester', fullName: 'Andrew Tester' }, { n: { name: 'Pat Tester', roll: 9 } }).cls], ['Beta', '', 'Beta']);
  eq('an accent on one side only is the same first name', one('\u00c1lvaro Tester', { name: 'Alvaro Tester' }, { n: { name: 'Pat Tester', roll: 9 } }).cls, 'Beta');
  eq('two bigs, and one who is not in the tree', [one('Drew Tester', { name: 'Drew Tester', bigId: 'x', big2Id: 'y' }, { x: { name: 'Big One' }, y: { name: 'Big Two' } }).big, one('Drew Tester', { name: 'Drew Tester', bigId: 'gone', big2Id: 'y' }, { y: { name: 'Big Two' } }).big], ['Big One and Big Two', 'Big Two']);
  eq('initials leave out Jr.', [B.initials('Ben Sample Jr.'), B.initials('Ann Example'), B.initials('Cher')], ['BS', 'AE', 'C']);
  eq('a pledge is matched with nobody', [row('u5').cls, row('u5').treePhoto, row('u5').note], ['', false, 'Pledge']);
  eq('bad links and a resume that is not shared are left out', [row('u2').linkedin, row('u2').resumeUrl, row('u1').resumeUrl], ['', '', 'https://example.org/a.pdf']);
  function gs(by, l) { return B.groups(l || list, by).map(function (g) { return g.title + ': ' + g.rows.map(function (x) { return x.row.uid + (by === 'position' ? '=' + x.line : ''); }).join(' '); }); }
  eq('by class: oldest first, pledges last', gs('class').map(function (s) { return s.split(':')[0]; }), ['Beta', 'Gamma', 'Class not on file', 'Pledges']);
  eq('by graduation: soonest first, the tree and the profile in one group', gs('grad').slice(0, 2), ['Fall 2027: u2 u3', 'Spring 2028: u1']);
  eq('by position: once for each position', gs('position')[0], 'Exec: u1=Regent');
  eq('by name: one list; nobody: none', [gs('name').length, gs('name', []).length], [1, 0]);
  eq('graduation in every way it was typed', ['Spring 2027', 'S27', 'Sp 27', 'fall 2027', "F'27", 'May 2027', 'December 2026', 'undecided'].map(function (g) { var m = JSON.parse(JSON.stringify(w.familyTree.members)); m.t3.grad = g; return B.rows({ directory: { u3: w.directory.u3 }, members: m, settings: {} })[0].grad; }), ['Spring 2027', 'Spring 2027', 'Spring 2027', 'Fall 2027', 'Fall 2027', 'Spring 2027', 'Fall 2026', 'undecided']);
  function find(q) { return list.filter(function (r) { return B.matches(r, q); }).map(function (r) { return r.uid; }); }
  eq('search: name, major, class, position, status, several words', [find('ann'), find('computer'), find('beta mech'), find('regent'), find('co-op'), find('zzz'), find('  ').length], [['u1'], ['u2'], ['u1'], ['u1'], ['u2'], [], 6]);
  var odd = [one("Sam O'Tester", { name: 'x' }), one('Jos\u00e9 Ex\u00e1mple', { name: 'x' })];
  eq('search: a curly apostrophe, none at all, no accents', ["O\u2019Tester", 'otester', "o'tester", 'jose example', 'JOS\u00c9'].map(function (q) { return odd.filter(function (r) { return B.matches(r, q); }).map(function (r) { return r.last; }).join(); }), ["O'Tester", "O'Tester", "O'Tester", 'Ex\u00e1mple', 'Ex\u00e1mple']);
  var i = 0, qs = B.practice(list, function () { i = (i + 7) % 10; return i / 10; });
  eq('practice: everyone once, pledges too', qs.map(function (q) { return q.row.uid; }).sort(), list.map(function (r) { return r.uid; }).sort());
  eq('four different names, the right one among them', qs.filter(function (q) { return q.names.length !== 4 || q.names.indexOf(q.row.name) === -1 || new Set(q.names).size !== 4; }), []);
  eq('fewer than four people: no practice', B.practice(list.slice(0, 3), Math.random), []);

  // ── The page ──
  eq('it asks only for what every member may read', p.reads.filter(function (r) { return !/^(directory|memberProfiles|familyTree\/members|familyTree\/meta\/classes|memberPhotos\/u\d|familyTree\/photos\/t\d)$/.test(r); }), []);
  eq('no photo is asked for somebody who did not match', p.reads.indexOf('familyTree/photos/t6'), -1);
  eq('everyone, grouped by class', [p.texts('.br-group'), p.texts('.br-name').length, p.$('br-count').textContent], [['Beta', 'Gamma', 'Class not on file', 'Pledges'], 6, '6 in the chapter']);
  var imgs = p.all('.br-photo img').map(function (x) { return x.src; }).sort();
  eq('photos: his own first, else the tree; an address that is no photo is not used', imgs, [JPG + 'M2', JPG + 'T1']);
  eq('nothing private, and names are text', [/PHONE|SECRET|resigned/.test(p.$('br-list').textContent), p.all('#br-list b').length, p.texts('.br-name').indexOf('Dee <b>Fourth</b>') !== -1], [false, 0, true]);
  p.$('br-find').value = 'gamma'; p.$('br-find').fire('input'); eq('search says how many', [p.texts('.br-name'), p.$('br-count').textContent], [['Dee <b>Fourth</b>', 'Cam Third'], '2 of 6']);
  p.$('br-find').value = 'xyz'; p.$('br-find').fire('input'); eq('nobody: it says what to try', p.$('br-count').textContent, 'Nobody matches. Try a last name, a major or a class.');
  p.$('br-find').value = ''; p.$('br-by').value = 'position'; p.$('br-by').fire('change'); eq('by position: the position under the name', p.texts('.br-line')[0], 'Regent');
  p.$('br-find').value = 'fourth'; p.$('br-find').fire('input'); eq('by position, and who was typed holds none: it says so', p.$('br-count').textContent, 'Nobody who matches holds a position. Sort by last name to see them.');
  p.$('br-find').value = 'xyz'; p.$('br-find').fire('input'); eq('by position, and nobody of that name', p.$('br-count').textContent, 'Nobody matches. Try a last name, a major or a class.');
  p.$('br-find').value = ''; p.$('br-find').fire('input');
  p.all('.br-person')[0].fire('click'); await settle();
  eq('a tap opens his card', [p.$('br-card').getAttribute('open'), p.$('br-card-name').textContent, p.all('#br-card dt').map(function (e) { return e.textContent; })], ['', 'Ann Example', ['Position', 'Class', 'Major', 'Minor', 'Graduation', 'Big']]);
  eq('links open in a new tab and say nothing about this page', p.all('#br-card a').map(function (a) { return [a.textContent, a.href, a.target, a.rel]; }), [['LinkedIn', 'https://www.linkedin.com/in/ann', '_blank', 'noopener noreferrer'], ['Resume', 'https://example.org/a.pdf', '_blank', 'noopener noreferrer']]);
  var card = p.$('br-card'), at = function (x, y, n) { card.fire('click', { clientX: x, clientY: y, detail: n || 1 }); return card.getAttribute('open'); }; card.getBoundingClientRect = function () { return { left: 10, top: 10, right: 90, bottom: 90 }; };
  eq('a tap on its blank space leaves it open, one beside it closes it, but not the second click of a double click', [at(12, 12), at(5, 50, 2), at(5, 50)], ['', '', null]);
  p.all('.br-person')[0].fire('click'); await settle(); p.$('br-close').fire('click'); eq('Close closes it', card.getAttribute('open'), null);
  var img = p.all('.br-photo img')[0], box = img.parentNode; img.fire('error'); eq('a photo that cannot be drawn: the initials again', [box.querySelectorAll('img').length, box.textContent.length], [0, 2]);

  // ── Practice ──
  p.$('br-start').fire('click'); await settle(); eq('practice takes the place of the list', [p.shown('br-practice'), p.shown('br-browse')], [true, false]);
  var right = 0, asked = 0, last;
  while (asked < 20 && p.all('.br-names button').length) {
    asked++; var bs = p.all('.br-names button'); eq('question ' + asked + ': four names, no name given away', [bs.length, /Who is this\?/.test(p.$('br-said').textContent), p.all('#br-question img').length], [4, true, 1]); eq('and the first name has the focus', doc(p).activeElement === bs[0], true);
    bs[0].fire('click'); if (/^Right/.test(p.$('br-said').textContent)) right++; eq('the right one is marked and nothing can be pressed twice', [p.all('.br-right').length, bs.every(function (b) { return b.disabled; })], [1, true]);
    last = p.$('br-next').textContent; p.$('br-next').fire('click'); await settle();
  }
  eq('only people whose photo is there, from the update too, and not me; then the score', [asked, p.$('br-said').textContent], [2, right + ' of 2 right.']);
  p.$('br-next').fire('click'); await settle(); eq('Again starts over', p.all('.br-names button').length, 4);
  p.$('br-stop').fire('click'); eq('and back to the list', [p.shown('br-practice'), p.shown('br-browse')], [false, true]);
  eq('nothing was written', JSON.stringify(p.db.get('')) === JSON.stringify(world()), true);
  eq('every group of positions in Chapter Settings has its place', Object.keys(C.DEFAULTS.positions).filter(function (k) { return !B.groups([Object.assign({}, list[0], { positions: [{ label: k, group: C.DEFAULTS.positions[k].group, order: 1 }] })], 'position').length; }), []);

  p = await load({ me: { uid: 'u1', status: 'active', role: 'brother' } }); p.$('br-start').fire('click'); await settle(); p.all('.br-names button')[0].fire('click'); p.$('br-next').fire('click'); await settle();
  eq('it never asks about the one who practices', / of 1 right\.$/.test(p.$('br-said').textContent), true);
  var many = world(); for (var k = 10; k < 24; k++) { many.directory['v' + k] = { name: 'Vee Number' + k, rollNumber: '6' + k, status: 'active' }; many.memberPhotos['v' + k] = { data: JPG + k }; }
  p = await load({ me: ME, world: many }); p.$('br-start').fire('click'); await settle(); asked = 0;
  while (asked < 30 && p.all('.br-names button').length) { asked++; p.all('.br-names button')[0].fire('click'); eq('after an answer Next has the focus', doc(p).activeElement === p.$('br-next'), true); p.$('br-next').fire('click'); await settle(); }
  eq('ten photos and no more', [asked, / of 10 right\.$/.test(p.$('br-said').textContent)], [10, true]);
  p.$('br-stop').fire('click'); eq('back in the list the focus is on the button that started it', doc(p).activeElement === p.$('br-start'), true);
  eq('a long card opens at its top, and Next keeps its place while it is not needed', [/<h2 id="br-card-name" tabindex="-1" autofocus>/.test(src('brothers.html')), /#br-next\.hidden \{ display: inline-flex !important; visibility: hidden; \}/.test(src('css/portal.css'))], [true, true]);

  // ── Who may, and what fails ──
  p = await load({ me: { uid: 'u5', status: 'pnm', role: 'brother' } }); eq('a pledge sees it too', [p.navs, p.texts('.br-name').length], [1, 6]);
  p = await load({ me: { uid: 'u7', status: 'pending', role: 'pending' } }); eq('a pending sign-up: nothing is read', [p.reads, p.navs], [[], 0]);
  p = await load({ me: { uid: 'u7', status: 'pending', role: 'brother' } }); eq('nor by an account that is pending', [p.reads, p.loc.href], [[], '/portal']);
  p = await load({ me: ME, refuse: ['familyTree/members', 'memberProfiles', 'familyTree/meta/classes'] }); eq('without the tree and the profiles: the names are still there', [p.texts('.br-name').length, p.shown('br-start')], [6, true]);
  p = await load({ me: ME, refuse: ['directory'] }); eq('without the directory: it says so', [p.shown('br-browse'), p.$('page-status').textContent], [false, 'Could not load the brothers. Reload the page to try again.']);
  p = await load({ me: ME, refuse: ['memberPhotos/u1'] }); eq('his own photo cannot be read: the tree photo', p.all('.br-photo img').map(function (x) { return x.src; }).sort()[1], JPG + 'T1');

  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
})().catch(function (e) { console.log('FAIL: ' + (e && e.stack || e)); process.exit(1); });
