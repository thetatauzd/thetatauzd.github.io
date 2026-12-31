/**
 * Review PD hours: the Professional Development Chair's page. Review what brothers send, see who is still short, and
 * credit everyone who came to an event at once. What counts and its hours are set on Chapter Settings (settings/pdKinds).
 * Pledges owe none (OpsCore.owesPd), so they are on no list here. What this page shares with Review service hours is in review-card.js.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var Card = global.PortalReview;
  var esc = C.esc, fmtDate = C.shortDate;
  var me = null, term = null, book = null;   // book: the hours (PortalReview.book)

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { return book.name(uid); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function hoursWord(n) { return n === 1 ? '1 hour' : n + ' hours'; }
  function owes(person) { return C.owesPd(person, term, book.S); }
  function isDated(entry) { var k = (book.S.pdKinds || {})[entry.kind]; return !k || k.dated !== false; }

  // ── Review queue ──

  /** What they already have approved in that term, so a second offer or the same talk twice is easy to see. */
  function alreadyText(e) {
    var had = C.values(book.of(e.term)[e.uid]).filter(function (x) { return x.status === 'approved'; });
    if (!had.length) return '';
    return 'Already approved: ' + had.map(function (x) { return (x.title || x.kindLabel || 'entry') + ' (' + (x.title && x.kindLabel ? x.kindLabel + ', ' : '') + x.hours + ' h)'; }).join('; ') + '.';
  }

  function showTotals(card) { Card.drawTotals(card, {}, C.pdSummary, C.owesPd); }

  /** Next to a name: a late entry's semester. */
  function chips(e) { return e.term !== term ? pill(book.label(e.term), 'warn') : ''; }
  function dateText(e) { return (isDated(e) ? '' : 'sent ') + fmtDate(e.date); }
  function renderReview() {
    Card.drawPending(function (e) {
      var proof = [e.kindLabel || e.kind || '', e.vouchedBy ? 'Vouched by ' + e.vouchedBy : '', e.description || ''].filter(Boolean).join(' · ');
      return { chips: chips(e), date: dateText(e), title: e.title || '', facts: [esc(proof), Card.noProof(e), esc(alreadyText(e))] };
    });
  }

  /** Card.carried after an approval for t, where the missing PD hours of t were carried as demerits when now started; else ''. */
  function carriedText(t, now) { return now !== t && Number(book.settings(t).policy.pd.perHourShort) > 0 ? ' ' + Card.carried(now) : ''; }

  /** Approve or Deny was pressed. v: 'approved' or 'denied'. */
  function review(card, v) {
    Card.decide(card, v, function (entry, upd, t) {
      var bad = isDated(entry) ? book.badDay(t, entry.date) : null;
      if (bad && bad.is !== 'missing') return 'This entry\'s date is ' + bad.text + '. Deny it, or ask for it to be sent again with the right date.';
    }, function (upd, t, uid) {
      function say(where, more) { setStatus('rv-status', (v === 'approved' ? 'Approved ' + upd.hours + ' h for ' : 'Denied for ') + name(uid) + (where ? ' (' + book.label(t) + ')' : '') + '.' + more, 'success'); }
      PortalOps.logChange(t, 'pd', uid, v + (v === 'approved' ? ' ' + upd.hours + 'h PD' : ' PD entry') + ' for ' + name(uid), me);
      say(t !== term, v === 'approved' && t !== term ? carriedText(t, term) : '');
      if (v === 'approved' && t !== term) PortalOps.updateBoard('pd', me, t);
      return book.load().then(function () {
        var more = v === 'approved' && t === term ? carriedText(t, PortalOps.currentTerm()) : '';
        if (more) say(true, more);
      });
    });
  }

  // ── Progress ──

  function renderProgress() {
    var p = book.S.policy.pd, short = Number(p.perHourShort) || 0;
    Card.drawProgress(book.people(owes), function (uid) { return C.pdSummary(book.of(term)[uid], book.S, { term: term }); },
      'Each brother needs ' + p.hoursRequired + ' hours. ' + (short > 0 ? 'A brother who falls short gets ' + short + (short === 1 ? ' demerit' : ' demerits') + ' per missing hour next term.'
        : 'Falling short gives no demerits: the number on Chapter settings is 0.') + ' Pledges owe no PD hours, and neither do new brothers in the semester they pledged.',
      function (s) {
        var what = s.entries.filter(function (e) { return e.status === 'approved'; }).map(function (e) { return e.title || e.kindLabel || ''; }).filter(Boolean).join(', ');
        return { left: s.met ? '' : s.hoursShort + ' h left', more: [what, s.pendingHours ? s.pendingHours + ' h waiting' : ''] };
      });
  }

  // ── Credit an event ──

  function renderBulkList() { Card.drawPicks(book.people(owes)); }
  function renderKinds() {
    var was = $('bk-kind').value;
    $('bk-kind').innerHTML = C.pdKindList(book.S).filter(function (k) { return k.dated !== false; }).map(function (k) { return '<option value="' + esc(k.key) + '">' + esc(k.label || k.key) + '</option>'; }).join('');
    if (was) $('bk-kind').value = was; else kindHours();
  }
  function kindHours() { var k = (book.S.pdKinds || {})[$('bk-kind').value]; $('bk-hours').value = k && Number(k.hours) > 0 ? k.hours : ''; }

  /** For the current semester, so not from a page left open over Start; approving an entry goes by the entry's own semester. */
  function bulkCredit() {
    var btn = $('btn-bulk'); if (btn.disabled) return;
    var evName = $('bk-event').value.trim(), kind = $('bk-kind').value, k = (book.S.pdKinds || {})[kind] || {}, raw = $('bk-hours').value;
    var date = $('bk-date').value || C.ymd(new Date()), uids = Card.picked(), bad = book.badDay(term, date);
    if (!evName) return setStatus('bk-status', 'Name the event.', 'error');
    var hoursProblem = C.pdHoursProblem(raw);
    if (hoursProblem) return setStatus('bk-status', hoursProblem, 'error');
    if (!uids.length) return setStatus('bk-status', 'Pick who came.', 'error');
    if (bad) return setStatus('bk-status', bad.is === 'missing' ? 'Pick a real date.' : 'That date is ' + bad.text + '.', 'error');
    var hours = parseFloat(raw), key = 'bulk_' + kind + '_' + C.nameKey(evName) + '_' + date.replace(/-/g, ''), updates = {}, now = new Date().toISOString();
    uids.forEach(function (uid) {
      updates['pdHours/' + term + '/' + uid + '/' + key] = { kind: kind, kindLabel: k.label || kind, title: evName, hours: hours, requestedHours: hours, date: date, name: name(uid), status: 'approved', submittedAt: firebase.database.ServerValue.TIMESTAMP, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: now, reviewNote: 'Credited by the PD chair', vouchedBy: '', description: '' };
    });
    if (!confirm('Credit ' + hoursWord(hours) + ' (' + (k.label || kind) + ') for "' + evName + '" to ' + uids.length + (uids.length === 1 ? ' person?' : ' people?'))) return;
    // The same event under another kind: a wrong kind being put right, or two things on one day.
    var other = {}, others = [];
    uids.forEach(function (uid) {
      var mine = book.of(term)[uid] || {};
      Object.keys(mine).forEach(function (id) {
        var e = mine[id];
        if (id === key || id !== key.replace('bulk_' + kind + '_', 'bulk_' + e.kind + '_') || e.status !== 'approved' || !(e.hours > 0)) return;
        other['pdHours/' + term + '/' + uid + '/' + id] = null; if (others.indexOf(e.kindLabel || e.kind) === -1) others.push(e.kindLabel || e.kind);
      });
    });
    var replace = others.length > 0 && confirm('"' + evName + '" on that day is already credited as ' + others.join(' and ') + '.\n\nOK: replace that credit with this one.\nCancel: keep both.');
    if (replace) Object.keys(other).forEach(function (p) { updates[p] = null; });
    btn.disabled = true; setStatus('bk-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref().update(updates); }).then(function () {
      setStatus('bk-status', 'Credited ' + uids.length + '.', 'success'); Card.unpick(); $('bk-event').value = '';
      PortalOps.logChange(term, 'pd', key, 'Credited ' + hours + 'h PD (' + (k.label || kind) + ') for ' + evName + ' to ' + uids.length + ' people' + (replace ? ', in place of ' + others.join(' and ') : ''), me);
      return book.load();
    }).catch(function (err) { setStatus('bk-status', err.message || 'Could not save. Try again.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  function renderAll() {
    var on = C.pdApplies(book.S, term), from = book.S.policy.pd.fromTerm;
    $('pd-off').classList.toggle('hidden', on);
    $('pd-off').textContent = on ? '' : (C.TERM_RE.test(String(from)) && C.termOrder(from, term) > 0
      ? 'PD hours start in ' + C.termName(from) + '. Nobody can send any until that semester is started on Semester setup, and nothing is required before then.'
      : 'PD hours are switched off: the first semester on Chapter settings is not a code like ' + term + '.');
    $('btn-bulk').disabled = !on;
    ['card-progress', 'card-credit'].forEach(function (id) { $(id).classList.toggle('hidden', !on); });   // nothing is required yet: nobody is short, and nobody is there to tick
    renderReview(); Card.showDecided(); renderProgress(); renderKinds(); renderBulkList();
  }

  function init() {
    PortalAuth.requirePerm(['pd']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm(); book = Card.book({ node: 'pdHours', type: 'pd', me: me, term: term, draw: renderAll });
      $('bk-date').value = C.ymd(new Date());
      $('bk-date').max = C.ymd(new Date());
      Card.wire($('rv-list'), showTotals, review);
      Card.wireDecided({ chips: chips, what: function (e) { return [e.title, e.kindLabel || e.kind].filter(Boolean).join(' · '); }, date: dateText, hours: function (e) { return e.hours + ' h'; } });
      $('btn-bulk').addEventListener('click', bulkCredit);
      $('bk-kind').addEventListener('change', kindHours);
      $('bk-search').addEventListener('input', renderBulkList);
      $('bk-none').addEventListener('click', function () { Card.unpick(); renderBulkList(); });
      $('pg-search').addEventListener('input', renderProgress);
      $('pg-filter').addEventListener('change', renderProgress);
      return book.load(true).then(book.countPrevious);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
