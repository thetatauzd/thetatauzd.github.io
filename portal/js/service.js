/**
 * Review service hours, the Community Service Chair's page: review submissions,
 * track everyone's progress against the requirement, see each week's hours,
 * and credit hours in bulk for events the committee ran. Service events are
 * not kept on the site: a name is typed wherever one is needed. What this page
 * shares with Review PD hours is in review-card.js.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var Card = global.PortalReview;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, term = null, book = null, weekStart = null;   // book: the hours (PortalReview.book)

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { return book.name(uid); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function isPnm(uid) { return (book.all.directory[uid] || {}).status === 'pnm'; }
  function pnmChip(uid) { return isPnm(uid) ? pill('PNM') : ''; }
  /** In the term they pledged: any non-pledge status with pledgedIn set to this term (a co-op too); they owe the pledge hours (OpsCore.pledgeRules). */
  function isNewBrother(uid) { var d = book.all.directory[uid] || {}; return d.status !== 'pnm' && C.pledgeRules(d, term); }

  // ── Review queue ──

  // A photoUrl is typed by whoever sent it (old entries only): a link only for http(s), anything else is plain text.
  function photoLink(url) {
    if (!url) return '';
    return (/^https?:\/\//i.test(String(url)) ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">Photo link</a>' : 'Photo link: ' + esc(url));
  }
  /** What to put in "Internal or external?": what was picked when it was sent, else what an approved entry for the same event says, else nothing. */
  function kindFor(entry) {
    if (C.serviceKind(entry.kind)) return entry.kind;
    var key = C.nameKey(entry.eventName), found = '', now = book.of(term);
    Object.keys(now).forEach(function (uid) {
      C.values(now[uid]).forEach(function (e) { if (e.status === 'approved' && C.serviceKind(e.kind) && C.nameKey(e.eventName) === key) found = e.kind; });
    });
    return found;
  }
  /** A semester that asks for a number of service events (Fall 2026). In any other nobody is asked whether hours count as one. */
  function asksEvents(t) { return book.settings(t).policy.service.eventsRequired > 0; }
  /** What the "counts as a service event" box in el says, to save with the hours; nothing where there is no box. */
  function eventMark(el) { var box = el.querySelector('.rv-counts'); return box ? { countsAsEvent: box.checked } : {}; }

  function showTotals(card) {
    var uid = card.getAttribute('data-uid'), t = card.getAttribute('data-term');
    var note = !C.pledgeHoursElsewhere(book.all.directory[uid], t) ? ''
      : (book.of(t)[uid] || {}).sheet_new_brother_total_f26 ? 'The hours on the Service Chair\'s ' + C.termName(t) + ' sheet are already in here as one total. Approve only what was not on it.' : 'On the site only: the pledge hours of ' + C.termName(t) + ' were kept on a separate list.';
    Card.drawTotals(card, Object.assign({ kind: Card.kind(card) }, eventMark(card)), C.serviceSummary, C.owesHours, note);
  }

  /** Next to a name: a pledge, and a late entry's semester. */
  function chips(e) { return pnmChip(e.uid) + (e.term !== term ? pill(book.label(e.term), 'warn') : ''); }
  function renderReview() {
    Card.drawPending(function (e) {
      var proof = [e.vouchedBy ? 'Vouched by ' + esc(e.vouchedBy) : '', e.description ? esc(e.description) : ''].filter(Boolean).join(' · ');
      return { chips: chips(e), date: fmtDate(e.date), title: e.eventName || '', facts: [photoLink(e.photoUrl), proof, e.photoUrl ? '' : Card.noProof(e)], kind: kindFor(e),
        extra: asksEvents(e.term) ? '<label class="check-line"><input type="checkbox" class="rv-counts" checked> Counts as a service event</label>' : '' };
    });
  }

  /** Approve or Deny was pressed. v: 'approved' or 'denied'. */
  function review(card, v) {
    Card.decide(card, v, function (entry, upd, t) {
      var bad = book.badDay(t, entry.date), kind = C.serviceKind(Card.kind(card));
      if (bad && bad.is !== 'missing') return 'This entry\'s date is ' + bad.text + '. Deny it, or ask the brother to file it again with the right date.';
      if (!kind) return 'Pick internal or external first.';
      Object.assign(upd, { kind: kind }, eventMark(card));
    }, function (upd, t, uid) {
      function sayCarried(now) { if (now !== t) setStatus('rv-status', 'Approved for ' + book.label(t) + ' (' + name(uid) + '). ' + Card.carried(now), 'success'); }
      PortalOps.logChange(t, 'service', uid, v + (v === 'approved' ? ' ' + upd.hours + 'h ' + upd.kind : '') + ' for ' + name(uid), me);
      if (v === 'approved' && t !== term) { PortalOps.updateBoard('service', me, t); sayCarried(term); }
      return book.load().then(function () { if (v === 'approved' && t === term) sayCarried(PortalOps.currentTerm()); });
    });
  }

  // ── Progress ──

  function renderProgress() {
    var f = $('pg-filter').value, S = book.S, sv = S.policy.service, events = asksEvents(term);
    var asks = C.serviceSummary({}, S, { pnm: f === 'pnm', term: term }), kinds = C.serviceKindsAsked(asks);   // '' in a term that asks for no kind
    Card.drawProgress(book.people(function (d) { return f === 'pnm' ? d.status === 'pnm' : C.isActiveStatus(d.status, S); }),
      function (uid) { return C.serviceSummary(book.of(term)[uid], S, { pnm: C.pledgeRules(book.all.directory[uid], term), term: term }); },
      f === 'pnm' ? 'Each pledge needs ' + asks.hoursRequired + ' hours' + (kinds ? ', ' + kinds : '') + (asks.eventsRequired ? ' at ' + asks.eventsRequired + ' different events' : '') + '.'
        : 'Each brother needs ' + sv.hoursRequired + ' hours' + (kinds ? ', ' + kinds : '') + (events ? ', and ' + sv.eventsRequired + ' service events' : '') + '. Falling short adds demerits next semester: ' + sv.perHourShort + ' per hour' + (events ? ', ' + sv.perEventShort + ' per event' : '') + '.',
      function (s, uid) {
        var left = [s.hoursShort ? s.hoursShort + ' h' : '', s.eventsShort ? s.eventsShort + (s.eventsShort === 1 ? ' event' : ' events') : ''].filter(Boolean).join(', ');
        return { chips: isNewBrother(uid) ? pill('New brother') : '', left: s.met ? '' : left + ' left',
          more: [s.pendingHours ? s.pendingHours + ' h waiting' : '', s.kinds && s.unmarkedHours > 0 ? s.unmarkedHours + ' h not marked' : '', events && s.shortfallDemerits ? '+' + s.shortfallDemerits + ' demerits next semester' : ''] };
      });
  }

  // ── Week board ──

  function renderWeek() {
    if (!weekStart) weekStart = C.weekOf(new Date());
    var end = C.toDate(weekStart); end.setDate(end.getDate() + 6);
    $('wk-label').textContent = C.shortDate(weekStart) + ' – ' + C.shortDate(end);
    var rows = [], now = book.of(term);
    Object.keys(now).forEach(function (uid) {
      var hours = 0, what = {};
      C.values(now[uid]).forEach(function (e) {
        if (e.status !== 'approved' || C.weekOf(e.date) !== weekStart) return;
        hours += Number(e.hours) || 0; what[e.eventName || ''] = true;
      });
      if (hours) rows.push({ name: name(uid), hours: hours, what: Object.keys(what).join(', ') });
    });
    rows.sort(function (a, b) { return b.hours - a.hours || a.name.localeCompare(b.name); });
    var rank = 0, last = null;
    $('wk-tbody').innerHTML = rows.length ? rows.map(function (r, i) {
      if (r.hours !== last) { rank = i + 1; last = r.hours; }
      return '<tr><td>' + esc(r.name) + '</td><td class="stack-key">' + r.hours + '</td><td class="stack-meta" data-label="Rank">' + rank + '</td><td class="stack-note">' + esc(r.what) + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="section-empty">No approved hours this week.</td></tr>';
  }
  function shiftWeek(days) { var d = C.toDate(weekStart); d.setDate(d.getDate() + days); weekStart = C.ymd(d); renderWeek(); }

  // ── Bulk credit ──

  function renderBulkList() {
    $('bk-events').classList.toggle('hidden', !asksEvents(term));
    Card.drawPicks(book.people(function (d) { return C.isActiveStatus(d.status, book.S) || d.status === 'pnm'; }), pnmChip);
  }
  /** For the current semester, so not from a page left open over Start; approving an entry goes by the entry's own semester. */
  function bulkCredit() {
    var btn = $('btn-bulk'); if (btn.disabled) return;
    var evName = $('bk-event').value.trim();
    var hours = parseFloat($('bk-hours').value), date = $('bk-date').value || C.ymd(new Date());
    var kind = C.serviceKind($('bk-kind').value);
    var key = 'bulk_' + C.nameKey(evName) + '_' + date.replace(/-/g, '');
    var uids = Card.picked(), bad = book.badDay(term, date);
    if (!evName) return setStatus('bk-status', 'Name the event.', 'error');
    if (!(hours > 0)) return setStatus('bk-status', 'Enter the hours.', 'error');
    if (hours > C.MAX_SERVICE_HOURS) return setStatus('bk-status', C.serviceHoursProblem(hours), 'error');
    if (!kind) return setStatus('bk-status', 'Pick internal or external.', 'error');
    if (!uids.length) return setStatus('bk-status', 'Pick who attended.', 'error');
    if (bad) return setStatus('bk-status', bad.is === 'missing' ? 'Pick a real date.' : 'That date is ' + bad.text + '.', 'error');
    var updates = {}, now = new Date().toISOString();
    uids.forEach(function (uid) {
      updates['service/' + term + '/' + uid + '/' + key] = { hours: hours, eventName: evName, kind: kind, date: date, week: C.weekOf(date), countsAsEvent: asksEvents(term) ? $('bk-counts').checked : null, name: name(uid), status: 'approved', submittedAt: firebase.database.ServerValue.TIMESTAMP, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: now, reviewNote: 'Credited by the Service Chair', description: '' };
    });
    if (!confirm('Credit ' + hours + ' h for "' + evName + '" to ' + uids.length + ' people?')) return;
    btn.disabled = true; setStatus('bk-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref().update(updates); }).then(function () {
      setStatus('bk-status', 'Credited ' + uids.length + '.', 'success'); Card.unpick();
      PortalOps.logChange(term, 'service', key, 'Credited ' + hours + 'h for ' + evName + ' to ' + uids.length + ' people', me); return book.load();
    }).catch(function (err) { setStatus('bk-status', err.message || 'Failed.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  function renderAll() { renderReview(); Card.showDecided(); renderProgress(); renderWeek(); renderBulkList(); }

  function init() {
    PortalAuth.requirePerm(['service', 'standards']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm(); book = Card.book({ node: 'service', type: 'service', me: me, term: term, draw: renderAll });
      $('bk-date').value = C.ymd(new Date());
      $('bk-date').max = C.ymd(new Date());
      $('wk-prev').addEventListener('click', function () { shiftWeek(-7); });
      $('wk-next').addEventListener('click', function () { shiftWeek(7); });
      $('btn-bulk').addEventListener('click', bulkCredit);
      $('bk-search').addEventListener('input', renderBulkList);
      $('bk-none').addEventListener('click', function () { Card.unpick(); renderBulkList(); });
      $('pg-search').addEventListener('input', renderProgress);
      $('pg-filter').addEventListener('change', renderProgress);
      Card.wire($('rv-list'), showTotals, review);
      Card.wireDecided({ chips: chips, what: function (e) { return e.eventName || ''; }, date: function (e) { return fmtDate(e.date); }, hours: function (e) { return e.hours + ' h' + (C.serviceKind(e.kind) ? ' ' + e.kind : ''); } });
      PortalOps.keepLive(['service/' + term, 'directory', 'familyTree/members']);   // the family tree: for the pledge classes of the leaderboard
      return book.load(true).then(book.countPrevious);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
