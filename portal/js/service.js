/**
 * Service Hours — the Community Service Chair's page: review submissions,
 * track everyone's progress against the requirement, see each week's hours,
 * and credit hours in bulk for events the committee ran. Service events are
 * not kept on the site: a name is typed wherever one is needed.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, S = null, term = null, all = null, prev = null, prevSvc = {}, prevRec = {};
  var bkSel = {}, weekStart = null;
  var drafts = {};   // what the chair already changed on the review cards (term/uid/id): the list is drawn again after every approval

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { var d = all.directory[uid]; return d ? d.name : uid; }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function isPnm(uid) { return (all.directory[uid] || {}).status === 'pnm'; }
  /** A new brother in the term he pledged: any non-pledge status with pledgedIn set to this term (a co-op too); he owes the pledge hours (OpsCore.pledgeRules). */
  function isNewBrother(uid) { var d = all.directory[uid] || {}; return d.status !== 'pnm' && C.pledgeRules(d, term); }


  // A pending entry from the previous term (filed late) stays approvable; a failed read means no stragglers.
  function readOrEmpty(path) {
    return PortalOps.db.ref(path).once('value').then(function (s) { return s.val() || {}; }).catch(function () { return {}; });
  }
  /** first: the page is opening and has just read the settings. */
  function reload(first) {
    prev = C.prevTerm(term);
    // The settings again too: a page that stays open must not count with old numbers.
    return PortalOps.loadSettings(first !== true).then(function () { return Promise.all([PortalOps.loadTermFacts(term, ['service']), prev ? readOrEmpty('service/' + prev) : {}, prev ? readOrEmpty('terms/' + prev) : {}]); }).then(function (r) {
      all = r[0]; S = r[0].settings; prevSvc = r[1]; prevRec = r[2]; renderAll();
      PortalOps.updateBoard('service', me, term, all);   // after every change here, and once when the page opens
    });
  }
  /** The term before, once when the page opens: a board that is missing or missed the last approval is put right. */
  function countPrevious() {
    if (!prev || !Object.keys(prevSvc).some(function (uid) { return C.values(prevSvc[uid]).some(function (e) { return e.status === 'approved'; }); })) return;
    PortalOps.updateBoard('service', me, prev);
  }
  /**
   * After an approval for t: a semester that is over changes its hours, but the roll-overs of the one that followed were fixed
   * at its start. now: that one, for an entry of this page's own semester the current one (the page was left open over Start).
   */
  function sayCarried(t, now, uid) {
    if (now !== t) setStatus('rv-status', 'Approved for ' + termLabel(t) + ' (' + name(uid) + '). ' + C.termName(now) + ' roll-overs were set at the start: ask Standards to correct this brother\'s roll-over with an adjustment if needed.', 'success');
  }
  function termRecFor(t) { return t === term ? (all.termRecord || {}) : prevRec; }
  function termLabel(t) { return C.termLabel(termRecFor(t), t); }
  function problemText(label, p) { return p === 'future' ? 'in the future' : 'before ' + label + ' started'; }
  // A photoUrl is written by the brother (old entries only): a link only for http(s), anything else is plain text.
  function photoLink(url) {
    if (!url) return '';
    return (/^https?:\/\//i.test(String(url)) ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">Photo link</a>' : 'Photo link: ' + esc(url)) + ' · ';
  }
  /** What to put in "Internal or external?": what the brother picked, else what an approved entry for the same event says, else nothing. */
  function kindFor(entry) {
    if (C.serviceKind(entry.kind)) return entry.kind;
    var key = C.nameKey(entry.eventName), found = '';
    Object.keys(all.service || {}).forEach(function (uid) {
      C.values(all.service[uid]).forEach(function (e) { if (e.status === 'approved' && C.serviceKind(e.kind) && C.nameKey(e.eventName) === key) found = e.kind; });
    });
    return found;
  }
  function people(filterFn) {
    return Object.keys(all.directory).filter(function (uid) { var d = all.directory[uid]; return d.status !== 'pending' && (!filterFn || filterFn(d)); })
      .sort(function (a, b) { return name(a).localeCompare(name(b)); });
  }

  // ── Review queue ──

  function cardKey(card) { return card.getAttribute('data-term') + '/' + card.getAttribute('data-uid') + '/' + card.getAttribute('data-id'); }
  function keepDraft(ev) {
    var card = ev.target.closest('.cand');
    if (!card) return;
    drafts[cardKey(card)] = { hours: card.querySelector('.rv-hours').value, kind: card.querySelector('.rv-kind').value, counts: card.querySelector('.rv-counts').checked, note: card.querySelector('.rv-note').value };
    if (!ev.target.classList.contains('rv-note')) showTotals(card);
  }

  /** Above the buttons: his approved hours now, and what they become if this entry is approved the way the card is filled in. A late entry goes by its own semester. */
  function showTotals(card) {
    var uid = card.getAttribute('data-uid'), t = card.getAttribute('data-term'), late = t !== term, rec = termRecFor(t), who = all.directory[uid];   // nobody there: the account was deleted, so no goal
    var closed = C.isClosedTerm(rec), settings = late ? PortalOps.termSettings(S, t, rec) : S, pnm = closed ? C.pnmInTerm(rec, uid, (who || {}).status) : C.pledgeRules(who, t);
    var elsewhere = C.pledgeHoursElsewhere(who, t), raw = card.querySelector('.rv-hours').value;
    var change = C.serviceHoursProblem(raw) ? null : { hours: parseFloat(raw), kind: card.querySelector('.rv-kind').value, countsAsEvent: card.querySelector('.rv-counts').checked };
    var p = C.approvalPreview(((late ? prevSvc : all.service) || {})[uid], card.getAttribute('data-id'), change, function (list) { return C.serviceSummary(list, settings, { pnm: pnm, term: t }); }, !!who && !elsewhere && (closed || C.owesHours(who, t, settings)));
    var mine = ((late ? prevSvc : all.service) || {})[uid] || {}, html = C.approvalHtml(p, !elsewhere ? '' : mine.sheet_new_brother_total_f26 ? 'The hours on the Service Chair\'s ' + C.termName(t) + ' sheet are already in here as one total. Approve only what was not on it.' : 'On the site only: the pledge hours of ' + C.termName(t) + ' were kept on a separate list.');
    if (card.shownTotals !== html) card.querySelector('.rv-total').innerHTML = card.shownTotals = html;   // the same text again would be read out again
  }

  function renderReview() {
    var list = [];
    function collect(svc, t) {
      Object.keys(svc || {}).forEach(function (uid) { Object.keys(svc[uid] || {}).forEach(function (id) { list.push(Object.assign({ uid: uid, id: id, term: t }, svc[uid][id])); }); });
    }
    collect(all.service, term);
    if (prev) collect(prevSvc, prev);
    var pending = list.filter(function (e) { return e.status === 'pending'; }).sort(function (a, b) { return (a.submittedAt || 0) - (b.submittedAt || 0); });
    $('rv-count').textContent = pending.length ? pending.length + ' pending' : 'nothing pending';
    $('rv-list').innerHTML = pending.length ? pending.map(function (e) {
      return '<div class="cand" data-term="' + esc(e.term) + '" data-uid="' + esc(e.uid) + '" data-id="' + esc(e.id) + '" style="padding:0.6rem 0.8rem;"><div style="display:flex; gap:0.75rem; align-items:baseline; flex-wrap:wrap;"><strong>' + esc(name(e.uid)) + '</strong>' + (isPnm(e.uid) ? ' ' + pill('PNM') : '') + (e.term !== term ? ' ' + pill(termLabel(e.term), 'warn') : '') + ' <span>' + esc(e.eventName || '') + '</span> <span style="color:var(--muted); font-size:0.9375rem;">' + esc(fmtDate(e.date)) + '</span> ' + pill(e.hours + ' h', 'warn') + '</div>' +
        '<div class="step-hint" style="margin:0.25rem 0;">' + photoLink(e.photoUrl) + (e.vouchedBy ? 'Vouched by ' + esc(e.vouchedBy) : (PortalPhotos.photoIdList(e.photoIds).length || e.photoUrl ? '' : 'No photo or voucher')) + (e.description ? ' · ' + esc(e.description) : '') + '</div>' +
        PortalPhotos.buttonsHtml('service', e.term, e.uid, e.photoIds) + '<div class="rv-total" aria-live="polite"></div>' +
        '<div class="add-row" style="align-items:center;"><label class="check-line" style="margin:0;">Hours <input class="field rv-hours" type="number" step="0.25" value="' + esc(e.hours) + '" style="max-width:90px; margin:0;" title="Adjust hours before approving"></label>' +
        '<select class="field rv-kind" aria-label="Internal or external?" style="max-width:190px; margin:0;">' + [['', 'Internal or external?'], ['external', 'External'], ['internal', 'Internal']].map(function (o) { return '<option value="' + o[0] + '"' + (kindFor(e) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
        '<label class="check-line" style="margin:0;"><input type="checkbox" class="rv-counts" checked> counts as a service event (untick for hours only)</label>' +
        '<input class="field rv-note" placeholder="Note (optional)" style="max-width:280px;">' +
        '<button type="button" class="btn btn-primary btn-small rv-act" data-v="approved" style="margin:0;">Approve</button>' +
        '<button type="button" class="btn danger btn-small rv-act" data-v="denied" style="margin:0;">Deny</button></div><div class="status-line rv-msg"></div></div>';
    }).join('') : '<p class="section-empty">All caught up.</p>';
    $('rv-list').querySelectorAll('.cand').forEach(function (card) {
      var d = drafts[cardKey(card)];
      if (d) { card.querySelector('.rv-hours').value = d.hours; card.querySelector('.rv-kind').value = d.kind; card.querySelector('.rv-counts').checked = d.counts; card.querySelector('.rv-note').value = d.note; }
      showTotals(card);
    });
    PortalPhotos.wire($('rv-list'));
    if (pending.length <= 12) PortalPhotos.loadAll($('rv-list'));
    $('rv-list').querySelectorAll('.rv-act').forEach(function (b) {
      b.addEventListener('click', function () {
        var card = this.closest('.cand'), msg = card.querySelector('.rv-msg');
        var uid = card.getAttribute('data-uid'), id = card.getAttribute('data-id'), t = card.getAttribute('data-term'), v = this.getAttribute('data-v');
        var entry = ((t === term ? all.service : prevSvc) || {})[uid];
        entry = (entry || {})[id] || {};
        function say(m) { msg.textContent = m; msg.className = 'status-line rv-msg error'; }
        msg.textContent = ''; msg.className = 'status-line rv-msg';
        setStatus('rv-status', '');
        var note = card.querySelector('.rv-note').value.trim();
        var upd = { status: v, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: new Date().toISOString(), reviewNote: note };
        if (v === 'approved') {
          var raw = card.querySelector('.rv-hours').value, hoursProblem = C.serviceHoursProblem(raw);
          if (hoursProblem) return say(hoursProblem);
          var hours = parseFloat(raw);
          var problem = C.serviceDateProblem(entry.date, C.ymd(new Date()), termRecFor(t));
          if (problem === 'future' || problem === 'before-term') return say('This entry\'s date is ' + problemText(termLabel(t), problem) + '. Deny it, or ask the brother to file it again with the right date.');
          var kind = C.serviceKind(card.querySelector('.rv-kind').value);
          if (!kind) return say('Pick internal or external first.');
          upd.hours = hours; upd.kind = kind;
          upd.countsAsEvent = card.querySelector('.rv-counts').checked;
        }
        var ref = PortalOps.db.ref('service/' + t + '/' + uid + '/' + id);
        // This list may be old: an entry he took back, or that somebody else decided, is left as it is.
        ref.once('value').then(function (s) {
          if ((s.val() || {}).status !== 'pending') {
            delete drafts[cardKey(card)];
            return reload().then(function () { setStatus('rv-status', name(uid) + '\'s entry was taken back or already reviewed, so nothing was changed.', 'error'); });
          }
          return ref.update(upd).then(function () {
            delete drafts[cardKey(card)];
            PortalOps.logChange(t, 'service', uid, v + (v === 'approved' ? ' ' + upd.hours + 'h ' + upd.kind : '') + ' for ' + name(uid), me);
            if (v === 'approved' && t !== term) PortalOps.updateBoard('service', me, t);
            if (v === 'approved' && t !== term) sayCarried(t, term, uid);
            return reload().then(function () { if (v === 'approved' && t === term) sayCarried(t, PortalOps.currentTerm(), uid); });
          });
        }).catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
  }

  // ── Progress ──

  /** Under the approved hours, in a term that asks for both kinds: how much of each, and what nobody marked (it counts where he is short). */
  function kindLines(s) {
    if (!s.kinds) return '';
    return [s.internalHours + ' / ' + s.internalRequired + ' internal', s.externalHours + ' / ' + s.externalRequired + ' external'].concat(s.unmarkedHours > 0 ? s.unmarkedHours + ' not marked' : [])
      .map(function (t) { return ' <span class="pg-kind">' + t + '</span>'; }).join('');
  }

  function renderProgress() {
    var q = ($('pg-search').value || '').trim().toLowerCase(), f = $('pg-filter').value;
    $('pg-term').textContent = C.termName(term);
    var uids = people(function (d) { return f === 'pnm' ? d.status === 'pnm' : C.isActiveStatus(d.status, S); });
    var rows = uids.map(function (uid) { var s = C.serviceSummary((all.service || {})[uid], S, { pnm: C.pledgeRules(all.directory[uid], term), term: term }); return { uid: uid, name: name(uid), s: s }; });
    var met = rows.filter(function (r) { return r.s.met; }).length;
    $('pg-req').textContent = (f === 'pnm' ? S.policy.service.pnmHours + ' h / ' + S.policy.service.pnmEvents : S.policy.service.hoursRequired + ' h / ' + S.policy.service.eventsRequired) + ' events';
    var kinds = rows.some(function (r) { return r.s.kinds; });   // from the first term that asks for 4 internal and 8 external on
    $('pg-kinds').textContent = kinds ? 'Of the ' + S.policy.service.hoursRequired + ' hours, ' + S.policy.service.internalRequired + ' have to be internal and ' + S.policy.service.externalRequired + ' external.' : '';
    $('pg-met').textContent = met; $('pg-short').textContent = rows.length - met;
    $('pg-total').textContent = rows.reduce(function (t, r) { return t + r.s.approvedHours; }, 0);
    var shown = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
      if (f === 'short') return !r.s.met;
      if (f === 'met') return r.s.met;
      return true;
    }).sort(function (a, b) { return (a.s.approvedHours - b.s.approvedHours) || a.name.localeCompare(b.name); });
    $('pg-tbody').innerHTML = shown.length ? shown.map(function (r) {
      return '<tr><td><a href="member?uid=' + encodeURIComponent(r.uid) + '">' + esc(r.name) + '</a>' + (isNewBrother(r.uid) ? ' ' + pill('New brother · ' + r.s.hoursRequired + ' h') : '') + '</td><td class="stack-meta pg-hours" data-label="Approved"><span>' + r.s.approvedHours + '</span>' + kindLines(r.s) + '</td><td class="stack-meta' + (r.s.pendingHours ? '' : ' stack-skip') + '" data-label="Pending">' + (r.s.pendingHours || '—') + '</td><td class="stack-meta" data-label="Events">' + r.s.distinctEvents + ' / ' + r.s.eventsRequired + '</td><td class="stack-key">' + (r.s.met ? pill('met', 'good') : pill(r.s.hoursShort + ' h' + (r.s.eventsShort ? ' · ' + r.s.eventsShort + ' ev' : ''), 'warn')) + '</td><td class="stack-meta" data-label="Next term">' + (r.s.shortfallDemerits ? '+' + r.s.shortfallDemerits : '0') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="section-empty">Nobody matches.</td></tr>';
  }

  // ── Week board ──

  function renderWeek() {
    if (!weekStart) weekStart = C.weekOf(new Date());
    var end = C.toDate(weekStart); end.setDate(end.getDate() + 6);
    $('wk-label').textContent = C.shortDate(weekStart) + ' – ' + C.shortDate(end);
    var rows = [];
    Object.keys(all.service || {}).forEach(function (uid) {
      var hours = 0, what = {};
      C.values(all.service[uid]).forEach(function (e) {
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
    var q = ($('bk-search').value || '').trim().toLowerCase();
    $('bk-list').innerHTML = people(function (d) { return C.isActiveStatus(d.status, S) || d.status === 'pnm'; }).map(function (uid) {
      var hide = q && name(uid).toLowerCase().indexOf(q) === -1;
      return '<li' + (hide ? ' class="hidden"' : '') + '><label style="display:flex; gap:0.5rem; align-items:center; width:100%; cursor:pointer;"><input type="checkbox" class="bk-cb" data-uid="' + esc(uid) + '"' + (bkSel[uid] ? ' checked' : '') + '><span class="bro-name">' + esc(name(uid)) + '</span>' + (isPnm(uid) ? pill('PNM') : '') + '</label></li>';
    }).join('');
    $('bk-list').querySelectorAll('.bk-cb').forEach(function (cb) { cb.addEventListener('change', function () { bkSel[this.getAttribute('data-uid')] = this.checked; $('bk-count').textContent = Object.keys(bkSel).filter(function (u) { return bkSel[u]; }).length + ' selected'; }); });
    $('bk-count').textContent = Object.keys(bkSel).filter(function (u) { return bkSel[u]; }).length + ' selected';
  }
  /** For the current semester, so not from a page left open over Start; approving an entry goes by the entry's own semester. */
  function bulkCredit() {
    var btn = $('btn-bulk'); if (btn.disabled) return;
    var evName = $('bk-event').value.trim();
    var hours = parseFloat($('bk-hours').value), today = C.ymd(new Date()), date = $('bk-date').value || today;
    var kind = C.serviceKind($('bk-kind').value);
    var key = 'bulk_' + C.nameKey(evName) + '_' + date.replace(/-/g, '');
    var uids = Object.keys(bkSel).filter(function (u) { return bkSel[u]; });
    if (!evName) return setStatus('bk-status', 'Name the event.', 'error');
    if (!(hours > 0)) return setStatus('bk-status', 'Enter the hours.', 'error');
    if (hours > C.MAX_SERVICE_HOURS) return setStatus('bk-status', C.serviceHoursProblem(hours), 'error');
    if (!kind) return setStatus('bk-status', 'Pick internal or external.', 'error');
    if (!uids.length) return setStatus('bk-status', 'Pick who attended.', 'error');
    var problem = C.serviceDateProblem(date, today, all.termRecord);
    if (problem === 'missing') return setStatus('bk-status', 'Pick a real date.', 'error');
    if (problem) return setStatus('bk-status', 'That date is ' + problemText(termLabel(term), problem) + '.', 'error');
    var updates = {}, now = new Date().toISOString();
    uids.forEach(function (uid) {
      updates['service/' + term + '/' + uid + '/' + key] = { hours: hours, eventName: evName, kind: kind, date: date, week: C.weekOf(date), countsAsEvent: $('bk-counts').checked, name: name(uid), status: 'approved', submittedAt: firebase.database.ServerValue.TIMESTAMP, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: now, reviewNote: 'Credited by the Service Chair', description: '' };
    });
    if (!confirm('Credit ' + hours + ' h for "' + evName + '" to ' + uids.length + ' people?')) return;
    btn.disabled = true; setStatus('bk-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref().update(updates); }).then(function () {
      setStatus('bk-status', 'Credited ' + uids.length + '.', 'success'); bkSel = {};
      PortalOps.logChange(term, 'service', key, 'Credited ' + hours + 'h for ' + evName + ' to ' + uids.length + ' people', me); return reload();
    }).catch(function (err) { setStatus('bk-status', err.message || 'Failed.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  function renderAll() { renderReview(); renderProgress(); renderWeek(); renderBulkList(); }

  function init() {
    PortalAuth.requirePerm(['service', 'standards']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm();
      $('bk-date').value = C.ymd(new Date());
      $('bk-date').max = C.ymd(new Date());
      $('wk-prev').addEventListener('click', function () { shiftWeek(-7); });
      $('wk-next').addEventListener('click', function () { shiftWeek(7); });
      $('btn-bulk').addEventListener('click', bulkCredit);
      $('bk-search').addEventListener('input', renderBulkList);
      $('bk-none').addEventListener('click', function () { bkSel = {}; renderBulkList(); });
      $('pg-search').addEventListener('input', renderProgress);
      $('pg-filter').addEventListener('change', renderProgress);
      ['input', 'change'].forEach(function (t) { $('rv-list').addEventListener(t, keepDraft); });
      return reload(true).then(countPrevious);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
