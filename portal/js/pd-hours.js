/**
 * PD hours: the Professional Development Chair's page. Review what brothers send, see who is still short, and
 * credit everyone who came to an event at once. What counts and its hours are set on Chapter Settings (settings/pdKinds).
 * Pledges owe none (OpsCore.owesPd), so they are on no list here.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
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
    if (!had.length) return 'Nothing approved yet.';
    return 'Already approved: ' + had.map(function (x) { return (x.title || x.kindLabel || 'entry') + ' (' + (x.title && x.kindLabel ? x.kindLabel + ', ' : '') + x.hours + ' h)'; }).join('; ') + '.';
  }

  /** Above the buttons: his approved PD hours now, and what they become with the hours in the box. A late entry goes by its own semester. */
  function showTotals(card) {
    var uid = card.getAttribute('data-uid'), t = card.getAttribute('data-term'), late = t !== term, rec = termRecFor(t), who = all.directory[uid];   // nobody there: the account was deleted, so no goal
    var closed = C.isClosedTerm(rec), settings = late ? PortalOps.termSettings(S, t, rec) : S, pnm = closed ? C.pnmInTerm(rec, uid, (who || {}).status) : C.pledgeRules(who, t), raw = card.querySelector('.rv-hours').value;
    var p = C.approvalPreview(((late ? prevPd : all.pdHours) || {})[uid], card.getAttribute('data-id'), C.serviceHoursProblem(raw) ? null : { hours: parseFloat(raw) }, function (list) { return C.pdSummary(list, settings, { pnm: pnm, term: t }); }, !!who && (closed || C.owesPd(who, t, settings))), html = C.approvalHtml(p);
    if (card.shownTotals !== html) card.querySelector('.rv-total').innerHTML = card.shownTotals = html;   // the same text again would be read out again
  }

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
    $('rv-list').innerHTML = pending.length ? pending.map(function (e) {
      var proof = [e.vouchedBy ? 'Vouched by ' + e.vouchedBy : (PortalPhotos.photoIdList(e.photoIds).length ? '' : 'No photo or voucher'), e.description || ''].filter(Boolean).join(' · ');
      return '<div class="cand" data-term="' + esc(e.term) + '" data-uid="' + esc(e.uid) + '" data-id="' + esc(e.id) + '" style="padding:0.6rem 0.8rem;"><div style="display:flex; gap:0.75rem; align-items:baseline; flex-wrap:wrap;"><strong>' + esc(name(e.uid)) + '</strong>' + (e.term !== term ? ' ' + pill(termLabel(e.term), 'warn') : '') + ' <span>' + esc(e.title || '') + '</span> ' + pill(e.hours + ' h', 'warn') + '</div>' +
        '<div class="step-hint" style="margin:0.25rem 0;">' + esc((e.kindLabel || e.kind || '') + ' · ' + (isDated(e) ? '' : 'sent ') + fmtDate(e.date)) + (proof ? '<br>' + esc(proof) : '') + '<br>' + esc(alreadyText(e)) + '</div>' +
        PortalPhotos.buttonsHtml('pd', e.term, e.uid, e.photoIds) + '<div class="rv-total" aria-live="polite"></div>' +
        '<div class="add-row" style="align-items:center;"><label class="check-line" style="margin:0;">Hours <input class="field rv-hours" type="number" min="0" max="24" step="0.25" inputmode="decimal" value="' + esc(e.hours) + '" style="max-width:90px; margin:0;"></label>' +
        '<input class="field rv-note" maxlength="500" placeholder="Note (optional)" aria-label="Note" style="flex:1 1 200px;max-width:280px;">' +
        '<button type="button" class="btn btn-primary btn-small rv-act" data-v="approved" style="margin:0;">Approve</button>' +
        '<button type="button" class="btn danger btn-small rv-act" data-v="denied" style="margin:0;">Deny</button></div><div class="status-line rv-msg"></div></div>';
    }).join('') : '<p class="section-empty">All caught up.</p>';
    $('rv-list').querySelectorAll('.cand').forEach(showTotals);
    PortalPhotos.wire($('rv-list'));
    if (pending.length <= 12) PortalPhotos.loadAll($('rv-list'));
    $('rv-list').querySelectorAll('.rv-act').forEach(function (b) { b.addEventListener('click', review); });
  }

  /**
   * The sentence after an approval for t when t is over and its missing PD hours were carried as demerits when now started;
   * else ''. now: this page's semester, or for an entry of that one the current one (the page was left open over Start).
   */
  function carriedText(t, now) {
    return now !== t && Number(PortalOps.termSettings(S, t, termRecFor(t)).policy.pd.perHourShort) > 0 ? ' ' + C.termName(now) + ' roll-overs were set at the start: ask Standards to correct this brother\'s roll-over with an adjustment if needed.' : '';
  }

  function review() {
    var card = this.closest('.cand'), msg = card.querySelector('.rv-msg');
    var uid = card.getAttribute('data-uid'), id = card.getAttribute('data-id'), t = card.getAttribute('data-term'), v = this.getAttribute('data-v');
    var entry = (((t === term ? all.pdHours : prevPd) || {})[uid] || {})[id] || {};
    function say(m) { msg.textContent = m; msg.className = 'status-line rv-msg error'; }
    msg.textContent = ''; msg.className = 'status-line rv-msg';
    setStatus('rv-status', '');
    var upd = { status: v, reviewedBy: me.uid, reviewedByName: me.name || '', reviewedAt: new Date().toISOString(), reviewNote: card.querySelector('.rv-note').value.trim() };
    if (v === 'approved') {
      var raw = card.querySelector('.rv-hours').value, hoursProblem = C.serviceHoursProblem(raw);
      if (hoursProblem) return say(hoursProblem);
      var problem = isDated(entry) ? C.serviceDateProblem(entry.date, C.ymd(new Date()), termRecFor(t)) : null;
      if (problem === 'future' || problem === 'before-term') return say('This entry\'s date is ' + problemText(termLabel(t), problem) + '. Deny it, or ask for it to be sent again with the right date.');
      upd.hours = parseFloat(raw);
    }
    var buttons = card.querySelectorAll('.rv-act');
    buttons.forEach(function (x) { x.disabled = true; });
    PortalOps.db.ref('pdHours/' + t + '/' + uid + '/' + id).update(upd).then(function () {
      PortalOps.logChange(t, 'pd', uid, v + (v === 'approved' ? ' ' + upd.hours + 'h PD' : ' PD entry') + ' for ' + name(uid), me);
      setStatus('rv-status', (v === 'approved' ? 'Approved ' + upd.hours + ' h for ' : 'Denied for ') + name(uid) + (t !== term ? ' (' + termLabel(t) + ')' : '') + '.' + (v === 'approved' && t !== term ? carriedText(t, term) : ''), 'success');
      if (v === 'approved' && t !== term) PortalOps.updateBoard('pd', me, t);
      return reload().then(function () {
        var more = v === 'approved' && t === term ? carriedText(t, PortalOps.currentTerm()) : '';
        if (more) setStatus('rv-status', 'Approved ' + upd.hours + ' h for ' + name(uid) + ' (' + termLabel(t) + ').' + more, 'success');
      });
    }).catch(function (err) { buttons.forEach(function (x) { x.disabled = false; }); say(err.message || 'Could not save. Try again.'); });
  }

  // ── Progress ──

  function renderProgress() {
    var q = ($('pg-search').value || '').trim().toLowerCase(), f = $('pg-filter').value, p = S.policy.pd, short = Number(p.perHourShort) || 0;
    $('pg-term').textContent = C.termName(term);
    var rows = people(function (d) { return C.owesPd(d, term, S); }).map(function (uid) { return { uid: uid, name: name(uid), s: summary(uid) }; });
    var met = rows.filter(function (r) { return r.s.met; }).length;
    $('pg-req').textContent = p.hoursRequired + ' h';
    $('pg-met').textContent = met; $('pg-short').textContent = rows.length - met;
    $('pg-total').textContent = Math.round(rows.reduce(function (t, r) { return t + r.s.approvedHours; }, 0) * 100) / 100;
    $('pg-penalty').textContent = (short > 0 ? 'A brother who falls short gets ' + short + (short === 1 ? ' demerit' : ' demerits') + ' per missing hour next term.'
      : 'Falling short gives no demerits: the number on Chapter settings is 0.') + ' Pledges owe no PD hours, and neither does a new brother in the semester he pledged.';
    var shown = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
      return f === 'short' ? !r.s.met : (f === 'met' ? r.s.met : true);
    }).sort(function (a, b) { return (a.s.approvedHours - b.s.approvedHours) || a.name.localeCompare(b.name); });
    $('pg-tbody').innerHTML = shown.length ? shown.map(function (r) {
      var what = r.s.entries.filter(function (e) { return e.status === 'approved'; }).map(function (e) { return e.title || e.kindLabel || ''; }).filter(Boolean).join(', ');
      return '<tr><td><a href="member?uid=' + encodeURIComponent(r.uid) + '">' + esc(r.name) + '</a></td><td class="stack-meta" data-label="Approved">' + r.s.approvedHours + '</td><td class="stack-meta' + (r.s.pendingHours ? '' : ' stack-skip') + '" data-label="Pending">' + (r.s.pendingHours || '—') + '</td><td class="stack-note' + (what ? '' : ' stack-skip') + '">' + esc(what || '—') + '</td><td class="stack-key">' + (r.s.met ? pill('met', 'good') : pill(r.s.hoursShort + ' h left', 'warn')) + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="section-empty">Nobody matches.</td></tr>';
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
    renderReview(); renderProgress(); renderKinds(); renderBulkList();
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
      $('rv-list').addEventListener('input', function (ev) { if (ev.target.classList.contains('rv-hours')) showTotals(ev.target.closest('.cand')); });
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
