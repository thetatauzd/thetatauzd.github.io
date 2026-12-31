/**
 * The officer part of Home. A chair who runs one part of the site (service hours, PD hours, the Event timer) gets
 * a maroon card at the top of the page with a big button to it and how many entries are waiting. Exec and admins open
 * most or all officer pages: the whole list is lower on the page (Officer tools, js/home-lists.js), and the Regent,
 * Vice-Regent, Standards Chair, Scribe and Treasurer also get the card, with their own job on it. A brother gets neither.
 * Above all of it, for whoever may start a semester: one line while the new one is due and has not been started; and for an
 * admin, a button back into a vote started on this computer that is still running.
 */
(function (global) {
  'use strict';

  function $(id) { return document.getElementById(id); }

  /** The pages with entries to review: the database node. before: the page also lists the semester before (excuses never carry over). */
  var QUEUES = {
    'service': { node: 'service', before: true },
    'pd-hours': { node: 'pdHours', before: true },
    'standards-board#excuses': { node: 'excuses' }
  };

  function link(it, cls) {
    var a = document.createElement('a'), name = document.createElement('span');
    a.href = it.href;
    if (/^https:/.test(it.href)) { a.target = '_blank'; a.rel = 'noopener'; }
    if (cls) a.className = cls;
    name.textContent = it.home || it.label;
    a.appendChild(name);
    return a;
  }

  /** The names of the positions behind these buttons. */
  function titleFor(positions, settings, pages) {
    var perms = pages.reduce(function (all, it) { return all.concat(it.perm || []); }, []);
    return global.OpsCore.positionsWithPages(positions, settings, perms).join(' and ') || 'Your officer pages';
  }

  function setNote(note, text, waiting) {
    note.textContent = text;
    note.className = 'chair-page-note' + (waiting ? ' waiting' : '');
  }

  /**
   * Fills in what is waiting. When this semester cannot be read the button says nothing about it, never "Nothing
   * waiting" on a guess. The semester before counts as none when it cannot be read, as on the review pages.
   */
  function countWaiting(href, note, settings) {
    var C = global.OpsCore, term = global.PortalOps.currentTerm(), queue = QUEUES[href], prev = queue && queue.before && C.prevTerm(term);
    if (!queue) return;
    if (href === 'pd-hours' && !C.pdApplies(settings, term)) {
      var from = String(settings.policy.pd.fromTerm);
      setNote(note, C.TERM_RE.test(from) && C.termOrder(from, term) > 0 ? 'Starts in ' + C.termName(from) : '');
      return;
    }
    function count(t) { return global.PortalOps.db.ref(queue.node + '/' + t).once('value').then(function (s) { return C.pendingCount(s.val()); }); }
    Promise.all([count(term), prev ? count(prev).catch(function () { return 0; }) : 0]).then(function (n) {
      var total = n[0] + n[1];
      setNote(note, total ? total + ' to review' : 'Nothing waiting', total > 0);
    }).catch(function () { setNote(note, ''); });
  }

  function renderCard(positions, pages, guide) {
    var notes = {};
    $('chair-title').textContent = titleFor(positions, {}, pages);   // the built-in names at once; Chapter Settings may have renamed one
    $('chair-pages').innerHTML = '';
    pages.forEach(function (it) {
      var a = link(it, 'chair-page'), note = document.createElement('span'), arrow = document.createElement('span');
      setNote(note, QUEUES[it.href] ? 'Checking\u2026' : '');   // holds the line, so the button keeps its height
      a.appendChild(note);
      arrow.className = 'chair-page-arrow';   // its own element: on phones the ::after of a link is its 44px tap area
      arrow.setAttribute('aria-hidden', 'true');
      a.appendChild(arrow);
      notes[it.href] = note;
      $('chair-pages').appendChild(a);
    });
    if (guide) $('chair-guide').setAttribute('href', guide.href);
    $('chair-guide').classList.toggle('hidden', !guide);
    $('chair-jump').classList.toggle('hidden', !!guide);   // without the guide he has the whole list, further down on a phone
    $('chair-card').classList.remove('hidden');
    global.PortalOps.loadSettings().then(function (settings) {
      $('chair-title').textContent = titleFor(positions, settings, pages);
      pages.forEach(function (it) { countWaiting(it.href, notes[it.href], settings); });
    }).catch(function () { pages.forEach(function (it) { setNote(notes[it.href], ''); }); });
  }

  /** Until the new semester is started everything still counts for the old one. Only for those Semester Setup lets start it: settings together with members, or an admin. */
  function remindStart(profile) {
    if (!PortalAuth.hasPerm(profile, 'settings') || !PortalAuth.hasPerm(profile, 'members')) return;
    global.PortalOps.loadSettings().then(function () {
      var C = global.OpsCore, due = C.termDue(global.PortalOps.currentTerm(), new Date());
      if (due) return C.termName(due) + ' has not been started yet.';
      var term = global.PortalOps.currentTerm();
      return global.PortalOps.db.ref('terms/' + term).once('value').then(function (s) {
        var rec = s.val();
        return C.finalizeDue(rec, new Date()) ? C.termName(term) + ' ended on ' + C.fmtDate(rec.endDate) + '. Finalize it once all service and PD hours are decided.' : '';
      });
    }).then(function (text) {
      if (!text) return;
      $('term-due-text').textContent = text;
      $('term-due').classList.remove('hidden');
    }).catch(function () {});   // without the settings nobody knows which semester is running, so nothing is said
  }

  /** Whoever left Session control during a vote. Only admins can open that page. */
  function remindVote(profile) {
    if (profile.role !== 'admin') return;
    global.PortalRunningVote.find(global.PortalOps.db).then(function (vote) {
      $('running-vote').classList.toggle('hidden', !vote);
      if (!vote) return;
      $('running-vote-text').textContent = global.PortalRunningVote.text(vote);
      $('running-vote-link').setAttribute('href', 'standards#vote=' + vote.sid);
    }).catch(function () {});
  }

  function render(profile) {
    if (!PortalAuth.isOfficer(profile)) return;
    remindStart(profile);
    remindVote(profile);
    // The Back button can bring Home back as it was left: a vote may have started or ended since.
    global.addEventListener('pageshow', function (e) { if (e.persisted) remindVote(profile); });
    var items = PortalAuth.visibleNav('ops', profile).filter(function (it) { return it.href; }), pages = PortalAuth.chairPages(profile);
    if (pages.length) { renderCard(profile.positions, pages, items.filter(function (it) { return it.officer; })[0]); return; }
    pages = PortalAuth.execPages(profile);
    if (!pages.length) return;
    // Every exec position opens every page, so the card is named after the ones these buttons belong to. The guide is on the list.
    var named = {};
    Object.keys(PortalAuth.EXEC_PAGES).forEach(function (key) {
      if ((profile.positions || {})[key] && pages.some(function (it) { return PortalAuth.EXEC_PAGES[key].indexOf(it.href) !== -1; })) named[key] = true;
    });
    renderCard(named, pages);
  }

  global.PortalHomeOfficer = { render: render };
})(typeof window !== 'undefined' ? window : this);
