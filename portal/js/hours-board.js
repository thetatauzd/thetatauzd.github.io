/**
 * The leaderboards (service-board.html and pd-board.html; data-board on #sb-body says which): the ten people with the most
 * approved hours and the average of each pledge class, as the chairs show it in chapter. It reads the finished board
 * (serviceBoard/{term} or pdBoard/{term}, OpsCore.hoursBoard), which is counted again whenever hours are approved, so
 * nobody's low hours are ever sent to this page. "Show on the big screen" hides everything else and fills the screen.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth;
  /**
   * What differs between the two. first(settings): the first term with these hours; mine(entries, term): his own approved
   * hours; chair: who counts the board, and where; done(): what "met" means in the semester shown; none: why somebody has none, when it is not
   * because he sent none, or ''.
   */
  var KINDS = {
    service: { page: 'service-board', node: 'serviceBoard', hours: 'service', first: function () { return 'F26'; }, chair: 'the Service Chair has opened the Review service hours page',
      mine: function (v, t) { return C.serviceSummary(v, settings, { term: t }).approvedHours; }, done: function () { return 'have all their hours' + (C.termSettings(settings, term).policy.service.eventsRequired > 0 ? ' and events' : ''); },
      none: function () { return C.pledgeHoursElsewhere(me, term) && (me.status !== 'pnm' || term === now) ? 'The hours of the ' + C.termName(term) + ' pledges were kept on a separate list, not here.' : ''; } },
    pd: { page: 'pd-board', node: 'pdBoard', hours: 'pdHours', first: function (s) { return s.policy.pd.fromTerm; }, chair: 'the PD Chair has opened the Review PD hours page',
      mine: function (v, t) { return C.pdSummary(v, settings, { term: t }).approvedHours; }, done: function () { return 'have all their PD hours'; },
      none: function () { return C.pledgeRules(me, term) ? 'You owe no PD hours in the semester you pledge.' : ''; } }
  };
  var K = KINDS[$('sb-body').getAttribute('data-board')], db = null, me = null, names = {}, settings = null, now = null, term = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function hours(n) { return n + (n === 1 ? ' hour' : ' hours'); }
  function read(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }

  /** The table of people. b.top: only people who are still in the directory (show). */
  function drawPeople(b) {
    var rows = b.top, place = C.places(rows), most = rows.length ? rows[0].hours : 0, table = $('sb-top');
    table.textContent = ''; table.classList.toggle('hidden', !rows.length);
    if (!rows.length) return;
    var head = el('tr');
    [['Place', 'sb-place'], ['Name', '']].concat(b.split ? [['Internal', 'sb-num sb-kind'], ['External', 'sb-num sb-kind']] : [], [['Hours', 'sb-num']]).forEach(function (h) { var th = el('th', h[1], h[0]); th.setAttribute('scope', 'col'); head.appendChild(th); });
    var top = el('thead'), body = el('tbody'); top.appendChild(head); table.appendChild(top); table.appendChild(body);
    rows.forEach(function (r, i) {
      var tr = el('tr', (place[i] <= 3 ? 'sb-first' : '') + (r.uid === me.uid ? ' sb-me' : '')), who = el('td', 'sb-who'), bar = el('span', 'sb-bar'), fill = el('span');
      var at = el('td', 'sb-place'), marked = r.internal || r.external; at.appendChild(el('span', '', place[i])); tr.appendChild(at);
      who.appendChild(el('span', 'sb-name', names[r.uid])); if (r.group) who.appendChild(el('span', 'sb-group', r.group === 'Pledges' ? 'Pledge' : r.group));
      if (b.split && marked) who.appendChild(el('span', 'sb-split', (r.internal || 0) + ' internal, ' + (r.external || 0) + ' external'));   // a phone has no room for the two columns
      bar.setAttribute('aria-hidden', 'true'); fill.style.width = Math.max(2, Math.round(r.hours / most * 100)) + '%'; bar.appendChild(fill); who.appendChild(bar);
      tr.appendChild(who);
      if (b.split) { tr.appendChild(el('td', 'sb-num sb-kind', marked ? r.internal || 0 : '—')); tr.appendChild(el('td', 'sb-num sb-kind', marked ? r.external || 0 : '—')); }
      tr.appendChild(el('td', 'sb-num sb-total', r.hours));
      body.appendChild(tr);
    });
  }

  function drawClasses(b) {
    var ol = $('sb-classes'); ol.textContent = '';
    b.classes.forEach(function (g) {
      var li = el('li'); li.appendChild(el('span', 'sb-class', g.name)); li.appendChild(el('span', 'sb-people-n', g.people + ' people')); li.appendChild(el('strong', '', g.each)); ol.appendChild(li);
    });
    $('sb-classes-card').classList.toggle('hidden', !b.classes.length);
  }

  /** The line about the reader himself. sum: his own approved hours, null when they could not be read. */
  function mineText(b, sum) {
    if (sum === null) return '';
    var rows = b.top, at = rows.map(function (r) { return r.uid; }).indexOf(me.uid), last = rows[rows.length - 1];
    if (!sum && K.none()) return K.none();
    if (at !== -1) return 'You have ' + hours(sum) + ', number ' + C.places(rows)[at] + '.';
    var have = sum ? 'You have ' + hours(sum) + ' approved.' : 'You have no approved hours ' + (term === now ? 'yet.' : 'that semester.');
    return have + (rows.length >= C.BOARD_TOP && last.hours > sum ? ' Number ' + C.places(rows)[rows.length - 1] + ' has ' + last.hours + '.' : '');
  }

  /** The lines under the table. saved: the board of the term, null when nobody has counted it yet. */
  function noteText(saved, b) {
    if (!saved) return 'The hours of ' + C.termName(term) + ' have not been counted yet. They show here once ' + K.chair + '.';
    if (!b.last) return 'No approved hours yet in ' + C.termName(term) + '.';
    return [b.tied ? b.tied + ' more ' + (b.tied === 1 ? 'has ' : 'have ') + hours(b.last.hours) + ' too.' : '',
      b.hours ? 'About ' + hours(b.hours) + ' approved in all.' : '',
      b.owing ? (b.met || 0) + ' of ' + b.owing + ' ' + K.done() + '.' : ''].filter(Boolean).join(' ');
  }

  function draw(saved, sum) {
    var all = C.boardList((saved || {}).top), b = Object.assign({}, saved, { last: all[all.length - 1], top: all.filter(function (r) { return names[r.uid]; }), classes: C.boardList((saved || {}).classes) });
    drawPeople(b); drawClasses(b); $('sb-mine').textContent = mineText(b, sum); $('sb-note').textContent = noteText(saved, b);
  }

  function show(t) {
    term = t; $('sb-term').textContent = C.termName(t); $('page-status').textContent = 'Loading…';
    draw({}, null); $('sb-note').textContent = '';   // nothing of the semester shown before
    var mine = read(K.hours + '/' + t + '/' + me.uid).then(function (v) { return C.round2(K.mine(v, t)); }, function () { return null; });
    return Promise.all([read(K.node + '/' + t), mine]).then(function (r) {
      if (term !== t) return;   // another semester was picked meanwhile
      draw(r[0], r[1]); $('page-status').textContent = ''; $('sb-body').classList.remove('hidden');
    }, function (err) { if (term === t) throw err; });
  }

  // ── The big screen ──

  function big(on) {
    document.body.classList.toggle('sb-big', on);
    var root = document.documentElement;
    if (on && root.requestFullscreen) { var p = root.requestFullscreen(); if (p && p.catch) p.catch(function () {}); }   // refused: it still fills the window
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    (on ? $('sb-close') : $('sb-show')).focus();
  }

  A.requireAuth({ page: K.page }).then(function (profile) {
    if (!profile || profile.role === 'pending') return;
    if (!A.isMember(profile)) { global.location.href = '/portal'; return; }
    me = profile; db = global.PortalOps.db; A.initNav(profile);
    return Promise.all([global.PortalOps.loadSettings(), global.PortalOps.loadDirectory()]).then(function (r) {
      settings = r[0]; Object.keys(r[1]).forEach(function (uid) { names[uid] = (r[1][uid] || {}).name || ''; });
      now = global.PortalOps.currentTerm();
      var from = K.first(settings), before = C.prevTerm(now), terms = [now].concat(before && C.fromTermOn(from, before) ? [before] : []);
      if (!C.fromTermOn(from, now)) {   // PD hours before their first semester, or switched off
        $('page-status').textContent = C.TERM_RE.test(String(from)) ? 'PD hours start in ' + C.termName(from) + '. The leaderboard starts with them.' : 'PD hours are switched off.';
        return;
      }
      terms.forEach(function (t) { var o = el('option', '', C.termName(t)); o.value = t; $('sb-which').appendChild(o); });
      $('sb-which').value = now; $('sb-pick').classList.toggle('hidden', terms.length < 2);
      $('sb-which').addEventListener('change', function () { show(this.value).catch(failed); });
      $('sb-show').addEventListener('click', function () { big(true); }); $('sb-close').addEventListener('click', function () { big(false); });
      document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && document.body.classList.contains('sb-big')) big(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('sb-big')) big(false); });
      return show(now);
    });
  }).catch(failed);
  function failed(err) { console.error('Leaderboard:', err); $('page-status').textContent = 'Could not load the leaderboard. Reload the page to try again.'; }
})(typeof window !== 'undefined' ? window : this);
