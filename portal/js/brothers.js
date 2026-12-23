/**
 * Brothers (brothers.html): everyone in the chapter now, with a photo, class, major, graduation and position, a search,
 * and a short name practice. Every approved member opens it, pledges included.
 *
 * It shows only what every member may already read: the directory (name, status, positions), the profile from the semester
 * update (memberProfiles), the Family Tree (class, photo, big) and the profile photo (memberPhotos). Never a phone, an email,
 * a GPA, demerits or anything of familyTree/private. The account and the tree entry are matched by roll number, and only
 * when the last names agree (FamilyTreeCore.profileUids) and the first names start alike, or nobody else in the tree has
 * that last name (Drew and Andrew), so a wrong roll number does not show somebody else's photo.
 *
 * PortalBrothers holds the pure part (rows, groups, search, practice), tested in scripts/brothers-tests.js.
 * Everything goes into the page as text, never as markup. A photo is asked for when it comes into sight, one person at
 * a time, and kept for the visit.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, T = global.FamilyTreeCore;
  var HERE = { active: '', coop: 'Co-op', abroad: 'Abroad', pnm: 'Pledge' };   // who is in the chapter now, and what is said about him
  var POSITION_GROUPS = [['officer', 'Exec'], ['chair', 'Chairs'], ['director', 'Directors'], ['board', 'Standards Board']];

  function str(v) { return typeof v === 'string' ? v.trim() : ''; }
  function noSuffix(name) { return name.replace(/,?\s+(?:jr|sr|ii|iii|iv)\.?$/i, ''); }
  /** For comparing: lower case, without accents and apostrophes (a phone types a curly one). */
  function plain(v) { v = String(v || ''); if (v.normalize) v = v.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return v.toLowerCase().replace(/['\u2018\u2019]/g, ''); }
  function first(v) { return plain(str(v)).charAt(0); }
  function alike(name, m) { return [m.name, m.fullName, m.nickname].some(function (n) { return first(n) && first(n) === first(name); }); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function byName(a, b) { return a.last.localeCompare(b.last) || a.name.localeCompare(b.name) || (a.uid < b.uid ? -1 : 1); }

  /** One row for each member of the chapter now, by last name. x: { directory, profiles, members, classes, settings }. */
  function rows(x) {
    var dir = x.directory || {}, profiles = x.profiles || {}, members = x.members || {}, defs = (x.settings || {}).positions || {}, treeOf = {}, out = [];
    var match = T.profileUids(members, dir);
    Object.keys(match).forEach(function (id) {
      var n = (dir[match[id]] || {}).name;
      if (alike(n, members[id]) || Object.keys(members).filter(function (k) { return T.namesAgree(n, members[k]); }).length === 1) treeOf[match[id]] = id;
    });
    Object.keys(dir).forEach(function (uid) {
      var d = dir[uid]; if (!d || typeof d !== 'object' || !has(HERE, d.status) || !str(d.name)) return;
      var tree = members[treeOf[uid]] || null, v = T.cardView(tree || {}, profiles[uid]), grad = gradOf(str(v.grad)), name = str(d.name).replace(/\s+/g, ' ');
      out.push({
        uid: uid, treeId: tree ? treeOf[uid] : '', name: name, last: noSuffix(name).split(' ').pop(), status: d.status, note: HERE[d.status],
        cls: d.status === 'pnm' ? '' : str(tree && tree.pledgeClass), clsAt: tree ? T.classIndex(str(tree.pledgeClass), x.classes) : 999,
        major: str(v.major), minor: str(v.minor), grad: grad.text, gradAt: grad.at, linkedin: v.linkedin || '', resumeUrl: v.resumeUrl || '', bio: str(v.bio), societies: str(v.societies),
        big: tree ? [tree.bigId, tree.big2Id].map(function (id) { return str((members[id] || {}).name); }).filter(Boolean).join(' and ') : '', treePhoto: !!(tree && tree.hasPhoto),
        positions: Object.keys(d.positions || {}).filter(function (k) { return d.positions[k] && defs[k]; }).map(function (k) { return { label: str(defs[k].label) || k, group: C.positionGroup(defs[k]), order: +defs[k].order || 0 }; }).sort(function (a, b) { return a.order - b.order; })
      });
    });
    return out.sort(byName);
  }
  /** "Spring 2028", "Sp 28", "S28" and "May 2028" in one form with its place in time; anything else as typed, last. */
  function gradOf(text) {
    var m = /^(s|sp|spring|su|summer|f|fa|fall)\.?\s*'?(?:20)?(\d\d)$/i.exec(text), k = m && m[1].toLowerCase();
    if (!m) { var t = C.gradText(C.gradTermFromText(text)); return t ? gradOf(t) : { text: text, at: text ? 9998 : 9999 }; }
    var n = /^su/.test(k) ? 1 : k.charAt(0) === 'f' ? 2 : 0;
    return { text: ['Spring', 'Summer', 'Fall'][n] + ' 20' + m[2], at: m[2] * 3 + n };
  }

  /** The list in groups: [{ title, rows: [{ row, line }] }]. line: what is said under the name. by: class, name, grad, position. */
  function groups(list, by) {
    function line(r) { return r.positions.length ? r.positions.map(function (p) { return p.label; }).join(', ') : r.note === 'Pledge' ? '' : r.major; }
    if (by === 'name') return list.length ? [{ title: '', rows: list.map(function (r) { return { row: r, line: line(r) }; }) }] : [];
    if (by === 'position') {
      return POSITION_GROUPS.map(function (g) {
        var out = [];
        list.forEach(function (r) { r.positions.forEach(function (p) { if (p.group === g[0]) out.push({ row: r, line: p.label, at: p.order }); }); });
        return { title: g[1], rows: out.sort(function (a, b) { return a.at - b.at || byName(a.row, b.row); }) };
      }).filter(function (g) { return g.rows.length; });
    }
    var out = [], at = {};
    list.forEach(function (r) {
      var title = r.status === 'pnm' ? 'Pledges' : by === 'grad' ? r.grad || 'Graduation not on file' : r.cls || 'Class not on file';
      if (!has(at, title)) { at[title] = { title: title, at: r.status === 'pnm' ? 1e6 : by === 'grad' ? r.gradAt : r.clsAt, rows: [] }; out.push(at[title]); }
      at[title].rows.push({ row: r, line: line(r) });
    });
    return out.sort(function (a, b) { return a.at - b.at || a.title.localeCompare(b.title); });
  }

  /** Every word typed is somewhere in what the page says about him. */
  function matches(r, q) {
    var hay = plain([r.name, r.cls, r.major, r.minor, r.grad, r.note, r.societies].concat(r.positions.map(function (p) { return p.label; })).join(' '));
    return plain(q).split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  /** Name practice: everyone once, in any order: { row, names: four full names, the right one among them }. */
  function practice(list, random) {
    function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
    return list.length < 4 ? [] : shuffle(list).map(function (r) {
      var others = []; shuffle(list).forEach(function (o) { if (others.length < 3 && o.name !== r.name && others.indexOf(o.name) === -1) others.push(o.name); });
      return { row: r, names: shuffle(others.concat(r.name)) };
    });
  }
  function initials(name) { var w = noSuffix(name).split(' '); return (w[0].charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase(); }

  global.PortalBrothers = { rows: rows, groups: groups, matches: matches, practice: practice, initials: initials, HERE: HERE };
  if (!global.document || !global.PortalAuth) return;

  // ── The page ──
  var A = global.PortalAuth, db, all = [], me = null, photos = {}, watcher = null, game = null, ROUND = 10;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function link(href, text) { var a = el('a', 'tap', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }

  /** The photo as a data address, '' without one: from the semester update, else from the Family Tree. */
  function photoOf(r) {
    if (!photos[r.uid]) {
      var one = function (p) { return db.ref(p).once('value').then(function (s) { var v = s.val(); return v && global.PortalPhotos.isPhotoData(v.data) ? v.data : ''; }, function () { return ''; }); };
      photos[r.uid] = one('memberPhotos/' + r.uid).then(function (d) { return d || (r.treePhoto ? one('familyTree/photos/' + r.treeId) : ''); });
    }
    return photos[r.uid];
  }
  function frame(r, cls) { var f = el('span', 'br-photo' + (cls ? ' ' + cls : '')); f.setAttribute('aria-hidden', 'true'); f.appendChild(el('span', 'br-initials', initials(r.name))); return f; }
  function fill(f, r) {
    return photoOf(r).then(function (d) {
      if (!d) return; var img = el('img'); img.alt = '';
      img.addEventListener('error', function () { f.textContent = ''; f.appendChild(el('span', 'br-initials', initials(r.name))); });
      img.src = d; f.textContent = ''; f.appendChild(img);
    });
  }
  function soon(f, r) {
    if (!watcher) { fill(f, r); return; }
    f.brRow = r; watcher.observe(f);
  }

  function draw() {
    var q = $('br-find').value, by = $('br-by').value, list = all.filter(function (r) { return matches(r, q); }), gs = groups(list, by), box = $('br-list'), n = 0;
    if (watcher) watcher.disconnect();
    box.textContent = '';
    gs.forEach(function (g) {
      if (g.title) box.appendChild(el('h2', 'br-group', g.title));
      var ul = el('ul', 'br-grid');
      g.rows.forEach(function (x) {
        n++;
        var li = el('li'), b = el('button', 'br-person'), f = frame(x.row); b.setAttribute('type', 'button');
        b.appendChild(f); b.appendChild(el('span', 'br-name', x.row.name));
        if (x.line) b.appendChild(el('span', 'br-line', x.line));
        if (x.row.note && x.row.status !== 'pnm') b.appendChild(el('span', 'br-note', x.row.note));
        b.addEventListener('click', function () { open(x.row); });
        li.appendChild(b); ul.appendChild(li); soon(f, x.row);
      });
      box.appendChild(ul);
    });
    $('br-count').textContent = !n ? by === 'position' && list.length ? q.trim() ? 'Nobody who matches holds a position. Sort by last name to see them.' : 'No positions are entered yet.' : 'Nobody matches. Try a last name, a major or a class.' : by === 'position' ? n + (n === 1 ? ' position' : ' positions') : n === all.length ? n + ' in the chapter' : n + ' of ' + all.length;
  }

  function open(r) {
    var d = $('br-card'), body = $('br-card-body'), f = frame(r, 'br-photo--big'), dl = el('dl', 'br-facts');
    function fact(k, v) { if (!v) return; dl.appendChild(el('dt', '', k)); dl.appendChild(el('dd', '', v)); }
    body.textContent = ''; body.appendChild(f); fill(f, r);
    $('br-card-name').textContent = r.name;
    fact('Position', r.positions.map(function (p) { return p.label; }).join(', ')); fact('Class', r.cls); fact('This semester', r.note); fact('Major', r.major); fact('Minor', r.minor); fact('Graduation', r.grad); fact('Big', r.big); fact('Technical societies', r.societies);
    body.appendChild(dl);
    if (r.bio) body.appendChild(el('p', 'br-bio', r.bio));
    if (r.linkedin || r.resumeUrl) { var p = el('p', 'br-links'); if (r.linkedin) p.appendChild(link(r.linkedin, 'LinkedIn')); if (r.resumeUrl) p.appendChild(link(r.resumeUrl, 'Resume')); body.appendChild(p); }
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  function close() { var d = $('br-card'); if (d.close) d.close(); else d.removeAttribute('open'); }

  // Name practice: ten photos with four names each. Nothing is stored and nobody else sees it.
  function start() {
    game = { left: practice(all.filter(function (r) { return !me || r.uid !== me.uid; }), Math.random), right: 0, asked: 0 };
    $('br-browse').classList.add('hidden'); $('br-practice').classList.remove('hidden');
    ask();
  }
  function stop() { game = null; $('br-practice').classList.add('hidden'); $('br-browse').classList.remove('hidden'); $('br-start').focus(); }
  function ask() {
    var mine = game, q = game.asked < ROUND ? game.left.shift() : null, box = $('br-question'), done = game.asked; box.textContent = '';
    $('br-next').classList.add('hidden');
    if (!q) {
      $('br-said').textContent = done ? game.right + ' of ' + done + ' right.' : 'There are not enough photos to practice with yet.';
      $('br-next').textContent = 'Again'; $('br-next').classList.toggle('hidden', !done); if (done) $('br-next').focus(); game.over = true; return;
    }
    game.over = false; $('br-said').textContent = 'Loading\u2026';
    photoOf(q.row).then(function (d) { if (game !== mine) return; if (d) show(q); else ask(); });   // no photo: the next one
  }
  function show(q) {
    var box = $('br-question'); game.asked++;
    var f = frame(q.row, 'br-photo--big'); f.textContent = ''; box.appendChild(f); fill(f, q.row);
    $('br-said').textContent = 'Who is this? ' + game.asked + ' of ' + Math.min(ROUND, game.asked + game.left.length);
    var names = el('div', 'br-names');
    q.names.forEach(function (name) {
      var b = el('button', 'btn secondary', name); b.setAttribute('type', 'button');
      b.addEventListener('click', function () {
        var ok = name === q.row.name; if (ok) game.right++;
        names.querySelectorAll('button').forEach(function (x) { x.disabled = true; if (x.textContent === q.row.name) x.classList.add('br-right'); else if (x === b) x.classList.add('br-wrong'); });
        var more = [q.row.cls, q.row.major].filter(Boolean).join(', ');
        $('br-said').textContent = (ok ? 'Right: ' : 'That is ') + q.row.name + (more ? ' (' + more + ')' : '') + '.';
        $('br-next').textContent = game.left.length && game.asked < ROUND ? 'Next' : 'See how you did'; $('br-next').classList.remove('hidden'); $('br-next').focus();
        if ($('br-said').scrollIntoView) $('br-said').scrollIntoView({ block: 'nearest' });   // a short screen went down to Next: the answer stays in sight
      });
      names.appendChild(b);
    });
    box.appendChild(names); names.children[0].focus();
    if (game.left.length && game.asked < ROUND) photoOf(game.left[0].row);   // the next photo, so it is there at once
  }

  A.requireAuth({ page: 'brothers' }).then(function (profile) {
    if (!profile || profile.role === 'pending') return;
    if (!A.isMember(profile)) { global.location.href = '/portal'; return; }
    me = profile; db = global.PortalOps.db; A.initNav(profile);
    if (global.IntersectionObserver) watcher = new global.IntersectionObserver(function (seen) { seen.forEach(function (e) { if (e.isIntersecting) { watcher.unobserve(e.target); fill(e.target, e.target.brRow); } }); }, { rootMargin: '300px' });
    function read(p, must) { return db.ref(p).once('value').then(function (s) { return s.val(); }, function (err) { if (must) throw err; return null; }); }
    return Promise.all([read('directory', true), read('memberProfiles'), read('familyTree/members'), read('familyTree/meta/classes'), global.PortalOps.loadSettings()]).then(function (r) {
      all = rows({ directory: r[0], profiles: r[1], members: r[2], classes: Array.isArray(r[3]) && r[3].length ? r[3] : T.DEFAULT_CLASSES, settings: r[4] });
      $('page-status').textContent = '';
      $('br-browse').classList.remove('hidden');
      $('br-start').classList.toggle('hidden', all.length < 5);
      $('br-find').addEventListener('input', draw); $('br-by').addEventListener('change', draw);
      $('br-start').addEventListener('click', start); $('br-stop').addEventListener('click', stop);
      $('br-next').addEventListener('click', function () { if (game.over) start(); else ask(); });
      $('br-close').addEventListener('click', close); $('br-card').addEventListener('click', function (e) {   // beside the card, not its own blank space, nor the second click of the double click that opened it
        var b = $('br-card').getBoundingClientRect();
        if (e.target === $('br-card') && !(e.detail > 1) && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) close();
      });
      draw();
    });
  }).catch(function (err) { console.error('Brothers:', err); $('page-status').textContent = 'Could not load the brothers. Reload the page to try again.'; });
})(typeof window !== 'undefined' ? window : this);
