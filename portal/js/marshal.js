/**
 * Marshal — pledge classes, PNM meeting attendance, exams and initiation
 * readiness against the bylaws (hours, weeks, exams).
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, fmtDate = C.shortDate;   // 'Sep 10'; the year only when it is not this year
  var me = null, S = null, term = null;
  var classes = {}, pledges = {}, directory = {}, service = {}, before = {}, pledgeAtt = {}, beforeRead = null;
  var classId = null, meetingId = null, marks = {};
  var typed = {}, attOf = null;   // typed: marks not saved yet, kept when the page is drawn again; attOf: the class pledgeAtt was read for
  var failed = null, NOT_LOADED = 'This class could not be loaded, so nothing can be saved for it. Reload the page.';

  function $(id) { return document.getElementById(id); }

  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { var d = directory[uid]; return d ? d.name : uid; }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }

  function reload() {
    // The term comes from the settings, so they are read first: a date alone says S27 from January 1, before the term is started.
    var settings = PortalOps.loadSettings();
    return Promise.all([
      settings, PortalOps.loadDirectory(),
      PortalOps.db.ref('pledgeClasses').once('value'), PortalOps.db.ref('pledges').once('value'),
      settings.then(function () { return PortalOps.db.ref('service/' + PortalOps.currentTerm()).once('value'); }).then(function (s) { return s.val() || {}; }).catch(function () { return {}; }),
      settings.then(readBefore)
    ]).then(function (r) {
      term = PortalOps.currentTerm(); S = PortalOps.termSettings(r[0], term); directory = r[1]; classes = r[2].val() || {}; pledges = r[3].val() || {}; service = r[4]; before = r[5];
      if (!classId || !classes[classId]) classId = newestClass();
      var asked = classId;
      if (!asked) return renderAll();
      return PortalOps.db.ref('pledgeAttendance/' + asked).once('value').then(function (s) {
        if (asked !== classId) return;   // another class was picked meanwhile: its own reload draws the page, never with these marks
        if (attOf !== asked) setStatus('ma-status', '');   // what was said while it was loading
        pledgeAtt = s.val() || {}; attOf = asked; renderAll();
      });
    });
  }

  /** The class that began last (by name it was the spring class all fall: Fall 2027 comes before Spring 2027), or null. */
  function newestClass() {
    var ids = Object.keys(classes).sort(function (a, b) { return String(classes[a].startDate || '').localeCompare(String(classes[b].startDate || '')) || a.localeCompare(b); });
    return ids[ids.length - 1] || null;
  }

  /** Last semester's hours, read once: a pledge who is initiated after Start did his then (OpsCore.pledgeEntries). */
  function readBefore() {
    var last = C.prevTerm(PortalOps.currentTerm());
    if (!beforeRead) beforeRead = last ? PortalOps.db.ref('service/' + last).once('value').then(function (s) { return s.val() || {}; }).catch(function () { beforeRead = null; return {}; }) : Promise.resolve({});
    return beforeRead;
  }

  function classMembers() { return Object.keys(pledges).filter(function (u) { return pledges[u].classId === classId && !pledges[u].depledgedAt; }); }
  function meetings() { var c = classes[classId] || {}; return C.sortByOrder(C.values(c.meetings || {}).map(function (m) { m.order = m.order || parseInt(String(m.key).replace(/\D/g, ''), 10) || 0; return m; })); }

  function renderClassSelect() {
    var ids = Object.keys(classes).sort();
    $('pc-select').innerHTML = ids.length ? ids.map(function (id) { return '<option value="' + esc(id) + '"' + (id === classId ? ' selected' : '') + '>' + esc(classes[id].label || id) + '</option>'; }).join('') : '<option value="">No pledge class yet</option>';
    var c = classes[classId];
    $('pc-info').innerHTML = c ? 'Started ' + esc(fmtDate(c.startDate)) + (c.targetInitiation ? ' · initiation ' + esc(fmtDate(c.targetInitiation)) : '') + ' · ' + meetings().length + ' meetings · ' + classMembers().length + ' PNMs' : '';
  }

  function renderPool() {
    var pool = Object.keys(directory).filter(function (u) { return directory[u].status === 'pnm'; }).sort(function (a, b) { return name(a).localeCompare(name(b)); });
    $('pnm-pool').innerHTML = pool.length ? pool.map(function (u) {
      var p = pledges[u]; var inClass = p && p.classId === classId && !p.depledgedAt;
      return '<li><span class="bro-name">' + esc(name(u)) + '</span>' + (inClass ? pill('in class', 'good') : (p && p.depledgedAt ? pill('de-pledged', 'bad') : '')) +
        (inClass ? '' : '<button type="button" class="btn ghost btn-small pool-add" data-uid="' + esc(u) + '" style="margin:0;"' + (classId ? '' : ' disabled') + '>Add</button>') + '</li>';
    }).join('') : '<li class="section-empty">No PNM accounts yet. Approve them as Pledge on User management.</li>';
    $('pnm-pool').querySelectorAll('.pool-add').forEach(function (b) {
      b.addEventListener('click', function () {
        var uid = this.getAttribute('data-uid'); var c = classes[classId];
        PortalOps.db.ref('pledges/' + uid).update({ classId: classId, startDate: c.startDate || C.ymd(new Date()), depledgedAt: null, updatedBy: me.uid, updatedAt: new Date().toISOString() }).then(reload).catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
  }

  function renderReadiness() {
    var members = classMembers().sort(function (a, b) { return name(a).localeCompare(name(b)); });
    var p = S.policy;
    $('rd-rules').textContent = 'Requirements: ' + p.service.pnmHours + ' service hours, ' + p.pledge.minWeeks + ' weeks' + (p.pledge.nationalExam ? ', national exam' : '') + (p.pledge.chapterExam ? ', chapter exam' : '') + '. Initiation needs ' + p.pledge.initiationPct + '% favorable with at least ' + Math.round(p.pledge.initiationMinActiveFraction * 100) + '% of active brothers voting.';
    var ready = 0;
    var mts = meetings();
    $('rd-tbody').innerHTML = members.length ? members.map(function (uid) {
      var pl = pledges[uid] || {};
      var r = C.pledgeReadiness(pl, C.pledgeEntries(pl, before[uid], service[uid]), S);
      if (r.ready) ready++;
      var attended = mts.filter(function (m) { return pledgeAtt[m.key] && pledgeAtt[m.key][uid] && pledgeAtt[m.key][uid].present; }).length;
      var recorded = mts.filter(function (m) { return pledgeAtt[m.key]; }).length;
      function chk(key) { var c = r.checks.find(function (x) { return x.key === key; }); return c ? pill(c.value || (c.ok ? '✓' : '·'), c.ok ? 'good' : 'warn') : '—'; }
      function exam(e) {
        var passed = !!(pl[e] && pl[e].passed);
        return '<label><input type="checkbox" class="exam" data-uid="' + esc(uid) + '" data-e="' + e + '"' + (passed ? ' checked' : '') + '></label>';
      }
      return '<tr><td><strong>' + esc(name(uid)) + '</strong>' + (pl.initiatedAt ? ' ' + pill('initiated', 'good') : '') + '</td><td data-label="Hours">' + chk('hours') + '</td><td data-label="Weeks">' + chk('weeks') + '</td>' +
        '<td data-label="National">' + exam('nationalExam') + '</td>' +
        '<td data-label="Chapter">' + exam('chapterExam') + '</td>' +
        '<td data-label="Meetings">' + attended + ' / ' + recorded + '</td><td class="stack-key">' + (r.ready ? pill('Ready', 'good') : pill('Not yet', 'warn')) + '</td>' +
        '<td><button type="button" class="btn-text act" data-a="initiate" data-uid="' + esc(uid) + '">initiated</button> · <button type="button" class="btn-text act" data-a="depledge" data-uid="' + esc(uid) + '">de-pledge</button></td></tr>';
    }).join('') : '<tr><td colspan="8" class="section-empty">No PNMs in this class yet.</td></tr>';
    $('rd-count').textContent = members.length ? ready + ' of ' + members.length + ' ready' : '';
    $('rd-tbody').querySelectorAll('.exam').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var uid = this.getAttribute('data-uid'), e = this.getAttribute('data-e');
        PortalOps.db.ref('pledges/' + uid + '/' + e).set(this.checked ? { passed: true, date: C.ymd(new Date()), enteredBy: me.uid } : null).then(reload).catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
    $('rd-tbody').querySelectorAll('.act').forEach(function (b) {
      b.addEventListener('click', function () {
        var uid = this.getAttribute('data-uid'), a = this.getAttribute('data-a');
        var field = a === 'initiate' ? 'initiatedAt' : 'depledgedAt';
        if (!confirm((a === 'initiate' ? 'Mark ' + name(uid) + ' as initiated? An admin then changes their status to active on User Management.' : 'Mark ' + name(uid) + ' as de-pledged?'))) return;
        var upd = {}; upd[field] = C.ymd(new Date()); upd.updatedBy = me.uid; upd.updatedAt = new Date().toISOString();
        PortalOps.db.ref('pledges/' + uid).update(upd).then(reload).catch(function (err) { alert(err.message || 'Failed.'); });
      });
    });
  }

  function renderMeetings() {
    var mts = meetings();
    $('ma-meeting').innerHTML = mts.length ? mts.map(function (m) { return '<option value="' + esc(m.key) + '"' + (m.key === meetingId ? ' selected' : '') + '>' + esc(m.title) + (m.date ? ' · ' + fmtDate(m.date) : '') + (pledgeAtt[m.key] ? ' ✓' : '') + '</option>'; }).join('') : '<option value="">No meetings defined</option>';
    if (!meetingId || !mts.some(function (m) { return m.key === meetingId; })) meetingId = mts.length ? mts[0].key : null;
    $('ma-meeting').value = meetingId || '';
    var existing = (pledgeAtt[meetingId] || {});
    marks = {}; classMembers().forEach(function (u) { marks[u] = u in typed ? typed[u] : existing[u] ? !!existing[u].present : false; });
    renderMarks();
  }

  /** The people of the picked meeting with what is marked now, saved or not. */
  function renderMarks() {
    $('ma-list').innerHTML = Object.keys(marks).sort(function (a, b) { return name(a).localeCompare(name(b)); }).map(function (u) {
      return '<li><span class="bro-name">' + esc(name(u)) + '</span><span class="option-presets" style="margin:0; gap:0.3rem;">' +
        '<button type="button" class="option-preset-btn good mk mark-btn' + (marks[u] ? ' selected' : '') + '" data-uid="' + esc(u) + '" data-v="1" style="padding:0.3rem 0.7rem;">Present</button>' +
        '<button type="button" class="option-preset-btn bad mk mark-btn' + (!marks[u] ? ' selected' : '') + '" data-uid="' + esc(u) + '" data-v="0" style="padding:0.3rem 0.7rem;">Absent</button></span></li>';
    }).join('') || '<li class="section-empty">Add PNMs to the class first.</li>';
    $('ma-list').querySelectorAll('.mk').forEach(function (b) { b.addEventListener('click', function () { var u = this.getAttribute('data-uid'); marks[u] = typed[u] = this.getAttribute('data-v') === '1'; renderMarks(); }); });
  }
  function saveMeeting() {
    // Before a class is loaded everybody in it would be saved as Absent.
    if (attOf !== classId) return setStatus('ma-status', failed === classId ? NOT_LOADED : 'This class is still loading. Try again in a moment.', 'error');
    var btn = $('btn-ma-save'), at = classId, meeting = meetingId, sent = Object.assign({}, marks), updates = {}, now = new Date().toISOString();
    if (!meeting || btn.disabled) return;
    Object.keys(sent).forEach(function (u) { updates['pledgeAttendance/' + at + '/' + meeting + '/' + u] = { present: !!sent[u], markedBy: me.uid, markedAt: now }; });
    btn.disabled = true; setStatus('ma-status', 'Saving…');
    PortalOps.db.ref().update(updates).then(function () {
      // Without a signal this can come much later: what was marked, or picked, in the meantime stays. What was sent is what is stored now.
      if (attOf === at) { pledgeAtt[meeting] = Object.assign({}, pledgeAtt[meeting]); Object.keys(sent).forEach(function (u) { pledgeAtt[meeting][u] = { present: !!sent[u] }; }); }
      if (classId === at && meetingId === meeting) Object.keys(sent).forEach(function (u) { if (typed[u] === sent[u]) delete typed[u]; });
      setStatus('ma-status', 'Saved.', 'success');
      reload().catch(function () {});   // saved all the same: the page goes on with what it has
    }, function (err) { setStatus('ma-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  function createClass() {
    var label = $('pc-label').value.trim(), start = $('pc-start').value;
    if (!label || !start) return setStatus('pc-status', 'Label and start date are required.', 'error');
    var meetingsObj = {};
    $('pc-meetings').value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean).forEach(function (line, i) {
      var parts = line.split(','); var title = parts[0].trim(); var date = (parts[1] || '').trim();
      meetingsObj['m' + i] = { title: title, date: C.ymd(date) || null, order: i };
    });
    var id = C.nameKey(label) || 'pc_' + Date.now();
    if (classes && classes[id]) return setStatus('pc-status', 'A class with that name already exists. Pick another name.', 'error');
    var btn = $('btn-pc-create'), init = $('pc-init').value || null; if (btn.disabled) return;
    btn.disabled = true; setStatus('pc-status', 'Creating…');
    // The class is filed with the semester; the rest of this page goes by class, so it needs no check.
    PortalOps.requireSameTerm(term).then(function () {
      return PortalOps.db.ref('pledgeClasses/' + id).set(Object.assign({ label: label, termId: term, startDate: start, targetInitiation: init, meetings: meetingsObj }, PortalOps.audit(me)));
    }).then(function () { classId = id; meetingId = null; typed = {}; setStatus('pc-status', 'Created.', 'success'); return reload(); })
      .catch(function (err) { setStatus('pc-status', err.message || 'Failed.', 'error'); }).then(function () { btn.disabled = false; });
  }

  /** The gray examples in the form for a new class, with the semester that is running. */
  function renderExamples() {
    var month = C.termStartDay(term).replace('-01-01', '-02-').replace('-08-01', '-09-');
    $('pc-label').setAttribute('placeholder', C.termName(term) + ' PC');
    $('pc-meetings').setAttribute('placeholder', month && 'Meeting 0, ' + month + '17\nMeeting 1, ' + month + '24');
  }

  function renderAll() { renderExamples(); renderClassSelect(); renderPool(); renderReadiness(); renderMeetings(); }

  function init() {
    PortalAuth.requirePerm(['pledges', 'standards']).then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      $('pc-start').value = C.ymd(new Date());
      $('pc-select').addEventListener('change', function () {
        var picked = classId = this.value || null; meetingId = null; typed = {}; failed = null; setStatus('ma-status', '');
        reload().catch(function () { if (picked === classId) { failed = picked; setStatus('ma-status', NOT_LOADED, 'error'); } });
      });
      $('ma-meeting').addEventListener('change', function () { meetingId = this.value; typed = {}; renderMeetings(); });
      $('btn-pc-create').addEventListener('click', createClass);
      $('btn-ma-save').addEventListener('click', saveMeeting);
      return reload();
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
