/**
 * Standards Board — the live Demerit Dashboard (the old Dashboard tab's
 * numbers, computed), the excuse queue, adjustments, standing overrides and roll-over.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, money = C.money;
  var me = null, S = null, term = null, all = null;
  var canEdit = false;   // only Standards (and admins) change demerits; settings holders get a read-only board
  var openRows = {};     // uid -> true while that brother's row is open, so a re-render (search, a write) keeps it open

  function $(id) { return document.getElementById(id); }

  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { var d = all.directory[uid]; return d ? d.name : uid; }
  function pill(t, cls) { return '<span class="chip' + (cls ? ' chip--' + cls : '') + '">' + esc(t) + '</span>'; }
  function tag(t, cls) { return '<span class="tag' + (cls ? ' tag--' + cls : '') + '">' + esc(t) + '</span>'; }
  var cap = C.cap;
  /** "Nov 29": the term is in the page title, so dates drop the year. */
  var day = C.shortDate;
  function demerits(n) { return n === 1 ? '1 demerit' : n + ' demerits'; }
  /** Demerits as typed: halves count (hours can be 7.5), to two decimals. NaN when it is not a number. */
  function typedPoints(v) { return C.round2(parseFloat(v)); }
  function standingCls(s) { return s === 'bad' ? 'bad' : (s === 'warning' ? 'warn' : 'good'); }
  function standingLabel(s) { return s === 'bad' ? 'Bad' : (s === 'warning' ? 'Warning' : 'Good'); }
  function statusLabel(s) { return (S.statuses && S.statuses[s] && S.statuses[s].label) || cap(s); }
  var labelOf = C.termLabel;
  /** One dotted-leader line: "Carried in ........ 4". */
  function ledgerRow(label, value, valueCls, rowCls) {
    return '<li class="ledger-row' + (rowCls ? ' ' + rowCls : '') + '"><span class="ledger-label">' + esc(label) + '</span><span class="ledger-leader"></span><span class="ledger-value' + (valueCls ? ' ' + valueCls : '') + '">' + esc(value) + '</span></li>';
  }

  function reload() {
    return PortalOps.loadTermFacts(term).then(function (f) { all = f; S = f.settings; $('page-term').textContent = labelOf(f.termRecord, term); renderAll(); });
  }

  function computeRows(includeInactive) {
    return Object.keys(all.directory).filter(function (uid) {
      var d = all.directory[uid];
      return includeInactive ? d.status !== 'pnm' : C.isActiveStatus(d.status, S);
    }).map(function (uid) {
      var r = C.computeDemerits(uid, PortalOps.factsFor(term, uid, all), S, { pnm: C.pledgeRules(all.directory[uid], term), term: term });   // a new brother owes the pledge hours in the term he pledged
      r.name = name(uid); r.roll = C.rollKey(all.directory[uid].rollNumber); r.status = all.directory[uid].status;
      r.owes = C.owesHours(all.directory[uid], term, S);   // Co-op, Abroad and Alumni members owe no hours and carry none
      return r;
    });
  }

  function canReadPd() { return (all.denied || []).indexOf('pdHours') === -1; }

  function renderDashboard() {
    var f = $('db-filter').value, q = ($('db-search').value || '').trim().replace(/^#/, '').toLowerCase();   // '#204' finds roll 204
    var rows = computeRows(f === 'all');
    var active = rows.filter(function (r) { return C.isActiveStatus(r.status, S); });
    $('db-active').textContent = active.length;
    $('db-warn').textContent = active.filter(function (r) { return r.standing === 'warning'; }).length;
    $('db-bad').textContent = active.filter(function (r) { return r.standing === 'bad'; }).length;
    $('db-high').textContent = active.length ? Math.max.apply(null, active.map(function (r) { return r.total; })) : '—';
    var shown = rows.filter(function (r) {
      if (f === 'bad' && r.standing !== 'bad') return false;
      if (f === 'warning' && r.standing !== 'warning') return false;
      if (q && (r.name + ' ' + r.roll).toLowerCase().indexOf(q) === -1) return false;
      return true;
    }).sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); });
    $('db-count').textContent = shown.length + (shown.length === 1 ? ' brother' : ' brothers');
    // One row per brother: name, roll, buy-out, standing and total on the summary line; the breakdown that adds up to
    // the total, the member link and the standing override inside.
    $('db-list').innerHTML = shown.length ? shown.map(function (r) {
      var ov = (all.standing || {})[r.uid], active = C.isActiveStatus(r.status, S), bad = r.standing === 'bad';
      var override = !!(ov && ov.override);
      var meta = [active ? '' : '<span>' + esc(statusLabel(r.status)) + '</span>',
        '<span' + (r.buyout ? ' class="is-bad"' : '') + '>Buy-out ' + (r.buyout ? esc(money(r.buyout)) : 'none') + '</span>',
        override ? '<span>Override</span>' : ''].filter(Boolean).join(' ');
      var svc = (r.owes ? C.serviceProgress(r.service, '\u00a0h') : r.service.approvedHours + '\u00a0h') + (r.service.eventsRequired ? ' \u00b7 ' + r.service.distinctEvents + (r.service.distinctEvents === 1 ? '\u00a0event' : '\u00a0events') : '');
      return '<details class="roster-item' + (active ? '' : ' is-muted') + '" data-uid="' + esc(r.uid) + '"' + (openRows[r.uid] ? ' open' : '') + '>' +
        '<summary><span class="roster-line">' +
          '<span class="roster-name">' + esc(r.name) + (r.roll ? ' <span class="roster-roll">#' + esc(r.roll) + '</span>' : '') + '</span>' +
          '<span class="roster-meta">' + meta + '</span>' +
          '<span class="roster-chip">' + pill(standingLabel(r.standing), standingCls(r.standing)) + '</span>' +
          '<span class="roster-total' + (bad ? ' is-bad' : '') + '"><span class="visually-hidden">Total </span>' + esc(r.total) + '</span>' +
          '<span class="roster-chev" aria-hidden="true"></span>' +
        '</span></summary>' +
        '<div class="roster-body">' +
          '<ul class="ledger roster-ledger">' +
            ledgerRow('Carried in', r.rolloverPoints) +
            ledgerRow('Chapter absences (' + r.chapterAbsences + ')', r.chapterDemerits) +
            ledgerRow('Other events', r.otherEventDemerits) +
            ledgerRow('Late payments', r.paymentDemerits) +
            ledgerRow('Adjustments', r.adjustmentsTotal, r.adjustmentsTotal < 0 ? 'is-good' : '') +
            ledgerRow('Service credit', r.serviceCredit, r.serviceCredit < 0 ? 'is-good' : '') +
            (r.attendanceCredit ? ledgerRow('Attendance credit', r.attendanceCredit, r.attendanceCredit < 0 ? 'is-good' : '') : '') +
            ledgerRow('Total', r.total, bad ? 'is-bad' : '', 'is-total') +
          '</ul>' +
          '<ul class="ledger roster-foot">' +
            ledgerRow('Buy-out', r.buyout ? money(r.buyout) : 'none', r.buyout ? 'is-bad' : '') +
            ledgerRow('Service', svc) +
            (r.pd.applies && canReadPd() ? ledgerRow('PD hours', r.pd.approvedHours + (r.owes ? ' of ' + r.pd.hoursRequired : '') + '\u00a0h') : '') +
            ledgerRow('Next term carry', r.owes && r.shortfallNext ? '+' + r.shortfallNext : '0') +
          '</ul>' +
          (override ? '<p class="roster-note">Standing set to ' + esc(standingLabel(ov.override)) + ' by override' + (ov.reason ? ': ' + esc(ov.reason) : '') + '</p>' : '') +
          '<div class="roster-actions"><a class="btn secondary" href="member?uid=' + encodeURIComponent(r.uid) + '">Member page</a>' +
            (canEdit ? '<button type="button" class="btn secondary ov-btn" data-uid="' + esc(r.uid) + '">Standing override…</button>' : '') + '</div>' +
        '</div></details>';
    }).join('') : '<p class="section-empty">Nobody matches.</p>';
    $('db-list').querySelectorAll('.roster-item').forEach(function (d) { d.addEventListener('toggle', function () { openRows[this.getAttribute('data-uid')] = this.open; }); });
    $('db-list').querySelectorAll('.ov-btn').forEach(function (b) { b.addEventListener('click', function () { overrideStanding(this.getAttribute('data-uid')); }); });
  }

  function overrideStanding(uid) {
    if (!canEdit) return;
    var cur = (all.standing || {})[uid] || {};
    var v = prompt('Standing override for ' + name(uid) + '. Type good, warning or bad, or leave it blank to remove the override.', cur.override || '');
    if (v === null) return;
    v = v.trim().toLowerCase();
    if (v && ['good', 'warning', 'bad'].indexOf(v) === -1) return alert('Use good, warning or bad.');
    var reason = v ? prompt('Reason (kept on record):', cur.reason || '') : '';
    if (reason === null) return;   // Cancel at the reason stops it too
    var rec = v ? { override: v, reason: reason, setBy: me.uid, setByName: me.name || '', setAt: new Date().toISOString() } : null;
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref('standing/' + term + '/' + uid).set(rec); }).then(function () {
      PortalOps.logChange(term, 'standing', uid, (v ? 'Standing override ' + v + ' for ' : 'Removed standing override for ') + name(uid) + (reason ? ': ' + reason : ''), me);
      return reload();
    }, function (err) { alert((err.message || 'Failed.') + (reason ? '\n\nYou typed: ' + reason : '')); })   // the prompt is gone, so the reason is shown once more
      .catch(function (err) { alert(err.message || 'Failed.'); });
  }

  // ── Excuses ──
  // The queue Standards works from: what is at stake, whether it came in on time,
  // what the brother's term looks like, the reason and any photos.

  var excTab = 'pending', excGroup = 'event', excSel = {}, demCache = {};
  var KIND = { absent: 'Absent', late: 'Arriving late', leaveEarly: 'Leaving early' };

  function allExcuses() {
    var list = [];
    Object.keys(all.excuses || {}).forEach(function (uid) {
      Object.keys(all.excuses[uid]).forEach(function (id) { list.push(Object.assign({}, all.excuses[uid][id], { uid: uid, id: id })); });
    });
    return list;
  }
  function excEvent(x) { return x.eventId ? ((all.events || {})[x.eventId] || { title: x.eventId, missing: true }) : { title: x.eventText || 'Unlisted event', date: x.eventDate, unlisted: true }; }
  function demFor(uid) { return demCache[uid] || (demCache[uid] = C.computeDemerits(uid, PortalOps.factsFor(term, uid, all), S, { pnm: C.pledgeRules(all.directory[uid], term), term: term })); }

  /**
   * One request: a 44px tick box (pending, editors only), then the name with the kind and status chips, the event,
   * tags (timing, category, doctor's note, request n of m, PNM), what is at stake, the reason, photos, the decided
   * line, and the link-to-event select, note and Approve/Deny for editors.
   */
  function excuseCard(x, counts) {
    var ev = excEvent(x), def = S.eventTypes[ev.type] || S.eventTypes.other;
    var dem = demFor(x.uid), free = C.freeAbsences(dem, S);
    var k = x.uid + '|' + x.id, kind = x.kind || 'absent', photos = PortalPhotos.photoIdList(x.photoIds).length;
    var tags = [
      x.afterEvent ? tag('Sent after the event', 'bad') : (x.lateSubmission ? tag('Late request, inside ' + S.policy.attendance.excuseHoursBefore + ' h', 'warn') : tag('On time', 'good')),
      x.category ? tag(cap(x.category)) : '',
      x.category === 'sick' ? (photos ? tag('Photo attached', 'good') : tag("No doctor's note", 'warn')) : '',
      tag('Request ' + counts.nth + ' of ' + counts.total + ' this term'),
      (all.directory[x.uid] || {}).status === 'pnm' ? tag('PNM') : ''
    ].join('');
    var stakes = '<span>' + (ev.unlisted ? 'Event not linked yet' : esc(demerits(def.unexcused) + ' unexcused, ' + def.excused + ' excused')) + '</span>' +
      (ev.type === 'chapter' ? '<span>' + esc(free.left) + ' of ' + esc(free.allowed) + ' free absences left</span>' : '') +
      pill('Now at ' + demerits(dem.total), dem.standing === 'bad' ? 'bad' : (dem.standing === 'warning' ? 'warn' : ''));
    var kindChip = pill(KIND[kind] + (x.time ? ' ~' + x.time : ''), kind === 'absent' ? 'bad' : 'warn');
    var statusChip = pill(x.status === 'pending' ? (canEdit ? 'To decide' : 'Waiting') : cap(x.status), x.status === 'approved' ? 'good' : (x.status === 'denied' ? 'bad' : 'warn'));
    var linkSel = ev.unlisted ? '<select class="field exc-link" data-k="' + esc(k) + '" aria-label="Link to an event"><option value="">Link to an event…</option>' +
      C.values(all.events).sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); }).map(function (e) { return '<option value="' + esc(e.key) + '">' + esc(e.title) + (e.date ? ' · ' + day(e.date) : '') + '</option>'; }).join('') + '</select>' : '';
    var decided = x.status !== 'pending', pick = !decided && canEdit, off = deciding[k] ? ' disabled' : '';
    if (!canEdit) linkSel = '';
    return '<div class="req-card" data-k="' + esc(k) + '">' +
      (pick ? '<label class="tap-check"><input type="checkbox" class="exc-cb" data-k="' + esc(k) + '"' + (excSel[k] ? ' checked' : '') + off + '><span class="visually-hidden">Select ' + esc(name(x.uid) + ', ' + ev.title) + '</span></label>' : '') +
      '<div class="req-main">' +
      '<div class="req-title-line"><strong class="req-name">' + esc(name(x.uid)) + '</strong><span class="req-chips">' + kindChip + statusChip + '</span></div>' +
      '<div class="req-event">' + ['<span>' + esc(ev.title) + '</span>', ev.date ? '<span>' + esc(day(ev.date)) + '</span>' : '', ev.unlisted ? '' : '<span>' + esc(def.label) + '</span>'].filter(Boolean).join(' ') + '</div>' +
      '<div class="req-tags">' + tags + '</div>' +
      '<div class="req-stakes">' + stakes + '</div>' +
      '<div class="req-body req-reason">' + esc(x.reason || '') + '</div>' +
      PortalPhotos.buttonsHtml('excuse', term, x.uid, x.photoIds) +
      (decided ? '<p class="req-decided">' + esc(cap(x.status)) + (x.reviewedByName ? ' by ' + esc(x.reviewedByName) : '') + (x.reviewedAt ? ' · ' + esc(day(new Date(x.reviewedAt))) : '') + (x.reviewNote ? ' · “' + esc(x.reviewNote) + '”' : '') + '</p>' : '') +
      (!canEdit ? '</div></div>' :
      '<div class="req-actions">' + linkSel +
      '<input class="field exc-note" data-k="' + esc(k) + '" placeholder="Note back to them (optional)" aria-label="Note back to ' + esc(name(x.uid)) + ' (optional)" value="' + (decided ? esc(x.reviewNote || '') : '') + '">' +
      (x.status !== 'approved' ? '<button type="button" class="btn exc-act" data-k="' + esc(k) + '" data-v="approved"' + off + '>' + (decided ? 'Change to approved' : 'Approve') + '</button>' : '') +
      (x.status !== 'denied' ? '<button type="button" class="btn danger exc-act" data-k="' + esc(k) + '" data-v="denied"' + off + '>' + (decided ? 'Change to denied' : 'Deny') + '</button>' : '') +
      '</div></div></div>');
  }

  function renderExcuses() {
    if ((all.denied || []).indexOf('excuses') !== -1) {
      $('exc-count').textContent = '';
      $('exc-list').innerHTML = '<p class="section-empty">Only exec and admins can see excuse requests.</p>';
      return;
    }
    demCache = {};
    var list = allExcuses();
    var perBrother = {};
    list.slice().sort(function (a, b) { return (a.submittedAt || 0) - (b.submittedAt || 0); }).forEach(function (x) {
      var c = perBrother[x.uid] || (perBrother[x.uid] = { total: 0, nth: {} }); c.total++; c.nth[x.id] = c.total;
    });
    var pending = list.filter(function (x) { return x.status === 'pending'; });
    $('exc-count').textContent = pending.length ? pending.length + (canEdit ? ' to decide' : ' waiting') : 'All caught up';
    var q = ($('exc-search').value || '').trim().toLowerCase();
    var shown = list.filter(function (x) {
      if (excTab === 'pending' && x.status !== 'pending') return false;
      if (excTab === 'decided' && x.status === 'pending') return false;
      if (q && (name(x.uid) + ' ' + excEvent(x).title + ' ' + (x.reason || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var groups = Object.create(null), order = [];   // no key of its own: an event id somebody made up can be any word
    shown.forEach(function (x) {
      var ev = excEvent(x);
      var key = excGroup === 'event' ? (x.eventId || 'unlisted:' + ev.title) : x.uid;
      if (!groups[key]) { groups[key] = { label: excGroup === 'event' ? ev.title : name(x.uid), sub: excGroup === 'event' ? (ev.date ? day(ev.date) : '') : '', sort: excGroup === 'event' ? String(ev.date || '9999') : name(x.uid), items: [] }; order.push(key); }
      groups[key].items.push(x);
    });
    order.sort(function (a, b) { return groups[a].sort.localeCompare(groups[b].sort); });
    if (excTab !== 'pending' && excGroup === 'event') order.reverse();
    $('exc-list').innerHTML = order.length ? order.map(function (k) {
      var g = groups[k];
      g.items.sort(function (a, b) { return (a.submittedAt || 0) - (b.submittedAt || 0); });
      return '<h3 class="group-head"><span class="group-title">' + esc(g.label) + '</span>' + (g.sub ? '<span class="group-date">' + esc(g.sub) + '</span>' : '') + pill(g.items.length + (g.items.length === 1 ? ' request' : ' requests')) + '</h3>' +
        g.items.map(function (x) { return excuseCard(x, { nth: perBrother[x.uid].nth[x.id], total: perBrother[x.uid].total }); }).join('');
    }).join('') : '<p class="section-empty">' + (excTab === 'pending' ? (canEdit ? 'Nothing waiting on you.' : 'Nothing waiting.') : 'No requests match.') + '</p>';

    var box = $('exc-list');
    PortalPhotos.wire(box);
    if (excTab === 'pending' && shown.length <= 12) PortalPhotos.loadAll(box);
    box.querySelectorAll('.exc-cb').forEach(function (cb) { cb.addEventListener('change', function () { excSel[this.getAttribute('data-k')] = this.checked; renderBulkBar(); }); });
    box.querySelectorAll('.exc-act').forEach(function (b) {
      b.addEventListener('click', function () { decide([this.getAttribute('data-k')], this.getAttribute('data-v')); });
    });
    renderBulkBar();
  }

  function renderBulkBar() {
    var n = Object.keys(excSel).filter(function (k) { return excSel[k]; }).length;
    $('exc-bulk').classList.toggle('hidden', n === 0);
    $('exc-sel-count').textContent = n + ' selected';
  }

  var deciding = {};   // by key: a decision that is being saved. Its card is switched off until the page has been read again.
  function field(cls, k) { return document.querySelector('.' + cls + '[data-k="' + k + '"]'); }
  function lockCards() {
    $('exc-list').querySelectorAll('.exc-act, .exc-cb').forEach(function (el) { el.disabled = !!deciding[el.getAttribute('data-k')]; });
  }
  /**
   * A request goes by its own semester: on a page left open over Start it can still be decided, and only there. Each one is saved
   * by itself: one that was taken back or decided meanwhile is left as it is and named, and one that fails stays ticked.
   */
  function decide(keys, decision) {
    keys = keys.filter(function (k) { return !deciding[k]; });
    if (!canEdit || !keys.length) return;
    var byKey = {};
    allExcuses().forEach(function (x) { byKey[x.uid + '|' + x.id] = x; });
    var jobs = keys.map(function (k) {
      var x = byKey[k]; if (!x) return null;
      var noteEl = field('exc-note', k), linkEl = field('exc-link', k);
      var patch = linkEl && linkEl.value ? { eventId: linkEl.value } : null;
      if (!x.eventId && !patch && decision === 'approved' && (x.kind || 'absent') === 'absent') return { error: name(x.uid) + ': link this request to an event first so the approval can count.' };
      return { k: k, x: x, note: noteEl ? noteEl.value.trim() : '', patch: patch };
    }).filter(Boolean);
    var bad = jobs.filter(function (j) { return j.error; });
    if (bad.length) return alert(bad[0].error);
    var trouble = [], left = {}, failed = {}, old = jobs.length < keys.length;   // what to say; what stays ticked; whether the page shows something that is not so any more
    jobs.forEach(function (j) { deciding[j.k] = true; });
    lockCards();
    Promise.all(jobs.map(function (j) {
      return PortalOps.decideExcuse(term, j.x, decision, j.note, me, j.patch).then(function (saved) {
        old = true;
        if (!saved) trouble.push(name(j.x.uid) + '\'s request was taken back or already decided, so nothing was changed.');
        else PortalOps.logChange(term, 'excuse', j.x.uid, decision + ' excuse for ' + name(j.x.uid) + ' (' + excEvent(Object.assign({}, j.x, j.patch || {})).title + ')' + (j.x.status !== 'pending' ? ', was ' + j.x.status : ''), me);
      }, function (err) {
        left[j.k] = excSel[j.k]; failed[j.k] = true;
        trouble.push((jobs.length > 1 ? name(j.x.uid) + ': ' : '') + (err.message || 'Failed.'));
      });
    })).then(function () {
      if (!old) return;   // nothing was saved: the page stays as it is, with the notes that were typed
      excSel = left;
      return reload().then(function () {   // what was typed for one that failed is still there to send again
        jobs.forEach(function (j) {
          var noteEl = field('exc-note', j.k), linkEl = field('exc-link', j.k);
          if (!failed[j.k]) return;
          if (noteEl) noteEl.value = j.note;
          if (linkEl && j.patch) linkEl.value = j.patch.eventId;
        });
      });
    }).catch(function (err) { trouble.push(err.message || 'Failed.'); })
      .then(function () {
        jobs.forEach(function (j) { delete deciding[j.k]; });
        lockCards();
        if (trouble.length) alert(trouble.join('\n'));
      });
  }

  // ── Adjustments ──

  function renderAdjustments() {
    var sel = $('adj-uid');
    var people = Object.keys(all.directory).filter(function (u) { return all.directory[u].status !== 'pending'; })
      .sort(function (a, b) { return name(a).localeCompare(name(b)); });
    if (!sel.options.length) sel.innerHTML = people.map(function (u) { return '<option value="' + esc(u) + '">' + esc(name(u)) + (C.isActiveStatus(all.directory[u].status, S) ? '' : ' (' + esc(all.directory[u].status) + ')') + '</option>'; }).join('');
    var list = [];
    Object.keys(all.adjustments || {}).forEach(function (uid) { Object.keys(all.adjustments[uid]).forEach(function (id) { list.push(Object.assign({ uid: uid }, all.adjustments[uid][id])); }); });
    list.sort(function (a, b) { return String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')); });
    $('adj-list').innerHTML = list.slice(0, 60).map(function (a) {
      var by = a.enteredBy || a.createdByName || '';
      return '<li class="stack-row"><span class="stack-row-head"><span class="stack-row-title">' + esc(name(a.uid)) + '</span><span class="stack-row-key' + (a.points > 0 ? ' is-plus' : (a.points < 0 ? ' is-minus' : '')) + '">' + esc((a.points > 0 ? '+' : '') + a.points) + '</span></span>' +
        '<span class="stack-row-meta"><span>' + esc(day(a.date)) + '</span>' + (a.reason ? '<span class="adj-reason">' + esc(a.reason) + '</span>' : '') + '</span>' +
        (by ? '<p class="stack-row-note adj-by">By ' + esc(by) + '</p>' : '') + '</li>';
    }).join('') || '<li class="section-empty">None yet.</li>';
  }

  function addAdjustment() {
    var btn = $('btn-adj'); if (!canEdit || btn.disabled) return;
    var uid = $('adj-uid').value, points = typedPoints($('adj-points').value), reason = $('adj-reason').value.trim(), date = $('adj-date').value || C.ymd(new Date());
    if (!uid) return setStatus('adj-status', 'Pick a brother.', 'error');
    if (isNaN(points) || points === 0) return setStatus('adj-status', 'Enter a non-zero change (negative = credit).', 'error');
    if (!reason) return setStatus('adj-status', 'Give a reason.', 'error');
    btn.disabled = true; setStatus('adj-status', 'Adding…');
    PortalOps.requireSameTerm(term).then(function () {
      return PortalOps.db.ref('adjustments/' + term + '/' + uid).push(Object.assign({ points: points, reason: reason, date: date, enteredBy: me.name || '' }, PortalOps.audit(me)));
    }).then(function () {
      setStatus('adj-status', 'Added.', 'success'); $('adj-points').value = ''; $('adj-reason').value = '';
      PortalOps.logChange(term, 'adjustment', uid, (points > 0 ? '+' : '') + points + ' for ' + name(uid) + ': ' + reason, me);
      return reload();
    }).catch(function (err) { setStatus('adj-status', err.message || 'Failed.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  // ── Roll-over ──

  function renderRollover() {
    var ro = all.rollover || {};
    var uids = Object.keys(ro).sort(function (a, b) { return (ro[b].points || 0) - (ro[a].points || 0) || name(a).localeCompare(name(b)); });
    $('ro-list').innerHTML = uids.length ? uids.map(function (uid) {
      return '<li class="stack-row"><span class="ro-who"><span class="stack-row-title">' + esc(name(uid)) + '</span>' + (ro[uid].from ? '<span class="stack-row-meta"><span>From ' + esc(C.termName(ro[uid].from)) + '</span></span>' : '') + '</span>' +
        (canEdit ? '<label class="ro-field"><span class="visually-hidden">Roll-over points for ' + esc(name(uid)) + '</span><input type="number" step="any" class="field ro-input" data-uid="' + esc(uid) + '" value="' + esc(ro[uid].points || 0) + '"></label>' : '<span class="stack-row-key">' + esc(ro[uid].points || 0) + '</span>') + '</li>';
    }).join('') : '<li class="section-empty">Nothing carried in.</li>';
    $('ro-list').querySelectorAll('.ro-input').forEach(function (inp) {
      var uid = inp.getAttribute('data-uid'), orig = inp.value;
      inp.addEventListener('change', function () {
        if (!canEdit) return;
        var v = typedPoints(inp.value); if (inp.disabled || isNaN(v) || String(v) === orig) return;
        inp.disabled = true;
        PortalOps.requireSameTerm(term).then(function () {
          var put = { points: v, updatedBy: me.uid, updatedAt: new Date().toISOString() };
          // "Set to 0: pledged in Fall 2026 (was 9)" (OpsCore.pledgedLastTerm) is not true any more, and the brother reads it on Stats.
          if (/^Set to 0: /.test(ro[uid].note || '')) put.note = 'Corrected by Standards';
          return PortalOps.db.ref('rollover/' + term + '/' + uid).update(put);
        }).then(function () {
          PortalOps.logChange(term, 'rollover', uid, 'Roll-over for ' + name(uid) + ' changed ' + orig + ' → ' + v, me); orig = String(v); return reload();
        }, function (err) { alert('Roll-over ' + v + ' for ' + name(uid) + ' was not saved. ' + (err.message || '')); inp.value = orig; })   // the box shows what is stored
          .catch(function (err) { alert(err.message || 'Failed.'); }).then(function () { inp.disabled = false; });
      });
    });
  }

  // The parts of the term backup as an officer knows them (PortalOps.exportTermJson names what it could not read).
  var BACKUP_PARTS = { people: 'the names', termRecord: 'the dates of the semester', settings: 'the chapter settings', events: 'events', attendance: 'attendance', excuses: 'excuse requests', excuseFlags: 'who is excused',
    adjustments: 'adjustments', rollover: 'roll-over', standing: 'standing overrides', ledger: 'dues and payments', service: 'service hours', pdHours: 'PD hours', changeLog: 'the change log' };
  var SLOW_MS = 12000;   // when the button says that no answer has come
  function exportJson(t, btn) {
    if (btn.disabled) return;
    // Without a connection a read waits for good, so the button says what it is doing. The file still comes when the connection is back.
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Getting the backup…';
    var timer = setTimeout(function () { btn.textContent = 'No answer yet. Check your connection.'; }, SLOW_MS);
    PortalOps.exportTermJson(t).then(function (obj) {
      var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'chapter-ops-' + t + '.json'; a.click();
      if (!obj.notRead) PortalOps.logChange(term, 'backup', t, 'Downloaded the backup of ' + C.termName(t), me);   // Officer help ticks its step by this line
      if (obj.notRead) alert('This backup is not complete. These parts could not be read and are missing from the file: ' + obj.notRead.map(function (p) { return BACKUP_PARTS[p] || p; }).join(', ') + '.\n\nReload this page and download it again. If the same parts are still missing, ask an admin to download it.');
    }).catch(function (err) { alert(err.message || 'Export failed.'); })
      .then(function () { clearTimeout(timer); btn.textContent = label; btn.disabled = false; });
  }

  function renderAll() { renderDashboard(); renderExcuses(); renderAdjustments(); renderRollover(); }

  function init() {
    PortalAuth.requirePerm(['standards', 'settings']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      canEdit = PortalOps.hasPerm(me, 'standards');
      if (!canEdit) {
        $('adj-form').classList.add('hidden');
        $('btn-adj').closest('.portal-card').classList.add('hidden');
      }
      term = PortalOps.currentTerm();
      $('adj-date').value = C.ymd(new Date());
      $('db-search').addEventListener('input', renderDashboard);
      $('db-filter').addEventListener('change', renderDashboard);
      $('btn-adj').addEventListener('click', addAdjustment);
      $('exc-search').addEventListener('input', renderExcuses);
      [['exc-tab', function (v) { excTab = v; }], ['exc-group', function (v) { excGroup = v; }]].forEach(function (pair) {
        $(pair[0]).querySelectorAll('button').forEach(function (b) {
          b.addEventListener('click', function () {
            pair[1](this.getAttribute('data-v'));
            $(pair[0]).querySelectorAll('button').forEach(function (o) { o.classList.toggle('selected', o === b); o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
            renderExcuses();
          });
        });
      });
      function selectedKeys() { return Object.keys(excSel).filter(function (k) { return excSel[k]; }); }
      $('btn-exc-approve-sel').addEventListener('click', function () { if (confirm('Approve ' + selectedKeys().length + ' requests?')) decide(selectedKeys(), 'approved'); });
      $('btn-exc-deny-sel').addEventListener('click', function () { if (confirm('Deny ' + selectedKeys().length + ' requests?')) decide(selectedKeys(), 'denied'); });
      $('btn-exc-clear-sel').addEventListener('click', function () { excSel = {}; renderExcuses(); });
      $('btn-export-json').addEventListener('click', function () { exportJson(term, this); });
      // The semester before this one, once it is closed: only then is nothing in it still changing.
      var last = C.prevTerm(term);
      PortalOps.db.ref('terms/' + last + '/status').once('value').then(function (s) {
        if (s.val() !== 'closed') return;
        $('btn-export-last').textContent = 'Download the backup of ' + C.termName(last);
        $('btn-export-last').classList.remove('hidden');
        $('btn-export-last').addEventListener('click', function () { exportJson(last, this); });
      }).catch(function () {});
      PortalOps.keepLive(['attendance/' + term, 'service/' + term, 'events/' + term, 'directory']);
      return reload().then(function () {
        if (global.location.hash !== '#excuses') return;
        $('excuses').scrollIntoView();   // the button on Home; the browser's own jump ran before the roster above it was there
        global.history.replaceState(null, '', global.location.pathname + global.location.search);   // once: coming Back to this page does not jump again
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
