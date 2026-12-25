/**
 * Attendance — the Scribe's page (also Standards). Create events for the term
 * and take attendance for one event at a time, the way the chapter's
 * attendance sheet did. Marks are written by PortalOps.saveAttendance so both
 * the per-event and per-brother shapes stay in step.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc;
  var me = null, S = null, term = null;
  var events = {}, directory = {}, attendance = {}, flags = {};
  // The two lists that must be in before an event is shown or added: with an empty one, opening an event would show an
  // empty roll (and Save would write it over the real one), and a new event could take the place of one with its title.
  var have = { events: false, attendance: false };
  var selected = null;       // eventId
  var marks = {};            // uid -> bool for the selected event (unsaved)
  var dirty = false;         // unsaved marks exist; also kept in localStorage so a phone reload does not lose them

  function draftKey() { return 'ops-roll:' + term + ':' + selected; }
  function saveDraft() { dirty = true; try { localStorage.setItem(draftKey(), JSON.stringify(marks)); } catch (e) {} }
  function clearDraft() { dirty = false; try { localStorage.removeItem(draftKey()); } catch (e) {} }

  function $(id) { return document.getElementById(id); }

  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }

  function activeUids() {
    return Object.keys(directory).filter(function (uid) { return C.isActiveStatus(directory[uid].status, S); })
      .sort(function (a, b) {
        var da = directory[a], db_ = directory[b];
        var ra = parseInt(C.rollKey(da.rollNumber) || '99999', 10), rb = parseInt(C.rollKey(db_.rollNumber) || '99999', 10);
        return (ra - rb) || String(da.name).localeCompare(String(db_.name));
      });
  }

  // ── Events ──

  function renderEvents() {
    $('ev-term').textContent = term;
    if (!have.events || !have.attendance) { $('ev-tbody').innerHTML = '<tr><td colspan="4" class="section-empty">Loading the events…</td></tr>'; return; }
    var list = C.values(events).sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(a.title).localeCompare(String(b.title)); });
    $('ev-tbody').innerHTML = list.length ? list.map(function (ev) {
      var typeDef = S.eventTypes[ev.type] || S.eventTypes.other;
      var att = attendance[ev.key] || {};
      var present = Object.keys(att).filter(function (u) { return att[u].present; }).length;
      var cls = ev.key === selected ? ' style="background:var(--maroon-50);"' : '';
      return '<tr class="ev-row" data-id="' + esc(ev.key) + '"' + cls + '><td><strong>' + esc(ev.title) + '</strong></td><td class="stack-meta' + (ev.date ? '' : ' stack-skip') + '">' + esc(C.shortDate(ev.date)) + '</td><td class="stack-meta">' + esc(typeDef.label) + '</td><td class="stack-key">' +
        (ev.recorded ? present + ' / ' + Object.keys(att).length : '<span style="color:var(--muted);">not taken</span>') + '</td></tr>';
    }).join('') : '<tr><td colspan="4" class="section-empty">No events yet. Add the first one below.</td></tr>';
    $('ev-tbody').querySelectorAll('.ev-row').forEach(function (tr) { tr.addEventListener('click', function () {
      select(this.getAttribute('data-id'));
      // Below 1024px the roll sits under the whole list of events, so a tap goes to it.
      if (window.innerWidth < 1024) $('card-take').scrollIntoView({ block: 'start' });
    }); });
  }

  function renderTypeSelect() {
    var types = C.sortByOrder(C.values(S.eventTypes)).filter(function (t) { return t.key !== 'pledge'; });
    $('ed-type').innerHTML = types.map(function (t) { return '<option value="' + esc(t.key) + '">' + esc(t.label) + '</option>'; }).join('');
    $('ev-type').innerHTML = types.map(function (t) { return '<option value="' + esc(t.key) + '">' + esc(t.label) + '</option>'; }).join('');
    $('ev-type').addEventListener('change', typeHint); typeHint();
  }
  /** '+2' / '-2' / '0': a credit or a charge with its sign. */
  function signed(n) { n = Number(n) || 0; return (n > 0 ? '+' : '') + n; }
  function typeHint() {
    var t = S.eventTypes[$('ev-type').value]; if (!t) return;
    if (t.attended && !t.unexcused && !t.excused) { $('ev-type-hint').textContent = signed(t.attended) + ' for attending; no penalty for missing it' + (t.source ? ' · ' + t.source : ''); return; }
    $('ev-type-hint').textContent = 'Unexcused: ' + t.unexcused + ' demerit' + (t.unexcused === 1 ? '' : 's') + ' · Excused: ' + t.excused + (t.freePerTerm ? ' · First ' + t.freePerTerm + ' unexcused absences per term are free' : '') + (t.source ? ' · ' + t.source : '');
  }

  function addEvent() {
    var title = $('ev-title').value.trim(), date = $('ev-date').value, type = $('ev-type').value, time = $('ev-time').value;
    if (!title) return setStatus('ev-status', 'Give the event a title.', 'error');
    if (!have.events) return setStatus('ev-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var key = C.nameKey(title) || 'event';
    var base = key, n = 2;
    while (events[key]) { key = base + '_' + (n++); }
    var ev = Object.assign({ title: title, date: date || null, time: time || null, type: type, recorded: false, notes: '' }, PortalOps.audit(me));
    PortalOps.db.ref('events/' + term + '/' + key).set(ev).then(function () {
      setStatus('ev-status', 'Added.', 'success'); $('ev-title').value = '';
      PortalOps.logChange(term, 'event', key, 'Added event "' + title + '" (' + type + ')', me);
    }).catch(function (err) { setStatus('ev-status', err.message || 'Failed.', 'error'); });
  }

  // ── Taking attendance ──

  function select(eventId) {
    selected = eventId; marks = {};
    var ev = events[eventId]; if (!ev) return;
    var existing = attendance[eventId] || {};
    // A recorded event already holds the roster of that day: show exactly that. Brothers who became active
    // later were not members then, so they are not added as absent. An unrecorded event lists every active brother unmarked.
    if (ev.recorded) {
      Object.keys(existing).forEach(function (uid) { marks[uid] = !!existing[uid].present; });
    } else {
      activeUids().forEach(function (uid) { marks[uid] = existing[uid] ? !!existing[uid].present : null; });
      Object.keys(existing).forEach(function (uid) { if (!(uid in marks)) marks[uid] = !!existing[uid].present; });   // people since gone inactive
    }
    var typeDef = S.eventTypes[ev.type] || S.eventTypes.other;
    $('take-title').textContent = ev.title;
    $('take-sub').textContent = (ev.date ? C.shortDate(ev.date) + ' · ' : '') + typeDef.label + (ev.recorded ? ' · recorded' : ' · not yet recorded');
    $('take-worth').textContent = (typeDef.attended && !typeDef.unexcused && !typeDef.excused
      ? 'Worth: ' + signed(typeDef.attended) + ' for attending; no penalty for missing it.'
      : 'Worth: ' + typeDef.unexcused + ' unexcused / ' + typeDef.excused + ' excused' + (typeDef.freePerTerm ? ' · first ' + typeDef.freePerTerm + ' unexcused chapter absences per term are free' : '') + '.' + (typeDef.attended ? ' ' + signed(typeDef.attended) + ' for attending.' : '')) +
      ' Anyone not marked present counts as absent once you save.';
    $('take-tools').classList.remove('hidden');
    var draft = null;
    try { draft = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch (e) {}
    dirty = false;
    if (draft && confirm('This phone has an unsaved roll for "' + ev.title + '". Restore it?')) {
      Object.keys(draft).forEach(function (uid) { if (uid in marks) marks[uid] = draft[uid]; }); dirty = true;
    } else if (draft) clearDraft();
    $('ed-title').value = ev.title || ''; $('ed-date').value = ev.date || ''; $('ed-time').value = ev.time || ''; $('ed-type').value = ev.type || 'other';
    renderList(); renderEvents();
  }

  function renderList() {
    var q = ($('take-search').value || '').trim().toLowerCase();
    var uids = Object.keys(marks).sort(function (a, b) {
      var da = directory[a] || {}, db_ = directory[b] || {};
      var ra = parseInt(C.rollKey(da.rollNumber) || '99999', 10), rb = parseInt(C.rollKey(db_.rollNumber) || '99999', 10);
      return (ra - rb) || String(da.name || '').localeCompare(String(db_.name || ''));
    });
    var present = 0, unmarked = 0;
    $('take-list').innerHTML = uids.map(function (uid) {
      var d = directory[uid] || { name: uid };
      var m = marks[uid];
      if (m === true) present++;
      if (m === null || m === undefined) unmarked++;
      var hide = q && String(d.name || '').toLowerCase().indexOf(q) === -1;
      var fl = (flags[selected] || {})[uid] || '';
      var badge = fl === 'approved' ? '<span class="att-badge e" title="Excuse approved by Standards">E</span>'
        : (fl === 'pending' ? '<span class="att-badge q" title="Excuse waiting on Standards">?</span>'
        : (/^(late|early)_approved$/.test(fl) ? '<span class="att-badge l" title="Approved to ' + (fl.indexOf('late') === 0 ? 'arrive late' : 'leave early') + '">L</span>'
        : (/^(late|early)_pending$/.test(fl) ? '<span class="att-badge q" title="Late / leaving early request waiting on Standards">?</span>' : '')));
      var who = '<span class="bro-name">' + esc(d.name || uid) + (d.rollNumber ? ' <span style="color:var(--muted); font-size:0.8rem;">#' + esc(C.rollKey(d.rollNumber)) + '</span>' : '') + badge + (C.isActiveStatus(d.status, S) ? '' : ' <span class="count-pill">' + esc(C.cap(((S.statuses || {})[d.status] || {}).label || d.status)) + '</span>') + '</span>';
      return '<li data-uid="' + esc(uid) + '"' + (hide ? ' class="hidden"' : '') + '>' + who +
        '<span class="option-presets" style="margin:0; gap:0.3rem;">' +
        '<button type="button" class="option-preset-btn good mark-btn' + (m === true ? ' selected' : '') + '" data-uid="' + esc(uid) + '" data-v="1" style="padding:0.3rem 0.7rem;">Present</button>' +
        '<button type="button" class="option-preset-btn bad mark-btn' + (m === false ? ' selected' : '') + '" data-uid="' + esc(uid) + '" data-v="0" style="padding:0.3rem 0.7rem;">Absent</button></span></li>';
    }).join('');
    $('take-list').querySelectorAll('.mark-btn').forEach(function (b) {
      b.addEventListener('click', function () { marks[this.getAttribute('data-uid')] = this.getAttribute('data-v') === '1'; saveDraft(); renderList(); });
    });
    var ev = events[selected] || {};
    var active = activeUids().length;
    var q1 = C.quorum(active, ev.type === 'voting' ? 'membership' : 'business', S);
    $('take-count').textContent = present + ' present · ' + unmarked + ' not marked · ' + uids.length + ' on roll';
    var qEl = $('take-quorum');
    qEl.textContent = 'Quorum ' + q1 + ' (' + (ev.type === 'voting' ? 'two-thirds' : 'half') + ' of ' + active + ' active)';
    qEl.className = 'count-pill ' + (present >= q1 ? 'good' : 'warn');
  }

  function saveAttendance() {
    if (!selected) return;
    // The answer can come after another event was opened or more was marked: clear and log only what was saved.
    var toSave = {}, id = selected, key = draftKey(), title = (events[id] || {}).title;
    function same(m) { return !!m && Object.keys(toSave).every(function (u) { return (m[u] === true) === toSave[u]; }); }
    Object.keys(marks).forEach(function (uid) { toSave[uid] = marks[uid] === true; });
    var absent = Object.keys(marks).filter(function (u) { return marks[u] !== true; });
    var names = absent.map(function (u) { return (directory[u] || {}).name || u; }).sort();
    if (!confirm('Save: ' + (Object.keys(marks).length - absent.length) + ' present, ' + absent.length + ' absent.\n\nAbsent: ' + (names.join(', ') || 'nobody'))) return;
    var btn = $('btn-save-att'); btn.disabled = true; setStatus('take-status', 'Saving…');
    PortalOps.saveAttendance(term, id, toSave, me).then(function () {
      if (selected === id && same(marks)) dirty = false;
      try { if (same(JSON.parse(localStorage.getItem(key) || 'null'))) localStorage.removeItem(key); } catch (e) {}
      if (selected === id && dirty) setStatus('take-status', 'Saved, but not what you marked since. Press Save again.', 'error');
      else setStatus('take-status', selected === id ? 'Saved.' : 'Saved "' + title + '".', 'success');
      var present = Object.keys(toSave).filter(function (u) { return toSave[u]; }).length;
      PortalOps.logChange(term, 'attendance', id, 'Recorded ' + present + ' present / ' + (Object.keys(toSave).length - present) + ' absent for "' + title + '"', me);
    }).catch(function (err) { setStatus('take-status', err.message || 'Failed.', 'error'); }).finally(function () { btn.disabled = false; });
  }

  function saveEventEdit() {
    if (!selected) return;
    var title = $('ed-title').value.trim(); if (!title) return setStatus('ed-status', 'Give it a title.', 'error');
    var patch = { title: title, date: $('ed-date').value || null, time: $('ed-time').value || null, type: $('ed-type').value, updatedBy: me.uid, updatedAt: new Date().toISOString() };
    PortalOps.db.ref('events/' + term + '/' + selected).update(patch).then(function () {
      setStatus('ed-status', 'Saved.', 'success');
      PortalOps.logChange(term, 'event', selected, 'Edited event "' + title + '" (' + patch.type + ', ' + (patch.date || 'no date') + ')', me);
      select(selected);
    }).catch(function (err) { setStatus('ed-status', err.message || 'Failed.', 'error'); });
  }
  function deleteEvent() {
    if (!selected) return;
    var ev = events[selected] || {};
    var msg = ev.recorded ? 'Remove "' + ev.title + '" AND the attendance taken for it? Demerits from it disappear.' : 'Remove "' + ev.title + '"?';
    var nFlags = Object.keys(flags[selected] || {}).length;
    if (nFlags > 0) msg += '\n\n' + nFlags + ' excuse request' + (nFlags === 1 ? ' is' : 's are') + ' filed for this event. They and their photos stay on file.';
    if (!confirm(msg)) return;
    var updates = {}, id = selected;
    updates['events/' + term + '/' + id] = null;
    updates['attendance/' + term + '/' + id] = null;
    Object.keys(attendance[id] || {}).forEach(function (uid) { updates['myAttendance/' + term + '/' + uid + '/' + id] = null; });
    PortalOps.db.ref().update(updates).then(function () {
      PortalOps.logChange(term, 'event', id, 'Removed event "' + ev.title + '"' + (ev.recorded ? ' and its attendance' : ''), me);
      selected = null; marks = {}; $('take-tools').classList.add('hidden'); $('take-title').textContent = 'Take attendance'; $('take-sub').textContent = 'Pick an event.';
    }).catch(function (err) { setStatus('ed-status', err.message || 'Failed.', 'error'); });
  }

  // ── Init ──

  function init() {
    PortalAuth.requirePerm(['attendance', 'standards']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return Promise.all([PortalOps.loadSettings(), PortalOps.loadDirectory()]);
    }).then(function (r) {
      if (!r) return;
      term = PortalOps.currentTerm(); S = PortalOps.termSettings(r[0], term); directory = r[1];
      renderTypeSelect();
      $('ev-date').value = C.ymd(new Date());
      $('btn-add-event').addEventListener('click', addEvent);
      $('btn-save-att').addEventListener('click', saveAttendance);
      $('btn-all-present').addEventListener('click', function () { Object.keys(marks).forEach(function (u) { marks[u] = true; }); saveDraft(); renderList(); });
      window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
      $('take-search').addEventListener('input', renderList);
      $('btn-ed-save').addEventListener('click', saveEventEdit);
      $('btn-ed-delete').addEventListener('click', deleteEvent);
      renderEvents();
      PortalOps.db.ref('excuseFlags/' + term).on('value', function (s) { flags = s.val() || {}; if (selected) renderList(); }, function () {});
      PortalOps.db.ref('events/' + term).on('value', function (s) {
        events = s.val() || {}; have.events = true;
        renderEvents();
      }, PortalAuth.loadFailed);
      PortalOps.db.ref('attendance/' + term).on('value', function (s) { attendance = s.val() || {}; have.attendance = true; renderEvents(); }, PortalAuth.loadFailed);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
