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
    ]).then(function (r) { all = r[0]; earlyAlum = r[1]; lastRec = r[2]; S = all.settings; termRec = all.termRecord || {}; Object.keys(stale).forEach(function (u) { delete said[u]; }); stale = {}; renderAll(); });
  }

  /** Pays brother dues this term: a status charged dues, and not on pledge rules (a new brother is not charged in the term he pledged). */
  function paysDues(p) { return C.paysDues(p, term, S); }
  /** An approved Early Alumnus this term pays his fee, never brother dues (OpsCore.earlyAlumApproved). */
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
    $('tr-dues-charged').textContent = termRec.duesChargedAt ? day(new Date(termRec.duesChargedAt)) : '';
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

  function ledgerDenied() { return (all.denied || []).indexOf('ledger') !== -1; }
  /** Without the ledger everybody looks uncharged: says so and returns true. */
  function noLedger(statusId) {
    if (!ledgerDenied()) return false;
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
      eaSkipped++;   // an approved Early Alumnus pays his fee instead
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
    // The semester's dues day is the brothers' day. PNM dues keep theirs on the charge only.
    if (!isPnm) { updates['terms/' + term + '/duesDueDate'] = due; updates['terms/' + term + '/duesChargedAt'] = new Date().toISOString(); }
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
    if (kind.trip && /dues|early alum/i.test(item)) return setStatus('fee-status', 'That is not a trip. This semester\'s dues are in the list, and approving an Early Alumnus charges the fee. For money from an earlier semester, use a name like "' + C.termName(C.prevTerm(term)) + ' balance" and untick Late fees apply.', 'error');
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

  /**
   * Everybody with a charge, and whoever is in bad standing without one: their buy-out is recorded here too. And whose only
   * charge was just reversed: the row is the only place that says so. When the ledger could not be read nobody is known to be
   * without a charge, so nobody is listed.
   */
  function summaries() {
    var out = [], asOf = today();   // the day, not the hour: the last day of a payment plan still counts
    people().forEach(function (uid) {
      var led = C.ledgerSummary(all.ledger[uid], S, { asOf: asOf });
      var d = all.directory[uid];
      var dem = C.computeDemerits(uid, PortalOps.factsFor(term, uid, all), S, { pnm: C.pledgeRules(d, term), term: term, asOf: asOf });   // a pledge, or a new brother in the term he pledged, owes the pledge hours, as on Stats
      if (!led.charges.length && (ledgerDenied() || !(said[uid] || (dem.standing === 'bad' && dem.buyout)))) return;
      // flag: brother dues charged while his status no longer pays them ('reverse' or 'refund', OpsCore.duesStatusFlag)
      out.push({ uid: uid, name: name(uid), roll: C.rollKey(d.rollNumber), status: d.status, pays: pays(uid), isNew: newBrother(d), led: led, dem: dem, flag: C.duesStatusFlag(led, d.status, S) });
    });
    return out;
  }

  var drawn = '';   // the day the balances were drawn: Paid on and the late fees in them are of that day
  function renderBalances() {
    drawn = today();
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
      if (said[r.uid]) return true;   // paid in full with the filter on Owing: the row is the only place that says it was saved
      var anyLate = r.led.charges.some(function (c) { return c.status === 'late'; }), anyPlan = r.led.charges.some(function (c) { return c.status === 'plan'; });
      if (f === 'owing') return r.led.balance > 0;
      if (f === 'late') return anyLate;
      if (f === 'plan') return anyPlan;
      if (f === 'clear') return r.led.charges.length && r.led.balance <= 0;
      if (f === 'duesfix') return !!r.flag;
      return true;
    }).sort(function (a, b) { return b.led.balance - a.led.balance || a.name.localeCompare(b.name); });
    $('bal-list').innerHTML = shown.length ? shown.map(renderPerson).join('') : '<p class="section-empty">Nobody matches.</p>';
    wireBalances();
    lockBalances(writing);
  }

  // The "reverse charge" button (HTML), only for a charge OpsCore.canReverseCharge allows.
  function reverseChargeBtn(c) {
    if (!C.canReverseCharge(c)) return '';
    return '<button type="button" class="btn-text rev-charge-btn" data-key="' + esc(c.key) + '">reverse charge</button>';
  }

  /** One labelled box in the forms of a charge. Its id says whose it is, so that what is typed in it is kept (typed). */
  function cell(cls, id, label, attrs) {
    return '<div class="' + cls + '-cell"><label class="field-label" for="' + id + '">' + label + '</label><input class="field ' + cls + '" id="' + id + '" ' + attrs + '></div>';
  }

  /** What is owed on a charge, for the waiver form. How much of it is late fee is said only while nothing is waived: after that it cannot be told apart. */
  function owedText(c) {
    if (c.waived) return 'They owe ' + money(c.owed) + ' on this charge. ' + money(c.waived) + ' is waived already.';
    return 'They owe ' + money(c.owed) + ' on this charge' + (!c.lateFee ? '' : c.feeOnly ? ', all of it late fee' : ', ' + money(c.lateFee) + ' of it late fee') + '.';
  }

  // One brother: name, roll and balance on the first line, a chip per charge under it. Open, one box (.rd) per
  // charge: item and status, amount and due date, history lines with "reverse", and the payment form. Payment plan and Waive
  // open a form of their own under it.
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
      var id = esc(r.uid + '/' + c.key + '/');
      var acts = c.settled ? '' :
        '<div class="pay-form">' +
        '<div class="pay-amt-cell"><label class="field-label" for="' + id + 'payment-amt">Amount</label><input class="field pay-amt" id="' + id + 'payment-amt" type="number" step="0.01" placeholder="' + c.owed + '"></div>' +
        cell('pay-date', id + 'payment-date', 'Paid on', 'type="date" value="' + today() + '"') +
        '<select class="field pay-method" id="' + id + 'payment-method" aria-label="Payment method"><option value="venmo">Venmo</option><option value="cash">Cash</option><option value="check">Check</option><option value="zelle">Zelle</option><option value="other">Other</option></select>' +
        '<button type="button" class="btn act pay-record" data-a="payment" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Record payment</button>' +
        '<button type="button" class="btn secondary pay-half pay-toggle" data-form="plan" aria-expanded="false">Payment plan</button>' +
        '<button type="button" class="btn secondary pay-half pay-toggle" data-form="waiver" aria-expanded="false">Waive</button></div>' +
        '<div class="pay-form pay-more hidden" data-form="plan">' +
        cell('plan-due', id + 'plan-due', 'Last day to pay', 'type="date"') +
        '<p class="step-hint">Late fees, and demerits for paying late, pause until that day. If it is still unpaid after it, late fees count from the first due date again.' +
        (c.onPlan ? ' This replaces the plan they have now and brings back the late fees up to today.' : '') + '</p>' +
        '<button type="button" class="btn act pay-save" data-a="plan" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Save payment plan</button>' +
        '<button type="button" class="btn ghost pay-close">Close</button></div>' +
        '<div class="pay-form pay-more hidden" data-form="waiver">' +
        cell('waive-amt', id + 'waiver-amt', 'Amount to waive', 'type="number" step="0.01" placeholder="' + c.owed + '"') +
        cell('waive-why', id + 'waiver-why', 'Reason', 'type="text" autocomplete="off"') +
        '<p class="step-hint">' + owedText(c) + ' An empty amount waives all of it. After a waiver this charge gets no more late fees, and no demerits for paying late.</p>' +
        '<button type="button" class="btn act pay-save" data-a="waiver" data-uid="' + esc(r.uid) + '" data-key="' + esc(c.key) + '">Save waiver</button>' +
        '<button type="button" class="btn ghost pay-close">Close</button></div>';
      var status = c.status === 'fee' ? 'late fee owed' : (c.status === 'carried' ? 'carried to ' + (c.carriedTo ? C.termName(c.carriedTo) : 'the next term') : c.status);
      return '<div class="rd">' +
        '<div class="charge-head"><span class="charge-item">' + esc(c.item) + '</span>' + pill(status, c.status === 'paid' || c.status === 'waived' || c.status === 'carried' ? 'good' : (c.status === 'late' ? 'bad' : 'warn')) + '</div>' +
        '<div class="charge-meta"><span>' + money(c.amount) + (c.dueDate ? ' · due ' + esc(day(c.dueDate)) : '') + '</span>' + reverseChargeBtn(c) + '</div>' +
        (c.lateFee ? '<div class="charge-late">+' + money(c.lateFee) + ' late fee</div>' : '') +
        (c.onPlan && c.planDueDate ? '<div class="charge-meta">Plan due ' + esc(day(c.planDueDate)) + '</div>' : '') +
        hist + acts + '</div>';
    }).join('');
    var overNote = over ? '<div class="rd rd--warn">Overpaid ' + money(r.led.overpaid) + '. Refund it, or reverse the payment and record it again on what they owe.' +
      (r.led.charges.some(function (c) { return c.overpaid && c.waived; }) ? ' Was a late fee waived that they do not owe any more? Then reverse the waiver instead.' : '') + '</div>' : '';
    // Dues charged, but the status no longer pays them: what to do (no money changes here; the buttons below do it)
    // Dues for a term he is Co-op, Abroad or Alumni for are fixed; dues he owed before graduating at the term's end stand.
    var flagNote = !r.flag ? '' : '<div class="rd rd--warn">Status is now ' + esc(statusLabel(r.status)) + ', which does not pay dues. If they are ' +
      esc(statusLabel(r.status)) + ' for this semester, ' +
      (r.flag === 'refund' ? 'reverse the payment and the dues charge, then refund or record it.' : 'reverse the dues charge (reverse charge, below).') +
      ' If they paid or owed dues as a brother and became Alumni at the end of the semester, leave the charges: this row goes away at Start. Settle it before Start either way.</div>';
    var buyout = r.dem.standing === 'bad' && r.dem.buyout ? '<div class="rd rd--bad"><p class="charge-bad">Bad standing · buy-out ' + money(r.dem.buyout) + ' resets ' + r.dem.total + ' demerits to 0</p><button type="button" class="btn secondary btn-block act" data-a="buyout" data-uid="' + esc(r.uid) + '" data-amount="' + r.dem.buyout + '" data-total="' + r.dem.total + '">Record buy-out paid</button></div>' : '';
    var line = said[r.uid] || ['', ''];
    return '<details class="cand bal-row" data-uid="' + esc(r.uid) + '"><summary>' +
      '<span class="bal-row-name">' + esc(r.name) + (r.roll ? ' <span class="bal-row-roll">#' + esc(r.roll) + '</span>' : '') + (C.isActiveStatus(r.status, S) ? '' : ' ' + pill(r.status)) + (r.isNew ? ' ' + pill('New brother') : '') + '</span>' +
      '<span class="bal-row-total ' + (r.led.balance > 0 ? 'is-owing' : 'is-clear') + '">' + money(r.led.balance) + '</span>' +
      '<span class="bal-row-chips">' + chips + '</span></summary>' +
      '<div class="bal-row-body">' + '<p class="status-line' + (line[1] ? ' ' + line[1] : '') + '" role="status">' + esc(line[0]) + '</p>' + flagNote + overNote + body + buyout + '</div></details>';
  }

  // A payment, plan, waiver, buy-out or reversal is on its way: the buttons on the balances stay locked, or two taps record it twice.
  // stale: whose row still shows the numbers from before a save (see save). Theirs stay locked until the balances are read again.
  // said: the line on top of a row, [text, kind]: what the last save is doing or did. A row with a line is listed whatever the filter says.
  var writing = false, stale = {}, said = {};
  /** Writes the line on top of a row at once, without drawing the list again ('' empties it). */
  function say(uid, text, kind) {
    if (text) said[uid] = [text, kind || '']; else delete said[uid];
    $('bal-list').querySelectorAll('.bal-row').forEach(function (d) {
      if (d.getAttribute('data-uid') !== uid) return;
      var p = d.querySelector('.status-line');
      p.textContent = text; p.className = 'status-line' + (kind ? ' ' + kind : '');
    });
  }
  /** Empties the lines of earlier saves. A locked row keeps its line: it says why it is locked. */
  function dropLines() { if (!writing) Object.keys(said).forEach(function (u) { if (!stale[u]) say(u, ''); }); }
  function lockBalances(on) {
    writing = on;
    $('bal-list').querySelectorAll('.act, .rev-btn, .rev-charge-btn').forEach(function (b) { b.disabled = on || !!stale[b.closest('.bal-row').getAttribute('data-uid')]; });
  }

  // What is open and typed on the balances, so that drawing the list again (a save, the search box) neither closes nor
  // empties it: rows by uid, the plan or waiver form of a charge by uid/key, the boxes by their id (uid/key/form-name).
  // After a save only the row it was for stays open: the list is in a new order then, and another open row could come to lie
  // under the finger with the same button.
  var openRows = {}, openForm = {}, typed = {};
  function keepTyped(e) {
    var el = e.target;
    if (!el.id) return;
    typed[el.id] = el.value;
    if (el.classList.contains('pay-date')) showOwed(el);
  }
  /** Shows the plan or the waiver form of a charge and hides the other one ('' hides both). What was typed stays in them. */
  function showForm(rd, form) {
    rd.querySelectorAll('.pay-more').forEach(function (f) { f.classList.toggle('hidden', f.getAttribute('data-form') !== form); });
    rd.querySelectorAll('.pay-toggle').forEach(function (b) { b.setAttribute('aria-expanded', String(b.getAttribute('data-form') === form)); });
  }
  /** The person and the charge a box or button belongs to: [uid, key]. */
  function whose(el) { var b = el.closest('.rd').querySelector('.pay-record'); return [b.getAttribute('data-uid'), b.getAttribute('data-key')]; }

  /**
   * '' or what is wrong with the day a payment on this charge came in. The first day that counts is the semester's first day
   * (today while that is still to come), or the charge's due date when that is earlier: money that came by then is not late.
   */
  function paidOnProblem(date, uid, key) {
    var first = termRec.startDate > today() ? today() : termRec.startDate, due = C.ymd(all.ledger[uid][key].dueDate);
    if (due && due < first) first = due;
    var p = C.serviceDateProblem(date, today(), { startDate: first });
    if (p === 'missing') return 'Pick the day they paid under Paid on.';
    if (p === 'future') return fmtDate(date) + ' has not come yet. Pick the day they paid.';
    return p ? fmtDate(date) + ' is before this semester. For money that came earlier, pick ' + fmtDate(first) + '.' : '';
  }
  function chargeOn(uid, key, date) {
    return C.ledgerSummary(all.ledger[uid], S, { asOf: date }).charges.filter(function (c) { return c.key === key; })[0];
  }
  /**
   * An empty amount box stands for what was owed on the day in Paid on, and shows it. ledgerSummary counts the late fee up to
   * that day, but takes off every payment and waiver, also a later one. With a later one there is no such amount: it has to be typed.
   */
  function showOwed(dateEl) {
    var w = whose(dateEl), date = dateEl.value, c = paidOnProblem(date, w[0], w[1]) ? null : chargeOn(w[0], w[1], date);
    var later = c && c.history.some(function (h) { return h.type !== 'plan' && h.date > date; });
    dateEl.closest('.rd').querySelector('.pay-amt').setAttribute('placeholder', c && !later ? c.owed : '');
  }
  /** The amount in a box, in whole cents; an empty one stands for none. A 0, a negative number and junk are refused: null. */
  function amountIn(el, none, whyNone) {
    var text = String(el.value || '').trim(), empty = !text && !(el.validity && el.validity.badInput);
    var n = empty ? none : parseFloat(text);
    if (!(n > 0)) { alert(empty && whyNone || 'Enter an amount above $0.'); return null; }
    n = Math.round(parseFloat((n * 100).toFixed(4))) / 100;   // whole cents, from the typed value
    if (!(n >= 0.01)) { alert('Enter an amount of at least $0.01.'); return null; }
    return n;
  }

  function wireBalances() {
    $('bal-list').querySelectorAll('.bal-row').forEach(function (d) {
      d.open = !!openRows[d.getAttribute('data-uid')];
      d.addEventListener('toggle', function () { openRows[this.getAttribute('data-uid')] = this.open; });
    });
    $('bal-list').querySelectorAll('.pay-form .field').forEach(function (el) {
      if (!(el.id in typed)) return;
      el.value = typed[el.id];
      if (el.classList.contains('pay-date')) showOwed(el);
    });
    $('bal-list').querySelectorAll('.pay-toggle').forEach(function (b) {
      var id = whose(b).join('/'), form = b.getAttribute('data-form');
      if (openForm[id] === form) showForm(b.closest('.rd'), form);
      b.addEventListener('click', function () { openForm[id] = openForm[id] === form ? '' : form; showForm(this.closest('.rd'), openForm[id]); });
    });
    $('bal-list').querySelectorAll('.pay-close').forEach(function (b) {
      b.addEventListener('click', function () {
        var rd = this.closest('.rd'), id = whose(this).join('/'), form = openForm[id];
        openForm[id] = ''; showForm(rd, '');
        rd.querySelectorAll('.pay-toggle').forEach(function (t) { if (t.getAttribute('data-form') === form) t.focus(); });
      });
    });
    $('bal-list').querySelectorAll('.act').forEach(function (b) {
      b.addEventListener('click', function () {
        if (this.disabled) return;
        if (drawn !== today()) {   // the page was open overnight: an old Paid on would hide a late fee
          renderBalances();
          return alert('This page was open overnight, so the late fees and the day under Paid on were brought up to date. Check them, then press again.');
        }
        var a = this.getAttribute('data-a'), uid = this.getAttribute('data-uid'), key = this.getAttribute('data-key');
        var rd = this.closest('.rd');
        if (a === 'payment') {
          var amtEl = rd.querySelector('.pay-amt'), method = rd.querySelector('.pay-method').value, paidOn = rd.querySelector('.pay-date').value;
          var wrong = paidOnProblem(paidOn, uid, key);
          if (wrong) return alert(wrong);
          var amt = amountIn(amtEl, parseFloat(amtEl.getAttribute('placeholder')), 'This charge has a payment or waiver after ' + fmtDate(paidOn) + ', so an empty amount is not clear. Type what they paid.');
          if (amt === null) return;
          return write(uid, { type: 'payment', chargeId: key, amount: amt, date: paidOn, method: method }, 'Payment ' + money(amt) + ' from ' + name(uid) + (paidOn === today() ? '' : ', paid ' + fmtDate(paidOn)));
        }
        if (a === 'waiver') {
          var owed = chargeOn(uid, key, today()).owed, off = amountIn(rd.querySelector('.waive-amt'), owed), note = rd.querySelector('.waive-why').value.trim();
          if (off === null) return;
          if (off > owed) return alert('They owe ' + money(owed) + ' on this charge. Enter that or less.');
          if (!note) return alert('A reason is required.');
          // Everything is written as 0, "the rest": it stays everything when a payment from an earlier day is recorded later.
          return write(uid, { type: 'waiver', chargeId: key, amount: off === owed ? 0 : off, date: today(), note: note }, 'Waived ' + money(off) + ' of ' + key + ' for ' + name(uid) + ': ' + note);
        }
        if (a === 'plan') {
          var due = rd.querySelector('.plan-due').value, when = C.serviceDateProblem(due, today());
          if (when === 'missing') return alert('Pick the last day to pay.');
          if (when !== 'future') return alert('Pick a day after today.');
          return write(uid, { type: 'plan', chargeId: key, date: today(), planDueDate: due, note: 'Payment plan' }, 'Payment plan for ' + name(uid) + ' due ' + due);
        }
        if (a === 'buyout') {
          try { PortalOps.requireReadable(all); } catch (e) { return alert(e.message); }
          var amount = parseFloat(this.getAttribute('data-amount')), total = C.round2(parseFloat(this.getAttribute('data-total')));   // 14.5 is 14.5: a buy-out leaves nothing
          if (!confirm('Record a ' + money(amount) + ' buy-out from ' + name(uid) + '? This charges and pays the fine and resets their ' + total + ' demerits to 0.')) return;
          // Counted (buyout_1, buyout_2, ...): from a second page that still shows the demerits it is the same key, and the rules refuse it.
          var k = 'buyout_' + (Object.keys(all.ledger[uid] || {}).filter(function (x) { return /^buyout_/.test(x) && !/_pay$/.test(x); }).length + 1);
          var updates = {}, stamp = PortalOps.audit(me);
          updates['ledger/' + term + '/' + uid + '/' + k] = Object.assign({ type: 'charge', item: 'Buy-out', amount: amount, dueDate: today(), date: today(), accruesLate: false, demeritsIfLate: 0 }, stamp);
          updates['ledger/' + term + '/' + uid + '/' + k + '_pay'] = Object.assign({ type: 'payment', chargeId: k, amount: amount, date: today(), method: 'buyout' }, stamp);
          updates['adjustments/' + term + '/' + uid + '/' + k] = Object.assign({ points: -total, reason: 'Buy-out paid (' + money(amount) + ') — demerits reset', date: today(), enteredBy: me.name || '' }, stamp);
          return save(uid, k, 'Buy-out of ' + money(amount) + ' saved.', function () { return PortalOps.db.ref().update(updates); }, function () { PortalOps.logChange(term, 'buyout', uid, name(uid) + ' paid buy-out ' + money(amount) + ', ' + total + ' demerits reset', me); }, '', stamp);
        }
      });
    });
    $('bal-list').querySelectorAll('.rev-charge-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (this.disabled) return;
        var uid = this.closest('details.cand').getAttribute('data-uid'), key = this.getAttribute('data-key');
        var why = prompt('Reverse this charge for ' + name(uid) + '? Reason:'); if (why === null) return;
        if (!why.trim()) return alert('A reason is required.');
        write(uid, { type: 'reversal', reverses: key, date: today(), note: why.trim() }, 'Reversed charge ' + key + ' for ' + name(uid) + ': ' + why.trim());
      });
    });
    $('bal-list').querySelectorAll('.rev-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        if (this.disabled) return;
        var uid = this.getAttribute('data-uid'), key = this.getAttribute('data-key');
        var why = prompt('Reverse this entry for ' + name(uid) + '? Reason:'); if (why === null) return;
        if (!why.trim()) return alert('A reason is required.');
        write(uid, { type: 'reversal', reverses: key, date: today(), note: why.trim() }, 'Reversed ' + key + ' for ' + name(uid) + ': ' + why.trim());
      });
    });
  }

  /**
   * One write on the balances of uid: the semester is checked, send() writes the ledger entry key, log() notes it, and the
   * balances are read again. The row says Saving… meanwhile, then doneText; nothing when nothing was written.
   * A refusal is checked against the ledger, as in saveCharges: when the connection drops before the answer, Firebase sends the
   * entry again and the rules refuse the copy, although it is there.
   * When the balances cannot be read the page says so and that row stays locked, or it is entered twice.
   * promptText: what was typed into a prompt. It is gone from the screen, so it is shown once more when nothing was written. The
   * forms do not need it: what is typed in them stays.
   * stamp: who and when (PortalOps.audit) of a buy-out: an entry there with another one is somebody else's, so this one was not saved.
   */
  function save(uid, key, doneText, send, log, promptText, stamp) {
    var asked = false, refused = null;
    dropLines(); lockBalances(true); say(uid, 'Saving…');
    function saved() { say(uid, doneText, 'success'); openRows = {}; openRows[uid] = true; log(); }
    function read() { return reload().then(function () { return !ledgerDenied(); }, function () { return false; }); }
    /** The row was not read again: it says why, and its buttons stay locked. */
    function locked(text) { stale[uid] = true; said[uid] = [text, 'error']; renderBalances(); alert(text); }
    return PortalOps.requireSameTerm(term).then(function () {
      asked = true;
      return send().then(saved, function (err) { refused = err || {}; });
    }).then(read).then(function (ok) {
      if (!ok) return locked(refused ? 'It is not clear whether this was saved. Reload the page and look at this person before you enter it again.' : 'This is saved. The balances could not be loaded again, so reload the page to see it. Do not enter it a second time.');
      if (!refused) return;
      var there = (all.ledger[uid] || {})[key], other = there && stamp && (there.createdBy !== stamp.createdBy || there.createdAt !== stamp.createdAt);
      if (!there || other) { say(uid, ''); return alert(other ? 'A buy-out was recorded for ' + name(uid) + ' since this page was loaded, so this one was not saved. The balances are up to date now.' : refused.message || 'Failed.'); }
      saved(); renderBalances();
    }).catch(function (err) { if (!asked) say(uid, ''); alert((err.message || 'Failed.') + (!asked && promptText ? '\n\nYou typed: ' + promptText : '')); })
      .then(function () { lockBalances(false); });
  }
  function write(uid, entry, logText) {
    var key = PortalOps.db.ref('ledger/' + term + '/' + uid).push().key;
    var done = { payment: 'Payment of ' + money(entry.amount) + ' saved.', waiver: 'Waiver saved.', plan: 'Payment plan saved.', reversal: 'Reversed.' }[entry.type];
    return save(uid, key, done, function () { return PortalOps.addLedgerEntry(term, uid, entry, me, key); }, function () {
      PortalOps.logChange(term, 'ledger', uid, logText, me);
      var id = uid + '/' + entry.chargeId;   // saved: this form starts again
      Object.keys(typed).forEach(function (k) { if (k.indexOf(id + '/' + entry.type + '-') === 0) delete typed[k]; });
      if (openForm[id] === entry.type) delete openForm[id];
    }, entry.type === 'reversal' ? entry.note : '');
  }

  // ── Export ──

  function exportXlsx(XLSX) {
    var rows = summaries().filter(function (r) { return r.led.charges.length; });
    var wb = XLSX.utils.book_new();
    var overview = [['Charged - Paid - Waived - Carried + Late fees + Overpaid = Balance. This holds unless a waiver or carry is larger than what its charge needed.'], ['Brother', 'Roll', 'Status', 'Charged', 'Paid', 'Waived', 'Carried', 'Overpaid', 'Late fees', 'Balance', 'Standing']];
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
      $('bal-filter').addEventListener('change', function () { dropLines(); renderBalances(); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && drawn && drawn !== today()) renderBalances(); });   // back on a page left open overnight
      ['input', 'change'].forEach(function (t) { $('bal-list').addEventListener(t, keepTyped); });
      $('btn-export-xlsx').addEventListener('click', function () { PortalAuth.loadTool('xlsx', this).then(exportXlsx, function (e) { alert(e.message); }); });
      PortalOps.keepLive(['attendance/' + term, 'service/' + term, 'events/' + term, 'directory']);
      return reload().then(function () { pickFeeKind(); $('fee-kind').addEventListener('change', pickFeeKind); });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
