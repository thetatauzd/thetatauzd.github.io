/**
 * PledgeDb: what a pledge may read about his class, for his Home and the Weekly form.
 *   mine(uid)  { settings (this semester's), term, directory, classId, cls, forms, answers, marks, service, ledger }
 * classId and cls are null for somebody in no class. ledger is null when it cannot be read, so that nobody is told he paid
 * nothing; everything else rejects. service has the hours of the semester before too (OpsCore.pledgeEntries).
 */
(function (global) {
  'use strict';

  function read(path) { return global.PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); }

  function mine(uid) {
    var C = global.OpsCore, out = { classId: null, cls: null, forms: {}, answers: {}, marks: {}, ledger: null }, pledge;
    return Promise.all([global.PortalOps.loadSettings(), global.PortalOps.loadDirectory(), read('pledges/' + uid)]).then(function (r) {
      var last;
      out.term = global.PortalOps.currentTerm(); out.settings = global.PortalOps.termSettings(r[0], out.term); out.directory = r[1]; pledge = r[2] || {};
      if (pledge.classId && !pledge.depledgedAt) out.classId = pledge.classId;
      last = C.prevTerm(out.term);
      return Promise.all([
        read('service/' + out.term + '/' + uid), last ? read('service/' + last + '/' + uid).catch(function () { return null; }) : null,
        out.classId ? read('pledgeClasses/' + out.classId) : null, out.classId ? read('pledgeForms/' + out.classId) : null, out.classId ? read('pledgeWeeks/' + out.classId + '/' + uid) : null
      ]);
    }).then(function (r) {
      out.service = C.pledgeEntries(pledge, r[1], r[0]);
      out.cls = r[2]; out.forms = r[3] || {}; out.answers = r[4] || {};
      if (!out.cls) { out.classId = null; return out; }
      // Only his own mark of each day can be read, so one read for each. The dues are kept with the semester of the class.
      var days = global.PledgeCore.roll(out.cls);
      return Promise.all([read('ledger/' + (out.cls.termId || out.term) + '/' + uid).then(function (l) { return l || {}; }, function () { return null; })]
        .concat(days.map(function (d) { return read('pledgeAttendance/' + out.classId + '/' + d.key + '/' + uid); }))).then(function (m) {
        out.ledger = m[0];
        days.forEach(function (d, i) { if (m[i + 1]) out.marks[d.key] = m[i + 1]; });
        return out;
      });
    });
  }

  global.PledgeDb = { mine: mine };
})(typeof window !== 'undefined' ? window : this);
