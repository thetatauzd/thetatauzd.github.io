/**
 * Service leaderboard: the ten people with the most approved service hours and the average of each pledge class, as the
 * Service Chairs show it in chapter. It reads the finished board (serviceBoard/{term}, OpsCore.serviceBoard), which is
 * counted again whenever hours are approved, so nobody's low hours are ever sent to this page. "Show on the big screen"
 * hides everything else and fills the screen.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth;
  var FIRST_TERM = 'F26';   // no hours on the site before it
  var db = null, me = null, names = {}, settings = null, now = null, term = null;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function list(v) { return Array.isArray(v) ? v : C.values(v); }
  function hours(n) { return n + (n === 1 ? ' hour' : ' hours'); }
  function read(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }

  /** The table of people. Someone who left the chapter's list since is not named. */
  function drawPeople(b) {
    var rows = list(b.top).filter(function (r) { return names[r.uid]; }), place = C.places(rows), most = rows.length ? rows[0].hours : 0, table = $('sb-top');
    table.textContent = ''; table.classList.toggle('hidden', !rows.length);
    if (!rows.length) return 0;
    var head = el('tr');
    [['Place', 'sb-place'], ['Name', '']].concat(b.split ? [['Internal', 'sb-num'], ['External', 'sb-num']] : [], [['Hours', 'sb-num']]).forEach(function (h) { var th = el('th', h[1], h[0]); th.setAttribute('scope', 'col'); head.appendChild(th); });
    var top = el('thead'), body = el('tbody'); top.appendChild(head); table.appendChild(top); table.appendChild(body);
    rows.forEach(function (r, i) {
      var tr = el('tr', (place[i] <= 3 ? 'sb-first' : '') + (r.uid === me.uid ? ' sb-me' : '')), who = el('td', 'sb-who'), bar = el('span', 'sb-bar'), fill = el('span');
      var at = el('td', 'sb-place'); at.appendChild(el('span', '', place[i])); tr.appendChild(at);
      who.appendChild(el('span', 'sb-name', names[r.uid])); if (r.group) who.appendChild(el('span', 'sb-group', r.group === 'Pledges' ? 'Pledge' : r.group));
      bar.setAttribute('aria-hidden', 'true'); fill.style.width = Math.max(2, Math.round(r.hours / most * 100)) + '%'; bar.appendChild(fill); who.appendChild(bar);
      tr.appendChild(who);
      if (b.split) { tr.appendChild(el('td', 'sb-num', r.internal || 0)); tr.appendChild(el('td', 'sb-num', r.external || 0)); }
      tr.appendChild(el('td', 'sb-num sb-total', r.hours));
      body.appendChild(tr);
    });
    return rows.length;
  }

  function drawClasses(b) {
    var ol = $('sb-classes'), all = list(b.classes); ol.textContent = '';
    all.forEach(function (g) {
      var li = el('li'); li.appendChild(el('span', 'sb-class', g.name)); li.appendChild(el('span', 'sb-people-n', g.people + ' people')); li.appendChild(el('strong', '', g.each)); ol.appendChild(li);
    });
    $('sb-classes-card').classList.toggle('hidden', !all.length);
  }

  /** The line about the reader himself. sum: his own approved hours, null when they could not be read. */
  function mineText(b, sum) {
    if (sum === null) return '';
    var rows = list(b.top), at = rows.map(function (r) { return r.uid; }).indexOf(me.uid), last = rows[rows.length - 1];
    if (at !== -1) return 'You have ' + hours(sum) + ', number ' + C.places(rows)[at] + '.';
    var have = sum ? 'You have ' + hours(sum) + ' approved.' : 'You have no approved hours ' + (term === now ? 'yet.' : 'that semester.');
    return have + (rows.length >= C.BOARD_TOP && last && last.hours > sum ? ' Number ' + rows.length + ' has ' + last.hours + '.' : '');
  }

  function show(t) {
    term = t; $('sb-term').textContent = C.termName(t);
    var mine = read('service/' + t + '/' + me.uid).then(function (v) { return C.serviceSummary(v, settings).approvedHours; }, function () { return null; });
    return Promise.all([read('serviceBoard/' + t), mine]).then(function (r) {
      if (term !== t) return;   // another semester was picked meanwhile
      var b = r[0] || {}, n = drawPeople(b);
      drawClasses(b);
      $('sb-mine').textContent = n ? mineText(b, r[1]) : '';
      $('sb-note').textContent = !n ? 'No approved hours yet in ' + C.termName(t) + '.'
        : (b.tied ? b.tied + ' more ' + (b.tied === 1 ? 'has ' : 'have ') + hours(list(b.top)[n - 1].hours) + ' too. ' : '') + hours(b.hours || 0) + ' approved in all. ' + (b.met || 0) + ' of ' + (b.owing || 0) + ' have all their hours and events.';
      $('page-status').textContent = ''; $('sb-body').classList.remove('hidden');
    });
  }

  // ── The big screen ──

  function big(on) {
    document.body.classList.toggle('sb-big', on);
    var root = document.documentElement;
    if (on && root.requestFullscreen) { var p = root.requestFullscreen(); if (p && p.catch) p.catch(function () {}); }   // refused: it still fills the window
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    (on ? $('sb-close') : $('sb-show')).focus();
  }

  A.requireAuth({ page: 'service-board' }).then(function (profile) {
    if (!profile || profile.role === 'pending') return;
    if (!A.isMember(profile)) { global.location.href = '/portal'; return; }
    me = profile; db = global.PortalOps.db; A.initNav(profile);
    return Promise.all([global.PortalOps.loadSettings(), global.PortalOps.loadDirectory()]).then(function (r) {
      settings = r[0]; Object.keys(r[1]).forEach(function (uid) { names[uid] = (r[1][uid] || {}).name || ''; });
      now = global.PortalOps.currentTerm();
      var before = C.prevTerm(now), terms = [now].concat(before && C.termOrder(before, FIRST_TERM) >= 0 ? [before] : []);
      terms.forEach(function (t) { var o = el('option', '', C.termName(t)); o.value = t; $('sb-which').appendChild(o); });
      $('sb-which').value = now; $('sb-pick').classList.toggle('hidden', terms.length < 2);
      $('sb-which').addEventListener('change', function () { show(this.value).catch(failed); });
      $('sb-show').addEventListener('click', function () { big(true); }); $('sb-close').addEventListener('click', function () { big(false); });
      document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && document.body.classList.contains('sb-big')) big(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('sb-big')) big(false); });
      return show(now);
    });
  }).catch(failed);
  function failed(err) { console.error('Service leaderboard:', err); $('page-status').textContent = 'Could not load the leaderboard. Reload the page to try again.'; }
})(typeof window !== 'undefined' ? window : this);
