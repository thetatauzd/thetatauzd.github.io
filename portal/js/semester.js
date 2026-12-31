/**
 * Semester Setup — the start-of-semester checklist in one place:
 *   0. finalize the current one once its hours are decided: no more hours can be sent, and the next semester's update window opens
 *   1. start the next semester, always the one after the current one (clean slate; carries service and PD shortfalls and
 *      unpaid balances, saves the closing term's numbers and who was a pledge; Start also applies the new term's statuses
 *      from the brothers' updates, Early Alumnus approvals and passed graduations; only an admin can start a term whose
 *      statuses change, and nobody can while they cannot be read). It charges no dues: the Treasurer does. The
 *      preview names the people; Start works everything out again and stops when it no longer matches the preview.
 *      Also: the dates of the current semester can be changed.
 *   2. schedule every event that can give or take demerits, in bulk: from the chapter's Google calendar (CalendarCore decides
 *      what is ticked), from a first and last weekly meeting, or typed. Only what is ticked is saved
 *   3. download and clear photos from closed semesters
 * Everything operational is filed under settings/currentTerm, so "resetting"
 * the chapter is just pointing that at a new term id.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, S = null, term = null, events = {}, flags = {}, drafts = [], sending = [], preview = null;   // flags: the excuse requests filed for each event; sending: the drafts Save is saving
  var haveEvents = false;   // the term's events are in: a list made before that could take the place of events with the same titles

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function types() { return C.sortByOrder(C.values(S.eventTypes)).filter(function (t) { return t.key !== 'pledge'; }); }
  function worth(typeKey) { var t = S.eventTypes[typeKey] || S.eventTypes.other; return t.unexcused + ' / ' + t.excused + (t.freePerTerm ? ' · ' + t.freePerTerm + ' free' : '') + (t.attended ? ' · ' + t.attended + ' attending' : ''); }

  /** Who may write events/ under the rules: admin, attendance, standards. */
  function canSchedule() { return PortalOps.hasPerm(me, 'attendance') || PortalOps.hasPerm(me, 'standards'); }
  /** 'One excuse request is', 'n excuse requests are'; '' without any. */
  function filed(id) { var n = Object.keys(flags[id] || {}).length; return n ? (n === 1 ? 'One excuse request is' : n + ' excuse requests are') : ''; }

  // ── Summary + existing events ──

  function read(path) { return PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); }
  var termRec = null;   // terms/{term} as read last; null until then

  function renderSummary() {
    $('sm-term').textContent = $('sm-term2').textContent = C.termName(term);
    read('terms/' + term).then(function (v) {
      var t = termRec = v && typeof v === 'object' ? v : {};
      var list = C.values(events), recorded = list.filter(function (e) { return e.recorded; }).length;
      $('sm-summary').textContent = [t.startDate ? 'From ' + fmtDate(t.startDate) + (t.endDate ? ' to ' + fmtDate(t.endDate) : ', no last day set') : 'No dates set', t.duesDueDate ? 'dues due ' + fmtDate(t.duesDueDate) : '',
        list.length + (list.length === 1 ? ' event' : ' events') + ' scheduled, attendance taken for ' + recorded].filter(Boolean).join(' · ') + '.';
      if ($('sm-dates').classList.contains('hidden')) showDates(false);   // the button, now that the days are in
    }).catch(function () {});
  }

  function renderEvents() {
    var list = C.values(events).sort(function (a, b) { return String(a.date || '9999').localeCompare(String(b.date || '9999')) || String(a.title).localeCompare(String(b.title)); });
    $('ev-count').textContent = list.length + ' events';
    $('ev-tbody').innerHTML = list.length ? list.map(function (ev) {
      var def = S.eventTypes[ev.type] || S.eventTypes.other;
      return '<tr><td><strong>' + esc(ev.title) + '</strong></td><td class="stack-meta' + (ev.date ? '' : ' stack-skip') + '">' + esc(fmtDate(ev.date)) + '</td><td class="stack-meta">' + esc(ev.time ? CalendarCore.clock(ev.time) : '') + '</td><td class="stack-meta">' + esc(def.label) + '</td><td class="stack-key">' + (ev.recorded ? 'taken' : '<span style="color:var(--muted);">not yet</span>') + '</td>' +
        '<td>' + (ev.recorded || !canSchedule() ? '' : '<button type="button" class="btn-text ev-del" data-id="' + esc(ev.key) + '">remove</button>') + '</td></tr>';
    }).join('') : '<tr><td colspan="6" class="section-empty">Nothing scheduled yet.</td></tr>';
    $('ev-tbody').querySelectorAll('.ev-del').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = this.getAttribute('data-id'), ev = events[id] || {};
        if (!confirm('Remove "' + ev.title + '" from the site?' + (filed(id) ? '\n\n' + filed(id) + ' filed for it. If the event only moves to another day, press Cancel and change its day on the Attendance page: the requests then stay with it.' : ''))) return;
        PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref('events/' + term + '/' + id).remove(); })
          .then(function () { PortalOps.logChange(term, 'event', id, 'Removed event "' + ev.title + '"', me); })
          .catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
    renderSummary();
  }

  // ── The list of events to save ──
  // A draft: { title, date, time, type, on (ticked), why (the reason it is not, or what moved), open (shown as boxes to fill in),
  // cal (events/{term}/{id}/cal) }, or with key: a move of the event that is on the site under that key.

  function draftRow(d, i) {
    var off = sending.indexOf(d) === -1 ? '' : ' disabled';   // a change to a row on its way would be lost
    var ev = d.key ? events[d.key] || {} : null, def = S.eventTypes[ev ? ev.type : d.type];
    var why = (d.why || '') + (ev && filed(d.key) ? ' ' + filed(d.key) + ' filed for it. They stay with it: tell Standards when the new day changes something.' : '');
    var tick = '<td class="d-pick"><label class="check-line"><input type="checkbox" class="d-on" aria-label="' + esc((ev ? 'Move ' : 'Save ') + (d.title || 'this event')) + '"' + (d.on ? ' checked' : '') + off + '> <span class="d-pick-text">Save this event</span></label></td>';
    var note = why ? '<span class="d-why">' + esc(why.trim()) + '</span>' : '';
    if (!d.open) {
      return '<tr data-i="' + i + '" class="d-line">' + tick + '<td class="d-name"><strong>' + esc(d.title) + '</strong>' + note + '</td><td class="d-meta">' + esc(d.date ? CalendarCore.say(d.date) : 'no date') + '</td><td class="d-meta">' + esc(d.time ? CalendarCore.clock(d.time) : 'no time') + '</td>' +
        '<td class="d-meta">' + esc(def ? def.label : '') + '</td><td class="d-worth">' + esc(ev ? '' : worth(d.type)) + '</td><td class="d-act">' + (ev ? '' : '<button type="button" class="btn-text d-edit"' + off + ' aria-label="' + esc('Edit ' + d.title) + '">edit</button>') + '</td></tr>';
    }
    // data-label and aria-label: on a phone the row stacks into a small form with each box labelled (portal.css #draft-table)
    return '<tr data-i="' + i + '">' + tick + '<td class="d-name" data-label="Title"><input class="field d-title" aria-label="Title" value="' + esc(d.title) + '"' + off + ' style="min-width:150px; margin:0;">' + note + '</td>' +
      '<td data-label="Date"><input class="field d-date" aria-label="Date" type="date" value="' + esc(d.date || '') + '"' + off + ' style="margin:0;"></td>' +
      '<td data-label="Starts"><input class="field d-time" aria-label="Starts" type="time" value="' + esc(d.time || '') + '"' + off + ' style="margin:0;"></td>' +
      '<td data-label="Type"><select class="field d-type" aria-label="Type"' + off + ' style="margin:0;">' + (d.type ? '' : '<option value="" selected>Pick a type</option>') + types().map(function (t) { return '<option value="' + esc(t.key) + '"' + (t.key === d.type ? ' selected' : '') + '>' + esc(t.label) + '</option>'; }).join('') + '</select></td>' +
      '<td class="d-worth">' + esc(d.type ? worth(d.type) : '') + '</td>' +
      '<td class="d-act"><button type="button" class="btn-text d-del"' + off + '>remove</button></td></tr>';
  }

  function renderDrafts() {
    markOthers();
    $('draft-tbody').innerHTML = drafts.length ? drafts.map(draftRow).join('') : '<tr><td colspan="7" class="section-empty">Nothing in the list. Get the events from the calendar, or add a row.</td></tr>';
    $('draft-tbody').querySelectorAll('tr[data-i]').forEach(function (tr) {
      var d = drafts[+tr.getAttribute('data-i')];
      function on(cls, type, fn) { var el = tr.querySelector(cls); if (el) el.addEventListener(type, fn); }
      on('.d-on', 'change', function () { d.on = this.checked; });
      on('.d-title', 'input', function () { d.title = this.value; });
      on('.d-date', 'change', function () { d.date = this.value; });
      on('.d-time', 'change', function () { d.time = this.value; });
      on('.d-type', 'change', function () { d.type = this.value; tr.querySelector('.d-worth').textContent = d.type ? worth(d.type) : ''; });
      on('.d-del', 'click', function () { drafts.splice(drafts.indexOf(d), 1); renderDrafts(); });
      on('.d-edit', 'click', function () { d.open = true; renderDrafts(); $('draft-tbody').querySelectorAll('tr[data-i]')[drafts.indexOf(d)].querySelector('.d-title').focus(); });
    });
  }
  /** New rows remember which events were on the site, and on which day, when they came into the list: Save sees what somebody else added or moved since. */
  function listed(rows) { var known = {}; Object.keys(events).forEach(function (k) { known[k] = events[k].date || ''; }); rows.forEach(function (d) { d.known = known; }); return rows; }
  /** Somebody else has put this one on the site since, or moved it there: the same day and title, or for a chapter any chapter of that day.
      stays: the events whose own move is left alone, so their old day does not become free. */
  function twin(d, stays) {
    var type = (d.key ? events[d.key] : d).type;
    return Object.keys(events).some(function (k) {
      var ev = events[k];
      return k !== d.key && (stays[k] || (d.known || {})[k] !== (ev.date || '')) && (ev.date || '') === (d.date || '') && (CalendarCore.sameKey(ev.title) === CalendarCore.sameKey(d.title) || (type === 'chapter' && ev.type === 'chapter'));
    });
  }
  function sortDrafts() { drafts.sort(function (a, b) { return (String(a.date || '9999') + (a.time || '')).localeCompare(String(b.date || '9999') + (b.time || '')); }); }

  /** Save, Clear and Get events, off while one of them is at work. */
  var reading = false;
  function lockList() { ['btn-draft-create', 'btn-draft-clear', 'btn-cal'].forEach(function (k) { $(k).disabled = reading || sending.length > 0; }); }

  // ── From the chapter's Google calendar ──

  function fromCalendar() {
    if (!haveEvents) return setStatus('cal-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var due = C.termDue(term, new Date()), old = drafts.slice();
    if (due) {   // or it has been, since this page was opened
      return PortalOps.requireSameTerm(term).then(function () { throw new Error(C.termName(due) + ' has not been started yet. Get its events once it is.'); })
        .catch(function (err) { setStatus('cal-status', err.message || 'The calendar could not be read.', 'error'); });
    }
    if (old.length && !confirm('This replaces the list below, with what you changed in it. Events that are saved already stay. Go on?')) return;
    reading = true; lockList(); setStatus('cal-status', 'Reading the calendar…');
    Promise.all([PortalLinks.load(), read('terms/' + term)]).then(function (r) {
      var link = PortalLinks.calendarLinks(PortalLinks.calendarUrl(r[0])), days = C.termDateDefaults(term), rec = r[1] || {};
      if (!link) throw new Error('The calendar address on the Portal Links page names no calendar. An admin can correct it there.');
      return RegentMail.readCalendar(link.id).then(function (d) {
        var entries = CalendarCore.parse(d.ics), to = rec.endDate || days.end;
        if (!entries.length) throw new Error('The calendar is empty, so nothing was changed here.');
        var p = CalendarCore.plan({ entries: entries, from: rec.startDate || days.start, to: to, events: events });
        // A row typed meanwhile stays, but not a weekly meeting filled in by hand on a day for which the calendar has the chapter.
        drafts = listed(p.rows).concat(drafts.filter(function (x) {
          return old.indexOf(x) === -1 && !(x.weekly && !x.open && p.rows.some(function (r) { return r.date === x.date && (r.key ? events[r.key] : r).type === 'chapter'; }));
        }));
        sortDrafts(); renderDrafts(); showNotes(p, to); showOthers(p.others); setStatus('draft-status', '');
        var on = p.rows.filter(function (x) { return x.on; }).length, look = p.rows.length - on, there = p.already + p.taken;
        setStatus('cal-status', C.termName(term) + ': ' + (p.rows.length ? on + ' ticked' + (look ? ', ' + look + ' to look at' : '') + '. Nothing is saved until you press Save.' : 'nothing new on the calendar.') +
          (there ? ' ' + there + (there === 1 ? ' is' : ' are') + ' on the site already.' : ''), 'success');
      });
    }).catch(function (err) { setStatus('cal-status', (err && err.message) || 'The calendar could not be read.', 'error'); }).then(function () { reading = false; lockList(); });
  }

  /** What the officer should know besides the list: what is missing, gone, or called something else. */
  function showNotes(p, to) {
    function named(x) { return '"' + x.title + '"' + (x.date ? ' (' + CalendarCore.say(x.date) + ')' : ''); }
    function list(a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]; }
    var said = [];
    if (p.none.length) said.push('Not found on the calendar: ' + list(p.none.map(function (k) { return (S.eventTypes[k] || {}).label || k; })) + '. If there is one, add a row.');
    if (p.gaps.length) said.push('No chapter in the ' + (p.gaps.length === 1 ? 'week' : 'weeks') + ' of ' + list(p.gaps.map(function (d) { return CalendarCore.say(d); })) + '.');
    p.gone.forEach(function (x) { said.push(named(x) + ' is not on the calendar any more. If it is off, remove it under "On the site".'); });
    p.extra.forEach(function (x) { said.push(named(x) + ' is on the site, but the calendar has no chapter that day.'); });
    p.names.slice(0, 5).forEach(function (x) { said.push(named(x) + ' is called ' + (x.calendar ? '"' + x.calendar + '"' : 'something else') + ' on the calendar.'); });
    if (p.names.length > 5) said.push((p.names.length - 5) + ' more have another name on the calendar.');
    p.unread.forEach(function (t) { said.push('"' + t + '" repeats in a way the site cannot read. Add its days by hand.'); });
    if (p.after.length) said.push('After the last day of the semester, ' + CalendarCore.say(to) + ', the calendar still has ' + list(p.after.map(named)) + '. Check that the last day is right.');
    $('cal-notes').innerHTML = said.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
    $('cal-notes').classList.toggle('hidden', !said.length);
  }

  var others = [];
  /** The entries that carry no demerits, each with a button in case one does. */
  function showOthers(list) {
    var box = $('cal-others');
    others = list;
    box.classList.toggle('hidden', !others.length);
    box.querySelector('summary').textContent = others.length + (others.length === 1 ? ' other entry' : ' other entries') + ' on the calendar, without demerits';
    $('cal-others-list').innerHTML = others.map(function (o, i) { return '<li>' + esc(CalendarCore.say(o.date) + ': ' + o.title) + ' <button type="button" class="btn-text cal-add-one" data-i="' + i + '" aria-label="' + esc('Add ' + o.title + ' to the list') + '">add to the list</button></li>'; }).join('');
    $('cal-others-list').querySelectorAll('.cal-add-one').forEach(function (b) {
      b.addEventListener('click', function () {
        var o = others[+this.getAttribute('data-i')];
        drafts = drafts.concat(listed([{ title: o.title, date: o.date, time: o.time, type: '', on: true, open: true, cal: o.cal }])); sortDrafts(); renderDrafts();
      });
    });
    markOthers();
  }
  /** Each button is off only while its entry is in the list or on the site. */
  function markOthers() {
    $('cal-others-list').querySelectorAll('.cal-add-one').forEach(function (b) {
      var o = others[+b.getAttribute('data-i')];
      function has(x) { return !!x.cal && x.cal.id === o.cal.id; }
      var here = drafts.some(has), there = C.values(events).some(function (e) { return has(e) || (e.date === o.date && CalendarCore.sameKey(e.title) === CalendarCore.sameKey(o.title)); });   // or typed by hand
      b.disabled = here || there; b.textContent = there ? 'on the site' : here ? 'in the list' : 'add to the list';
    });
  }

  function fillWeekly() {
    if (!haveEvents) return setStatus('draft-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var first = $('wk-first').value, last = $('wk-last').value;
    if (!first || !last) return setStatus('draft-status', 'Pick the first and last meeting dates.', 'error');
    var skip = C.dayList($('wk-skip').value);
    if (skip.bad.length) return setStatus('draft-status', 'Weeks with no meeting: "' + skip.bad.join('", "') + '" cannot be read as a date. Type it like ' + first + '. Nothing was added.', 'error');
    var every = C.weeklyDates(first, last, $('wk-day').value, []), off = every.length ? skip.days.filter(function (d) { return every.indexOf(d) === -1; }) : [];
    // The Monday of a week off, typed for a Sunday meeting, would skip nothing and nobody would notice.
    if (off.length) return setStatus('draft-status', 'Weeks with no meeting: there is no meeting on ' + off.map(function (d) { return C.fmtDate(d); }).join(' or ') + '. Type the day the meeting would be. Nothing was added.', 'error');
    var dates = every.filter(function (d) { return skip.days.indexOf(d) === -1; });
    if (!dates.length) return setStatus('draft-status', 'No dates fall on that day in that range.', 'error');
    var pattern = $('wk-title').value.trim() || 'Chapter {n}';
    var existing = C.values(events).filter(function (e) { return e.type === 'chapter'; }).length + drafts.filter(function (d) { return d.type === 'chapter'; }).length;
    var taken = {};
    C.values(events).forEach(function (e) { if (e.type === 'chapter' && e.date) taken[e.date] = true; });
    var added = 0, rows = [];
    dates.forEach(function (d) {
      if (taken[d] || drafts.some(function (x) { return x.date === d && (x.key ? events[x.key] || {} : x).type === 'chapter'; })) return;
      existing++; added++;
      rows.push({ title: pattern.replace('{n}', existing), date: d, time: $('wk-time').value || null, type: 'chapter', on: true, weekly: true });
    });
    drafts = drafts.concat(listed(rows)); sortDrafts();
    setStatus('draft-status', added ? 'Added ' + added + (added === 1 ? ' meeting' : ' meetings') + ' to the list. Look it over, then press Save.' : 'Nothing was added: those days have a chapter already, on the site or in the list.', added ? '' : 'error');
    renderDrafts();
  }

  function saveDrafts() {
    if (!haveEvents) return setStatus('draft-status', 'The events are still loading. Try again in a few seconds.', 'error');
    var named = drafts.filter(function (d) { return (d.title || '').trim(); }), picked = named.filter(function (d) { return d.on; });
    if (!picked.length) return setStatus('draft-status', named.length ? 'Nothing is ticked.' : 'The list is empty.', 'error');
    if (picked.some(function (d) { return !d.key && !d.type; })) return setStatus('draft-status', 'Pick a type for every event that is ticked.', 'error');
    var missing = picked.filter(function (d) { return !d.date; }), made = 0, moved = [], days = {}, updates = {};
    if (missing.length && !confirm(missing.length + (missing.length === 1 ? ' event has' : ' events have') + ' no date yet. Save anyway?')) return;
    function lock(list) { sending = list; lockList(); renderDrafts(); }
    function count(n) { return n + (n === 1 ? ' event' : ' events'); }
    lock(picked); setStatus('draft-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () {   // a page left open over Start
      // Now, not before the check: since the list was made a roll can have been taken, an event removed, or the same list saved by somebody else.
      var at = 'events/' + term + '/', used = {}, there = {}, stays = {}, again = true;
      C.values(events).forEach(function (e) { if (e.cal) there[e.cal.id] = true; });
      function changed(d) { return !events[d.key] || events[d.key].recorded || CalendarCore.stamp(events[d.key]) !== d.had || twin(d, stays); }
      while (again) again = picked.filter(function (d) { return d.key && !stays[d.key] && changed(d) && (stays[d.key] = true); }).length > 0;   // one that stays can be in the way of another
      picked.forEach(function (d) {
        if (d.key) {
          if (stays[d.key]) return;
          moved.push(d.title.trim() + ' to ' + (d.date || 'no date')); days[d.key] = d.date || '';
          var p = at + d.key + '/';
          updates[p + 'date'] = d.date || null; updates[p + 'time'] = d.time || null; updates[p + 'cal'] = d.cal;
          updates[p + 'updatedBy'] = me.uid; updates[p + 'updatedAt'] = new Date().toISOString();
          return;
        }
        if ((d.cal && there[d.cal.id]) || twin(d, stays)) return;
        var key = PortalOps.eventKey(d.title.trim(), function (k) { return !!events[k] || !!used[k]; }, flags);
        used[key] = true; made++; days[key] = d.date || '';
        updates[at + key] = Object.assign({ title: d.title.trim(), date: d.date || null, time: d.time || null, type: d.type, recorded: false, notes: '' }, d.cal ? { cal: d.cal } : {}, PortalOps.audit(me));
      });
      if (!made && !moved.length) throw new Error('Nothing was saved: the site has changed since this list was made. Get the events from the calendar again.');
      return PortalOps.db.ref().update(updates);
    }).then(function () {
      var n = made, skipped = picked.length - n - moved.length, did = [n ? 'Created ' + count(n) : '', moved.length ? (n ? 'moved ' : 'Moved ') + (n ? moved.length : count(moved.length)) : ''].filter(Boolean).join(', ');
      PortalOps.logChange(term, 'event', 'schedule', [n ? 'Scheduled ' + count(n) : '', moved.length ? (n ? 'moved ' : 'Moved ') + moved.join(', ').slice(0, 400) : ''].filter(Boolean).join(' and ') + ' from Semester Setup', me);
      drafts = drafts.filter(function (d) { return picked.indexOf(d) === -1; });   // what is not ticked stays, and a row typed meanwhile
      drafts.forEach(function (d) { Object.keys(days).forEach(function (k) { d.known[k] = days[k]; }); });   // two rush events of one name on one day: the second is ticked on purpose
      setStatus('cal-status', '');
      setStatus('draft-status', did + '.' + (skipped ? ' ' + skipped + ' left alone: the site has changed since the list was made.' : ''), 'success');
    }).catch(function (err) { setStatus('draft-status', err.message || 'Failed.', 'error'); }).then(function () { lock([]); });
  }

  // ── The current semester's dates ──

  /** Who may write terms/ under the rules: admin, settings, finance. */
  function canSetDates() { return PortalOps.hasPerm(me, 'settings') || PortalOps.hasPerm(me, 'finance'); }

  /** The button "Change the dates", Save and Cancel each disappear when they are pressed: the keyboard goes on from the form or the button. */
  function openDates(on) { showDates(on); $(on ? 'sd-start' : 'btn-dates').focus(); }
  /** Opens or closes the form. It opens with the stored days (termRec), so nobody saves over days they did not see. */
  function showDates(on) {
    $('sm-dates').classList.toggle('hidden', !on);
    $('btn-dates').classList.toggle('hidden', on || !termRec || !canSetDates());
    if (on) { $('sd-start').value = termRec.startDate || ''; $('sd-end').value = termRec.endDate || ''; setStatus('sd-status', ''); }
  }

  function saveDates() {
    var start = $('sd-start').value, end = $('sd-end').value, name = C.termName(term), was = termRec;
    var bad = C.termDatesProblem({ id: term, start: start, end: end });
    if (bad) return setStatus('sd-status', bad, 'error');
    if (start === was.startDate && end === was.endDate) return setStatus('sd-status', 'These are the dates it has already.');
    if (!confirm('Set ' + name + ' to ' + C.fmtDate(start) + ' to ' + C.fmtDate(end) + '?' + (start === was.startDate ? '' : '\n\nHours dated before ' + C.fmtDate(start) + ' are then refused.'))) return;
    var btn = $('btn-dates-save'), updates = {}, said = [];
    updates['terms/' + term + '/startDate'] = start; updates['terms/' + term + '/endDate'] = end;
    [['starts', start, was.startDate], ['ends', end, was.endDate]].forEach(function (d) { if (d[1] !== d[2]) said.push(d[0] + ' ' + C.fmtDate(d[1]) + ' (was ' + (d[2] ? C.fmtDate(d[2]) : 'not set') + ')'); });
    btn.disabled = true; setStatus('sd-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref().update(updates); }).then(function () {
      PortalOps.logChange(term, 'term', term, 'Changed the dates of ' + name + ': ' + said.join(', '), me);
      termRec.startDate = start; termRec.endDate = end;
      openDates(false); renderSummary(); setStatus('sd-status', 'Saved.', 'success');
    }).catch(function (err) { setStatus('sd-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  // ── New term ──

  var WHY = { update: 'Their update', graduated: 'Graduation passed', 'early alumnus': 'Early Alumnus approved' };
  var nextId = null;     // the semester Start opens: always the one right after the current one, never typed
  var busy = false;      // Preview, Start or a save is on its way
  var leftOut = {};      // uid -> true: the tick is off under "Carry demerits in". Kept when the preview is made again.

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
    return Promise.all(paths.map(function (p) { return read(p).then(function (v) { return v || {}; }); }))
      .then(function (r) { return { updates: r[0], profiles: r[1], earlyAlum: r[2], marks: r[3], history: r[4] }; });
  }

  /**
   * Everything the numbers depend on, read in one go. Preview and Start both read it here and work it out in figures, so
   * they cannot differ in how. S: Chapter Settings as they are now, not as this page found them; facts: null when the new
   * term's statuses cannot be read; users: null when they cannot be read (only an admin needs them).
   */
  function readAll(old, id) {
    return Promise.all([
      PortalOps.loadSettings(true), PortalOps.loadTermFacts(old), read('terms'), read('settings/currentTerm'),
      loadStatusFacts(id).catch(function () { return null; }),
      isAdmin() ? read('users').catch(function () { return null; }) : null
    ]).then(function (r) {
      var all = r[1], terms = r[2] || {}, conflict = C.startConflict({ id: id, old: old, terms: terms, currentTerm: r[3] });
      if (conflict) throw new Error(conflict);
      all.termRecord = terms[old] && typeof terms[old] === 'object' ? terms[old] : {};
      all.settings = PortalOps.termSettings(r[0], old, all.termRecord);
      return { S: r[0], all: all, facts: r[4], users: r[5] };
    });
  }

  /**
   * Works out who changes status and who carries what (statuses null when they cannot be read). Roll-overs go by the
   * status now AND in the new term, never for an approved Early Alumnus. Stops when a record behind a total cannot be
   * read (requireReadable).
   */
  function figures(x, old, id) {
    var all = x.all, TS = all.settings, f = x.facts;
    PortalOps.requireReadable(all);
    // PD hours reach the roll-over only when falling short costs demerits (Chapter settings): then they must be readable.
    if (C.pdApplies(TS, old) && Number(TS.policy.pd.perHourShort) > 0) PortalOps.requireReadable(all, ['pdHours']);
    x.statuses = f ? C.startStatusChanges(all.directory, f.updates, f.profiles, f.earlyAlum, f.marks, f.history, id) : null;
    x.carry = C.startRollovers({ old: old, asOf: C.ymd(new Date()), directory: all.directory, changes: x.statuses, earlyAlum: f ? f.earlyAlum : null,
      factsOf: function (uid) { return PortalOps.factsFor(old, uid, all); }, settings: TS, history: f ? f.history : null, start: all.termRecord.startDate || C.termStartDay(old) });
    return x;
  }

  /**
   * Only an admin may write users (the rules), so a non-admin cannot start a term whose statuses change: they would stay
   * as they were, and a graduation would be listed nowhere afterwards.
   */
  function heldText(id) { return 'Only an admin can change statuses, so only an admin can start ' + C.termName(id) + '. Ask the Regent, the Vice-Regent or the Standards Chair to start it.'; }
  /**
   * The new term's statuses cannot be read: Start is held for everyone, admin included. A Start without them would
   * apply no graduation (statusesToApply never lists one, so it would be listed nowhere afterwards). The cause in plain
   * words: a non-admin without the members capability is refused those reads by the rules; otherwise the rules are not
   * published yet, or the read failed.
   */
  function blindText(id) {
    var cause = !isAdmin() && !PortalOps.hasPerm(me, 'members')
      ? 'Your account does not have Member records access (only an admin can give it), or the database rules for brother updates are not published yet.'
      : 'The database rules for brother updates may not be published yet, or the read failed.';
    return 'The ' + C.termName(id) + ' status changes cannot be read, so Start is held: without them it cannot tell who graduates, goes on Co-op or comes back. ' + cause + ' Press Preview again once that is fixed.';
  }
  function staleText(id) { return 'What Start changes in ' + C.termName(id) + ' is different now from the preview, so nothing was started. Press Preview again.'; }
  /** True when two status change lists say the same: the same brothers, from, to, why and since, in order. */
  function sameChanges(a, b) {
    function sig(list) { return JSON.stringify((list || []).map(function (c) { return [c.uid, c.from, c.to, c.why, c.since || null]; })); }
    return !!a && !!b && sig(a) === sig(b);
  }
  /** True when two roll-over lists hold the same people with the same points. */
  function sameCarry(a, b) {
    function sig(rows) { return JSON.stringify(rows.map(function (r) { return [r.uid, r.points]; }).sort(function (x, y) { return x[0] < y[0] ? -1 : 1; })); }
    return sig(a) === sig(b);
  }
  /** The chapter's numbers (Chapter Settings) as text, to compare. Kept as text from Preview on: C.values adds a key to what S holds. */
  function numbersOf(s) { return JSON.stringify([s.policy, s.eventTypes, s.statuses]); }

  /**
   * Adds more { path: value } writes to Start's one update. Firebase refuses a whole update that holds a path and its
   * child, so a path already there, or one above or below another, throws and nothing is written.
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

  /** 'Chapter 14 (Dec 6), Chapter 15 (Dec 13) and 3 more' */
  function eventNames(list) {
    var names = list.slice(0, 5).map(function (e) { return esc(e.title) + ' (' + esc(fmtDate(e.date)) + ')'; }), more = list.length - names.length;
    return names.join(', ') + (more ? ' and ' + more + ' more' : '');
  }

  /**
   * The new semester's update window, when nobody was asked or nobody has answered; '' otherwise. windows: updateWindows,
   * or undefined when they cannot be read (the card above says so then); sent: how many have answered.
   */
  function windowOpenItem(windows, id, sent) {
    if (windows === undefined) return '';
    var w = (windows || {})[id], state = w ? C.windowState(w, Date.now()) : '', name = esc(C.termName(id));
    if (!w) return 'the ' + name + ' update window was never opened, so nobody was asked about co-op, going abroad or graduating: open it in the Brother updates card above. After Start it is too late';
    if (state === 'not open yet') return 'the ' + name + ' update window opens on ' + esc(fmtDate(w.opensAt)) + ', so nobody has been asked yet';
    return sent ? '' : 'nobody has answered the ' + name + ' update';
  }

  /** "Still open in Fall 2026", each count linked to the page that settles it. Zero counts are left out. */
  function openItemsHtml(o) {
    var parts = [], old = esc(C.termName(term));
    if (o.noRoll.length) parts.push('<a href="attendance">' + (o.noRoll.length === 1 ? '1 event has' : o.noRoll.length + ' events have') + ' no saved roll</a> (Attendance): ' + eventNames(o.noRoll) + '. After Start the roll can never be saved. Remove an event that did not take place');
    if (o.pendingExcuses) parts.push('<a href="standards-board">' + o.pendingExcuses + (o.pendingExcuses === 1 ? ' excuse' : ' excuses') + ' waiting</a> (Demerits)');
    if (o.pendingService) parts.push('<a href="service">' + o.pendingService + (o.pendingService === 1 ? ' service entry' : ' service entries') + ' waiting</a> (Review service hours)');
    if (o.pendingPd) parts.push('<a href="pd-hours">' + o.pendingPd + (o.pendingPd === 1 ? ' PD entry' : ' PD entries') + ' waiting</a> (Review PD hours)');
    if (o.notFinal) parts.push('it is not finalized, so brothers can still send hours for it: see the card Finalize above');
    if (o.window) parts.push(o.window);
    if (o.unpaidPeople) parts.push('<a href="treasurer">' + brothers(o.unpaidPeople) + (o.unpaidPeople === 1 ? ' owes ' : ' owe ') + esc(C.money(o.unpaidAmount)) + '</a> (Treasurer)');
    if (o.creditPeople) parts.push('<a href="treasurer">' + brothers(o.creditPeople) + (o.creditPeople === 1 ? ' has a credit of ' : ' have a credit of ') + esc(C.money(o.creditAmount)) + '</a> (Treasurer): refund it, or reverse the payment and record it again on what they owe');
    if (o.minutesDrafts) parts.push('<a href="minutes-edit">' + o.minutesDrafts + (o.minutesDrafts === 1 ? ' draft' : ' drafts') + ' of chapter minutes</a> (Write minutes): after Start it is too late to publish');
    if (o.minutesDrafts === null) parts.push('ask the Scribe whether every chapter\'s minutes are published (you cannot see the drafts)');
    return '<div id="nt-open" style="margin-bottom:0.75rem;">' + (parts.length
      ? '<strong>Still open in ' + old + '.</strong> Settle this first if you can, then press Preview again.<ul style="margin:0.25rem 0 0; padding-left:1.25rem;">' + parts.map(function (p) { return '<li>' + C.cap(p) + '.</li>'; }).join('') + '</ul>'
      : 'Nothing is still open in ' + old + '.') + '</div>';
  }

  // ── The people in the preview ──

  function groupHead(text, n) { return '<h3 class="form-step">' + esc(text) + ' <span class="count-pill">' + n + '</span></h3>'; }
  function hint(html) { return '<p class="step-hint">' + html + '</p>'; }
  function namesOf(uids, dir) { return '<p style="margin:0;">' + uids.map(function (uid) { return esc(dir[uid].name || 'Unknown account'); }).join(', ') + '</p>'; }

  /** The brothers who pledged in the closing semester (they start at 0) and the pledges who stay pledges. */
  function newPeopleHtml(who, dir, old) {
    var name = C.termName(old);
    return (who.zero.length ? '<div id="nt-zero">' + groupHead('Start at 0: pledged ' + name, who.zero.length) + namesOf(who.zero, dir) + '</div>' : '') +
      (who.pledges.length ? '<div id="nt-pledges">' + groupHead('Still pledges', who.pledges.length) + namesOf(who.pledges, dir) +
        hint('Initiated already? Make them Active on <a href="admin">User Management</a> first, then press Preview again. Initiated later? Make them Active then and choose "initiated late". Do not charge them PNM dues again.') + '</div>' : '');
  }

  /** Whoever is still Co-op or Abroad after Start and sent no update: Start goes by the updates, so it cannot know that they are back. */
  function awayHtml(uids, dir) {
    return !uids.length ? '' : '<div id="nt-away">' + groupHead('Still Co-op or Abroad: no update sent', uids.length) + namesOf(uids, dir) +
      hint('Start leaves them as they are. Is somebody back? Fill in their update on <a href="/portal/brother-updates">Brother updates</a> (the update window has to be open), then press Preview again.') + '</div>';
  }

  /** 'Co-op until Dec 20', 'Abroad Sep 10 to Nov 2' (OpsCore.awaySpells). */
  function awayText(list) {
    return list.map(function (a) { return statusLabel(a.status) + (a.from ? ' ' + fmtDate(a.from) + ' to ' : ' until ') + fmtDate(a.to); }).join(', ');
  }

  /**
   * Everyone who carries demerits in, each with a tick that is on. An admin can also say that someone nobody marked pledged this
   * semester; not of someone marked with another one (initiated late, he was a regular brother in this one): that is changed on
   * User Management, which knows both semesters.
   */
  function carryHtml(rows, old, dir) {
    if (!rows.length) return '';
    function marked(uid) { return (dir[uid] || {}).pledgedIn || ''; }
    var name = C.termName(old), waiting = rows.some(function (r) { return r.waiting > 0 || r.pdWaiting > 0; });
    return '<div id="nt-carriers">' + groupHead('Carry demerits in', rows.length) +
      hint('They fell short of what ' + esc(name) + ' asks for. Take the tick off and that person carries nothing.' + (waiting ? ' First come those with hours still waiting: approve or deny them, then press Preview again.' : '')) +
      '<ul class="stack-list">' + rows.map(function (r) {
        var uid = esc(r.uid), who = esc(r.name || 'Unknown account');
        var meta = [r.hours + ' h' + (r.waiting ? ', ' + r.waiting + ' h waiting' : '')];
        if (r.kinds) meta.push(r.internal + ' internal, ' + r.external + ' external');
        if (r.events !== null) meta.push(r.events === 1 ? '1 event' : r.events + ' events');
        if (r.pd !== null) meta.push(r.pd + ' h PD' + (r.pdWaiting ? ', ' + r.pdWaiting + ' h waiting' : ''));
        return '<li class="stack-row"><div class="stack-row-head"><label class="check-line stack-row-title"><input type="checkbox" class="nt-tick" data-uid="' + uid + '"' + (leftOut[r.uid] ? '' : ' checked') + ' style="width:20px; height:20px; margin:0; flex:0 0 auto;"> <span>' + who + '</span></label>' +
          '<span class="stack-row-key">+' + r.points + '</span></div>' +
          '<div class="stack-row-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>' +
          (r.away.length ? '<p class="stack-row-note">' + esc(awayText(r.away)) + '. They may not have owed these hours: you decide.</p>' : '') +
          (r.approved ? '<p class="stack-row-note">Their sign-up was approved ' + esc(fmtDate(r.approved)) + ', so they could not send hours here before: you decide.</p>' : '') +
          (marked(r.uid) ? '<p class="stack-row-note">Marked as pledged in ' + esc(C.termName(marked(r.uid))) + '.</p>' : '') +
          (isAdmin() && !marked(r.uid) ? '<button type="button" class="btn-text nt-pledged" data-uid="' + uid + '" aria-label="Pledged ' + esc(name) + ': start at 0, ' + who + '">Pledged ' + esc(name) + ': start at 0</button>' : '') + '</li>';
      }).join('') + '</ul></div>';
  }

  /** Whoever becomes Alumni at Start and could still open officer pages afterwards. Nothing is taken away automatically. */
  function alumniHtml(list, dir) {
    if (!list.length) return '';
    return '<div id="nt-alumni">' + groupHead('Alumni who still have access', list.length) +
      hint('They keep it after Start until an admin takes it away on <a href="admin">User Management</a>.') +
      '<ul class="stack-list">' + list.map(function (a) {
        var held = a.positions.map(function (p) { return (S.positions[p] && S.positions[p].label) || p; }).concat(a.admin ? ['Admin'] : []);
        return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(dir[a.uid].name || 'Unknown account') + '</span></div>' +
          '<p class="stack-row-note">' + esc(held.join(', ')) + '</p></li>';
      }).join('') + '</ul></div>';
  }

  /**
   * The preview's status changes for the new term id (OpsCore.startStatusChanges), each with the name, the new status,
   * the status now and why. list null: they cannot be read, so Start is held for everyone (blindText). An admin's Start
   * changes them; for anyone else the line says only an admin can start (heldText). An update that makes somebody Alumni
   * before the graduation term on their profile (OpsCore.alumniBeforeGrad; profiles: memberProfiles) gets a warning chip
   * and a note. With a graduation listed, how to keep that status: fill in the update while the id window is open
   * (windowOpen), else open that window on this page first and then fill it in, or set them back after Start (no page
   * edits a graduation term while no window is open).
   */
  function statusesHtml(list, dir, id, profiles, windowOpen) {
    var t = esc(C.termName(id)), open = '<p id="nt-st-line" style="margin:1rem 0 0.4rem;">';
    if (!list) return open + esc(blindText(id)) + '</p>';
    if (!list.length) return open + 'No status changes at the start of ' + t + '.</p>';
    var n = list.length, grads = list.some(function (c) { return c.why === 'graduated'; });
    var lead = '<strong>' + n + '</strong> ' + (n === 1 ? 'status changes' : 'statuses change') + ' at the start of ' + t + ', from the brothers\' updates, Early Alumnus approvals and graduations. ' +
      (isAdmin() ? (n === 1 ? 'Start changes it and logs it in their status history.' : 'Start changes them and logs each in the status history.') : esc(heldText(id))) +
      // A passed graduation is applied whatever the status history says (the spec); only an own answer keeps the status,
      // and an officer can fill it in only while the window is open.
      (!grads ? '' : windowOpen
        ? ' A graduation comes from the graduation term on their profile: to keep the status, fill in their update on the <a href="/portal/brother-updates">Brother updates</a> page before Start.'
        : ' A graduation comes from the graduation term on their profile. The ' + t + ' update window is not open, so nobody can fill in an update for them yet. To keep the status, open the ' + t + ' update window on this page first (the Brother updates card above), then fill in their update with the new graduation term on the Brother updates page before Start, or set them back on User Management after Start.');
    return open + lead + '</p><ul class="stack-list" id="nt-st-list">' + list.map(function (c) {
      var d = dir[c.uid] || {}, grad = C.alumniBeforeGrad(c, (profiles || {})[c.uid], id);
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(d.name || 'Unknown account') + '</span>' +
        '<span class="stack-row-key"><span class="chip chip--' + (grad ? 'warn' : 'info') + '">' + esc(statusLabel(c.to)) + '</span></span></div>' +
        '<div class="stack-row-meta"><span>Now ' + esc(statusLabel(c.from)) + '</span><span>' + esc(WHY[c.why] || c.why) + (c.since ? ' ' + esc(fmtDate(new Date(c.since))) : '') + '</span></div>' +
        (grad ? '<p class="stack-row-note">Their profile says they graduate in ' + esc(C.termName(grad)) + '. Leaving before graduation is an Early Alumnus vote with its fee: check with them before Start.</p>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  /** Nothing else on this card can be pressed while Preview, Start or a save works. */
  function lock(on) {
    busy = on;
    ['btn-preview-term', 'btn-start-term'].forEach(function (k) { $(k).disabled = on; });
    $('nt-preview').querySelectorAll('.nt-pledged').forEach(function (b) { b.disabled = on; });
    lockTicks();
  }
  function lockTicks() { $('nt-preview').querySelectorAll('.nt-tick').forEach(function (b) { b.disabled = busy || !$('nt-rollover').checked; }); }

  /** What is wrong with the two days in the form, or null. A date typed halfway is '' to the page, so it is asked for here. */
  function datesProblem() {
    if (!nextId) return 'There is no next semester to start.';
    var half = ['nt-start', 'nt-end'].filter(function (k) { return $(k).validity && $(k).validity.badInput; })[0];
    if (half) return { 'nt-start': 'Starts', 'nt-end': 'Ends' }[half] + ' is not a whole date.';
    return C.termDatesProblem({ id: nextId, start: $('nt-start').value, end: $('nt-end').value });
  }

  function previewTerm() {
    if (busy) return;
    // A refused Preview must not leave an earlier preview, or a working Start button, on screen.
    preview = null; $('nt-preview').innerHTML = ''; $('btn-start-term').classList.add('hidden');
    var id = nextId, bad = datesProblem();
    if (bad) return setStatus('nt-status', bad, 'error');
    lock(true); setStatus('nt-status', 'Computing…');
    Promise.all([
      readAll(term, id),
      // The windows choose the graduation hint and a line in the list of what is open: undefined when they cannot be read.
      read('updateWindows').catch(function () { return undefined; }),
      // Minutes still in draft, for those who may read them (attendance): a line in the list, nothing depends on it.
      read('minutesDrafts/' + term).then(function (v) { return Object.keys(v || {}).length; }, function () { return null; })
    ]).then(function (got) {
      var x = figures(got[0], term, id), all = x.all, dir = all.directory, facts = x.facts, windows = got[1];
      S = x.S;
      // Held: the statuses cannot be read (everyone), or they change and only an admin may write users (heldText).
      var heldWhy = !x.statuses ? blindText(id) : (!isAdmin() && x.statuses.length > 0 ? heldText(id) : null);
      var open = C.openItems({ ledger: all.ledger, excuseFlags: all.excuseFlags, service: all.service, pdHours: all.pdHours, events: all.events }, all.settings, { asOf: C.ymd(new Date()) });
      open.minutesDrafts = got[2];
      open.notFinal = !all.termRecord.finalizedAt;
      open.window = facts ? windowOpenItem(windows, id, C.updateCounts(dir, facts.updates).sent) : '';
      var who = C.startPeople(dir, x.statuses, x.users, term, facts ? facts.updates : null);
      preview = { id: id, carry: x.carry, statuses: x.statuses, numbers: numbersOf(x.S), open: open, held: !!heldWhy, heldWhy: heldWhy };
      $('nt-preview').innerHTML = openItemsHtml(open) +
        '<span id="nt-lead"></span><span id="nt-carryline"></span>' +
        newPeopleHtml(who, dir, term) + carryHtml(x.carry, term, dir) +
        statusesHtml(x.statuses, dir, id, facts ? facts.profiles : null, C.openUpdateTerm(windows, Date.now()) === id) +
        awayHtml(who.away, dir) + alumniHtml(who.alumni, dir);
      $('nt-preview').querySelectorAll('.nt-tick').forEach(function (b) {
        b.addEventListener('change', function () { if (this.checked) delete leftOut[this.getAttribute('data-uid')]; else leftOut[this.getAttribute('data-uid')] = true; renderPreviewLine(); });
      });
      $('nt-preview').querySelectorAll('.nt-pledged').forEach(function (b) { b.addEventListener('click', function () { startAtZero(this.getAttribute('data-uid')); }); });
      renderPreviewLine();
      if (!heldWhy) $('btn-start-term').classList.remove('hidden');
      setStatus('nt-status', '');
    }).catch(function (err) { setStatus('nt-status', err.message || 'Failed.', 'error'); }).then(function () { lock(false); });
  }

  /** "Pledged Fall 2026: start at 0": saves Pledged in for the closing semester, then makes the preview again. Admins only (users/ in the rules). */
  function startAtZero(uid) {
    var row = preview && preview.carry.filter(function (r) { return r.uid === uid; })[0], old = term;
    if (busy || !row) return;
    if (!confirm('Did ' + row.name + ' pledge in ' + C.termName(old) + '?\n\nThey then start ' + C.termName(preview.id) + ' at 0 demerits, and ' + C.termName(old) + ' asks them for the pledge hours. This is saved now.')) return;
    lock(true); setStatus('nt-status', 'Saving…');
    PortalOps.requireSameTerm(old).then(function () { return PortalOps.saveUser(uid, { pledgedIn: old }, me); })
      .then(function () { lock(false); previewTerm(); }, function (err) { lock(false); setStatus('nt-status', err.message || 'Failed.', 'error'); });
  }

  /** The people of the preview who really carry demerits in: the box is ticked, and so is their own tick. */
  function carriers(P) { return $('nt-rollover').checked ? P.carry.filter(function (r) { return !leftOut[r.uid]; }) : []; }
  function pointsOf(rows) { return Math.round(rows.reduce(function (t, r) { return t + r.points; }, 0) * 100) / 100; }

  /** The preview's sentences that follow the boxes; run again whenever a box or a tick changes. */
  function renderPreviewLine() {
    if (!preview || !$('nt-lead')) return;
    var id = esc(C.termName(preview.id)), all = preview.carry.length, rows = carriers(preview), n = rows.length, left = all - n, points = pointsOf(rows);
    var what = preview.carry.some(function (c) { return c.pd !== null; }) ? 'service and PD shortfall' : 'service shortfall';
    lockTicks();
    $('nt-lead').innerHTML = !$('nt-rollover').checked
      ? '<strong>The roll-over box is not ticked: nobody carries demerits into ' + id + '.</strong>' + (all ? ' ' + brothers(all) + ' fell short.' : '')
      : (n
        ? '<strong>' + n + '</strong> ' + (n === 1 ? 'brother' : 'brothers') + ' would carry ' + what + ' demerits into ' + id + ' (' + points + (points === 1 ? ' point' : ' points') + ' total).'
        : 'No brother would carry ' + what + ' demerits into ' + id + '.') +
        (left ? ' <strong>' + left + '</strong> ' + (left === 1 ? 'is left out and carries nothing.' : 'are left out and carry nothing.') : '');
    // What "Carry unpaid balances" does to the brothers who owe (unticked, or no finance: the balances stay behind).
    var owe = preview.open.unpaidPeople, old = esc(C.termName(term));
    $('nt-carryline').innerHTML = !owe ? '' : ' ' + brothers(owe) + (owe === 1 ? ' owes ' : ' owe ') + esc(C.money(preview.open.unpaidAmount)) + ' in ' + old + '; ' +
      ($('nt-carry').checked
        ? (owe === 1 ? 'ticked, the balance moves to ' + id + ' as one charge.' : 'ticked, their balances move to ' + id + ' as one charge each.')
        : (owe === 1 ? 'the balance will stay in ' + old + '.' : 'their balances will stay in ' + old + '.'));
  }

  /** The Start confirm's warning when balances are owed and will not be carried; '' otherwise. */
  function notCarriedWarning(P, carryOn) {
    var owe = P.open.unpaidPeople, amount = C.money(P.open.unpaidAmount), old = C.termName(term), id = C.termName(P.id);
    if (carryOn || !owe) return '';
    return '\n\n' + (owe === 1
      ? '1 brother still owes ' + amount + ' in ' + old + '. That balance will not be carried into ' + id + ', and the Treasurer page will not show it.'
      : owe + ' brothers still owe ' + amount + ' in ' + old + '. They will not be carried into ' + id + ', and the Treasurer page will not show them.');
  }

  /** The question before Start: that it cannot be undone, and what it does with the boxes and ticks as they are now. o: what startTerm read from the form. */
  function startQuestion(P, o) {
    var id = C.termName(P.id), n = o.rows.length, left = P.carry.length - n;
    return 'Close ' + C.termName(term) + ' and start ' + id + '? This cannot be undone.\n\n' +
      id + ' runs from ' + C.fmtDate(o.start) + ' to ' + C.fmtDate(o.end) + '.\n' +
      (o.rollOn
        ? (n ? brothers(n) + (n === 1 ? ' carries ' : ' carry ') + 'demerits in, everyone else starts at 0.' : 'Everyone starts at 0 demerits.') +
          (left ? ' You left out ' + (left === 1 ? '1 person, who carries nothing.' : left + ' people, who carry nothing.') : '')
        : 'The roll-over box is not ticked: nobody carries demerits in, everyone starts at 0.') + '\n' +
      'No dues are charged: the Treasurer does that on the Treasurer page.' +
      (P.statuses.length ? '\n' + statusCount(P.statuses.length) + (P.statuses.length === 1 ? ' changes' : ' change') + ' as the preview lists.' : '') +
      (o.carryOn && P.open.unpaidPeople ? '\nUnpaid balances move over from ' + C.termName(term) + '.' : '') + notCarriedWarning(P, o.carryOn);
  }

  /**
   * Start the semester: ONE multi-path update. Besides closing the old term and opening the new one, the new term's
   * statuses (OpsCore.startStatusChanges) and the roll-overs:
   *  - everything is read and worked out again now (readAll, figures), the button locked meanwhile. When the statuses,
   *    the people or points of the roll-overs, or the chapter's numbers differ from the preview, Start stops with nothing
   *    written and asks for a new Preview: it never changes what the officer was not shown, and never uses an old number.
   *    What it writes is what it has just worked out;
   *  - an admin's Start writes, for each change, PortalOps.userWrites (users, directory, a statusHistory row, built on
   *    the record read now) and updateMarks/{id}/{uid} appliedAt, appliedBy (auth.uid), appliedByName, appliedStatus,
   *    so the Brother updates page does not offer it again; it stops when no admin would be left (OpsCore.adminsAfter);
   *  - anyone else cannot start while statuses change (heldText); with none, that Start writes no status;
   *  - roll-overs go by the status now and the new one (OpsCore.startCarryUids: both count as active, never an approved
   *    Early Alumnus). Somebody whose tick is off gets no roll-over;
   *  - no dues are charged: Charge dues on the Treasurer page does that, and sets the term's duesDueDate. The new term's
   *    ledger gets only the carried balances, and an earlyalum_* entry already in it is left alone;
   *  - a preview that could not read the statuses holds Start for everyone (blindText), admin included; a read that fails
   *    now stops Start.
   */
  function startTerm() {
    if (!preview || busy) return;
    var P = preview, id = P.id, old = term, name = C.termName(id);
    if (P.held || !P.statuses) return setStatus('nt-status', P.heldWhy || blindText(id), 'error');
    var bad = datesProblem();   // the days can have been changed since the preview
    if (bad) return setStatus('nt-status', bad, 'error');
    // The form as it is now: nothing below reads it again.
    var o = { start: $('nt-start').value, end: $('nt-end').value, rollOn: $('nt-rollover').checked, carryOn: $('nt-carry').checked, rows: carriers(P) };
    var goes = {};
    o.rows.forEach(function (r) { goes[r.uid] = true; });
    if (!confirm(startQuestion(P, o))) return;
    lock(true); setStatus('nt-status', 'Starting ' + name + '…');
    var updates = {}, now = new Date().toISOString(), today = C.ymd(new Date()), carried = 0, applied = 0, rolled = 0;
    readAll(old, id).then(function (x) {
      if (!x.facts) throw new Error('The ' + name + ' status changes could not be read again, so nothing was started. Try again.');
      figures(x, old, id);
      if (!sameChanges(x.statuses, P.statuses) || numbersOf(x.S) !== P.numbers || (o.rollOn && !sameCarry(x.carry, P.carry))) throw new Error(staleText(id));
      var dir = x.all.directory, mine = isAdmin() ? x.statuses : [], users = x.users || {};   // only an admin may write users (the rules)
      if (mine.length && !x.users) throw new Error('The accounts could not be read, so nothing was started. Try again.');
      updates['terms/' + old + '/status'] = 'closed'; updates['terms/' + old + '/closedAt'] = now;
      updates['terms/' + id] = { label: name, startDate: o.start, endDate: o.end, status: 'active', createdBy: me.uid, createdAt: now };
      updates['settings/currentTerm'] = id;
      x.carry.forEach(function (c) {
        if (!goes[c.uid]) return;
        updates['rollover/' + id + '/' + c.uid] = { points: c.points, from: old, note: c.note, createdBy: me.uid, createdAt: now };
        rolled++;
      });
      // The closing term's numbers, its pledges and the carried balances: OpsCore.closingWrites (tested in ops-tests).
      var closing = C.closingWrites({ old: old, id: id, fromLabel: C.termLabel(x.all.termRecord, old), today: today, now: now,
        me: { uid: me.uid, name: me.name || '' }, settings: x.all.settings, directory: dir, ledger: x.all.ledger, carry: o.carryOn });
      Object.keys(closing).forEach(function (p) { updates[p] = closing[p]; if (/\/balance_/.test(p)) carried++; });
      // Each status change on the record as stored now, with the mark that it was applied (leaf paths, so an
      // officer's earlier marks stay).
      var next = {};
      mine.forEach(function (c) {
        var rec = users[c.uid];
        if (!rec || typeof rec !== 'object') throw new Error('The account of ' + ((dir[c.uid] || {}).name || 'a brother') + ' cannot be found, so nothing was started. Reload the page.');
        var mark = {}, m = 'updateMarks/' + id + '/' + c.uid + '/';
        mark[m + 'appliedAt'] = now; mark[m + 'appliedBy'] = me.uid; mark[m + 'appliedByName'] = myName(); mark[m + 'appliedStatus'] = c.to;
        addWrites(updates, PortalOps.userWrites(c.uid, rec, { status: c.to, statusEffective: o.start }, me, x.S));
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
    }).then(function () {
      var left = o.rollOn ? P.carry.length - rolled : 0;
      PortalOps.logChange(id, 'rollover', old, 'Started ' + name + ' from ' + C.termName(old) + ': ' + (o.rollOn ? rolled + (rolled === 1 ? ' roll-over' : ' roll-overs') + (left ? ', ' + left + ' left out' : '') : 'nobody carried demerits in (box not ticked)') +
        (o.carryOn ? ', ' + carried + (carried === 1 ? ' balance' : ' balances') + ' carried' : '') + (applied ? ', ' + statusCount(applied) + ' changed' : ''), me);
      setStatus('nt-status', 'Started ' + name + '.' + (applied ? ' ' + statusCount(applied) + ' changed.' : '') + ' Now put its events on the site.', 'success');
      haveEvents = false;   // until the reload this page still holds the old term: nothing may be added to it
      setTimeout(function () { window.location.reload(); }, 900);   // the buttons stay locked until then
    }).catch(function (err) { setStatus('nt-status', err.message || 'Failed.', 'error'); lock(false); });
  }

  // ── Finalize the semester ──

  /** Shows what finalizing waits for, or that it is done; resolves with OpsCore.finalizeState. Everything is read now. */
  function loadFinalize() {
    return Promise.all([read('terms/' + term), read('service/' + term), read('pdHours/' + term)]).then(function (r) {
      var rec = r[0] || {}, st = C.finalizeState(rec, r[1], r[2], new Date()), name = C.termName(term), done = st.state === 'done';
      function waits(n, what, page) { return '<li>' + what + ': ' + (n ? '<a href="' + page + '">' + n + ' waiting</a>' : 'none waiting') + '</li>'; }
      $('fz-list').innerHTML = done
        ? '<li>Finalized on ' + esc(C.fmtDate(new Date(rec.finalizedAt))) + (rec.finalizedByName ? ' by ' + esc(rec.finalizedByName) : '') + '. Nobody can send hours for ' + esc(name) + ' any more.</li>'
        : waits(st.service, 'Service hours', 'service') + waits(st.pd, 'PD hours', 'pd-hours') +
          (st.state === 'early' ? '<li>' + esc(name) + ' ends on ' + esc(C.fmtDate(rec.endDate)) + '. It can be finalized from ' + esc(C.fmtDate(st.from)) + ' on.</li>' : '');
      $('btn-finalize').classList.toggle('hidden', done); $('btn-unfinalize').classList.toggle('hidden', !done);
      $('btn-finalize').disabled = st.state !== 'ready';
      return st;
    });
  }

  /** One update: the mark on the semester, and the next semester's update window unless it is open already. */
  function finalize() {
    var name = C.termName(term), next = C.termName(buTerm), btn = $('btn-finalize'), now = new Date().toISOString(), marks = {};
    if (btn.disabled) return;
    if (!confirm('Finalize ' + name + '?\n\nNobody can send service or PD hours for it any more, and brothers are asked for their ' + next + ' update the next time they sign in.')) return;
    btn.disabled = true; setStatus('fz-status', 'Saving…');
    marks['terms/' + term + '/finalizedAt'] = now; marks['terms/' + term + '/finalizedBy'] = me.uid; marks['terms/' + term + '/finalizedByName'] = myName();
    PortalOps.requireSameTerm(term).then(loadFinalize).then(function (st) {
      if (st.state === 'done') throw new Error(name + ' has been finalized already.');
      if (st.state !== 'ready') throw new Error('New hours came in just now. Decide them first.');
      btn.disabled = true;
      return read('updateWindows');
    }).then(function (all) {
      var w = (all || {})[buTerm];
      return w && C.windowState(w, Date.now()) === 'open now' ? PortalOps.db.ref().update(marks) : PortalMembers.openWindow(buTerm, localToday(), { uid: me.uid, name: me.name || '' }, marks);
    }).then(function () {
      PortalOps.logChange(term, 'term', term, 'Finalized ' + name + ': no more hours, and the ' + next + ' update window is open', me);
      setStatus('fz-status', name + ' is finalized. The ' + next + ' updates are open.', 'success');
      renderWindow();
      return loadFinalize();
    }).catch(function (err) {
      setStatus('fz-status', (err && err.message) || 'Could not finalize the semester.', 'error');
      return loadFinalize().catch(function () { btn.disabled = false; });   // the button follows what is stored now
    });
  }

  /** Takes the mark off again. The update window stays open: brothers may have answered already. */
  function unfinalize() {
    var name = C.termName(term), btn = $('btn-unfinalize'), gone = {};
    if (!confirm('Let brothers send hours for ' + name + ' again?\n\nThe updates stay open. Finalize ' + name + ' again once the hours are decided.')) return;
    ['finalizedAt', 'finalizedBy', 'finalizedByName'].forEach(function (k) { gone['terms/' + term + '/' + k] = null; });
    btn.disabled = true; setStatus('fz-status', 'Saving…');
    PortalOps.requireSameTerm(term).then(function () { return PortalOps.db.ref().update(gone); }).then(function () {
      PortalOps.logChange(term, 'term', term, 'Opened ' + name + ' for hours again after it had been finalized', me);
      setStatus('fz-status', 'Brothers can send hours for ' + name + ' again.', 'success');
      return loadFinalize();
    }).catch(function (err) { setStatus('fz-status', (err && err.message) || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  function initFinalize() {
    if (!PortalOps.hasPerm(me, 'settings') || !C.nextTerm(term)) return;
    $('fz-term').textContent = C.termName(term); $('fz-next').textContent = C.termName(C.nextTerm(term));
    $('btn-finalize').addEventListener('click', finalize);
    $('btn-unfinalize').addEventListener('click', unfinalize);
    $('card-finalize').classList.remove('hidden');
    loadFinalize().catch(function () { $('fz-list').innerHTML = '<li>The hours could not be read. Reload the page.</li>'; });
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
    // From a page left open over Start this would be the window of the semester that is running now.
    PortalOps.requireSameTerm(term).then(function () { return PortalMembers.openWindow(buTerm, day, { uid: me.uid, name: me.name || '' }); }).then(function () {
      PortalOps.logChange(term, 'updates', buTerm, (was ? 'Moved the ' + name + ' update window from ' + was + ' to ' : 'Opened the ' + name + ' update window on ') + day, me);
      setStatus('bu-status', 'The ' + name + ' window is set to open on ' + fmtDate(day) + '.', 'success');
      renderWindow();   // its read turns the button back on, with the window just written
    }).catch(function (err) {
      setStatus('bu-status', (err && err.message) || 'Could not open the window.', 'error');
      btn.disabled = !!windowsUnread || !buTerm;
    });
  }

  function initUpdates() {
    if (!PortalOps.hasPerm(me, 'settings')) return;   // hasPerm is true for an admin
    buTerm = C.nextTerm(term);
    $('bu-term').textContent = C.termName(buTerm);
    $('bu-cur').textContent = C.termName(term);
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
        return '<div class="req-card"><div class="req-head"><strong>' + esc(C.termName(t)) + '</strong>' + (t === term ? ' <span class="count-pill warn">current semester</span>' : '') + '</div>' +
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
    btn.disabled = true; setStatus('ph-status', 'Collecting photos for ' + C.termName(t) + '… this can take a minute.');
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
            zip.file(pair[0] + '/' + who + '/' + (p.createdAt ? C.ymd(new Date(p.createdAt)) : '') + '_' + id + '.jpg', p.data.split(',')[1], { base64: true }); n++;
          });
        });
      });
      if (!n) { setStatus('ph-status', 'No photos in ' + C.termName(t) + '.' + noPd, noPd ? 'error' : ''); return null; }
      return zip.generateAsync({ type: 'blob' }).then(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'theta-tau-photos-' + t + '.zip'; a.click();
        setStatus('ph-status', 'Downloaded ' + n + ' photos from ' + C.termName(t) + '.' + noPd, noPd ? 'error' : 'success');
      });
    }).catch(function (err) { setStatus('ph-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  function clearTerm(t) {
    if (!confirm('Delete every excuse, service and PD photo from ' + C.termName(t) + '? The requests themselves stay; only the pictures go. Download the zip first if you want a copy.')) return;
    var updates = {}; updates['proof/excuse/' + t] = null; updates['proof/service/' + t] = null; updates['proof/pd/' + t] = null;
    PortalOps.db.ref().update(updates).then(function () {
      PortalOps.logChange(term, 'photos', t, 'Cleared stored photos from ' + C.termName(t), me);
      setStatus('ph-status', 'Cleared ' + C.termName(t) + '.', 'success'); renderPhotos();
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
      else {
        nextId = C.nextTerm(term);
        var days = C.termDateDefaults(nextId), late = C.termDue(term, new Date());
        $('nt-next').textContent = nextId ? C.termName(nextId) + ' (' + nextId + ')' : 'No next semester';
        $('nt-start').value = days.start; $('nt-end').value = days.end;
        if (late) { $('sm-due').textContent = C.termName(late) + ' has not been started yet. Until it is, everything counts for ' + C.termName(term) + '.'; $('sm-due').classList.remove('hidden'); }
      }
      if (!PortalOps.hasPerm(me, 'finance')) {   // the ledger rules need finance: without it, the whole Start update would fail
        $('nt-carry').checked = false; $('nt-carry').disabled = true;
        $('nt-old-term').textContent = C.termName(term);
        $('nt-finance-hint').classList.remove('hidden');
      }
      $('wk-time').value = (S.policy.attendance.defaultEventTime || '19:00');
      var first = C.termStartDay(term);
      if (first) $('wk-skip').setAttribute('placeholder', 'e.g. ' + first.replace('-01-01', '-03-14').replace('-08-01', '-11-29'));
      $('btn-wk-fill').addEventListener('click', fillWeekly);
      $('btn-dates').addEventListener('click', function () { openDates(true); });
      $('btn-dates-cancel').addEventListener('click', function () { openDates(false); setStatus('sd-status', ''); });
      $('btn-dates-save').addEventListener('click', saveDates);
      $('btn-draft-add').addEventListener('click', function () { drafts = drafts.concat(listed([{ title: '', date: '', time: S.policy.attendance.defaultEventTime || '19:00', type: 'rush', on: true, open: true }])); renderDrafts(); });
      $('btn-draft-clear').addEventListener('click', function () { drafts = []; renderDrafts(); setStatus('draft-status', ''); setStatus('cal-status', ''); $('cal-notes').classList.add('hidden'); $('cal-others').classList.add('hidden'); });
      $('btn-draft-create').addEventListener('click', saveDrafts);
      $('btn-cal').addEventListener('click', fromCalendar);
      $('cal-term').textContent = C.termName(term);
      $('sched-tools').classList.toggle('hidden', !canSchedule()); $('sched-no').classList.toggle('hidden', canSchedule());
      $('btn-preview-term').addEventListener('click', previewTerm);
      ['nt-rollover', 'nt-carry'].forEach(function (k) { $(k).addEventListener('change', renderPreviewLine); });
      $('btn-start-term').addEventListener('click', startTerm);
      renderDrafts(); renderPhotos(); initUpdates(); initFinalize();
      PortalOps.db.ref('excuseFlags/' + term).on('value', function (s) { flags = s.val() || {}; }, function () {});
      PortalOps.db.ref('events/' + term).on('value', function (snap) { events = snap.val() || {}; haveEvents = true; renderEvents(); markOthers(); }, PortalAuth.loadFailed);
      $('page-status').classList.add('hidden'); $('page-body').classList.remove('hidden');
    }).catch(function (err) { $('page-status').textContent = (err && err.message) || 'Could not load.'; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
