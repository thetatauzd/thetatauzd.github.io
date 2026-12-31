/**
 * Member record — everything the site knows about one person for a term, on one
 * page. Opened by clicking a name on an officer page (member?uid=…). Each section
 * appears only if the database rules let the viewer read it, so the Treasurer sees
 * money, the Service Chair sees hours, Standards sees demerits and excuses, and so on.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, money = C.money, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, uid = null, term = null, person = null;
  var terms = {};        // terms/{id} records; the current term may be the placeholder true
  var termLabels = {};   // { termId: label } for the timeline
  var siteS = null;      // settings as stored; each load() makes the copy for its term (PortalOps.termSettings)

  function $(id) { return document.getElementById(id); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(C.cap(t)) + '</span>'; }
  function statusCls(s) { return s === 'approved' ? 'good' : (s === 'denied' ? 'bad' : 'warn'); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  /** Read a path; null when the rules say no. */
  function read(path) { return PortalOps.db.ref(path).once('value').then(function (s) { return { ok: true, val: s.val() }; }).catch(function () { return { ok: false, val: null }; }); }

  function withAsOf(c, o) { if (c.asOf) o.asOf = c.asOf; o.termLabels = termLabels; return o; }

  function load() {
    var t = term;
    var rec = terms[t] && typeof terms[t] === 'object' ? terms[t] : null;
    // Everything this term needs is computed here and handed to render(), so a quick switch of terms cannot mix two.
    // A closed term's late fees stop on the day it closed (local day), not today.
    var ctx = { S: PortalOps.termSettings(siteS, t, rec), asOf: C.closeDay(rec), pnmRec: rec, term: t };
    termLabels = {};
    Object.keys(terms).forEach(function (k) { termLabels[k] = C.termLabel(terms[k], k); });   // 'Spring 2027', as Stats says it
    return Promise.all([
      read('events/' + t), read('myAttendance/' + t + '/' + uid), read('excuses/' + t + '/' + uid), read('excuseFlags/' + t),
      read('adjustments/' + t + '/' + uid), read('rollover/' + t + '/' + uid), read('ledger/' + t + '/' + uid),
      read('service/' + t + '/' + uid), read('standing/' + t + '/' + uid), read('statusHistory/' + uid), read('pdHours/' + t + '/' + uid)
    ]).then(function (r) {
      if (t !== term) return;  // a late result for a term that is no longer selected
      render(ctx, { events: r[0], att: r[1], excuses: r[2], flags: r[3], adj: r[4], rollover: r[5], ledger: r[6], service: r[7], standing: r[8], history: r[9], pd: r[10] });
    });
  }

  function render(ctx, d) {
    var S = ctx.S, asOfOpts = ctx.asOf ? { asOf: ctx.asOf } : {};
    // A closed term answers from its saved pledge list; an open one from pledgeRules (a pledge, or a new brother in the term he pledged).
    var isPnm = C.isClosedTerm(ctx.pnmRec) ? C.pnmInTerm(ctx.pnmRec, uid, person.status) : C.pledgeRules(person, ctx.term);
    // In the current term Co-op, Abroad and Alumni members owe no hours; a closed one keeps its numbers (his status then is not known).
    var owes = C.isClosedTerm(ctx.pnmRec) || C.owesHours(person, ctx.term, S);
    var attendance = {};
    Object.keys(d.att.val || {}).forEach(function (eid) { attendance[eid] = {}; attendance[eid][uid] = d.att.val[eid]; });
    var excusedEvents = {};
    Object.keys(d.flags.val || {}).forEach(function (eid) { if ((d.flags.val[eid] || {})[uid] === 'approved') excusedEvents[eid] = true; });
    var facts = { events: d.events.val || {}, attendance: attendance, excuses: d.excuses.val || {}, excusedEvents: excusedEvents, adjustments: d.adj.val || {},
      rollover: d.rollover.val, ledger: d.ledger.val || {}, service: d.service.val || {}, pdHours: d.pd.val || {}, standingOverride: d.standing.val };

    var canStanding = d.att.ok && d.adj.ok;
    var tiles = [];
    if (canStanding) {
      var dem = C.computeDemerits(uid, facts, S, withAsOf(ctx, { pnm: isPnm, term: ctx.term }));
      tiles.push(['Demerits', dem.total], ['Standing', dem.standing === 'bad' ? 'Bad' : (dem.standing === 'warning' ? 'Warning' : 'Good')], ['Buy-out', dem.buyout ? money(dem.buyout) : '—']);
      var tl = C.demeritTimeline(uid, facts, S, withAsOf(ctx, { pnm: isPnm, term: ctx.term }));
      $('m-timeline').innerHTML = tl.lines.length ? '<li class="tl-head"><span>Date</span><span>What happened</span><span class="tl-pts">Change</span><span class="tl-run">Total</span></li>' + tl.lines.map(function (l) {
        var cls = l.points > 0 ? 'plus' : (l.points < 0 ? 'minus' : 'zero');
        return '<li><span class="tl-date">' + esc(l.date ? C.shortDate(l.date) : 'Start') + '</span><span class="tl-what">' + esc(l.label) + (l.detail ? '<span class="tl-detail">' + esc(l.detail) + '</span>' : '') + '</span><span class="tl-pts ' + cls + '">' + (l.points > 0 ? '+' : '') + esc(l.points) + '</span><span class="tl-run">' + esc(l.running) + '</span></li>';
      }).join('') : '<li class="section-empty">Nothing this term.</li>';
      var free = C.freeAbsences(dem, S);
      $('m-free').textContent = free.left + ' of ' + free.allowed + ' free chapter absences left';
      var excMap = C.excusedMap(facts);
      var evs = C.values(facts.events).filter(function (e) { return e.recorded; }).sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
      $('m-att').innerHTML = evs.length ? evs.map(function (ev) {
        var m = attendance[ev.key] && attendance[ev.key][uid];
        var typeDef = S.eventTypes[ev.type] || S.eventTypes.other, credit = Number(typeDef.attended) || 0;   // the same type the math uses
        var cell = !m ? '<span class="muted-note">not on roll call</span>' : (m.present ? pill('Present', 'good') + (credit ? ' <span class="muted-note">' + credit + '</span>' : '') : (excMap[ev.key] ? pill('Excused', 'good') : pill('Absent', credit && !(typeDef.unexcused || typeDef.excused) ? '' : 'bad')));
        return '<tr><td>' + esc(ev.title) + '</td><td class="stack-meta' + (ev.date ? '' : ' stack-skip') + '">' + esc(fmtDate(ev.date)) + '</td><td class="stack-meta">' + esc(typeDef.label) + '</td><td class="stack-key">' + cell + '</td></tr>';
      }).join('') : '<tr><td colspan="4" class="section-empty">No attendance taken yet.</td></tr>';
    }
    show('sec-timeline', canStanding); show('sec-attendance', canStanding);

    show('sec-excuses', d.excuses.ok);
    if (d.excuses.ok) {
      var xs = C.values(d.excuses.val).sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); });
      $('m-excuses').innerHTML = xs.length ? xs.map(function (x) {
        var ev = x.eventId ? (facts.events[x.eventId] || { title: x.eventId }) : { title: x.eventText || 'Unlisted event', date: x.eventDate };
        return '<div class="req-card"><div class="req-head"><strong>' + esc(ev.title) + '</strong>' + pill(x.status, statusCls(x.status)) + (x.lateSubmission ? pill('late', 'warn') : '') + '</div><div class="pick-sub">' + esc(ev.date ? fmtDate(ev.date) : '') + (x.kind && x.kind !== 'absent' ? ' · ' + (x.kind === 'late' ? 'arriving late' : 'leaving early') : '') + '</div><div class="req-body">' + esc(x.reason || '') + '</div>' +
          (x.reviewNote ? '<div class="req-note">' + esc(x.reviewedByName || 'Standards') + ': ' + esc(x.reviewNote) + '</div>' : '') + PortalPhotos.buttonsHtml('excuse', term, uid, x.photoIds) + '</div>';
      }).join('') : '<p class="section-empty">None this term.</p>';
      PortalPhotos.wire($('m-excuses'));
    }

    show('sec-ledger', d.ledger.ok);
    if (d.ledger.ok) {
      var led = C.ledgerSummary(facts.ledger, S, asOfOpts);
      tiles.push(['Balance', money(led.balance)]);
      $('m-balance').textContent = money(led.balance) + ' due';
      $('m-ledger').innerHTML = led.charges.length ? led.charges.map(function (c) {
        var label = c.status === 'carried' ? 'Carried to ' + (c.carriedTo ? termLabels[c.carriedTo] || C.termLabel(null, c.carriedTo) : 'the next term') : c.status === 'plan' ? 'Payment plan' : c.status === 'fee' ? 'Late fee owed' : C.cap(c.status);
        return '<tr><td>' + esc(c.item) + '</td><td class="stack-meta" data-label="Amount">' + money(c.amount) + '</td><td class="stack-meta" data-label="Due">' + esc(fmtDate(c.dueDate)) + '</td><td data-label="Status">' + esc(label) + (c.lateFee && !c.settled ? ' <span style="color:var(--bad); font-size:0.78rem;">+' + money(c.lateFee) + ' late</span>' : '') + '</td><td class="stack-key" data-label="Left">' + (c.settled ? money(0) : money(c.owed)) + '</td></tr>';   // settled: $0 left, as Stats shows it
      }).join('') : '<tr><td colspan="5" class="section-empty">Nothing charged this term.</td></tr>';
    }

    show('sec-service', d.service.ok);
    if (d.service.ok) {
      var svc = C.serviceSummary(facts.service, S, { pnm: isPnm, term: ctx.term });
      tiles.push(['Service', !owes ? svc.approvedHours + ' h' : C.isClosedTerm(ctx.pnmRec) ? svc.approvedHours + ' of ' + svc.hoursRequired + ' h' : C.serviceProgress(svc, ' h')]);
      $('m-svc').textContent = owes ? svc.approvedHours + ' of ' + svc.hoursRequired + ' h' + (svc.kinds ? ' (' + C.serviceKindsText(svc) + ')' : '') + (svc.eventsRequired > 0 ? ' · ' + svc.distinctEvents + ' of ' + svc.eventsRequired + ' events' : '') : svc.approvedHours + ' h, none owed';
      var seesPhotos = uid === me.uid || PortalOps.hasPerm(me, 'service') || PortalOps.hasPerm(me, 'pledges');   // as the rules have it
      var canEdit = PortalOps.hasPerm(me, 'service'), events = S.policy.service.eventsRequired > 0;   // only a semester that asks for a number of events shows them
      var es = svc.entries.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
      $('m-service').innerHTML = es.length ? es.map(function (e) {
        return '<div class="req-card"><div class="req-head"><strong>' + esc(e.eventName || '') + '</strong>' + pill(e.hours + ' h') + pill(e.status, statusCls(e.status)) + '</div><div class="pick-sub">' + esc(fmtDate(e.date)) + (C.serviceKind(e.kind) ? ' · ' + e.kind : '') + (e.vouchedBy ? ' · vouched by ' + esc(e.vouchedBy) : '') + (e.reviewedByName ? ' · ' + esc(e.reviewedByName) : '') + '</div>' +
          (e.reviewNote ? '<div class="req-note">' + esc(e.reviewNote) + '</div>' : '') + (seesPhotos ? PortalPhotos.buttonsHtml('service', term, uid, e.photoIds) : '') +
          (canEdit && e.status === 'approved' ? '<div class="req-actions">' + (events ? '<label class="check-line" style="margin:0;"><input type="checkbox" class="sv-ev" data-id="' + esc(e.key) + '"' + (e.countsAsEvent ? ' checked' : '') + '> counts as a service event</label>' : '') + '<select class="field sv-k" data-id="' + esc(e.key) + '" aria-label="Internal or external?" style="max-width:150px;">' + [['', 'Not marked'], ['external', 'External'], ['internal', 'Internal']].map(function (o) { return '<option value="' + o[0] + '"' + (C.serviceKind(e.kind) === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select><input class="field sv-h" data-id="' + esc(e.key) + '" type="number" step="0.25" min="0" value="' + esc(e.hours) + '" style="max-width:90px;"><button type="button" class="btn ghost btn-small sv-save" data-id="' + esc(e.key) + '">Save</button></div>' : (events && e.countsAsEvent ? pill('service event', 'good') : '')) + '</div>';
      }).join('') : '<p class="section-empty">Nothing logged this term.</p>';
      PortalPhotos.wire($('m-service'));
      $('m-service').querySelectorAll('.sv-save').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = this.getAttribute('data-id');
          var raw = $('m-service').querySelector('.sv-h[data-id="' + id + '"]').value, hoursProblem = C.serviceHoursProblem(raw);
          var box = $('m-service').querySelector('.sv-ev[data-id="' + id + '"]'), counts = !!box && box.checked, kind = C.serviceKind($('m-service').querySelector('.sv-k[data-id="' + id + '"]').value);
          // The same rule and message as approving on the Service Hours page.
          if (hoursProblem) { $('m-svc-status').textContent = hoursProblem; $('m-svc-status').className = 'status-line error'; return; }
          var hours = parseFloat(raw);
          PortalOps.db.ref('service/' + term + '/' + uid + '/' + id).update(Object.assign({ hours: hours, kind: kind || null, updatedBy: me.uid, updatedAt: new Date().toISOString() }, box ? { countsAsEvent: counts } : {})).then(function () {
            PortalOps.logChange(term, 'service', uid, 'Edited an approved entry for ' + person.name + ': ' + hours + 'h' + (kind ? ' ' + kind : '') + (counts ? ', service event' : ''), me);
            PortalOps.updateBoard('service', me, term);
            $('m-svc-status').textContent = 'Saved.'; $('m-svc-status').className = 'status-line success';
            return load();
          }).catch(function (err) { $('m-svc-status').textContent = err.message || 'Failed.'; $('m-svc-status').className = 'status-line error'; });
        });
      });
    }

    // PD hours: only from the first PD term, or when he has an entry anyway.
    var pd = C.pdSummary(facts.pdHours, S, { pnm: isPnm, term: ctx.term }), pdShown = d.pd.ok && (pd.applies || pd.entries.length > 0);
    show('sec-pd', pdShown);
    if (pdShown) renderPd(pd, tiles, owes);

    show('sec-status', d.history.ok);
    if (d.history.ok) {
      var hs = C.values(d.history.val).sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
      $('m-status').innerHTML = hs.length ? '<div class="vgroups">' + hs.map(function (h) {
        var from = (S.statuses[h.from] || {}).label || h.from || '—', to = (S.statuses[h.to] || {}).label || h.to;
        return '<div class="vgroup"><span class="vg-label">' + esc(fmtDate(h.effective || h.at)) + '</span><span class="vg-names">' + esc(from) + ' → <strong>' + esc(to) + '</strong>' + (h.byName ? ' · ' + esc(h.byName) : '') + '</span></div>';
      }).join('') + '</div>' : '<p class="section-empty">No changes recorded.</p>';
    }

    $('m-tiles').innerHTML = tiles.map(function (t) { return '<div class="stat-tile"><div class="stat-label">' + esc(t[0]) + '</div><div class="stat-value">' + esc(t[1]) + '</div></div>'; }).join('');
    $('m-scope').textContent = tiles.length ? 'You see the parts of this record your position covers.' : 'Your position does not cover any part of this record.';
  }

  /** PD hours, with the approved hours editable for the PD chair (the same rule as approving on the PD hours page). */
  function renderPd(pd, tiles, owes) {
    var box = $('m-pd'), canEdit = PortalOps.hasPerm(me, 'pd'), t = term;
    function say(msg, kind) { $('m-pd-status').textContent = msg; $('m-pd-status').className = 'status-line ' + kind; }
    if (pd.applies) tiles.push(['PD', pd.approvedHours + (owes ? ' of ' + pd.hoursRequired : '') + ' h']);
    $('m-pd-count').textContent = !pd.applies ? '' : owes ? pd.approvedHours + ' of ' + pd.hoursRequired + ' h' : pd.approvedHours + ' h, none owed';
    box.innerHTML = pd.entries.length ? pd.entries.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); }).map(function (e) {
      return '<div class="req-card"><div class="req-head"><strong>' + esc(e.title || e.kindLabel || '') + '</strong>' + pill(e.hours + ' h') + pill(e.status, statusCls(e.status)) + '</div><div class="pick-sub">' + esc([e.title ? e.kindLabel : '', fmtDate(e.date), e.vouchedBy ? 'vouched by ' + e.vouchedBy : '', e.reviewedByName].filter(Boolean).join(' · ')) + '</div>' +
        (e.reviewNote ? '<div class="req-note">' + esc(e.reviewNote) + '</div>' : '') + (canEdit || uid === me.uid ? PortalPhotos.buttonsHtml('pd', t, uid, e.photoIds) : '') +
        (canEdit && e.status === 'approved' ? '<div class="req-actions"><input class="field pd-h" aria-label="Hours" type="number" step="0.25" min="0" max="24" inputmode="decimal" value="' + esc(e.hours) + '" style="max-width:90px;"><button type="button" class="btn ghost btn-small pd-save" data-id="' + esc(e.key) + '">Save</button></div>' : '') + '</div>';
    }).join('') : '<p class="section-empty">Nothing logged this term.</p>';
    PortalPhotos.wire(box);
    box.querySelectorAll('.pd-save').forEach(function (b) {
      b.addEventListener('click', function () {
        var raw = this.parentNode.querySelector('.pd-h').value, problem = C.serviceHoursProblem(raw), hours = parseFloat(raw);
        if (problem) return say(problem, 'error');
        PortalOps.db.ref('pdHours/' + t + '/' + uid + '/' + this.getAttribute('data-id')).update({ hours: hours, updatedBy: me.uid, updatedAt: new Date().toISOString() }).then(function () {
          PortalOps.logChange(t, 'pd', uid, 'Edited an approved PD entry for ' + person.name + ': ' + hours + 'h', me);
          PortalOps.updateBoard('pd', me, t);
          say('Saved.', 'success');
          return load();
        }).catch(function (err) { say(err.message || 'Could not save. Try again.', 'error'); });
      });
    });
  }

  function init() {
    PortalAuth.requirePerm(['standards', 'finance', 'attendance', 'service', 'pd', 'pledges', 'settings']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return Promise.all([PortalOps.loadSettings(), PortalOps.loadDirectory(), PortalOps.db.ref('terms').once('value').then(function (s) { return s.val() || {}; }).catch(function () { return {}; })]);
    }).then(function (r) {
      if (!r) return;
      siteS = r[0];
      uid = new URLSearchParams(location.search).get('uid');
      person = r[1][uid];
      if (!person) { $('page-status').textContent = 'That person is not in the directory.'; return; }
      term = PortalOps.currentTerm();
      terms = r[2]; terms[term] = terms[term] || true;
      $('m-term').innerHTML = Object.keys(terms).sort(C.termOrder).reverse().map(function (t) { return '<option value="' + esc(t) + '"' + (t === term ? ' selected' : '') + '>' + esc(C.termLabel(terms[t], t)) + '</option>'; }).join('');
      $('m-term').addEventListener('change', function () { term = this.value; load(); });
      $('m-name').textContent = person.name || uid;
      var positions = Object.keys(person.positions || {}).map(function (p) { return (siteS.positions[p] || {}).label || p; });
      $('m-sub').textContent = [(person.rollNumber ? 'Roll #' + C.rollKey(person.rollNumber) : ''), (siteS.statuses[person.status] || {}).label || person.status, positions.join(', ')].filter(Boolean).join(' · ');
      return load().then(function () { $('page-status').classList.add('hidden'); $('page-body').classList.remove('hidden'); });
    }).catch(function (err) { $('page-status').textContent = (err && err.message) || 'Could not load.'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
