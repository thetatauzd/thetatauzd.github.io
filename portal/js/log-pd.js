/**
 * Log PD hours: a brother picks what he did (an offer, an internship, an interview, a workshop…), adds a photo
 * or someone who can vouch, and sends it. The PD chair approves each entry and may change the hours. What counts and how
 * many hours each is worth come from Chapter Settings (settings/pdKinds). Before the first PD term the page says when
 * they start and takes nothing. Pledges owe none, so the page takes none from them, nor from a new brother in the term he pledged.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;
  var me = null, term = null, facts = null, S = null, photoPicker = null, kinds = [];

  function $(id) { return document.getElementById(id); }
  function setStatus(msg, k) { var el = $('pd-status'); el.textContent = msg || ''; el.className = 'status-line' + (k ? ' ' + k : ''); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(C.cap(t)) + '</span>'; }
  function statusCls(s) { return s === 'approved' ? 'good' : (s === 'denied' ? 'bad' : 'warn'); }
  function hoursWord(n) { return n === 1 ? '1 hour' : n + ' hours'; }
  function kindOf(key) { return kinds.filter(function (k) { return k.key === key; })[0] || null; }

  function reload() {
    return PortalOps.loadMyFacts(term, me.uid).then(function (f) {
      // null: the read was refused. Saying "nothing logged" would invite sending everything twice.
      if (f.pdHours === null) throw new Error('Your PD hours could not be read. Reload, or tell an admin if it keeps happening.');
      facts = f; S = f.settings; render();
    });
  }

  function render() {
    var owes = C.owesPd(me, term, S);   // an admin can be here while on Co-op, Abroad or Alumni
    var pd = C.pdSummary(facts.pdHours, S, { term: term }), short = Number(S.policy.pd.perHourShort) || 0;
    $('pd-term').textContent = C.termName(term);
    PortalOps.showHoursClosed(facts.termRecord, term, $('pd-closed'), $('pd-form'));
    $('pd-rule').textContent = !owes ? C.statusLabel(me.status, S) + ' members owe no PD hours.' : 'This term: ' + hoursWord(pd.hoursRequired) + '. The PD chair approves each entry, so add a photo or name someone who can vouch.';
    $('pd-approved').textContent = pd.approvedHours + (pd.pendingHours ? ' (+' + pd.pendingHours + ')' : '');
    $('pd-left').textContent = owes ? pd.hoursShort : 0;
    $('pd-explain').textContent = !owes ? '' : pd.met ? 'Requirement met.'
      : (pd.pendingHours ? hoursWord(pd.pendingHours) + (pd.pendingHours === 1 ? ' is' : ' are') + ' waiting for approval. ' : '') +
        (short > 0 ? 'Falling short adds demerits next term: ' + short + ' per hour.' : '');
    var closed = C.hoursClosedText(facts.termRecord, term);   // finalized: a waiting one cannot be taken back any more either
    var mine = pd.entries.sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); });
    $('pd-mine').innerHTML = mine.length ? mine.map(function (e) {
      return '<div class="req-card"><div class="req-head"><strong>' + esc(e.title || e.kindLabel || '') + '</strong> ' + pill(e.hours + ' h', '') + ' ' + pill(e.status, statusCls(e.status)) + '</div>' +
        '<div class="pick-sub">' + esc([e.kindLabel, fmtDate(e.date), e.vouchedBy ? 'vouched by ' + e.vouchedBy : '', e.requestedHours && e.requestedHours !== e.hours ? 'you asked for ' + e.requestedHours + ' h' : ''].filter(Boolean).join(' · ')) + '</div>' +
        (e.reviewNote ? '<div class="req-note">PD chair: ' + esc(e.reviewNote) + '</div>' : '') +
        PortalPhotos.buttonsHtml('pd', term, me.uid, e.photoIds) +
        (e.status === 'pending' && !closed ? '<button type="button" class="btn-text pd-withdraw" data-id="' + esc(e.key) + '">Take this back</button>' : '') + '</div>';
    }).join('') : '<p class="section-empty">Nothing logged yet this term.</p>';
    PortalPhotos.wire($('pd-mine'));
    $('pd-mine').querySelectorAll('.pd-withdraw').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('Remove this entry?')) return;
        // Its photos go with it: they are the reason some people take an entry back.
        var id = this.getAttribute('data-id'), entry = mine.filter(function (e) { return e.key === id; })[0] || {}, gone = {};
        gone['pdHours/' + term + '/' + me.uid + '/' + id] = null;
        PortalPhotos.photoIdList(entry.photoIds).forEach(function (p) { gone['proof/pd/' + term + '/' + me.uid + '/' + p] = null; });
        PortalOps.db.ref().update(gone).then(reload, function (err) {   // refused: decided or finalized since this page was opened
          return reload().then(function () { throw new Error(C.hoursClosedText(facts.termRecord, term) || err.message); });
        }).catch(function (err) { alert(err.message || 'Could not remove it.'); });
      });
    });
  }

  /** The fields follow the kind: hours only when it has no set value, a date only when it happened on a day. */
  function showKind() {
    var k = kindOf($('pd-kind').value);
    $('pd-worth').textContent = !k ? '' : (Number(k.hours) > 0 ? 'Worth ' + hoursWord(Number(k.hours)) + '.' : 'Type the hours below. The PD chair decides.');
    $('pd-hours-row').classList.toggle('hidden', !k || Number(k.hours) > 0);
    $('pd-date-row').classList.toggle('hidden', !k || k.dated === false);
    $('pd-hint').textContent = (k && k.hint) || 'Add a picture, or name someone who can vouch for you.';
  }

  function send() {
    var k = kindOf($('pd-kind').value), title = $('pd-title').value.trim(), vouch = $('pd-vouch').value.trim(), photos = photoPicker.photos();
    var today = C.ymd(new Date());
    if (!k) return setStatus('Pick what you are logging.', 'error');
    if (!title) return setStatus('Name the company, school, organization or event.', 'error');
    var typed = !(Number(k.hours) > 0), raw = typed ? $('pd-hours').value : k.hours, hoursProblem = C.pdHoursProblem(raw);
    if (hoursProblem) return setStatus(hoursProblem, 'error');
    var date = k.dated === false ? today : $('pd-date').value;   // no day of its own: filed on the day it is sent
    if (k.dated !== false) {
      var problem = C.serviceDateProblem(date, today, facts.termRecord);
      if (!date || problem === 'missing') return setStatus('Pick the date it happened.', 'error');
      if (problem === 'future') return setStatus('That date is in the future. Log it after it has happened.', 'error');
      if (problem === 'before-term') return setStatus('That date is before ' + C.termLabel(facts.termRecord, term) + ' started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.', 'error');
    }
    if (photoPicker.busy()) return setStatus('Hang on, your photo is still being prepared.', 'error');
    if (!photos.length && !vouch) return setStatus('Add a photo, or name who can vouch for you.', 'error');
    var hours = parseFloat(raw), notes = $('pd-notes').value.trim(), btn = $('btn-send'); if (btn.disabled) return;
    btn.disabled = true; setStatus('Submitting…');
    PortalOps.requireHoursOpen(term).then(function () { return PortalPhotos.save('pd', term, me.uid, photos); }).then(function (ids) {
      return PortalOps.db.ref('pdHours/' + term + '/' + me.uid).push({
        kind: k.key, kindLabel: k.label || k.key, title: title, hours: hours, requestedHours: hours, date: date, photoIds: ids.length ? ids : null,
        vouchedBy: vouch, description: notes, name: me.name || '',
        status: 'pending', submittedAt: firebase.database.ServerValue.TIMESTAMP
      });
    }).then(function () {
      setStatus('Submitted. The PD chair will review it.', 'success');
      ['pd-kind', 'pd-title', 'pd-hours', 'pd-vouch', 'pd-notes'].forEach(function (id) { $(id).value = ''; });
      photoPicker.clear(); showKind();
      return reload();
    }).catch(function (err) {
      // A page left open over Start: after a reload these hours are refused for their date, so nobody is told to send them again.
      return Promise.resolve(err.started && k.dated !== false && PortalOps.datedBefore(err.started, date)).then(function (gone) { setStatus(gone ? C.termName(err.started) + ' has started. Hours from before that cannot be logged any more: talk to the Standards Chair about your roll-over.' : err.message || 'Could not submit. Try again.', 'error'); });
    })
      .then(function () { btn.disabled = false; });
  }

  function init() {
    PortalAuth.requireAuth({ page: 'log-pd' }).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm(); S = PortalOps.termSettings(s, term);
      if (!PortalAuth.canLogPd(me)) { $('page-status').textContent = PortalAuth.cannotSubmitText('log PD hours', C.statusLabel(me.status, s), true); return; }
      if (!C.pdApplies(S, term)) { $('page-status').textContent = notYetText(); return; }
      if (C.pledgeRules(me, term)) { $('page-status').textContent = 'You owe no PD hours in the semester you pledge. They start the semester after.'; return; }
      kinds = C.pdKindList(s);
      $('pd-kind').innerHTML = '<option value="">Pick one…</option>' + kinds.map(function (k) {
        return '<option value="' + esc(k.key) + '">' + esc((k.label || k.key) + (Number(k.hours) > 0 ? ' · ' + k.hours + ' h' : '')) + '</option>';
      }).join('');
      $('pd-kind').addEventListener('change', showKind);
      $('pd-date').value = C.ymd(new Date());
      $('pd-date').max = C.ymd(new Date());
      showKind();
      photoPicker = PortalPhotos.picker($('pd-photos'), $('pd-preview'), { max: 3, onError: function (m) { setStatus(m, 'error'); } });
      $('btn-send').addEventListener('click', send);
      PortalOps.loadDirectory().then(function (dir) {
        $('pd-people').innerHTML = Object.keys(dir).filter(function (u) { return dir[u].status !== 'pnm'; }).map(function (u) { return '<option value="' + esc(dir[u].name) + '">'; }).join('');
      }).catch(function () {});
      return reload().then(function () { $('page-status').classList.add('hidden'); $('page-body').classList.remove('hidden'); });
    }).catch(function (err) { $('page-status').textContent = (err && err.message) || 'Could not load.'; });
  }

  function notYetText() {
    var from = S.policy.pd.fromTerm;
    return C.TERM_RE.test(String(from)) && C.termOrder(from, term) > 0
      ? 'PD hours start in ' + C.termName(from) + '. You will need ' + hoursWord(Number(S.policy.pd.hoursRequired) || 0) + ' that semester: this page opens when it begins.'
      : 'PD hours are switched off.';
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
