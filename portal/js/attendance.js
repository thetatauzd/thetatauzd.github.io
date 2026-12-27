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
  var added = {};            // uid -> true for who was put on the open roll by hand and is not saved yet: only they can be taken off again
  var asSaved = {};          // the marks of the open roll as they were opened or last saved: when they are the same again, nothing is unsaved
  var noticeOf = null;       // eventId the line beside Save attendance is about: another event can be open by now
  var dirty = false;         // unsaved marks exist; also kept in localStorage so a phone reload does not lose them

  function draftKey() { return 'ops-roll:' + term + ':' + selected; }
  // The marks as they are, and under _added who was put on the roll by hand: nothing else says so after a reload.
  function saveDraft() {
    var list = Object.keys(added);
    dirty = true; try { localStorage.setItem(draftKey(), JSON.stringify(list.length ? Object.assign({ _added: list }, marks) : marks)); } catch (e) {}
  }
  function clearDraft() { dirty = false; try { localStorage.removeItem(draftKey()); } catch (e) {} }

  function $(id) { return document.getElementById(id); }

  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function says(id, kind) { return $(id).classList.contains(kind); }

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
    $('ev-term').textContent = C.termName(term);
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
    var btn = $('btn-add-event'), key = ''; if (btn.disabled) return;
    btn.disabled = true; setStatus('ev-status', 'Adding…');
    PortalOps.requireSameTerm(term).then(function () {
      key = PortalOps.eventKey(title, function (k) { return !!events[k]; }, flags);   // now, not before the check: one with this title can have come in meanwhile
      var ev = Object.assign({ title: title, date: date || null, time: time || null, type: type, recorded: false, notes: '' }, PortalOps.audit(me));
      return PortalOps.db.ref('events/' + term + '/' + key).set(ev);
    }).then(function () {
      setStatus('ev-status', 'Added.', 'success'); if ($('ev-title').value.trim() === title) $('ev-title').value = '';
      PortalOps.logChange(term, 'event', key, 'Added event "' + title + '" (' + type + ')', me);
    }).catch(function (err) { setStatus('ev-status', err.message || 'Failed.', 'error'); })
      .then(function () { btn.disabled = false; });
  }

  // ── Taking attendance ──

  function select(eventId) {
    var was = selected, picked = $('add-uid').value;   // a name that is picked but not added yet
    selected = eventId; marks = {}; added = {};
    var ev = events[eventId]; if (!ev) return;
    if (was !== eventId) notSavedNow();   // "Saved." was about the other event
    var existing = attendance[eventId] || {};
    // A recorded event already holds the roster of that day: show exactly that. Brothers who became active
    // later were not members then, so they are not added as absent. An unrecorded event lists every active brother unmarked.
    if (ev.recorded) {
      Object.keys(existing).forEach(function (uid) { marks[uid] = !!existing[uid].present; });
    } else {
      activeUids().forEach(function (uid) { marks[uid] = existing[uid] ? !!existing[uid].present : null; });
      Object.keys(existing).forEach(function (uid) { if (!(uid in marks)) marks[uid] = !!existing[uid].present; });   // people since gone inactive
    }
    asSaved = Object.assign({}, marks);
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
      (draft._added || []).forEach(function (uid) { if (directory[uid] && !(uid in marks)) marks[uid] = added[uid] = true; });
      Object.keys(draft).forEach(function (uid) { if (uid in marks) marks[uid] = draft[uid]; }); dirty = true;
    } else if (draft) clearDraft();
    $('ed-title').value = ev.title || ''; $('ed-date').value = ev.date || ''; $('ed-time').value = ev.time || ''; $('ed-type').value = ev.type || 'other';
    setStatus('add-status', ''); renderAdd(); renderList(); renderEvents();
    if (!directory[picked]) return;
    if (was !== eventId) setStatus('add-status', (directory[picked].name || picked) + ' was picked but not added to "' + ((events[was] || {}).title || 'the event before') + '".', 'error');
    else if (!(picked in marks)) $('add-uid').value = picked;   // the same event again, after Save changes: the pick stays
  }

  /**
   * Another officer changed the open roll: their marks are taken over where nothing was marked here since the roll was opened
   * or saved. Otherwise the next Save here would write the old marks back over a correction. Who they added is not put into the
   * list (it would move under the finger); Save here leaves them as they are. Not while a save is on its way: after it.
   */
  function catchUp() {
    if (!selected || $('btn-save-att').disabled) return;
    var stored = attendance[selected] || {}, changed = [];
    Object.keys(stored).forEach(function (uid) {
      var now = !!stored[uid].present;
      if (!(uid in marks) || asSaved[uid] === now) return;
      if (marks[uid] === asSaved[uid]) { marks[uid] = now; changed.push((directory[uid] || {}).name || uid); }
      asSaved[uid] = now; delete added[uid];   // stored, so on the roll for good
    });
    if (!changed.length) return;
    if (dirty) saveDraft();
    if (says('take-status', 'error')) return;   // what went wrong stays
    noticeOf = selected;
    setStatus('take-status', (says('take-status', 'success') ? $('take-status').textContent + ' ' : '') + 'Another officer just changed this roll' + (changed.length > 3 ? '. The list shows it.' : ', and the list shows it: ' + changed.sort().join(', ') + '.'));
  }

  // ── Somebody missing from the list ──
  // A recorded event shows the people of that night and a new one the Active brothers, so who was there with another
  // status, or was approved too late, is put on the roll by hand.

  function renderAdd() {
    var left = Object.keys(directory).filter(function (u) { return !(u in marks) && directory[u].status !== 'pending'; })
      .sort(function (a, b) { return String(directory[a].name).localeCompare(String(directory[b].name)); });
    $('add-uid').innerHTML = '<option value="">Pick a name</option>' + left.map(function (u) {
      var d = directory[u];
      return '<option value="' + esc(u) + '">' + esc(d.name || u) + (C.isActiveStatus(d.status, S) ? '' : ' (' + esc(C.statusLabel(d.status, S)) + ')') + '</option>';
    }).join('');
    $('add-uid').value = '';
  }

  function addPerson() {
    var uid = $('add-uid').value;
    if (!directory[uid] || uid in marks) {
      // The second of two quick taps: the first has added them, and the line says so.
      if (!says('add-status', 'success')) setStatus('add-status', 'Pick a name first.', 'error');
      return;
    }
    marks[uid] = added[uid] = true; saveDraft();
    $('take-search').value = '';   // a search for another name would hide them
    renderAdd(); renderList();
    notSavedNow();
    setStatus('add-status', (directory[uid].name || uid) + ' added as present. Press Save attendance.', 'success');
    var list = $('take-list'), row = list.querySelector('li[data-uid="' + uid + '"]');
    if (row) list.scrollTop = row.offsetTop - list.offsetTop;   // the list scrolls inside its own box: show where they are
  }

  /**
   * "Saved." is not true any more, and what another officer changed (catchUp) is old news. What went wrong stays: it can be
   * about another event, or say what to write down. So does "Saving…" until that save has answered.
   */
  function notSavedNow() { if (!says('take-status', 'error') && !$('btn-save-att').disabled) setStatus('take-status', ''); }

  var offAt = 0;   // when somebody was last taken off
  function takeOff(uid) {
    // The second of two quick taps: whoever was added next has moved up under the finger, with Remove in the same place.
    if (Math.abs(Date.now() - offAt) < 700) return;
    offAt = Date.now();
    delete marks[uid]; delete added[uid];
    var all = Object.keys(marks);
    if (all.length === Object.keys(asSaved).length && all.every(function (u) { return marks[u] === asSaved[u]; })) {
      clearDraft();   // they were the only change, so nothing is left to save or to restore later
      if (noticeOf === selected) setStatus('take-status', '');
    } else saveDraft();
    var picked = $('add-uid').value;   // somebody else can be picked and not added yet: that stays, and so does what the line says about it
    renderAdd(); $('add-uid').value = picked; renderList();
    if (!picked || !says('add-status', 'error')) setStatus('add-status', ((directory[uid] || {}).name || uid) + ' taken off the roll.');
  }

  function renderList() {
    var q = ($('take-search').value || '').trim().toLowerCase();
    var uids = Object.keys(marks).sort(function (a, b) {
      var da = directory[a] || {}, db_ = directory[b] || {};
      var ra = parseInt(C.rollKey(da.rollNumber) || '99999', 10), rb = parseInt(C.rollKey(db_.rollNumber) || '99999', 10);
      return (ra - rb) || String(da.name || '').localeCompare(String(db_.name || ''));
    });
    var present = 0, unmarked = 0, activeHere = 0, saving = $('btn-save-att').disabled;
    $('take-list').innerHTML = uids.map(function (uid) {
      var d = directory[uid] || { name: uid };
      var m = marks[uid], isActive = C.isActiveStatus(d.status, S);
      if (m === true) { present++; if (directory[uid] && isActive) activeHere++; }
      if (m === null || m === undefined) unmarked++;
      var hide = q && String(d.name || '').toLowerCase().indexOf(q) === -1;
      var fl = (flags[selected] || {})[uid] || '';
      var badge = fl === 'approved' ? '<span class="att-badge e" title="Excuse approved by Standards">E</span>'
        : (fl === 'pending' ? '<span class="att-badge q" title="Excuse waiting on Standards">?</span>'
        : (/^(late|early)_approved$/.test(fl) ? '<span class="att-badge l" title="Approved to ' + (fl.indexOf('late') === 0 ? 'arrive late' : 'leave early') + '">L</span>'
        : (/^(late|early)_pending$/.test(fl) ? '<span class="att-badge q" title="Late / leaving early request waiting on Standards">?</span>' : '')));
      // Remove stands under the name, at the left: in the name a long one would cut it off, and at the right the second of two
      // quick taps would hit Absent of the person who moves up. Present and Absent stay at the right.
      var mayGo = added[uid] && !saving;
      var who = '<span class="bro-name"' + (mayGo ? ' style="flex-basis:100%;"' : '') + '>' + esc(d.name || uid) + (d.rollNumber ? ' <span style="color:var(--muted); font-size:0.8rem;">#' + esc(C.rollKey(d.rollNumber)) + '</span>' : '') + badge + (isActive ? '' : ' <span class="count-pill">' + esc(C.cap(((S.statuses || {})[d.status] || {}).label || d.status)) + '</span>') + '</span>' +
        (mayGo ? '<button type="button" class="btn-text off-btn" data-uid="' + esc(uid) + '" aria-label="Take ' + esc(d.name || uid) + ' off this roll">Remove</button>' : '');
      return '<li data-uid="' + esc(uid) + '"' + (hide ? ' class="hidden"' : '') + (mayGo ? ' style="flex-wrap:wrap;"' : '') + '>' + who +
        '<span class="option-presets" style="margin:0 0 0 auto; gap:0.3rem;">' +
        '<button type="button" class="option-preset-btn good mark-btn' + (m === true ? ' selected' : '') + '" data-uid="' + esc(uid) + '" data-v="1" style="padding:0.3rem 0.7rem;">Present</button>' +
        '<button type="button" class="option-preset-btn bad mark-btn' + (m === false ? ' selected' : '') + '" data-uid="' + esc(uid) + '" data-v="0" style="padding:0.3rem 0.7rem;">Absent</button></span></li>';
    }).join('');
    $('take-list').querySelectorAll('.mark-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        var uid = this.getAttribute('data-uid'), v = this.getAttribute('data-v') === '1';
        if (marks[uid] === v) return;
        marks[uid] = v; notSavedNow(); saveDraft(); renderList();
      });
    });
    $('take-list').querySelectorAll('.off-btn').forEach(function (b) { b.addEventListener('click', function () { takeOff(this.getAttribute('data-uid')); }); });
    var ev = events[selected] || {};
    var active = activeUids().length;
    var q1 = C.quorum(active, ev.type === 'voting' ? 'membership' : 'business', S);
    $('take-count').textContent = present + ' present · ' + unmarked + ' not marked · ' + uids.length + ' on roll';
    var qEl = $('take-quorum');
    qEl.textContent = 'Quorum ' + q1 + ' (' + (ev.type === 'voting' ? 'two-thirds' : 'half') + ' of ' + active + ' active)';
    qEl.className = 'count-pill ' + (activeHere >= q1 ? 'good' : 'warn');   // of the Active brothers, as in the minutes: somebody added with another status is not one of them
  }

  /**
   * What to say when a roll was not saved. The phone keeps it under the semester this page was loaded with (draftKey), and that
   * is never offered in another semester, where an event can have the same name. So after a switch the officer has to carry the
   * marks over by hand, and is told so, with the names, before the reload. absent: their names, or '' when nobody was marked present.
   * plus: the names of those put on the roll by hand as present, or ''.
   */
  function notSaved(err, title, key, open, absent, plus) {
    var kept = false;
    try { kept = !!localStorage.getItem(key); } catch (e) {}
    if (!err.started) return (open ? '' : 'The roll of "' + title + '": ') + (err.message || 'Failed.').replace(/([^.])$/, '$1.') + (kept ? ' The roll is still on this phone.' : '');
    var now = C.termName(err.started);
    return now + ' has started, so the roll of "' + title + '" was not saved.' + (kept ? ' It stays on this phone, under ' + C.termName(term) + '.' : '') +
      ' If the event counts for ' + now + ': write down who was absent, reload this page, add the event and mark it again.' + (absent ? ' Absent: ' + absent + '.' : '') + (plus ? ' Added by hand: ' + plus + '.' : '');
  }

  function saveAttendance() {
    if (!selected || $('btn-save-att').disabled) return;
    var left = $('add-uid').value;
    if (left) {   // picked, but never added: they would be missing from the roll without a word
      notSavedNow(); $('take-more').open = true;
      setStatus('add-status', ((directory[left] || {}).name || left) + ' is picked but not on the roll yet. Press Add to the roll, or set Name back to Pick a name.', 'error');
      $('add-status').scrollIntoView({ block: 'center' });
      return;
    }
    // The answer can come after another event was opened or more was marked: clear and log only what was saved.
    var toSave = {}, id = selected, as = Object.assign({}, marks), key = draftKey(), title = (events[id] || {}).title;
    function same(m, plus) { return !!m && Object.keys(toSave).every(function (u) { return (m[u] === true) === toSave[u]; }) && (plus || []).every(function (u) { return u in toSave; }); }
    Object.keys(marks).forEach(function (uid) { toSave[uid] = marks[uid] === true; });
    var absent = Object.keys(marks).filter(function (u) { return marks[u] !== true; });
    function named(u) { return (directory[u] || {}).name || u; }
    var names = absent.map(named).sort(), plus = Object.keys(added).filter(function (u) { return marks[u] === true; }).map(named).sort().join(', ');
    if (!confirm('Save: ' + (Object.keys(marks).length - absent.length) + ' present, ' + absent.length + ' absent.\n\nAbsent: ' + (names.join(', ') || 'nobody'))) return;
    var btn = $('btn-save-att'); btn.disabled = true; noticeOf = id; setStatus('take-status', 'Saving…');
    renderList();   // without Remove: who is being saved is on the roll for good
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.saveAttendance(term, id, toSave, me); }).then(function () {
      if (selected === id) {
        // Whoever was left unmarked is stored as absent: show them so, or it would look like somebody else's change (catchUp).
        Object.keys(toSave).forEach(function (u) { if (u in marks && marks[u] === as[u]) marks[u] = toSave[u]; });
        asSaved = Object.assign({}, toSave);
        if (same(marks, Object.keys(added))) { dirty = false; setStatus('add-status', ''); }
        Object.keys(toSave).forEach(function (u) { delete added[u]; });
      }
      try { var kept = JSON.parse(localStorage.getItem(key) || 'null'); if (same(kept, (kept || {})._added)) localStorage.removeItem(key); } catch (e) {}
      if (selected === id && dirty) setStatus('take-status', 'Saved, but not what you marked since. Press Save again.', 'error');
      else setStatus('take-status', selected === id ? 'Saved.' : 'Saved "' + title + '".', 'success');
      var present = Object.keys(toSave).filter(function (u) { return toSave[u]; }).length;
      PortalOps.logChange(term, 'attendance', id, 'Recorded ' + present + ' present / ' + (Object.keys(toSave).length - present) + ' absent for "' + title + '"', me);
    }).catch(function (err) { setStatus('take-status', notSaved(err, title, key, selected === id, names.length === Object.keys(toSave).length ? '' : names.join(', ') || 'nobody', plus), 'error'); }).finally(function () { btn.disabled = false; catchUp(); renderList(); });
  }

  // Both take a moment, and another event can be opened meanwhile: only the event it was pressed for is changed, and its roll shown again.
  function lockEdit(on) { $('btn-ed-save').disabled = $('btn-ed-delete').disabled = on; }
  function saveEventEdit() {
    if (!selected || $('btn-ed-save').disabled) return;
    var id = selected, title = $('ed-title').value.trim(); if (!title) return setStatus('ed-status', 'Give it a title.', 'error');
    var patch = { title: title, date: $('ed-date').value || null, time: $('ed-time').value || null, type: $('ed-type').value, updatedBy: me.uid, updatedAt: new Date().toISOString() };
    lockEdit(true); setStatus('ed-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref('events/' + term + '/' + id).update(patch); }).then(function () {
      setStatus('ed-status', selected === id ? 'Saved.' : 'Saved "' + title + '".', 'success');
      PortalOps.logChange(term, 'event', id, 'Edited event "' + title + '" (' + patch.type + ', ' + (patch.date || 'no date') + ')', me);
      if (selected === id) select(id);
    }).catch(function (err) { setStatus('ed-status', (selected === id ? '' : '"' + title + '": ') + (err.message || 'Failed.'), 'error'); })
      .then(function () { lockEdit(false); });
  }
  function deleteEvent() {
    if (!selected || $('btn-ed-delete').disabled) return;
    var ev = events[selected] || {};
    var msg = ev.recorded ? 'Remove "' + ev.title + '" AND the attendance taken for it? Demerits from it disappear.' : 'Remove "' + ev.title + '"?';
    var nFlags = Object.keys(flags[selected] || {}).length;
    if (nFlags > 0) msg += '\n\n' + nFlags + ' excuse request' + (nFlags === 1 ? ' is' : 's are') + ' filed for this event. They and their photos stay on file.';
    if (!confirm(msg)) return;
    var updates = {}, id = selected;
    lockEdit(true); setStatus('ed-status', 'Removing…');
    PortalOps.requireSameTerm(term).then(function () {
      updates['events/' + term + '/' + id] = null;
      updates['attendance/' + term + '/' + id] = null;
      Object.keys(attendance[id] || {}).forEach(function (uid) { updates['myAttendance/' + term + '/' + uid + '/' + id] = null; });
      return PortalOps.db.ref().update(updates);
    }).then(function () {
      PortalOps.logChange(term, 'event', id, 'Removed event "' + ev.title + '"' + (ev.recorded ? ' and its attendance' : ''), me);
      setStatus('ed-status', '');
      if (selected !== id) return;
      selected = null; marks = {}; $('take-tools').classList.add('hidden'); $('take-title').textContent = 'Take attendance'; $('take-sub').textContent = 'Pick an event.';
    }).catch(function (err) { setStatus('ed-status', (selected === id ? '' : '"' + ev.title + '": ') + (err.message || 'Failed.'), 'error'); })
      .then(function () { lockEdit(false); });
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
      $('btn-add-uid').addEventListener('click', addPerson);
      $('add-uid').addEventListener('change', function () { if (says('add-status', 'error')) setStatus('add-status', ''); });   // it was about the name before
      $('btn-all-present').addEventListener('click', function () { Object.keys(marks).forEach(function (u) { marks[u] = true; }); notSavedNow(); saveDraft(); renderList(); });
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
      PortalOps.db.ref('attendance/' + term).on('value', function (s) { attendance = s.val() || {}; have.attendance = true; catchUp(); if (selected) renderList(); renderEvents(); }, PortalAuth.loadFailed);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
