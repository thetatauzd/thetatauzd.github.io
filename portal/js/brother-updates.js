/**
 * The Brother updates screen (brother-updates.html), for admins and holders of the members capability. It works on the
 * newest update window's term (updateWindows) and reads that term's updates, officer marks, Early Alumnus decisions,
 * member records and profiles (PortalMembers.loadTerm). It shows:
 *   - the counts: sent, not sent yet, Early Alumnus requests to decide, status changes;
 *   - tab Status:
 *       the status changes. Before the term starts: the ones Start applies (OpsCore.statusChanges), nothing to do here.
 *       While it is the current term: the ones still to apply (OpsCore.statusesToApply: an update or an approval dated
 *       after his last status change); Apply is admin only and goes through PortalOps.saveUser with the applied mark
 *       (updateMarks appliedAt, appliedBy) in the same update.
 *       The Early Alumnus requests: Approve for admins and holders of members and finance, Deny for admins and members
 *       holders; after a decision only an admin can change it. OpsCore.earlyAlumDecision builds the decision and its
 *       ledger entries for ONE update; when an admin approves in the current term his status (Alumni) goes in that same
 *       update through PortalOps.saveUser. If his dues were already paid nothing is reversed and the page says what the
 *       Treasurer must do.
 *       Everyone's status now, what his update says, and what comes next.
 *   - tab Not sent yet, with a link to fill one in for him while the window is open;
 *   - Export to Excel (every update with his info; text that a spreadsheet could run is made safe, OpsCore.sheetCell).
 * A read that is refused or fails (the rules for these nodes may not be published yet) shows a plain "cannot be read"
 * line, never a count or a list that looks real. Every value a brother typed is escaped before it goes in the page.
 * A tab can stay open for days, so Apply and the Early Alumnus decisions read his data again before the confirm and
 * again before the write, and refuse ("... changed since this page loaded. Reload the page.") when it changed.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth, P = global.PortalOps, M = global.PortalMembers;
  var esc = C.esc;
  var TREASURER = 'Dues already paid: reverse the payment and the charge on the Treasurer page, then refund or record it.';
  var STALE_STATUS = 'His status changed since this page loaded. Reload the page.';
  var STALE_EA = 'His Early Alumnus request or decision changed since this page loaded. Reload the page.';
  var WHY = { update: 'his update', graduated: 'graduation passed', 'early alumnus': 'Early Alumnus approved' };
  var TABS = ['status', 'notsent'];

  var me = null, S = null, current = null;
  var T = null, windows = {}, dir = {}, data = null, history = null, historyDenied = false, ledger = null;
  var phase = null;   // 'before': T has not started; 'during': T is the current term; 'after': a later term has started
  var busy = false;

  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function today() { return C.ymd(new Date()); }
  function isAdmin() { return !!me && me.role === 'admin'; }
  /** Approving writes money: admins, or holders of finance (the page itself needs members). */
  function canApprove() { return isAdmin() || A.hasPerm(me, 'finance'); }
  function statusLabel(s) { s = s || 'active'; return (S.statuses && S.statuses[s] && S.statuses[s].label) || C.cap(s); }
  function name(uid) { var d = dir[uid]; return (d && d.name) || 'Unknown account'; }
  function who(uid) { var d = dir[uid] || {}; return esc(name(uid)) + (d.rollNumber ? ' <span class="bu-roll">#' + esc(d.rollNumber) + '</span>' : ''); }
  function pill(t, cls) { return '<span class="chip' + (cls ? ' chip--' + cls : '') + '">' + esc(t) + '</span>'; }
  function canRead(part) { return !!data && data.denied.indexOf(part) === -1; }
  function hasUpdate(up) { return !!up && typeof up === 'object' && Object.keys(up).length > 0; }
  function windowOpen() { return C.openUpdateTerm(windows, Date.now()) === T; }
  function myName() { return String(me.name || me.email || '').slice(0, 200); }

  /** A refused or failed write in plain words; nothing was saved. */
  function failMsg(err) {
    var m = (err && err.message) || '';
    if (/permission_denied|permission denied/i.test(m + ' ' + ((err && err.code) || ''))) return 'The database refused this, so nothing was saved.';
    return m || 'Something went wrong, so nothing was saved.';
  }

  function loadFailed(err) {
    if (global.console) console.error('Page load failed', err);
    show('bu-loading', false);
    var el = $('page-status');
    el.textContent = 'Could not load this page. Reload, or check that you are signed in.';
    el.classList.remove('hidden');
  }

  /** A part of the page that cannot be shown: one calm line, no counts, no lists. */
  function unreadable(msg) {
    show('bu-loading', false);
    show('bu-body', false);
    $('bu-unread').textContent = msg;
    show('bu-unread', true);
  }

  /** { val } or { denied: true } when the read is refused or fails. */
  function readOrDenied(path) {
    return P.db.ref(path).once('value').then(function (s) { return { val: s.val() }; }, function () { return { denied: true }; });
  }

  /** The values at these paths now, in order; a refused or failed read rejects (nothing is written on a guess). */
  function readNow(paths) {
    return Promise.all(paths.map(function (p) { return P.db.ref(p).once('value').then(function (s) { return s.val(); }); }));
  }

  // ── Loading ──

  function load() {
    return Promise.all([P.loadDirectory(), readOrDenied('updateWindows')]).then(function (r) {
      dir = r[0] || {};
      if (r[1].denied) return unreadable('The Brother updates cannot be read yet, so there is nothing to show here. Everything else in the portal works as usual.');
      windows = r[1].val || {};
      var terms = Object.keys(windows).filter(function (t) { return /^[FS]\d\d$/.test(t); }).sort(C.termOrder);
      if (!terms.length) return unreadable('No update window has been opened yet. An admin or a Chapter Settings holder opens one on Semester Setup.');
      T = terms[terms.length - 1];
      var order = C.termOrder(T, current);
      phase = order > 0 ? 'before' : (order === 0 ? 'during' : 'after');
      $('bu-term').textContent = C.termName(T);
      return Promise.all([
        M.loadTerm(T),
        phase === 'during' ? readOrDenied('statusHistory') : null,
        A.hasPerm(me, 'finance') ? readOrDenied('ledger/' + T) : null
      ]).then(function (r2) {
        data = r2[0];
        history = r2[1] && !r2[1].denied ? (r2[1].val || {}) : null;
        historyDenied = !!(r2[1] && r2[1].denied);
        ledger = r2[2] && !r2[2].denied ? (r2[2].val || {}) : null;
        if (!canRead('updates')) return unreadable('The ' + C.termName(T) + ' updates cannot be read yet, so there is nothing to show here. Everything else in the portal works as usual.');
        render();
      });
    });
  }

  /**
   * The status changes this screen lists, or null when they cannot be worked out (a part could not be read, or a later
   * term has started). Before the term starts: what Start will apply. During it: what is still to apply.
   */
  function changeList() {
    if (phase === 'after' || !canRead('profiles') || !canRead('earlyAlum')) return null;
    var all = C.statusChanges(dir, data.updates, data.profiles, data.earlyAlum, T);
    if (phase === 'before') return all;
    if (!canRead('marks') || !history) return null;
    return C.statusesToApply(all, data.updates, data.earlyAlum, data.marks, history);
  }

  function eaRows() { return canRead('earlyAlum') ? C.earlyAlumRequests(dir, data.updates, data.earlyAlum) : null; }

  // ── Rendering ──

  function render() {
    show('bu-loading', false);
    show('bu-unread', false);
    show('bu-body', true);
    var changes = changeList(), reqs = eaRows();
    renderWindow();
    renderCounts(changes, reqs);
    renderApply(changes);
    renderEa(reqs);
    renderEveryone(changes);
    renderNotSent();
  }

  function renderWindow() {
    var w = windows[T] || {}, now = Date.now();
    var state = windowOpen() ? 'open now' : (typeof w.opensAtMs === 'number' && w.opensAtMs > now ? 'not open yet' : 'closed');
    var line = 'Update window: opens ' + (w.opensAt ? C.fmtDate(w.opensAt) : 'on a day not recorded') + ', ' + state + '.';
    if (phase === 'before') line += ' ' + C.termName(T) + ' has not started: Start on Semester Setup applies the statuses.';
    if (phase === 'after') line += ' ' + C.termName(current) + ' has started since, so open its window on Semester Setup.';
    $('bu-window').textContent = line;
  }

  function renderCounts(changes, reqs) {
    var n = C.updateCounts(dir, data.updates);
    $('bu-sent').textContent = String(n.sent);
    $('bu-sent-hint').textContent = 'of ' + n.asked + ' asked';
    $('bu-notsent').textContent = String(C.updateNotSent(dir, data.updates).length);
    $('bu-ea-open').textContent = reqs ? String(reqs.filter(function (r) { return !r.record; }).length) : '—';
    $('bu-changes-label').textContent = phase === 'before' ? 'Changes at Start' : (phase === 'during' ? 'Changes to apply' : 'Status changes');
    $('bu-changes').textContent = changes ? String(changes.length) : '—';
  }

  function renderApply(changes) {
    $('apply-h').textContent = phase === 'before' ? 'Changes at the start of ' + C.termName(T) : 'Status changes to apply';
    var hint;
    if (phase === 'after') hint = 'A later semester has started, so nothing is applied from these updates.';
    else if (!changes) hint = phase === 'during' && (historyDenied || !canRead('marks'))
      ? 'The status history cannot be read with your access, so the changes to apply cannot be listed here. An admin sees them.'
      : 'Part of the updates cannot be read yet, so the status changes cannot be worked out.';
    else if (phase === 'before') hint = 'Start on Semester Setup applies these when ' + C.termName(T) + ' starts. Nothing to do here.';
    else hint = 'Each one comes from an update sent, or an Early Alumnus approval, after his status last changed.' +
      (isAdmin() ? ' Apply changes his status and logs it in his status history.' : ' An admin applies them.');
    $('apply-hint').textContent = hint;
    if (!changes) { $('apply-list').innerHTML = ''; return; }
    $('apply-list').innerHTML = changes.length ? changes.map(function (c) {
      var meta = '<span>Now ' + esc(statusLabel(c.from)) + '</span><span>' + esc(C.cap(WHY[c.why] || c.why)) + (c.since ? ' ' + esc(C.shortDate(c.since)) : '') + '</span>';
      var btn = phase === 'during' && isAdmin() ? '<div class="bu-actions"><button type="button" class="btn apply-btn" data-uid="' + esc(c.uid) + '">Apply</button></div>' : '';
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(c.uid) + '</span><span class="stack-row-key">' + pill(statusLabel(c.to), 'info') + '</span></div>' +
        '<div class="stack-row-meta">' + meta + '</div>' + btn + '</li>';
    }).join('') : '<li class="section-empty">' + (phase === 'before' ? 'No status changes at Start.' : 'Nothing to apply.') + '</li>';
  }

  /**
   * After an approval, what the Treasurer still has to do about his chapter dues of T (dues_{T}, read from the ledger,
   * finance holders only): '' when they are gone; the paid instruction when something is paid or carried on them;
   * else that they are still charged.
   */
  function duesNote(uid) {
    var c = ledger ? C.termDuesCharge(C.ledgerSummary(ledger[uid] || {}, S), T) : null;
    if (!c) return '';
    if ((Number(c.paid) || 0) > 0.005 || (Number(c.carried) || 0) > 0.005) return TREASURER;
    return 'His ' + C.termName(T) + ' dues are still charged: reverse them on the Treasurer page if he no longer owes them.';
  }

  function eaForm(i, uid, buttons) {
    return '<div class="ea-form"><label class="field-label" for="ea-date-' + i + '">Meeting date</label>' +
      '<input type="date" class="field ea-date" id="ea-date-' + i + '" max="' + today() + '">' +
      '<div class="bu-actions">' + buttons.map(function (b) {
        return '<button type="button" class="btn ' + b.cls + ' ea-act" data-uid="' + esc(uid) + '" data-i="' + i + '" data-d="' + b.d + '">' + b.label + '</button>';
      }).join('') + '</div></div>';
  }

  function renderEa(reqs) {
    var hint;
    if (!reqs) hint = 'The Early Alumnus decisions cannot be read yet, so the requests are not listed.';
    else if (phase === 'after') hint = 'A later semester has started, so these can no longer be decided here.';
    else hint = 'After the chapter votes, enter the meeting date and record the result. Approving charges the Early Alumnus fee and reverses his unpaid ' +
      C.termName(T) + ' dues in the same step.' + (canApprove() ? '' : ' It writes money, so only admins and finance holders can approve. You can record a denial.');
    $('ea-hint').textContent = hint;
    if (!reqs) { $('ea-list').innerHTML = ''; return; }
    $('ea-list').innerHTML = reqs.length ? reqs.map(function (row, i) {
      var r = row.record, uid = row.uid, approved = r && r.decision === 'approved';
      var key = r ? pill(approved ? 'Approved' : 'Denied', approved ? 'good' : 'bad') : pill('To decide', 'warn');
      var meta = [];
      if (row.requestedAt) meta.push('Asked ' + C.shortDate(row.requestedAt));
      meta.push('Now ' + statusLabel((dir[uid] || {}).status));
      if (r) meta.push('Meeting ' + C.fmtDate(r.meetingDate));
      if (r && r.decidedByName) meta.push('By ' + r.decidedByName);
      var notes = '';
      if (r && !row.asked) notes += '<p class="stack-row-note">His update no longer asks for Early Alumnus.</p>';
      var dn = approved ? duesNote(uid) : '';
      if (dn) notes += '<p class="banner ea-note">' + esc(dn) + '</p>';
      var form = '';
      if (phase !== 'after') {
        if (!r) {
          form = eaForm(i, uid, (canApprove() ? [{ d: 'approved', label: 'Approve', cls: '' }] : []).concat([{ d: 'denied', label: 'Deny', cls: 'secondary' }]));
        } else if (isAdmin()) {
          form = '<details class="ea-change"><summary>Change the decision</summary>' +
            eaForm(i, uid, [approved ? { d: 'denied', label: 'Deny instead', cls: 'danger' } : { d: 'approved', label: 'Approve instead', cls: '' }]) + '</details>';
        }
      }
      return '<li class="stack-row" data-uid="' + esc(uid) + '"><div class="stack-row-head"><span class="stack-row-title">' + who(uid) + '</span><span class="stack-row-key">' + key + '</span></div>' +
        '<div class="stack-row-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>' + notes + form + '</li>';
    }).join('') : '<li class="section-empty">No Early Alumnus requests for ' + esc(C.termName(T)) + '.</li>';
  }

  /** Who the Everyone table and the export list: every brother asked for an update, and anyone else who sent one. */
  function everyoneUids() {
    var asked = { active: 1, coop: 1, abroad: 1, pnm: 1 };
    var uids = Object.keys(dir).filter(function (uid) { var d = dir[uid] || {}; return asked[d.status || 'active'] || hasUpdate(data.updates[uid]); });
    return uids.sort(function (a, b) { return name(a).toLowerCase() < name(b).toLowerCase() ? -1 : name(a).toLowerCase() > name(b).toLowerCase() ? 1 : (a < b ? -1 : 1); });
  }

  function sentText(uid) {
    var up = data.updates[uid];
    if (!hasUpdate(up)) return 'Not sent';
    return (up.status ? statusLabel(up.status) : 'Sent') + (up.submittedAt ? ', ' + C.shortDate(up.submittedAt) : '') + (up.earlyAlum === true ? ' · Early Alumnus asked' : '');
  }

  function renderEveryone(changes) {
    var byUid = {};
    (changes || []).forEach(function (c) { byUid[c.uid] = c; });
    $('everyone-h').textContent = 'Everyone for ' + C.termName(T);
    var nextLabel = phase === 'before' ? 'At Start' : (phase === 'during' ? 'To apply' : 'Next');   // the header, and each cell's label on phones
    $('everyone-next-h').textContent = nextLabel;
    $('everyone-hint').textContent = changes || phase === 'after' ? '' : 'The last column needs every part of the updates, and some cannot be read.';
    var uids = everyoneUids();
    $('everyone-body').innerHTML = uids.length ? uids.map(function (uid) {
      var d = dir[uid] || {}, c = byUid[uid];
      var next = !changes ? '—' : (c ? statusLabel(c.to) + (phase === 'before' ? ' (' + (WHY[c.why] || c.why) + ')' : '') : 'No change');
      return '<tr data-q="' + esc((name(uid) + ' ' + (d.rollNumber || '')).toLowerCase()) + '"><td>' + who(uid) + '</td><td data-label="Now">' + esc(statusLabel(d.status)) + '</td>' +
        '<td data-label="His update">' + esc(sentText(uid)) + '</td><td data-label="' + esc(nextLabel) + '">' + esc(next) + '</td></tr>';
    }).join('') : '<tr><td class="section-empty" colspan="4">Nobody is asked for an update.</td></tr>';
    filterEveryone();
  }

  function filterEveryone() {
    var q = ($('everyone-search').value || '').trim().toLowerCase();
    $('everyone-body').querySelectorAll('tr').forEach(function (tr) {
      var k = tr.getAttribute('data-q');
      tr.classList.toggle('hidden', !!q && k !== null && k.indexOf(q) === -1);
    });
  }

  function renderNotSent() {
    var list = C.updateNotSent(dir, data.updates), open = windowOpen();
    $('notsent-hint').textContent = !list.length ? '' : (open ? 'Fill in a brother\'s update for him if he asks; it is marked as entered by you.' : 'The window is not open, so these cannot be filled in here yet.');
    $('notsent-list').innerHTML = list.length ? list.map(function (uid) {
      var link = open ? '<div class="bu-actions"><a class="tap" href="update?uid=' + esc(encodeURIComponent(uid)) + '">Fill in for him</a></div>' : '';
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(uid) + '</span><span class="stack-row-key">' + pill(statusLabel((dir[uid] || {}).status)) + '</span></div>' + link + '</li>';
    }).join('') : '<li class="section-empty">Everyone asked has sent an update.</li>';
  }

  // ── Apply a status change (admin) ──

  /**
   * His status change as the database holds it now: users/{uid}/status, statusHistory/{uid}, updateMarks/{T}/{uid},
   * updates/{T}/{uid} and earlyAlum/{T}/{uid} read again, through the same OpsCore rules as the list. null when
   * nothing is to apply. A refused or failed read rejects.
   */
  function freshChange(uid) {
    return readNow(['users/' + uid + '/status', 'statusHistory/' + uid, 'updateMarks/' + T + '/' + uid, 'updates/' + T + '/' + uid, 'earlyAlum/' + T + '/' + uid]).then(function (v) {
      function one(x) { var o = {}; o[uid] = x; return o; }
      var all = C.statusChanges(one({ name: name(uid), status: v[0] || 'active' }), one(v[3]), one(data.profiles[uid]), one(v[4]), T);
      return C.statusesToApply(all, one(v[3]), one(v[4]), one(v[2]), one(v[1]))[0] || null;
    });
  }
  function sameChange(a, b) { return !!a && !!b && a.from === b.from && a.to === b.to && a.why === b.why && a.since === b.since; }

  /** Saved, then the page loads again; if that load fails the officer is still told it was saved, never "nothing was saved". */
  function reloadAfterSave(id, done) {
    return load().then(function () { setStatus(id, done, 'success'); }, function () { setStatus(id, done + ' Reload the page to see it.', 'success'); });
  }

  function applyChange(uid) {
    if (busy || !isAdmin() || phase !== 'during') return;
    var listed = (changeList() || []).filter(function (x) { return x.uid === uid; })[0];
    if (!listed) return;
    busy = true;
    setStatus('apply-status', 'Checking…');
    // A tab left open must never undo a status changed since it loaded: read again before the confirm, and again
    // after it (it may have stayed open), and refuse when the change is gone or different.
    freshChange(uid).then(function (c) {
      if (!sameChange(c, listed)) throw new Error(STALE_STATUS);
      if (!global.confirm('Change ' + name(uid) + ' from ' + statusLabel(c.from) + ' to ' + statusLabel(c.to) + '? It is logged in his status history.')) { setStatus('apply-status', ''); return null; }
      setStatus('apply-status', 'Applying…');
      return freshChange(uid).then(function (c2) {
        if (!sameChange(c2, listed)) throw new Error(STALE_STATUS);
        var now = new Date().toISOString(), m = 'updateMarks/' + T + '/' + uid + '/', extra = {};
        extra[m + 'appliedAt'] = now;
        extra[m + 'appliedBy'] = me.uid;
        extra[m + 'appliedByName'] = myName();
        extra[m + 'appliedStatus'] = c.to;
        return P.saveUser(uid, { status: c.to }, me, extra).then(function () {
          P.logChange(current, 'status', uid, name(uid) + ': ' + statusLabel(c.from) + ' to ' + statusLabel(c.to) + ' (' + (WHY[c.why] || c.why) + ')', me);
          return reloadAfterSave('apply-status', name(uid) + ' is now ' + statusLabel(c.to) + '.');
        });
      });
    }).catch(function (err) { setStatus('apply-status', failMsg(err), 'error'); })
      .then(function () { busy = false; });
  }

  // ── Early Alumnus decisions ──

  /** His Early Alumnus request and decision as the database holds them now: { record (or null), asked }. A refused or failed read rejects. */
  function freshEa(uid) {
    return readNow(['earlyAlum/' + T + '/' + uid, 'updates/' + T + '/' + uid]).then(function (v) {
      var r = v[0], up = v[1];
      return { record: r && typeof r === 'object' && typeof r.decision === 'string' ? r : null, asked: !!up && typeof up === 'object' && up.earlyAlum === true };
    });
  }
  /** True when what is stored now is what the officer saw: the same request, and the same decision (or still none). */
  function sameEa(f, row) {
    var a = f.record, b = row.record;
    if (f.asked !== row.asked) return false;
    return a ? !!b && a.decision === b.decision && a.decidedAt === b.decidedAt && a.meetingDate === b.meetingDate : !b;
  }

  function decide(uid, decision, i) {
    if (busy || phase === 'after') return;
    var row = (eaRows() || []).filter(function (x) { return x.uid === uid; })[0];
    if (!row) return;
    var prior = row.record;
    if (prior ? !isAdmin() : (decision === 'approved' && !canApprove())) return;   // the buttons are only shown to those who may
    var input = $('ea-date-' + i), meeting = input ? input.value : '';
    if (!meeting) return setStatus('ea-status', 'Enter the meeting date for ' + name(uid) + '.', 'error');
    show('ea-treasurer', false);
    // Money needs his ledger for this term, read for sure: a refused read must never look like "no dues".
    var needLedger = decision === 'approved' || (prior && prior.decision === 'approved');
    busy = true;
    setStatus('ea-status', 'Checking…');
    // The decision is worked out from what the officer saw (prior), so another officer's decision, or a withdrawn
    // request, since the page loaded refuses it: read again before the confirm and again after it.
    freshEa(uid).then(function (f) {
      if (!sameEa(f, row)) throw new Error(STALE_EA);
      return needLedger ? P.loadTermFacts(T, ['ledger']).then(function (all) { P.requireReadable(all, ['ledger']); return all; }) : null;
    }).then(function (all) {
      var out;
      try {
        out = C.earlyAlumDecision({
          term: T, uid: uid, decision: decision, meetingDate: meeting, today: today(), now: new Date().toISOString(),
          me: { uid: me.uid, name: myName() }, ledger: all ? (all.ledger[uid] || {}) : null, settings: all ? all.settings : S,
          requestedAt: row.requestedAt, reversalKey: P.db.ref().push().key, prior: prior
        });
      } catch (e) {
        setStatus('ea-status', e.message, 'error');   // nothing was written
        return null;
      }
      var statusNow = decision === 'approved' && phase === 'during' && isAdmin() && (dir[uid] || {}).status !== 'alumnus';
      var lines = decisionLines(uid, decision, meeting, prior, out, statusNow);
      if (!global.confirm(lines.join('\n'))) { setStatus('ea-status', ''); return null; }
      setStatus('ea-status', 'Saving…');
      return freshEa(uid).then(function (f2) {
        if (!sameEa(f2, row)) throw new Error(STALE_EA);
        var write = statusNow ? P.saveUser(uid, { status: 'alumnus' }, me, out.writes) : P.db.ref().update(out.writes);
        return write.then(function () {
          P.logChange(current, 'earlyAlum', uid, name(uid) + ': Early Alumnus ' + decision + ' (' + T + ', meeting ' + meeting + ')', me);
          return reloadAfterSave('ea-status', doneLine(uid, decision, out, statusNow)).then(function () {
            // His row carries the Treasurer instruction once the ledger shows the dues still charged; if the row cannot
            // show it (the ledger could not be read again), say it here so it is never lost.
            var li = $('ea-list').querySelector('li[data-uid="' + uid + '"]');
            if (decision === 'approved' && out.duesKept && !(li && li.querySelector('.ea-note'))) {
              $('ea-treasurer').textContent = name(uid) + ': ' + TREASURER;
              show('ea-treasurer', true);
            }
          });
        });
      });
    }).catch(function (err) { setStatus('ea-status', failMsg(err), 'error'); })
      .then(function () { busy = false; });
  }

  /** The confirm's line on his chapter dues when they are reversed: what he owed on them, late fees and waivers named. */
  function duesLine(d, t) {
    if (!(d.owed > 0.005)) return 'It reverses his ' + t + ' dues charge of ' + C.money(d.amount) + ', which was waived, so what he owes does not change.';
    var parts = [];
    if (d.lateFee > 0.005) parts.push('plus ' + C.money(d.lateFee) + ' in late fees');
    if (d.waived > 0.005) parts.push('less ' + C.money(d.waived) + ' waived');
    return 'It reverses his unpaid ' + t + ' dues of ' + C.money(d.owed) + (parts.length ? ' (' + C.money(d.amount) + ' ' + parts.join(', ') + ')' : '') + '.';
  }

  /** What the confirm says: the decision, the money and the status. */
  function decisionLines(uid, decision, meeting, prior, out, statusNow) {
    var t = C.termName(T), lines = [];
    if (decision === 'approved') {
      lines.push('Approve Early Alumnus for ' + name(uid) + ' (meeting ' + C.fmtDate(meeting) + ')?');
      lines.push(out.fee ? 'This charges the Early Alumnus fee of ' + C.money(out.fee.amount) + ', due ' + C.fmtDate(out.fee.dueDate) + '.' : 'The Early Alumnus fee is $0, so no fee is charged.');
      if (out.duesReversal && out.dues) lines.push(duesLine(out.dues, t));
      else if (out.duesKept) lines.push(TREASURER);
      else lines.push('He has no ' + t + ' dues charge, so nothing is reversed.');
      var others = out.otherDues || [];
      if (others.length) {
        lines.push('His ' + (others.length === 1 ? 'charge ' : 'charges ') + others.map(function (o) { return o.item + ' (' + C.money(o.owed) + ' owed)'; }).join(', ') +
          (others.length === 1 ? ' stays' : ' stay') + ': only his ' + t + ' chapter dues are reversed here. Reverse ' + (others.length === 1 ? 'it' : 'them') +
          ' on the Treasurer page if he no longer owes ' + (others.length === 1 ? 'it' : 'them') + '.');
      }
      lines.push(statusNow ? 'His status becomes Alumni now.' : (phase === 'before' ? 'His status becomes Alumni when ' + t + ' starts.' : 'An admin applies his status (Alumni) under Status changes to apply.'));
    } else {
      lines.push('Record a denial for ' + name(uid) + ' (meeting ' + C.fmtDate(meeting) + ')?');
      if (out.feeReversal) lines.push('This reverses his unpaid Early Alumnus fee.');
      if (out.duesStayReversed) lines.push('His ' + t + ' dues charge is reversed and stays reversed: charge his dues again on the Treasurer page if he owes them.');
      if (prior && prior.decision === 'approved') lines.push('If his status was changed to Alumni, set it again on User Management.');
    }
    return lines;
  }

  function doneLine(uid, decision, out, statusNow) {
    if (decision === 'denied') return 'Recorded: ' + name(uid) + ' is denied Early Alumnus.' + (out.feeReversal ? ' His Early Alumnus fee is reversed.' : '');
    return 'Recorded: ' + name(uid) + ' is approved for Early Alumnus.' + (out.fee ? ' The fee of ' + C.money(out.fee.amount) + ' is charged.' : '') +
      (out.duesReversal ? ' His unpaid dues are reversed.' : '') + (statusNow ? ' He is now Alumni.' : '') +
      (phase === 'before' && (out.fee || out.duesReversal) ? ' The ' + C.termName(T) + ' entries show on the Treasurer page once ' + C.termName(T) + ' starts.' : '');
  }

  // ── Export to Excel (members and admins: the page is theirs only) ──

  var EXPORT_HEAD = ['Name', 'Roll', 'Status now', 'Sent', 'Status sent', 'Where', 'Company or school', 'Leave date', 'Return date', 'Distance from Columbia',
    'Early Alumnus asked', 'Early Alumnus decision', 'Meeting date', 'Entered by', 'Major', 'Minor', 'Graduation', 'GPA', 'Phone', 'School email',
    'Personal email', 'Birthday', 'LinkedIn', 'Resume link', 'Technical societies', 'Bio'];

  function exportRows() {
    var rows = [EXPORT_HEAD.slice()];
    everyoneUids().forEach(function (uid) {
      var d = dir[uid] || {}, up = hasUpdate(data.updates[uid]) ? data.updates[uid] : {}, away = up.away && typeof up.away === 'object' ? up.away : {};
      var mk = data.marks[uid] || {}, ea = data.earlyAlum[uid] || {}, rec = data.records[uid] || {}, prof = data.profiles[uid] || {};
      rows.push([name(uid), d.rollNumber || '', statusLabel(d.status), up.submittedAt ? C.ymd(up.submittedAt) : '', up.status ? statusLabel(up.status) : '',
        away.where, away.org, away.leaveDate, away.returnDate, away.distance, up.earlyAlum === true ? 'Yes' : '', ea.decision ? C.cap(ea.decision) : '', ea.meetingDate,
        mk.enteredByName || (mk.enteredBy ? 'An officer' : ''), prof.major, prof.minor, C.gradText(prof.gradTerm), typeof rec.gpa === 'number' ? rec.gpa : '', rec.phone, rec.schoolEmail,
        rec.personalEmail, rec.birthday, prof.linkedin, prof.resumeUrl, prof.societies, prof.bio].map(C.sheetCell));
    });
    return rows;
  }

  function exportXlsx() {
    if (typeof global.XLSX === 'undefined') return setStatus('export-status', 'The Excel tool did not load. Reload the page and try again.', 'error');
    if (['updates', 'marks', 'records', 'profiles', 'earlyAlum'].some(function (p) { return !canRead(p); })) {
      return setStatus('export-status', 'Part of the updates cannot be read, so the export would be missing data. Nothing was exported.', 'error');
    }
    var X = global.XLSX, wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(exportRows()), 'Updates ' + T);
    X.writeFile(wb, 'brother-updates_' + T + '.xlsx');
    setStatus('export-status', '');
  }

  // ── Wiring ──

  function selectTab(id, focus) {
    TABS.forEach(function (t) {
      var on = t === id, tab = $('tab-' + t);
      tab.classList.toggle('selected', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.setAttribute('tabindex', on ? '0' : '-1');
      show('panel-' + t, on);
      if (on && focus) tab.focus();
    });
  }

  function wire() {
    TABS.forEach(function (t) { $('tab-' + t).addEventListener('click', function () { selectTab(t); }); });
    $('bu-tabs').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      var at = TABS.filter(function (t) { return $('tab-' + t).getAttribute('aria-selected') === 'true'; })[0];
      var i = TABS.indexOf(at) + (e.key === 'ArrowRight' ? 1 : -1);
      selectTab(TABS[(i + TABS.length) % TABS.length], true);
      e.preventDefault();
    });
    $('apply-list').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.apply-btn');
      if (b) applyChange(b.getAttribute('data-uid'));
    });
    $('ea-list').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.ea-act');
      if (b) decide(b.getAttribute('data-uid'), b.getAttribute('data-d'), b.getAttribute('data-i'));
    });
    $('everyone-search').addEventListener('input', filterEveryone);
    $('btn-export').addEventListener('click', exportXlsx);
  }

  function init() {
    A.requirePerm('members').then(function (profile) {
      if (!profile) return null;
      me = profile;
      A.initNav(profile);
      return P.loadSettings().then(function (s) {
        S = s;
        current = P.currentTerm();
        wire();
        return load();
      });
    }).catch(loadFailed);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
