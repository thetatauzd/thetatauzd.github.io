/**
 * The officer part of Portal home. A chair who runs one part of the site (service hours, PD hours, the Event timer) gets
 * a maroon card at the top of the page with a big button to it and how many entries are waiting. Exec and admins open
 * most or all Chapter Ops pages: the same card has their excuses, attendance and demerits, and the whole list stays
 * lower on the page (Officer tools). A brother gets neither.
 */
(function (global) {
  'use strict';

  function $(id) { return document.getElementById(id); }

  /**
   * What each page has waiting: its database node, and how to count it. before: the page also lists the semester before
   * (excuses never carry over, and attendance is taken in its own semester).
   */
  var QUEUES = {
    'service': { node: 'service', before: true, text: ' to review' },
    'pd-hours': { node: 'pdHours', before: true, text: ' to review' },
    'standards-board#excuses': { node: 'excuses', text: ' to review' },
    'attendance': { node: 'events', text: ' to take', count: function (events) { return global.OpsCore.rollToTake(events, global.OpsCore.ymd(new Date())); } }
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

  /** The whole list, one row for each Chapter Ops page he can open. */
  function renderList(items) {
    $('officer-links').innerHTML = '';
    items.forEach(function (it) { $('officer-links').appendChild(link(it)); });
    $('officer-card').classList.remove('hidden');
  }

  function titleFor(profile, settings, pages) {
    var perms = pages.reduce(function (all, it) { return all.concat(it.perm || []); }, []);
    return global.OpsCore.positionsWithPages(profile.positions, settings, perms).join(' and ') || 'Your officer pages';
  }

  function setNote(note, text, waiting) {
    note.textContent = text;
    note.className = 'chair-page-note' + (waiting ? ' waiting' : '');
  }

  /**
   * Fills in what is waiting. When this semester cannot be read or counted the button says nothing about it, never "Nothing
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
    function count(t) { return global.PortalOps.db.ref(queue.node + '/' + t).once('value').then(function (s) { return (queue.count || C.pendingCount)(s.val()); }); }
    Promise.all([count(term), prev ? count(prev).catch(function () { return 0; }) : 0]).then(function (n) {
      var total = n[0] + n[1];
      if (n[0] === null) { setNote(note, ''); return; }
      setNote(note, total ? total + queue.text : 'Nothing waiting', total > 0);
    }).catch(function () { setNote(note, ''); });
  }

  /** title: a fixed one; without it the card is named after his positions. */
  function renderCard(profile, pages, guide, title) {
    var notes = {};
    $('chair-title').textContent = title || titleFor(profile, {}, pages);   // the built-in names at once; Chapter Settings may have renamed one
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
    $('chair-card').classList.remove('hidden');
    global.PortalOps.loadSettings().then(function (settings) {
      if (!title) $('chair-title').textContent = titleFor(profile, settings, pages);
      pages.forEach(function (it) { countWaiting(it.href, notes[it.href], settings); });
    }).catch(function () { pages.forEach(function (it) { setNote(notes[it.href], ''); }); });
  }

  function render(profile) {
    if (!PortalAuth.isOfficer(profile)) return;
    var items = PortalAuth.visibleNav('ops', profile).filter(function (it) { return it.href; }), pages = PortalAuth.chairPages(profile);
    if (pages.length) { renderCard(profile, pages, items.filter(function (it) { return it.officer; })[0]); return; }
    if (items.length) renderList(items);
    pages = PortalAuth.standardsPages(profile);
    if (pages.length) renderCard(profile, pages, null, 'Standards and attendance');   // the guide is on the list
  }

  global.PortalHomeOfficer = { render: render };
})(typeof window !== 'undefined' ? window : this);
