/**
 * Log service hours — replaces the Service Hours Google Form. Same questions:
 * what you did, how many hours, when, a photo of you there, or who can vouch.
 * Service events are NOT kept on the site, so the event is typed in. The
 * Community Service Chair approves each entry (and may adjust the hours).
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, term = null, facts = null, S = null, photoPicker = null;

  function $(id) { return document.getElementById(id); }
  function setStatus(msg, k) { var el = $('sv-status'); el.textContent = msg || ''; el.className = 'status-line' + (k ? ' ' + k : ''); }
  // Pills read in sentence case ("Approved", "Service event"), like Stats
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(C.cap(t)) + '</span>'; }
  function statusCls(s) { return s === 'approved' ? 'good' : (s === 'denied' ? 'bad' : 'warn'); }

  function reload() {
    return PortalOps.loadMyFacts(term, me.uid).then(function (f) { facts = f; S = f.settings; render(); });
  }

  function render() {
    var isPnm = C.pledgeRules(me, term);   // a pledge, or a new brother in the term he pledged, owes the pledge hours
    var svc = C.serviceSummary(facts.service, S, { pnm: isPnm, term: term });
    $('sv-term').textContent = C.termName(term);   // 'Fall 2026', under the page title
    PortalOps.showHoursClosed(facts.termRecord, term, $('sv-closed'), $('sv-form'));
    $('sv-rule').textContent = 'This term: ' + svc.hoursRequired + ' hours' + (C.serviceKindsAsked(svc) ? ' (' + C.serviceKindsAsked(svc) + ')' : '') + (svc.eventsRequired ? ' and ' + svc.eventsRequired + (isPnm ? ' different' : '') + ' service events' : '') + '. The Community Service Chair approves each entry, so add a photo or name someone who can vouch.';
    $('sv-approved').textContent = svc.approvedHours + (svc.pendingHours ? ' (+' + svc.pendingHours + ')' : '');
    $('sv-left').textContent = svc.hoursShort;
    $('sv-events').textContent = svc.distinctEvents + ' / ' + svc.eventsRequired;
    $('sv-events-tile').classList.toggle('hidden', !svc.eventsRequired);   // only a term that asks for a number of events (Fall 2026) counts them
    // The extra-hour credit comes from the settings for this term: the F26 term (sheetPolicy) gives none (0).
    var erases = Number((S.policy.service || {}).extraHourErases) || 0;
    // Pledge rules carry no shortfall into the next term, so a pledge or new brother is not told about next-term demerits.
    $('sv-explain').textContent = svc.met ? 'Requirement met.' + (erases > 0 ? ' Each extra approved hour erases ' + (erases === 1 ? '1 demerit' : erases + ' demerits') + '.' : '')
      : (svc.pendingHours ? svc.pendingHours + ' hours are waiting for approval. ' : '') + (isPnm ? 'This term you have the pledge requirement.'
        : 'Falling short adds demerits next term: ' + S.policy.service.perHourShort + ' per hour' + (svc.eventsRequired ? ' and ' + S.policy.service.perEventShort + ' per event' : '') + '.');
    $('sv-kinds').textContent = 'Approved so far: ' + (C.serviceKindsText(svc) || svc.internalHours + ' internal, ' + svc.externalHours + ' external') + '.' + (svc.kinds && svc.hoursShort ? ' You still need ' + C.serviceLeftText(svc) + '.' : '');
    $('sv-kinds').classList.toggle('hidden', !(svc.kinds || svc.internalHours || svc.externalHours));
    var closed = C.hoursClosedText(facts.termRecord, term);   // finalized: a waiting one cannot be taken back any more either
    var mine = svc.entries.sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); });
    $('sv-mine').innerHTML = mine.length ? mine.map(function (e) {
      return '<div class="req-card"><div class="req-head"><strong>' + esc(e.eventName || '') + '</strong> ' + pill(e.hours + ' h', '') + ' ' + pill(e.status, statusCls(e.status)) + (svc.eventsRequired && e.countsAsEvent && e.status === 'approved' ? ' ' + pill('service event', 'good') : '') + '</div>' +
        '<div class="pick-sub">' + esc(fmtDate(e.date)) + (C.serviceKind(e.kind) ? ' · ' + e.kind : '') + (e.vouchedBy ? ' · vouched by ' + esc(e.vouchedBy) : '') + (e.requestedHours && e.requestedHours !== e.hours ? ' · you asked for ' + esc(e.requestedHours) + ' h' : '') + '</div>' +
        (e.reviewNote ? '<div class="req-note">Service Chair: ' + esc(e.reviewNote) + '</div>' : '') +
        PortalPhotos.buttonsHtml('service', term, me.uid, e.photoIds) +
        (e.status === 'pending' && !closed ? '<button type="button" class="btn-text sv-withdraw" data-id="' + esc(e.key) + '">Take this back</button>' : '') + '</div>';
    }).join('') : '<p class="section-empty">Nothing logged yet this term.</p>';
    PortalPhotos.wire($('sv-mine'));
    $('sv-mine').querySelectorAll('.sv-withdraw').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('Remove this entry?')) return;
        var id = this.getAttribute('data-id'), entry = mine.filter(function (e) { return e.key === id; })[0] || {}, gone = {};
        gone['service/' + term + '/' + me.uid + '/' + id] = null;
        PortalPhotos.photoIdList(entry.photoIds).forEach(function (p) { gone['proof/service/' + term + '/' + me.uid + '/' + p] = null; });   // its photos go with it
        PortalOps.db.ref().update(gone).then(reload, function (err) {   // refused: decided or finalized since this page was opened
          return reload().then(function () { throw new Error(C.hoursClosedText(facts.termRecord, term) || err.message); });
        }).catch(function (err) { alert(err.message || 'Could not remove it.'); });
      });
    });
  }

  function send() {
    var name = $('sv-event').value.trim(), hours = parseFloat($('sv-hours').value), date = $('sv-date').value;
    var vouch = $('sv-vouch').value.trim(), photos = photoPicker.photos(), kind = C.serviceKind($('sv-kind').value);
    if (!name) return setStatus('Say which event you attended.', 'error');
    if (!(hours > 0) || hours > C.MAX_SERVICE_HOURS) return setStatus('Enter the hours as a number, like 2 or 1.5.', 'error');
    if (!date) return setStatus('Pick the date.', 'error');
    var problem = C.serviceDateProblem(date, C.ymd(new Date()), facts.termRecord);
    if (problem === 'missing') return setStatus('Pick a real date.', 'error');
    if (problem === 'future') return setStatus('That date is in the future. Log hours after you have done them.', 'error');
    if (problem === 'before-term') return setStatus('That date is before ' + C.termLabel(facts.termRecord, term) + ' started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.', 'error');
    if (!kind) return setStatus('Pick internal or external.', 'error');
    if (photoPicker.busy()) return setStatus('Hang on, your photo is still being prepared.', 'error');
    if (!photos.length && !vouch) return setStatus('Add a photo, or name who can vouch for you.', 'error');
    var btn = $('btn-send'), notes = $('sv-notes').value.trim(); if (btn.disabled) return;
    btn.disabled = true; setStatus('Submitting…');
    PortalOps.requireHoursOpen(term).then(function () { return PortalPhotos.save('service', term, me.uid, photos); }).then(function (ids) {
      return PortalOps.db.ref('service/' + term + '/' + me.uid).push({
        eventName: name, kind: kind, hours: hours, requestedHours: hours, date: date, week: C.weekOf(date), photoIds: ids.length ? ids : null,
        vouchedBy: vouch, description: notes, name: me.name || '',
        status: 'pending', submittedAt: firebase.database.ServerValue.TIMESTAMP
      });
    }).then(function () {
      setStatus('Submitted. The Community Service Chair will review it.', 'success');
      ['sv-event', 'sv-hours', 'sv-kind', 'sv-vouch', 'sv-notes'].forEach(function (id) { $(id).value = ''; });
      photoPicker.clear();
      return reload();
    }).catch(function (err) {
      // A page left open over Start: after a reload these hours are refused for their date, so nobody is told to send them again.
      return Promise.resolve(err.started && PortalOps.datedBefore(err.started, date)).then(function (gone) { setStatus(gone ? C.termName(err.started) + ' has started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.' : err.message || 'Could not submit. Try again.', 'error'); });
    })
      .then(function () { btn.disabled = false; });
  }

  function init() {
    PortalAuth.requireAuth({ page: 'log-service' }).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      if (!PortalAuth.canSubmit(me)) { $('page-status').textContent = PortalAuth.cannotSubmitText('log service hours', C.statusLabel(me.status, s)); return; }
      term = PortalOps.currentTerm();
      $('sv-date').value = C.ymd(new Date());
      $('sv-date').max = C.ymd(new Date());
      photoPicker = PortalPhotos.picker($('sv-photos'), $('sv-preview'), { max: 3, onError: function (m) { setStatus(m, 'error'); } });
      $('btn-send').addEventListener('click', send);
      PortalOps.loadDirectory().then(function (dir) {
        $('sv-people').innerHTML = Object.keys(dir).filter(function (u) { return dir[u].status !== 'pnm'; }).map(function (u) { return '<option value="' + esc(dir[u].name) + '">'; }).join('');
      }).catch(function () {});
      return reload().then(function () { $('page-status').classList.add('hidden'); $('page-body').classList.remove('hidden'); });
    }).catch(function (err) { $('page-status').textContent = (err && err.message) || 'Could not load.'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
