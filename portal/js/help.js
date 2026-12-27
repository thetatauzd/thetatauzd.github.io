/**
 * Officer help: the steps for each officer (help-guides.js has the text). A guide of the reader's own position comes first.
 * Search looks in every step; help?for=email shows only what is about that page; help#treasurer opens one guide.
 * "Start a new semester" ticks off by itself what the database shows as done. It only reads.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, esc = C.esc, GUIDES = global.HelpGuides, me = null, only = '', filtered = false;
  var RUN_DAYS = 75;   // how long after its first day a semester still counts as the one being started: past the national invoice (March 1, October 15)
  function $(id) { return document.getElementById(id); }
  function show(el, on) { el.classList.toggle('hidden', !on); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }

  /**
   * The semester that "Start a new semester" is about: the next one, or the running one until RUN_DAYS after its first day,
   * because half of the steps come after Start. { next, last, started }
   */
  function semesterRun(now, rec, today) {
    var start = (rec || {}).startDate, until = start ? new Date(start + 'T12:00:00') : null;
    if (until) until.setDate(until.getDate() + RUN_DAYS);
    return until && C.ymd(today) <= C.ymd(until) ? { next: now, last: C.prevTerm(now), started: true } : { next: C.nextTerm(now), last: now, started: false };
  }

  /** The events of a semester are on the site: read in from the calendar, or a list made by hand. One added at the first chapter is not that. */
  function scheduled(events) {
    var ids = Object.keys(events || {});
    return ids.length >= 5 || ids.some(function (id) { return !!events[id].cal; });
  }

  /** One step as HTML: **a button**, [a page](page), and the names of the semesters. */
  function mark(text, names) {
    return esc(text).replace(/\{(now|next|last)\}/g, function (m, k) { return esc(names[k]); })
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, label, to) {
        return '<a href="' + to + '"' + (/^https:/.test(to) ? ' target="_blank" rel="noopener"' : '') + '>' + label + '</a>';
      });
  }

  /** The menu entry of a page: its name, and whether this person has it. null for a page in no menu. */
  function menuPage(href) {
    var found = null;
    ['me', 'ops', 'admin'].forEach(function (group) {
      var it = PortalAuth.NAV[group].filter(function (x) { return x.href === href || x.also === href; })[0];
      if (it) found = { label: it.label, mine: (group !== 'admin' || me.role === 'admin') && PortalAuth.visibleNav(group, me).indexOf(it) !== -1 };
    });
    return found;
  }

  function taskHtml(t, names, no) {
    var page = t.page && menuPage(t.page.split('#')[0]), done = t.done && names.done && names.done[t.done];
    var words = plain([t.title, t.by || ''].concat(t.steps, t.notes || []).map(function (x) { return mark(x, names).replace(/<[^>]*>/g, ''); }).join(' '));
    return '<details class="help-task" data-page="' + esc((t.page || '').split('#')[0]) + '" data-words="' + words + '"><summary>' +
      (no ? '<span class="step-num' + (done ? ' help-done' : '') + '" aria-hidden="true">' + (done ? '✓' : no) + '</span>' : '') +
      '<span class="help-title">' + mark(t.title, names) + (t.by ? ' <span class="help-by">' + esc(t.by) + '</span>' : '') + '</span>' +
      (done ? '<span class="chip chip--good">Done</span>' : '') + '</summary><div class="help-body">' +
      '<ol>' + t.steps.map(function (s) { return '<li>' + mark(s, names) + '</li>'; }).join('') + '</ol>' +
      ((t.notes || []).length ? '<ul class="help-notes">' + t.notes.map(function (s) { return '<li>' + mark(s, names) + '</li>'; }).join('') + '</ul>' : '') +
      (!page ? '' : page.mine ? '<a class="btn secondary btn-small" href="' + esc(t.page) + '">Open ' + esc(page.label) + '</a>'
        : '<p class="step-hint">' + esc(page.label) + ' is not in your menu: an officer who has it does this.</p>') + '</div></details>';
  }

  function guideHtml(g, names, open) {
    var run = g.id === 'semester';
    return '<details class="portal-card card-collapse help-guide" id="' + g.id + '"' + (open ? ' open' : '') + '><summary><h2>' + esc(run ? 'Start ' + names.next : g.title) + '</h2></summary>' +
      g.tasks.map(function (t, i) { return taskHtml(t, names, run ? i + 1 : 0); }).join('') + '</details>';
  }

  /** The guides in the order this person needs them: their own, the other officers', and what to do when something is wrong. */
  function groups(profile) {
    var held = profile.positions || {}, mine = GUIDES.filter(function (g) { return g.who.some(function (p) { return held[p]; }); });
    return [{ title: 'Your part', list: mine },
      { title: mine.length ? 'Other officers' : 'Officers', list: GUIDES.filter(function (g) { return g.who.length && mine.indexOf(g) === -1; }) },
      { title: 'The site', list: GUIDES.filter(function (g) { return !g.who.length; }) }].filter(function (x) { return x.list.length; });
  }

  function draw(names, run) {
    var list = groups(me), one = list[0].title === 'Your part' && list[0].list.length === 1;
    $('help-guides').innerHTML = list.map(function (x, i) {
      return '<section class="help-group"><h2 class="help-group-title">' + x.title + '</h2>' +
        x.list.map(function (g) { return guideHtml(g, g.id === 'semester' ? run : names, one && !i); }).join('') + '</section>';
    }).join('');
    $('help-nav').innerHTML = list.map(function (x) {
      return '<p>' + x.title + '</p><ul>' + x.list.map(function (g) { return '<li><a href="#' + g.id + '">' + esc(g.id === 'semester' ? 'Start ' + run.next : g.title) + '</a></li>'; }).join('') + '</ul>';
    }).join('');
  }

  function plain(s) { return String(s).toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim(); }

  /** Shows only the tasks with every typed word in them, or those about one page. Nothing typed: everything, open as it was before. */
  function filter() {
    var words = plain($('help-q').value).split(' ').filter(Boolean), on = words.length > 0 || !!only, hits = [];
    if (on && !filtered) each('#help-guides details', function (el) { el.wasOpen = el.open; });
    each('.help-task', function (el) {
      var text = plain(el.closest('.help-guide').querySelector('h2').textContent) + ' ' + el.getAttribute('data-words');
      var hit = words.length ? words.every(function (w) { return text.indexOf(w) !== -1; }) : !only || el.getAttribute('data-page') === only;
      show(el, hit);
      if (on) el.open = false;
      if (hit) hits.push(el);
    });
    if (on && hits.length < 3) hits.forEach(function (el) { el.open = true; });
    each('.help-guide', function (el) {
      var any = !on || hits.some(function (t) { return el.contains(t); });
      show(el, any); if (on) el.open = any;
    });
    if (!on && filtered) each('#help-guides details', function (el) { el.open = el.wasOpen; });
    filtered = on;
    each('.help-group', function (el) { show(el, !on || hits.some(function (t) { return el.contains(t); })); });
    show($('help-nav'), !on); show($('help-hint'), !on); show($('help-only'), on);
    var page = only && menuPage(only);
    $('help-only-text').textContent = !on ? '' : !hits.length ? 'Nothing found. Try another word, or ask the Technology Chair.'
      : words.length ? (hits.length === 1 ? '1 answer.' : hits.length + ' answers.') : 'Only what is about ' + (page ? page.label : 'that page') + '.';
  }

  /** help#treasurer: opens that guide. The ones that are open stay open, so Back leads to the place the reader came from. */
  function openHash() {
    var el = /^#[a-z-]+$/.test(location.hash) && $(location.hash.slice(1));
    if (!el || !el.classList.contains('help-guide')) return;
    clear(); el.open = true; el.scrollIntoView();
  }
  function clear() { only = ''; $('help-q').value = ''; filter(); }

  function init() {
    PortalAuth.requireAuth({ page: 'help' }).then(function (profile) {
      if (!profile) return null;
      me = profile; PortalAuth.initNav(profile);
      if (!PortalAuth.isOfficer(me)) { $('page-status').textContent = 'This page is for officers.'; return null; }
      return PortalOps.loadSettings().then(function () {
        var now = PortalOps.currentTerm(), db = PortalOps.db;
        return db.ref('terms/' + now).once('value').then(function (s) {
          var run = semesterRun(now, s.val(), new Date());
          function has(path) { return db.ref(path).once('value').then(function (v) { return v.val(); }); }
          return Promise.all([has('updateWindows/' + run.next), run.started ? has('events/' + run.next) : null]).then(function (r) {
            run.done = { window: !!(r[0] && r[0].opensAtMs <= Date.now()), start: run.started, events: scheduled(r[1]), dues: run.started && !!(s.val() || {}).duesChargedAt };
            return run;
          }).catch(function () { return run; });   // the steps matter, the ticks are extra
        }).then(function (run) {
          run.next = C.termName(run.next); run.last = C.termName(run.last); run.now = C.termName(now);
          draw({ now: C.termName(now), next: C.termName(C.nextTerm(now)), last: C.termName(C.prevTerm(now)) }, run);
          var asked = new URLSearchParams(location.search).get('for');
          only = GUIDES.some(function (g) { return g.tasks.some(function (t) { return (t.page || '').split('#')[0] === asked; }); }) ? asked : '';
          filter();
          $('help-q').addEventListener('input', filter);
          $('help-all').addEventListener('click', clear);
          global.addEventListener('hashchange', openHash);
          $('page-body').addEventListener('click', function (e) {   // the address is that guide already: no hashchange comes
            var link = e.target.closest('a');
            if (link && link.getAttribute('href') === location.hash) openHash();
          });
          show($('page-status'), false); show($('page-body'), true);
          openHash();
        });
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
