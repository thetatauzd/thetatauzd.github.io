/**
 * OpsCore — pure functions for chapter operations. No DOM, no Firebase.
 *
 * Everything the chapter tracks (demerits, standing, buy-outs, dues balances,
 * late fees, service requirements, pledge readiness) is COMPUTED here from
 * stored facts plus the settings in `settings/`. Change a rule in one place,
 * every page and export follows. `portal/ops-tests.html` checks these against
 * rows shaped like the retired Tracker (invented names) — run it after any change.
 *
 * Schema and rules are documented in portal/docs/ops-schema.md.
 */
(function (global) {
  'use strict';

  var SCHEMA_VERSION = 2;

  /** Capabilities the database rules understand. Positions map onto these. */
  var PERMS = ['finance', 'attendance', 'standards', 'service', 'pd', 'pledges', 'settings', 'tree', 'members', 'admin'];   // pd: approve PD hours; tree: edit the family tree; members: member records (brother updates)
  /** Names the positions editor shows where the key alone is unclear. */
  var PERM_LABELS = { pd: 'PD hours', members: 'Member records' };
  /** Capabilities only an admin may grant (the database rules guard the same four; Chapter Settings locks their boxes). */
  var ADMIN_ONLY_PERMS = ['settings', 'standards', 'tree', 'members'];
  /** The groups a position can be in, in the order the pages list them. A director works under a chair. */
  var POSITION_GROUPS = { officer: 'Officers', board: 'Boards', chair: 'Committee chairs', director: 'Directors' };

  /**
   * Default settings, seeded from the Fall 2026 bylaws, the Standards Board
   * procedures and the F26 Tracker's Config tab. Everything here is editable
   * on the Settings page; these only apply when a node is missing.
   */
  var DEFAULTS = {
    positions: {
      // Every exec position holds every capability (owner's decision, December 2026); chairs get theirs from Chapter Settings.
      regent:                  { label: 'Regent',                  group: 'officer', order: 1,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      vice_regent:             { label: 'Vice-Regent',             group: 'officer', order: 2,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      scribe:                  { label: 'Scribe',                  group: 'officer', order: 3,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      treasurer:               { label: 'Treasurer',               group: 'officer', order: 4,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      corresponding_secretary: { label: 'Corresponding Secretary', group: 'officer', order: 5,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      marshal:                 { label: 'Marshal',                 group: 'officer', order: 6,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      standards_chair:         { label: 'Standards Chair',         group: 'officer', order: 7,  perms: { finance: true, attendance: true, standards: true, service: true, pd: true, pledges: true, settings: true, tree: true, members: true } },
      standards_rep:           { label: 'Standards Class Rep',     group: 'board',   order: 8,  perms: {} },
      academic_chair:          { label: 'Academic Chair',          group: 'chair',   order: 20, perms: {} },
      brotherhood_chair:       { label: 'Brotherhood Chair',       group: 'chair',   order: 21, perms: {} },
      community_service_chair: { label: 'Community Service Chair', group: 'chair',   order: 22, perms: { service: true } },
      dei_chair:               { label: 'DEI Chair',               group: 'chair',   order: 23, perms: {} },
      fundraising_chair:       { label: 'Fundraising Chair',       group: 'chair',   order: 24, perms: {} },
      intramural_chair:        { label: 'Intramural Chair',        group: 'chair',   order: 25, perms: {} },
      outreach_chair:          { label: 'Outreach Chair',          group: 'chair',   order: 26, perms: {} },
      philanthropy_chair:      { label: 'Philanthropy Chair',      group: 'chair',   order: 27, perms: {} },
      professional_development_chair: { label: 'Professional Development Chair', group: 'chair', order: 28, perms: { pd: true } },
      public_relations_chair:  { label: 'Public Relations Chair',  group: 'chair',   order: 29, perms: {} },
      recruitment_chair:       { label: 'Recruitment Chair',       group: 'chair',   order: 30, perms: {} },
      social_chair:            { label: 'Social Chair',            group: 'chair',   order: 31, perms: {} },
      tailgate_chair:          { label: 'Tailgate Chair',          group: 'chair',   order: 32, perms: {} },
      technology_chair:        { label: 'Technology Chair',        group: 'chair',   order: 33, perms: { settings: true } },
      alumni_chair:            { label: 'Alumni Chair',            group: 'chair',   order: 34, perms: {} },
      family_chair:            { label: 'Family Weekend Chair',    group: 'chair',   order: 35, perms: {} },
      yearbook_chair:          { label: 'Yearbook Chair',          group: 'chair',   order: 36, perms: {} },
      // Titles only, one for each area the Vice-Regent's list gives directors. Another one is added in Chapter Settings.
      brotherhood_director:      { label: 'Brotherhood Director',      group: 'director', order: 40, perms: {} },
      dei_director:              { label: 'DEI Director',              group: 'director', order: 41, perms: {} },
      fundraising_director:      { label: 'Fundraising Director',      group: 'director', order: 42, perms: {} },
      public_relations_director: { label: 'Public Relations Director', group: 'director', order: 43, perms: {} },
      recruitment_director:      { label: 'Recruitment Director',      group: 'director', order: 44, perms: {} },
      yearbook_director:         { label: 'Yearbook Director',         group: 'director', order: 45, perms: {} },
      // They help the Marshal with the pledge class and get the same pledge page (owner's decision, December 2026).
      pledge_aunt:               { label: 'Pledge Aunt',               group: 'director', order: 46, perms: { pledges: true } },
      pledge_uncle:              { label: 'Pledge Uncle',              group: 'director', order: 47, perms: { pledges: true } }
    },
    statuses: {
      pending:   { label: 'Pending approval', order: 0, countsAsActive: false, chargedDues: false, votes: false },
      active:    { label: 'Active',           order: 1, countsAsActive: true,  chargedDues: true,  votes: true },
      coop:      { label: 'Co-op',            order: 2, countsAsActive: false, chargedDues: false, votes: false },
      abroad:    { label: 'Abroad',           order: 3, countsAsActive: false, chargedDues: false, votes: false },
      pnm:       { label: 'Pledge',           order: 5, countsAsActive: false, chargedDues: false, votes: false },
      alumnus:   { label: 'Alumni',           order: 6, countsAsActive: false, chargedDues: false, votes: false }
    },
    eventTypes: {
      chapter:      { label: 'Chapter Meeting',   order: 1, unexcused: 2, excused: 0, freePerTerm: 2, source: 'Bylaws Art. II Sec. 11: two absences from weekly meetings per semester' },
      voting:       { label: 'Voting Chapter',    order: 2, unexcused: 5, excused: 0, freePerTerm: 0, source: 'Standards procedures: the voting sessions after rush events; a weekly chapter with a vote in it is a Chapter Meeting' },
      rush:         { label: 'Rush Event',        order: 3, unexcused: 2, excused: 0, freePerTerm: 0, source: 'Standards procedures: attendance required at every Recruitment event' },
      initiation:   { label: 'Initiation',        order: 4, unexcused: 7, excused: 2, freePerTerm: 0, source: 'Standards procedures: excused still costs 2' },
      philanthropy: { label: 'Philanthropy Event',order: 5, unexcused: 7, excused: 2, freePerTerm: 0, source: 'Standards procedures: excused still costs 2' },
      committee:    { label: 'Committee Meeting', order: 6, unexcused: 1, excused: 0, freePerTerm: 0, source: 'Standards procedures' },
      pledge:       { label: 'Pledge Meeting',    order: 7, unexcused: 0, excused: 0, freePerTerm: 0, source: 'PNM meetings; tracked by the Marshal' },
      other:        { label: 'Other',             order: 8, unexcused: 0, excused: 0, freePerTerm: 0, source: 'Optional events. Credit attendance with an adjustment.' },
      lockin:       { label: 'Lock In',           order: 9, unexcused: 0, excused: 0, freePerTerm: 0, attended: -2, source: 'Chapter decision (December 2026): attending a lock-in takes 2 demerits off' }
    },
    /**
     * What counts as PD hours, from the chapter slides of 09/27 and 10/04/2026. hours 0: the brother types them.
     * dated: it happened on a day, so the form asks which one (an offer or a job is filed on the day it is sent).
     * hint: what to send as proof. off: not offered any more.
     */
    pdKinds: {
      job_offer:      { label: 'Job offer (seniors)', order: 10, hours: 5, dated: false, hint: 'A picture of the offer email or letter. Cover the pay and anything else private.' },
      grad_school:    { label: 'Grad school acceptance or other post-grad plan (seniors)', order: 20, hours: 5, dated: false, hint: 'A picture of the acceptance. Cover anything private.' },
      internship:     { label: 'Internship or part-time internship', order: 30, hours: 3, dated: false, hint: 'A picture of the offer, or of you at work. Cover the pay and anything else private.' },
      research:       { label: 'Active research', order: 40, hours: 2, dated: false, hint: 'A picture of you in the lab, or an email from your professor.' },
      interview:      { label: 'Interview for a job or internship', order: 50, hours: 1, dated: true, hint: 'A picture of the interview invitation.' },
      leadership:     { label: 'Exec or leadership role in another professional organization', order: 60, hours: 1, dated: false, hint: 'A picture of the officer page or the email naming you.' },
      tong_talk:      { label: 'Tong talk', order: 70, hours: 0.5, dated: true, hint: 'A picture of you there.' },
      company_dinner: { label: 'Company dinner', order: 80, hours: 2, dated: true, hint: 'A picture of you there.' },
      workshop:       { label: 'Workshop', order: 90, hours: 1, dated: true, hint: 'A picture of you there.' },
      other:          { label: 'Something else', order: 100, hours: 0, dated: true, hint: 'Type the hours you think it is worth. The PD chair decides.' }
    },
    policy: {
      warningThreshold: 7,
      badStandingThreshold: 10,
      // Internal and external hours count from Spring 2027 (kindsFrom): Fall 2026 was logged without a kind.
      // Nobody has to reach a number of service events any more (eventsRequired 0). Fall 2026 asked brothers for 3 and keeps that in its
      // own numbers (settings/sheetPolicy, then terms/F26/policy): the pages show events only for a term that asks for them.
      // Pledges need the brothers' 12 hours, at least 4 of them internal (the Marshal's decision, December 2026), the 4 from kindsFrom on. Whoever
      // pledged before pnmHoursFrom owed pnmHoursBefore. pnmEvents: a number of different events, 0 for none.
      service: { hoursRequired: 12, internalRequired: 4, externalRequired: 8, kindsFrom: 'S27', eventsRequired: 0, perHourShort: 1, perEventShort: 2, pnmHours: 12, pnmHoursFrom: 'S27', pnmHoursBefore: 8, pnmInternal: 4, pnmEvents: 0, pnmEventsFrom: 'S27', extraHourErases: 1 },
      // Passed by the chapter in Fall 2026, bylaws text to come: 1 demerit next term for each hour short. Pledges owe none.
      pd:      { fromTerm: 'S27', hoursRequired: 5, perHourShort: 1 },
      buyout:  { base: 50, baseDemerits: 10, step: 25, stepDemerits: 5, cap: 125 },
      dues:    { amount: 250, pnmAmount: 325, earlyAlumAmount: 90, graceDays: 1, lateLadder: [5, 5], lateAfterLadder: 10, demeritsIfLate: 0 },
      attendance: { excuseHoursBefore: 24, sicknessNeedsNote: true, defaultEventTime: '19:00' },
      quorum:  { business: 0.5, membership: 0.6667 },
      // chats and alumniChats: what the pledge pages count up to (the numbers of the Fall 2026 pledge sheet). Not a condition for initiation.
      pledge:  { minWeeks: 8, chats: 40, alumniChats: 3, initiationPct: 90, initiationMinActiveFraction: 0.6667, bidPct: 75, depledgePct: 50, flagStdDevs: 2, nationalExam: true, chapterExam: true, pinningFee: 30, initiationFee: 90 },
      gpa:     { member: 2.5, officer: 2.5 }
    }
  };

  // ── Small helpers ──

  function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  /** Deep-merge defaults under stored settings (stored wins). */
  function withDefaults(stored) {
    var out = clone(DEFAULTS);
    function merge(dst, src) {
      Object.keys(src || {}).forEach(function (k) {
        if (src[k] === undefined || src[k] === null) return;      // nothing stored: keep the default
        if (isObj(src[k]) && isObj(dst[k])) merge(dst[k], src[k]);
        else dst[k] = src[k];
      });
    }
    merge(out, stored || {});
    // Only a semester's own numbers (termSettings) can ask for service events. Chapter Settings saves all numbers at once, so an old 3 may still be stored there.
    if (!out.termRules) out.policy.service.eventsRequired = DEFAULTS.policy.service.eventsRequired;
    return out;
  }

  function values(obj) { return Object.keys(obj || {}).map(function (k) { var v = obj[k]; if (isObj(v)) v.key = k; return v; }); }
  function sortByOrder(list) { return list.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0) || String(a.label).localeCompare(String(b.label)); }); }

  /** A term's name from its id: 'F26' -> 'Fall 2026', 'S27' -> 'Spring 2027'; anything else comes back as it is. */
  function termName(id) {
    var m = /^([FS])(\d{2})$/.exec(String(id == null ? '' : id));
    if (!m) return id == null ? '' : String(id);
    return (m[1] === 'F' ? 'Fall 20' : 'Spring 20') + m[2];
  }

  /** A term's name: terms/{id}.label when it says more than the id (the live F26 record's label is just 'F26'), else termName(id). */
  function termLabel(rec, id) { return (rec && rec.label && rec.label !== id) ? rec.label : termName(id); }

  /** A member status as people read it: 'coop' -> 'Co-op' (no status is Active). */
  function statusLabel(status, settings) {
    var s = status || 'active', def = (withDefaults(settings).statuses || {})[s];
    return (def && def.label) || cap(s);
  }

  /** Firebase-safe key from free text ("Sam Rivera Jr." → "sam_rivera_jr"). */
  function nameKey(name) {
    return String(name == null ? '' : name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }
  /** Digits-only roll number ("415X!" → "415"). Office suffixes are dropped. */
  function rollKey(roll) {
    var m = String(roll == null ? '' : roll).match(/\d+/);
    return m ? String(parseInt(m[0], 10)) : '';
  }

  var MEMBER_GROUPS = [
    { key: 'active', label: 'Active' },
    { key: 'coop', label: 'Co-op & Abroad' },
    { key: 'pnm', label: 'Pledges' },
    { key: 'alumni', label: 'Alumni' },
    { key: 'other', label: 'Other' }
  ];
  var MEMBER_GROUP_OF = { active: 'active', coop: 'coop', abroad: 'coop', pnm: 'pnm', alumnus: 'alumni', graduated: 'alumni' };
  /**
   * Members for User Management: [{ key, label, uids }] in the order Active, Co-op & Abroad, Pledges, Alumni, Other
   * (empty groups left out). Pending accounts are not members and are skipped. Within a group: roll number ascending
   * as a number (a suffix like "398W!" sorts by its 398), then accounts with no roll number by name.
   */
  function groupMembers(users) {
    var by = {};
    Object.keys(users || {}).forEach(function (uid) {
      var u = users[uid] || {};
      var st = u.status || (u.role === 'pending' ? 'pending' : 'active');
      if (st === 'pending') return;
      var g = MEMBER_GROUP_OF.hasOwnProperty(st) ? MEMBER_GROUP_OF[st] : 'other';
      (by[g] = by[g] || []).push(uid);
    });
    function nm(uid) { return String((users[uid] || {}).name || '').toLowerCase(); }
    function rk(uid) { var r = rollKey((users[uid] || {}).rollNumber); return r === '' ? null : parseInt(r, 10); }
    return MEMBER_GROUPS.filter(function (g) { return by[g.key]; }).map(function (g) {
      by[g.key].sort(function (a, b) {
        var ra = rk(a), rb = rk(b);
        if (ra !== null && rb !== null && ra !== rb) return ra - rb;
        if ((ra === null) !== (rb === null)) return ra === null ? 1 : -1;
        return nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : (a < b ? -1 : a > b ? 1 : 0);
      });
      return { key: g.key, label: g.label, uids: by[g.key] };
    });
  }

  function money(n) {
    var v = Math.round((Number(n) || 0) * 100) / 100;
    var parts = Math.abs(v).toFixed(2).split('.');
    var s = '$' + parts[0].replace(/\B(?=(\d{3})+$)/g, ',') + (parts[1] === '00' ? '' : '.' + parts[1]);
    return v < 0 ? '-' + s : s;
  }
  /** First letter up ('cash' -> 'Cash'); anything empty is ''. */
  function cap(s) { s = String(s == null ? '' : s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  /** Parse 'YYYY-MM-DD', 'M/D/YYYY', ISO or epoch ms into a Date at local midnight (or null). */
  function toDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (typeof v === 'number') return new Date(v);
    var s = String(v).trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function ymd(d) {
    d = toDate(d); if (!d) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  /** One rule for "closed": a term record (not the placeholder true) with status closed and a closedAt that is a real time. */
  function isClosedTerm(rec) {
    return !!rec && typeof rec === 'object' && rec.status === 'closed' && !!rec.closedAt && !isNaN(new Date(rec.closedAt));
  }
  /** The LOCAL day a closed term closed (closedAt is an ISO time in UTC); '' when the term is not closed. */
  function closeDay(rec) { return isClosedTerm(rec) ? ymd(new Date(rec.closedAt)) : ''; }
  /**
   * Was uid a pledge in this term? A closed term that saved its pledge list (pnmSaved true, or a pnm map) answers from
   * it (Firebase drops an empty map, so the marker means nobody missing from the map was a pledge). Otherwise the
   * brother's status now (currentStatus) decides.
   */
  function pnmInTerm(rec, uid, currentStatus) {
    if (isClosedTerm(rec) && (rec.pnmSaved === true || (rec.pnm && typeof rec.pnm === 'object'))) return !!(rec.pnm && rec.pnm[uid]);
    return currentStatus === 'pnm';
  }
  function fmtDate(v) {
    var d = toDate(v); if (!d) return '—';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  /**
   * A date as the pages show it: 'Sep 10', with the year only when it is not this year ('Sep 10, 2026' read in 2027).
   * now defaults to today; '—' for a junk date.
   */
  function shortDate(v, now) {
    var d = toDate(v); if (!d) return '—';
    var n = toDate(now) || new Date();
    return d.getFullYear() === n.getFullYear() ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : fmtDate(d);
  }
  /** Whole calendar days from a to b (time of day and clock changes do not count). */
  function daysBetween(a, b) {
    a = toDate(a); b = toDate(b);
    if (!a || !b) return NaN;   // a junk date is never late
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  }

  // ── People: statuses, positions, permissions, legacy role ──

  /** A position's group. One with no group, or one the pages do not know, counts as a chair, so it is always listed. */
  function positionGroup(def) {
    var g = def && def.group;
    return Object.prototype.hasOwnProperty.call(POSITION_GROUPS, g) ? g : 'chair';
  }

  /** settings.positions as [{ key, label, list }], one entry for each group that has any, each list in its order. */
  function positionsByGroup(positions) {
    var all = sortByOrder(values(positions));
    return Object.keys(POSITION_GROUPS).map(function (g) {
      return { key: g, label: POSITION_GROUPS[g], list: all.filter(function (d) { return positionGroup(d) === g; }) };
    }).filter(function (g) { return g.list.length; });
  }

  function permsFor(positions, settings) {
    var s = withDefaults(settings);
    var out = {};
    Object.keys(positions || {}).forEach(function (p) {
      if (!positions[p]) return;
      var def = s.positions[p];
      Object.keys((def && def.perms) || {}).forEach(function (k) { if (def.perms[k]) out[k] = true; });
    });
    return out;
  }

  /**
   * The single `role` string the older pages and rules still key on.
   * admin is set directly; everything else is derived from status + positions.
   */
  function legacyRole(user) {
    if (!user) return 'pending';
    if (user.role === 'admin') return 'admin';
    var st = user.status || (user.role === 'pending' ? 'pending' : 'active');
    if (st === 'pending') return 'pending';
    if (st === 'pnm') return 'pnm';
    var p = user.positions || {};
    if (p.standards_chair) return 'standards';
    if (p.regent) return 'regent';
    if (p.recruitment_chair) return 'rush_chair';
    return 'brother';
  }

  /**
   * The names of his positions that open a page, in order: those with one of the capabilities in pagePerms (what the
   * pages on his card ask for), and the Recruitment Chair (the Event timer).
   */
  function positionsWithPages(positions, settings, pagePerms) {
    var s = withDefaults(settings);
    return sortByOrder(values(s.positions)).filter(function (d) {
      var one = {};
      if (!positions || !positions[d.key]) return false;
      one[d.key] = true;
      return Object.keys(permsFor(one, s)).some(function (p) { return pagePerms.indexOf(p) !== -1; }) || legacyRole({ status: 'active', positions: one }) === 'rush_chair';
    }).map(function (d) { return d.label; });
  }

  /** How many entries of a term still wait for a review: service/{term}, pdHours/{term} or excuses/{term}, uid -> id -> entry. */
  function pendingCount(node) {
    var n = 0;
    Object.keys(node || {}).forEach(function (uid) {
      Object.keys(node[uid] || {}).forEach(function (id) { if ((node[uid][id] || {}).status === 'pending') n++; });
    });
    return n;
  }

  /**
   * Positions that make the holder a portal admin (owner's call, 2026-11-30): the Regent, the
   * Vice-Regent and the Standards Chair see and run everything, excuse reasons included. Fixed
   * here, not in Chapter Settings, so an officer with the settings capability cannot hand out
   * admin by editing what a position may do. Only admins can assign positions (database rules).
   */
  var ADMIN_POSITIONS = ['regent', 'vice_regent', 'standards_chair'];
  var NO_ADMIN_STATUSES = { pending: 1, pnm: 1, inactive: 1, alumnus: 1, graduated: 1 };

  /** True while the user holds an ADMIN_POSITIONS position and is a current member. */
  function adminByPosition(user) {
    if (!user) return false;
    var st = user.status || (user.role === 'pending' ? 'pending' : 'active');
    if (NO_ADMIN_STATUSES[st]) return false;
    var p = user.positions || {};
    for (var i = 0; i < ADMIN_POSITIONS.length; i++) if (p[ADMIN_POSITIONS[i]]) return true;
    return false;
  }

  /**
   * The role to store when an admin saves a user: { role, adminVia }.
   *  - grant true: an admin made them admin by hand on User Management (a current member only).
   *  - A hand-made admin (role 'admin' without adminVia 'position') stays admin whatever their
   *    positions, until grant false (an admin removed it on User Management).
   *  - Anyone else is admin, with adminVia 'position', exactly while adminByPosition is true, so
   *    the next Regent gets it when the position is assigned and the last one loses it when it goes.
   *    grant false cannot take that away: removing the position does.
   *  - Otherwise the legacy role from status and positions, and adminVia null.
   */
  function roleFor(cur, next, grant) {
    var st = (next && next.status) || (cur && cur.status) || 'active';
    if (grant === true && !NO_ADMIN_STATUSES[st]) return { role: 'admin', adminVia: null };
    if (grant !== false && cur && cur.role === 'admin' && cur.adminVia !== 'position') return { role: 'admin', adminVia: null };
    if (adminByPosition(next)) return { role: 'admin', adminVia: 'position' };
    var plain = {};
    Object.keys(next || {}).forEach(function (k) { plain[k] = next[k]; });
    if (plain.role === 'admin') delete plain.role;   // a position admin who lost the position
    return { role: legacyRole(plain), adminVia: null };
  }

  /**
   * The stored record an admin's save builds on (PortalOps.saveUser). The person signing up writes his own
   * record while it is pending (database rules), so from a pending record only the sign-up's own fields are
   * taken, and only when they are text: anything else he wrote there (setAdmin, adminVia, positions, perms, a
   * number or an object as his name, ...) is dropped, and approving him gives only what the admin chose. A
   * missing field stays missing. Any other record is copied whole. (saveUser drops requestedStatus once he is
   * approved.)
   */
  var PENDING_FIELDS = ['email', 'name', 'rollNumber', 'createdAt', 'requestedStatus'];
  function pendingBase(cur) {
    var src = cur || {}, out = {};
    var pending = src.role === 'pending';
    var keys = pending ? PENDING_FIELDS : Object.keys(src);
    keys.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) return;
      if (pending && typeof src[k] !== 'string') return;
      out[k] = src[k];
    });
    return out;
  }

  /**
   * The sign-up autofill: roster/{roll} gives a name, rosterByName/{key} gives a roll. PortalOps.saveUser reads
   * the entries rosterReads(cur, next) lists, then writes rosterUpdates(cur, next, found), found[path] being
   * what is stored there now (null when empty).
   *  - Only a member the admin has approved is added: a record that stays pending adds nothing.
   *  - An entry is written when it is empty, already says the same thing, or is this member's own (it holds his
   *    stored name and roll, and his record is not pending: a pending record's name and roll are whatever he
   *    typed). A rename drops his old name entry only when it is his.
   *  - So a sign-up that copies another brother's name or roll never replaces or removes that brother's entry.
   *  - A name with no a-z or 0-9, or one too long for a database key, gets no name entry (rosterNameKey ''):
   *    the path would be rosterByName itself, the whole index.
   */
  var ROSTER_KEY_MAX = 200;   // characters; a real name's key is far shorter, Firebase refuses a path over 768 bytes
  function rosterNameKey(name) {
    var k = nameKey(name);
    return k.length <= ROSTER_KEY_MAX ? k : '';
  }
  function sameName(a, b) {
    function norm(v) { return String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim(); }
    var x = norm(a);
    return !!x && x === norm(b);
  }
  function rosterPaths(cur, next) {
    var c = cur || {}, n = next || {};
    if ((n.status || 'pending') === 'pending') return { roll: '', name: '', oldName: '' };
    var rk = rollKey(n.rollNumber), nk = rosterNameKey(n.name), ok = rosterNameKey(c.name);
    return {
      roll: rk && n.name ? 'roster/' + rk : '',
      name: rk && nk ? 'rosterByName/' + nk : '',
      oldName: ok && ok !== nk ? 'rosterByName/' + ok : ''
    };
  }
  function rosterReads(cur, next) {
    var p = rosterPaths(cur, next);
    return [p.roll, p.name, p.oldName].filter(Boolean);
  }
  function rosterUpdates(cur, next, found) {
    var c = cur || {}, n = next || {}, f = found || {}, out = {};
    var p = rosterPaths(c, n);
    var rk = rollKey(n.rollNumber), nk = rosterNameKey(n.name);
    var member = c.role !== 'pending';
    var ownRoll = member ? rollKey(c.rollNumber) : '', ownKey = member ? rosterNameKey(c.name) : '';
    if (p.roll) {
      var byRoll = f[p.roll];
      if (!byRoll || sameName(byRoll.name, n.name) || (ownRoll === rk && sameName(byRoll.name, c.name))) out[p.roll] = { name: n.name };
    }
    if (p.name) {
      var byName = f[p.name];
      if (!byName || rollKey(byName.roll) === rk || (ownRoll && ownKey === nk && rollKey(byName.roll) === ownRoll)) out[p.name] = { roll: rk, name: n.name };
    }
    if (p.oldName) {
      var old = f[p.oldName];
      if (old && ownRoll && rollKey(old.roll) === ownRoll) out[p.oldName] = null;
    }
    return out;
  }

  function isActiveStatus(status, settings) {
    var s = withDefaults(settings);
    var def = s.statuses[status || 'active'];
    return !!(def && def.countsAsActive);
  }
  function isChargedStatus(status, settings) {
    var s = withDefaults(settings);
    var def = s.statuses[status || 'active'];
    return !!(def && def.chargedDues);
  }

  /**
   * Pledge rules for one term: true for a pledge (status 'pnm') and for a new brother in the term he pledged
   * (entry.pledgedIn === term). Under them a brother owes the pledge service requirement (policy.service.pnmHours),
   * pays no brother dues and rolls no service shortfall into the next term. They decide requirements,
   * dues and roll-over only: voting, links, roster membership and the Marshal's pledge list still go by status.
   * entry: a directory entry or profile ({ status, pledgedIn }); term: a term id like 'F26'.
   */
  function pledgeRules(entry, term) {
    if (!entry) return false;
    return entry.status === 'pnm' || (!!entry.pledgedIn && entry.pledgedIn === term);
  }

  /**
   * Owes service hours in a term: a status that counts as active, or pledge rules. Co-op, Abroad and Alumni members
   * owe none, and the rules let only Active brothers and pledges send hours or excuses (PortalAuth.canSubmit). PD: owesPd.
   */
  function owesHours(entry, term, settings) {
    return !!entry && (isActiveStatus(entry.status, settings) || pledgeRules(entry, term));
  }

  /** Owes PD hours in a term: a status that counts as active, but nobody on pledge rules (pledges have a PD project of their own). */
  function owesPd(entry, term, settings) {
    return !!entry && pdApplies(settings, term) && isActiveStatus(entry.status, settings) && !pledgeRules(entry, term);
  }

  /** Pays brother dues in a term: a status charged dues, and not on pledge rules (a new brother is not charged in the term he pledged). */
  function paysDues(entry, term, settings) {
    return !!entry && isChargedStatus(entry.status, settings) && !pledgeRules(entry, term);
  }

  /**
   * The pledgedIn to store when an admin saves a user (PortalOps.saveUser): a term code, or null for none. Throws to
   * refuse the save. cur: the stored users/{uid} record; patch: the admin's patch; current: the current term id.
   *  - The patch sets it: null or '' clears it; the stored value sent back unchanged is kept; otherwise only the current
   *    term or the one before it is taken. The one before is for a pledge initiated late and for a new brother nobody
   *    marked in time: they are on brother rules now, and what the switch already wrote for them is put right by
   *    pledgedLastTerm. An older term changes nothing any more and a later one has not started: refused, as is a value
   *    that is not a term code.
   *  - A pending sign-up keeps none: the rules let a pending user write his own record, so a value there is his own.
   *  - A pledge made a brother (pnm -> active, also Co-op or Abroad: they may come back in the same term) gets the current term.
   *  - Otherwise the stored value, dropped when it is not a term code (so it never blocks an approval or a rename).
   */
  function pledgedInAfter(cur, patch, current) {
    cur = cur || {}; patch = patch || {};
    if (Object.prototype.hasOwnProperty.call(patch, 'pledgedIn')) {
      var v = patch.pledgedIn;
      if (v === null || v === undefined || v === '') return null;
      if (!TERM_RE.test(String(v))) throw new Error('Pledged in must be a term code like F26.');
      var last = prevTerm(current);
      if (v === cur.pledgedIn || v === current || (last && v === last)) return v;
      throw new Error('Pledged in can only be ' + termName(current) + (last ? ' or ' + termName(last) : '') + '.');
    }
    if (cur.status === 'pending' || (!cur.status && cur.role === 'pending')) return null;
    var to = patch.status || cur.status;
    if (cur.status === 'pnm' && to !== 'pnm' && to !== 'pending' && MEMBER_GROUP_OF[to] !== 'alumni') return current;
    return cur.pledgedIn && TERM_RE.test(String(cur.pledgedIn)) ? cur.pledgedIn : null;
  }

  /**
   * What else must be saved when somebody is put down as having pledged in the LAST term after that term was closed
   * (whoever pledged in the last term starts this one at 0): { writes ({ path: value } for saveUser's extra), carried
   * (the points taken off them, 0 for none), credited (minus points Standards entered this term, looked up only when
   * something was carried: they may have been meant for the same demerits, so the page says to check), listed (true when
   * they are added to the closed term's pledges) }.
   *  - A roll-over they were given (rollover/{current}/{uid}, not 0, from the last term) becomes 0, with a note that says why.
   *  - The closed term goes by its own list of pledges (pnmInTerm), so they are added to it: terms/{last}/pnm/{uid}. Not
   *    when that term saved no list: everybody else there is judged by their status, and a list of one would end that.
   * input: { uid, current, termRec (terms/{last} as stored), rollover (rollover/{current}/{uid} as stored), adjustments
   * (adjustments/{current}/{uid}), me { uid }, now (ISO time) }. Nothing to write while the last term is not closed on
   * the site.
   */
  function pledgedLastTerm(input) {
    input = input || {};
    var out = { writes: {}, carried: 0, credited: 0, listed: false }, uid = input.uid, last = prevTerm(input.current), rec = input.termRec, ro = input.rollover;
    if (!last || !isClosedTerm(rec) || typeof uid !== 'string' || uid === '' || /[.#$\[\]\/]/.test(uid)) return out;
    var points = isObj(ro) && (!ro.from || ro.from === last) ? round2(Number(ro.points) || 0) : 0;
    if (points) {
      var at = 'rollover/' + input.current + '/' + uid + '/';
      out.writes[at + 'points'] = 0;
      out.writes[at + 'note'] = 'Set to 0: pledged in ' + termName(last) + ' (was ' + points + ')';
      out.writes[at + 'updatedBy'] = String((input.me || {}).uid || '');
      out.writes[at + 'updatedAt'] = input.now;
      out.carried = points;
      values(input.adjustments).forEach(function (a) { out.credited += Math.min(0, Number(a.points) || 0); });
      out.credited = round2(out.credited);
    }
    if ((rec.pnmSaved === true || isObj(rec.pnm)) && !pnmInTerm(rec, uid, null)) {
      out.writes['terms/' + last + '/pnm/' + uid] = true;
      out.listed = true;
    }
    return out;
  }

  /**
   * The way back: somebody was put down as having pledged in the last term by mistake, and it is taken away again. The
   * closed term must not go on counting them as a pledge: { writes (for saveUser's extra), was (what their roll-over was
   * before pledgedLastTerm set it to 0, else null: it is not put back, the page says so) }.
   * input: { uid, current, termRec (terms/{last}), rollover (rollover/{current}/{uid}) }, both as stored.
   */
  function pledgedLastTermBack(input) {
    input = input || {};
    var out = { writes: {}, was: null }, last = prevTerm(input.current), ro = input.rollover;
    if (last && isClosedTerm(input.termRec) && isObj(input.termRec.pnm) && own(input.termRec.pnm, input.uid)) out.writes['terms/' + last + '/pnm/' + input.uid] = null;
    var m = isObj(ro) && Number(ro.points) === 0 ? /^Set to 0: pledged in .* \(was (-?[\d.]+)\)$/.exec(String(ro.note || '')) : null;
    if (m) out.was = Number(m[1]);
    return out;
  }

  /**
   * Upgrade a legacy users/{uid} record (role only) to status + positions + perms. A stored setAdmin is dropped:
   * it is only ever an instruction in an admin's save (saveUser), and the database rules refuse it in any write,
   * admins included, so writing it back would fail the whole Upgrade records update.
   */
  function upgradeUser(user, settings) {
    var u = clone(user || {});
    delete u.setAdmin;
    var role = u.role || 'pending';
    if (!u.status) u.status = role === 'pending' ? 'pending' : 'active';
    if (!u.positions) {
      u.positions = {};
      if (role === 'standards') u.positions.standards_chair = true;
      if (role === 'regent') u.positions.regent = true;
      if (role === 'rush_chair') u.positions.recruitment_chair = true;
    }
    u.perms = permsFor(u.positions, settings);
    if (role === 'admin') u.perms.admin = true;
    u.role = role === 'admin' ? 'admin' : legacyRole(u);
    return u;
  }

  // ── Demerits & standing ──

  /**
   * This person's mark for an event, or null. Roll call writes a mark for
   * everyone on the roll that night, so NO mark means "was not on roll call"
   * (pledges, co-op, abroad, alumni, joined later) and the event is skipped.
   */
  function markFor(attendance, eventId, uid) {
    var ev = attendance && attendance[eventId];
    return ev && ev[uid] ? ev[uid] : null;
  }

  /**
   * Compute one brother's demerit picture for a term.
   * facts = { events, attendance, excuses (this uid's), adjustments (this uid's),
   *           rollover (this uid's, {points}), ledger (this uid's), service (this uid's),
   *           pdHours (this uid's, with opts.term: PD hours count from a term on), standingOverride }
   */
  /**
   * eventId → true for every event this person has an approved excuse for.
   * Built from their excuse records when readable (self, Standards) or from
   * facts.excusedEvents (the reason-free excuseFlags mirror other officers read).
   * "late" / "leaveEarly" requests never excuse an absence: those people are marked present.
   */
  function excusedMap(facts) {
    var out = {};
    values(facts.excuses).forEach(function (x) {
      if (x.status === 'approved' && x.eventId && (x.kind || 'absent') === 'absent') out[x.eventId] = true;
    });
    Object.keys(facts.excusedEvents || {}).forEach(function (eid) { if (facts.excusedEvents[eid]) out[eid] = true; });
    return out;
  }

  function computeDemerits(uid, facts, settings, opts) {
    var s = withDefaults(settings);
    opts = opts || {};
    var asOf = toDate(opts.asOf) || new Date();
    var events = facts.events || {};
    var excused = excusedMap(facts);

    var byType = {};
    Object.keys(events).forEach(function (eid) {
      var ev = events[eid];
      if (!ev || !ev.recorded) return;
      var type = s.eventTypes[ev.type] ? ev.type : 'other';
      var mark = markFor(facts.attendance, eid, uid);
      if (!mark) return;
      if (mark.present && !Number(s.eventTypes[type].attended)) return;   // present marks are only counted (perType.attended) for types that carry `attended`
      var t = byType[type] || (byType[type] = { unexcused: 0, excused: 0, attended: 0, unexcusedEvents: [], excusedEvents: [] });
      if (mark.present) { t.attended++; return; }
      if (excused[eid]) { t.excused++; t.excusedEvents.push(eid); }
      else { t.unexcused++; t.unexcusedEvents.push(eid); }
    });

    var attendanceDemerits = 0, chapterDemerits = 0, otherDemerits = 0, chapterAbsences = 0, attendanceCredit = 0;
    var perType = {};
    Object.keys(byType).forEach(function (type) {
      var def = s.eventTypes[type];
      var t = byType[type];
      var chargeable = Math.max(0, t.unexcused - (def.freePerTerm || 0));
      var d = chargeable * (def.unexcused || 0) + t.excused * (def.excused || 0);
      var credit = t.attended * (Number(def.attended) || 0);
      attendanceCredit += credit;
      perType[type] = { label: def.label, unexcused: t.unexcused, excused: t.excused, attended: t.attended, credit: credit, noPenalty: !def.unexcused && !def.excused && !!Number(def.attended), free: def.freePerTerm || 0, demerits: d,
        unexcusedEvents: t.unexcusedEvents, excusedEvents: t.excusedEvents };
      attendanceDemerits += d;
      if (type === 'chapter') { chapterDemerits += d; chapterAbsences = t.unexcused; }
      else otherDemerits += d;
    });

    // Unpaid charges past due that carry demerits.
    var paymentDemerits = 0, paymentItems = [];
    var led = ledgerSummary(facts.ledger, s, { asOf: asOf });
    led.charges.forEach(function (c) {
      if (c.amount - c.paid - c.waived <= 0.005 || c.waived || !c.demeritsIfLate) return;   // carried still counts: its points stay in the old term
      if (c.onPlan || c.planHeld) return;
      if (c.dueDate && daysBetween(c.dueDate, asOf) > (s.policy.dues.graceDays || 0)) {
        paymentDemerits += c.demeritsIfLate;
        paymentItems.push({ item: c.item, demerits: c.demeritsIfLate });
      }
    });

    var adjustmentsTotal = 0;
    values(facts.adjustments).forEach(function (a) { adjustmentsTotal += Number(a.points) || 0; });
    var rolloverPoints = facts.rollover ? (Number(facts.rollover.points) || 0) : 0;

    var svc = serviceSummary(facts.service, s, { pnm: opts.pnm, term: opts.term });
    var serviceCredit = -(svc.extraHours * (s.policy.service.extraHourErases || 0));

    var pd = pdSummary(facts.pdHours, s, { pnm: opts.pnm, term: opts.term });

    var total = rolloverPoints + attendanceDemerits + paymentDemerits + adjustmentsTotal + serviceCredit + attendanceCredit;
    var standing = computeStanding(total, s, facts.standingOverride);
    return {
      uid: uid,
      chapterAbsences: chapterAbsences,
      chapterDemerits: chapterDemerits,
      otherEventDemerits: otherDemerits,
      attendanceDemerits: attendanceDemerits,
      paymentDemerits: paymentDemerits,
      paymentItems: paymentItems,
      adjustmentsTotal: adjustmentsTotal,
      rolloverPoints: rolloverPoints,
      serviceCredit: serviceCredit,
      attendanceCredit: attendanceCredit,
      total: total,
      standing: standing,                 // 'good' | 'warning' | 'bad'
      buyout: standing === 'bad' ? buyoutFor(total, s) : 0,
      perType: perType,
      service: svc,
      serviceShortfallNext: svc.shortfallDemerits,
      pd: pd,                                                               // needs opts.term; never part of the total
      shortfallNext: round2(svc.shortfallDemerits + pd.shortfallDemerits)   // what falling short carries into the next term
    };
  }

  /**
   * The same numbers as computeDemerits, as dated lines a brother can read:
   * what was carried in, every absence (including the free ones and what an
   * excused absence still cost), every adjustment, late-fee demerits and the
   * extra-service credit, with a running total. Sum of points === computeDemerits().total. key names what a line is about
   * (event:{id}, adjustment:{id}, late:{charge}, carried, extra) and stays the same from day to day.
   */
  function demeritTimeline(uid, facts, settings, opts) {
    var s = withDefaults(settings);
    opts = opts || {};
    var asOf = toDate(opts.asOf) || new Date();
    var termLabels = opts.termLabels || {};
    function named(t) { return termLabels[t] || termName(t); }
    var lines = [];
    var ro = facts.rollover ? (Number(facts.rollover.points) || 0) : 0;
    if (ro || facts.rollover) lines.push({ key: 'carried', date: null, order: 0, kind: 'rollover', label: 'Carried in from ' + (facts.rollover && facts.rollover.from ? named(facts.rollover.from) : 'last term'), detail: (facts.rollover && facts.rollover.note) || '', points: ro });

    var excused = excusedMap(facts);
    var events = facts.events || {};
    var ids = Object.keys(events).filter(function (eid) { return events[eid] && events[eid].recorded; })
      .sort(function (a, b) { return String(events[a].date || '').localeCompare(String(events[b].date || '')) || a.localeCompare(b); });
    var freeUsed = {};
    ids.forEach(function (eid) {
      var ev = events[eid];
      var type = s.eventTypes[ev.type] ? ev.type : 'other';
      var def = s.eventTypes[type];
      var mark = markFor(facts.attendance, eid, uid);
      if (!mark) return;
      if (mark.present) {
        if (Number(def.attended)) lines.push({ key: 'event:' + eid, date: ev.date || null, order: 1, kind: 'credit', eventId: eid, label: 'Attended: ' + ev.title, detail: def.label, points: Number(def.attended) });
        return;
      }
      if (excused[eid]) {
        lines.push({ key: 'event:' + eid, date: ev.date || null, order: 1, kind: 'excused', eventId: eid, label: 'Excused absence: ' + ev.title, detail: def.excused ? 'An excused ' + def.label.toLowerCase() + ' still costs ' + def.excused : def.label, points: def.excused || 0 });
        return;
      }
      if (!def.unexcused && !def.excused && Number(def.attended)) {   // credit-only type (Lock In): missing it is not a penalty
        lines.push({ key: 'event:' + eid, date: ev.date || null, order: 1, kind: 'free', eventId: eid, label: 'Missed: ' + ev.title, detail: 'No penalty for missing a ' + def.label.toLowerCase(), points: 0 });
        return;
      }
      var free = def.freePerTerm || 0;
      var used = freeUsed[type] || 0;
      if (used < free) {
        freeUsed[type] = used + 1;
        lines.push({ key: 'event:' + eid, date: ev.date || null, order: 1, kind: 'free', eventId: eid, label: 'Absent: ' + ev.title, detail: 'Free absence ' + (used + 1) + ' of ' + free, points: 0 });
      } else if (def.unexcused) {   // an absence that costs nothing (a type with no penalty) is not a line
        lines.push({ key: 'event:' + eid, date: ev.date || null, order: 1, kind: 'absence', eventId: eid, label: 'Absent: ' + ev.title, detail: 'Unexcused ' + def.label.toLowerCase(), points: def.unexcused || 0 });
      }
    });

    values(facts.adjustments).forEach(function (a) {
      var pts = Number(a.points) || 0;
      lines.push({ key: 'adjustment:' + a.key, date: a.date || (a.createdAt ? ymd(a.createdAt) : null), order: 2, kind: pts < 0 ? 'credit' : 'adjustment', label: a.reason || (pts < 0 ? 'Credit' : 'Demerits'), detail: 'Standards' + (a.enteredBy || a.createdByName ? ' · ' + (a.enteredBy || a.createdByName) : ''), points: pts });
    });

    var led = ledgerSummary(facts.ledger, s, { asOf: asOf });
    led.charges.forEach(function (c) {
      if (c.amount - c.paid - c.waived <= 0.005 || c.waived || !c.demeritsIfLate || c.onPlan || c.planHeld) return;
      if (c.dueDate && daysBetween(c.dueDate, asOf) > (s.policy.dues.graceDays || 0)) {
        lines.push({ key: 'late:' + c.key, date: c.dueDate, order: 3, kind: 'payment', label: 'Unpaid past due: ' + c.item, detail: c.status === 'carried' ? 'Balance carried to ' + (c.carriedTo ? named(c.carriedTo) : 'the next term') + '; these points stay on this term.' : 'Removed once it is paid', points: c.demeritsIfLate });
      }
    });

    var svc = serviceSummary(facts.service, s, { pnm: opts.pnm, term: opts.term });
    var credit = -(svc.extraHours * (s.policy.service.extraHourErases || 0));
    if (credit) lines.push({ key: 'extra', date: ymd(asOf), order: 4, kind: 'credit', label: 'Extra service hours', detail: svc.extraHours + ' h past the ' + svc.hoursRequired + ' required', points: credit });

    lines.sort(function (a, b) {
      if (!a.date && b.date) return -1; if (a.date && !b.date) return 1;
      return String(a.date || '').localeCompare(String(b.date || '')) || a.order - b.order;
    });
    var running = 0;
    lines.forEach(function (l) { running += l.points; l.running = running; });
    return { lines: lines, total: running };
  }

  /** Free absences for one event type (the bylaws' two chapter meetings): { allowed, used, left }. */
  function freeAbsences(dem, settings, type) {
    var s = withDefaults(settings);
    type = type || 'chapter';
    var allowed = (s.eventTypes[type] && s.eventTypes[type].freePerTerm) || 0;
    var t = dem && dem.perType && dem.perType[type];
    var used = t ? Math.min(t.unexcused, allowed) : 0;
    return { allowed: allowed, used: used, left: Math.max(0, allowed - used) };
  }

  /** When an event starts, as a Date (events carry a date and an optional 'HH:MM' time). */
  function eventStart(ev, settings) {
    var d = toDate(ev && ev.date); if (!d) return null;
    var t = String((ev && ev.time) || withDefaults(settings).policy.attendance.defaultEventTime || '19:00').match(/^(\d{1,2}):(\d{2})/);
    var out = new Date(d.getTime());
    out.setHours(t ? +t[1] : 19, t ? +t[2] : 0, 0, 0);
    return out;
  }

  /**
   * Bylaws Art. II Sec. 11: excuses at least N hours ahead.
   * → { onTime, after, hoursAhead } where `after` means the event had already started.
   */
  function excuseTiming(ev, submittedAt, settings) {
    var start = eventStart(ev, settings);
    if (!start) return { onTime: true, after: false, hoursAhead: null };
    var need = withDefaults(settings).policy.attendance.excuseHoursBefore || 0;
    var when = submittedAt instanceof Date ? submittedAt.getTime() : (Number(submittedAt) || Date.now());
    var ahead = (start.getTime() - when) / 3600000;
    return { onTime: ahead >= need, after: ahead < 0, hoursAhead: Math.round(ahead * 10) / 10 };
  }

  /** Every date on a weekday (0 = Sunday) between two dates inclusive, minus `skip` dates. */
  function weeklyDates(start, end, weekday, skip) {
    var a = toDate(start), b = toDate(end), out = [];
    if (!a || !b || b < a) return out;
    var skipSet = {};
    (skip || []).forEach(function (d) { var k = ymd(d); if (k) skipSet[k] = true; });
    var d = new Date(a.getTime());
    while (d.getDay() !== Number(weekday)) d.setDate(d.getDate() + 1);
    for (; d <= b; d.setDate(d.getDate() + 7)) { var k = ymd(d); if (!skipSet[k]) out.push(k); }
    return out;
  }

  /**
   * The days typed into one box, separated by commas: { days: ['YYYY-MM-DD'], bad: [the parts that are not a date] }.
   * Taken: 2027-03-14 and 3/14/2027. Not 'March 14': a browser reads that as a day in 2001, and the week stays in.
   */
  function dayList(text) {
    var out = { days: [], bad: [] };
    String(text == null ? '' : text).split(',').forEach(function (part) {
      var t = part.trim(), m;
      if (!t) return;
      if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) m = [m[1], m[2], m[3]];
      else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) m = [m[3], m[1], m[2]];
      var day = m ? m[0] + '-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : '';
      if (isDay(day)) out.days.push(day); else out.bad.push(t);
    });
    return out;
  }

  /** Sunday that starts the week a date falls in ('YYYY-MM-DD'); the service form's "week". */
  function weekOf(date) {
    var d = toDate(date); if (!d) return '';
    var s = new Date(d.getTime()); s.setDate(s.getDate() - s.getDay());
    return ymd(s);
  }

  function computeStanding(total, settings, override) {
    if (override && override.override) return override.override;
    var p = withDefaults(settings).policy;
    if (total >= p.badStandingThreshold) return 'bad';
    if (total >= p.warningThreshold) return 'warning';
    return 'good';
  }

  function buyoutFor(total, settings) {
    var b = withDefaults(settings).policy.buyout;
    if (total < b.baseDemerits) return 0;
    var steps = Math.floor((total - b.baseDemerits) / b.stepDemerits);
    return Math.min(b.cap, b.base + steps * b.step);
  }

  // ── Service hours ──

  /**
   * One brother's service for a term. opts.pnm: he is on pledge rules (pledgeRules): the pledge requirement
   * (pnmHours), and no shortfall demerits, because pledge rules roll nothing into the next term.
   * opts.term: always give it. From policy.service.kindsFrom on a brother needs so many internal and so many external hours
   * (Standards Board procedures: 12 hours, 4 internal and 8 external). Extra hours of one kind do not stand in for the other,
   * and none erase demerits before both are done. An hour nobody marked counts where he is short. Pledges owe a total with at least
   * pnmInternal internal hours in it, from the same term on, and from policy.service.pnmEventsFrom on pnmEvents different events (0: none).
   * For a brother eventsRequired is above 0 only in a term that asked for a number of events (Fall 2026).
   */
  function serviceSummary(entries, settings, opts) {
    var p = withDefaults(settings).policy.service;
    opts = opts || {};
    var hoursRequired = !opts.pnm ? p.hoursRequired : TERM_RE.test(String(opts.term)) && !fromTermOn(p.pnmHoursFrom, opts.term) ? p.pnmHoursBefore : p.pnmHours;
    var eventsRequired = Number(opts.pnm ? fromTermOn(p.pnmEventsFrom, opts.term) && p.pnmEvents : p.eventsRequired) || 0;
    var approved = 0, pending = 0, events = {}, byKind = { internal: 0, external: 0 };
    var list = values(entries);
    list.forEach(function (e) {
      var h = Number(e.hours) || 0;
      if (e.status === 'approved') {
        approved += h;
        if (serviceKind(e.kind)) byKind[e.kind] += h;
        // A pledge needs different events: every approved entry counts, the same name once, whatever the day. In a term that asks
        // brothers for events the Service Chair ticks "counts as a service event" when approving, and only the same event on
        // the same day counts once.
        if (opts.pnm) { if (nameKey(e.eventName)) events[nameKey(e.eventName)] = true; }
        else if (e.countsAsEvent) events[nameKey(e.eventName) + '|' + (e.date || '')] = true;
      }
      else if (e.status === 'pending') pending += h;
    });
    var distinctEvents = Object.keys(events).filter(Boolean).length;
    var hoursShort = Math.max(0, hoursRequired - approved), internalShort = 0, externalShort = 0;
    var wantInternal = Number(opts.pnm ? p.pnmInternal : p.internalRequired) || 0, wantExternal = opts.pnm ? 0 : Number(p.externalRequired) || 0;
    var kinds = fromTermOn(p.kindsFrom, opts.term) && (!opts.pnm || wantInternal > 0), unmarked = round2(approved - byKind.internal - byKind.external);
    if (kinds) {
      var spare = unmarked, need = function (required, have) { var n = Math.max(0, (Number(required) || 0) - have), use = Math.min(n, spare); spare -= use; return round2(n - use); };
      internalShort = need(wantInternal, byKind.internal); externalShort = need(wantExternal, byKind.external);
      hoursShort = round2(Math.max(hoursShort, internalShort + externalShort));
    }
    var eventsShort = Math.max(0, eventsRequired - distinctEvents);
    return {
      kinds: kinds, internalRequired: kinds ? wantInternal : 0, externalRequired: kinds ? wantExternal : 0,
      internalShort: internalShort, externalShort: externalShort, unmarkedHours: unmarked,
      approvedHours: approved, pendingHours: pending, distinctEvents: distinctEvents,
      internalHours: round2(byKind.internal), externalHours: round2(byKind.external),
      hoursRequired: hoursRequired, eventsRequired: eventsRequired,
      hoursShort: hoursShort, eventsShort: eventsShort,
      extraHours: hoursShort > 0 ? 0 : Math.max(0, approved - hoursRequired),
      met: hoursShort === 0 && eventsShort === 0,
      shortfallDemerits: opts.pnm ? 0 : hoursShort * p.perHourShort + eventsShort * p.perEventShort,
      entries: list
    };
  }

  /**
   * The two kinds of service hours in the Standards Board procedures: internal helps the fraternity (rush, a philanthropy
   * build day), external helps the community. The brother picks one, the Service Chair has the last word. '' when nobody
   * said (entries approved before December 23, 2026). From policy.service.kindsFrom on
   * a brother owes hours of both kinds (serviceSummary).
   */
  function serviceKind(v) { return v === 'internal' || v === 'external' ? v : ''; }

  /** What is left to do, in words: '2 internal and 4 external hours', '1 hour'. svc: a serviceSummary. */
  function serviceLeftText(svc) {
    var any = round2(svc.hoursShort - svc.internalShort - svc.externalShort), parts = [], last = 0;
    [[svc.internalShort, ' internal'], [svc.externalShort, ' external'], [any, svc.kinds && any < svc.hoursShort ? ' other' : '']].forEach(function (x) { if (x[0] > 0) { parts.push(x[0] + x[1]); last = x[0]; } });
    return (parts.join(' and ') || '0') + (last === 1 ? ' hour' : ' hours');
  }
  /** '2 of 4 internal, 6 of 8 external' in a term that asks for a kind, else ''. A kind nobody asks for has only its hours: '2 of 4 internal, 6 external'. */
  function serviceKindsText(svc) {
    if (!svc.kinds) return '';
    function part(have, need, word) { return have + (need > 0 ? ' of ' + need : '') + word; }
    return part(svc.internalHours, svc.internalRequired, ' internal') + ', ' + part(svc.externalHours, svc.externalRequired, ' external') + (svc.unmarkedHours > 0 ? ', ' + svc.unmarkedHours + ' not marked' : '');
  }
  /** What a term asks of each kind: '4 internal and 8 external', 'at least 4 internal' when only one is asked for, else ''. asks: a serviceSummary. */
  function serviceKindsAsked(asks) {
    var both = [[asks.internalRequired, ' internal'], [asks.externalRequired, ' external']].filter(function (x) { return x[0] > 0; }).map(function (x) { return x[0] + x[1]; });
    return !asks.kinds || !both.length ? '' : both.length === 2 ? both.join(' and ') : 'at least ' + both[0];
  }
  /** '6 of 12'; when the total alone would look better than it is, also what is missing: '12 of 12, 4 internal left'. */
  function serviceProgress(svc, unit) {
    var hidden = svc.kinds && svc.hoursShort > round2(Math.max(0, svc.hoursRequired - svc.approvedHours));
    return round2(svc.approvedHours) + ' of ' + svc.hoursRequired + (unit || '') + (hidden ? ', ' + serviceLeftText(svc).replace(/ hours?$/, '') + ' left' : '');
  }

  /**
   * How far somebody is, one row per goal: [{ label, now, then, goal }]. now, then: a serviceSummary or a pdSummary, then null when
   * there is nothing to compare with. A term that asks for both kinds has a row for each, and one for all hours only when it asks for
   * more than the two together. owes: false for someone with nothing to reach (goal 0).
   */
  function goalRows(now, then, owes) {
    var rows = [], both = 0;
    function row(label, key, goal) { rows.push({ label: label, now: round2(now[key]), then: then ? round2(then[key]) : null, goal: Number(goal) || 0 }); }
    if (!owes || !(now.hoursRequired > 0)) { row('Hours', 'approvedHours', 0); return rows; }
    if (now.kinds) {
      if (now.internalRequired > 0) row('Internal', 'internalHours', now.internalRequired);
      if (now.externalRequired > 0) row('External', 'externalHours', now.externalRequired);
      both = round2(now.internalRequired + now.externalRequired);
    }
    if (now.hoursRequired > both) row(both ? 'All hours' : 'Hours', 'approvedHours', now.hoursRequired);
    if (now.eventsRequired > 0) row('Events', 'distinctEvents', now.eventsRequired);
    return rows;
  }
  /**
   * What a review card shows (Service hours, PD hours): { rows (goalRows), pick, done, unmarked }.
   * entries: all he sent for that semester, the waiting one under id; other waiting entries stay out of it.
   * change: what Approve would save as the card is filled in ({ hours, kind, countsAsEvent }), or null while the hours would be refused
   * (then the rows only say where he is now). summary: entries -> serviceSummary or pdSummary, with that semester's numbers; owes: false
   * for someone who owes no hours. pick: nobody said internal or external yet, so the card asks for that instead of guessing where the
   * hours go. done: this entry is the one that completes his hours (not: the events of Fall 2026). unmarked: approved hours nobody marked with a kind.
   */
  function approvalPreview(entries, id, change, summary, owes) {
    var after = Object.assign({}, entries), now = summary(entries), then;
    after[id] = Object.assign({}, after[id], change, { status: 'approved' });
    then = summary(after);
    var pick = !!(change && owes && now.kinds && !serviceKind(after[id].kind));
    return { rows: goalRows(now, change && !pick ? then : null, owes), pick: pick, done: !!(change && owes && !pick && now.hoursShort > 0 && !then.hoursShort), unmarked: owes && now.kinds ? now.unmarkedHours : 0 };
  }
  /** Rows of goalRows for a page: the name, the numbers and a bar, full at the goal; what an entry would add is striped. */
  function goalsHtml(rows) {
    return '<div class="hb-group">' + rows.map(function (r) {
      var moves = r.then !== null && r.then !== r.now, end = moves ? r.then : r.now, full = r.goal > 0 && end >= r.goal;
      function pct(n) { return Math.round(Math.min(1, n / r.goal) * 1000) / 10; }
      var bar = r.goal > 0 ? '<span class="hb-bar" aria-hidden="true"><span style="width:' + pct(r.now) + '%"></span>' + (moves ? '<span class="hb-new" style="width:' + Math.max(0, Math.round((pct(end) - pct(r.now)) * 10) / 10) + '%"></span>' : '') + '</span>' : '';
      return '<div class="hb"><span class="hb-name">' + esc(r.label) + '</span> <span class="hb-num' + (full ? ' is-full' : '') + '">' +
        (moves ? r.now + ' <span aria-hidden="true">\u2192</span><span class="visually-hidden">now, if approved</span> <strong>' + end + '</strong>' : '<strong>' + end + '</strong>') + (r.goal > 0 ? ' of ' + r.goal : ' h') +
        (full ? ' <span aria-hidden="true">\u2713</span><span class="visually-hidden">done</span>' : '') + '</span>' + bar + '</div>';
    }).join('') + '</div>';
  }
  /** An approvalPreview for the page (.rv-total). note: a line under it, or nothing. */
  function approvalHtml(p, note) {
    var lines = [p.pick ? 'Pick internal or external to see what it adds.' : '', p.done ? 'That completes their hours.' : '', p.unmarked > 0 ? p.unmarked + ' h of theirs ' + (p.unmarked === 1 ? 'is' : 'are') + ' not marked internal or external.' : '', note || ''];
    return goalsHtml(p.rows) + lines.filter(Boolean).map(function (t) { return '<p class="rv-line">' + esc(t) + '</p>'; }).join('');
  }

  // ── The leaderboards: service hours (serviceBoard/{term}) and PD hours (pdBoard/{term}) ──

  /** How many people the leaderboard names, and how many of a class have to be outside those before its average may show. */
  var BOARD_TOP = 10, BOARD_CLASS_MIN = 3;
  /** The hours of the pledges of this term were kept on the Service Chair's sheet and came in as one total each, without their events: "who is done" would be wrong, so they are left out of it and of the averages. */
  var PLEDGE_HOURS_ELSEWHERE = 'F26';
  function pledgeHoursElsewhere(entry, term) { return term === PLEDGE_HOURS_ELSEWHERE && pledgeRules(entry, term); }

  /**
   * The finished leaderboard of a term, for every approved member to read. Nobody outside the first ten is named, and what
   * is in it does not give anyone's hours away: a class shows only when everyone in it is named, or when three or more are
   * not and they have hours between them; and the total is rounded to ten.
   * x: { term, directory, settings (the term's), classes: uid -> pledge class, termRecord: terms/{term}, saved: the board that
   * is there now }. entries: service/{term} or pdHours/{term}. one(person, his entries): { hours, owes, met }, and for service
   * hours internal and external too (kinds: true), which PD hours do not have.
   *   top       the first BOARD_TOP people by approved hours: { uid, hours, group } and the two kinds, highest first
   *   tied      how many more have the same hours as the last one named
   *   classes   the average of everyone in a pledge class who owes hours, and of the pledges: { name, people, each }
   *   hours     all approved hours, to the nearest ten; owing: how many people owe hours; met: how many of those are done
   *   split     (kinds) true when at least half of the hours are marked internal or external: before that the two columns mislead
   * A closed term keeps the classes, owing and met it was saved with: who was active or a pledge then is not in the
   * directory any more. Without a saved board they are left out.
   */
  function hoursBoard(x, entries, kinds, one) {
    var dir = x.directory || {}, classes = x.classes || {}, rows = [], groups = {}, named = {}, total = 0, marked = 0;
    var out = { hours: 0, owing: 0, met: 0, tied: 0, top: [], classes: [] }, saved = x.saved || {};
    if (kinds) out.split = false;
    Object.keys(dir).forEach(function (uid) {
      var d = dir[uid];
      if (!d || d.status === 'pending') return;
      var r = Object.assign({ uid: uid, name: String(d.name || ''), group: d.status === 'pnm' ? 'Pledges' : String(classes[uid] || '').slice(0, 40) }, one(d, (entries || {})[uid]));
      r.hours = round2(r.hours); total += r.hours;
      if (kinds) marked += r.internal + r.external;
      if (r.owes) { out.owing++; if (r.met) out.met++; }
      rows.push(r);
    });
    rows.sort(function (a, b) { return b.hours - a.hours || a.name.localeCompare(b.name) || (a.uid < b.uid ? -1 : 1); });
    var having = rows.filter(function (r) { return r.hours > 0; });
    out.top = having.slice(0, BOARD_TOP).map(function (r) { named[r.uid] = true; return kinds ? { uid: r.uid, hours: r.hours, internal: r.internal, external: r.external, group: r.group } : { uid: r.uid, hours: r.hours, group: r.group }; });
    if (having.length > BOARD_TOP) out.tied = having.slice(BOARD_TOP).filter(function (r) { return r.hours === having[BOARD_TOP - 1].hours; }).length;
    out.hours = Math.round(total / 10) * 10;
    if (kinds) out.split = marked > 0 && marked * 2 >= total;
    if (isClosedTerm(x.termRecord)) {
      out.owing = saved.owing || 0; out.met = saved.met || 0;
      out.classes = boardList(saved.classes).map(function (g) { return { name: g.name, people: g.people, each: g.each }; });
      return out;
    }
    rows.forEach(function (r) {
      if (!r.owes || !r.group) return;
      var g = groups[r.group] || (groups[r.group] = { name: r.group, people: 0, sum: 0, others: 0, othersSum: 0 });
      g.people++; g.sum += r.hours;
      if (!named[r.uid]) { g.others++; g.othersSum += r.hours; }
    });
    out.classes = Object.keys(groups).map(function (k) { return groups[k]; })
      .filter(function (g) { return g.people >= BOARD_CLASS_MIN && (g.others === 0 || (g.others >= BOARD_CLASS_MIN && g.othersSum > 0)); })
      .map(function (g) { return { name: g.name, people: g.people, each: Math.round(g.sum / g.people * 10) / 10 }; })
      .sort(function (a, b) { return b.each - a.each || a.name.localeCompare(b.name); });
    return out;
  }
  /** The service leaderboard. x.service: service/{term}; the rest as hoursBoard. */
  function serviceBoard(x) {
    return hoursBoard(x, x.service, true, function (d, entries) {
      var s = serviceSummary(entries, x.settings, { pnm: pledgeRules(d, x.term), term: x.term });
      return { hours: s.approvedHours, internal: s.internalHours, external: s.externalHours, met: s.met, owes: owesHours(d, x.term, x.settings) && !pledgeHoursElsewhere(d, x.term) };
    });
  }
  /** The PD leaderboard. x.pdHours: pdHours/{term}. Pledges owe no PD hours, nor does a new brother in the term he pledged (owesPd), so they are in no average. */
  function pdBoard(x) {
    return hoursBoard(x, x.pdHours, false, function (d, entries) {
      var s = pdSummary(entries, x.settings, { pnm: pledgeRules(d, x.term), term: x.term });
      return { hours: s.approvedHours, met: s.met, owes: owesPd(d, x.term, x.settings) };
    });
  }

  /** A list as the database gives it back: an array, or an object with number keys. */
  function boardList(v) { return Array.isArray(v) ? v.filter(Boolean) : values(v); }

  /** A leaderboard as one line of text, to see whether a saved one (the database drops empty lists) still says the same. updatedAt is left out. */
  function boardText(b) {
    b = b || {};
    return JSON.stringify([b.hours || 0, b.owing || 0, b.met || 0, !!b.split, b.tied || 0,
      boardList(b.top).map(function (r) { return [r.uid, r.hours, r.internal || 0, r.external || 0, r.group || '']; }),
      boardList(b.classes).map(function (g) { return [g.name, g.people, g.each]; })]);
  }

  /** Places for rows that are sorted by hours: the same hours share a place, and the next one counts on (1, 2, 2, 4). */
  function places(rows) {
    return (rows || []).map(function (r, i) { while (i > 0 && rows[i - 1].hours === r.hours) i--; return i + 1; });
  }

  // ── PD hours ──

  function round2(n) { return Math.round(n * 100) / 100; }

  /** Is term the first term of a rule (from) or a later one? No when either is not a term. */
  function fromTermOn(from, term) { return TERM_RE.test(String(term)) && TERM_RE.test(String(from)) && termOrder(term, from) >= 0; }

  /** Are PD hours required in this term? From policy.pd.fromTerm on (Spring 2027). A broken first term switches them off. */
  function pdApplies(settings, term) { return fromTermOn(withDefaults(settings).policy.pd.fromTerm, term); }

  /**
   * One brother's PD hours for a term (opts.term). applies is false, with nothing required and nothing carried, in a term
   * before PD hours, when no term is given, and when he is on pledge rules (opts.pnm, pledgeRules): pledges owe none.
   * Only approved entries count. Extra hours erase nothing. Each hour short is perHourShort demerits next term.
   */
  function pdSummary(entries, settings, opts) {
    var p = withDefaults(settings).policy.pd;
    opts = opts || {};
    var applies = !opts.pnm && pdApplies(settings, opts.term), approved = 0, pending = 0, list = values(entries);
    list.forEach(function (e) {
      var h = Math.max(0, Number(e.hours) || 0);
      if (e.status === 'approved') approved += h;
      else if (e.status === 'pending') pending += h;
    });
    approved = round2(approved);
    var required = applies ? Math.max(0, Number(p.hoursRequired) || 0) : 0;
    var left = round2(Math.max(0, required - approved));
    return {
      applies: applies, approvedHours: approved, pendingHours: round2(pending),
      hoursRequired: required, hoursShort: left, met: left === 0,
      shortfallDemerits: round2(left * (Number(p.perHourShort) || 0)),
      entries: list
    };
  }

  /** The kinds of PD hours the form offers, in order (settings/pdKinds; one switched off is left out). */
  function pdKindList(settings) {
    return sortByOrder(values(withDefaults(settings).pdKinds)).filter(function (k) { return isObj(k) && !k.off; });
  }

  /** null when a brother may send these hours (more than 0, at most MAX_SERVICE_HOURS), else the message to show. */
  function pdHoursProblem(raw) {
    var h = parseFloat(raw);
    if (!(h > 0)) return 'Enter the hours as a number, like 1 or 0.5.';
    if (h > MAX_SERVICE_HOURS) return 'More than ' + MAX_SERVICE_HOURS + ' hours in one entry? Check the number.';
    return null;
  }

  /** The note on a roll-over: what a brother fell short of in the term that closes. r: { service, pd } from computeDemerits. */
  function shortfallNote(r, term) {
    var parts = [], svc = r.service || {}, pd = r.pd || {};
    if (svc.shortfallDemerits > 0) parts.push('Service shortfall: ' + svc.approvedHours + 'h' + (svc.kinds ? ' (' + svc.internalHours + ' internal, ' + svc.externalHours + ' external)' : '') + (svc.eventsRequired > 0 ? ' / ' + svc.distinctEvents + ' events' : '') + ' in ' + termName(term));
    if (pd.shortfallDemerits > 0) parts.push('PD hours: ' + pd.approvedHours + ' of ' + pd.hoursRequired + ' in ' + termName(term));
    return parts.join('; ');
  }

  // ── Finances ──

  /** How many days after the due date a charge first counts as late (grace G gives G + 1: the same `> graceDays` rule as isLate and lateFeeFor). */
  function firstLateDay(settings) {
    return (Number(withDefaults(settings).policy.dues.graceDays) || 0) + 1;
  }

  /**
   * Late fee for one charge as of a date. The bylaws ladder: `lateLadder`
   * per week for the first weeks, then `lateAfterLadder` every week after,
   * starting the day after the due date plus `graceDays`. Accrual stops when
   * the charge is settled or waived, and pauses while a payment plan is open.
   */
  function lateFeeFor(charge, settings, asOf) {
    var d = withDefaults(settings).policy.dues;
    if (!charge.accruesLate || !charge.dueDate) return 0;
    var stop = toDate(asOf) || new Date();
    if (charge.settledAt && toDate(charge.settledAt) < stop) stop = toDate(charge.settledAt);
    if (charge.waivedAt && toDate(charge.waivedAt) < stop) stop = toDate(charge.waivedAt);
    if (charge.planAt && toDate(charge.planAt) < stop) {
      // Plan pauses accrual from the day it was arranged; resumes if its own due date passes.
      if (!charge.planDueDate || ymd(charge.planDueDate) >= ymd(stop)) stop = toDate(charge.planAt);
    }
    var lateDays = daysBetween(charge.dueDate, stop) - (d.graceDays || 0);
    if (lateDays <= 0) return 0;
    var weeks = Math.floor((lateDays - 1) / 7) + 1;
    var fee = 0;
    for (var w = 1; w <= weeks; w++) {
      fee += w <= (d.lateLadder || []).length ? Number(d.lateLadder[w - 1]) || 0 : Number(d.lateAfterLadder) || 0;
    }
    return fee;
  }

  /**
   * Roll a brother's ledger entries into charges with what has been paid,
   * waived or planned against each, plus the computed late fee and balance.
   */
  function ledgerSummary(entries, settings, opts) {
    opts = opts || {};
    var asOf = toDate(opts.asOf) || new Date();
    var list = values(entries).filter(function (e) { return e && e.type; });
    var charges = {};
    list.filter(function (e) { return e.type === 'charge'; }).forEach(function (c) {
      charges[c.key] = {
        key: c.key, item: c.item || 'Charge', amount: Number(c.amount) || 0, dueDate: c.dueDate || null, date: c.date || null,
        accruesLate: c.accruesLate !== false, demeritsIfLate: Number(c.demeritsIfLate) || 0,
        paid: 0, waived: 0, carried: 0, carriedTo: null, waivedAt: null, planAt: null, planDueDate: null, settledAt: null, onPlan: false, history: [], reversed: false
      };
    });
    // Reversals cancel a specific entry.
    var reversed = {};
    list.filter(function (e) { return e.type === 'reversal' && e.reverses; }).forEach(function (r) { reversed[r.reverses] = true; });
    Object.keys(charges).forEach(function (k) { if (reversed[k]) charges[k].reversed = true; });

    list.filter(function (e) { return e.type !== 'charge' && e.type !== 'reversal' && !reversed[e.key]; })
      .sort(function (a, b) { return (toDate(a.date) || 0) - (toDate(b.date) || 0); })
      .forEach(function (e) {
        var c = e.chargeId && charges[e.chargeId];
        if (!c) return;
        var amt = Number(e.amount) || 0;
        if (e.type === 'payment') {
          c.paid += amt;
          if (!c.settledAt && c.paid + c.waived + c.carried >= c.amount - 0.005) c.settledAt = e.date || ymd(asOf);
        } else if (e.type === 'waiver') {
          // "Waive the rest" (amount 0) also waives the late fee that actually accrued: frozen at settledAt
          // when the principal was already covered, otherwise up to the waiver date.
          c.waived += amt || Math.max(0, c.amount + lateFeeFor(c, settings, c.settledAt || e.date || ymd(asOf)) - c.paid - c.waived - c.carried);
          c.waivedAt = c.waivedAt || e.date || ymd(asOf);
          if (!c.settledAt && c.paid + c.waived + c.carried >= c.amount - 0.005) c.settledAt = c.waivedAt;
        } else if (e.type === 'carried') {
          // Moved to the next term as a new charge. Settles this charge like a waiver (amount 0 = the rest, late
          // fee included, as of the entry's date) but is not money collected.
          c.carried += amt || Math.max(0, c.amount + lateFeeFor(c, settings, c.settledAt || e.date || ymd(asOf)) - c.paid - c.waived - c.carried);
          c.carriedTo = e.carriedTo || c.carriedTo;
          if (!c.settledAt && c.paid + c.waived + c.carried >= c.amount - 0.005) c.settledAt = e.date || ymd(asOf);
        } else if (e.type === 'plan') {
          c.planAt = e.date || ymd(asOf);
          c.planDueDate = e.planDueDate || null;
        }
        c.history.push(e);
      });

    var totalCharged = 0, totalPaid = 0, totalWaived = 0, totalCarried = 0, totalLate = 0, totalOverpaid = 0, balance = 0;
    var out = [];
    Object.keys(charges).forEach(function (k) {
      var c = charges[k];
      if (c.reversed) return;
      // A late fee is money owed, not a demerit trigger. settledAt = the day the principal was covered:
      // the fee stops growing then but is still owed until paid or waived.
      c.lateFee = lateFeeFor(c, settings, c.settledAt || asOf);
      c.remaining = Math.max(0, c.amount - c.paid - c.waived - c.carried);                         // principal left
      c.settled = c.paid + c.waived + c.carried >= c.amount + c.lateFee - 0.005;                   // principal AND fee covered
      c.feeOnly = !c.settled && c.remaining <= 0.005;                                  // principal paid, only the fee left
      c.onPlan = !!c.planAt && !c.settled && !c.feeOnly && (!c.planDueDate || ymd(c.planDueDate) >= ymd(asOf));
      // The plan's protection ignores a carry: carrying a charge must not add the demerits the plan was holding off.
      c.planHeld = !!c.planAt && c.amount - c.paid - c.waived > 0.005 && (!c.planDueDate || ymd(c.planDueDate) >= ymd(asOf));
      // Money that came in beyond what the charge still needed after waivers and carries (for example a payment
      // written after it was carried). A waiver bigger than the charge is not money, so it is never overpaid.
      c.overpaid = Math.max(0, Math.round((c.paid - Math.max(0, c.amount + c.lateFee - c.waived - c.carried)) * 100) / 100);
      c.owed = c.settled ? 0 : Math.round((c.amount + c.lateFee - c.paid - c.waived - c.carried) * 100) / 100;
      c.isLate = c.remaining > 0.005 && !c.onPlan && !!c.dueDate && daysBetween(c.dueDate, asOf) > (withDefaults(settings).policy.dues.graceDays || 0);
      c.status = c.settled ? (c.carried > 0.005 ? 'carried' : c.waived >= c.amount - 0.005 ? 'waived' : 'paid') : (c.feeOnly ? 'fee' : (c.onPlan ? 'plan' : (c.isLate ? 'late' : 'unpaid')));
      totalCharged += c.amount; totalPaid += c.paid; totalWaived += c.waived; totalCarried += c.carried; totalLate += c.lateFee; totalOverpaid += c.overpaid;
      balance += c.owed;
      out.push(c);
    });
    out.sort(function (a, b) { return (toDate(a.dueDate || a.date) || 0) - (toDate(b.dueDate || b.date) || 0); });
    return { charges: out, totalCharged: totalCharged, totalPaid: totalPaid, totalWaived: totalWaived, totalCarried: totalCarried, lateFees: totalLate, overpaid: Math.round(totalOverpaid * 100) / 100, balance: Math.round(balance * 100) / 100 };
  }

  /**
   * True when the Treasurer may reverse this charge (c: one of ledgerSummary(...).charges): an ordinary charge with
   * nothing paid and nothing carried, not already reversed. Never a buy-out (it is charged and paid together) or a
   * balance carried in from the previous term (waive that one, so the old term's "carried to" record stays true).
   */
  function canReverseCharge(c) {
    if (!c || c.reversed) return false;
    if ((Number(c.paid) || 0) > 0.005 || (Number(c.carried) || 0) > 0.005 || c.status === 'carried') return false;
    return !/^buyout_/.test(c.key || '') && !/^balance_/.test(c.key || '');
  }

  /** True when the ledger holds an entry that reverses this charge key. The ledger is append-only, so such a key can never be written again. */
  function keyReversed(entries, key) {
    entries = entries || {};
    return Object.keys(entries).some(function (k) { return !!entries[k] && entries[k].type === 'reversal' && entries[k].reverses === key; });
  }

  // ── Terms ──

  var TERM_RE = /^([FS])(\d{2})$/;

  /** Comparator: by year, then S before F. Unknown codes sort after valid ones. */
  function termOrder(a, b) {
    var ma = TERM_RE.exec(String(a)), mb = TERM_RE.exec(String(b));
    if (!ma || !mb) return (ma ? 0 : 1) - (mb ? 0 : 1);
    return (Number(ma[2]) - Number(mb[2])) || ((ma[1] === 'F' ? 1 : 0) - (mb[1] === 'F' ? 1 : 0));
  }

  /** The term before this one: S27 → F26, F26 → S26. null for anything that is not a term code. */
  function prevTerm(id) {
    var m = TERM_RE.exec(String(id));
    if (!m) return null;
    var yy = Number(m[2]);
    if (m[1] === 'F') return 'S' + m[2];
    return yy === 0 ? null : 'F' + (yy < 11 ? '0' : '') + (yy - 1);
  }

  /** The term after this one: F26 -> S27, S27 -> F27. null for anything that is not a term code, or past F98. */
  function nextTerm(id) {
    var m = TERM_RE.exec(String(id));
    if (!m) return null;
    var yy = Number(m[2]);
    if (m[1] === 'S') return 'F' + m[2];
    return yy >= 99 ? null : 'S' + (yy + 1 < 10 ? '0' : '') + (yy + 1);
  }

  /** The default day an update window opens for a term: Jan 1 for a Spring term, Aug 1 for a Fall term, of its year ('' for junk). */
  function termStartDay(id) {
    var m = TERM_RE.exec(String(id));
    return m ? '20' + m[2] + (m[1] === 'S' ? '-01-01' : '-08-01') : '';
  }

  /**
   * The term that should have been started by today: the one after currentTerm, from its first day on (termStartDay:
   * January 1 or August 1). '' while the current term is the right one, and for a code or a day that is not one.
   */
  function termDue(currentTerm, today) {
    var next = nextTerm(currentTerm), day = ymd(today);
    return next && day >= termStartDay(next) ? next : '';
  }

  /**
   * The first and last day Semester Setup fills in for a term: { start, end }. It starts with the new year or on August 1
   * (termStartDay; owner's decision, December 2026), so that hours done over the break count. The last day is a suggestion to
   * check: the first Friday of May, the second Friday of December.
   */
  function termDateDefaults(id) {
    var m = TERM_RE.exec(String(id));
    if (!m) return { start: '', end: '' };
    var y = '20' + m[2], spring = m[1] === 'S';
    function nth(month, weekday, n) { return ymd(new Date(+y, month, 1 + (weekday - new Date(+y, month, 1).getDay() + 7) % 7 + (n - 1) * 7)); }
    return { start: termStartDay(id), end: spring ? nth(4, 5, 1) : nth(11, 5, 2) };
  }

  var FINALIZE_DAYS = 14;   // how long before its last day a semester can be finalized

  /**
   * Finalizing a semester (Semester Setup): nobody can send hours for it any more, and the next semester's update window
   * opens. rec: terms/{term}; service, pdHours: those nodes of the term. { state, from, service, pd }: from is the first day it
   * can be done ('' without a last day), service and pd how many entries still wait. state: 'done', 'early' (before from),
   * 'waiting' (entries to decide) or 'ready'.
   */
  function finalizeState(rec, service, pdHours, today) {
    rec = rec || {};
    var out = { from: isDay(rec.endDate) ? addDays(rec.endDate, -FINALIZE_DAYS) : '', service: pendingCount(service), pd: pendingCount(pdHours) };
    out.state = rec.finalizedAt ? 'done' : ymd(today) < out.from ? 'early' : out.service + out.pd ? 'waiting' : 'ready';
    return out;
  }

  /** True after a term's last day while nobody has finalized it: Home then reminds exec. */
  function finalizeDue(rec, today) { return !!rec && !rec.finalizedAt && isDay(rec.endDate) && ymd(today) > rec.endDate; }

  /** Why a brother cannot send hours for the term any more, or ''. */
  function hoursClosedText(rec, term) {
    if (!rec || !rec.finalizedAt) return '';
    var next = nextTerm(term);
    return termName(term) + ' is finalized, so no more hours can be sent for it.' + (next ? ' You can send hours for ' + termName(next) + ' once it has started.' : '');
  }

  /**
   * null when these are possible days for a term, else the message that names the wrong one and why. x: { id, start, end }.
   * The start lies in the semester (January to May, August to December), the end after it in the same half year.
   */
  function termDatesProblem(x) {
    var m = TERM_RE.exec(String(x.id)), name = termName(x.id);
    if (!m) return 'There is no semester to set dates for.';
    var y = '20' + m[2], spring = m[1] === 'S';
    if (!x.start) return 'Set the day ' + name + ' starts.';
    if (!isDay(x.start)) return 'Starts is not a date.';
    if (x.start < y + (spring ? '-01-01' : '-08-01') || x.start > y + (spring ? '-05-31' : '-12-31')) {
      return 'Starts: ' + fmtDate(x.start) + ' is not in ' + name + '. Pick a day from ' + (spring ? 'January to May ' : 'August to December ') + y + '.';
    }
    if (!x.end) return 'Set the day ' + name + ' ends.';
    if (!isDay(x.end)) return 'Ends is not a date.';
    if (x.end <= x.start) return 'Ends: ' + fmtDate(x.end) + ' is not after the first day, ' + fmtDate(x.start) + '.';
    if (x.end > y + (spring ? '-06-30' : '-12-31')) return 'Ends: ' + fmtDate(x.end) + ' is too late for ' + name + '. Pick a day up to ' + (spring ? 'June 30, ' : 'December 31, ') + y + '.';
    return null;
  }

  /**
   * The settings to compute a term with. A saved term policy ({ eventTypes, policy }) is laid over a deep copy;
   * else settings.sheetPolicy when it is for this term; else settings itself.
   */
  function termSettings(settings, term, termPolicy) {
    var over = null, rules = null;
    if (termPolicy) { over = termPolicy; rules = 'term'; }
    else if (settings && settings.sheetPolicy && settings.sheetPolicy.term === term) { over = settings.sheetPolicy; rules = 'sheet'; }
    if (!over) return settings;
    var out = clone(settings || {});
    function merge(dst, src) {
      Object.keys(src || {}).forEach(function (k) {
        if (src[k] === undefined || src[k] === null) return;
        if (isObj(src[k]) && isObj(dst[k])) merge(dst[k], src[k]);
        else dst[k] = clone(src[k]);
      });
    }
    ['eventTypes', 'policy'].forEach(function (k) {
      if (isObj(over[k])) { if (!isObj(out[k])) out[k] = {}; merge(out[k], over[k]); }
    });
    out.termRules = rules;
    return out;
  }

  /** True when a loadMyFacts result holds any record at all (attendance counts only events with a mark). */
  function hasTermRecords(facts) {
    facts = facts || {};
    function any(o) { return Object.keys(o || {}).length > 0; }
    var marked = Object.keys(facts.attendance || {}).some(function (eid) { return any(facts.attendance[eid]); });
    return marked || any(facts.excuses) || any(facts.adjustments) || !!facts.rollover || any(facts.ledger) || any(facts.service) || any(facts.pdHours);
  }

  /** null, or why a service date is wrong: 'missing' (not YYYY-MM-DD), 'future', 'before-term'. */
  function serviceDateProblem(date, today, termRec) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return 'missing';
    if (ymd(date) !== date) return 'missing';                                   // 2027-02-30 is not a date
    if (date > today) return 'future';
    if (termRec && termRec.startDate && date < termRec.startDate) return 'before-term';
    return null;
  }

  /** The most hours one service entry may hold. The database rules allow 200; above 24 is almost surely a typo. */
  var MAX_SERVICE_HOURS = 24;

  /** null when typed hours can be approved or saved on a service entry (a number from 0 to MAX_SERVICE_HOURS), else the message to show. */
  function serviceHoursProblem(raw) {
    var h = parseFloat(raw);
    if (!(h >= 0)) return 'Enter the hours to approve (0 or more).';
    if (h > MAX_SERVICE_HOURS) return 'More than ' + MAX_SERVICE_HOURS + ' hours in one entry? Check the number.';
    return null;
  }

  // ── Numbers on the public pages (site/stats): totals only, never a name or one brother's number ──

  /** The first term whose service hours are in the database, and the approved hours of Spring 2026, the one before it. */
  var SITE_FIRST_TERM = 'F26', SITE_HOURS_BEFORE = 911.5;
  /** Under this many actives the reads went wrong; under this many GPAs an average could point at one brother. */
  var SITE_MIN_ACTIVE = 20, SITE_MIN_GPAS = 20;
  /** A term is shown by itself ("847 hours in Fall 2026") once it has this many hours, so January does not show 3. */
  var SITE_TERM_HOURS = 250;
  /** The next roll number is at most this far above the one before it; a bigger jump is a typing mistake. */
  var SITE_ROLL_GAP = 50;

  /** The terms the public service total adds up: every real term id in the list from F26 on, once each, oldest first. */
  function siteTerms(ids) {
    var seen = {};
    return (ids || []).filter(function (t) {
      if (!TERM_RE.test(String(t)) || seen[t] || termOrder(t, SITE_FIRST_TERM) < 0) return false;
      return (seen[t] = true);
    }).sort(termOrder);
  }

  /**
   * What site/stats holds, without updatedAt. facts: directory (directory/), records (memberRecords/), tree
   * (familyTree/members/), service ({ term: service/{term} }, the terms of siteTerms).
   *   activeMembers           status active (pledges, co-op, abroad and alumni are not in it)
   *   brothersAllTime         the highest roll number
   *   serviceHoursSince2026   approved hours since January 2026, all terms together, so a new term never resets it
   *   serviceHoursLatest(Term)  the newest term with SITE_TERM_HOURS approved hours, and its name; left out when none has
   *   averageGpa              actives with a GPA on file, one decimal; left out under SITE_MIN_GPAS of them
   * null when there are fewer than SITE_MIN_ACTIVE actives or no roll numbers: nothing should be published then.
   */
  function siteNumbers(facts) {
    var dir = facts.directory || {}, records = facts.records || {}, tree = facts.tree || {}, service = facts.service || {};
    var active = Object.keys(dir).filter(function (uid) { return dir[uid] && dir[uid].status === 'active'; });
    var rolls = Object.keys(tree).map(function (id) { return (tree[id] || {}).roll; })
      .concat(Object.keys(dir).map(function (uid) { return (dir[uid] || {}).rollNumber; }))
      .map(Number).filter(function (n) { return n > 0 && n % 1 === 0; }).sort(function (a, b) { return a - b; });
    var top = 0;
    rolls.every(function (n) { if (top && n - top > SITE_ROLL_GAP) return false; top = n; return true; });
    if (active.length < SITE_MIN_ACTIVE || !top) return null;

    var out = { activeMembers: active.length, brothersAllTime: top }, total = SITE_HOURS_BEFORE;
    siteTerms(Object.keys(service)).forEach(function (term) {
      var hours = 0, byUid = service[term] || {};
      Object.keys(byUid).forEach(function (uid) {
        Object.keys(byUid[uid] || {}).forEach(function (id) {
          var e = byUid[uid][id];
          if (e && e.status === 'approved') hours += Number(e.hours) || 0;
        });
      });
      total += hours;
      if (hours >= SITE_TERM_HOURS) { out.serviceHoursLatest = Math.floor(hours); out.serviceHoursLatestTerm = termName(term); }
    });
    out.serviceHoursSince2026 = Math.floor(total);

    var gpas = active.map(function (uid) { return (records[uid] || {}).gpa; })
      .filter(function (g) { return typeof g === 'number' && g > 0 && g <= 4; });
    if (gpas.length >= SITE_MIN_GPAS) out.averageGpa = Math.round(gpas.reduce(function (a, b) { return a + b; }, 0) / gpas.length * 10) / 10;
    return out;
  }

  /** True when the numbers saved at updatedAt (ISO text) are under 20 hours old, so today's recount is done. */
  function siteNumbersFresh(updatedAt, now) {
    var age = (now || new Date()).getTime() - Date.parse(updatedAt || '');
    return age >= 0 && age < 20 * 3600000;
  }

  /** True when a charge's item reads as dues of this kind: 'brother' (dues, not PNM or late) or 'pnm'. */
  function isDuesItem(item, kind) {
    item = item || '';
    if (!/dues/i.test(item)) return false;
    return kind === 'pnm' ? /pnm/i.test(item) : !/pnm|late/i.test(item);
  }

  /**
   * The ONE rule for "has a dues charge": the brother's unreversed dues charge of this kind, from his ledgerSummary
   * (reversed charges are dropped from it). kind: 'brother' (dues, not PNM or late) or 'pnm'. The chapter's own charge
   * under its fixed key (dues_{term} or pnmdues_{term}, written by Charge dues) comes first, so a
   * Treasurer fee whose free-text name holds "dues" ("National dues") is never taken for it; with no such key, the
   * first charge whose item reads as dues (the Fall 2026 sheet copy, or a fee charged after the dues were reversed).
   * Returns the charge or null.
   */
  function duesCharge(summary, kind) {
    var list = (summary && summary.charges) || [], fixed = kind === 'pnm' ? /^pnmdues_[FS]\d\d$/ : /^dues_[FS]\d\d$/;
    for (var i = 0; i < list.length; i++) if (fixed.test(list[i].key || '') && isDuesItem(list[i].item, kind)) return list[i];
    for (var j = 0; j < list.length; j++) if (isDuesItem(list[j].item, kind)) return list[j];
    return null;
  }

  /** His chapter brother dues of this term only: the unreversed charge under the fixed key dues_{term}, from his ledgerSummary, or null. Never a fee named "... dues". */
  function termDuesCharge(summary, term) {
    var list = (summary && summary.charges) || [], key = 'dues_' + term;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  /** How many entries of service/{term} or pdHours/{term} nobody has decided yet. */
  function pendingCount(node) {
    return Object.keys(node || {}).reduce(function (n, uid) { return n + values(node[uid]).filter(function (e) { return e && e.status === 'pending'; }).length; }, 0);
  }

  /**
   * What is still open in a term: who owes money, who holds a credit (paid more than owed; never carried), excuses, service
   * entries and PD entries waiting for a decision, and noRoll: the events up to and on the day opts.asOf with no saved roll, by date.
   */
  function openItems(all, settings, opts) {
    all = all || {};
    var unpaidPeople = 0, unpaidAmount = 0, creditPeople = 0, creditAmount = 0, pendingExcuses = 0;
    Object.keys(all.ledger || {}).forEach(function (uid) {
      var sum = ledgerSummary(all.ledger[uid], settings, opts);
      if (sum.balance > 0.005) { unpaidPeople++; unpaidAmount += sum.balance; }
      if (sum.overpaid > 0.005) { creditPeople++; creditAmount += sum.overpaid; }
    });
    Object.keys(all.excuseFlags || {}).forEach(function (eid) {
      var byUid = all.excuseFlags[eid] || {};
      Object.keys(byUid).forEach(function (uid) { if (/pending$/.test(String(byUid[uid]))) pendingExcuses++; });
    });
    var today = ymd((opts || {}).asOf || new Date());
    var noRoll = values(all.events).filter(function (e) { return isObj(e) && !e.recorded && isDay(e.date) && e.date <= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).map(function (e) { return { title: e.title || '', date: e.date }; });
    return { unpaidPeople: unpaidPeople, unpaidAmount: Math.round(unpaidAmount * 100) / 100, creditPeople: creditPeople, creditAmount: Math.round(creditAmount * 100) / 100, pendingExcuses: pendingExcuses, pendingService: pendingCount(all.service), pendingPd: pendingCount(all.pdHours), noRoll: noRoll };
  }

  /**
   * Move a brother's open balance to the next term. Returns the 'carried' ledger entries that settle each owing
   * charge here and the one new charge for the next term. Audit fields are added by the caller.
   * One day is used for everything: opts.date, else the day of opts.asOf (pass today's YYYY-MM-DD as both; an
   * ISO time string reads as its UTC day). Each carried entry holds the fixed amount owed that day, so later
   * entries cannot change what was carried.
   */
  function carryEntries(entries, settings, opts) {
    opts = opts || {};
    var day = opts.date || ymd(opts.asOf);
    var sum = ledgerSummary(entries, settings, { asOf: day });
    var carried = {};
    sum.charges.forEach(function (c) {
      if (c.owed > 0.005) carried['carry_' + c.key] = { type: 'carried', chargeId: c.key, amount: c.owed, date: day, carriedTo: opts.toTerm };
    });
    var amount = sum.balance;
    var charge = amount > 0.005 ? {
      type: 'charge', item: opts.fromLabel + ' balance', amount: amount, dueDate: null, date: day,
      accruesLate: false, demeritsIfLate: 0, carriedFrom: opts.fromTerm
    } : null;
    return { amount: amount, carried: carried, charge: charge };
  }

  /**
   * Start's check against the LIVE database (a preview can be stale): input { id, old, terms, currentTerm }.
   * Returns an error message, or null when it is safe to close `old` and start `id`. Last, only the very next semester may
   * start: one that is skipped can never be started afterwards.
   */
  function startConflict(input) {
    var terms = input.terms || {}, id = input.id, old = input.old;
    if (terms[id] !== undefined && terms[id] !== null) return termName(id) + ' has already been started. Reload the page.';
    if (input.currentTerm && input.currentTerm !== old) return 'The current semester is now ' + termName(input.currentTerm) + '. Reload the page.';
    if (terms[old] && terms[old].status === 'closed') return termName(old) + ' is already closed. Reload the page.';
    if (!id || nextTerm(old) !== id) return 'Only the semester right after ' + termName(old) + ' can be started. Reload the page.';
    return null;
  }

  /**
   * Everything Semester Setup's Start writes for the CLOSING term, as { path: value } for its one multi-path update:
   *   terms/{old}/policy    { eventTypes, policy, savedAt: now }: the numbers the term ran with (input.settings)
   *   terms/{old}/pnm       { uid: true } for each directory entry on pledge rules in the closing term (pledgeRules: a
   *                         pledge, or a new brother who pledged in it) at the close; null when none
   *   terms/{old}/pnmSaved  true (Firebase drops an empty map; see pnmInTerm)
   * and, when input.carry, for each brother in input.ledger who owes on input.today (carryEntries): the carried
   * entries in ledger/{old}/{uid} and one ledger/{id}/{uid}/balance_{old} charge, each with createdBy, createdByName
   * and createdAt. A carried key already in the ledger (a reversed carry) gets a fresh key, because the ledger never
   * overwrites. Pure: today (local YYYY-MM-DD) and now (ISO time) come from the caller. Throws rather than return a
   * bad path or an undefined value, which would make Firebase refuse the whole update.
   */
  function closingWrites(input) {
    input = input || {};
    var old = input.old, id = input.id, now = input.now, today = input.today, me = input.me || {};
    if (!TERM_RE.test(String(old)) || !TERM_RE.test(String(id)) || old === id) throw new Error('Closing writes need two different term codes like F26 and S27.');
    if (termOrder(id, old) <= 0) throw new Error('The new term must come after ' + old + '.');
    if (typeof now !== 'string' || !now) throw new Error('Closing writes need the time (now).');
    function safe(key) {
      if (!key || /[.#$\[\]\/]/.test(key)) throw new Error('Not a database key: ' + key);
      return key;
    }
    var s = withDefaults(input.settings), out = {};
    out['terms/' + old + '/policy'] = { eventTypes: clone(s.eventTypes), policy: clone(s.policy), savedAt: now };
    var dir = input.directory || {}, pnm = {}, pledges = 0;
    Object.keys(dir).forEach(function (uid) { if (pledgeRules(dir[uid], old)) { pnm[safe(uid)] = true; pledges++; } });
    out['terms/' + old + '/pnm'] = pledges ? pnm : null;
    out['terms/' + old + '/pnmSaved'] = true;
    if (!input.carry) return out;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today)) || ymd(today) !== today) throw new Error('Carrying balances needs the day (today) as YYYY-MM-DD.');
    if (!me.uid) throw new Error('Carrying balances needs the officer (me.uid).');
    var stamp = { createdBy: String(me.uid), createdByName: me.name ? String(me.name) : '', createdAt: now };
    function stamped(entry) {
      var e = clone(entry);
      Object.keys(stamp).forEach(function (k) { e[k] = stamp[k]; });
      return e;
    }
    var ledger = input.ledger || {};
    Object.keys(ledger).forEach(function (uid) {
      var mine = ledger[uid] || {};
      var K = carryEntries(mine, input.settings, { asOf: today, date: today, fromTerm: old, fromLabel: input.fromLabel || old, toTerm: id });
      if (!(K.amount > 0.005)) return;
      safe(uid);
      // A fresh key must miss the ledger AND every other carried key of this brother: charges c and c_2 with a
      // reversed carry_c would otherwise both write carry_c_2, and one carried entry would be lost.
      var carriedKeys = Object.keys(K.carried), taken = {};
      Object.keys(mine).concat(carriedKeys).forEach(function (k) { taken[k] = true; });
      carriedKeys.forEach(function (k) {
        var key = k, n = 2;
        if (Object.prototype.hasOwnProperty.call(mine, k)) {
          while (Object.prototype.hasOwnProperty.call(taken, key)) key = k + '_' + (n++);
          taken[key] = true;
        }
        out['ledger/' + old + '/' + uid + '/' + safe(key)] = stamped(K.carried[k]);
      });
      out['ledger/' + id + '/' + uid + '/balance_' + old] = stamped(K.charge);
    });
    return out;
  }

  // ── Brother updates: graduation terms, who must send, next statuses, the Brother List diff, Early Alumnus money ──

  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isDay(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && ymd(v) === v; }
  function addDays(day, n) {
    var d = new Date(toDate(day).getTime());
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  /** Words that place a graduation in a half of the year: spring, summer and January to August are the S term, fall and September to December the F term. */
  var GRAD_HALF = {
    spring: 'S', summer: 'S', fall: 'F', autumn: 'F',
    jan: 'S', january: 'S', feb: 'S', february: 'S', mar: 'S', march: 'S', apr: 'S', april: 'S', may: 'S',
    jun: 'S', june: 'S', jul: 'S', july: 'S', aug: 'S', august: 'S',
    sep: 'F', sept: 'F', september: 'F', oct: 'F', october: 'F', nov: 'F', november: 'F', dec: 'F', december: 'F'
  };

  /**
   * The graduation term from free text (the Brother List's Graduation column, the Google Form): 'Spring 2028' and
   * 'May 2028' -> 'S28'; 'Fall 2026', 'Autumn 2026' and 'December 2026' -> 'F26'. Also a term code ('s28') and a
   * numeric month ('5/2028', '12/15/2026', '2028-05'). null when it cannot be told for sure: a year alone ('2029'),
   * two different years, words for both halves, no 20xx year, or junk.
   */
  function gradTermFromText(text) {
    var s = String(text == null ? '' : text).trim().toLowerCase(), m;
    if ((m = /^([fs])(\d{2})$/.exec(s))) return m[1].toUpperCase() + m[2];
    var month = 0, year = '';
    if ((m = /^(20\d{2})-(\d{1,2})(?:-\d{1,2})?$/.exec(s))) { year = m[1]; month = +m[2]; }
    else if ((m = /^(\d{1,2})\/(?:\d{1,2}\/)?(20\d{2})$/.exec(s))) { month = +m[1]; year = m[2]; }
    if (year) return month >= 1 && month <= 12 ? (month <= 8 ? 'S' : 'F') + year.slice(2) : null;
    var years = {};
    (s.match(/\d+/g) || []).forEach(function (d) { if (/^20\d{2}$/.test(d)) years[d] = true; });
    var found = Object.keys(years);
    if (found.length !== 1) return null;
    var half = null, conflict = false;
    (s.match(/[a-z]+/g) || []).forEach(function (w) {
      if (!own(GRAD_HALF, w)) return;
      if (half && half !== GRAD_HALF[w]) conflict = true;
      half = GRAD_HALF[w];
    });
    return half && !conflict ? half + found[0].slice(2) : null;
  }

  /** A graduation term in words for the Brother List ('S28' -> 'Spring 2028'); '' for anything that is not a term code. */
  function gradText(term) { return TERM_RE.test(String(term)) ? termName(term) : ''; }

  /**
   * A profile link shown to brothers (Family Tree card, Resume bank), trimmed, when it is a plain https web address:
   * 'https://', then a host of letters, digits, dots and hyphens with at least one dot (no user part, no port), then
   * nothing or a path, query or hash. A space, a control character or a backslash anywhere refuses it. Else ''.
   * The rules check only the prefix, so a page shows a stored link only through this.
   */
  function httpsUrl(v) {
    if (typeof v !== 'string') return '';
    var s = v.trim();
    if (/[\s\u0000-\u001f\u007f\\]/.test(s)) return '';
    var m = /^https:\/\/([^\/?#]*)([\/?#].*)?$/i.exec(s);
    return m && /^[a-z0-9\-]+(\.[a-z0-9\-]+)+$/i.test(m[1]) ? s : '';
  }
  /** httpsUrl on linkedin.com or one of its subdomains (www., uk.), else ''. */
  function linkedinUrl(v) {
    var s = httpsUrl(v);
    var host = s ? /^https:\/\/([^\/?#]*)/i.exec(s)[1].toLowerCase() : '';
    return host === 'linkedin.com' || /\.linkedin\.com$/.test(host) ? s : '';
  }

  /**
   * The Resume bank: [{ uid, name, major, grad, linkedin, resumeUrl }] by name. profiles: memberProfiles (the
   * resumeBankOk query); directory: directory/{uid}. A row needs resumeBankOk === true, an https resume link and a
   * name in the directory (no pending account). Only these fields: never a phone, an email, a status or a bio.
   */
  function resumeBankRows(profiles, directory) {
    var dir = isObj(directory) ? directory : {}, rows = [];
    Object.keys(isObj(profiles) ? profiles : {}).forEach(function (uid) {
      var p = profiles[uid], d = dir[uid];
      if (!isObj(p) || p.resumeBankOk !== true || !isObj(d) || d.status === 'pending') return;
      var name = typeof d.name === 'string' ? d.name.trim() : '', url = httpsUrl(p.resumeUrl);
      if (!name || !url) return;
      rows.push({ uid: uid, name: name, major: typeof p.major === 'string' ? p.major.trim() : '', grad: gradText(p.gradTerm),
        linkedin: linkedinUrl(p.linkedin), resumeUrl: url });
    });
    return rows.sort(function (a, b) { return a.name.localeCompare(b.name) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0); });
  }

  /** Statuses asked for a semester update: brothers (active, co-op, abroad) and pledges. Alumni and pending sign-ups are not. */
  var UPDATE_ASKED = { active: true, coop: true, abroad: true, pnm: true };
  /** Statuses a brother may send in his update (the users key for Alumni is 'alumnus'). */
  var UPDATE_STATUSES = { active: true, coop: true, abroad: true, alumnus: true };

  /**
   * How many brothers were asked for an update and how many have one: { asked, sent }. directory: uid -> { status };
   * updates: updates/{term} (uid -> update). Asked means active, co-op, abroad or pledge; alumni and pending sign-ups are not counted.
   */
  function updateCounts(directory, updates) {
    var dir = isObj(directory) ? directory : {}, ups = isObj(updates) ? updates : {}, out = { asked: 0, sent: 0 };
    Object.keys(dir).forEach(function (uid) {
      var st = dir[uid] && dir[uid].status;
      if (typeof st !== 'string' || !own(UPDATE_ASKED, st)) return;
      out.asked++;
      if (hasUpdate(ups[uid])) out.sent++;
    });
    return out;
  }

  /** True when an update node holds anything (an empty object from a missing node is not an update). */
  function hasUpdate(update) { return !!update && (typeof update !== 'object' || Object.keys(update).length > 0); }

  /**
   * True when the takeover sends this brother to the update page: the window is open (opensAtMs <= nowMs, and no
   * closesAtMs or nowMs < closesAtMs), his status is asked (active, coop, abroad, pnm) and he has no update yet.
   * entry: his directory entry or profile ({ status }); windowRec: updateWindows/{term}; update: updates/{term}/{uid};
   * nowMs: the time in ms. Anything missing or not a number is false, so a read that fails never locks anyone out.
   */
  function mustSendUpdate(entry, windowRec, update, nowMs) {
    if (!entry || typeof entry.status !== 'string' || !own(UPDATE_ASKED, entry.status)) return false;
    return windowOpen(windowRec, nowMs) && !hasUpdate(update);
  }

  /** True while an update window is open at nowMs: opensAtMs <= nowMs, and no closesAtMs or nowMs < closesAtMs (the rules' test). */
  function windowOpen(windowRec, nowMs) {
    if (!windowRec || typeof windowRec.opensAtMs !== 'number' || typeof nowMs !== 'number' || !isFinite(nowMs)) return false;
    if (!(windowRec.opensAtMs <= nowMs)) return false;
    var closes = windowRec.closesAtMs;
    return closes == null || (typeof closes === 'number' && nowMs < closes);
  }

  /**
   * What Delete on User Management removes, as ONE multi-path update: his account (users/{uid}), his directory entry,
   * his private member record (GPA, phone, emails, birthday), his profile and his photo. His ledger, attendance, status
   * history and semester updates stay (money and records are never deleted). classIds: every pledge class there is; his weekly
   * forms go too (food, what he wrote), also those of a class he was in before. {} for a uid that is not a safe key.
   */
  function accountDeleteWrites(uid, classIds) {
    if (typeof uid !== 'string' || uid === '' || /[.#$\[\]\/]/.test(uid)) return {};
    var out = {};
    ['users', 'directory', 'memberRecords', 'memberProfiles', 'memberPhotos'].forEach(function (n) { out[n + '/' + uid] = null; });
    (classIds || []).forEach(function (k) { if (typeof k === 'string' && k && !/[.#$\[\]\/]/.test(k)) out['pledgeWeeks/' + k + '/' + uid] = null; });
    return out;
  }

  /**
   * One window's state at nowMs, for the pages' window lines: 'open now', 'not open yet', 'closed', or 'unreadable'
   * when its times cannot be read (no record, no opensAtMs number, or a closesAtMs that is there but not a number), so
   * a broken record is never shown as closed. The window lines show the newest term's window, which is open exactly
   * when openUpdateTerm picks it.
   */
  function windowState(windowRec, nowMs) {
    if (!isObj(windowRec) || typeof windowRec.opensAtMs !== 'number' || !isFinite(windowRec.opensAtMs)) return 'unreadable';
    var closes = windowRec.closesAtMs;
    if (closes != null && (typeof closes !== 'number' || !isFinite(closes))) return 'unreadable';
    if (windowOpen(windowRec, nowMs)) return 'open now';
    return windowRec.opensAtMs > nowMs ? 'not open yet' : 'closed';
  }

  /**
   * The term of the newest update window open at nowMs (updateWindows: { term: windowRec }), or null. A window stays
   * open until the next one opens, so this is the semester the takeover and the update page ask about.
   */
  function openUpdateTerm(windows, nowMs) {
    var open = Object.keys(isObj(windows) ? windows : {}).filter(function (t) { return TERM_RE.test(t) && windowOpen(windows[t], nowMs); });
    return open.length ? open.sort(termOrder)[open.length - 1] : null;
  }

  /**
   * Pages the takeover never replaces: the update page itself, sign-in, pending, the voting pages (a live vote must
   * never be blocked), the live-event pages, the Event timer and Attendance (the window opens right before the first
   * chapter: roll call and the timer must never be blocked either), and Officer help. auth.js keeps the same list (UPDATE_EXEMPT_PAGES)
   * so the voting pages never load this file: change both together; scripts/takeover-tests.js checks they agree on
   * every portal page.
   */
  var UPDATE_EXEMPT = { update: true, login: true, pending: true, voting: true, standards: true, regent: true, history: true, 'chapter-results': true, timer: true, attendance: true, help: true };

  /** A page's name from its path: the last path part, lower case, without .html, a query, a hash or a trailing slash. */
  function pageName(pathname) {
    var parts = String(pathname == null ? '' : pathname).split(/[?#]/)[0].toLowerCase().split('/').filter(Boolean);
    return (parts[parts.length - 1] || '').replace(/\.html$/, '');
  }

  /** True for a page the takeover leaves alone, by its last path part, with or without .html, a query, a hash or a trailing slash. */
  function isUpdateExempt(pathname) { return own(UPDATE_EXEMPT, pageName(pathname)); }

  /**
   * raw when it is a portal page on this site ('/portal' or '/portal/...', with its query and hash), else '/portal/'.
   * The sign-in page's ?redirect= and the update page's ?return= go through it. Refused: another site ('//host',
   * 'https:', 'javascript:'), and in the path (before the first '?' or '#') a backslash, a space, '..' or '%2e' (a way
   * out of the folder). The query and hash cannot change the page, so they may hold dots and spaces; a control
   * character is refused anywhere (the browser would drop it).
   */
  function portalPath(raw) {
    var s = typeof raw === 'string' ? raw : '';
    var cut = s.search(/[?#]/), pathPart = cut < 0 ? s : s.slice(0, cut);
    if (!/^\/portal(?:\/|$)/.test(pathPart) || /[\\\s]|\.\.|%2e/i.test(pathPart) || /[\u0000-\u001f\u007f]/.test(s)) return '/portal/';
    return s;
  }

  /** Where the update page goes after Send: portalPath(raw), but never the update page itself ('/portal/' instead). */
  function updateReturnPath(raw) {
    var s = portalPath(raw);
    return pageName(s) === 'update' ? '/portal/' : s;
  }

  /** nextStatus with the reason: why is 'early alumnus', 'update', 'graduated', or null when the status stays. */
  function nextStatusWhy(entry, update, profile, newTerm, earlyAlumRec) {
    var cur = entry.status || 'active';                         // a missing status counts as active (isActiveStatus)
    if (cur === 'pending') return { status: cur, why: null };   // a sign-up is approved on User Management, never here
    if (earlyAlumRec && earlyAlumRec.decision === 'approved') return { status: 'alumnus', why: 'early alumnus' };
    if (cur === 'pnm') return { status: cur, why: null };       // initiation changes a pledge's status, not his update
    // Only a status that is asked for an update (active, co-op, abroad) takes the one he sent: an Alumni account is never
    // asked, so a status in his update (the rules let any approved account write one while the window is open) is ignored.
    var asked = own(UPDATE_ASKED, cur);
    var sent = asked && update && typeof update.status === 'string' && own(UPDATE_STATUSES, update.status) ? update.status : null;
    if (sent) return { status: sent, why: 'update' };
    var grad = profile && profile.gradTerm;
    if (TERM_RE.test(String(grad)) && TERM_RE.test(String(newTerm)) && termOrder(grad, newTerm) < 0) return { status: 'alumnus', why: 'graduated' };
    return { status: cur, why: null };
  }

  /**
   * The status a brother starts newTerm with: an approved Early Alumnus (earlyAlum/{term}/{uid}.decision 'approved')
   * -> 'alumnus'; a pledge stays 'pnm'; else, when his status is one asked for an update (active, coop, abroad; a
   * missing status counts as active), the status he sent in updates/{newTerm}/{uid} (active, coop, abroad, alumnus);
   * else 'alumnus' when memberProfiles/{uid}.gradTerm is before newTerm; else his current status. An update with no
   * known status, or one from an account that is not asked (Alumni), counts as no answer. A pending sign-up stays
   * pending. null when there is no entry.
   */
  function nextStatus(entry, update, profile, newTerm, earlyAlumRec) {
    if (!entry) return null;
    return nextStatusWhy(entry, update, profile, newTerm, earlyAlumRec).status;
  }

  /**
   * Every brother in the directory whose status changes for newTerm: [{ uid, from, to, why }], why 'update',
   * 'graduated' or 'early alumnus', sorted by name. updates, profiles and earlyAlum are maps by uid
   * (updates/{newTerm}, memberProfiles, earlyAlum/{newTerm}); any may be null.
   */
  function statusChanges(directory, updates, profiles, earlyAlum, newTerm) {
    directory = directory || {}; updates = updates || {}; profiles = profiles || {}; earlyAlum = earlyAlum || {};
    var out = [];
    Object.keys(directory).forEach(function (uid) {
      var d = directory[uid];
      if (!isObj(d)) return;
      var from = d.status || 'active';
      var n = nextStatusWhy(d, updates[uid], profiles[uid], newTerm, earlyAlum[uid]);
      if (n.status !== from) out.push({ uid: uid, from: from, to: n.status, why: n.why });
    });
    function nm(uid) { return String(directory[uid].name || '').toLowerCase(); }
    return out.sort(function (a, b) { return nm(a.uid) < nm(b.uid) ? -1 : nm(a.uid) > nm(b.uid) ? 1 : (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0); });
  }

  /** The Brother List fields the portal keeps, in column order. */
  var BROTHER_LIST_FIELDS = ['major', 'minor', 'graduation', 'phone', 'schoolEmail', 'personalEmail'];

  /** A phone's digits for comparing, a leading US 1 dropped ('+1 (803) 555-0101' -> '8035550101'). */
  function phoneDigits(v) {
    var d = String(v == null ? '' : v).replace(/\D/g, '');
    return d.length === 11 && d.charAt(0) === '1' ? d.slice(1) : d;
  }

  /**
   * A value as the Brother List takes it, one line of visible text: zero-width and other invisible format characters
   * removed, each run of spaces, tabs, line breaks or other control characters made one space, trimmed
   * ('Mathematics\tPhysics' -> 'Mathematics Physics'; a lone zero-width space -> '').
   */
  function listText(v) {
    return String(v == null ? '' : v).replace(/[\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]/g, '')
      .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  }

  /**
   * True when a spreadsheet could read the text as a formula: its first visible character is '=', or it starts with
   * '+', '-' or '@' and then either the first character after the signs and spaces is '(' or the text holds anything
   * but digits, spaces and punctuation (a letter: a function or a cell name). '+1 (803) 555-0199', '-5' and a lone '-'
   * are plain text. The update page refuses such a major, minor, phone or email, because those go to the
   * Brother List; RosterGateway.gs formulaLike is the same test (roster-gateway-tests.js checks that they agree).
   */
  function formulaLike(v) {
    if (v === null || v === undefined || typeof v === 'number') return false;
    var t = String(v).replace(/^[\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]+/, ''), c = t.charAt(0);
    if (c === '=') return true;
    if (c !== '+' && c !== '-' && c !== '@') return false;
    return t.replace(/^[+\-@\s\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u206a-\u206f\ufeff]+/, '').charAt(0) === '(' || /[^0-9\s\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(t);
  }

  /** The words of a name for comparing: lower case, accents dropped, letters and digits only, Jr, Sr, II, III and IV left out. */
  function nameWords(v) {
    var s = String(v == null ? '' : v);
    if (typeof s.normalize === 'function') s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w && !/^(jr|sr|ii|iii|iv)$/.test(w); });
  }

  /**
   * True when a Brother List row's name can be this brother's: either name's last word (his last name) is a word of the
   * other name. 'Avery Quill' matches 'Quill, Avery J.', 'Avery Quill Jr.' and 'avery quill'; 'Robert Smith' matches
   * 'Bob Smith'; 'Avery Quill' does not match 'Quinn Other', nor 'Chris Adams' 'Chris Baker'. An empty name matches
   * nothing. The page uses it to flag a row that may be another brother's (a mistyped roll number).
   */
  function listNameMatches(portalName, listName) {
    var a = nameWords(portalName), b = nameWords(listName);
    if (!a.length || !b.length) return false;
    return b.indexOf(a[a.length - 1]) !== -1 || a.indexOf(b[b.length - 1]) !== -1;
  }

  /** True when a Brother List cell already holds the value `to` (listText): phones on their digits, emails in any case, so formatting alone is not a change. */
  function sameListCell(field, from, to) {
    var f = listText(from);
    if (f === to) return true;
    if (field === 'phone') return phoneDigits(to) !== '' && phoneDigits(f) === phoneDigits(to);
    if (field === 'schoolEmail' || field === 'personalEmail') return f.toLowerCase() === to.toLowerCase();
    return false;
  }

  /**
   * What to change on a brother's Brother List row: [{ field, from, to }] over major, minor, graduation (written as
   * gradText(profile.gradTerm)), phone, schoolEmail, personalEmail. record: memberRecords/{uid}; profile:
   * memberProfiles/{uid}; row: his row from RosterGateway rowsFor ({ found, major, ..., missing: [fields with no
   * column] }). Values are compared as listText (one line, spaces collapsed, invisible characters dropped), phones on
   * their digits and emails in any case, so formatting alone is not a change; an empty (or invisible) new value never
   * clears a filled cell; a Graduation cell that already reads as the same term ('May 2028' for S28) is left alone; a
   * field in row.missing is skipped; a row not found (found false) gives []. `to` is listText of his value, so a tab or
   * a line break he typed never makes the gateway refuse the update; `from` is the cell as the sheet shows it, for the
   * gateway's "changed since" check.
   */
  function brotherListDiff(record, profile, row) {
    record = record || {}; profile = profile || {}; row = row || {};
    if (row.found === false) return [];
    var missing = Array.isArray(row.missing) ? row.missing : [];
    var want = { major: profile.major, minor: profile.minor, graduation: gradText(profile.gradTerm), phone: record.phone, schoolEmail: record.schoolEmail, personalEmail: record.personalEmail };
    var out = [];
    BROTHER_LIST_FIELDS.forEach(function (f) {
      if (missing.indexOf(f) !== -1) return;
      var to = listText(want[f]), from = String(row[f] == null ? '' : row[f]);
      if (!to || sameListCell(f, from, to)) return;
      if (f === 'graduation' && gradTermFromText(from) === profile.gradTerm) return;
      out.push({ field: f, from: from, to: to });
    });
    return out;
  }

  /** The ledger item of the Early Alumnus fee. It must never contain "dues", or duesCharge would count it as brother dues. */
  var EARLY_ALUM_ITEM = 'Early Alumnus fee';
  /** Days from the decision to the fee's due date. */
  var EARLY_ALUM_DUE_DAYS = 30;

  /**
   * The ledger entries for an approved Early Alumnus (audit fields are added by the caller):
   *   reversal  { type 'reversal', reverses, date, note } of his chapter dues of this term (termDuesCharge: the charge
   *             under dues_{term}, never a fee named "... dues"), only when it exists and can be reversed
   *             (canReverseCharge: nothing paid on it); else null
   *   charge    { type 'charge', item 'Early Alumnus fee', amount policy.dues.earlyAlumAmount (to the cent), dueDate,
   *             date, accruesLate true, demeritsIfLate policy.dues.demeritsIfLate }; null when the fee is $0 (a $0
   *             charge is never paid, so it never settles and the late ladder would run on it)
   *   paidDues  what he already paid on his dues. When above 0 nothing is reversed: the Treasurer reverses the payment
   *             and the charge, then refunds or records the money (a reversed paid charge drops its payment from Collected)
   *   chargeKey earlyalum_<term>, or a fresh key when that one is taken (a reversed fee; the ledger never overwrites);
   *             null when there is no charge
   *   duesKept  true when his brother-dues charge exists and is not reversed here (paid on, or carried): the page
   *             shows the Treasurer what to do
   *   otherDues [{ key, item, amount, owed }]: his other unreversed charges whose item reads as brother dues (a
   *             Treasurer fee such as "National dues"). They are never reversed here; the page names them so the
   *             officer knows they stay
   * ledgerEntries: ledger/{term}/{uid}; opts { term, date (the decision day), meetingDate, dueDate }, days as
   * YYYY-MM-DD. The default dueDate is 30 days after the later of date and the term's first day (termStartDay: Jan 1
   * or Aug 1): a decision recorded before the term starts lands in a ledger the Treasurer sees only once it starts,
   * so its fee must not be late by then. Throws on a bad term or day, a fee setting that is not an amount of 0 or
   * more, or when he already has an unreversed Early Alumnus fee in the term.
   */
  function earlyAlumEntries(ledgerEntries, settings, opts) {
    opts = opts || {};
    var term = opts.term, date = opts.date;
    if (!TERM_RE.test(String(term))) throw new Error('Early Alumnus entries need the term code, like S27.');
    if (!isDay(date)) throw new Error('Early Alumnus entries need the decision day as YYYY-MM-DD.');
    if (!isDay(opts.meetingDate)) throw new Error('Early Alumnus entries need the meeting date as YYYY-MM-DD.');
    var first = termStartDay(term), from = first > date ? first : date;
    var dueDate = opts.dueDate == null || opts.dueDate === '' ? addDays(from, EARLY_ALUM_DUE_DAYS) : opts.dueDate;
    if (!isDay(dueDate)) throw new Error('Early Alumnus entries need the due date as YYYY-MM-DD.');
    var dues = withDefaults(settings).policy.dues, raw = dues.earlyAlumAmount;
    var amount = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
    if (!isFinite(amount)) throw new Error('The Early Alumnus fee in Chapter Settings is not a number.');
    if (amount < 0) throw new Error('The Early Alumnus fee in Chapter Settings must be 0 or more.');
    amount = Math.round(amount * 100) / 100;
    var entries = ledgerEntries || {};
    var sum = ledgerSummary(entries, settings, { asOf: date });
    if (sum.charges.some(function (c) { return c.item === EARLY_ALUM_ITEM; })) throw new Error('There is already an Early Alumnus fee in ' + termName(term) + '.');
    var c = termDuesCharge(sum, term);
    var reversal = c && canReverseCharge(c) ? { type: 'reversal', reverses: c.key, date: date, note: 'Early Alumnus approved ' + fmtDate(opts.meetingDate) } : null;
    var otherDues = sum.charges.filter(function (x) { return x !== c && isDuesItem(x.item, 'brother'); })
      .map(function (x) { return { key: x.key, item: x.item, amount: x.amount, owed: x.owed }; });
    // No $0 fee: nothing is ever paid on a $0 charge, so it would never settle and would build up late fees.
    var charge = amount > 0 ? {
      type: 'charge', item: EARLY_ALUM_ITEM, amount: amount, dueDate: dueDate, date: date,
      accruesLate: true, demeritsIfLate: Number(dues.demeritsIfLate) || 0
    } : null;
    var key = null;
    if (charge) {
      var base = 'earlyalum_' + term, n = 2;
      key = base;
      while (own(entries, key)) key = base + '_' + (n++);
    }
    return { reversal: reversal, charge: charge, paidDues: c ? Math.round((Number(c.paid) || 0) * 100) / 100 : 0, chargeKey: key, duesKept: !!c && !reversal, otherDues: otherDues };
  }

  /**
   * What the Treasurer should do about a brother's dues once his status no longer pays them (summary: his
   * ledgerSummary; status: his users status): 'refund' when anything is paid on his brother dues (reverse the
   * payment, then the charge, then refund or record it), 'reverse' when the dues are still owed and can be reversed,
   * else null (the status still pays, no brother-dues charge, or nothing is owed on it, as when waived).
   */
  function duesStatusFlag(summary, status, settings) {
    var c = duesCharge(summary, 'brother');
    if (!c || isChargedStatus(status, settings)) return null;
    if ((Number(c.paid) || 0) > 0.005) return 'refund';
    return canReverseCharge(c) && (Number(c.owed) || 0) > 0.005 ? 'reverse' : null;
  }

  // ── The Brother updates screen: who has not sent, the Early Alumnus list and decision, the status changes to apply ──

  /** Sorts uids by their directory name (lower case), then uid, like statusChanges. */
  function byDirectoryName(directory, uids) {
    function nm(uid) { return String((directory[uid] && directory[uid].name) || '').toLowerCase(); }
    return uids.sort(function (a, b) { return nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : (a < b ? -1 : a > b ? 1 : 0); });
  }

  /** The uids asked for an update (active, co-op, abroad, pledge) who have none in updates (updates/{term}), by name. The rest of updateCounts' asked. */
  function updateNotSent(directory, updates) {
    var dir = isObj(directory) ? directory : {}, ups = isObj(updates) ? updates : {};
    return byDirectoryName(dir, Object.keys(dir).filter(function (uid) {
      var st = dir[uid] && dir[uid].status;
      return typeof st === 'string' && own(UPDATE_ASKED, st) && !hasUpdate(ups[uid]);
    }));
  }

  /**
   * The Early Alumnus list: [{ uid, asked, requestedAt, record }] for every brother in the directory who asks in his
   * update (updates/{term}/{uid}/earlyAlum true) or has a recorded decision (earlyAlum/{term}/{uid} with a decision).
   * asked: his update asks now; requestedAt: his update's submittedAt while it asks, else the record's requestedAt;
   * record: the stored decision or null. Undecided first, then by name.
   */
  function earlyAlumRequests(directory, updates, earlyAlum) {
    var dir = isObj(directory) ? directory : {}, ups = isObj(updates) ? updates : {}, recs = isObj(earlyAlum) ? earlyAlum : {};
    function rec(uid) { var r = recs[uid]; return isObj(r) && typeof r.decision === 'string' ? r : null; }
    function asks(uid) { return isObj(ups[uid]) && ups[uid].earlyAlum === true; }
    var uids = Object.keys(dir).filter(function (uid) { return isObj(dir[uid]) && (asks(uid) || rec(uid)); });
    var open = byDirectoryName(dir, uids.filter(function (uid) { return !rec(uid); })), decided = byDirectoryName(dir, uids.filter(rec));
    return open.concat(decided).map(function (uid) {
      var r = rec(uid), a = asks(uid), at = a ? ups[uid].submittedAt : (r && r.requestedAt);
      return { uid: uid, asked: a, requestedAt: typeof at === 'string' ? at : null, record: r };
    });
  }

  function timeMs(v) { var t = typeof v === 'string' ? Date.parse(v) : NaN; return isFinite(t) ? t : null; }

  /**
   * The status changes an admin still has to apply during a semester (after Start), from changes (statusChanges for
   * the current term): only those that come from something dated after his last status change, that is an update
   * (why 'update': its statusAt, the time his status answer last changed, which PortalMembers.send keeps when he sends
   * the same status again; submittedAt when statusAt is missing or unreadable, or when it is later than submittedAt,
   * which a real send never gives: a statusAt typed into the database or set by a wrong clock never beats a later
   * change by hand) or an approved Early Alumnus (its decidedAt), sent after his last statusHistory
   * entry (`at`) and after the status was last applied from an update (updateMarks appliedAt). Without that, an old
   * answer would undo a later change an admin made by hand. A graduation ('graduated') is applied at Start, never here.
   * Each kept change gets `since` (the time it comes from). updates, earlyAlum, marks: by uid for the term; history:
   * statusHistory (uid -> { id: { at } }); any may be null.
   */
  function statusesToApply(changes, updates, earlyAlum, marks, history) {
    updates = updates || {}; earlyAlum = earlyAlum || {}; marks = marks || {}; history = history || {};
    var out = [];
    (changes || []).forEach(function (c) {
      var src = null;
      if (c.why === 'update') {
        var up = isObj(updates[c.uid]) ? updates[c.uid] : {}, sa = timeMs(up.statusAt), sub = timeMs(up.submittedAt);
        src = sa !== null && (sub === null || sa <= sub) ? up.statusAt : up.submittedAt;
      } else if (c.why === 'early alumnus') src = isObj(earlyAlum[c.uid]) && earlyAlum[c.uid].decision === 'approved' ? earlyAlum[c.uid].decidedAt : null;
      var t = timeMs(src);
      if (t === null) return;
      var applied = timeMs(isObj(marks[c.uid]) ? marks[c.uid].appliedAt : null);
      if (applied !== null && applied >= t) return;
      var h = isObj(history[c.uid]) ? history[c.uid] : {};
      var later = Object.keys(h).some(function (k) { var at = timeMs(isObj(h[k]) ? h[k].at : null); return at !== null && at >= t; });
      if (later) return;
      out.push({ uid: c.uid, from: c.from, to: c.to, why: c.why, since: src });
    });
    return out;
  }

  /**
   * The status changes Semester Setup's Start applies for newTerm: statusChanges(directory, updates, profiles,
   * earlyAlum, newTerm) less an update or an Early Alumnus approval that statusesToApply leaves out (already applied,
   * per updateMarks appliedAt, or older than a later statusHistory entry, so a change an admin made by hand stays),
   * plus every graduation (statusesToApply never lists one: Start applies it). By name, like statusChanges; a kept
   * update or approval carries `since`. updates, earlyAlum, marks: by uid for newTerm (updates/{newTerm},
   * earlyAlum/{newTerm}, updateMarks/{newTerm}); profiles: memberProfiles; history: statusHistory; any may be null.
   */
  function startStatusChanges(directory, updates, profiles, earlyAlum, marks, history, newTerm) {
    var all = statusChanges(directory, updates, profiles, earlyAlum, newTerm), kept = {};
    statusesToApply(all, updates, earlyAlum, marks, history).forEach(function (c) { kept[c.uid] = c; });
    return all.filter(function (c) { return c.why === 'graduated' || own(kept, c.uid); })
      .map(function (c) { return own(kept, c.uid) ? kept[c.uid] : c; });
  }

  /**
   * The uids whose service shortfall Start may carry into the new term as a roll-over, in directory order: BOTH his
   * directory status (the closing term's, before Start) and his status in the new term (the `to` of his entry in
   * changes, else his directory status) count as active (isActiveStatus), and never a brother whose Early Alumnus
   * request for the new term is approved (earlyAlumApproved), even when his status change was left out. So a brother
   * Start makes Co-op, Abroad or Alumni carries none, as when his status was set by hand before Start (the new
   * status), and one Start brings back from Co-op or Abroad carries none either (the closing status:
   * he owed no service that term, though computeDemerits, which ignores status, would count him short). Who is on
   * pledge rules is computeDemerits' business (it carries nothing for him). changes: startStatusChanges (null: the
   * stored statuses); earlyAlum: by uid; any may be null.
   */
  function startCarryUids(directory, changes, earlyAlum, settings) {
    var dir = isObj(directory) ? directory : {}, ea = isObj(earlyAlum) ? earlyAlum : {}, to = {};
    (changes || []).forEach(function (c) { if (isObj(c) && typeof c.uid === 'string' && typeof c.to === 'string') to[c.uid] = c.to; });
    return Object.keys(dir).filter(function (uid) {
      var d = dir[uid];
      if (!isObj(d) || earlyAlumApproved(ea[uid], null)) return false;
      return isActiveStatus(d.status, settings) && isActiveStatus(own(to, uid) ? to[uid] : d.status, settings);
    });
  }

  /** The day a statusHistory row counts from (its effective day, else the local day it was saved), '' when it has neither. */
  function historyDay(h) { return isDay(h.effective) ? h.effective : (timeMs(h.at) === null ? '' : ymd(new Date(h.at))); }

  /**
   * When someone was not Active after the first day (start) of a semester, from their statusHistory rows: [{ status, from,
   * to }], from null when it was so on that day already. A returner set to Active by hand owed no hours while away, but
   * the status now cannot tell. A pledge and a sign-up are left out: who is initiated late owes the hours of a brother. So
   * is who came back within two weeks of the first day: that is a Start pressed late, not a part of the semester.
   */
  function awaySpells(history, start, settings) {
    var rows = Object.keys(isObj(history) ? history : {}).map(function (k) {
      var h = isObj(history[k]) ? history[k] : {};
      return { from: h.from, day: historyDay(h), at: String(h.at || '') };
    }).filter(function (h) { return h.day; }).sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    var since = null, out = [], begun = isDay(start) ? addDays(start, 14) : start;
    rows.forEach(function (h) {
      var left = since && since > start ? since : null;
      if (h.from && h.from !== 'pending' && h.from !== 'pnm' && !isActiveStatus(h.from, settings) && h.day > (left ? start : begun) && h.day !== since) {
        out.push({ status: h.from, from: left, to: h.day });
      }
      since = h.day;
    });
    return out;
  }

  /** The day a sign-up was approved, when that is at most 30 days before asOf, else null: until then they could send no hours here. */
  function approvedLately(history, asOf) {
    var day = null;
    values(history).forEach(function (h) {
      var d = isObj(h) && h.from === 'pending' ? historyDay(h) : '';
      if (d && d >= addDays(asOf, -30) && (!day || d > day)) day = d;
    });
    return day;
  }

  /**
   * Everyone who carries a shortfall into the new term, worked out here for both Preview and Start, so that they can never
   * differ in how. x: { old, asOf, directory, changes (startStatusChanges, or null), earlyAlum, factsOf (uid ->
   * computeDemerits' facts in old), settings (old's), history (statusHistory by uid), start (old's first day) }.
   * Returns [{ uid, name, points, note, ... }], points and note being what Start writes; the rest is for the list: approved
   * and waiting hours (waiting only where the person is short), events (null when old asks for none), pd (null when no PD hour is missing), away (awaySpells),
   * approved (approvedLately, only for somebody with no hours at all on record).
   * People with hours waiting first, then by points and name. Someone on pledge rules in old carries nothing (computeDemerits).
   */
  function startRollovers(x) {
    var dir = x.directory, rows = [];
    startCarryUids(dir, x.changes, x.earlyAlum, x.settings).forEach(function (uid) {
      var r = computeDemerits(uid, x.factsOf(uid), x.settings, { pnm: pledgeRules(dir[uid], x.old), asOf: x.asOf, term: x.old });
      if (!(r.shortfallNext > 0)) return;
      var s = r.service, pd = r.pd.shortfallDemerits > 0 ? r.pd : null;
      rows.push({ uid: uid, name: dir[uid].name || '', points: r.shortfallNext, note: shortfallNote(r, x.old),
        hours: round2(s.approvedHours), waiting: s.shortfallDemerits > 0 ? round2(s.pendingHours) : 0, kinds: s.kinds, internal: s.internalHours, external: s.externalHours, events: s.eventsRequired > 0 ? s.distinctEvents : null,
        pd: pd && pd.approvedHours, pdWaiting: pd ? pd.pendingHours : 0, away: awaySpells((x.history || {})[uid], x.start, x.settings),
        approved: s.approvedHours > 0 || s.pendingHours > 0 ? null : approvedLately((x.history || {})[uid], x.asOf) });
    });
    function late(r) { return r.waiting > 0 || r.pdWaiting > 0 ? 0 : 1; }
    return rows.sort(function (a, b) { return late(a) - late(b) || b.points - a.points || a.name.localeCompare(b.name); });
  }

  /**
   * The people the preview names besides those who carry demerits, by name: { zero: uids of the brothers on pledge rules in
   * the closing term old (they start at 0), pledges: uids still pledges after Start, alumni: [{ uid, positions (keys),
   * admin }] who become Alumni at Start and keep a position, or admin given by hand (users: null when it cannot be read),
   * away: uids still Co-op or Abroad after Start who sent no update (updates: updates/{new term}, null when it cannot be
   * read), so nobody knows whether they are back }.
   */
  function startPeople(directory, changes, users, old, updates) {
    var dir = isObj(directory) ? directory : {}, to = {};
    (changes || []).forEach(function (c) { to[c.uid] = c.to; });
    function pick(test) { return byDirectoryName(dir, Object.keys(dir).filter(function (uid) { return isObj(dir[uid]) && test(dir[uid], uid); })); }
    var alumni = pick(function (d, uid) { return to[uid] === 'alumnus'; }).map(function (uid) {
      var held = dir[uid].positions || {}, u = isObj(users) && isObj(users[uid]) ? users[uid] : {};
      return { uid: uid, positions: Object.keys(held).filter(function (p) { return held[p]; }),
        admin: roleFor(u, { status: 'alumnus', positions: held }).role === 'admin' };   // a Regent loses it with the status, one made by hand keeps it
    });
    return {
      zero: pick(function (d) { return pledgeRules(d, old) && d.status !== 'pnm' && MEMBER_GROUP_OF[d.status || 'active'] !== 'alumni'; }),
      pledges: pick(function (d, uid) { return (to[uid] || d.status) === 'pnm'; }),
      away: isObj(updates) ? pick(function (d, uid) { return MEMBER_GROUP_OF[to[uid] || d.status] === 'coop' && !hasUpdate(updates[uid]); }) : [],
      alumni: alumni.filter(function (a) { return a.positions.length || a.admin; })
    };
  }

  /**
   * The one rule for "an approved Early Alumnus in this term, so he pays the Early Alumnus fee and never brother dues",
   * used by the Treasurer's Charge dues, and by Start for the roll-overs (startCarryUids): his decision
   * (earlyAlum/{term}/{uid}, when it can be read; null otherwise) is 'approved', or his ledgerSummary for the term (null
   * when not given) holds an unreversed Early Alumnus fee (an approval charges it; a denial reverses it). The ledger
   * alone serves a finance holder who cannot read the decisions.
   */
  function earlyAlumApproved(eaRec, summary) {
    if (isObj(eaRec) && eaRec.decision === 'approved') return true;
    return !!summary && (summary.charges || []).some(function (c) { return c && c.item === EARLY_ALUM_ITEM; });
  }

  /**
   * The uids that are admin (role 'admin') once next ({ uid: the users record a write stores, as PortalOps.userWrites
   * builds it: role recomputed, so a Regent made Alumni is no longer admin }) replaces those records in users (users/
   * as stored now), sorted. Start refuses to leave the portal with none.
   */
  function adminsAfter(users, next) {
    var all = {};
    [users, next].forEach(function (m) { Object.keys(isObj(m) ? m : {}).forEach(function (uid) { all[uid] = m[uid]; }); });
    return Object.keys(all).filter(function (uid) { return isObj(all[uid]) && all[uid].role === 'admin'; }).sort();
  }

  /** Why a save of these records (next, as in adminsAfter; null for a deleted account) is refused, or null when an admin is left: with none, nobody could approve sign-ups or give positions again. */
  function lastAdminRefusal(users, next) {
    return adminsAfter(users, next).length ? null : 'That would leave the portal without an admin, so nothing was changed. Make another person an admin first.';
  }

  /**
   * A status change that needs a look before it is applied: his own update makes him Alumni (to 'alumnus', why
   * 'update') while memberProfiles/{uid}.gradTerm says he graduates in newTerm or later. Leaving before graduation is
   * an Early Alumnus vote with its fee, so the pages show the clash. Returns that graduation term, else null (no
   * profile or no graduation term on it: nothing to compare).
   */
  function alumniBeforeGrad(change, profile, newTerm) {
    if (!isObj(change) || change.to !== 'alumnus' || change.why !== 'update') return null;
    var grad = isObj(profile) ? profile.gradTerm : null;
    if (!TERM_RE.test(String(grad)) || !TERM_RE.test(String(newTerm))) return null;
    return termOrder(grad, newTerm) >= 0 ? grad : null;
  }

  /**
   * Everything one Early Alumnus decision writes, as { path: value } for ONE multi-path update (all or nothing):
   *   earlyAlum/{term}/{uid}             { decision, meetingDate, decidedBy (me.uid), decidedByName, decidedAt (now),
   *                                        requestedAt (when known), feeChargeKey (approved with a fee),
   *                                        duesReversalKey (approved and his unpaid dues reversed) }
   *   ledger/{term}/{uid}/{reversalKey}  approved: the reversal of his unpaid brother dues of THIS term (earlyAlumEntries);
   *                                      an admin changing an approval to a denial: the reversal of the unpaid fee
   *   ledger/{term}/{uid}/{chargeKey}    approved: the Early Alumnus fee (none for a $0 fee)
   * Every ledger entry carries createdBy (me.uid), createdByName and createdAt (now). His status is not here: the page
   * adds it through PortalOps.saveUser in the same update when the term has started and an admin decides.
   * input: { term, uid, decision 'approved'|'denied', meetingDate, today (local YYYY-MM-DD, the decision day), now
   *   (ISO time), me { uid, name }, ledger (ledger/{term}/{uid}, read strictly), settings (the term's), requestedAt (his
   *   update's submittedAt), reversalKey (a fresh ledger key), prior (earlyAlum/{term}/{uid} as stored, or null) }.
   * Returns { writes, fee (the fee entry or null), duesReversal, dues ({ key, amount, paid, waived, lateFee, owed } of
   * his chapter dues of this term, dues_{term}, or null), duesKept (his dues stay charged: the page shows the
   * Treasurer what to do), otherDues (earlyAlumEntries': fees named "... dues" that stay), feeReversal,
   * duesStayReversed (a denial after an approval: his dues_{term} charge is reversed in the ledger and stays so),
   * noDuesCharge (a denial after an approval: he has no dues_{term} charge at all, reversed or not, as when he was
   * approved before the dues were charged: Charge dues leaves out an approved Early Alumnus) }.
   * Throws, so nothing is written, on a bad input, a meeting date after today, approving him twice, earlyAlumEntries'
   * refusals, or a fee to undo that has a payment or carry on it.
   */
  function earlyAlumDecision(input) {
    input = input || {};
    var term = input.term, uid = input.uid, me = input.me || {}, today = input.today, now = input.now, prior = isObj(input.prior) ? input.prior : null;
    function keyOk(k) { return typeof k === 'string' && k !== '' && !/[.#$\[\]\/]/.test(k); }
    if (input.decision !== 'approved' && input.decision !== 'denied') throw new Error('The decision must be approved or denied.');
    if (!TERM_RE.test(String(term))) throw new Error('Early Alumnus entries need the term code, like S27.');
    if (!keyOk(uid)) throw new Error('That brother was not found.');
    if (!keyOk(me.uid)) throw new Error('Sign in again to record the decision.');
    if (!isDay(today)) throw new Error('Early Alumnus entries need the decision day as YYYY-MM-DD.');
    if (typeof now !== 'string' || !now) throw new Error('Early Alumnus entries need the time (now).');
    if (!isDay(input.meetingDate)) throw new Error('Enter the meeting date.');
    if (input.meetingDate > today) throw new Error('The meeting date cannot be after today.');
    if (input.decision === 'approved' && prior && prior.decision === 'approved') throw new Error('This request is already approved.');
    var ledger = isObj(input.ledger) ? input.ledger : {};
    var who = me.name ? String(me.name).slice(0, 200) : '';
    function stamped(entry) {
      var e = clone(entry);
      e.createdBy = me.uid; e.createdByName = who; e.createdAt = now;
      return e;
    }
    function revKey() {
      if (!keyOk(input.reversalKey)) throw new Error('The ledger key for the reversal is missing.');
      return input.reversalKey;
    }
    var base = 'ledger/' + term + '/' + uid + '/';
    var record = { decision: input.decision, meetingDate: input.meetingDate, decidedBy: me.uid, decidedByName: who, decidedAt: now };
    if (typeof input.requestedAt === 'string' && input.requestedAt && input.requestedAt.length <= 200) record.requestedAt = input.requestedAt;
    var writes = {}, out = { writes: writes, fee: null, duesReversal: null, dues: null, duesKept: false, otherDues: [], feeReversal: null, duesStayReversed: false, noDuesCharge: false };
    writes['earlyAlum/' + term + '/' + uid] = record;

    if (input.decision === 'approved') {
      var E = earlyAlumEntries(ledger, input.settings, { term: term, date: today, meetingDate: input.meetingDate });
      var dc = termDuesCharge(ledgerSummary(ledger, input.settings, { asOf: today }), term);
      var cents = function (v) { return Math.round((Number(v) || 0) * 100) / 100; };
      if (dc) out.dues = { key: dc.key, amount: dc.amount, paid: cents(dc.paid), waived: cents(dc.waived), lateFee: cents(dc.lateFee), owed: dc.owed };
      out.otherDues = E.otherDues;
      if (E.charge) record.feeChargeKey = E.chargeKey;
      if (E.reversal) {
        var rk = revKey();
        record.duesReversalKey = rk;
        writes[base + rk] = stamped(E.reversal);
      }
      if (E.charge) writes[base + E.chargeKey] = stamped(E.charge);
      out.fee = E.charge; out.duesReversal = E.reversal; out.duesKept = E.duesKept;
      return out;
    }

    // A denial. After an approval (only an admin may change a recorded decision) the fee is undone in the same update.
    if (prior && prior.decision === 'approved') {
      var fees = ledgerSummary(ledger, input.settings, { asOf: today }).charges.filter(function (c) { return c.item === EARLY_ALUM_ITEM; });
      if (fees.length > 1) throw new Error('There is more than one Early Alumnus fee in ' + termName(term) + '. Fix it on the Treasurer page first, then change the decision.');
      if (fees.length) {
        if (!canReverseCharge(fees[0])) throw new Error('Something was paid or carried on the Early Alumnus fee. Fix it on the Treasurer page first, then change the decision.');
        out.feeReversal = { type: 'reversal', reverses: fees[0].key, date: today, note: 'Early Alumnus denied ' + fmtDate(input.meetingDate) };
        writes[base + revKey()] = stamped(out.feeReversal);
      }
      // Read from the ledger, not from the last record: an approval after a denial reverses nothing (the dues are
      // already reversed), so its record holds no duesReversalKey, yet the dues stay reversed.
      out.duesStayReversed = keyReversed(ledger, 'dues_' + term);
      // Approved before the dues were charged: Charge dues leaves him out (earlyAlumApproved), so he may have none at all.
      out.noDuesCharge = !out.duesStayReversed && !termDuesCharge(ledgerSummary(ledger, input.settings, { asOf: today }), term);
    }
    return out;
  }

  /** A value for a spreadsheet cell: text starting with = + - @, a tab or a return gets a leading apostrophe, so a spreadsheet never runs it as a formula. Numbers and booleans pass; null and undefined are ''. */
  function sheetCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v !== 'string') return v;
    return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  }

  // Last names, to check that two names can be the same man's (the Family Tree card).
  var NAME_SUFFIXES = { jr: true, sr: true, ii: true, iii: true, iv: true };
  /** A name's words: lower case, accents and apostrophes dropped ("José O'Brien-Lee Jr." -> jose, obrien, lee, jr). */
  function personWords(v) {
    var s = typeof v === 'string' ? v : '';
    if (typeof s.normalize === 'function') s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toLowerCase().replace(/['\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  }
  /** The last name in a name's words: the last word (Jr., Sr., II, III, IV skipped) of two or more, two letters at least; else ''. */
  function lastWord(words) {
    var w = words.slice();
    while (w.length > 1 && NAME_SUFFIXES[w[w.length - 1]]) w.pop();
    var last = w.length > 1 ? w[w.length - 1] : '';
    return last.length > 1 ? last : '';
  }
  /**
   * Whether an account's name and another name (or any of a list: a tree member's name and full name) can be the same
   * man: they share a last name. The account's last name is one of the other name's words after the first, or the
   * other's last name is one of the account name's words after the first. "Sam Rivera" agrees with "Samuel J. Rivera"
   * and "Sam Rivera Garcia"; "Sam Parker" does not agree with "Parker Pledge", and a first name alone agrees with nobody.
   */
  function namesAgree(accountName, names) {
    var acc = personWords(accountName), accLast = lastWord(acc), later = [], lasts = [];
    (Array.isArray(names) ? names : [names]).forEach(function (n) { var w = personWords(n); later = later.concat(w.slice(1)); lasts.push(lastWord(w)); });
    if (accLast && later.indexOf(accLast) !== -1) return true;
    return lasts.some(function (w) { return w && acc.indexOf(w, 1) !== -1; });
  }

  // ── Pledges ──

  /**
   * The service entries that count for a pledge's initiation, as one map for pledgeReadiness. Start can come between the hours
   * and the initiation: besides this semester's entries (now) those of the semester before (last) count, from the day he began
   * pledging. What he did after he was marked as initiated does not. pledge: pledges/{uid}. Give pledgeReadiness opts.term, the semester
   * that is running.
   */
  function pledgeEntries(pledge, last, now) {
    var out = {}, from = (pledge || {}).startDate, until = (pledge || {}).initiatedAt;
    function take(map, name, since) {
      Object.keys(map || {}).forEach(function (k) {
        var date = String((map[k] || {}).date || '');
        if ((!since || (from && date >= from)) && !(until && date > until)) out[name + '_' + k] = map[k];
      });
    }
    take(last, 'last', true); take(now, 'now', false);
    return out;
  }

  function pledgeReadiness(pledge, serviceEntries, settings, opts) {
    var p = withDefaults(settings).policy.pledge;
    var asOf = toDate((opts || {}).asOf) || new Date();
    var began = pledge && toDate(pledge.startDate) ? ymd(pledge.startDate) : '', term = (opts || {}).term;
    // The semester he began in decides how many hours, and whether internal hours and events are asked for, not the one that is running: a class is looked at, and finished, after Start too.
    if (began && began < termStartDay(term)) term = (Number(began.slice(5, 7)) < 8 ? 'S' : 'F') + began.slice(2, 4);
    var svc = serviceSummary(serviceEntries, settings, { pnm: true, term: term });
    var weeks = pledge && pledge.startDate ? Math.floor(daysBetween(pledge.startDate, asOf) / 7) : 0;
    var checks = [
      { key: 'hours',  label: svc.hoursRequired + ' service hours',  ok: svc.approvedHours >= svc.hoursRequired, value: svc.approvedHours + '/' + svc.hoursRequired },
      { key: 'internal', label: svc.internalRequired + ' internal service hours', ok: svc.internalShort === 0, value: svc.internalHours + '/' + svc.internalRequired },
      { key: 'events', label: svc.eventsRequired + ' different service events', ok: svc.eventsShort === 0, value: svc.distinctEvents + '/' + svc.eventsRequired },
      { key: 'weeks',  label: p.minWeeks + ' weeks pledging',        ok: weeks >= p.minWeeks, value: weeks + '/' + p.minWeeks }
    ];
    checks = checks.filter(function (c) { return c.key === 'events' ? svc.eventsRequired > 0 : c.key === 'internal' ? svc.internalRequired > 0 : true; });
    if (p.nationalExam) checks.push({ key: 'nationalExam', label: 'National exam', ok: !!(pledge && pledge.nationalExam && pledge.nationalExam.passed), value: '' });
    if (p.chapterExam)  checks.push({ key: 'chapterExam',  label: 'Chapter exam',  ok: !!(pledge && pledge.chapterExam && pledge.chapterExam.passed), value: '' });
    return { checks: checks, ready: checks.every(function (c) { return c.ok; }), weeks: weeks, service: svc };
  }

  // ── Quorum ──

  function quorum(activeCount, kind, settings) {
    var q = withDefaults(settings).policy.quorum;
    var frac = kind === 'membership' ? q.membership : q.business;
    if (Math.abs(frac - 2 / 3) < 0.0005) frac = 2 / 3;   // stored as 0.6667, which would ask for 61 of 90
    return Math.ceil(activeCount * frac - 1e-9);
  }

  // ── Sign-up request ──

  var SIGNUP_KINDS = {
    active: { label: 'Active brother', rollRequired: true },
    pnm: { label: 'Pledge (PNM)', rollRequired: false },
    alumnus: { label: 'Alumnus', rollRequired: true }
  };

  /** The category a pending sign-up asked for. Old records and junk mean 'active'. */
  function signupRequest(record) {
    var v = record && record.requestedStatus;
    var key = (typeof v === 'string' && Object.prototype.hasOwnProperty.call(SIGNUP_KINDS, v)) ? v : 'active';
    return { status: key, label: SIGNUP_KINDS[key].label, rollRequired: SIGNUP_KINDS[key].rollRequired };
  }

  /**
   * The perms map Save positions writes for one position. rawPerms is what is STORED (not defaults-merged),
   * checked says which boxes are ticked, locked which boxes this officer may not change (only an admin grants
   * those). A free box writes its tick, false included (or a default true comes back). A locked box writes its
   * stored value, and nothing when none is stored, so a non-admin save never differs from the database there.
   */
  function positionPermsToSave(rawPerms, checked, locked) {
    var raw = rawPerms || {}, out = {};
    Object.keys(checked || {}).forEach(function (p) {
      if (locked && locked[p]) { if (typeof raw[p] === 'boolean') out[p] = raw[p]; }
      else out[p] = !!checked[p];
    });
    return out;
  }

  global.OpsCore = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    PERMS: PERMS,
    PERM_LABELS: PERM_LABELS,
    ADMIN_ONLY_PERMS: ADMIN_ONLY_PERMS,
    POSITION_GROUPS: POSITION_GROUPS,
    positionGroup: positionGroup,
    positionsByGroup: positionsByGroup,
    positionsWithPages: positionsWithPages,
    pendingCount: pendingCount,
    positionPermsToSave: positionPermsToSave,
    DEFAULTS: DEFAULTS,
    withDefaults: withDefaults,
    values: values,
    sortByOrder: sortByOrder,
    nameKey: nameKey,
    termName: termName,
    rollKey: rollKey,
    groupMembers: groupMembers,
    money: money,
    cap: cap,
    shortDate: shortDate,
    termLabel: termLabel,
    statusLabel: statusLabel,
    TERM_RE: TERM_RE,
    paysDues: paysDues,
    esc: esc,
    toDate: toDate,
    ymd: ymd,
    isClosedTerm: isClosedTerm,
    closeDay: closeDay,
    pnmInTerm: pnmInTerm,
    fmtDate: fmtDate,
    daysBetween: daysBetween,
    permsFor: permsFor,
    legacyRole: legacyRole,
    ADMIN_POSITIONS: ADMIN_POSITIONS,
    adminByPosition: adminByPosition,
    roleFor: roleFor,
    pendingBase: pendingBase,
    rosterNameKey: rosterNameKey,
    rosterReads: rosterReads,
    rosterUpdates: rosterUpdates,
    isActiveStatus: isActiveStatus,
    isChargedStatus: isChargedStatus,
    pledgeRules: pledgeRules,
    pledgedInAfter: pledgedInAfter, pledgedLastTerm: pledgedLastTerm, pledgedLastTermBack: pledgedLastTermBack,
    upgradeUser: upgradeUser,
    computeDemerits: computeDemerits,
    demeritTimeline: demeritTimeline,
    freeAbsences: freeAbsences,
    excusedMap: excusedMap,
    eventStart: eventStart,
    excuseTiming: excuseTiming,
    weeklyDates: weeklyDates, dayList: dayList,
    weekOf: weekOf,
    computeStanding: computeStanding,
    buyoutFor: buyoutFor,
    serviceSummary: serviceSummary, serviceKind: serviceKind, serviceLeftText: serviceLeftText, serviceKindsText: serviceKindsText, serviceKindsAsked: serviceKindsAsked, serviceProgress: serviceProgress, goalRows: goalRows, goalsHtml: goalsHtml, approvalPreview: approvalPreview, approvalHtml: approvalHtml,
    serviceBoard: serviceBoard, pdBoard: pdBoard, boardText: boardText, places: places, pledgeHoursElsewhere: pledgeHoursElsewhere, fromTermOn: fromTermOn, boardList: boardList, BOARD_TOP: BOARD_TOP, round2: round2,
    owesHours: owesHours,
    pdApplies: pdApplies, owesPd: owesPd,
    pdSummary: pdSummary,
    pdKindList: pdKindList,
    pdHoursProblem: pdHoursProblem,
    shortfallNote: shortfallNote,
    lateFeeFor: lateFeeFor,
    firstLateDay: firstLateDay,
    ledgerSummary: ledgerSummary,
    termOrder: termOrder,
    prevTerm: prevTerm, pledgeEntries: pledgeEntries,
    nextTerm: nextTerm,
    termStartDay: termStartDay, termDateDefaults: termDateDefaults, termDatesProblem: termDatesProblem,
    finalizeState: finalizeState, finalizeDue: finalizeDue, hoursClosedText: hoursClosedText,
    termDue: termDue,
    updateCounts: updateCounts,
    termSettings: termSettings,
    hasTermRecords: hasTermRecords,
    serviceDateProblem: serviceDateProblem,
    MAX_SERVICE_HOURS: MAX_SERVICE_HOURS,
    serviceHoursProblem: serviceHoursProblem,
    siteTerms: siteTerms,
    siteNumbers: siteNumbers,
    siteNumbersFresh: siteNumbersFresh,
    canReverseCharge: canReverseCharge,
    keyReversed: keyReversed,
    openItems: openItems,
    duesCharge: duesCharge,
    termDuesCharge: termDuesCharge,
    carryEntries: carryEntries,
    closingWrites: closingWrites,
    startConflict: startConflict,
    gradTermFromText: gradTermFromText,
    gradText: gradText,
    httpsUrl: httpsUrl,
    linkedinUrl: linkedinUrl,
    resumeBankRows: resumeBankRows,
    mustSendUpdate: mustSendUpdate,
    openUpdateTerm: openUpdateTerm,
    windowState: windowState,
    accountDeleteWrites: accountDeleteWrites,
    isUpdateExempt: isUpdateExempt,
    portalPath: portalPath,
    updateReturnPath: updateReturnPath,
    nextStatus: nextStatus,
    statusChanges: statusChanges,
    brotherListDiff: brotherListDiff, sameListCell: sameListCell,
    listText: listText,
    formulaLike: formulaLike,
    listNameMatches: listNameMatches,
    earlyAlumEntries: earlyAlumEntries,
    duesStatusFlag: duesStatusFlag,
    updateNotSent: updateNotSent,
    earlyAlumRequests: earlyAlumRequests,
    statusesToApply: statusesToApply,
    startStatusChanges: startStatusChanges,
    startCarryUids: startCarryUids, startRollovers: startRollovers, startPeople: startPeople, awaySpells: awaySpells,
    earlyAlumApproved: earlyAlumApproved,
    adminsAfter: adminsAfter, lastAdminRefusal: lastAdminRefusal,
    alumniBeforeGrad: alumniBeforeGrad,
    earlyAlumDecision: earlyAlumDecision,
    sheetCell: sheetCell,
    namesAgree: namesAgree,
    pledgeReadiness: pledgeReadiness,
    quorum: quorum,
    signupRequest: signupRequest
  };
})(typeof window !== 'undefined' ? window : this);
