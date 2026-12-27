/**
 * Review PD hours: the Professional Development Chair's page. Review what brothers send, see who is still short, and
 * credit everyone who came to an event at once. What counts and its hours are set on Chapter Settings (settings/pdKinds).
 * Pledges owe none (OpsCore.owesPd), so they are on no list here.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var Card = global.PortalReview;
  var esc = C.esc, fmtDate = C.shortDate;
  var me = null, S = null, term = null, all = null, prev = null, prevPd = {}, prevRec = {}, bkSel = {};

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { var d = all.directory[uid]; return d ? d.name : uid; }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function hoursWord(n) { return n === 1 ? '1 hour' : n + ' hours'; }
  function summary(uid) { return C.pdSummary((all.pdHours || {})[uid], S, { term: term }); }

  // A pending entry from the previous term (filed late) stays approvable; a failed read means no stragglers.
  function readOrEmpty(path) {
    return PortalOps.db.ref(path).once('value').then(function (s) { return s.val() || {}; }).catch(function () { return {}; });
  }
  /** first: the page is opening and has just read the settings. */
  function reload(first) {
    prev = C.prevTerm(term);
    // The settings again too: a page that stays open must not count with old numbers.
    return PortalOps.loadSettings(first !== true).then(function () { return Promise.all([PortalOps.loadTermFacts(term, ['pdHours']), prev ? readOrEmpty('pdHours/' + prev) : {}, prev ? readOrEmpty('terms/' + prev) : {}]); }).then(function (r) {
      if (r[0].denied.indexOf('pdHours') !== -1) throw new Error('PD hours could not be read.');   // never show "nobody has hours" for a refused read
      all = r[0]; S = r[0].settings; prevPd = r[1]; prevRec = r[2]; renderAll();
      PortalOps.updateBoard('pd', me, term, all);   // the PD leaderboard: after every change here, and once when the page opens
    });
  }
  /** The leaderboard of the term before, once when the page opens: one that is missing or missed the last approval is put right. */
  function countPrevious() {
    if (prev && Object.keys(prevPd).some(function (uid) { return C.values(prevPd[uid]).some(function (e) { return e.status === 'approved'; }); })) PortalOps.updateBoard('pd', me, prev);
  }
  function termRecFor(t) { return t === term ? (all.termRecord || {}) : prevRec; }
  function termLabel(t) { return C.termLabel(termRecFor(t), t); }
  function problemText(label, p) { return p === 'future' ? 'in the future' : 'before ' + label + ' started'; }
  function isDated(entry) { var k = (S.pdKinds || {})[entry.kind]; return !k || k.dated !== false; }
  function people(filterFn) {
    return Object.keys(all.directory).filter(function (uid) { return filterFn(all.directory[uid]); }).sort(function (a, b) { return name(a).localeCompare(name(b)); });
  }

  // ── Review queue ──

  /** What he already has approved in that term, so a second offer or the same talk twice is easy to see. */
  function alreadyText(e) {
    var had = C.values(((e.term === term ? all.pdHours : prevPd) || {})[e.uid]).filter(function (x) { return x.status === 'approved'; });
    if (!had.length) return '';
    return 'Already approved: ' + had.map(function (x) { return (x.title || x.kindLabel || 'entry') + ' (' + (x.title && x.kindLabel ? x.kindLabel + ', ' : '') + x.hours + ' h)'; }).join('; ') + '.';
  }

  /** How far he is, and what this entry adds with the hours in the box. A late entry goes by its own semester. */
  function showTotals(card) {
    var uid = card.getAttribute('data-uid'), t = card.getAttribute('data-term'), late = t !== term, rec = termRecFor(t), who = all.directory[uid];   // nobody there: the account was deleted, so no goal
    var closed = C.isClosedTerm(rec), settings = late ? PortalOps.termSettings(S, t, rec) : S, pnm = closed ? C.pnmInTerm(rec, uid, (who || {}).status) : C.pledgeRules(who, t), raw = card.querySelector('.rv-hours').value;
    var p = C.approvalPreview(((late ? prevPd : all.pdHours) || {})[uid], card.getAttribute('data-id'), C.serviceHoursProblem(raw) ? null : { hours: parseFloat(raw) }, function (list) { return C.pdSummary(list, settings, { pnm: pnm, term: t }); }, !!who && (closed || C.owesPd(who, t, settings))), html = C.approvalHtml(p);
    if (card.shownTotals !== html) card.querySelector('.rv-total').innerHTML = card.shownTotals = html;   // the same text again would be read out again
  }

  /** Next to a name: a late entry's semester. */
  function chips(e) { return e.term !== term ? pill(termLabel(e.term), 'warn') : ''; }
  function dateText(e) { return (isDated(e) ? '' : 'sent ') + fmtDate(e.date); }
  function renderReview() {
    var pending = [];
    function collect(node, t) {
      Object.keys(node || {}).forEach(function (uid) {
        C.values(node[uid]).forEach(function (e) { if (e.status === 'pending') pending.push(Object.assign({}, e, { uid: uid, id: e.key, term: t })); });
      });
    }
    collect(all.pdHours, term);
    if (prev) collect(prevPd, prev);
    pending.sort(function (a, b) { return (a.submittedAt || 0) - (b.submittedAt || 0); });
    $('rv-count').textContent = pending.length ? pending.length + ' pending' : 'nothing pending';
    Card.draw(pending.length ? pending.map(function (e) {
      var proof = [e.kindLabel || e.kind || '', e.vouchedBy ? 'Vouched by ' + e.vouchedBy : '', e.description || ''].filter(Boolean).join(' · ');
      return Card.html({ term: e.term, uid: e.uid, id: e.id, name: name(e.uid), chips: chips(e), date: dateText(e), title: e.title || '',
        facts: [esc(proof), PortalPhotos.photoIdList(e.photoIds).length || e.vouchedBy ? '' : Card.noProof(e.id), esc(alreadyText(e))],
        photos: PortalPhotos.buttonsHtml('pd', e.term, e.uid, e.photoIds), hours: e.hours, sent: e.requestedHours });
    }).join('') : '<p class="section-empty">All caught up.</p>');
    PortalPhotos.wire($('rv-list'));
    if (pending.length <= 12) PortalPhotos.loadAll($('rv-list'));
  }

  /**
   * The sentence after an approval for t when t is over and its missing PD hours were carried as demerits when now started;
   * else ''. now: this page's semester, or for an entry of that one the current one (the page was left open over Start).
   */
  function carriedText(t, now) {
    return now !== t && Number(PortalOps.termSettings(S, t, termRecFor(t)).policy.pd.perHourShort) > 0 ? ' ' + C.termName(now) + ' roll-overs were set at the start: ask Standards to correct this brother\'s roll-over with an adjustment if needed.' : '';
  }

  /** Approve or Deny was pressed. v: 'approved' or 'denied'. */
  function review(card, v) {
    var uid = card.getAttribute('data-uid'), id = card.getAttribute('data-id'), t = card.getAttribute('data-term');
    var entry = (((t === term ? all.pdHours : prevPd) || {})[uid] || {})[id] || {};
    Card.say(card, ''); setStatus('rv-status', '');
    if (v === 'denied' && Card.asksWhy(card)) return;
    var upd = { status: v, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: new Date().toISOString(), reviewNote: card.querySelector('.rv-note').value.trim() };
    if (v === 'approved') {
      var raw = card.querySelector('.rv-hours').value, hoursProblem = C.serviceHoursProblem(raw);
      if (hoursProblem) return Card.say(card, hoursProblem);
      var problem = isDated(entry) ? C.serviceDateProblem(entry.date, C.ymd(new Date()), termRecFor(t)) : null;
      if (problem === 'future' || problem === 'before-term') return Card.say(card, 'This entry\'s date is ' + problemText(termLabel(t), problem) + '. Deny it, or ask for it to be sent again with the right date.');
      upd.hours = parseFloat(raw);
    }
    Card.save(card, PortalOps.db.ref('pdHours/' + t + '/' + uid + '/' + id), upd, function (saved) {
      if (!saved) return reload().then(function () { setStatus('rv-status', name(uid) + '\'s entry was taken back or already reviewed, so nothing was changed.', 'error'); });
      PortalOps.logChange(t, 'pd', uid, v + (v === 'approved' ? ' ' + upd.hours + 'h PD' : ' PD entry') + ' for ' + name(uid), me);
      setStatus('rv-status', (v === 'approved' ? 'Approved ' + upd.hours + ' h for ' : 'Denied for ') + name(uid) + (t !== term ? ' (' + termLabel(t) + ')' : '') + '.' + (v === 'approved' && t !== term ? carriedText(t, term) : ''), 'success');
      if (v === 'approved' && t !== term) PortalOps.updateBoard('pd', me, t);
      return reload().then(function () {
        var more = v === 'approved' && t === term ? carriedText(t, PortalOps.currentTerm()) : '';
        if (more) setStatus('rv-status', 'Approved ' + upd.hours + ' h for ' + name(uid) + ' (' + termLabel(t) + ').' + more, 'success');
      });
    });
  }

  // ── Progress ──

  function renderProgress() {
    var q = ($('pg-search').value || '').trim().toLowerCase(), f = $('pg-filter').value, p = S.policy.pd, short = Number(p.perHourShort) || 0;
    $('pg-term').textContent = C.termName(term);
    var rows = people(function (d) { return C.owesPd(d, term, S); }).map(function (uid) { return { uid: uid, name: name(uid), s: summary(uid) }; });
    var met = rows.filter(function (r) { return r.s.met; }).length;
    $('pg-sum').innerHTML = Card.sum(met, rows.length, 'Each brother needs ' + p.hoursRequired + ' hours. ' + (short > 0 ? 'A brother who falls short gets ' + short + (short === 1 ? ' demerit' : ' demerits') + ' per missing hour next term.'
      : 'Falling short gives no demerits: the number on Chapter settings is 0.') + ' Pledges owe no PD hours, and neither does a new brother in the semester he pledged. Approved so far: ' + Math.round(rows.reduce(function (t, r) { return t + r.s.approvedHours; }, 0) * 100) / 100 + ' h.');
    var shown = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
      return f === 'short' ? !r.s.met : (f === 'met' ? r.s.met : true);
    }).sort(function (a, b) { return (a.s.approvedHours - b.s.approvedHours) || a.name.localeCompare(b.name); });
    $('pg-list').innerHTML = shown.length ? shown.map(function (r) {
      var what = r.s.entries.filter(function (e) { return e.status === 'approved'; }).map(function (e) { return e.title || e.kindLabel || ''; }).filter(Boolean).join(', ');
      return Card.person({ href: 'member?uid=' + encodeURIComponent(r.uid), name: r.name, left: r.s.met ? '' : r.s.hoursShort + ' h left', rows: C.goalRows(r.s, null, true), more: [what, r.s.pendingHours ? r.s.pendingHours + ' h waiting' : ''] });
    }).join('') : '<li class="section-empty">Nobody matches.</li>';
  }

  // ── Credit an event ──

  function selected() { return Object.keys(bkSel).filter(function (u) { return bkSel[u]; }); }
  function renderBulkList() {
    var q = ($('bk-search').value || '').trim().toLowerCase();
    $('bk-list').innerHTML = people(function (d) { return C.owesPd(d, term, S); }).map(function (uid) {
      var hide = q && name(uid).toLowerCase().indexOf(q) === -1;
      return '<li' + (hide ? ' class="hidden"' : '') + '><label style="display:flex; gap:0.5rem; align-items:center; width:100%; cursor:pointer;"><input type="checkbox" class="bk-cb" data-uid="' + esc(uid) + '"' + (bkSel[uid] ? ' checked' : '') + '><span class="bro-name">' + esc(name(uid)) + '</span></label></li>';
    }).join('');
    $('bk-list').querySelectorAll('.bk-cb').forEach(function (cb) { cb.addEventListener('change', function () { bkSel[this.getAttribute('data-uid')] = this.checked; $('bk-count').textContent = selected().length + ' selected'; }); });
    $('bk-count').textContent = selected().length + ' selected';
  }
  function renderKinds() {
    var was = $('bk-kind').value;
    $('bk-kind').innerHTML = C.pdKindList(S).filter(function (k) { return k.dated !== false; }).map(function (k) { return '<option value="' + esc(k.key) + '">' + esc(k.label || k.key) + '</option>'; }).join('');
    if (was) $('bk-kind').value = was; else kindHours();
  }
  function kindHours() { var k = (S.pdKinds || {})[$('bk-kind').value]; $('bk-hours').value = k && Number(k.hours) > 0 ? k.hours : ''; }

  /** For the current semester, so not from a page left open over Start; approving an entry goes by the entry's own semester. */
  function bulkCredit() {
    var btn = $('btn-bulk'); if (btn.disabled) return;
    var evName = $('bk-event').value.trim(), kind = $('bk-kind').value, k = (S.pdKinds || {})[kind] || {}, raw = $('bk-hours').value;
    var today = C.ymd(new Date()), date = $('bk-date').value || today, uids = selected();
    if (!evName) return setStatus('bk-status', 'Name the event.', 'error');
    var hoursProblem = C.pdHoursProblem(raw);
    if (hoursProblem) return setStatus('bk-status', hoursProblem, 'error');
    if (!uids.length) return setStatus('bk-status', 'Pick who came.', 'error');
    var problem = C.serviceDateProblem(date, today, all.termRecord);
    if (problem === 'missing') return setStatus('bk-status', 'Pick a real date.', 'error');
    if (problem) return setStatus('bk-status', 'That date is ' + problemText(termLabel(term), problem) + '.', 'error');
    var hours = parseFloat(raw), key = 'bulk_' + kind + '_' + C.nameKey(evName) + '_' + date.replace(/-/g, ''), updates = {}, now = new Date().toISOString();
    uids.forEach(function (uid) {
      updates['pdHours/' + term + '/' + uid + '/' + key] = { kind: kind, kindLabel: k.label || kind, title: evName, hours: hours, requestedHours: hours, date: date, name: name(uid), status: 'approved', submittedAt: firebase.database.ServerValue.TIMESTAMP, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: now, reviewNote: 'Credited by the PD chair', vouchedBy: '', description: '' };
    });
    if (!confirm('Credit ' + hoursWord(hours) + ' (' + (k.label || kind) + ') for "' + evName + '" to ' + uids.length + (uids.length === 1 ? ' person?' : ' people?'))) return;
    // The same event under another kind: a wrong kind being put right, or two things on one day.
    var other = {}, others = [];
    uids.forEach(function (uid) {
      var mine = (all.pdHours || {})[uid] || {};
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
      setStatus('bk-status', 'Credited ' + uids.length + '.', 'success'); bkSel = {}; $('bk-event').value = '';
      PortalOps.logChange(term, 'pd', key, 'Credited ' + hours + 'h PD (' + (k.label || kind) + ') for ' + evName + ' to ' + uids.length + ' people' + (replace ? ', in place of ' + others.join(' and ') : ''), me);
      return reload();
    }).catch(function (err) { setStatus('bk-status', err.message || 'Could not save. Try again.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  function renderAll() {
    var on = C.pdApplies(S, term), from = S.policy.pd.fromTerm;
    $('pd-off').classList.toggle('hidden', on);
    $('pd-off').textContent = on ? '' : (C.TERM_RE.test(String(from)) && C.termOrder(from, term) > 0
      ? 'PD hours start in ' + C.termName(from) + '. Nobody can send any until that semester is started on Semester setup, and nothing is required before then.'
      : 'PD hours are switched off: the first semester on Chapter settings is not a code like ' + term + '.');
    $('btn-bulk').disabled = !on;
    ['card-progress', 'card-credit'].forEach(function (id) { $(id).classList.toggle('hidden', !on); });   // nothing is required yet: nobody is short, and nobody is there to tick
    renderReview(); Card.showDecided(all.pdHours, prevPd, prev); renderProgress(); renderKinds(); renderBulkList();
  }

  function init() {
    PortalAuth.requirePerm(['pd']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm();
      $('bk-date').value = C.ymd(new Date());
      $('bk-date').max = C.ymd(new Date());
      Card.wire($('rv-list'), showTotals, review);
      Card.wireDecided({ node: 'pdHours', type: 'pd', me: me, term: term, name: name, reload: reload, chips: chips, what: function (e) { return [e.title, e.kindLabel || e.kind].filter(Boolean).join(' · '); },
        date: dateText, hours: function (e) { return e.hours + ' h'; } });
      $('btn-bulk').addEventListener('click', bulkCredit);
      $('bk-kind').addEventListener('change', kindHours);
      $('bk-search').addEventListener('input', renderBulkList);
      $('bk-none').addEventListener('click', function () { bkSel = {}; renderBulkList(); });
      $('pg-search').addEventListener('input', renderProgress);
      $('pg-filter').addEventListener('change', renderProgress);
      return reload(true).then(countPrevious);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
