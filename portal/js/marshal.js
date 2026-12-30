/**
 * The Pledge dashboard (marshal.html), for the Marshal, the Pledge Aunt, the Pledge Uncle and Standards. Everybody sees the same.
 *   Class        each pledge's numbers (PledgeCore, as on the pledge's own Home) and readiness (OpsCore.pledgeReadiness); a row opens to
 *                each week that was sent, the exams, initiated and de-pledge
 *   Weekly form  a week: open or closed, who has sent it, what they wrote, and the events on its list
 *   Meetings     the roll
 *   Set up       js/marshal-setup.js, loaded before this file
 * What both files use is global.PledgeDash.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, P = global.PledgeCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, S = null, term = null;
  var classes = {}, pledges = {}, directory = {}, service = {}, before = {}, beforeRead = null;
  var classId = null, meetingId = null, weekKey = null, marks = {}, opened = {}, found = [];
  var byHand = false;   // true when somebody picked the meeting, 'saved' right after its roll was saved
  var pledgeAtt = {}, forms = {}, answers = {}, dues = {};   // of the class that is shown
  var typed = {}, attOf = null;   // typed: marks not saved yet, kept when the page is drawn again; attOf: the class pledgeAtt was read for
  var failed = null, NOT_LOADED = 'This class could not be loaded, so nothing can be saved for it. Reload the page.';
  var TABS = ['class', 'form', 'roll', 'setup'];

  function $(id) { return document.getElementById(id); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function said(err) { return /permission/i.test(String((err && (err.code || err.message)) || '')) ? 'The database refused this, so nothing was saved. Reload the page and try again.' : (err && err.message) || 'It was not saved. Try again.'; }
  function name(uid) { var d = directory[uid]; return d ? d.name : uid; }
  function byName(a, b) { return String(name(a)).localeCompare(String(name(b))); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function today() { return C.ymd(new Date()); }
  function read(path) { return PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); }
  function may() { return PortalAuth.hasPerm(me, 'pledges'); }

  // ── Reading ──

  function reload() {
    // The term comes from the settings, so they are read first: a date alone says S27 from January 1, before the term is started.
    var settings = PortalOps.loadSettings();
    return Promise.all([
      settings, PortalOps.loadDirectory(), read('pledgeClasses'), read('pledges'),
      settings.then(function () { return read('service/' + PortalOps.currentTerm()); }).catch(function () { return {}; }),
      settings.then(readBefore)
    ]).then(function (r) {
      term = PortalOps.currentTerm(); S = PortalOps.termSettings(r[0], term); directory = r[1]; classes = r[2] || {}; pledges = r[3] || {}; service = r[4] || {}; before = r[5];
      if (!classId || !classes[classId]) classId = P.newestClass(classes);
      var asked = classId;
      if (!asked) return renderAll();
      return Promise.all([read('pledgeAttendance/' + asked), read('pledgeForms/' + asked), read('pledgeWeeks/' + asked), readDues(asked)]).then(function (x) {
        if (asked !== classId) return;   // another class was picked meanwhile: its own reload draws the page, never with these marks
        if (attOf !== asked) setStatus('ma-status', '');   // what was said while it was loading
        pledgeAtt = x[0] || {}; forms = x[1] || {}; answers = x[2] || {}; dues = x[3]; attOf = asked; renderAll();
      });
    });
  }

  /** Last semester's hours, read once: a pledge who is initiated after Start did his then (OpsCore.pledgeEntries). */
  function readBefore() {
    var last = C.prevTerm(PortalOps.currentTerm());
    if (!beforeRead) beforeRead = last ? read('service/' + last).then(function (v) { return v || {}; }).catch(function () { beforeRead = null; return {}; }) : Promise.resolve({});
    return beforeRead;
  }

  /**
   * uid -> PledgeCore.dues. One read for each person, only while they are a pledge: that is all a holder of pledges may read. The dues are kept
   * with the semester of the class. Nobody who cannot be read stops the page: they get a dash.
   */
  function readDues(id) {
    var at = (classes[id] || {}).termId || term, out = {}, ss = S;
    return Promise.all(classMembers(id).filter(function (u) { return (directory[u] || {}).status === 'pnm'; }).map(function (u) {
      return read('ledger/' + at + '/' + u).then(function (l) { out[u] = P.dues(C.ledgerSummary(l || {}, ss), ss); }, function () {});
    })).then(function () { return out; });
  }

  function classMembers(id) { var at = id || classId; return Object.keys(pledges).filter(function (u) { return pledges[u].classId === at && !pledges[u].depledgedAt; }).sort(byName); }
  function meetings() { return P.roll(classes[classId]); }
  function totalsOf(uid) { return P.totals({ cls: classes[classId], forms: forms, answers: answers[uid], directory: directory, settings: S, today: today() }); }

  function renderClassSelect() {
    var ids = Object.keys(classes).sort(function (a, b) { return String(classes[b].startDate || '').localeCompare(String(classes[a].startDate || '')) || a.localeCompare(b); });
    $('pc-select').innerHTML = ids.length ? ids.map(function (id) { return '<option value="' + esc(id) + '"' + (id === classId ? ' selected' : '') + '>' + esc(classes[id].label || id) + '</option>'; }).join('') : '<option value="">No pledge class yet</option>';
    $('pc-select').value = classId || '';
  }

  // ── Class ──

  function renderClass() {
    var members = classMembers(), p = S.policy, ready = 0, mts = meetings(), asks = C.serviceSummary({}, S, { pnm: true, term: term });
    $('rd-rules').textContent = 'Ready means ' + asks.hoursRequired + ' service hours' + (C.serviceKindsAsked(asks) ? ' (' + C.serviceKindsAsked(asks) + ')' : '') + (asks.eventsRequired ? ' at ' + asks.eventsRequired + ' different events' : '') + ', ' + p.pledge.minWeeks + ' weeks' + (p.pledge.nationalExam ? ', the national exam' : '') + (p.pledge.chapterExam ? ', the chapter exam' : '') +
      '. Initiation needs ' + p.pledge.initiationPct + '% favorable with at least ' + Math.round(p.pledge.initiationMinActiveFraction * 100) + '% of active brothers voting.';
    $('rd-tbody').innerHTML = members.length ? members.map(function (uid) {
      var pl = pledges[uid] || {}, t = totalsOf(uid), d = dues[uid], open = !!opened[uid], id = 'pl-' + esc(uid);
      var r = C.pledgeReadiness(pl, C.pledgeEntries(pl, before[uid], service[uid]), S, { term: term }), mine = {};
      if (r.ready) ready++;
      mts.forEach(function (m) { var x = (pledgeAtt[m.key] || {})[uid]; if (x) mine[m.key] = x; });
      var met = P.meetings(classes[classId], mine);
      function sub(text) { return text ? '<span class="pl-ev">' + esc(text) + '</span>' : ''; }
      function val(key, unit) { var c = r.checks.filter(function (x) { return x.key === key; })[0]; return c ? c.value + unit : ''; }
      function chk(key) { var c = r.checks.filter(function (x) { return x.key === key; })[0]; return c ? pill(c.value || (c.ok ? '✓' : '·'), c.ok ? 'good' : 'warn') : ''; }
      function of(x) { return x.need ? pill(x.have + '/' + x.need, x.have >= x.need ? 'good' : '') : String(x.have); }
      return '<tr class="pl-row"><td><strong>' + esc(name(uid)) + '</strong>' + (pl.initiatedAt ? ' ' + pill('initiated', 'good') : '') + (t.diet ? '<span class="pl-food">Food: ' + esc(t.diet) + '</span>' : '') + '</td>' +
        '<td class="stack-meta" data-label="Brothers">' + of(t.brothers) + '</td><td class="stack-meta" data-label="Exec">' + of(t.exec) + '</td><td class="stack-meta" data-label="Alumni">' + of(t.alumni) + '</td><td class="stack-meta" data-label="Events">' + t.events.have + '</td>' +
        '<td class="stack-meta" data-label="Hours"><span>' + chk('hours') + sub(val('internal', ' internal')) + sub(val('events', ' events')) + '</span></td><td class="stack-meta" data-label="Meetings">' + '<span>' + met.have + '/' + met.of + sub(met.text) + '</span></td>' +
        '<td class="stack-meta" data-label="Paid">' + (d && d.charged ? pill(C.money(d.paid) + '/' + C.money(d.amount), d.paid >= d.amount ? 'good' : d.late ? 'bad' : '') : '—') + '</td><td class="stack-key">' + (r.ready ? pill('Ready', 'good') : pill('Not yet', 'warn')) + '</td>' +
        '<td><button type="button" class="btn-text pl-open" data-uid="' + esc(uid) + '" aria-expanded="' + open + '" aria-controls="' + id + '">' + (open ? 'Close' : 'Open') + '</button></td></tr>' +
        '<tr class="pl-more' + (open ? '' : ' hidden') + '" id="' + id + '"><td colspan="10">' + moreHtml(uid, pl, t, chk('weeks')) + '</td></tr>';
    }).join('') : '<tr><td colspan="10" class="section-empty">Nobody is in this class yet. Let them in under Set up.</td></tr>';
    $('rd-count').textContent = members.length ? ready + ' of ' + members.length + ' ready' : '';
    each('#rd-tbody .pl-open', function (b) { b.addEventListener('click', function () { var u = this.getAttribute('data-uid'); if (opened[u]) delete opened[u]; else opened[u] = true; renderClass(); }); });
    each('#rd-tbody .exam', function (cb) { cb.addEventListener('change', function () { saveExam(this.getAttribute('data-uid'), this.getAttribute('data-e'), this.checked); }); });
    each('#rd-tbody .act', function (b) { b.addEventListener('click', function () { mark(this.getAttribute('data-uid'), this.getAttribute('data-a')); }); });
  }

  /** The opened row: exams, who of exec is left, every week, and the two last steps. */
  function moreHtml(uid, pl, t, weeksPill) {
    function exam(e, label) { return '<label class="check-line"><input type="checkbox" class="exam" data-uid="' + esc(uid) + '" data-e="' + e + '"' + (pl[e] && pl[e].passed ? ' checked' : '') + (may() ? '' : ' disabled') + '> <span>' + label + '</span></label>'; }
    function line(label, v) { return v ? '<p><strong>' + label + '</strong> ' + esc(v) + '</p>' : ''; }
    var past = t.weeks.filter(function (w) { return w.sent !== null || w.state !== 'later'; }).reverse();
    return '<div class="pl-detail"><div class="pl-steps">' + exam('nationalExam', 'National exam passed') + exam('chapterExam', 'Chapter exam passed') + '<p>Weeks pledging ' + weeksPill + '</p></div>' +
      (t.exec.left.length ? line('Exec not met yet:', t.exec.left.map(name).join(', ')) : '') +
      '<ul class="stack-list">' + (past.map(function (w) {
        return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(P.span(w)) + '</span><span class="stack-row-key">' + (w.sent === null ? pill('Not sent', 'warn') : esc('Sent ' + P.say(w.sent))) + '</span></div>' +
          line('Brothers:', w.chats.map(name).sort().join(', ')) + line('Alumni:', w.alumni.join(', ')) + line('Events:', w.events.join(', ')) + line('Wrote:', w.note) + '</li>';
      }).join('') || '<li class="section-empty">No weekly form yet.</li>') + '</ul>' +
      (may() ? '<div class="pl-last"><button type="button" class="btn secondary btn-small act" data-a="' + (pl.initiatedAt ? 'undo' : 'initiate') + '" data-uid="' + esc(uid) + '">' + (pl.initiatedAt ? 'Undo initiated' : 'Initiated') + '</button> <button type="button" class="btn secondary btn-small act" data-a="depledge" data-uid="' + esc(uid) + '">De-pledge</button></div>' : '') + '</div>';
  }

  function saveExam(uid, e, passed) {
    setStatus('rd-status', 'Saving…');
    PortalOps.db.ref('pledges/' + uid + '/' + e).set(passed ? { passed: true, date: today(), enteredBy: me.uid } : null).then(function () { setStatus('rd-status', 'Saved.', 'success'); return reload().catch(function () {}); }, function (err) { setStatus('rd-status', said(err), 'error'); renderClass(); });
  }
  function mark(uid, a) {
    if (!confirm(a === 'initiate' ? 'Mark ' + name(uid) + ' as initiated? An admin then makes them Active on User management.' : a === 'undo' ? 'Take back that ' + name(uid) + ' was initiated? Their status on User management stays as it is.' : 'Mark ' + name(uid) + ' as de-pledged? They leave the class, and you can let them in again under Set up.')) return;
    var upd = { updatedBy: me.uid, updatedAt: new Date().toISOString() }; upd[a === 'depledge' ? 'depledgedAt' : 'initiatedAt'] = a === 'undo' ? null : today();
    setStatus('rd-status', 'Saving…');
    PortalOps.db.ref('pledges/' + uid).update(upd).then(function () { setStatus('rd-status', 'Saved.', 'success'); return reload().catch(function () {}); }, function (err) { setStatus('rd-status', said(err), 'error'); });
  }

  // ── Weekly form ──

  function weekNow() { return P.weeks(classes[classId]).filter(function (w) { return w.key === weekKey; })[0] || null; }

  function renderForm() {
    var all = P.weeks(classes[classId]), begun = all.filter(function (w) { return w.from <= today(); }), members = classMembers();
    if (!weekNow()) weekKey = (begun[begun.length - 1] || all[0] || {}).key || null;
    var w = weekNow(), f = forms[weekKey] || {}, state = w && P.state(w, forms[weekKey], today());
    $('pf-week').innerHTML = all.map(function (x) { var s = P.state(x, forms[x.key], today()); return '<option value="' + x.key + '"' + (x.key === weekKey ? ' selected' : '') + '>' + esc(P.span(x)) + (s === 'open' ? '' : s === 'closed' ? ', closed' : ', not open yet') + '</option>'; }).join('') || '<option value="">No weeks yet</option>';
    $('pf-week').value = weekKey || '';
    $('pf-state').innerHTML = !w ? 'The weeks come from the dates of the class. Fill them in under Set up.' : state === 'later' ? 'Opens by itself on ' + esc(P.say(w.from)) + '.' : state === 'open' ? pill('Open', 'good') + ' It stays open until you close it.' : pill('Closed', 'bad') + ' Nobody can send it.';
    $('btn-pf-toggle').textContent = state === 'closed' ? 'Open again' : 'Close';
    $('btn-pf-toggle').classList.toggle('hidden', !may() || !w || state === 'later');
    var sent = members.filter(function (u) { return (answers[u] || {})[weekKey]; }), not = members.filter(function (u) { return sent.indexOf(u) === -1; });
    $('pf-sent').textContent = !w || state === 'later' || !members.length ? '' : sent.length + ' of ' + members.length + ' sent.' + (not.length ? ' Not yet: ' + not.map(name).join(', ') + '.' : '');
    $('pf-notes').innerHTML = sent.filter(function (u) { return String(answers[u][weekKey].note || '').trim(); }).map(function (u) { return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(name(u)) + '</span></div><p class="stack-row-note">' + esc(answers[u][weekKey].note) + '</p></li>'; }).join('');
    var list = f.events || {}, keys = Object.keys(list).sort(function (a, b) { return String(list[a].date).localeCompare(String(list[b].date)) || String(list[a].title).localeCompare(String(list[b].title)); });
    $('pf-events').innerHTML = keys.map(function (k) {
      var n = sent.filter(function (u) { return (answers[u][weekKey].events || {})[k]; }).length;
      return '<li><span class="bro-name">' + esc(list[k].title) + ' <span class="pl-sub">' + esc(P.say(list[k].date)) + (sent.length ? ', ' + n + ' went' : '') + '</span></span>' + (may() ? '<button type="button" class="btn-text pf-drop" data-k="' + esc(k) + '">Remove</button>' : '') + '</li>';
    }).join('') || '<li class="section-empty">No events on the list. The pledges can still type them in.</li>';
    each('#pf-events .pf-drop', function (b) { b.addEventListener('click', function () { dropEvent(this.getAttribute('data-k')); }); });
    if (w && $('pf-date').getAttribute('data-week') !== weekKey) { $('pf-date').value = ''; $('pf-date').setAttribute('data-week', weekKey); }
    ['btn-pf-add', 'btn-pf-cal'].forEach(function (id) { $(id).classList.toggle('hidden', !may()); });
  }

  /** Writes under pledgeForms/{class}, then reads the class again. where: the status line. */
  function saveForm(writes, where, done, btn) {
    var updates = {}, at = 'pledgeForms/' + classId + '/', now = new Date().toISOString();
    Object.keys(writes).forEach(function (p) { updates[at + p] = writes[p]; updates[at + p.split('/')[0] + '/updatedBy'] = me.uid; updates[at + p.split('/')[0] + '/updatedAt'] = now; });
    if (btn) btn.disabled = true;
    setStatus(where, 'Saving…');
    return PortalOps.db.ref().update(updates).then(function () { setStatus(where, done, 'success'); return reload().then(function () { return true; }, function () { return true; }); }, function (err) { setStatus(where, said(err), 'error'); return false; })
      .then(function (ok) { if (btn) btn.disabled = false; return ok; });
  }
  function toggleForm() {
    var w = weekNow(), closed = P.state(w, forms[weekKey], today()) === 'closed', o = {};
    o[weekKey + '/closed'] = closed ? null : true;
    saveForm(o, 'pf-status', closed ? 'Open again.' : 'Closed.', $('btn-pf-toggle'));
  }
  function addEvent() {
    var title = $('pf-title').value.trim(), date = $('pf-date').value, w = P.weeks(classes[classId]).filter(function (x) { return x.from <= date && date <= x.to; })[0], o = {};
    if (!title || !P.isDay(date)) return setStatus('pf-cal-status', 'Type the event and its day.', 'error');
    if (!w) return setStatus('pf-cal-status', 'That day is in none of the weeks of this class.', 'error');
    o[w.key + '/events/' + date + '_' + (C.nameKey(title) || 'event')] = { title: title, date: date };
    saveForm(o, 'pf-cal-status', 'Added' + (w.key === weekKey ? '.' : ' to ' + P.span(w) + '.'), $('btn-pf-add')).then(function (ok) { if (ok) $('pf-title').value = ''; });
  }
  function dropEvent(k) {
    var n = classMembers().filter(function (u) { return (((answers[u] || {})[weekKey] || {}).events || {})[k]; }).length, o = {};
    if (n && !confirm(n + (n === 1 ? ' pledge has' : ' pledges have') + ' ticked it. Without it on the list it does not count for them. Remove it?')) return;
    o[weekKey + '/events/' + k] = null;
    saveForm(o, 'pf-cal-status', 'Removed.');
  }

  function readCalendar() {
    var btn = $('btn-pf-cal'), at = classId;
    btn.disabled = true; setStatus('pf-cal-status', 'Reading the calendar…'); $('pf-cal').classList.add('hidden');
    PortalLinks.load().then(function (cfg) {
      var link = PortalLinks.calendarLinks(PortalLinks.calendarUrl(cfg));
      if (!link) throw new Error('The calendar address on the Portal links page names no calendar. An admin can correct it there.');
      return RegentMail.readCalendar(link.id);
    }).then(function (r) {
      if (at !== classId) return setStatus('pf-cal-status', '');
      found = P.fromCalendar({ entries: CalendarCore.parse(r.ics), cls: classes[classId], forms: forms });
      var wk = '';
      $('pf-cal-list').innerHTML = found.map(function (e, i) {
        var head = e.week === wk ? '' : '<li class="pf-cal-week">' + esc(P.span(P.weeks(classes[classId]).filter(function (w) { return w.key === e.week; })[0])) + '</li>'; wk = e.week;
        return head + '<li><label><input type="checkbox" class="pf-cal-cb" value="' + i + '"' + (e.on ? ' checked' : '') + '><span class="pick-main"><span>' + esc(e.title) + '</span><span class="pick-sub">' + esc(P.say(e.date)) + '</span></span></label></li>';
      }).join('');
      $('pf-cal').classList.toggle('hidden', !found.length);
      setStatus('pf-cal-status', found.length ? found.length + ' found for the whole class. Untick what is not for pledges, then save.' : 'Nothing new on the calendar.', found.length ? '' : 'success');
    }).catch(function (err) { setStatus('pf-cal-status', (err && err.message) || 'The calendar could not be read.', 'error'); }).then(function () { btn.disabled = false; });
  }
  function saveCalendar() {
    var o = {}, n = 0;
    each('#pf-cal-list .pf-cal-cb', function (c) { if (!c.checked) return; var e = found[Number(c.value)]; o[e.week + '/events/' + e.key] = { title: e.title, date: e.date }; n++; });
    if (!n) return setStatus('pf-cal-status', 'Nothing is ticked.', 'error');
    saveForm(o, 'pf-cal-status', n + (n === 1 ? ' event' : ' events') + ' added.', $('btn-pf-cal-save')).then(function (ok) { if (ok) { $('pf-cal').classList.add('hidden'); found = []; } });
  }

  // ── Meetings ──

  /** Today's, else the last one that has been, else the first. */
  function meetingNow(mts) {
    var been = mts.filter(function (m) { return m.date && m.date <= today(); });
    return (been[been.length - 1] || mts[0] || {}).key || null;
  }
  function renderMeetings() {
    var mts = meetings();
    $('ma-meeting').innerHTML = mts.length ? mts.map(function (m) { return '<option value="' + esc(m.key) + '"' + (m.key === meetingId ? ' selected' : '') + '>' + esc(m.title) + (m.date ? ' · ' + fmtDate(m.date) : '') + (pledgeAtt[m.key] ? ' ✓' : '') + '</option>'; }).join('') : '<option value="">No meetings defined</option>';
    // The day was removed: its marks are not those of another one. One that nobody picked follows the dates, as long as no mark is waiting.
    if (!mts.some(function (m) { return m.key === meetingId; })) { typed = {}; byHand = false; }
    var next = meetingNow(mts);
    if (!byHand && !Object.keys(typed).length && meetingId !== next) { if (meetingId) setStatus('ma-status', ''); meetingId = next; }
    $('ma-meeting').value = meetingId || '';
    var existing = (pledgeAtt[meetingId] || {});
    marks = {}; classMembers().forEach(function (u) { marks[u] = u in typed ? typed[u] : P.mark(existing[u]) || 'absent'; });
    renderMarks();
  }

  /** The people of the picked meeting with what is marked now, saved or not. */
  function renderMarks() {
    $('btn-ma-save').classList.toggle('hidden', !may());   // Standards reads the roll, the rules let only pledges write it
    $('ma-list').innerHTML = Object.keys(marks).sort(byName).map(function (u) {
      return '<li><span class="bro-name">' + esc(name(u)) + '</span>' + (may() ? '<span class="pl-marks" role="group" aria-label="' + esc(name(u)) + '">' : '') + P.MARKS.map(function (m) {
        var on = marks[u] === m[0];
        return !may() ? (on ? pill(m[1], m[2]) : '') : '<button type="button" class="option-preset-btn ' + m[2] + ' mk' + (on ? ' selected' : '') + '" aria-pressed="' + on + '" data-uid="' + esc(u) + '" data-v="' + m[0] + '">' + m[1] + '</button>';
      }).join('') + (may() ? '</span>' : '') + '</li>';
    }).join('') || '<li class="section-empty">Nobody is in this class yet.</li>';
    each('#ma-list .mk', function (b) { b.addEventListener('click', function () { var u = this.getAttribute('data-uid'); marks[u] = typed[u] = this.getAttribute('data-v'); renderMarks(); }); });
  }
  function saveMeeting() {
    // Before a class is loaded everybody in it would be saved as Unexcused.
    if (attOf !== classId) return setStatus('ma-status', failed === classId ? NOT_LOADED : 'This class is still loading. Try again in a moment.', 'error');
    var btn = $('btn-ma-save'), at = classId, meeting = meetingId, sent = Object.assign({}, marks), tapped = Object.assign({}, typed), path = 'pledgeAttendance/' + at + '/' + meeting;
    if (!meeting || btn.disabled) return;
    btn.disabled = true; setStatus('ma-status', 'Saving…');
    // Two people can take the roll on two phones: only what was tapped on this one is written, and Unexcused for whoever has no mark at all.
    read(path).then(function (there) {
      var updates = {}, now = new Date().toISOString();
      Object.keys(sent).forEach(function (u) {
        if (!(u in tapped) && there && there[u]) { sent[u] = P.mark(there[u]) || 'absent'; return; }
        updates[path + '/' + u] = Object.assign(P.markOf(sent[u]), { markedBy: me.uid, markedAt: now });
      });
      return Object.keys(updates).length ? PortalOps.db.ref().update(updates) : null;
    }).then(function () {
      // Without a signal this can come much later: what was marked, or picked, in the meantime stays. What was sent is what is stored now.
      if (attOf === at) { pledgeAtt[meeting] = Object.assign({}, pledgeAtt[meeting]); Object.keys(sent).forEach(function (u) { pledgeAtt[meeting][u] = P.markOf(sent[u]); }); }
      if (classId === at && meetingId === meeting) Object.keys(sent).forEach(function (u) { if (typed[u] === sent[u]) delete typed[u]; });
      if (classId === at && meetingId === meeting) byHand = 'saved';   // it stays on the page until somebody comes back to it
      setStatus('ma-status', 'Saved.', 'success');
      reload().catch(function () {});   // saved all the same: the page goes on with what it has
    }, function (err) { setStatus('ma-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  // ── The page ──

  function renderAll() { renderClassSelect(); renderClass(); renderForm(); renderMeetings(); if (global.PledgeSetup) global.PledgeSetup.render(); }

  function pickClass(id) {
    var picked = classId = id || null; meetingId = null; byHand = false; weekKey = null; typed = {}; opened = {}; failed = null; setStatus('ma-status', ''); $('pf-cal').classList.add('hidden');
    return reload().catch(function () { if (picked === classId) { failed = picked; setStatus('ma-status', NOT_LOADED, 'error'); } });
  }

  function selectTab(id, focus) {
    TABS.forEach(function (t) {
      var on = t === id, tab = $('tab-' + t);
      tab.classList.toggle('selected', on); tab.setAttribute('aria-selected', on ? 'true' : 'false'); tab.setAttribute('tabindex', on ? '0' : '-1');
      $('panel-' + t).classList.toggle('hidden', !on);
      if (on && focus) tab.focus();
    });
    if (id === 'setup') global.PledgeSetup.loadWaiting();   // people sign up while the page is open
    if (id === 'roll') backToRoll();
  }
  /** Meetings is opened, or the page is looked at again: it can have been open since the last meeting. */
  function backToRoll() {
    if (attOf !== classId || document.visibilityState === 'hidden' || $('btn-ma-save').disabled) return;
    if (byHand === 'saved') byHand = false;
    renderMeetings();
  }

  global.PledgeDash = {
    $: $, each: each, setStatus: setStatus, said: said, read: read, reload: reload, pickClass: pickClass, selectTab: selectTab, today: today, may: may, name: name,
    get: function () { return { me: me, S: S, term: term, classes: classes, classId: classId, pledges: pledges, directory: directory, marks: attOf === classId ? pledgeAtt : null, typing: Object.keys(typed).length > 0 }; }
  };

  function init() {
    PortalAuth.requirePerm(['pledges', 'standards']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      TABS.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { selectTab(t); }); });
      $('pl-tabs').addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        var at = TABS.filter(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; })[0], i = TABS.indexOf(at) + (e.key === 'ArrowRight' ? 1 : -1);
        selectTab(TABS[(i + TABS.length) % TABS.length], true); e.preventDefault();
      });
      $('pc-select').addEventListener('change', function () { if (global.PledgeSetup.leave()) pickClass(this.value); else this.value = classId || ''; });
      $('ma-meeting').addEventListener('change', function () { meetingId = this.value; byHand = true; typed = {}; renderMeetings(); });
      $('btn-ma-save').addEventListener('click', saveMeeting);
      $('pf-week').addEventListener('change', function () { weekKey = this.value; setStatus('pf-status', ''); renderForm(); });
      $('btn-pf-toggle').addEventListener('click', toggleForm);
      $('btn-pf-add').addEventListener('click', addEvent);
      $('btn-pf-cal').addEventListener('click', readCalendar);
      $('btn-pf-cal-save').addEventListener('click', saveCalendar);
      document.addEventListener('visibilitychange', function () { if ($('tab-roll').getAttribute('aria-selected') === 'true') backToRoll(); });
      global.PledgeSetup.wire();
      return reload().then(global.PledgeSetup.loadWaiting);
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
