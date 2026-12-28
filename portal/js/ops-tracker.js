/**
 * Stats (tracker.html): every member's own tracker, read from the portal database.
 *
 * Standing, demerit history, attendance, dues and fees, service hours and (for PNMs) pledge progress for the
 * current term, computed by OpsCore from the brother's own records with the settings for that term
 * (PortalOps.loadMyFacts). The page does no math of its own.
 *
 * Past terms: the "Past terms" card at the bottom lists each closed term, newest first, and reads them only
 * when it is first opened. A term where the brother has no records gets no row. A row opens tracker?term=F26:
 * the same cards for that term, read only (no excuse, service or pledge parts), with late fees and payment
 * demerits stopped on the local day the term closed. Plain ES5.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, money = C.money, fmtDate = C.fmtDate;
  var TERM_ID = /^[FS]\d{2}$/;
  var me = null, term = null, current = null, facts = null, terms = {};
  var pastLoaded = false;
  var LOAD_FAILED = 'Could not load your stats. Try again in a minute.';
  var siteSettings = null;   // settings as stored; a term's own copy is PortalOps.termSettings(siteSettings, t, terms[t])

  function $(id) { return document.getElementById(id); }
  function pill(text, cls) { return '<span class="chip' + (cls ? ' chip--' + cls : '') + '">' + esc(text) + '</span>'; }
  var cap = C.cap;
  /** "Nov 29": the term is in the page title, so dates drop the year. */
  var day = C.shortDate;
  function standingLabel(s) { return s === 'bad' ? 'Bad standing' : (s === 'warning' ? 'Warning' : 'Good'); }
  function standingCls(s) { return s === 'bad' ? 'bad' : (s === 'warning' ? 'warn' : 'good'); }
  function demeritsWord(n) { return n === 1 ? '1 demerit' : n + ' demerits'; }
  function hoursWord(n) { return n === 1 ? '1 hour' : n + ' hours'; }

  var labelOf = C.termLabel;
  function termLabel(id) { return labelOf(terms[id], id); }
  function carriedLabel(id) { return id ? termLabel(id) : 'the next term'; }

  /** { termId: label } for the timeline's "carried to" wording. */
  function termLabels() {
    var m = {};
    Object.keys(terms).forEach(function (t) { m[t] = termLabel(t); });
    return m;
  }

  function readTerms() {
    return PortalOps.db.ref('terms').once('value').then(function (s) { return s.val() || {}; }).catch(function () { return {}; });
  }

  /** My facts for one term: my records and the settings to compute that term with. */
  function load(t) { return PortalOps.loadMyFacts(t, me.uid); }

  /** Closed terms other than the current one, newest first. */
  function closedTerms() {
    return Object.keys(terms).filter(function (t) {
      return TERM_ID.test(t) && t !== current && C.isClosedTerm(terms[t]);
    }).sort(function (a, b) { return C.termOrder(b, a); });
  }

  /** ?term=X is a past view only when X looks like a term, is not the current term and is closed. Other query keys are ignored. */
  function pastTermFromUrl() {
    var t = new URLSearchParams(global.location.search).get('term');
    return t && TERM_ID.test(t) && t !== current && C.isClosedTerm(terms[t]) ? t : null;
  }

  // ── Full page ──

  function renderTrackerPage(profile) {
    me = profile;
    Promise.all([PortalOps.loadSettings(), readTerms()]).then(function (r) {
      siteSettings = r[0];
      terms = r[1];
      current = PortalOps.currentTerm();
      var past = pastTermFromUrl();
      term = past || current;
      return Promise.all([load(term), past ? readCarried(past) : null]).then(function (got) {
        facts = got[0];
        renderAll(past ? { asOf: C.closeDay(terms[past]), past: true, carried: got[1] } : {});
        if (past) showReadOnly();
        else $('card-past').classList.toggle('hidden', !closedTerms().length);
        $('tracker-status').classList.add('hidden');
        $('tracker-body').classList.remove('hidden');
      });
    }).catch(function (err) {
      console.error('Stats failed', err);   // the details stay in the console; brothers see a plain line
      $('tracker-status').textContent = LOAD_FAILED;
    });
    $('card-past').addEventListener('toggle', function () {
      if (!this.open || pastLoaded) return;
      pastLoaded = true;
      renderPastTerms();
    });
  }

  /** A closed term: say so, and hide everything that asks for something (excuse, service, pledge) and Past terms. */
  function showReadOnly() {
    var banner = $('term-banner');
    banner.innerHTML = esc(termLabel(term)) + ', closed. Read only. <a href="tracker">Back to the current term</a>';
    banner.classList.remove('hidden');
    // The buttons go with their rows, so the excuse hint ("At least 24 hours before") goes too.
    ['link-excuse', 'link-service', 'link-pd'].forEach(function (id) { $(id).parentNode.classList.add('hidden'); });
    $('card-pledge').classList.add('hidden');
    $('card-past').classList.add('hidden');
  }

  /**
   * What Start carried from closed term t for me: rollover/{the next term}/{me}, which Standards may have corrected
   * since. 0 when nothing was carried (away that term, or on pledge rules); null when it could not be read.
   */
  function readCarried(t) {
    var next = Object.keys(terms).filter(function (x) { return TERM_ID.test(x) && C.termOrder(x, t) > 0; }).sort(C.termOrder)[0];
    if (!next) return Promise.resolve(null);
    return PortalOps.db.ref('rollover/' + next + '/' + me.uid).once('value').then(function (s) {
      var r = s.val();
      return r && (!r.from || r.from === t) ? Number(r.points) || 0 : 0;
    }).catch(function () { return null; });
  }

  /** opts.asOf: the day the numbers are computed for (a closed term's close day; now when missing). opts.past: a closed term, with opts.carried from readCarried. */
  function renderAll(opts) {
    opts = opts || {};
    var asOf = opts.asOf, past = !!opts.past, yet = past ? '' : ' yet';
    var S = past ? PortalOps.termSettings(siteSettings, term, terms[term]) : facts.settings, isPnm = past ? C.pnmInTerm(terms[term], me.uid, me.status) : C.pledgeRules(me, term);   // a pledge, or a new brother in the term he pledged
    var dem = C.computeDemerits(me.uid, facts, S, { pnm: isPnm, asOf: asOf, term: term });
    // Co-op, Abroad and Alumni members owe no hours and carry none forward, so nothing here asks them for any. His status
    // in a closed term is not known, so there "short" is said only when it cost him something or he was a pledge.
    var owes = past || C.owesHours({ status: me.status, pledgedIn: me.pledgedIn }, term, S);
    var none = C.statusLabel(me.status, S) + ' members owe no ';
    var led = C.ledgerSummary(facts.ledger, S, { asOf: asOf });
    var svc = dem.service, pd = dem.pd, next = past ? opts.carried : (owes ? dem.shortfallNext : 0), pdCosts = pd.applies && Number(S.policy.pd.perHourShort) > 0;
    var endedShort = isPnm || next === null || next > 0, noneCarried = 'Nothing was carried to the next term.';
    var pledge = PortalAuth.isPledge(me);   // brothers' chapters and their excuses are not his: he sees the pledge events and whatever he was marked for
    ['link-excuse', 'link-service', 'link-pd'].forEach(function (id) { $(id).parentNode.classList.toggle('hidden', !PortalAuth.canSubmit(me) || (pledge && id === 'link-excuse')); });

    // Standing
    $('standing-term').textContent = termLabel(term);
    $('st-total').textContent = dem.total;
    $('st-standing').innerHTML = pill(standingLabel(dem.standing), standingCls(dem.standing));
    $('st-buyout').textContent = dem.buyout ? money(dem.buyout) : '—';
    $('st-buyout').parentNode.classList.toggle('hidden', !dem.buyout);   // the Buy-out row shows only when a buy-out applies
    $('st-next').textContent = next === null ? '—' : next > 0 ? '+' + next : String(next);
    $('st-next-label').textContent = past ? 'Carried to the next term' : 'Carry to next term';
    $('st-history-intro').textContent = past ? 'This term\'s changes, oldest first. The last running total was your demerit count when the term closed.'
      : 'Every change this term, oldest first. The last running total is your demerit count.';
    var p = S.policy;
    // The extra-hour credit comes from the settings for this term, which may give none (0).
    var erases = Number((p.service || {}).extraHourErases) || 0;
    $('st-explain').textContent = 'Warning at ' + p.warningThreshold + ', bad standing at ' + p.badStandingThreshold + '.' +
      (erases > 0 ? ' Each service hour past ' + svc.hoursRequired + (svc.kinds ? ' erases ' + demeritsWord(erases) + ' once your ' + svc.internalRequired + ' internal and ' + svc.externalRequired + ' external hours are done.' : ' erases ' + demeritsWord(erases) + '.') : '') +
      ' A buy-out fine resets you to 0.' + (past || isPnm || !owes ? '' : (pdCosts ? ' Service and PD shortfalls are added next term.' : ' Service shortfalls are added next term.'));   // pledge rules carry none
    var kv = [['Carried in from last term', dem.rolloverPoints]];
    Object.keys(dem.perType).forEach(function (t) {
      var x = dem.perType[t];
      if (x.noPenalty || (!x.unexcused && !x.excused) || (!x.demerits && !x.free)) return;   // a type with only credit (Lock In) shows on its own line below; a row worth 0 with no free absences says nothing
      kv.push([x.label + ' (' + x.unexcused + ' unexcused' + (x.free ? ', ' + x.free + ' free' : '') + (x.excused ? ', ' + x.excused + ' excused' : '') + ')', x.demerits]);
    });
    kv.push(['Unpaid fees past due', dem.paymentDemerits]);
    kv.push(['Standards adjustments', dem.adjustmentsTotal]);
    if (dem.serviceCredit) kv.push(['Extra service hours', dem.serviceCredit]);
    if (dem.attendanceCredit) kv.push(['Attendance credit', dem.attendanceCredit]);
    kv.push(['Total', dem.total]);
    $('st-breakdown').innerHTML = kv.map(function (r, i) {
      var n = Number(r[1]) || 0, signed = i > 0 && i < kv.length - 1;   // the carried-in line and the total stay plain
      return '<dt>' + esc(r[0]) + '</dt><dd' + (signed && n > 0 ? ' class="is-plus">+' : (signed && n < 0 ? ' class="is-minus">' : '>')) + esc(r[1]) + '</dd>';
    }).join('');
    var tl = C.demeritTimeline(me.uid, facts, S, { pnm: isPnm, asOf: asOf, term: term, termLabels: termLabels() });
    $('st-timeline').innerHTML = tl.lines.length ? '<li class="tl-head"><span>Date</span><span>What happened</span><span class="tl-pts">Change</span><span class="tl-run">Total</span></li>' + tl.lines.map(function (l) {
      var cls = l.points > 0 ? 'plus' : (l.points < 0 ? 'minus' : 'zero');
      return '<li><span class="tl-date">' + esc(l.date ? day(l.date) : 'Start') + '</span><span class="tl-what">' + esc(l.label) + (l.detail ? '<span class="tl-detail">' + esc(l.detail) + '</span>' : '') + '</span>' +
        '<span class="tl-pts ' + cls + '">' + (l.points > 0 ? '+' : '') + l.points + '</span><span class="tl-run">' + l.running + '</span></li>';
    }).join('') : '<li class="section-empty">' + (past ? 'Nothing this term. You ended at 0.' : 'Nothing yet this term. You are at 0.') + '</li>';

    // Attendance
    var free = C.freeAbsences(dem, S);
    $('att-free').textContent = past ? free.used + ' of ' + free.allowed + ' free chapter absences used' : free.left + ' of ' + free.allowed + ' free chapter absences left';
    $('att-free').classList.toggle('hidden', pledge);
    var excusesByEvent = {};
    C.values(facts.excuses).forEach(function (x) { if (x.eventId && (x.kind || 'absent') === 'absent' && (!excusesByEvent[x.eventId] || (x.submittedAt || 0) > (excusesByEvent[x.eventId].submittedAt || 0))) excusesByEvent[x.eventId] = x; });
    var events = C.values(facts.events).filter(function (ev) { return !pledge || ev.type === 'pledge' || (facts.attendance[ev.key] || {})[me.uid] || excusesByEvent[ev.key]; }).sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
    var rowsHtml = events.map(function (ev) {
      var mark = facts.attendance[ev.key] && facts.attendance[ev.key][me.uid];
      var x = excusesByEvent[ev.key];
      var cell, typeDef = S.eventTypes[ev.type] || S.eventTypes.other, credit = Number(typeDef.attended) || 0;   // the same type the math uses
      if (ev.recorded && !mark) cell = '<span class="muted-note">Not on roll call</span>';
      else if (!ev.recorded) cell = x ? pill('Excuse ' + cap(x.status), x.status === 'approved' ? 'good' : (x.status === 'denied' ? 'bad' : 'warn')) : '<span class="muted-note">' + (past ? 'Not taken' : 'Upcoming') + '</span>';
      else if (mark && mark.present) cell = pill('Present', 'good') + (credit ? ' <span class="muted-note">' + credit + '</span>' : '');
      else if (x && x.status === 'approved') cell = pill('Excused', 'good');
      else if (x && x.status === 'pending') cell = pill('Absent · excuse pending', 'warn');
      else cell = pill('Absent', credit && !(typeDef.unexcused || typeDef.excused) ? '' : 'bad');
      // Phones: the title with the mark at its right, then "Nov 29 | Chapter" (stack-table cell roles)
      return '<tr><td>' + esc(ev.title) + '</td><td class="stack-meta' + (ev.date ? '' : ' stack-skip') + '">' + esc(day(ev.date)) + '</td><td class="att-type stack-meta">' + esc(typeDef.label) + '</td><td class="att-you stack-key">' + cell + '</td></tr>';
    });
    $('att-tbody').innerHTML = rowsHtml.length ? rowsHtml.join('') : '<tr><td colspan="4" class="section-empty">No events recorded' + yet + ' this term.</td></tr>';
    $('excuse-hours').textContent = p.attendance.excuseHoursBefore;
    var mine = C.values(facts.excuses).sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); });
    $('exc-list').innerHTML = mine.length ? '<h3 class="sub-head">Your excuse requests</h3><ul class="stack-list">' + mine.map(function (x) {
      var ev = facts.events[x.eventId] || { title: x.eventText || 'Unlisted event' };
      var what = x.kind === 'late' ? ' (arriving late)' : (x.kind === 'leaveEarly' ? ' (leaving early)' : '');
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(ev.title) + esc(what) + '</span><span class="stack-row-key">' + pill(cap(x.status), x.status === 'approved' ? 'good' : (x.status === 'denied' ? 'bad' : 'warn')) + '</span></div>' +
        (x.reason ? '<p class="stack-row-note">' + esc(x.reason) + '</p>' : '') + (x.reviewNote ? '<p class="stack-row-note">Standards: ' + esc(x.reviewNote) + '</p>' : '') + '</li>';
    }).join('') + '</ul>' : '';

    // Dues
    $('pay-balance').textContent = money(led.balance);
    $('tile-balance').classList.toggle('stat-owing', led.balance > 0);
    $('tile-balance').classList.toggle('stat-clear', led.balance <= 0);
    $('pay-late').textContent = money(led.lateFees);
    // One row per charge: the item with its status chip and what is left, then "Amount $250 | Due Sep 15 | +$10 late"
    $('pay-tbody').innerHTML = led.charges.length ? led.charges.map(function (c) {
      var cls = c.status === 'paid' ? 'good' : (c.status === 'waived' || c.status === 'carried' ? 'waived' : (c.status === 'plan' ? 'info' : (c.status === 'unpaid' ? 'warn' : 'bad')));
      var label = c.status === 'carried' ? 'Carried to ' + carriedLabel(c.carriedTo) : c.status === 'plan' ? 'Payment plan' : c.status === 'fee' ? 'Late fee owed' : c.status.charAt(0).toUpperCase() + c.status.slice(1);
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(c.item) + '</span>' +
        '<span class="stack-row-key">' + pill(label, cls) + '<span class="key-num">' + (c.settled ? money(0) : money(c.owed)) + '<span class="visually-hidden"> left</span></span></span></div>' +
        '<div class="stack-row-meta"><span>Amount ' + money(c.amount) + '</span><span>Due ' + esc(day(c.dueDate)) + '</span>' +
        (c.lateFee && !c.settled ? '<span class="money-note is-bad">+' + money(c.lateFee) + ' late</span>' : '') + '</div></li>';
    }).join('') : '<li class="section-empty">Nothing charged' + yet + ' this term.</li>';
    var d = p.dues;
    var firstLate = C.firstLateDay(S);
    $('pay-explain').textContent = 'Fees are late ' + (firstLate === 1 ? 'the day after the due date' : firstLate + ' days after the due date') + ': $' + (d.lateLadder || []).join(', then $') + ' per week, then $' + d.lateAfterLadder + ' per week.' + (past ? '' : ' Talk to the Treasurer for a payment plan.');

    // Service
    $('svc-approved').textContent = !owes ? svc.approvedHours : past ? svc.approvedHours + ' of ' + svc.hoursRequired : C.serviceProgress(svc);   // nothing is left to do in a closed term
    $('svc-pending').textContent = svc.pendingHours ? '+' + svc.pendingHours + ' pending' : '';
    $('svc-pending').classList.toggle('hidden', !svc.pendingHours);
    $('svc-ledger').classList.toggle('hidden', !svc.eventsRequired);   // only for somebody who is asked for a number of events: pledges from S27 on
    $('svc-events').textContent = svc.distinctEvents + (owes ? ' of ' + svc.eventsRequired : '');
    $('svc-explain').textContent = (owes && svc.kinds && (!past || endedShort || svc.met) ? C.serviceKindsText(svc) + '. ' : '') + (!owes ? none + 'service hours.' : svc.met ? 'Requirement met.' + (erases > 0 ? ' Each extra approved hour erases ' + demeritsWord(erases) + '.' : '') :
      (past && !endedShort ? noneCarried : past ? 'Ended ' + C.serviceLeftText(svc) + ' short' + (svc.eventsShort ? ' and ' + svc.eventsShort + ' event' + (svc.eventsShort === 1 ? '' : 's') + ' short' : '') + '.' :
        'Still need ' + C.serviceLeftText(svc) + (svc.eventsShort ? ' and ' + svc.eventsShort + ' more event' + (svc.eventsShort === 1 ? '' : 's') : '') + '.' + (svc.shortfallDemerits ? ' Falling short adds ' + svc.shortfallDemerits + ' demerits next term.' : '')));
    var entries = svc.entries.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    // One row per entry: the event with its chips stacked at the right, then "Oct 15 | 4 hours", then any review note
    $('svc-tbody').innerHTML = entries.length ? entries.map(function (e) {
      var chips = pill(cap(e.status), e.status === 'approved' ? 'good' : (e.status === 'denied' ? 'bad' : 'warn')) + (svc.eventsRequired && e.countsAsEvent && e.status === 'approved' ? pill('Service event', 'good') : '');
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(e.eventName || '') + '</span><span class="stack-row-key"><span class="chip-stack">' + chips + '</span></span></div>' +
        '<div class="stack-row-meta"><span>' + esc(day(e.date)) + '</span><span class="svc-hours">' + esc(e.hours) + (Number(e.hours) === 1 ? ' hour' : ' hours') + '</span></div>' +
        (e.reviewNote ? '<p class="stack-row-note">' + esc(e.reviewNote) + '</p>' : '') + '</li>';
    }).join('') : '<li class="section-empty">Nothing logged' + yet + ' this term.</li>';

    // PD hours: nothing at all before the first PD term (OpsCore.pdSummary: applies)
    var unread = facts.pdHours === null;   // the read was refused: say so, never 0
    ['row-pd', 'card-pd'].forEach(function (id) { $(id).classList.toggle('hidden', !pd.applies); });
    $('pd-approved').textContent = unread ? '—' : pd.approvedHours + (owes ? ' of ' + pd.hoursRequired : '');
    $('pd-pending').textContent = pd.pendingHours ? '+' + pd.pendingHours + ' pending' : '';
    $('pd-pending').classList.toggle('hidden', !pd.pendingHours);
    $('pd-explain').textContent = unread ? 'Your PD hours could not be read. Reload, or tell an admin if it keeps happening.' : !owes ? none + 'PD hours.' : pd.met ? 'Requirement met.'
      : (past && !endedShort ? noneCarried : past ? 'Ended ' + hoursWord(pd.hoursShort) + ' short.' : 'Still need ' + hoursWord(pd.hoursShort) + '.' + (pd.shortfallDemerits ? ' Falling short adds ' + demeritsWord(pd.shortfallDemerits) + ' next term.' : ''));
    $('pd-tbody').innerHTML = pd.entries.length ? pd.entries.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); }).map(function (e) {
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(e.title || e.kindLabel || '') + '</span><span class="stack-row-key">' + pill(cap(e.status), e.status === 'approved' ? 'good' : (e.status === 'denied' ? 'bad' : 'warn')) + '</span></div>' +
        '<div class="stack-row-meta"><span>' + esc(day(e.date)) + '</span><span>' + esc(hoursWord(Number(e.hours) || 0)) + '</span>' + (e.kindLabel && e.title ? '<span>' + esc(e.kindLabel) + '</span>' : '') + '</div>' +
        (e.reviewNote ? '<p class="stack-row-note">' + esc(e.reviewNote) + '</p>' : '') + '</li>';
    }).join('') : (unread ? '' : '<li class="section-empty">Nothing logged' + yet + ' this term.</li>');

    // Pledge (current term only)
    var showPledge = me.status === 'pnm' && !past;   // the initiation checklist is for pledges, not for a new brother on pledge rules
    $('card-pledge').classList.toggle('hidden', !showPledge);
    if (showPledge) {
      PortalOps.db.ref('pledges/' + me.uid).once('value').then(function (s) {
        var pl = s.val() || {}, last = C.prevTerm(term);
        // Hours from before Start still count for his initiation (OpsCore.pledgeEntries), as on the Pledge dashboard.
        var before = last ? PortalOps.db.ref('service/' + last + '/' + me.uid).once('value').then(function (x) { return x.val(); }).catch(function () { return null; }) : null;
        return Promise.resolve(before).then(function (b) { return C.pledgeReadiness(pl, C.pledgeEntries(pl, b, facts.service), S, { term: term }); });
      }).then(function (pr) {
        $('pledge-checks').innerHTML = pr.checks.map(function (c) {
          return '<li class="ledger-row"><span class="ledger-label">' + esc(c.label) + '</span><span class="ledger-leader"></span><span class="ledger-value">' + (c.value ? esc(c.value) + ' ' : '') + pill(c.ok ? 'Done' : 'Not yet', c.ok ? 'good' : 'warn') + '</span></li>';
        }).join('') + '<li class="pledge-verdict standing-' + (pr.ready ? 'good' : 'warning') + '">' + (pr.ready ? 'All requirements met.' : 'Not yet ready for initiation.') + '</li>';
      }).catch(function () {});
    }
  }

  // ── Past terms ──

  /**
   * One Past terms row for closed term t from its loadMyFacts result f, or '' when I have no records in it.
   * The numbers stop on the day the term closed, the same as the past view (tracker?term=t).
   */
  function pastRow(t, f) {
    if (!C.hasTermRecords(f)) return '';
    var asOf = C.closeDay(terms[t]), S = PortalOps.termSettings(siteSettings, t, terms[t]);
    var dem = C.computeDemerits(me.uid, f, S, { pnm: C.pnmInTerm(terms[t], me.uid, me.status), asOf: asOf, term: t });
    var led = C.ledgerSummary(f.ledger, S, { asOf: asOf });
    var svc = dem.service;
    var carried = led.charges.filter(function (c) { return c.carried > 0.005; })[0];
    var left = led.totalCarried > 0.005 && led.balance <= 0.005 ? 'Balance carried to ' + carriedLabel(carried && carried.carriedTo) : money(led.balance) + ' left';
    return '<a class="stack-row past-row" href="tracker?term=' + esc(t) + '">' +
      '<span class="stack-row-head"><span class="stack-row-title past-term">' + esc(termLabel(t)) + '</span><span class="stack-row-key">' + pill(standingLabel(dem.standing), standingCls(dem.standing)) + '</span></span>' +
      '<span class="stack-row-meta"><span>' + esc(demeritsWord(dem.total)) + '</span><span>' + esc(left) + '</span>' +
      '<span>' + esc(svc.approvedHours + ' of ' + svc.hoursRequired + ' h') + '</span></span></a>';
  }

  /** Read each closed term (newest first) and draw its row. A term that fails says so; the others still draw. */
  function renderPastTerms() {
    var box = $('past-list');
    box.innerHTML = '<p class="step-hint">Loading…</p>';
    Promise.all(closedTerms().map(function (t) {
      return load(t).then(function (f) { return pastRow(t, f); }).catch(function (err) {
        console.error('Past term failed', t, err);
        return '<p class="status-line error">Could not load ' + esc(termLabel(t)) + '. Try again in a minute.</p>';
      });
    })).then(function (rows) {
      box.innerHTML = rows.join('') || '<p class="section-empty">You have no records in earlier terms.</p>';
    });
  }

  // ── Home tiles ──

  /** Set one home ledger row's value and (optionally) its colour class (the row keeps a .stat-value child). */
  function setTile(id, text, cls) {
    var el = $(id);
    if (!el) return;
    var value = el.querySelector('.stat-value');
    if (id === 'stat-standing') value.innerHTML = pill(text, cls === 'stat-owing' ? 'bad' : (cls === 'stat-warn' ? 'warn' : 'good'));
    else value.textContent = text;
    el.classList.remove('stat-owing', 'stat-clear', 'stat-warn');
    if (cls) el.classList.add(cls);
  }

  /**
   * The home page card: balance due, service hours, PD hours (once they count), demerits and standing for the current term, computed by
   * OpsCore from my own records. Fills #stat-balance, #stat-service, #stat-pd, #stat-demerits and
   * #stat-standing and shows #stat-grid. profile: the signed-in user's profile (uid, status).
   */
  function renderHomeStats(profile) {
    var status = $('stat-status');
    status.textContent = 'Loading your stats...';
    return PortalOps.loadSettings().then(function () {
      return PortalOps.loadMyFacts(PortalOps.currentTerm(), profile.uid);
    }).then(function (f) {
      var current = PortalOps.currentTerm(), owes = C.owesHours({ status: profile.status, pledgedIn: profile.pledgedIn }, current, f.settings);
      var dem = C.computeDemerits(profile.uid, f, f.settings, { pnm: C.pledgeRules(profile, current), term: current });
      var led = C.ledgerSummary(f.ledger, f.settings);
      var svc = dem.service;
      setTile('stat-balance', money(led.balance), led.balance > 0.005 ? 'stat-owing' : 'stat-clear');
      setTile('stat-service', owes ? C.serviceProgress(svc) : 'none owed');
      setTile('stat-pd', f.pdHours === null ? '—' : dem.pd.approvedHours + ' of ' + dem.pd.hoursRequired);
      $('stat-pd').classList.toggle('hidden', !(dem.pd.applies && owes));
      setTile('stat-demerits', String(dem.total));
      setTile('stat-standing', standingLabel(dem.standing), dem.standing === 'bad' ? 'stat-owing' : (dem.standing === 'warning' ? 'stat-warn' : 'stat-clear'));
      $('stat-grid').classList.remove('hidden');
      status.textContent = '';
      var term = $('greeting-term');
      var statusDef = f.settings.statuses && f.settings.statuses[profile.status || 'active'];
      if (term) term.textContent = labelOf(f.termRecord, PortalOps.currentTerm()) + ' \u00b7 ' + ((statusDef && statusDef.label) || 'Active');
    }).catch(function (err) {
      console.error('Home tiles failed', err);
      status.textContent = LOAD_FAILED;
    });
  }

  global.PortalOpsTracker = { renderTrackerPage: renderTrackerPage, renderHomeStats: renderHomeStats, load: load, pastRow: pastRow };
})(typeof window !== 'undefined' ? window : this);
