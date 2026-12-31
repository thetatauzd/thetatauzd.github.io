/**
 * The Brother updates screen (brother-updates.html), for admins and holders of the members capability. It works on the
 * newest update window's term (updateWindows) and reads that term's updates, officer marks, Early Alumnus decisions,
 * member records and profiles (PortalMembers.loadTerm). It shows:
 *   - the counts: sent, not sent yet, Early Alumnus requests to decide, status changes;
 *   - tab Status:
 *       the status changes. Before the term starts: exactly the ones Start applies (OpsCore.startStatusChanges, as the
 *       Start preview), nothing to do here. While it is the current term: the ones still to apply
 *       (OpsCore.statusesToApply: an update or an approval dated after his last status change); Apply is admin only and
 *       goes through PortalOps.saveUser with the applied mark (updateMarks appliedAt, appliedBy) in the same update.
 *       Both need the status history; without it the list says it cannot be read with his access. "Graduating" before
 *       the graduation term on his profile is flagged (OpsCore.alumniBeforeGrad).
 *       The Early Alumnus requests: Approve for admins and holders of members and finance, Deny for admins and members
 *       holders; after a decision only an admin can change it. OpsCore.earlyAlumDecision builds the decision and its
 *       ledger entries for ONE update; when an admin approves in the current term his status (Alumni) goes in that same
 *       update through PortalOps.saveUser. If his dues were already paid nothing is reversed and the page says what the
 *       Treasurer must do. A denial after an approval says when he has no dues charge in the term at all (approved
 *       before the dues were charged, which leaves out an approved Early Alumnus), so the Treasurer charges them.
 *       Everyone's status now, what his update says (with a link to change it for him while the window is open), and
 *       what comes next.
 *   - tab Sent: everybody who sent one, the last one first, with the day, the answer and who entered it for them;
 *   - tab Not sent yet, with a link to fill one in for him while the window is open;
 *   - tab Brother List ("Changes for the Brother List"), read when the tab is first opened: for each brother who sent an
 *     update, OpsCore.brotherListDiff of his record and profile against his Brother List row (PortalRoster.rowsFor,
 *     RosterGateway.gs), a box per cell, ticked (unticked, and flagged, when his row carries another brother's name:
 *     OpsCore.listNameMatches); "Update Brother List (N selected)" sends the ticked cells with the name each row
 *     showed (PortalRoster.updateRows), shows each cell's result, and records what was written in
 *     updateMarks/{T}/{uid}/brotherList (sentAt, sentBy, sentByName of the last send; fields: every field written this
 *     term, field by field, so an earlier send stays). Until the owner deploys version 2 of the script, the tab says so
 *     and writes nothing;
 *   - Export to Excel (every update with his info; text that a spreadsheet could run is made safe, OpsCore.sheetCell).
 * A read that is refused or fails (the rules for these nodes may not be published yet) shows a plain "cannot be read"
 * line, never a count or a list that looks real. Every value a brother typed is escaped before it goes in the page.
 * A tab can stay open for days, so Apply and the Early Alumnus decisions read his data and the current term again
 * before the confirm and again before the write (a decision that writes money also reads his ledger again after the
 * confirm), and refuse ("... changed since this page loaded. Reload the page.") when any of it changed.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth, P = global.PortalOps, M = global.PortalMembers, R = global.PortalRoster;
  var esc = C.esc;
  var TREASURER = 'Dues already paid: reverse the payment and the charge on the Treasurer page, then refund or record it.';
  var STALE_STATUS = 'This status changed since the page loaded. Reload the page.';
  var STALE_EA = 'This Early Alumnus request or decision changed since the page loaded. Reload the page.';
  var WHY = { update: 'from the update', graduated: 'graduation passed', 'early alumnus': 'Early Alumnus approved' };
  var TABS = ['status', 'sent', 'notsent', 'list'];

  var me = null, S = null, current = null;
  var T = null, windows = {}, dir = {}, data = null, history = null, historyDenied = false, ledger = null;
  var phase = null;   // 'before': T has not started; 'during': T is the current term; 'after': a later term has started
  var busy = false;         // a decision, an Apply or a refresh is running
  var refreshing = false;   // a refresh: the Brother List is neither read nor sent until it is done
  var WAIT = 'Refreshing. Try again in a moment.';
  var SAVING = 'Something is still being saved. Try again in a moment.';
  var untick = {};          // the boxes of the Brother List tab that were unticked by hand, by listKey: they stay so when the list is read again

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

  /**
   * Rejects when another semester has started since this page loaded, or when nothing answers (PortalOps.requireSameTerm), so a
   * tab left open across Start (or a later term's Start) never decides or applies by the old phase. Asked before anything
   * else, because it alone gives up without a connection.
   */
  function sameTermNow() { return P.requireSameTerm(current); }

  /** A value as text with its keys sorted, so two reads of the same ledger compare equal whatever the key order. */
  function canon(v) {
    if (v === null || v === undefined || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
  }

  // ── Loading ──

  /** Reads everything and draws it. before: called when it is all in, just before the lists are drawn again. */
  function load(before) {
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
        phase !== 'after' ? readOrDenied('statusHistory') : null,
        A.hasPerm(me, 'finance') ? readOrDenied('ledger/' + T) : null
      ]).then(function (r2) {
        data = r2[0];
        history = r2[1] && !r2[1].denied ? (r2[1].val || {}) : null;
        historyDenied = !!(r2[1] && r2[1].denied);
        ledger = r2[2] && !r2[2].denied ? (r2[2].val || {}) : null;
        if (!canRead('updates')) return unreadable('The ' + C.termName(T) + ' updates cannot be read yet, so there is nothing to show here. Everything else in the portal works as usual.');
        if (before) before();
        render();
      });
    });
  }

  /** When each update was sent, by uid. */
  function sentTimes() {
    var out = {};
    Object.keys((data && data.updates) || {}).forEach(function (uid) { if (hasUpdate(data.updates[uid])) out[uid] = String(data.updates[uid].submittedAt || ''); });
    return out;
  }

  /**
   * Refresh, and "Check the Brother List again": reads the updates again, so what was sent since the page opened is there. The tab, the
   * search and a meeting date that is being filled in stay. The Brother List is worked out from the updates, so it is read again too: now
   * when its tab is open, else when it opens. `line`: the status line that says what came in. The semester is asked first, because that
   * alone gives up without a connection (requireSameTerm); one that has started meanwhile is no reason to stop here.
   */
  function refresh(line) {
    if (busy || listBusy) return setStatus(line, SAVING);
    var btn = $('btn-refresh'), old = sentTimes(), dates = {};
    busy = refreshing = true;
    btn.textContent = 'Refreshing\u2026';
    setStatus(line, '');
    renderListBar();
    sameTermNow().then(null, function (err) { if (!err || !err.started) throw err; }).then(function () { return P.loadSettings(true); }).then(function (s) {
      S = s;
      current = P.currentTerm();
      return load(function () { $('ea-list').querySelectorAll('.ea-date').forEach(function (d) { if (d.value) dates[d.getAttribute('data-uid')] = d.value; }); });
    }).then(function () {
      $('ea-list').querySelectorAll('.ea-date').forEach(function (d) { var v = dates[d.getAttribute('data-uid')]; if (v) d.value = v; });
      var now = sentTimes(), n = Object.keys(now).filter(function (uid) { return now[uid] !== old[uid]; }).length;
      if (bl && bl.items) bl.items.forEach(function (it) { if (it.nameOk) it.changes.forEach(function (c) { untick[listKey(it.uid, c)] = !c.ticked; }); });
      bl = null;
      setStatus(line, n ? plural(n, 'new update') + '.' : 'No new updates.', 'success');
    }).catch(function () { setStatus(line, 'Could not refresh. Check your connection and try again.', 'error'); })
      .then(function () {
        busy = refreshing = false;
        btn.textContent = 'Refresh';
        ['apply-status', 'ea-status'].forEach(function (id) { if ($(id).textContent === WAIT) setStatus(id, ''); });
        // Also after a refresh that failed: its tab can have been opened for the first time meanwhile.
        if (!bl && $('tab-list').getAttribute('aria-selected') === 'true') loadList(line === 'list-status');
        renderListBar();
      });
  }

  /** An Apply or a decision is over, saved or not. */
  function free() {
    busy = false;
    ['export-status', 'list-status'].forEach(function (id) { if ($(id).textContent === SAVING) setStatus(id, ''); });
  }

  /**
   * The status changes this screen lists, or null when they cannot be worked out (a part could not be read, the status
   * history among them, or a later term has started). Before the term starts: exactly what Start will apply
   * (OpsCore.startStatusChanges, as the Start preview). During it: what is still to apply.
   */
  function changeList() {
    if (phase === 'after' || !canRead('profiles') || !canRead('earlyAlum') || !canRead('marks') || !history) return null;
    if (phase === 'before') return C.startStatusChanges(dir, data.updates, data.profiles, data.earlyAlum, data.marks, history, T);
    return C.statusesToApply(C.statusChanges(dir, data.updates, data.profiles, data.earlyAlum, T), data.updates, data.earlyAlum, data.marks, history);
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
    renderSent();
    renderNotSent();
  }

  function renderWindow() {
    // T is the newest window's term, so OpsCore.windowState agrees with windowOpen(); a window whose times cannot be read says so, never "closed".
    var w = windows[T] || {}, state = C.windowState(w, Date.now());
    var head = 'Update window: opens ' + (w.opensAt ? C.fmtDate(w.opensAt) : 'on a day not recorded');
    var line = state === 'unreadable' ? head + '. Its open and close times cannot be read, so brothers are not asked.' : head + ', ' + state + '.';
    if (phase === 'before') line += ' ' + C.termName(T) + ' has not started: Start on Semester Setup applies the statuses.';
    if (phase === 'after') {
      // Semester Setup's card opens only the window of the term after the current one (OpsCore.nextTerm), so a term
      // that started without its own window can never get one: name the window the officer can still open.
      var nx = C.nextTerm(current);
      line += ' ' + C.termName(current) + ' started without its own update window' + (nx ? ', and Semester Setup opens only the next semester\'s: open the ' +
        C.termName(nx) + ' window there before ' + C.termName(nx) + ' starts.' : '.');
      if (state === 'open now') line += ' Until a later window opens, a brother who has not sent a ' + C.termName(T) + ' update is still asked for it.';
    }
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
    else if (!changes) hint = historyDenied || !canRead('marks')
      ? 'The status history cannot be read with your access, so the ' + (phase === 'before' ? 'changes at Start' : 'changes to apply') + ' cannot be listed here. An admin sees them.'
      : 'Part of the updates cannot be read yet, so the status changes cannot be worked out.';
    else if (phase === 'before') hint = 'Start on Semester Setup applies these when ' + C.termName(T) + ' starts. Nothing to do here.';
    else hint = 'Each one comes from an update sent, or an Early Alumnus approval, after the last status change.' +
      (isAdmin() ? ' Apply changes the status and logs it in the status history.' : ' An admin applies them.');
    $('apply-hint').textContent = hint;
    if (!changes) { $('apply-list').innerHTML = ''; return; }
    $('apply-list').innerHTML = changes.length ? changes.map(function (c) {
      // "Graduating" before the graduation term on his profile: leaving early is an Early Alumnus vote (as the Start preview shows it)
      var grad = C.alumniBeforeGrad(c, data.profiles[c.uid], T);
      var meta = '<span>Now ' + esc(statusLabel(c.from)) + '</span><span>' + esc(C.cap(WHY[c.why] || c.why)) + (c.since ? ' ' + esc(C.shortDate(new Date(c.since))) : '') + '</span>';
      var note = grad ? '<p class="stack-row-note">The profile says graduation is in ' + esc(C.termName(grad)) + '. Leaving before graduation is an Early Alumnus vote with its fee: check with the brother before ' + (phase === 'before' ? 'Start' : 'you apply it') + '.</p>' : '';
      var btn = phase === 'during' && isAdmin() ? '<div class="bu-actions"><button type="button" class="btn apply-btn" data-uid="' + esc(c.uid) + '">Apply</button></div>' : '';
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(c.uid) + '</span><span class="stack-row-key">' + pill(statusLabel(c.to), grad ? 'warn' : 'info') + '</span></div>' +
        '<div class="stack-row-meta">' + meta + '</div>' + note + btn + '</li>';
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
    return C.termName(T) + ' dues are still charged: reverse them on the Treasurer page if they are no longer owed.';
  }

  function eaForm(i, uid, buttons) {
    return '<div class="ea-form"><label class="field-label" for="ea-date-' + i + '">Meeting date</label>' +
      '<input type="date" class="field ea-date" id="ea-date-' + i + '" data-uid="' + esc(uid) + '" max="' + today() + '">' +
      '<div class="bu-actions">' + buttons.map(function (b) {
        return '<button type="button" class="btn ' + b.cls + ' ea-act" data-uid="' + esc(uid) + '" data-i="' + i + '" data-d="' + b.d + '">' + b.label + '</button>';
      }).join('') + '</div></div>';
  }

  function renderEa(reqs) {
    var hint;
    if (!reqs) hint = 'The Early Alumnus decisions cannot be read yet, so the requests are not listed.';
    else if (phase === 'after') hint = 'A later semester has started, so these can no longer be decided here.';
    else hint = 'After the chapter votes, enter the meeting date and record the result. Approving charges the Early Alumnus fee and reverses the unpaid ' +
      C.termName(T) + ' dues in the same step.' + (canApprove() ? '' : ' It writes money, so only admins and finance holders can approve. You can record a denial.');
    $('ea-hint').textContent = hint;
    if (!reqs) { $('ea-list').innerHTML = ''; return; }
    $('ea-list').innerHTML = reqs.length ? reqs.map(function (row, i) {
      var r = row.record, uid = row.uid, approved = r && r.decision === 'approved';
      var key = r ? pill(approved ? 'Approved' : 'Denied', approved ? 'good' : 'bad') : pill('To decide', 'warn');
      var meta = [];
      if (row.requestedAt) meta.push('Asked ' + C.shortDate(new Date(row.requestedAt)));
      meta.push('Now ' + statusLabel((dir[uid] || {}).status));
      if (r) meta.push('Meeting ' + C.fmtDate(r.meetingDate));
      if (r && r.decidedByName) meta.push('By ' + r.decidedByName);
      var notes = '';
      if (r && !row.asked) notes += '<p class="stack-row-note">The update no longer asks for Early Alumnus.</p>';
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
    return (up.status ? statusLabel(up.status) : 'Sent') + (up.submittedAt ? ', ' + C.shortDate(new Date(up.submittedAt)) : '') + (up.earlyAlum === true ? ' · Early Alumnus asked' : '');
  }

  /** The update form for somebody else, with what they sent in it. */
  function formLink(uid, label) { return '<a class="tap" href="update?uid=' + esc(encodeURIComponent(uid)) + '">' + label + '</a>'; }
  /** What was sent can be corrected while the window is open, for the statuses the form asks for an answer (update.js): not for Alumni. */
  function canChange(uid) { return hasUpdate(data.updates[uid]) && C.mustSendUpdate({ status: (dir[uid] || {}).status || 'active' }, windows[T], null, Date.now()); }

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
        '<td data-label="Update"><span style="white-space:normal;">' + esc(sentText(uid)) + (canChange(uid) ? ' ' + formLink(uid, 'Change it') : '') + '</span></td><td data-label="' + esc(nextLabel) + '">' + esc(next) + '</td></tr>';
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

  /** The officer who entered it for them, or ''. The mark stays when they send it again themselves (then it is older than the update) and gets a later time when an officer corrects only a phone number. */
  function enteredBy(uid) {
    var mk = data.marks[uid] || {}, up = data.updates[uid] || {};
    return mk.enteredBy && mk.enteredAt >= up.submittedAt ? mk.enteredByName || 'an officer' : '';
  }

  /** Who has sent one, the newest first: the status they answered, the day, and what an officer has to know about it. */
  function renderSent() {
    var at = {}, list = everyoneUids().filter(function (uid) { return hasUpdate(data.updates[uid]); });
    list.forEach(function (uid) { var d = Date.parse(data.updates[uid].submittedAt); at[uid] = isNaN(d) ? 0 : d; });
    list = list.map(function (uid, i) { return { uid: uid, i: i }; })   // the same moment, or none: by name
      .sort(function (a, b) { return at[b.uid] - at[a.uid] || a.i - b.i; }).map(function (x) { return x.uid; });
    $('sent-list').innerHTML = list.length ? list.map(function (uid) {
      var up = data.updates[uid], now = (dir[uid] || {}).status || 'active';
      var meta = ['Sent ' + (at[uid] ? C.shortDate(new Date(up.submittedAt)) : 'on a day not recorded')];
      if (up.earlyAlum === true) meta.push('Asks for Early Alumnus');
      if (up.status && up.status !== now) meta.push('Now ' + statusLabel(now));
      if (enteredBy(uid)) meta.push('Entered by ' + enteredBy(uid));
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(uid) + '</span><span class="stack-row-key">' + pill(statusLabel(up.status || now)) + '</span></div>' +
        '<div class="stack-row-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') +
        (canChange(uid) ? '<span>' + formLink(uid, 'See or change it') + '</span>' : '') + '</div></li>';
    }).join('') : '<li class="section-empty">Nobody has sent an update yet.</li>';
  }

  function renderNotSent() {
    var list = C.updateNotSent(dir, data.updates), open = windowOpen();
    $('notsent-hint').textContent = !list.length ? '' : (open ? 'Somebody cannot send it? Fill it in for them; it is marked as entered by you.' : 'The window is not open, so these cannot be filled in here yet.');
    $('notsent-list').innerHTML = list.length ? list.map(function (uid) {
      var link = open ? '<div class="bu-actions">' + formLink(uid, 'Fill in for them') + '</div>' : '';
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(uid) + '</span><span class="stack-row-key">' + pill(statusLabel((dir[uid] || {}).status)) + '</span></div>' + link + '</li>';
    }).join('') : '<li class="section-empty">Everyone asked has sent an update.</li>';
  }

  // ── Apply a status change (admin) ──

  /**
   * His status change as the database holds it now: users/{uid}/status, statusHistory/{uid}, updateMarks/{T}/{uid},
   * updates/{T}/{uid} and earlyAlum/{T}/{uid} read again, through the same OpsCore rules as the list. null when
   * nothing is to apply. A refused or failed read rejects, and so does a current term that moved (sameTermNow).
   */
  function freshChange(uid) {
    return sameTermNow().then(function () {
      return readNow(['users/' + uid + '/status', 'statusHistory/' + uid, 'updateMarks/' + T + '/' + uid, 'updates/' + T + '/' + uid, 'earlyAlum/' + T + '/' + uid]);
    }).then(function (v) {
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
    if (refreshing) return setStatus('apply-status', WAIT);
    if (busy || !isAdmin() || phase !== 'during') return;
    var listed = (changeList() || []).filter(function (x) { return x.uid === uid; })[0];
    if (!listed) return;
    busy = true;
    setStatus('apply-status', 'Checking…');
    // A tab left open must never undo a status changed since it loaded: read again before the confirm, and again
    // after it (it may have stayed open), and refuse when the change is gone or different.
    freshChange(uid).then(function (c) {
      if (!sameChange(c, listed)) throw new Error(STALE_STATUS);
      if (!global.confirm('Change ' + name(uid) + ' from ' + statusLabel(c.from) + ' to ' + statusLabel(c.to) + '? It is logged in the status history.')) { setStatus('apply-status', ''); return null; }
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
      .then(free);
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
    if (refreshing) return setStatus('ea-status', WAIT);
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
    // request, since the page loaded refuses it: read again before the confirm and again after it. The current term is
    // read again both times too (the phase decides his status and the confirm's words), and his ledger again after the
    // confirm: a payment recorded while it was open would otherwise have his now paid dues reversed.
    var seenLedger = null;
    sameTermNow().then(function () { return freshEa(uid); }).then(function (f) {
      if (!sameEa(f, row)) throw new Error(STALE_EA);
      return needLedger ? P.loadTermFacts(T, ['ledger']).then(function (all) {
        P.requireReadable(all, ['ledger']);
        seenLedger = canon((all.ledger || {})[uid] || null);   // before earlyAlumDecision reads (and may stamp) it
        return all;
      }) : null;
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
      return Promise.all([freshEa(uid), sameTermNow(), needLedger ? readNow(['ledger/' + T + '/' + uid]) : null]).then(function (r) {
        if (!sameEa(r[0], row)) throw new Error(STALE_EA);
        if (needLedger && canon(r[2][0] || null) !== seenLedger) throw new Error('The ' + C.termName(T) + ' charges or payments changed since this page read them. Reload the page.');
        var write = statusNow ? P.saveUser(uid, { status: 'alumnus' }, me, out.writes) : P.db.ref().update(out.writes);
        return write.then(function () {
          P.logChange(current, 'earlyAlum', uid, name(uid) + ': Early Alumnus ' + decision + ' (' + C.termName(T) + ', meeting ' + meeting + ')', me);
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
      .then(free);
  }

  /** The confirm's line on his chapter dues when they are reversed: what he owed on them, late fees and waivers named. */
  function duesLine(d, t) {
    if (!(d.owed > 0.005)) return 'It reverses the ' + t + ' dues charge of ' + C.money(d.amount) + ', which was waived, so the amount owed does not change.';
    var parts = [];
    if (d.lateFee > 0.005) parts.push('plus ' + C.money(d.lateFee) + ' in late fees');
    if (d.waived > 0.005) parts.push('less ' + C.money(d.waived) + ' waived');
    return 'It reverses the unpaid ' + t + ' dues of ' + C.money(d.owed) + (parts.length ? ' (' + C.money(d.amount) + ' ' + parts.join(', ') + ')' : '') + '.';
  }

  /** What the confirm says: the decision, the money and the status. */
  function decisionLines(uid, decision, meeting, prior, out, statusNow) {
    var t = C.termName(T), lines = [];
    if (decision === 'approved') {
      lines.push('Approve Early Alumnus for ' + name(uid) + ' (meeting ' + C.fmtDate(meeting) + ')?');
      lines.push(out.fee ? 'This charges the Early Alumnus fee of ' + C.money(out.fee.amount) + ', due ' + C.fmtDate(out.fee.dueDate) + '.' : 'The Early Alumnus fee is $0, so no fee is charged.');
      if (out.duesReversal && out.dues) lines.push(duesLine(out.dues, t));
      else if (out.duesKept) lines.push(TREASURER);
      else lines.push('There is no ' + t + ' dues charge, so nothing is reversed.');
      var others = out.otherDues || [];
      if (others.length) {
        lines.push('The ' + (others.length === 1 ? 'charge ' : 'charges ') + others.map(function (o) { return o.item + ' (' + C.money(o.owed) + ' owed)'; }).join(', ') +
          (others.length === 1 ? ' stays' : ' stay') + ': only the ' + t + ' chapter dues are reversed here. Reverse ' + (others.length === 1 ? 'it' : 'them') +
          ' on the Treasurer page if ' + (others.length === 1 ? 'it is' : 'they are') + ' no longer owed.');
      }
      lines.push(statusNow ? 'The status becomes Alumni now.' : (phase === 'before' ? 'The status becomes Alumni when ' + t + ' starts.' : 'An admin applies the status (Alumni) under Status changes to apply.'));
    } else {
      lines.push('Record a denial for ' + name(uid) + ' (meeting ' + C.fmtDate(meeting) + ')?');
      if (out.feeReversal) lines.push('This reverses the unpaid Early Alumnus fee.');
      if (out.duesStayReversed) lines.push('The ' + t + ' dues charge is reversed and stays reversed: charge the dues again on the Treasurer page if they are owed.');
      if (prior && prior.decision === 'approved') lines.push('If the status was changed to Alumni, set it again on User Management.');
      if (noDues(out)) lines.push('There is no ' + t + ' dues charge: if dues are owed, charge them on the Treasurer page once the status pays them.');
    }
    return lines;
  }

  /**
   * A denial after an approval, in the current term, and he has no dues charge in it at all: Charge dues leaves out an
   * approved Early Alumnus, so one approved before that owes none now unless the Treasurer charges them.
   */
  function noDues(out) { return !!out.noDuesCharge && phase === 'during'; }

  function doneLine(uid, decision, out, statusNow) {
    if (decision === 'denied') return 'Recorded: ' + name(uid) + ' is denied Early Alumnus.' + (out.feeReversal ? ' The Early Alumnus fee is reversed.' : '') +
      (noDues(out) ? ' There is no ' + C.termName(T) + ' dues charge: charge the dues on the Treasurer page if they are owed.' : '');
    return 'Recorded: ' + name(uid) + ' is approved for Early Alumnus.' + (out.fee ? ' The fee of ' + C.money(out.fee.amount) + ' is charged.' : '') +
      (out.duesReversal ? ' The unpaid dues are reversed.' : '') + (statusNow ? ' The status is now Alumni.' : '') +
      (phase === 'before' && (out.fee || out.duesReversal) ? ' The ' + C.termName(T) + ' entries show on the Treasurer page once ' + C.termName(T) + ' starts.' : '');
  }

  // ── Changes for the Brother List (RosterGateway rowsFor and updateRows) ──

  var LIST_LABEL = { major: 'Major', minor: 'Minor', graduation: 'Graduation', phone: 'Phone', schoolEmail: 'School email', personalEmail: 'Personal email' };
  var LIST_RESULT = {
    updated: ['Updated', 'good'],
    same: ['Already the same', 'info'],
    'changed since': ['Changed since you looked: not written', 'warn'],
    'no column': ['No column for it: not written', 'warn'],
    'bad value': ['Not a value the Brother List takes: not written', 'warn'],
    formula: ['A formula on the Brother List: not written', 'warn'],
    refused: ['The Brother List refused it: not written', 'warn'],
    dropped: ['Not written: the list still shows the old value', 'bad']
  };
  var NO_ROSTER = 'The page could not load its Brother List code. Reload the page and try again.';
  var bl = null;          // the tab, once opened: { state: 'unread'|'loading'|'old'|'error'|'ready'|'sent', items, notes, sent, missing, msg }
  var listBusy = false;
  function listKey(uid, c) { return [uid, c.field, c.to].join('|'); }

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function byName(a, b) { var x = name(a.uid).toLowerCase(), y = name(b.uid).toLowerCase(); return x < y ? -1 : x > y ? 1 : (a.uid < b.uid ? -1 : 1); }

  /** Who the tab checks: every brother who sent an update for T. Pledges are left out: no roll number until initiation. */
  function listSenders() {
    return everyoneUids().filter(function (uid) { return hasUpdate(data.updates[uid]) && (dir[uid] || {}).status !== 'pnm'; });
  }

  /**
   * Reads the Brother List rows of the senders and works out the changes. The script's version comes first: an older
   * live copy has no rowsFor, so the tab says it needs the new version and asks it nothing more. A roll number is
   * asked as OpsCore.rollKey (its first number, as the rest of the portal reads it). Rolls that cannot be matched to
   * one row (none on his account, one the Brother List cannot hold, one another portal account also has, none or 2+
   * rows on the list) are listed as notes and never sent. A row whose name is not his (OpsCore.listNameMatches) is
   * offered with its boxes unticked and a warning. keepLine: what the status line says stays.
   */
  function loadList(keepLine) {
    if (listBusy || refreshing) return;
    if (!keepLine) setStatus('list-status', '');
    if (['records', 'profiles', 'marks'].some(function (p) { return !canRead(p); })) {
      bl = { state: 'unread', msg: 'Part of the updates cannot be read yet, so the changes for the Brother List cannot be worked out.' };
      return renderList();
    }
    if (!R || typeof R.version !== 'function' || typeof R.rowsFor !== 'function') {
      bl = { state: 'error', msg: NO_ROSTER };
      return renderList();
    }
    var notes = [], ask = [], accounts = {};
    Object.keys(dir).forEach(function (uid) {   // every portal account's roll, senders or not: two accounts with one roll are never sent
      var k = C.rollKey((dir[uid] || {}).rollNumber);
      if (k) accounts[k] = (accounts[k] || 0) + 1;
    });
    listSenders().forEach(function (uid) {
      var roll = String((dir[uid] || {}).rollNumber || '').trim(), key = C.rollKey(roll);
      if (!roll) return notes.push({ uid: uid, text: 'No roll number on the portal account, so it cannot be matched to a Brother List row.' });
      if (!/^[0-9]{1,6}$/.test(key)) return notes.push({ uid: uid, text: 'The roll number on the portal account is not one the Brother List can hold, so nothing is sent. Fix it on User Management.' });
      if (accounts[key] > 1) return notes.push({ uid: uid, text: 'Another portal account has roll number ' + key + ', so nothing is sent. Fix it on User Management.' });
      ask.push({ uid: uid, roll: key });
    });
    bl = { state: 'loading', items: [], notes: notes, sent: [], missing: [] };
    listBusy = true;
    renderList();
    R.version().then(function (v) {
      if (v < R.LIST_VERSION) { var e = new Error(R.OLD_SCRIPT); e.code = 'old-script'; throw e; }
      return ask.length ? R.rowsFor(ask.map(function (x) { return x.roll; })) : [];
    }).then(function (rows) {
      var byRoll = {};
      rows.forEach(function (r) { if (r && typeof r === 'object' && typeof r.roll === 'string') byRoll[r.roll] = r; });
      ask.forEach(function (x) {
        var row = byRoll[x.roll];
        if (!row) return notes.push({ uid: x.uid, text: 'The Brother List script did not answer for roll #' + x.roll + '. Check the Brother List again.' });
        if (row.result === 'ambiguous') return notes.push({ uid: x.uid, text: 'Roll #' + x.roll + ' is on ' + (Number(row.count) || 2) + ' rows of the Brother List, so nothing is sent. Fix the roll numbers there.' });
        if (row.result === 'bad roll') return notes.push({ uid: x.uid, text: 'The Brother List script cannot match roll #' + x.roll + ', so nothing is sent.' });
        if (row.found !== true) return notes.push({ uid: x.uid, text: 'Roll #' + x.roll + ' is not on the Brother List.' });
        (Array.isArray(row.missing) ? row.missing : []).forEach(function (f) { if (LIST_LABEL[f] && bl.missing.indexOf(f) === -1) bl.missing.push(f); });
        var mark = (data.marks[x.uid] || {}).brotherList;
        mark = mark && typeof mark === 'object' && mark.sentAt ? mark : null;
        var diff = C.brotherListDiff(data.records[x.uid], data.profiles[x.uid], row);
        if (diff.length) {
          var listName = typeof row.name === 'string' ? row.name : String(row.name == null ? '' : row.name);
          var his = C.listNameMatches(name(x.uid), listName);   // another brother's name: a mistyped roll, so nothing starts ticked
          bl.items.push({ uid: x.uid, roll: x.roll, listName: listName, nameOk: his, mark: mark, result: null, count: 0,
            changes: diff.map(function (d) { return { field: d.field, from: d.from, to: d.to, ticked: his && !untick[listKey(x.uid, d)], result: null }; }) });
        } else if (mark) {
          bl.sent.push({ uid: x.uid, mark: mark });
        }
      });
      bl.items.sort(byName);
      bl.notes.sort(byName);
      bl.sent.sort(byName);
      bl.state = 'ready';
    }, function (err) {
      bl.state = err && err.code === 'old-script' ? 'old' : 'error';
      bl.msg = err && err.code === 'old-script' ? R.OLD_SCRIPT : ((err && err.message) || 'Could not read the Brother List.');
    }).then(function () { listBusy = false; renderList(); });
  }

  function ticked() {
    var n = 0;
    ((bl && bl.items) || []).forEach(function (it) { it.changes.forEach(function (c) { if (c.ticked) n++; }); });
    return n;
  }

  /** The send button's count and the two buttons' visibility. */
  function renderListBar() {
    var st = bl ? bl.state : '', n = ticked(), send = $('btn-list-send');
    send.textContent = 'Update Brother List (' + n + ' selected)';
    send.disabled = listBusy || refreshing || st !== 'ready' || !n;
    $('btn-refresh').disabled = listBusy || refreshing;
    $('btn-list-load').disabled = refreshing;
    show('btn-list-send', st === 'ready' && bl.items.length > 0);
    show('btn-list-load', !listBusy && (st === 'ready' || st === 'sent' || st === 'error' || st === 'old'));
  }

  function changeHtml(it, i, c, j) {
    var res = c.result && LIST_RESULT[c.result], chip = '';
    if (res) chip = pill(res[0], res[1]);
    else if (bl.state === 'sent' && !it.result) chip = c.ticked ? pill('No answer: check again', 'warn') : pill('Not ticked: not sent');
    var from = c.from ? '<span class="bl-from">' + esc(c.from) + '</span>' : '<span class="bl-from bl-empty">empty</span>';
    return '<li class="bl-change"><label class="check-line bl-field"><input type="checkbox" class="bl-tick" data-i="' + i + '" data-j="' + j + '"' +
      (c.ticked ? ' checked' : '') + (bl.state !== 'ready' || listBusy ? ' disabled' : '') + '><span class="bl-text"><span class="bl-name">' + esc(LIST_LABEL[c.field] || c.field) +
      '</span> ' + from + ' <span class="bl-to-word">to</span> <span class="bl-to">' + esc(c.to) + '</span></span></label>' + (chip ? '<div class="bl-result">' + chip + '</div>' : '') + '</li>';
  }

  function itemHtml(it, i) {
    var key = '';
    if (it.result === 'not found') key = pill('Not on the list now: not written', 'bad');
    else if (it.result === 'ambiguous') key = pill('On ' + (it.count || 2) + ' rows now: not written', 'bad');
    else if (it.result === 'changed since') key = pill('Another name on the row now: not written', 'bad');
    else if (!it.nameOk) key = pill('Another name on the list', 'warn');
    var meta = ['On the Brother List as ' + (it.listName.trim() || 'no name')];
    if (it.mark) meta.push('Last sent ' + C.shortDate(new Date(it.mark.sentAt)) + (it.mark.sentByName ? ' by ' + it.mark.sentByName : ''));
    return '<li class="stack-row bl-row" data-uid="' + esc(it.uid) + '"><div class="stack-row-head"><span class="stack-row-title">' + who(it.uid) + '</span>' +
      (key ? '<span class="stack-row-key">' + key + '</span>' : '') + '</div><div class="stack-row-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>' +
      (it.nameOk ? '' : '<p class="stack-row-note bl-warn">This Brother List row has another name. Its boxes start unticked: tick a box only if it is the right brother.</p>') +
      '<ul class="bl-fields">' + it.changes.map(function (c, j) { return changeHtml(it, i, c, j); }).join('') + '</ul></li>';
  }

  function renderList() {
    var st = bl.state, body = '';
    $('list-hint').textContent = st === 'loading' ? 'Reading the Brother List…' : (st === 'ready' || st === 'sent'
      ? 'Each change compares the update with the row on the Brother List. Untick anything that should not go there, then update. Only the ticked cells are written, and only where the Brother List still shows what you see here.'
      : '');
    $('list-msg').textContent = st === 'unread' || st === 'old' || st === 'error' ? bl.msg : '';
    show('list-msg', st === 'unread' || st === 'old' || st === 'error');
    if (st === 'ready' || st === 'sent') {
      if (bl.missing.length) body += '<p class="card-note">The Brother List has no column for ' + esc(bl.missing.map(function (f) { return LIST_LABEL[f]; }).join(', ')) + ', so it is left out.</p>';
      body += bl.items.length ? '<ul class="stack-list bl-list" id="list-items">' + bl.items.map(itemHtml).join('') + '</ul>'
        : '<p class="section-empty">Nothing to change: every update sent matches the Brother List' + (bl.notes.length ? ', apart from those below.' : '.') + '</p>';
      if (bl.notes.length) {
        body += '<h3 class="bl-sub">Not matched</h3><ul class="stack-list bl-notes">' + bl.notes.map(function (n) {
          return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(n.uid) + '</span></div><p class="stack-row-note">' + esc(n.text) + '</p></li>';
        }).join('') + '</ul>';
      }
      if (bl.sent.length) {
        body += '<h3 class="bl-sub">Already sent</h3><ul class="stack-list bl-sent">' + bl.sent.map(function (x) {
          var fields = Object.keys(x.mark.fields || {}).filter(function (f) { return LIST_LABEL[f]; }).map(function (f) { return LIST_LABEL[f]; });
          return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who(x.uid) + '</span><span class="stack-row-key">' + pill('Sent', 'good') + '</span></div>' +
            '<div class="stack-row-meta"><span>' + esc('Last sent ' + C.shortDate(new Date(x.mark.sentAt)) + (x.mark.sentByName ? ' by ' + x.mark.sentByName : '')) + '</span>' + (fields.length ? '<span>' + esc(fields.join(', ')) + '</span>' : '') + '</div></li>';
        }).join('') + '</ul>';
      }
    }
    $('list-body').innerHTML = body;
    renderListBar();
  }

  function onTick(e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains('bl-tick') || !bl || bl.state !== 'ready' || listBusy) return;
    var it = bl.items[Number(t.getAttribute('data-i'))], c = it && it.changes[Number(t.getAttribute('data-j'))];
    if (c) c.ticked = !!t.checked;
    renderListBar();
  }

  /**
   * updateMarks/{T}/{uid}/brotherList for each brother with a cell written: sentAt, sentBy (me) and sentByName of this
   * send, and fields/{field} = the value written, all in one update. Each field is its own path, so a field sent
   * earlier this term stays in fields. Resolves with null, or with the error when it was refused.
   */
  function saveListMarks(byUid) {
    var uids = Object.keys(byUid);
    if (!uids.length) return Promise.resolve(null);
    var now = new Date().toISOString(), u = {};
    uids.forEach(function (uid) {
      var base = 'updateMarks/' + T + '/' + uid + '/brotherList/';
      u[base + 'sentAt'] = now;
      u[base + 'sentBy'] = me.uid;
      u[base + 'sentByName'] = myName();
      Object.keys(byUid[uid]).forEach(function (f) { u[base + 'fields/' + f] = byUid[uid][f]; });
    });
    return P.db.ref().update(u).then(function () {
      uids.forEach(function (uid) {
        var mk = data.marks[uid] = data.marks[uid] || {}, old = mk.brotherList && typeof mk.brotherList === 'object' && mk.brotherList.fields;
        var fields = {};
        Object.keys(old && typeof old === 'object' ? old : {}).forEach(function (f) { fields[f] = old[f]; });
        Object.keys(byUid[uid]).forEach(function (f) { fields[f] = byUid[uid][f]; });
        mk.brotherList = { sentAt: now, sentBy: me.uid, sentByName: myName(), fields: fields };
      });
      return null;
    }, function (err) { return err || new Error('refused'); });
  }

  /** What the update did, in one status line. partErr: why a later part was not sent (PortalRoster.updateRows), or null. */
  function listDoneLine(n, people, marksErr, partErr) {
    var parts = ['Updated ' + plural(n.updated, 'cell') + (n.updated ? ' for ' + plural(people, 'brother') : '') + ' on the Brother List.'];
    if (n.same) parts.push(plural(n.same, 'cell') + ' already showed the new value.');
    if (n['changed since']) parts.push(plural(n['changed since'], 'cell') + ' changed on the Brother List since you looked and ' + (n['changed since'] === 1 ? 'was' : 'were') + ' not written: check the Brother List again.');
    if (n['no column']) parts.push(plural(n['no column'], 'cell') + ' had no column on the Brother List.');
    if (n['bad value']) parts.push(plural(n['bad value'], 'cell') + ' ' + (n['bad value'] === 1 ? 'was' : 'were') + ' not written: the Brother List does not take that value (empty, over 200 characters, more than one line, or starting like a formula).');
    if (n.refused) parts.push(plural(n.refused, 'cell') + ' ' + (n.refused === 1 ? 'was' : 'were') + ' refused by the Brother List (a rule or protection on the cell) and ' + (n.refused === 1 ? 'was' : 'were') + ' not written.');
    if (n.dropped) parts.push(plural(n.dropped, 'cell') + ' ' + (n.dropped === 1 ? 'was' : 'were') + ' not written: the Brother List still shows the old value. Most likely the BrotherList tab is locked for regent@thetatauzd.org. In the Sheet, under Data, Protect sheets and ranges, let regent@ edit that tab. Then check the Brother List again here and send once more.');
    if (n.formula) parts.push(plural(n.formula, 'cell') + ' ' + (n.formula === 1 ? 'holds a formula on the Brother List and was' : 'hold a formula on the Brother List and were') + ' not written: change ' + (n.formula === 1 ? 'it' : 'them') + ' there by hand.');
    if (n.rows) parts.push(plural(n.rows, 'brother') + ' no longer matched one row, so nothing was written for ' + (n.rows === 1 ? 'that brother.' : 'them.'));
    if (n.moved) parts.push('The name on ' + plural(n.moved, 'row') + ' changed since you looked, so nothing was written on ' + (n.moved === 1 ? 'it' : 'them') + ': check the Brother List again.');
    if (n.unknown) parts.push(plural(n.unknown, 'cell') + ' got no answer: check the Brother List again.');
    if (partErr) parts.push('The rest was not sent: ' + ((partErr && partErr.message) || 'the Brother List script did not answer.'));
    if (marksErr) parts.push('The page could not record what was sent (' + (/permission/i.test(String(marksErr.message || marksErr.code || '')) ? 'the database refused it' : 'it did not save') + '), so it will not show as sent here.');
    return parts.join(' ');
  }

  /**
   * The rows of every cell the script calls updated, read again: { roll: row }, or null when they cannot be read. A locked
   * tab drops a write without an error, so only what the Brother List shows now counts as written.
   */
  function readBack(results) {
    var rolls = results.filter(function (r) { return r && r.fields && Object.keys(r.fields).some(function (f) { return r.fields[f] === 'updated'; }); }).map(function (r) { return r.roll; });
    if (!rolls.length) return Promise.resolve({});
    return R.rowsFor(rolls).then(function (rows) {
      var out = {};
      rows.forEach(function (r) { if (r && r.found === true) out[r.roll] = r; });
      return out;
    }, function () { return null; });
  }

  /** Sends every ticked cell in one updateRows call, reads the rows back, then shows each cell's result and records what is there. */
  function sendList() {
    if (listBusy || refreshing || !bl || bl.state !== 'ready') return;
    var rows = [], cells = 0;
    bl.items.forEach(function (it) {
      var fields = {}, k = 0;
      it.changes.forEach(function (c) { if (c.ticked) { fields[c.field] = { to: c.to, from: c.from }; k++; } });
      if (k) { rows.push({ roll: it.roll, name: it.listName, fields: fields }); cells += k; }
    });
    if (!cells) return;
    if (!global.confirm('Write ' + plural(cells, 'change') + ' for ' + plural(rows.length, 'brother') + ' to the Brother List? Only the ticked cells are written, and only where the Brother List still shows what this page shows.')) return;
    listBusy = true;
    renderList();
    setStatus('list-status', 'Updating the Brother List…');
    var n = { updated: 0, same: 0, 'changed since': 0, 'no column': 0, 'bad value': 0, formula: 0, refused: 0, dropped: 0, rows: 0, moved: 0, unknown: 0 }, marks = {}, people = 0;
    R.updateRows(rows).then(function (results) {
      return readBack(results).then(function (now) { return { results: results, now: now }; });
    }).then(function (got) {
      var results = got.results, now = got.now, byRoll = {};
      results.forEach(function (r) { if (r && typeof r === 'object' && typeof r.roll === 'string') byRoll[r.roll] = r; });
      bl.items.forEach(function (it) {
        var r = byRoll[it.roll];
        if (!it.changes.some(function (c) { return c.ticked; })) return;
        if (r && (r.result === 'not found' || r.result === 'ambiguous')) { it.result = r.result; it.count = Number(r.count) || 0; n.rows++; return; }
        if (r && r.result === 'changed since') { it.result = r.result; n.moved++; return; }
        var fields = (r && r.fields && typeof r.fields === 'object') ? r.fields : {}, wrote = {}, any = false;
        it.changes.forEach(function (c) {
          if (!c.ticked) return;
          c.result = LIST_RESULT[fields[c.field]] ? fields[c.field] : null;
          if (c.result === 'updated') c.result = !now || !now[it.roll] ? null : (C.sameListCell(c.field, now[it.roll][c.field], c.to) ? 'updated' : 'dropped');
          if (!c.result) n.unknown++; else n[c.result]++;
          if (c.result === 'updated') { wrote[c.field] = c.to; any = true; }
        });
        if (any) { marks[it.uid] = wrote; people++; }
      });
      bl.state = 'sent';
      var partErr = results.error || null;
      return saveListMarks(marks).then(function (marksErr) {
        var bad = marksErr || partErr || n['changed since'] || n['bad value'] || n.formula || n.refused || n.dropped || n.rows || n.moved || n.unknown;
        setStatus('list-status', listDoneLine(n, people, marksErr, partErr), bad ? 'error' : 'success');
      });
    }).catch(function (err) {
      if (err && err.code === 'old-script') { bl.state = 'old'; bl.msg = R.OLD_SCRIPT; setStatus('list-status', ''); return; }
      setStatus('list-status', ((err && err.message) || 'The Brother List could not be updated.') + ' Check the Brother List again to see what it shows now.', 'error');
    }).then(function () { listBusy = false; renderList(); });
  }

  // ── Export to Excel (members and admins: the page is theirs only) ──

  var EXPORT_HEAD = ['Name', 'Roll', 'Status now', 'Sent', 'Status sent', 'Where', 'Company or school', 'Leave date', 'Return date', 'Distance from Columbia',
    'Early Alumnus asked', 'Early Alumnus decision', 'Meeting date', 'Entered by', 'Major', 'Minor', 'Graduation', 'GPA', 'Phone', 'School email',
    'Personal email', 'Birthday', 'LinkedIn', 'Resume link', 'Technical societies', 'Bio'];

  function exportRows() {
    var rows = [EXPORT_HEAD.slice()];
    everyoneUids().forEach(function (uid) {
      var d = dir[uid] || {}, up = hasUpdate(data.updates[uid]) ? data.updates[uid] : {}, away = up.away && typeof up.away === 'object' ? up.away : {};
      var ea = data.earlyAlum[uid] || {}, rec = data.records[uid] || {}, prof = data.profiles[uid] || {};
      rows.push([name(uid), d.rollNumber || '', statusLabel(d.status), up.submittedAt ? C.ymd(new Date(up.submittedAt)) : '', up.status ? statusLabel(up.status) : '',
        away.where, away.org, away.leaveDate, away.returnDate, away.distance, up.earlyAlum === true ? 'Yes' : '', ea.decision ? C.cap(ea.decision) : '', ea.meetingDate,
        C.cap(enteredBy(uid)), prof.major, prof.minor, C.gradText(prof.gradTerm), typeof rec.gpa === 'number' ? rec.gpa : '', rec.phone, rec.schoolEmail,
        rec.personalEmail, rec.birthday, prof.linkedin, prof.resumeUrl, prof.societies, prof.bio].map(C.sheetCell));
    });
    return rows;
  }

  function exportXlsx() {
    if (typeof global.XLSX === 'undefined') return setStatus('export-status', 'The Excel tool is not loaded yet. Try again in a few seconds, or reload the page.', 'error');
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
    if (id === 'list' && !bl) loadList();   // the Brother List is read the first time its tab opens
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
    $('list-body').addEventListener('change', onTick);
    $('btn-list-send').addEventListener('click', sendList);
    $('btn-refresh').addEventListener('click', function () { refresh('export-status'); });
    $('btn-list-load').addEventListener('click', function () { refresh('list-status'); });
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
