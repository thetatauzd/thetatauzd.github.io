/**
 * Treasurer — charge dues and fees, record payments, waivers, plans and
 * buy-outs, see every balance with computed late fees, export to Excel.
 * The ledger is append-only; mistakes are fixed with reversals.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc, money = C.money, fmtDate = C.fmtDate;
  var me = null, S = null, term = null, all = null, termRec = null;
  var earlyAlum = null;   // earlyAlum/{term} (the Early Alumnus decisions), or null when it cannot be read (finance alone cannot)
  var lastRec = null;     // terms/{the semester before}, or null when there is none or it cannot be read
  var feeSel = {};

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function name(uid) { var d = all.directory[uid]; return d ? d.name : uid; }
  function pill(t, cls) { return '<span class="chip' + (cls ? ' chip--' + cls : '') + '">' + esc(t) + '</span>'; }
  function today() { return C.ymd(new Date()); }
  var cap = C.cap;
  function statusLabel(st) { return (S.statuses && S.statuses[st] && S.statuses[st].label) || cap(st); }
  /** A date as the page shows it: 'Sep 10' (this page is the current term only, so no year). */
  var day = C.shortDate;
  var labelOf = C.termLabel;


  function reload() {
    return Promise.all([
      PortalOps.loadTermFacts(term, ['ledger', 'adjustments', 'standing', 'events', 'attendance', 'excuseFlags', 'rollover', 'service']),
      // The decisions keep an approved Early Alumnus with a $0 fee out of Charge dues; without them his fee does it.
      PortalOps.db.ref('earlyAlum/' + term).once('value').then(function (s) { return s.val() || {}; }, function () { return null; }),
      // Who was a pledge in the semester before (its closed list): Charge PNM dues leaves them out, they pay them once.
      PortalOps.db.ref('terms/' + C.prevTerm(term)).once('value').then(function (s) { return s.val(); }, function () { return null; })
    ]).then(function (r) { all = r[0]; earlyAlum = r[1]; lastRec = r[2]; S = all.settings; termRec = all.termRecord || {}; renderAll(); });
  }

  /** Pays brother dues this term: a status charged dues, and not on pledge rules (a new brother is not charged in the term he pledged). */
  function paysDues(p) { return C.paysDues(p, term, S); }
  /** An approved Early Alumnus this term pays his fee, never brother dues (OpsCore.earlyAlumApproved, the rule Start uses). */
  function isEarlyAlum(uid) { return C.earlyAlumApproved(earlyAlum && earlyAlum[uid], C.ledgerSummary(all.ledger[uid] || {}, S)); }
  /** Pays brother dues this term and is not an approved Early Alumnus. */
  function pays(uid) { return paysDues(all.directory[uid]) && !isEarlyAlum(uid); }
  /** Not a pledge but on pledge rules this term (pledgedIn is this term; a co-op or any other non-pledge status counts): the row chip "New brother". */
  function newBrother(p) { return p.status !== 'pnm' && C.pledgeRules(p, term); }

  function people(filterFn) {
    return Object.keys(all.directory).filter(function (uid) { return all.directory[uid].status !== 'pending' && (!filterFn || filterFn(all.directory[uid])); })
      .sort(function (a, b) { return name(a).localeCompare(name(b)); });
  }

  // ── Dues ──

  function renderDues() {
    var d = S.policy.dues;
    $('tr-term').textContent = labelOf(termRec, term);
    $('tr-dues-amount').textContent = money(d.amount);
    // The day brother dues were charged here: its ledger row shows only when the term record has it
    $('tr-dues-charged').textContent = termRec.duesChargedAt ? day(termRec.duesChargedAt) : '';
    $('tr-dues-charged-row').classList.toggle('hidden', !termRec.duesChargedAt);
    $('tr-pnm-amount').textContent = money(d.pnmAmount);
    $('tr-late-rule').textContent = (C.firstLateDay(S) === 1 ? 'Fees are late the day after the due date' : 'Fees are late ' + C.firstLateDay(S) + ' days after the due date') + '; $' + (d.lateLadder || []).join(', then $') + ' per week, then $' + d.lateAfterLadder + '/week';
    if (!$('tr-due').value && termRec.duesDueDate >= today()) $('tr-due').value = termRec.duesDueDate;   // not one that has passed: see chargeDues
    var charged = 0, eligible = 0;
    people().forEach(function (uid) {
      if (!pays(uid)) return;
      eligible++;
      if (C.duesCharge(C.ledgerSummary(all.ledger[uid] || {}, S), 'brother')) charged++;
    });
    $('tr-dues-note').textContent = charged
      ? 'Already charged this term: ' + charged + ' of ' + eligible + (eligible === 1 ? ' brother who pays dues.' : ' brothers who pay dues.')
      : 'No one is charged dues yet this term (' + eligible + (eligible === 1 ? ' brother pays dues).' : ' brothers pay dues).');
  }

  /** Without the ledger everybody looks uncharged: says so and returns true. */
  function noLedger(statusId) {
    if ((all.denied || []).indexOf('ledger') === -1) return false;
    setStatus(statusId, 'The balances could not be loaded, so nobody is charged. Reload the page.', 'error');
    return true;
  }

  /**
   * Writes charges, then reads the balances again. All charge buttons stay locked until that is done, so a second press cannot
   * charge twice. A refusal is checked against the ledger: when the connection drops before the answer, Firebase sends the write
   * again and the rules refuse the copy, although everyone was charged.
   *   log(): once, as soon as the charges are known to be there; done(more): after that, with the new balances (more: what to add
   *   to the message when they could not be read; the buttons then stay locked)
   * Nothing is written when another semester has started since the page was opened (PortalOps.requireSameTerm).
   */
  function saveCharges(updates, statusId, log, done) {
    var paths = Object.keys(updates).filter(function (p) { return p.indexOf('ledger/') === 0; }), sent = updates[paths[0]], err = null;
    function lock(on) { ['btn-charge-dues', 'btn-charge-pnm', 'btn-charge-fee'].forEach(function (id) { $(id).disabled = on; }); }
    function stored(p) { p = p.split('/'); return (all.ledger[p[2]] || {})[p[3]]; }
    function send() {
      return PortalOps.db.ref().update(updates).then(log, function (e) { err = e || {}; }).then(reload).then(function () {
        return (all.denied || []).indexOf('ledger') === -1;
      }, function () { return false; }).then(function (read) {
        var there = read && stored(paths[0]);
        if (!read && err) return setStatus(statusId, 'It is not clear whether anyone was charged. Reload the page and look at Balances before you try again.', 'error');
        if (!read) return done(' Reload the page to see it.');
        lock(false);
        if (err && there && there.createdBy === sent.createdBy && there.createdAt === sent.createdAt) { log(); err = null; }
        if (!err) return done('');
        setStatus(statusId, 'Nobody was charged' + (paths.some(stored) ? ': someone had this charge already. The list is up to date now, so press the button again.' : /permission/i.test((err.code || '') + err.message) ? '. Reload the page and try again.' : '. ' + (err.message || 'Try again.')), 'error');
      });
    }
    lock(true); setStatus(statusId, 'Saving…');
    return PortalOps.requireSameTerm(term).then(send, function (e) { lock(false); setStatus(statusId, e.message, 'error'); });
  }

  function chargeDues(kind) {
    if ($('btn-charge-dues').disabled || noLedger('tr-status')) return;
    var d = S.policy.dues;
    var due = $('tr-due').value;
    if (!due) return setStatus('tr-status', 'Set the due date first.', 'error');
    if (due < today()) return setStatus('tr-status', C.fmtDate(due) + ' has passed. Pick a later day, so that nobody owes late fees at once.', 'error');
    var isPnm = kind === 'pnm';
    var eaSkipped = 0;
    var targets = people(function (p) { return isPnm ? p.status === 'pnm' : paysDues(p); }).filter(function (uid) {
      if (isPnm || !isEarlyAlum(uid)) return true;
      eaSkipped++;   // an approved Early Alumnus pays his fee instead (Start skips him too)
      return false;
    });
    var key = (isPnm ? 'pnmdues_' : 'dues_') + term;
    var updates = {}, n = 0, skipped = 0;
    var reversedN = 0, again = [];
    targets.forEach(function (uid) {
      var entries = all.ledger[uid] || {};
      // A dues charge entered earlier also counts (duesCharge). A reversed dues_<term> key cannot be written again
      // (the ledger is append-only), so that brother is skipped too and the treasurer is told.
      if (C.duesCharge(C.ledgerSummary(entries, S), kind)) { skipped++; return; }
      if (entries[key]) {
        if (C.keyReversed(entries, key)) reversedN++; else skipped++;
        return;
      }
      if (isPnm && C.pnmInTerm(lastRec, uid, null)) { again.push(name(uid)); return; }   // still a pledge from last semester
      updates['ledger/' + term + '/' + uid + '/' + key] = Object.assign({ type: 'charge', item: isPnm ? 'PNM dues' : 'Dues', amount: isPnm ? d.pnmAmount : d.amount, dueDate: due, date: today(), accruesLate: true, demeritsIfLate: d.demeritsIfLate || 0 }, PortalOps.audit(me));
      n++;
    });
    var who = isPnm ? 'PNM' : 'brother';
    // Charge PNM dues is for pledges; a new brother who was not charged while he was one is only pointed out.
    var missed = isPnm ? people(newBrother).filter(function (uid) { return !C.duesCharge(C.ledgerSummary(all.ledger[uid] || {}, S), 'pnm'); }).length : 0;
    var note = (reversedN ? ' ' + reversedN + ' ' + who + (reversedN === 1 ? '' : 's') + ' had their dues reversed. If they owe, use Charge people you pick.' : '') +
      (missed ? ' ' + missed + ' new brother' + (missed === 1 ? ' has' : 's have') + ' no PNM dues. If they owe them, use Charge people you pick.' : '') +
      (again.length ? ' Not charged, a pledge in ' + C.termName(C.prevTerm(term)) + ' already: ' + again.join(', ') + '. If they still owe PNM dues, use Charge people you pick.' : '');
    if (!n) {
      // Nobody left to charge. Say "everyone is charged" only when nobody was left out.
      var lead = note ? (skipped ? skipped + (skipped === 1 ? ' already has' : ' already have') + ' a dues charge.' : '') : 'Everyone eligible is already charged' + (skipped ? ' (' + skipped + (skipped === 1 ? ' has' : ' have') + ' a dues charge already)' : '') + '.';
      return setStatus('tr-status', (lead + note).trim(), note ? 'error' : 'success');
    }
    if (!confirm('Charge ' + money(isPnm ? d.pnmAmount : d.amount) + ' to ' + n + ' ' + (isPnm ? 'PNM' : 'active brother') + (n === 1 ? '' : 's') + ', due ' + fmtDate(due) + '?' +
      (skipped ? '\n' + (skipped === 1 ? '1 already has a dues charge this term and is skipped.' : skipped + ' already have a dues charge this term. They are skipped.') : '') +
      (reversedN ? '\n' + (reversedN === 1 ? '1 had their dues reversed and is skipped.' : reversedN + ' had their dues reversed. They are skipped.') : '') +
      (again.length ? '\nSkipped, a pledge in ' + C.termName(C.prevTerm(term)) + ' already: ' + again.join(', ') + '.' : '') +
      (eaSkipped ? '\n' + (eaSkipped === 1 ? '1 approved Early Alumnus pays the Early Alumnus fee instead and is skipped.' : eaSkipped + ' approved Early Alumni pay the Early Alumnus fee instead. They are skipped.') : ''))) return;
    updates['terms/' + term + '/duesDueDate'] = due;
    if (!isPnm) updates['terms/' + term + '/duesChargedAt'] = new Date().toISOString();
    saveCharges(updates, 'tr-status', function () {
      PortalOps.logChange(term, 'charge', key, 'Charged ' + (isPnm ? 'PNM ' : '') + 'dues to ' + n + ' people, due ' + due, me);
    }, function (more) { setStatus('tr-status', 'Charged ' + n + '.' + note + more, 'success'); });
  }

  // ── Charge people you pick ──

  /**
   * All the Treasurer can charge by hand (owner's decisions, December 2026): a trip, with its own name and price, or dues, with
   * the amount from Chapter Settings. Never shirts or other purchases. PNM dues cover the pinning and the national initiation
   * fee, so those are never charged on their own. Approving an Early Alumnus charges his fee.
   */
  function feeKind() {
    var d = S.policy.dues;
    return { dues: { item: 'Dues', amount: d.amount, demerits: d.demeritsIfLate, dues: 'brother', key: 'dues_' + term },
      pnmdues: { item: 'PNM dues', amount: d.pnmAmount, demerits: d.demeritsIfLate, dues: 'pnm', key: 'pnmdues_' + term } }[$('fee-kind').value] || { trip: true };
  }
  /** Who can be picked: everyone for a trip; for dues only those who pay that kind and are not charged yet this term. */
  function feePeople() {
    var k = feeKind();
    return people().filter(function (uid) {
      return !k.dues || ((k.dues === 'pnm' ? C.pledgeRules(all.directory[uid], term) : pays(uid)) && !C.duesCharge(C.ledgerSummary(all.ledger[uid] || {}, S), k.dues));
    });
  }
  function feePicked() { return feePeople().filter(function (u) { return feeSel[u]; }); }

  /** A kind was chosen, or a charge is done: the form starts again, nobody ticked. */
  function pickFeeKind() {
    var k = feeKind(), termDue = termRec.duesDueDate;
    $('fee-trip').classList.toggle('hidden', !k.trip); $('fee-all').classList.toggle('hidden', !k.trip); $('fee-who-hint').classList.toggle('hidden', !!k.trip);
    $('fee-item').value = ''; $('fee-search').value = ''; $('fee-amount').value = k.amount || ''; $('fee-demerits').value = k.demerits || 0;
    $('fee-late').checked = true; $('fee-due').value = !k.dues ? today() : termDue >= today() ? termDue : '';
    feeSel = {}; renderFeeList();
  }

  function renderFeeList() {
    var q = ($('fee-search').value || '').trim().toLowerCase(), shown = 0;
    var rows = feePeople().map(function (uid) {
      var d = all.directory[uid];
      var hide = q && name(uid).toLowerCase().indexOf(q) === -1;
      if (!hide) shown++;
      return '<li' + (hide ? ' class="hidden"' : '') + '><label><input type="checkbox" class="fee-cb" data-uid="' + esc(uid) + '"' + (feeSel[uid] ? ' checked' : '') + '><span class="bro-name">' + esc(name(uid)) + '</span>' + (newBrother(d) ? pill('New brother') : '') + (C.isActiveStatus(d.status, S) ? '' : pill(d.status)) + '</label></li>';
    });
    $('fee-list').innerHTML = rows.join('') + (shown ? '' : '<li class="section-empty">' + (q ? 'Nobody matches.' : 'Nobody left to charge.') + '</li>');
    $('fee-list').querySelectorAll('.fee-cb').forEach(function (cb) { cb.addEventListener('change', function () { feeSel[this.getAttribute('data-uid')] = this.checked; updateFeeCount(); }); });
    updateFeeCount();
  }
  function updateFeeCount() { $('fee-count').textContent = feePicked().length + ' selected'; }

  function chargeFee() {
    var kind = feeKind(), item = kind.item || $('fee-item').value.trim(), amount = parseFloat($('fee-amount').value), due = $('fee-due').value, uids = feePicked();
    if ($('btn-charge-fee').disabled || noLedger('fee-status')) return;
    if (!item) return setStatus('fee-status', 'Name the trip.', 'error');
    // A name with "dues" in it would count as his dues (OpsCore.duesCharge), and an Early Alumnus fee as an approval.
    if (kind.trip && /dues|early alum/i.test(item)) return setStatus('fee-status', 'That is not a trip. This semester\'s dues are in the list, and approving an Early Alumnus charges his fee. For money from an earlier semester, use a name like "' + C.termName(C.prevTerm(term)) + ' balance" and untick Late fees apply.', 'error');
    if (kind.trip && /initiation|pinning|national fee|shirt/i.test(item)) return setStatus('fee-status', 'That is not a trip. PNM dues already cover the pinning and initiation fees, and shirts stay in the Google Sheet.', 'error');
    if (!(amount > 0)) return setStatus('fee-status', 'Enter the amount.', 'error');
    if (kind.dues && !due) return setStatus('fee-status', 'Set the due date first.', 'error');
    if (!uids.length) return setStatus('fee-status', 'Pick who to charge.', 'error');
    if (!confirm('Charge ' + money(amount) + ' for "' + item + '" to ' + (uids.length === 1 ? name(uids[0]) : uids.length + ' people') + ', ' + (due ? 'due ' + fmtDate(due) : 'no due date') + '?')) return;
    // Dues go under the term's own key, which the rules let nobody write twice, so an old page cannot charge them again and an
    // Early Alumnus approval finds them. After a reversal that key is used up: then dues_{term}_2, and so on.
    var key = kind.key || 'fee_' + C.nameKey(item) + '_' + Date.now().toString(36);
    var updates = {};
    uids.forEach(function (uid) {
      var k = key, n = 2;
      while ((all.ledger[uid] || {})[k]) k = key + '_' + (n++);
      updates['ledger/' + term + '/' + uid + '/' + k] = Object.assign({ type: 'charge', item: item, amount: amount, dueDate: due || null, date: today(), accruesLate: $('fee-late').checked && !!due, demeritsIfLate: parseInt($('fee-demerits').value, 10) || 0 }, PortalOps.audit(me));
    });
    saveCharges(updates, 'fee-status', function () {
      PortalOps.logChange(term, 'charge', key, 'Charged "' + item + '" ' + money(amount) + ' to ' + uids.length + ' people', me);
    }, function (more) { setStatus('fee-status', 'Charged ' + uids.length + '.' + more, 'success'); pickFeeKind(); });
  }

  // ── Balances ──

  function summaries() {
    var out = [];
    people().forEach(function (uid) {
      var led = C.ledgerSummary(all.ledger[uid], S);
      if (!led.charges.length) return;
      var d = all.directory[uid];
      var dem = C.computeDemerits(uid, PortalOps.factsFor(term, uid, all), S, { pnm: C.pledgeRules(d, term), term: term });   // a pledge, or a new brother in the term he pledged, owes the pledge hours, as on Stats
      // flag: brother dues charged while his status no longer pays them ('reverse' or 'refund', OpsCore.duesStatusFlag)
      out.push({ uid: uid, name: name(uid), roll: C.rollKey(d.rollNumber), status: d.status, pays: pays(uid), isNew: newBrother(d), led: led, dem: dem, flag: C.duesStatusFlag(led, d.status, S) });
    });
    return out;
  }

  function renderBalances() {
    var q = ($('bal-search').value || '').trim().toLowerCase(), f = $('bal-filter').value;
    var rows = summaries();
    var collected = 0, outstanding = 0, duesPaid = 0, duesTotal = 0, lateCount = 0;
    rows.forEach(function (r) {
      collected += r.led.totalPaid; outstanding += r.led.balance;
      // Same base as the "Already charged" note: only brothers who pay brother dues this term (paysDues)
      var dues = r.pays ? C.duesCharge(r.led, 'brother') : null;
      if (dues) { duesTotal++; if (dues.settled) duesPaid++; }
      if (r.led.charges.some(function (c) { return c.status === 'late'; })) lateCount++;
    });
    $('bal-collected').textContent = money(collected);
    $('bal-outstanding').textContent = money(outstanding);
    $('bal-dues-paid').textContent = duesPaid + ' / ' + duesTotal;
    $('bal-late-count').textContent = lateCount;
    $('bal-late-tile').classList.toggle('stat-owing', lateCount > 0);   // the Late tile turns red only when someone is late
    var shown = rows.filter(function (r) {
      if (q && (r.name + ' ' + r.roll).toLowerCase().indexOf(q) === -1) return false;
      var anyLate = r.led.charges.some(function (c) { return c.status === 'late'; }), anyPlan = r.led.charges.some(function (c) { return c.status === 'plan'; });
      if (f === 'owing') return r.led.balance > 0;
      if (f === 'late') return anyLate;
      if (f === 'plan') return anyPlan;
      if (f === 'clear') return r.led.balance <= 0;
      if (f === 'duesfix') return !!r.flag;
      return true;
    }).sort(function (a, b) { return b.led.balance - a.led.balance || a.name.localeCompare(b.name); });
    $('bal-list').innerHTML = shown.length ? shown.map(renderPerson).join('') : '<p class="section-empty">Nobody matches.</p>';
    wireBalances();
    if (writing) lockBalances(true);
  }

  // The "reverse charge" button (HTML), only for a charge OpsCore.canReverseCharge allows.
  function reverseChargeBtn(c) {
    if (!C.canReverseCharge(c)) return '';
    return '<button type="button" class="btn-text rev-charge-btn" data-key="' + esc(c.key) + '">reverse charge</button>';
  }

  // One brother: name, roll and balance on the first line, a chip per charge under it. Open, one box (.rd) per
  // charge: item and status, amount and due date, history lines with "reverse", and the payment form.
  function renderPerson(r) {
    var chips = r.led.charges.map(function (c) {
      var cls = c.status === 'paid' || c.status === 'waived' || c.status === 'carried' ? 'good' : (c.status === 'late' ? 'bad' : (c.status === 'plan' || c.status === 'fee' ? 'warn' : ''));
      return pill(c.item + ' ' + (c.settled ? '✓' : money(c.owed)), cls);
    }).join('');
    var over = r.led.overpaid > 0.005;
    if (over) chips += pill('Overpaid', 'warn');
    if (r.dem.standing === 'bad') chips += pill('Bad standing', 'bad');
    if (r.flag) chips += pill('Charged dues, now ' + statusLabel(r.status), 'warn');
    var body = r.led.charges.map(function (c) {
      var hist = c.history.map(function (h) { return '<div class="charge-hist"><span>' + esc(day(h.date)) + ' · ' + esc(h.type) + (h.amount ? ' ' + money(h.amount) : '') + (h.method ? ' (' + esc(cap(h.method)) + ')' : '') + (h.note ? ' · ' + esc(h.note) : '') + '</span><button type="button" class="btn-text rev-btn" data-uid="' + esc(r.uid) + '" data-key="' + esc(h.key) + '">reverse</button></div>'; }).join('');
      var acts = c.settled ? '' :
        '<div class="pay-form">' +
        '<input class="field pay-amt" type="number" step="0.01" placeholder="' + c.owed + '" aria-label="Amount paid">' +
        '<select class="field pay-method" aria-label="Payment method"><option value="venmo">Venmo</option><option value="cash">Cash</option><option value="check">Check</option><option value="zelle">Zelle</option><option value="other">Other</option></select>' +
        '<button type="button" class="btn act pay-record" data-a="payment" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Record payment</button>' +
        '<button type="button" class="btn secondary act pay-half" data-a="plan" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Payment plan</button>' +
        '<button type="button" class="btn secondary act pay-half" data-a="waiver" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Waive</button></div>';
      var status = c.status === 'fee' ? 'late fee owed' : (c.status === 'carried' ? 'carried to ' + (c.carriedTo ? C.termName(c.carriedTo) : 'the next term') : c.status);
      return '<div class="rd">' +
        '<div class="charge-head"><span class="charge-item">' + esc(c.item) + '</span>' + pill(status, c.status === 'paid' || c.status === 'waived' || c.status === 'carried' ? 'good' : (c.status === 'late' ? 'bad' : 'warn')) + '</div>' +
        '<div class="charge-meta"><span>' + money(c.amount) + (c.dueDate ? ' · due ' + esc(day(c.dueDate)) : '') + '</span>' + reverseChargeBtn(c) + '</div>' +
        (c.lateFee ? '<div class="charge-late">+' + money(c.lateFee) + ' late fee</div>' : '') +
        (c.onPlan && c.planDueDate ? '<div class="charge-meta">Plan due ' + esc(day(c.planDueDate)) + '</div>' : '') +
        hist + acts + '</div>';
    }).join('');
    var overNote = over ? '<div class="rd rd--warn">Overpaid ' + money(r.led.overpaid) + '. Refund it, or reverse the payment and record it again on what they owe.</div>' : '';
    // Dues charged, but the status no longer pays them: what to do (no money changes here; the buttons below do it)
    // Dues for a term he is Co-op, Abroad or Alumni for are fixed; dues he owed before graduating at the term's end stand.
    var flagNote = !r.flag ? '' : '<div class="rd rd--warn">Status is now ' + esc(statusLabel(r.status)) + ', which does not pay dues. If he is ' +
      esc(statusLabel(r.status)) + ' for this semester, ' +
      (r.flag === 'refund' ? 'reverse the payment and the dues charge, then refund or record it.' : 'reverse the dues charge (reverse charge, below).') +
      ' If he paid or owed them as a brother and became Alumni at the end of the semester, leave them: this row goes away at Start. Settle it before Start either way.</div>';
    var buyout = r.dem.standing === 'bad' && r.dem.buyout ? '<div class="rd rd--bad"><p class="charge-bad">Bad standing · buy-out ' + money(r.dem.buyout) + ' resets ' + r.dem.total + ' demerits to 0</p><button type="button" class="btn secondary btn-block act" data-a="buyout" data-uid="' + esc(r.uid) + '" data-amount="' + r.dem.buyout + '" data-total="' + r.dem.total + '">Record buy-out paid</button></div>' : '';
    return '<details class="cand bal-row" data-uid="' + esc(r.uid) + '"><summary>' +
      '<span class="bal-row-name">' + esc(r.name) + (r.roll ? ' <span class="bal-row-roll">#' + esc(r.roll) + '</span>' : '') + (C.isActiveStatus(r.status, S) ? '' : ' ' + pill(r.status)) + (r.isNew ? ' ' + pill('New brother') : '') + '</span>' +
      '<span class="bal-row-total ' + (r.led.balance > 0 ? 'is-owing' : 'is-clear') + '">' + money(r.led.balance) + '</span>' +
      '<span class="bal-row-chips">' + chips + '</span></summary>' +
      '<div class="bal-row-body">' + flagNote + overNote + body + buyout + '</div></details>';
  }

  // A payment, plan, waiver, buy-out or reversal is on its way: the buttons on the balances stay locked, or two taps record it twice.
  var writing = false;
  function lockBalances(on) {
    writing = on;
    $('bal-list').querySelectorAll('.act, .rev-btn, .rev-charge-btn').forEach(function (b) { b.disabled = on; });
  }

  function wireBalances() {
    $('bal-list').querySelectorAll('.act').forEach(function (b) {
      b.addEventListener('click', function () {
        if (writing) return;
        var a = this.getAttribute('data-a'), uid = this.getAttribute('data-uid'), key = this.getAttribute('data-key');
        if (a === 'payment') {
          var rd = this.closest('.rd');
          var amtEl = rd.querySelector('.pay-amt'), method = rd.querySelector('.pay-method').value;
          // A blank box records the amount owed (the placeholder). A typed 0, a negative number or junk is refused.
          var typed = String(amtEl.value || '').trim(), bad = amtEl.validity && amtEl.validity.badInput;
          var amt = !typed && !bad ? parseFloat(amtEl.placeholder) : parseFloat(typed);
          if (!(amt > 0)) return alert('Enter an amount above $0.');
          amt = Math.round(parseFloat((amt * 100).toFixed(4))) / 100;   // whole cents, from the typed value
          if (!(amt >= 0.01)) return alert('Enter an amount of at least $0.01.');
          return write(uid, { type: 'payment', chargeId: key, amount: amt, date: today(), method: method }, 'Payment ' + money(amt) + ' from ' + name(uid));
        }
        if (a === 'waiver') {
          var note = prompt('Waive the rest of this charge for ' + name(uid) + '? Reason:'); if (note === null) return;
          return write(uid, { type: 'waiver', chargeId: key, amount: 0, date: today(), note: note }, 'Waived ' + key + ' for ' + name(uid) + ': ' + note);
        }
        if (a === 'plan') {
          var due = prompt('Payment plan for ' + name(uid) + ': final due date (YYYY-MM-DD)', ''); if (due === null) return;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return alert('Use YYYY-MM-DD.');
          return write(uid, { type: 'plan', chargeId: key, date: today(), planDueDate: due, note: 'Payment plan' }, 'Payment plan for ' + name(uid) + ' due ' + due);
        }
        if (a === 'buyout') {
          try { PortalOps.requireReadable(all); } catch (e) { return alert(e.message); }
          var amount = parseFloat(this.getAttribute('data-amount')), total = C.round2(parseFloat(this.getAttribute('data-total')));   // 14.5 is 14.5: a buy-out leaves nothing
          if (!confirm('Record a ' + money(amount) + ' buy-out from ' + name(uid) + '? This charges and pays the fine and resets their ' + total + ' demerits to 0.')) return;
          var k = 'buyout_' + Date.now().toString(36);
          var updates = {};
          updates['ledger/' + term + '/' + uid + '/' + k] = Object.assign({ type: 'charge', item: 'Buy-out', amount: amount, dueDate: today(), date: today(), accruesLate: false, demeritsIfLate: 0 }, PortalOps.audit(me));
          updates['ledger/' + term + '/' + uid + '/' + k + '_pay'] = Object.assign({ type: 'payment', chargeId: k, amount: amount, date: today(), method: 'buyout' }, PortalOps.audit(me));
          updates['adjustments/' + term + '/' + uid + '/' + k] = Object.assign({ points: -total, reason: 'Buy-out paid (' + money(amount) + ') — demerits reset', date: today(), enteredBy: me.name || '' }, PortalOps.audit(me));
          return save(function () { return PortalOps.db.ref().update(updates); }, function () { PortalOps.logChange(term, 'buyout', uid, name(uid) + ' paid buy-out ' + money(amount) + ', ' + total + ' demerits reset', me); });
        }
      });
    });
    $('bal-list').querySelectorAll('.rev-charge-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (writing) return;
        var uid = this.closest('details.cand').getAttribute('data-uid'), key = this.getAttribute('data-key');
        var why = prompt('Reverse this charge for ' + name(uid) + '? Reason:'); if (why === null) return;
        if (!why.trim()) return alert('A reason is required.');
        write(uid, { type: 'reversal', reverses: key, date: today(), note: why.trim() }, 'Reversed charge ' + key + ' for ' + name(uid) + ': ' + why.trim());
      });
    });
    $('bal-list').querySelectorAll('.rev-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (writing) return;
        var uid = this.getAttribute('data-uid'), key = this.getAttribute('data-key');
        var why = prompt('Reverse this entry for ' + name(uid) + '? Reason:'); if (why === null) return;
        if (!why.trim()) return alert('A reason is required.');
        write(uid, { type: 'reversal', reverses: key, date: today(), note: why.trim() }, 'Reversed ' + key + ' for ' + name(uid) + ': ' + why.trim());
      });
    });
  }

  /**
   * One write on the balances: the semester is checked, send() writes, log() notes it, and the balances are read again.
   * typed: what was typed into a prompt. It is gone from the screen, so it is shown once more when nothing was written.
   */
  function save(send, log, typed) {
    var asked = false;
    lockBalances(true);
    return PortalOps.requireSameTerm(term).then(function () { asked = true; return send(); }).then(function () { log(); return reload(); })
      .catch(function (err) { alert((err.message || 'Failed.') + (!asked && typed ? '\n\nYou typed: ' + typed : '')); })
      .then(function () { lockBalances(false); });
  }
  function write(uid, entry, logText) {
    return save(function () { return PortalOps.addLedgerEntry(term, uid, entry, me); }, function () { PortalOps.logChange(term, 'ledger', uid, logText, me); }, entry.planDueDate || entry.note);
  }

  // ── Export ──

  function exportXlsx() {
    if (typeof XLSX === 'undefined') return alert('The Excel tool is not loaded yet. Try again in a few seconds, or reload the page.');
    var rows = summaries();
    var wb = XLSX.utils.book_new();
    var overview = [['Charged - Paid - Waived - Carried + Late fees + Overpaid = Balance. This holds unless a waiver or carry is larger than what its charge needed (the page cannot create one, but imported or hand-made entries can).'], ['Brother', 'Roll', 'Status', 'Charged', 'Paid', 'Waived', 'Carried', 'Overpaid', 'Late fees', 'Balance', 'Standing']];
    rows.forEach(function (r) { overview.push([r.name, r.roll, r.status, r.led.totalCharged, r.led.totalPaid, r.led.totalWaived, r.led.totalCarried, r.led.overpaid, r.led.lateFees, r.led.balance, r.dem.standing]); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overview), 'Balances');
    var detail = [['Brother', 'Item', 'Amount', 'Due', 'Status', 'Paid', 'Waived', 'Carried', 'Late fee', 'Remaining', 'Owed']];
    rows.forEach(function (r) { r.led.charges.forEach(function (c) { detail.push([r.name, c.item, c.amount, c.dueDate || '', c.status, c.paid, c.waived, c.carried, c.lateFee, c.remaining, c.owed]); }); });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detail), 'Charges');
    XLSX.writeFile(wb, 'treasurer_' + term + '.xlsx');
  }

  function renderAll() { renderDues(); renderFeeList(); renderBalances(); }

  function init() {
    PortalAuth.requirePerm('finance').then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return;
      term = PortalOps.currentTerm();
      $('btn-charge-dues').addEventListener('click', function () { chargeDues('brother'); });
      $('btn-charge-pnm').addEventListener('click', function () { chargeDues('pnm'); });
      $('btn-charge-fee').addEventListener('click', chargeFee);
      $('fee-search').addEventListener('input', renderFeeList);
      $('fee-all').addEventListener('click', function () { people(function (p) { return C.isActiveStatus(p.status, S); }).forEach(function (u) { feeSel[u] = true; }); renderFeeList(); });
      $('fee-none').addEventListener('click', function () { feeSel = {}; renderFeeList(); });
      $('bal-search').addEventListener('input', renderBalances);
      $('bal-filter').addEventListener('change', renderBalances);
      $('btn-export-xlsx').addEventListener('click', exportXlsx);
      return reload().then(function () { pickFeeKind(); $('fee-kind').addEventListener('change', pickFeeKind); });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
