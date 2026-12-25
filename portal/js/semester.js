/**
 * Semester Setup — the start-of-semester checklist in one place:
 *   1. start a new term (clean slate; carries service shortfalls and unpaid balances, charges dues, saves the
 *      closing term's numbers and who was a pledge; Start also applies the new term's statuses from the brothers'
 *      updates, Early Alumnus approvals and passed graduations, and dues follow those statuses; a roll-over needs his
 *      status before and after Start to count as active; only an admin can start a term whose statuses change, and
 *      nobody can while they cannot be read)
 *   2. schedule every event that can give or take demerits, in bulk
 *   3. download and clear photos from closed semesters
 * Everything operational is filed under settings/currentTerm, so "resetting"
 * the chapter is just pointing that at a new term id.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, S = null, term = null, events = {}, attendance = {}, drafts = [], preview = null;
  var haveEvents = false;   // the term's events are in: a list made before that could take the place of events with the same titles

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function types() { return C.sortByOrder(C.values(S.eventTypes)).filter(function (t) { return t.key !== 'pledge'; }); }
  function worth(typeKey) { var t = S.eventTypes[typeKey] || S.eventTypes.other; return t.unexcused + ' / ' + t.excused + (t.freePerTerm ? ' · ' + t.freePerTerm + ' free' : '') + (t.attended ? ' · ' + t.attended + ' attending' : ''); }

  // ── Summary + existing events ──

  function renderSummary() {
    $('sm-term').textContent = term; $('sm-term2').textContent = term;
    PortalOps.db.ref('terms/' + term).once('value').then(function (s) {
      var t = s.val() || {};
      var list = C.values(events), recorded = list.filter(function (e) { return e.recorded; }).length;
      $('sm-summary').textContent = (t.label || term) + (t.startDate ? ' · ' + fmtDate(t.startDate) + ' to ' + fmtDate(t.endDate) : '') + (t.duesDueDate ? ' · dues due ' + fmtDate(t.duesDueDate) : '') +
        ' · ' + list.length + ' events scheduled, attendance taken for ' + recorded + '.';
    }).catch(function () {});
  }

  function renderEvents() {
    var list = C.values(events).sort(function (a, b) { return String(a.date || '9999').localeCompare(String(b.date || '9999')) || String(a.title).localeCompare(String(b.title)); });
    $('ev-count').textContent = list.length + ' events';
    $('ev-tbody').innerHTML = list.length ? list.map(function (ev) {
      var def = S.eventTypes[ev.type] || S.eventTypes.other;
      return '<tr><td><strong>' + esc(ev.title) + '</strong></td><td class="stack-meta' + (ev.date ? '' : ' stack-skip') + '">' + esc(fmtDate(ev.date)) + '</td><td class="stack-meta">' + esc(ev.time || '') + '</td><td class="stack-meta">' + esc(def.label) + '</td><td class="stack-key">' + (ev.recorded ? 'taken' : '<span style="color:var(--muted);">not yet</span>') + '</td>' +
        '<td>' + (ev.recorded ? '' : '<button type="button" class="btn-text ev-del" data-id="' + esc(ev.key) + '">remove</button>') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="section-empty">Nothing scheduled yet.</td></tr>';
    $('ev-tbody').querySelectorAll('.ev-del').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = this.getAttribute('data-id'), ev = events[id] || {};
        if (!confirm('Remove "' + ev.title + '" from the calendar?')) return;
        PortalOps.db.ref('events/' + term + '/' + id).remove().then(function () { PortalOps.logChange(term, 'event', id, 'Removed event "' + ev.title + '"', me); })
          .catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
    renderSummary();
  }

  // ── Draft list (bulk scheduler) ──

  function renderDrafts() {
    var opts = types();
    $('draft-tbody').innerHTML = drafts.length ? drafts.map(function (d, i) {
      // data-label and aria-label: on a phone the row stacks into a small form with each box labelled (portal.css #draft-table)
      return '<tr data-i="' + i + '"><td data-label="Title"><input class="field d-title" aria-label="Title" value="' + esc(d.title) + '" style="min-width:150px; margin:0;"></td>' +
        '<td data-label="Date"><input class="field d-date" aria-label="Date" type="date" value="' + esc(d.date || '') + '" style="margin:0;"></td>' +
        '<td data-label="Starts"><input class="field d-time" aria-label="Starts" type="time" value="' + esc(d.time || '') + '" style="margin:0;"></td>' +
        '<td data-label="Type"><select class="field d-type" aria-label="Type" style="margin:0;">' + opts.map(function (t) { return '<option value="' + esc(t.key) + '"' + (t.key === d.type ? ' selected' : '') + '>' + esc(t.label) + '</option>'; }).join('') + '</select></td>' +
        '<td class="d-worth" style="white-space:nowrap; color:var(--muted); font-size:0.9375rem;">' + esc(worth(d.type)) + '</td>' +
        '<td><button type="button" class="btn-text d-del">remove</button></td></tr>';
    }).join('') : '<tr><td colspan="6" class="section-empty">Nothing in the list. Fill in the weekly meetings above or add a row.</td></tr>';
    $('draft-tbody').querySelectorAll('tr[data-i]').forEach(function (tr) {
      var i = +tr.getAttribute('data-i');
      tr.querySelector('.d-title').addEventListener('input', function () { drafts[i].title = this.value; });
      tr.querySelector('.d-date').addEventListener('change', function () { drafts[i].date = this.value; });
      tr.querySelector('.d-time').addEventListener('change', function () { drafts[i].time = this.value; });
      tr.querySelector('.d-type').addEventListener('change', function () { drafts[i].type = this.value; tr.querySelector('.d-worth').textContent = worth(this.value); });
      tr.querySelector('.d-del').addEventListener('click', function () { drafts.splice(i, 1); renderDrafts(); });
    });
  }

  function fillWeekly() {
    if (!haveEvents) return setStatus('draft-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var first = $('wk-first').value, last = $('wk-last').value;
    if (!first || !last) return setStatus('draft-status', 'Pick the first and last meeting dates.', 'error');
    var skip = $('wk-skip').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var dates = C.weeklyDates(first, last, $('wk-day').value, skip);
    if (!dates.length) return setStatus('draft-status', 'No dates fall on that day in that range.', 'error');
    var pattern = $('wk-title').value.trim() || 'Chapter {n}';
    var existing = C.values(events).filter(function (e) { return e.type === 'chapter'; }).length + drafts.filter(function (d) { return d.type === 'chapter'; }).length;
    var taken = {};
    C.values(events).forEach(function (e) { if (e.type === 'chapter' && e.date) taken[e.date] = true; });
    var added = 0;
    dates.forEach(function (d) {
      if (taken[d] || drafts.some(function (x) { return x.date === d && x.type === 'chapter'; })) return;
      existing++; added++;
      drafts.push({ title: pattern.replace('{n}', existing), date: d, time: $('wk-time').value || null, type: 'chapter' });
    });
    drafts.sort(function (a, b) { return String(a.date || '9999').localeCompare(String(b.date || '9999')); });
    setStatus('draft-status', added ? 'Added ' + added + ' meetings to the list. Review, then press Create.' : 'Those meetings are already scheduled.', added ? '' : 'error');
    renderDrafts();
  }

  function createDrafts() {
    if (!haveEvents) return setStatus('draft-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var rows = drafts.filter(function (d) { return (d.title || '').trim(); });
    if (!rows.length) return setStatus('draft-status', 'The list is empty.', 'error');
    var missing = rows.filter(function (d) { return !d.date; });
    if (missing.length && !confirm(missing.length + ' events have no date yet. Create them anyway?')) return;
    var updates = {}, used = {};
    Object.keys(events).forEach(function (k) { used[k] = true; });
    rows.forEach(function (d) {
      var base = C.nameKey(d.title) || 'event', key = base, n = 2;
      while (used[key]) key = base + '_' + (n++);
      used[key] = true;
      updates['events/' + term + '/' + key] = Object.assign({ title: d.title.trim(), date: d.date || null, time: d.time || null, type: d.type || 'other', recorded: false, notes: '' }, PortalOps.audit(me));
    });
    var btn = $('btn-draft-create'); btn.disabled = true; setStatus('draft-status', 'Creating…');
    PortalOps.db.ref().update(updates).then(function () {
      PortalOps.logChange(term, 'event', 'schedule', 'Scheduled ' + rows.length + ' events from Semester Setup', me);
      drafts = []; renderDrafts(); setStatus('draft-status', 'Created ' + rows.length + ' events.', 'success');
    }).catch(function (err) { setStatus('draft-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  // ── New term ──

  var WHY = { update: 'His update', graduated: 'Graduation passed', 'early alumnus': 'Early Alumnus approved' };

  function brothers(n) { return n === 1 ? '1 brother' : n + ' brothers'; }
  function statusCount(n) { return n === 1 ? '1 status' : n + ' statuses'; }
  function isAdmin() { return !!me && me.role === 'admin'; }
  function myName() { return String(me.name || me.email || '').slice(0, 200); }
  function statusLabel(s) { s = s || 'active'; return (S.statuses[s] && S.statuses[s].label) || C.cap(s); }

  /**
   * What Start needs for the new term's statuses (OpsCore.startStatusChanges), read now: { updates, profiles,
   * earlyAlum, marks, history }. Rejects when any read is refused or fails, so a part that cannot be read is never
   * taken as "no changes".
   */
  function loadStatusFacts(t) {
    var paths = ['updates/' + t, 'memberProfiles', 'earlyAlum/' + t, 'updateMarks/' + t, 'statusHistory'];
    return Promise.all(paths.map(function (p) { return PortalOps.db.ref(p).once('value').then(function (s) { return s.val() || {}; }); }))
      .then(function (r) { return { updates: r[0], profiles: r[1], earlyAlum: r[2], marks: r[3], history: r[4] }; });
  }
  function startChanges(dir, f, t) { return C.startStatusChanges(dir, f.updates, f.profiles, f.earlyAlum, f.marks, f.history, t); }

  /**
   * Only an admin may write users (the rules). Start changes the statuses and charges dues by them in one step, so a
   * non-admin cannot start a term whose statuses change: otherwise the dues Start charged would follow statuses that are
   * not stored, the Treasurer page (which goes by the stored ones) would disagree, and a graduation would be listed
   * nowhere afterwards.
   */
  function heldText(id) { return 'Only an admin can change statuses, so only an admin can start ' + C.termName(id) + ': Start changes them and charges dues by them in one step. Ask the Regent, the Vice-Regent or the Standards Chair to start it.'; }
  /**
   * The new term's statuses cannot be read: Start is held for everyone, admin included. A Start without them would
   * apply no graduation (statusesToApply never lists one, so it would be listed nowhere afterwards) and charge no dues,
   * and the Treasurer's Charge dues would then go by the stored statuses. The cause in plain words: a non-admin without
   * the members capability is refused those reads by the rules; otherwise the rules are not published yet, or the read failed.
   */
  function blindText(id) {
    var cause = !isAdmin() && !PortalOps.hasPerm(me, 'members')
      ? 'Your account does not have Member records access (only an admin can give it), or the database rules for brother updates are not published yet.'
      : 'The database rules for brother updates may not be published yet, or the read failed.';
    return 'The ' + C.termName(id) + ' status changes cannot be read, so Start is held: without them it cannot tell who graduates or who pays dues. ' + cause + ' Press Preview again once that is fixed.';
  }
  function staleText(id) { return 'What Start changes in ' + id + ' is different now from the preview, so nothing was started. Press Preview again.'; }
  /** True when two status change lists say the same: the same brothers, from, to, why and since, in order. */
  function sameChanges(a, b) {
    function sig(list) { return JSON.stringify((list || []).map(function (c) { return [c.uid, c.from, c.to, c.why, c.since || null]; })); }
    return !!a && !!b && sig(a) === sig(b);
  }
  function sameUids(a, b) { return !!a && !!b && JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort()); }

  /**
   * Adds more { path: value } writes to Start's one update. Firebase refuses a whole update that holds a path and its
   * child (see duesChargedAt in startTerm), so a path already there, or one above or below another, throws and
   * nothing is written.
   */
  function addWrites(updates, more) {
    var have = Object.keys(updates);
    Object.keys(more).forEach(function (p) {
      have.forEach(function (q) {
        if (p === q || p.indexOf(q + '/') === 0 || q.indexOf(p + '/') === 0) throw new Error('Start would write ' + p + ' and ' + q + ' in one update, so nothing was started.');
      });
      updates[p] = more[p];
      have.push(p);
    });
  }

  /** "Still open in F26: …", each count linked to the page that settles it. Zero counts are left out. */
  function openItemsHtml(o) {
    var parts = [];
    if (o.unpaidPeople) parts.push('<a href="treasurer">' + brothers(o.unpaidPeople) + (o.unpaidPeople === 1 ? ' owes ' : ' owe ') + esc(C.money(o.unpaidAmount)) + '</a> (Treasurer)');
    if (o.creditPeople) parts.push('<a href="treasurer">' + brothers(o.creditPeople) + (o.creditPeople === 1 ? ' has a credit of ' : ' have a credit of ') + esc(C.money(o.creditAmount)) + '</a> (Treasurer): refund it, or reverse the payment and record it again on what they owe');
    if (o.pendingExcuses) parts.push('<a href="standards-board">' + o.pendingExcuses + (o.pendingExcuses === 1 ? ' excuse' : ' excuses') + ' waiting</a> (Demerits)');
    if (o.pendingService) parts.push('<a href="service">' + o.pendingService + (o.pendingService === 1 ? ' service entry' : ' service entries') + ' waiting</a> (Service Hours)');
    if (o.pendingPd) parts.push('<a href="pd-hours">' + o.pendingPd + (o.pendingPd === 1 ? ' PD entry' : ' PD entries') + ' waiting</a> (PD hours)');
    if (o.minutesDrafts) parts.push('<a href="minutes-edit">' + o.minutesDrafts + (o.minutesDrafts === 1 ? ' draft' : ' drafts') + ' of chapter minutes</a> (Write minutes): after Start it is too late to publish');
    if (o.minutesDrafts === null) parts.push('ask the Scribe whether every chapter\'s minutes are published (you cannot see the drafts)');
    // Semicolons between the items: the credit item has commas of its own.
    return '<div id="nt-open" style="margin-bottom:0.4rem;">' + (parts.length ? 'Still open in ' + esc(term) + ': ' + parts.join('; ') + '. Settle them before you start if you can.' : 'Nothing is still open in ' + esc(term) + '.') + '</div>';
  }

  /**
   * The preview's status changes for the new term id (OpsCore.startStatusChanges), each with his name, the new status,
   * his status now and why. list null: they cannot be read, so Start is held for everyone (blindText). An admin's Start
   * changes them; for anyone else the line says only an admin can start (heldText). An update that makes him Alumni
   * before the graduation term on his profile (OpsCore.alumniBeforeGrad; profiles: memberProfiles) gets a warning chip
   * and a note. With a graduation listed, how to keep his status: fill in his update while the id window is open
   * (windowOpen), else open that window on this page first and then fill it in, or set him back after Start (no page
   * edits a graduation term while no window is open).
   */
  function statusesHtml(list, dir, id, profiles, windowOpen) {
    var t = esc(C.termName(id)), open = '<p id="nt-st-line" style="margin:0.6rem 0 0.4rem;">';
    if (!list) return open + esc(blindText(id)) + '</p>';
    if (!list.length) return open + 'No status changes at the start of ' + t + '.</p>';
    var n = list.length, grads = list.some(function (c) { return c.why === 'graduated'; });
    var lead = '<strong>' + n + '</strong> ' + (n === 1 ? 'status changes' : 'statuses change') + ' at the start of ' + t + ', from the brothers\' updates, Early Alumnus approvals and graduations. ' +
      (isAdmin() ? (n === 1 ? 'Start changes it and logs it in his status history.' : 'Start changes them and logs each in his status history.') : esc(heldText(id))) +
      // A passed graduation is applied whatever his status history says (the spec); his own answer is what keeps him,
      // and an officer can fill it in only while the window is open.
      (!grads ? '' : windowOpen
        ? ' A graduation comes from the graduation term on his profile: to keep his status, fill in his update on the <a href="/portal/brother-updates">Brother updates</a> page before Start.'
        : ' A graduation comes from the graduation term on his profile. The ' + t + ' update window is not open, so his update cannot be filled in for him yet. To keep his status, open the ' + t + ' update window on this page first (the Brother updates card above), then fill in his update with the new graduation term on the Brother updates page before Start, or set him back on User Management after Start.');
    return open + lead + '</p><ul class="stack-list" id="nt-st-list">' + list.map(function (c) {
      var d = dir[c.uid] || {}, grad = C.alumniBeforeGrad(c, (profiles || {})[c.uid], id);
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(d.name || 'Unknown account') + '</span>' +
        '<span class="stack-row-key"><span class="chip chip--' + (grad ? 'warn' : 'info') + '">' + esc(statusLabel(c.to)) + '</span></span></div>' +
        '<div class="stack-row-meta"><span>Now ' + esc(statusLabel(c.from)) + '</span><span>' + esc(WHY[c.why] || c.why) + (c.since ? ' ' + esc(fmtDate(c.since)) : '') + '</span></div>' +
        (grad ? '<p class="stack-row-note">His profile says he graduates in ' + esc(C.termName(grad)) + '. Leaving before graduation is an Early Alumnus vote with its fee: check with him before Start.</p>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function previewTerm() {
    // A refused Preview must not leave an earlier term's preview, or a working Start button, on screen.
    preview = null; $('nt-preview').innerHTML = ''; $('btn-start-term').classList.add('hidden');
    var id = ($('nt-id').value || '').trim().toUpperCase();
    if (!/^[FS]\d{2}$/.test(id)) return setStatus('nt-status', 'Term code like F26 or S27.', 'error');
    if (id === term) return setStatus('nt-status', 'That is the current term.', 'error');
    // Service dates are checked against the term's start, so a new term always has one.
    if (!$('nt-start').value) return setStatus('nt-status', 'Set the date ' + id + ' starts.', 'error');
    setStatus('nt-status', 'Computing…');
    PortalOps.db.ref('terms').once('value').then(function (snap) {
      var known = snap.val() || {};
      if (known[id] !== undefined && known[id] !== null) throw new Error(id + ' already exists. Pick the next semester\'s code.');
      if (C.termOrder(id, term) <= 0) throw new Error(id + ' is before ' + term + '.');
      return PortalOps.db.ref('settings/currentTerm').once('value').then(function (cs) {
        var live = C.startConflict({ id: id, old: term, terms: known, currentTerm: cs.val() });
        if (live) throw new Error(live);
        // The new term's statuses: null when a part cannot be read (Start is then held for everyone). The update
        // windows only choose the graduation hint: one that cannot be read counts as not open.
        return Promise.all([PortalOps.loadTermFacts(term), loadStatusFacts(id).catch(function () { return null; }),
          PortalOps.db.ref('updateWindows').once('value').then(function (s) { return s.val(); }, function () { return null; }),
          // Minutes still in draft, for those who may read them (attendance): a line in the list, nothing depends on it.
          PortalOps.db.ref('minutesDrafts/' + term).once('value').then(function (s) { return Object.keys(s.val() || {}).length; }, function () { return null; })]);
      });
    }).then(function (got) {
      var all = got[0], facts = got[1], windowOpen = C.openUpdateTerm(got[2], Date.now()) === id;
      PortalOps.requireReadable(all);
      var TS = all.settings, today = C.ymd(new Date());   // loadTermFacts already gives the closing term's settings
      // PD hours reach the roll-over only when falling short costs demerits (Chapter settings): then they must be readable.
      if (C.pdApplies(TS, term) && Number(TS.policy.pd.perHourShort) > 0) PortalOps.requireReadable(all, ['pdHours']);
      // Dues go by each brother's status in the new term, roll-overs by his status now AND in the new term (neither to
      // an approved Early Alumnus); null: cannot be worked out, and Start is held.
      var statuses = facts ? startChanges(all.directory, facts, id) : null;
      var payers = statuses ? C.startDuesPayers(all.directory, statuses, facts.earlyAlum, id, S) : null;
      var rolls = C.startCarryUids(all.directory, statuses, facts ? facts.earlyAlum : null, S);
      var carry = [];
      rolls.forEach(function (uid) {
        var d = all.directory[uid];
        // A new brother in the term he pledged is on pledge rules: computeDemerits carries nothing for him, so he is left out.
        var r = C.computeDemerits(uid, PortalOps.factsFor(term, uid, all), TS, { pnm: C.pledgeRules(d, term), asOf: today, term: term });
        if (r.shortfallNext > 0) carry.push({ uid: uid, name: d.name, points: r.shortfallNext, hours: r.service.approvedHours, kinds: r.service.kinds ? ', ' + r.service.internalHours + ' internal and ' + r.service.externalHours + ' external' : '', events: r.service.distinctEvents, pd: r.pd.shortfallDemerits > 0 ? r.pd.approvedHours : null, note: C.shortfallNote(r, term) });
      });
      // Held: the statuses cannot be read (everyone), or they change and only an admin may write users (heldText).
      var heldWhy = !statuses ? blindText(id) : (!isAdmin() && statuses.length > 0 ? heldText(id) : null);
      var open = C.openItems({ ledger: all.ledger, excuseFlags: all.excuseFlags, service: all.service, pdHours: all.pdHours }, TS, { asOf: today });
      open.minutesDrafts = got[3];
      preview = { id: id, carry: carry, active: payers ? payers.length : null, payers: payers, open: open, all: all, TS: TS, statuses: statuses, held: !!heldWhy, heldWhy: heldWhy };
      $('nt-preview').innerHTML = openItemsHtml(open) +
        '<span id="nt-lead"></span><span id="nt-duesline"></span><span id="nt-carryline"></span>' +
        (carry.length ? '<div class="vgroups" style="margin-top:0.4rem;">' + carry.sort(function (a, b) { return b.points - a.points; }).slice(0, 80).map(function (c) { return '<div class="vgroup"><span class="vg-label">+' + c.points + '</span><span class="vg-names">' + esc(c.name) + ' (' + c.hours + 'h' + c.kinds + ', ' + c.events + ' ev' + (c.pd === null ? '' : ', ' + c.pd + 'h PD') + ')</span></div>'; }).join('') + '</div>' : '') +
        statusesHtml(statuses, all.directory, id, facts ? facts.profiles : null, windowOpen);
      renderPreviewLine();
      if (!heldWhy) $('btn-start-term').classList.remove('hidden');
      setStatus('nt-status', '');
    }).catch(function (err) { setStatus('nt-status', err.message || 'Failed.', 'error'); });
  }

  /** The preview's sentences that follow the boxes; run again whenever a box or the Dues due date changes. */
  function renderPreviewLine() {
    if (!preview || !$('nt-lead')) return;
    var id = esc(preview.id), n = preview.carry.length;
    var points = Math.round(preview.carry.reduce(function (t, c) { return t + c.points; }, 0) * 100) / 100;
    var what = preview.carry.some(function (c) { return c.pd !== null; }) ? 'service and PD shortfall' : 'service shortfall';
    $('nt-lead').innerHTML = n
      ? '<strong>' + n + '</strong> ' + (n === 1 ? 'brother' : 'brothers') + ' would carry ' + what + ' demerits into ' + id + ' (' + points + (points === 1 ? ' point' : ' points') + ' total).'
      : 'No brother would carry service shortfall demerits into ' + id + '.';
    // Start charges dues only when the box is ticked AND a Dues due date is set, so the sentence says the same. Who
    // pays goes by the new term's statuses; when those cannot be read Start is held, so nobody is sent to charge them by hand.
    var a = preview.active;
    $('nt-duesline').innerHTML = !$('nt-dues').checked ? '' : (a === null
      ? ' Dues go by the ' + id + ' statuses, which cannot be read, so who pays them is not known yet.'
      : ($('nt-due').value
        ? ' <strong>' + a + '</strong> ' + (a === 1 ? 'brother' : 'brothers') + ' would be charged dues of ' + esc(C.money(S.policy.dues.amount)) + (preview.statuses.length ? ', going by the ' + id + ' statuses.' : '.')
        : ' Set a Dues due date to charge dues to the ' + (a === 1 ? '1 brother who pays them.' : a + ' brothers who pay them.')));
    // What "Carry unpaid balances" does to the brothers who owe (unticked, or no finance: the balances stay behind).
    var owe = preview.open.unpaidPeople, old = esc(term);
    $('nt-carryline').innerHTML = !owe ? '' : ' ' + brothers(owe) + (owe === 1 ? ' owes ' : ' owe ') + esc(C.money(preview.open.unpaidAmount)) + ' in ' + old + '; ' +
      ($('nt-carry').checked
        ? (owe === 1 ? 'ticked, the balance moves to ' + id + ' as one charge.' : 'ticked, their balances move to ' + id + ' as one charge each.')
        : (owe === 1 ? 'the balance will stay in ' + old + '.' : 'their balances will stay in ' + old + '.'));
  }

  /** The Start confirm's warning when balances are owed and will not be carried; '' otherwise. */
  function notCarriedWarning(P, old, carryOn) {
    var owe = P.open.unpaidPeople, amount = C.money(P.open.unpaidAmount);
    if (carryOn || !owe) return '';
    return '\n\n' + (owe === 1
      ? '1 brother still owes ' + amount + ' in ' + old + '. That balance will not be carried into ' + P.id + ', and the Treasurer page will not show it.'
      : owe + ' brothers still owe ' + amount + ' in ' + old + '. They will not be carried into ' + P.id + ', and the Treasurer page will not show them.');
  }

  /**
   * Start the semester: ONE multi-path update. Besides closing the old term and opening the new one, the new term's
   * statuses (OpsCore.startStatusChanges):
   *  - they are read again now; when they, or who pays dues, differ from the preview, Start stops with nothing written
   *    and asks for a new Preview, so it never changes what the officer was not shown;
   *  - an admin's Start writes, for each change, PortalOps.userWrites (users, directory, a statusHistory row, built on
   *    his record read now) and updateMarks/{id}/{uid} appliedAt, appliedBy (auth.uid), appliedByName, appliedStatus,
   *    so the Brother updates page does not offer it again; it stops when no admin would be left (OpsCore.adminsAfter);
   *  - anyone else cannot start while statuses change (heldText); with none, his Start writes no status;
   *  - dues go by the new statuses (OpsCore.startDuesPayers: never an approved Early Alumnus), roll-overs by his status
   *    now and the new one (OpsCore.startCarryUids: both count as active, never an approved Early Alumnus), and an
   *    earlyalum_* entry already in the new term's ledger is left alone; a roll-over in the preview whose brother would
   *    no longer take one stops Start like a changed list;
   *  - a preview that could not read them holds Start for everyone (blindText), admin included; a read that fails now
   *    stops Start.
   */
  function startTerm() {
    if (!preview) return;
    var P = preview, id = P.id, old = term, carryOn = $('nt-carry').checked;   // P: a Preview pressed while this runs cannot swap the data
    if (P.held || !P.statuses) return setStatus('nt-status', P.heldWhy || blindText(id), 'error');
    var startDay = $('nt-start').value;
    if (!startDay) return setStatus('nt-status', 'Set the date ' + id + ' starts.', 'error');
    var admin = isAdmin(), rollOn = $('nt-rollover').checked;
    var chargeDues = !!($('nt-dues').checked && $('nt-due').value);
    var statusNote = admin && P.statuses.length ? ' It also changes ' + statusCount(P.statuses.length) + ' as the preview lists.' : '';
    if (!confirm('Close ' + old + ' and start ' + id + '? Everyone starts ' + id + ' at zero apart from the roll-overs in the preview' + (carryOn && P.open.unpaidPeople ? ' and the unpaid balances carried from ' + old : '') + '.' +
      statusNote + notCarriedWarning(P, old, carryOn))) return;
    var btn = $('btn-start-term'); btn.disabled = true; setStatus('nt-status', 'Starting ' + id + '…');
    var updates = {}, now = new Date().toISOString(), today = C.ymd(new Date()), carried = 0, applied = 0, duesCharged = false;
    updates['terms/' + old + '/status'] = 'closed'; updates['terms/' + old + '/closedAt'] = now;
    updates['terms/' + id] = { label: $('nt-label').value.trim() || id, startDate: startDay, endDate: $('nt-end').value || null, duesDueDate: $('nt-due').value || null, status: 'active', createdBy: me.uid, createdAt: now };
    updates['settings/currentTerm'] = id;
    if (rollOn) P.carry.forEach(function (c) { updates['rollover/' + id + '/' + c.uid] = { points: c.points, from: old, note: c.note, createdBy: me.uid, createdAt: now }; });
    // Who is a pledge and who owes are read again now, so a payment recorded since the preview is not carried; the
    // statuses are read again too.
    Promise.all([
      PortalOps.loadDirectory(),
      PortalOps.db.ref('terms').once('value').then(function (s) { return s.val() || {}; }),
      PortalOps.db.ref('settings/currentTerm').once('value').then(function (s) { return s.val(); }),
      carryOn ? PortalOps.db.ref('ledger/' + old).once('value').then(function (s) { return s.val() || {}; }) : {},
      loadStatusFacts(id).catch(function () { throw new Error('The ' + id + ' status changes could not be read again, so nothing was started. Try again.'); })
    ]).then(function (r) {
      var dir = r[0], facts = r[4];
      // The preview may be old: refuse if the new term exists now or the current term has moved.
      var conflict = C.startConflict({ id: id, old: old, terms: r[1], currentTerm: r[2] });
      if (conflict) throw new Error(conflict);
      var changes = startChanges(dir, facts, id);
      var payers = C.startDuesPayers(dir, changes, facts.earlyAlum, id, S);
      var rolls = C.startCarryUids(dir, changes, facts.earlyAlum, S);
      // Never a change, a dues charge or a roll-over the officer was not shown (a non-admin's preview had no change, so
      // any change stops his Start here too).
      if (!sameChanges(changes, P.statuses) || (chargeDues && !sameUids(payers, P.payers)) ||
        (rollOn && P.carry.some(function (c) { return rolls.indexOf(c.uid) === -1; }))) throw new Error(staleText(id));
      var mine = admin ? changes : [];   // only an admin may write users (the rules)
      // Every record, read now: each change builds on his own, and Start must leave at least one admin.
      return (mine.length ? PortalOps.db.ref('users').once('value').then(function (s) { return s.val() || {}; }) : Promise.resolve({})).then(function (users) {
        if (chargeDues) {
          payers.forEach(function (uid) {
            updates['ledger/' + id + '/' + uid + '/dues_' + id] = { type: 'charge', item: 'Dues', amount: S.policy.dues.amount, dueDate: $('nt-due').value, date: today, accruesLate: true, demeritsIfLate: S.policy.dues.demeritsIfLate || 0, createdBy: me.uid, createdByName: me.name || '', createdAt: now };
          });
          updates['terms/' + id].duesChargedAt = now;   // inside the term object: a multi-path update may not hold a path and its child
          duesCharged = true;
        }
        // The closing term's numbers, its pledges and the carried balances: OpsCore.closingWrites (tested in ops-tests).
        var closing = C.closingWrites({ old: old, id: id, fromLabel: (P.all.termRecord || {}).label || old, today: today, now: now,
          me: { uid: me.uid, name: me.name || '' }, settings: P.TS, directory: dir, ledger: r[3], carry: carryOn, dueDate: $('nt-due').value || '' });
        Object.keys(closing).forEach(function (p) { updates[p] = closing[p]; if (/\/balance_/.test(p)) carried++; });
        // Each status change on his record as stored now, with the mark that it was applied (leaf paths, so an
        // officer's earlier marks stay).
        var next = {};
        mine.forEach(function (c) {
          var rec = users[c.uid];
          if (!rec || typeof rec !== 'object') throw new Error('The account of ' + ((dir[c.uid] || {}).name || 'a brother') + ' cannot be found, so nothing was started. Reload the page.');
          var mark = {}, m = 'updateMarks/' + id + '/' + c.uid + '/';
          mark[m + 'appliedAt'] = now; mark[m + 'appliedBy'] = me.uid; mark[m + 'appliedByName'] = myName(); mark[m + 'appliedStatus'] = c.to;
          addWrites(updates, PortalOps.userWrites(c.uid, rec, { status: c.to, statusEffective: startDay }, me, S));
          addWrites(updates, mark);
          next[c.uid] = updates['users/' + c.uid];
        });
        if (mine.length && !C.adminsAfter(users, next).length) {
          var lost = mine.filter(function (c) { return users[c.uid].role === 'admin'; }).map(function (c) { return (dir[c.uid] || {}).name || users[c.uid].name || 'a brother'; });
          throw new Error('Start would leave the portal with no admin (' + lost.join(' and ') + ' would no longer be ' + (lost.length === 1 ? 'one' : 'admins') +
            '), so nothing was started. Make another brother an admin on User Management first.');
        }
        applied = mine.length;
        return PortalOps.db.ref().update(updates);
      });
    }).then(function () {
      PortalOps.logChange(id, 'rollover', old, 'Started ' + id + ' from ' + old + ': ' + P.carry.length + ' roll-overs' + (duesCharged ? ', dues charged' : '') + (carryOn ? ', ' + carried + ' balances carried' : '') +
        (applied ? ', ' + statusCount(applied) + ' changed' : ''), me);
      setStatus('nt-status', 'Started ' + id + '.' + (applied ? ' ' + statusCount(applied) + ' changed.' : '') + ' Now schedule its events.', 'success');
      haveEvents = false;   // until the reload this page still holds the old term: nothing may be added to it
      setTimeout(function () { window.location.reload(); }, 900);
    }).catch(function (err) { setStatus('nt-status', err.message || 'Failed.', 'error'); btn.disabled = false; });
  }

  // ── Brother updates (the update window) ──

  var buTerm = null, windowsUnread = null;   // windowsUnread: why Open the window is off (the windows cannot be read), or null
  var buWindow = null;   // the stored window of buTerm, or null: the card then shows its day and the button changes it
  var allWindows = {};   // updateWindows as last read
  var shownDay = null;   // the day this page last put in Opens on: a day the officer typed is never replaced

  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  /** Today as YYYY-MM-DD on this computer. */
  function localToday() { return ymd(new Date()); }
  /** The month before a term's first day (Dec 1 for Jan 1, Jul 1 for Aug 1): when the checklist opens its window. */
  function openingSeason(startDay) { var p = startDay.split('-'); return ymd(new Date(+p[0], +p[1] - 2, +p[2])); }

  /**
   * The day Opens on starts on while buTerm has no window: today in the month before its first day (December for
   * spring, July for fall), else its first day (OpsCore.termStartDay). So a press right after Start only schedules
   * the next window and never closes the one brothers are still answering; a first day already passed opens at once.
   */
  function defaultOpensOn() {
    var start = C.termStartDay(buTerm), today = localToday();
    if (!start) return today;
    return today >= openingSeason(start) && today < start ? today : start;
  }

  /**
   * The Opens on box and the button for buTerm: its stored day and "Change the opening day" once it has a window,
   * else defaultOpensOn and "Open the window". The box is filled only while it still holds the day this page put
   * there, so a day the officer typed is never replaced by a read that answers late.
   */
  function showOpensOn() {
    var day = buWindow && /^\d{4}-\d{2}-\d{2}$/.test(String(buWindow.opensAt)) ? buWindow.opensAt : defaultOpensOn();
    if ($('bu-opens').value === shownDay) { $('bu-opens').value = day; shownDay = day; }
    $('btn-open-window').textContent = buWindow ? 'Change the opening day' : 'Open the window';
  }
  var WINDOWS_UNREAD = 'The update windows cannot be read yet, so a window cannot be opened from here: the database rules for brother updates may not be published yet. Everything else on this page works as usual.';

  /**
   * One plain sentence about the newest window (by its name, OpsCore.windowState: a window whose times cannot be read
   * says so, never "closed") and how many brothers have sent. Counts only what was read; a failed read says so. When
   * the windows themselves cannot be read, Open the window is off and the line says why.
   */
  function renderWindow() {
    var el = $('bu-current'), now = Date.now();
    var read = function (path) { return PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); };
    read('updateWindows').then(function (all) {
      windowsUnread = null;
      $('btn-open-window').disabled = !buTerm;
      all = all || {};
      allWindows = all;
      buWindow = buTerm && all[buTerm] && typeof all[buTerm] === 'object' ? all[buTerm] : null;
      showOpensOn();
      var terms = Object.keys(all).filter(function (t) { return /^[FS]\d{2}$/.test(t); }).sort(C.termOrder);
      if (!terms.length) { el.textContent = 'No update window has been opened yet.'; return; }
      var t = terms[terms.length - 1], w = all[t] || {}, state = C.windowState(w, now);
      var head = 'Latest window: ' + C.termName(t) + ', opens ' + (w.opensAt ? fmtDate(w.opensAt) : 'on a day not recorded');
      var line = state === 'unreadable' ? head + '. Its open and close times cannot be read, so brothers are not asked.' : head + ', ' + state + '.';
      return Promise.all([read('updates/' + t), PortalOps.loadDirectory()]).then(function (r) {
        var n = C.updateCounts(r[1], r[0]);
        el.textContent = line + ' ' + n.sent + ' of ' + n.asked + ' brothers have sent an update (counting active, co-op, abroad and pledge brothers; alumni and pending sign-ups are not counted).';
      }).catch(function () { el.textContent = line + ' The number who have sent cannot be read right now.'; });
    }).catch(function () {
      windowsUnread = WINDOWS_UNREAD;
      $('btn-open-window').disabled = true;
      el.textContent = WINDOWS_UNREAD;
    });
  }

  function openWindowNow() {
    var day = $('bu-opens').value;
    if (windowsUnread) return setStatus('bu-status', windowsUnread, 'error');   // the button is off; a press from a stale page
    if (!buTerm) return setStatus('bu-status', 'There is no next semester to open.', 'error');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return setStatus('bu-status', 'Pick the day the window opens.', 'error');
    var name = C.termName(buTerm), ask;
    if (buWindow && buWindow.opensAt === day) return setStatus('bu-status', 'The ' + name + ' window already opens on ' + fmtDate(day) + '.');
    var d = day.split('-'), dayMs = new Date(+d[0], +d[1] - 1, +d[2]).getTime(), now = Date.now();
    var buOpen = buWindow && C.windowState(buWindow, now) === 'open now';
    // Opening it at once (first open, or a scheduled window moved to a day already here), before its season, closes a
    // window brothers may still be answering, for good: no page opens an older semester's window again.
    var start = C.termStartDay(buTerm), openNow = Object.keys(allWindows).filter(function (t) {
      return t !== buTerm && C.windowState(allWindows[t], now) === 'open now';
    });
    var closesEarly = !buOpen && dayMs <= now && openNow.length && start && localToday() < openingSeason(start);
    if (closesEarly) {
      ask = 'The ' + C.termName(openNow[0]) + ' window is open now, and ' + name + ' starts on ' + fmtDate(start) + '. Opening ' + name +
        ' on ' + fmtDate(day) + ' closes the ' + C.termName(openNow[0]) + ' window at once, and no page can open it again. Open it anyway?';
    } else if (buOpen && dayMs > now) {
      ask = 'The ' + name + ' window is open now. Moving its opening day to ' + fmtDate(day) + ' stops it until then: brothers are no longer asked, and anyone with the form open cannot send it. Move it?';
    } else if (buWindow) {
      ask = 'Change the ' + name + ' update window to open on ' + fmtDate(day) + '?';
    } else {
      ask = 'Open the ' + name + ' update window on ' + fmtDate(day) + '? Any earlier window closes when this one opens.';
    }
    if (!confirm(ask)) return;
    var btn = $('btn-open-window'), was = buWindow && buWindow.opensAt; btn.disabled = true; setStatus('bu-status', 'Opening…');
    PortalMembers.openWindow(buTerm, day, { uid: me.uid, name: me.name || '' }).then(function () {
      PortalOps.logChange(term, 'updates', buTerm, (was ? 'Moved the ' + buTerm + ' update window from ' + was + ' to ' : 'Opened the ' + buTerm + ' update window on ') + day, me);
      setStatus('bu-status', 'The ' + buTerm + ' window is set to open on ' + fmtDate(day) + '.', 'success');
      renderWindow();   // its read turns the button back on, with the window just written
    }).catch(function (err) {
      setStatus('bu-status', (err && err.message) || 'Could not open the window.', 'error');
      btn.disabled = !!windowsUnread || !buTerm;
    });
  }

  function initUpdates() {
    if (!PortalOps.hasPerm(me, 'settings')) return;   // hasPerm is true for an admin
    buTerm = C.nextTerm(term);
    $('bu-term').textContent = buTerm || '';
    $('bu-cur').textContent = term;
    shownDay = $('bu-opens').value = defaultOpensOn();   // until the windows are read (showOpensOn)
    $('btn-open-window').disabled = true;   // on once the windows are read, so a press never misses the stored window
    $('btn-open-window').addEventListener('click', openWindowNow);
    $('card-updates').classList.remove('hidden');
    renderWindow();
  }

  // ── Photos ──

  function renderPhotos() {
    if (me.role !== 'admin') { $('ph-list').innerHTML = '<p class="section-empty">Only an admin can download and clear photos.</p>'; return; }
    // Photos are filed by semester, so the list of semesters is the list of places photos can be.
    PortalOps.db.ref('terms').once('value').then(function (snap) {
      var terms = snap.val() || {};
      terms[term] = terms[term] || true;
      var list = Object.keys(terms).sort(function (a, b) { return (a.slice(1) + (a[0] === 'S' ? '0' : '1')).localeCompare(b.slice(1) + (b[0] === 'S' ? '0' : '1')); });
      $('ph-list').innerHTML = list.length ? list.map(function (t) {
        return '<div class="req-card"><div class="req-head"><strong>' + esc(t) + '</strong>' + (t === term ? ' <span class="count-pill warn">current semester</span>' : '') + '</div>' +
          '<div class="req-actions"><button type="button" class="btn secondary btn-small ph-zip" data-t="' + esc(t) + '">Download zip</button>' +
          (t === term ? '' : '<button type="button" class="btn danger btn-small ph-clear" data-t="' + esc(t) + '">Clear photos</button>') + '</div></div>';
      }).join('') : '<p class="section-empty">No photos stored.</p>';
      $('ph-list').querySelectorAll('.ph-zip').forEach(function (b) { b.addEventListener('click', function () { zipTerm(this.getAttribute('data-t'), this); }); });
      $('ph-list').querySelectorAll('.ph-clear').forEach(function (b) { b.addEventListener('click', function () { clearTerm(this.getAttribute('data-t')); }); });
    }).catch(function () { $('ph-list').innerHTML = '<p class="section-empty">Could not check stored photos.</p>'; });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      if (global.JSZip) return resolve();
      var s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('Could not load the zip library.')); };
      document.head.appendChild(s);
    });
  }

  function zipTerm(t, btn) {
    btn.disabled = true; setStatus('ph-status', 'Collecting photos for ' + t + '… this can take a minute.');
    Promise.all([
      loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'),
      PortalOps.loadDirectory(),
      PortalOps.db.ref('proof/excuse/' + t).once('value'), PortalOps.db.ref('proof/service/' + t).once('value'), PortalOps.db.ref('proof/pd/' + t).once('value').catch(function () { return null; })   // refused while the rules for PD photos are not published: the other two still download
    ]).then(function (r) {
      var dir = r[1], zip = new global.JSZip(), n = 0, noPd = !r[4] ? ' PD photos are not in it: the database rules for them are not published yet (scripts/publish-rules.sh).' : '';
      [['excuses', r[2].val()], ['service', r[3].val()], ['pd', r[4] && r[4].val()]].forEach(function (pair) {
        Object.keys(pair[1] || {}).forEach(function (uid) {
          var who = C.nameKey((dir[uid] || {}).name || uid);
          Object.keys(pair[1][uid]).forEach(function (id) {
            var p = pair[1][uid][id]; if (!p || !p.data) return;
            zip.file(pair[0] + '/' + who + '/' + (p.createdAt || '').slice(0, 10) + '_' + id + '.jpg', p.data.split(',')[1], { base64: true }); n++;
          });
        });
      });
      if (!n) { setStatus('ph-status', 'No photos in ' + t + '.' + noPd, noPd ? 'error' : ''); return null; }
      return zip.generateAsync({ type: 'blob' }).then(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'theta-tau-photos-' + t + '.zip'; a.click();
        setStatus('ph-status', 'Downloaded ' + n + ' photos from ' + t + '.' + noPd, noPd ? 'error' : 'success');
      });
    }).catch(function (err) { setStatus('ph-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  function clearTerm(t) {
    if (!confirm('Delete every excuse, service and PD photo from ' + t + '? The requests themselves stay; only the pictures go. Download the zip first if you want a copy.')) return;
    var updates = {}; updates['proof/excuse/' + t] = null; updates['proof/service/' + t] = null; updates['proof/pd/' + t] = null;
    PortalOps.db.ref().update(updates).then(function () {
      PortalOps.logChange(term, 'photos', t, 'Cleared stored photos from ' + t, me);
      setStatus('ph-status', 'Cleared ' + t + '.', 'success'); renderPhotos();
    }).catch(function (err) { setStatus('ph-status', err.message || 'Failed.', 'error'); });
  }

  // ── Init ──

  function init() {
    PortalAuth.requirePerm(['settings', 'attendance']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings(true);
    }).then(function (s) {
      if (!s) return;
      S = s; term = PortalOps.currentTerm();
      if (!PortalOps.hasPerm(me, 'settings')) $('card-newterm').classList.add('hidden');
      if (!PortalOps.hasPerm(me, 'finance')) {   // the ledger rules need finance: without it, the whole Start update would fail
        ['nt-dues', 'nt-carry'].forEach(function (k) { $(k).checked = false; $(k).disabled = true; });
        $('nt-old-term').textContent = term;
        $('nt-finance-hint').classList.remove('hidden');
      }
      $('wk-time').value = (S.policy.attendance.defaultEventTime || '19:00');
      $('btn-wk-fill').addEventListener('click', fillWeekly);
      $('btn-draft-add').addEventListener('click', function () { drafts.push({ title: '', date: '', time: S.policy.attendance.defaultEventTime || '19:00', type: 'rush' }); renderDrafts(); });
      $('btn-draft-clear').addEventListener('click', function () { drafts = []; renderDrafts(); setStatus('draft-status', ''); });
      $('btn-draft-create').addEventListener('click', createDrafts);
      $('btn-preview-term').addEventListener('click', previewTerm);
      ['nt-dues', 'nt-carry', 'nt-due'].forEach(function (k) { $(k).addEventListener('change', renderPreviewLine); });
      $('nt-due').addEventListener('input', renderPreviewLine);
      $('btn-start-term').addEventListener('click', startTerm);
      renderDrafts(); renderPhotos(); initUpdates();
      PortalOps.db.ref('events/' + term).on('value', function (snap) { events = snap.val() || {}; haveEvents = true; renderEvents(); }, PortalAuth.loadFailed);
      $('page-status').classList.add('hidden'); $('page-body').classList.remove('hidden');
    }).catch(function (err) { $('page-status').textContent = (err && err.message) || 'Could not load.'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
