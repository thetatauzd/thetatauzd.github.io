/**
 * Totals check for the Brother Portal. Load it in a signed-in officer tab on a portal page (so PortalOps and
 * OpsCore are there):
 *   var s=document.createElement('script'); s.src='/scripts/totals-check.js'; document.head.appendChild(s);
 * PortalTotalsCheck.save('F26', '2026-12-14') stores each brother's [demerits, standing, ledger balance,
 * approved service hours] in localStorage; .compare(term, asOf) recomputes and returns { same: n, differ: [uid] }.
 * It never prints or returns names or numbers. Read-only against the database.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined') {
    console.log('totals-check.js runs in a signed-in portal tab. Load it with a script tag, then call PortalTotalsCheck.save("F26", "2026-12-14") and .compare("F26", "2026-12-14").');
    process.exit(0);
  }

  function key(term) { return 'totals-' + term; }

  function compute(term, asOf) {
    return PortalOps.loadTermFacts(term).then(function (all) {
      if (all.denied && all.denied.length) {
        throw new Error('This account cannot read ' + all.denied.join(', ') + ' for ' + term + ', so the totals would be wrong. Use an admin account.');
      }
      var out = {};
      Object.keys(all.directory || {}).forEach(function (uid) {
        var facts = PortalOps.factsFor(term, uid, all);
        // The pages' rule: a closed term answers from the pledge list it saved when it closed (member.js, Stats);
        // the open term from pledgeRules (pledges, and new brothers in the term they pledged).
        var entry = all.directory[uid] || {};
        var pnm = OpsCore.isClosedTerm(all.termRecord) ? OpsCore.pnmInTerm(all.termRecord, uid, entry.status) : OpsCore.pledgeRules(entry, term);
        var d = OpsCore.computeDemerits(uid, facts, all.settings, { pnm: pnm, asOf: asOf, term: term });
        var l = OpsCore.ledgerSummary(facts.ledger, all.settings, { asOf: asOf });
        out[uid] = [d.total, d.standing, l.balance, (d.service || {}).approvedHours];
      });
      return out;
    });
  }

  function save(term, asOf) {
    return compute(term, asOf).then(function (out) {
      localStorage.setItem(key(term), JSON.stringify({ asOf: asOf, data: out }));
      return { saved: Object.keys(out).length };
    });
  }

  function compare(term, asOf) {
    var raw = JSON.parse(localStorage.getItem(key(term)) || 'null');
    if (!raw) return Promise.reject(new Error('Nothing saved for ' + term + '. Run save first.'));
    // New format { asOf, data }; the older bare map has no date (asOf unknown).
    var stamped = raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && 'asOf' in raw;
    var old = stamped ? raw.data : raw;
    if (stamped && raw.asOf !== asOf) {
      return Promise.reject(new Error('The baseline for ' + term + ' was saved as of ' + raw.asOf + ', not ' + asOf + '. Compare with the same date or save again.'));
    }
    return compute(term, asOf).then(function (now) {
      var uids = {}, differ = [], same = 0;
      Object.keys(old).concat(Object.keys(now)).forEach(function (u) { uids[u] = true; });
      Object.keys(uids).forEach(function (u) {
        if (JSON.stringify(old[u]) === JSON.stringify(now[u])) same++; else differ.push(u);
      });
      return { same: same, differ: differ };
    });
  }

  window.PortalTotalsCheck = { save: save, compare: compare };
})();
