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
  var PERMS = ['finance', 'attendance', 'standards', 'service', 'pledges', 'settings', 'tree', 'members', 'admin'];   // tree: edit the family tree; members: member records (brother updates)
  /** Names the positions editor shows where the key alone is unclear. */
  var PERM_LABELS = { members: 'Member records' };
  /** Capabilities only an admin may grant (the database rules guard the same four; Chapter Settings locks their boxes). */
  var ADMIN_ONLY_PERMS = ['settings', 'standards', 'tree', 'members'];

  /**
   * Default settings, seeded from the Fall 2026 bylaws, the Standards Board
   * procedures and the F26 Tracker's Config tab. Everything here is editable
   * on the Settings page; these only apply when a node is missing.
   */
  var DEFAULTS = {
    positions: {
      // Every exec position holds every capability (owner's decision, December 2026); chairs get theirs from Chapter Settings.
      regent:                  { label: 'Regent',                  group: 'officer', order: 1,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      vice_regent:             { label: 'Vice-Regent',             group: 'officer', order: 2,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      scribe:                  { label: 'Scribe',                  group: 'officer', order: 3,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      treasurer:               { label: 'Treasurer',               group: 'officer', order: 4,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      corresponding_secretary: { label: 'Corresponding Secretary', group: 'officer', order: 5,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      marshal:                 { label: 'Marshal',                 group: 'officer', order: 6,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      standards_chair:         { label: 'Standards Chair',         group: 'officer', order: 7,  perms: { finance: true, attendance: true, standards: true, service: true, pledges: true, settings: true, tree: true, members: true } },
      standards_rep:           { label: 'Standards Class Rep',     group: 'board',   order: 8,  perms: {} },
      academic_chair:          { label: 'Academic Chair',          group: 'chair',   order: 20, perms: {} },
      brotherhood_chair:       { label: 'Brotherhood Chair',       group: 'chair',   order: 21, perms: {} },
      community_service_chair: { label: 'Community Service Chair', group: 'chair',   order: 22, perms: { service: true } },
      dei_chair:               { label: 'DEI Chair',               group: 'chair',   order: 23, perms: {} },
      fundraising_chair:       { label: 'Fundraising Chair',       group: 'chair',   order: 24, perms: {} },
      intramural_chair:        { label: 'Intramural Chair',        group: 'chair',   order: 25, perms: {} },
      outreach_chair:          { label: 'Outreach Chair',          group: 'chair',   order: 26, perms: {} },
      philanthropy_chair:      { label: 'Philanthropy Chair',      group: 'chair',   order: 27, perms: {} },
      professional_development_chair: { label: 'Professional Development Chair', group: 'chair', order: 28, perms: {} },
      public_relations_chair:  { label: 'Public Relations Chair',  group: 'chair',   order: 29, perms: {} },
      recruitment_chair:       { label: 'Recruitment Chair',       group: 'chair',   order: 30, perms: {} },
      social_chair:            { label: 'Social Chair',            group: 'chair',   order: 31, perms: {} },
      tailgate_chair:          { label: 'Tailgate Chair',          group: 'chair',   order: 32, perms: {} },
      technology_chair:        { label: 'Technology Chair',        group: 'chair',   order: 33, perms: { settings: true } },
      alumni_chair:            { label: 'Alumni Chair',            group: 'chair',   order: 34, perms: {} },
      family_chair:            { label: 'Family Weekend Chair',    group: 'chair',   order: 35, perms: {} }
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
      voting:       { label: 'Voting Chapter',    order: 2, unexcused: 5, excused: 0, freePerTerm: 0, source: 'Standards procedures: chapter session where candidates are voted on' },
      rush:         { label: 'Rush Event',        order: 3, unexcused: 2, excused: 0, freePerTerm: 0, source: 'Standards procedures: attendance required at every Recruitment event' },
      initiation:   { label: 'Initiation',        order: 4, unexcused: 7, excused: 2, freePerTerm: 0, source: 'Standards procedures: excused still costs 2' },
      philanthropy: { label: 'Philanthropy Event',order: 5, unexcused: 7, excused: 2, freePerTerm: 0, source: 'Standards procedures: excused still costs 2' },
      committee:    { label: 'Committee Meeting', order: 6, unexcused: 1, excused: 0, freePerTerm: 0, source: 'Standards procedures' },
      pledge:       { label: 'Pledge Meeting',    order: 7, unexcused: 0, excused: 0, freePerTerm: 0, source: 'PNM meetings; tracked by the Marshal' },
      other:        { label: 'Other',             order: 8, unexcused: 0, excused: 0, freePerTerm: 0, source: 'Optional events. Credit attendance with an adjustment.' },
      lockin:       { label: 'Lock In',           order: 9, unexcused: 0, excused: 0, freePerTerm: 0, attended: -2, source: 'Chapter decision (December 2026): attending a lock-in takes 2 demerits off' }
    },
    policy: {
      warningThreshold: 7,
      badStandingThreshold: 10,
      service: { hoursRequired: 12, eventsRequired: 3, perHourShort: 1, perEventShort: 2, pnmHours: 8, pnmEvents: 3, extraHourErases: 1 },
      buyout:  { base: 50, baseDemerits: 10, step: 25, stepDemerits: 5, cap: 125 },
      dues:    { amount: 250, pnmAmount: 295, earlyAlumAmount: 90, graceDays: 1, lateLadder: [5, 5], lateAfterLadder: 10, demeritsIfLate: 0 },
      attendance: { excuseHoursBefore: 24, sicknessNeedsNote: true, defaultEventTime: '19:00' },
      quorum:  { business: 0.5, membership: 0.6667 },
      pledge:  { minWeeks: 8, initiationPct: 90, initiationMinActiveFraction: 0.6667, bidPct: 75, depledgePct: 50, flagStdDevs: 2, nationalExam: true, chapterExam: true, pinningFee: 30, initiationFee: 90 },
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
   * (entry.pledgedIn === term). Under them a brother owes the pledge service requirement (policy.service.pnmHours,
   * pnmEvents), pays no brother dues and rolls no service shortfall into the next term. They decide requirements,
   * dues and roll-over only: voting, links, roster membership and the Marshal's pledge list still go by status.
   * entry: a directory entry or profile ({ status, pledgedIn }); term: a term id like 'F26'.
   */
  function pledgeRules(entry, term) {
    if (!entry) return false;
    return entry.status === 'pnm' || (!!entry.pledgedIn && entry.pledgedIn === term);
  }

  /** Pays brother dues in a term: a status charged dues, and not on pledge rules (a new brother is not charged in the term he pledged). */
  function paysDues(entry, term, settings) {
    return !!entry && isChargedStatus(entry.status, settings) && !pledgeRules(entry, term);
  }

  /**
   * The pledgedIn to store when an admin saves a user (PortalOps.saveUser): a term code, or null for none. Throws to
   * refuse the save. cur: the stored users/{uid} record; patch: the admin's patch; current: the current term id.
   *  - The patch sets it: null or '' clears it; the stored value sent back unchanged is kept; otherwise only the current
   *    term is taken. A closed term saved its pledges in terms/{t}/pnm when it closed (closingWrites), so a value for
   *    it would change nothing, and a later term has not started. A value that is not a term code is refused.
   *  - A pending sign-up keeps none: the rules let a pending user write his own record, so a value there is his own.
   *  - A pledge made active (pnm -> active) gets the current term.
   *  - Otherwise the stored value, dropped when it is not a term code (so it never blocks an approval or a rename).
   */
  function pledgedInAfter(cur, patch, current) {
    cur = cur || {}; patch = patch || {};
    if (Object.prototype.hasOwnProperty.call(patch, 'pledgedIn')) {
      var v = patch.pledgedIn;
      if (v === null || v === undefined || v === '') return null;
      if (!TERM_RE.test(String(v))) throw new Error('Pledged in must be a term code like F26.');
      if (v === cur.pledgedIn || v === current) return v;
      throw new Error('Pledged in can only be the current term, ' + current + ': a closed term already saved its list of pledges.');
    }
    if (cur.status === 'pending' || (!cur.status && cur.role === 'pending')) return null;
    if (cur.status === 'pnm' && (patch.status || cur.status) === 'active') return current;
    return cur.pledgedIn && TERM_RE.test(String(cur.pledgedIn)) ? cur.pledgedIn : null;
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
   *           rollover (this uid's, {points}), ledger (this uid's), service (this uid's), standingOverride }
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

    var svc = serviceSummary(facts.service, s, { pnm: opts.pnm });
    var serviceCredit = -(svc.extraHours * (s.policy.service.extraHourErases || 0));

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
      serviceShortfallNext: svc.shortfallDemerits
    };
  }

  /**
   * The same numbers as computeDemerits, as dated lines a brother can read:
   * what was carried in, every absence (including the free ones and what an
   * excused absence still cost), every adjustment, late-fee demerits and the
   * extra-service credit, with a running total. Sum of points === computeDemerits().total.
   */
  function demeritTimeline(uid, facts, settings, opts) {
    var s = withDefaults(settings);
    opts = opts || {};
    var asOf = toDate(opts.asOf) || new Date();
    var termLabels = opts.termLabels || {};
    var lines = [];
    var ro = facts.rollover ? (Number(facts.rollover.points) || 0) : 0;
    if (ro || facts.rollover) lines.push({ date: null, order: 0, kind: 'rollover', label: 'Carried in from ' + ((facts.rollover && facts.rollover.from) || 'last term'), detail: (facts.rollover && facts.rollover.note) || '', points: ro });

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
        if (Number(def.attended)) lines.push({ date: ev.date || null, order: 1, kind: 'credit', eventId: eid, label: 'Attended: ' + ev.title, detail: def.label, points: Number(def.attended) });
        return;
      }
      if (excused[eid]) {
        lines.push({ date: ev.date || null, order: 1, kind: 'excused', eventId: eid, label: 'Excused absence: ' + ev.title, detail: def.excused ? 'An excused ' + def.label.toLowerCase() + ' still costs ' + def.excused : def.label, points: def.excused || 0 });
        return;
      }
      if (!def.unexcused && !def.excused && Number(def.attended)) {   // credit-only type (Lock In): missing it is not a penalty
        lines.push({ date: ev.date || null, order: 1, kind: 'free', eventId: eid, label: 'Missed: ' + ev.title, detail: 'No penalty for missing a ' + def.label.toLowerCase(), points: 0 });
        return;
      }
      var free = def.freePerTerm || 0;
      var used = freeUsed[type] || 0;
      if (used < free) {
        freeUsed[type] = used + 1;
        lines.push({ date: ev.date || null, order: 1, kind: 'free', eventId: eid, label: 'Absent: ' + ev.title, detail: 'Free absence ' + (used + 1) + ' of ' + free, points: 0 });
      } else if (def.unexcused) {   // an absence that costs nothing (a type with no penalty) is not a line
        lines.push({ date: ev.date || null, order: 1, kind: 'absence', eventId: eid, label: 'Absent: ' + ev.title, detail: 'Unexcused ' + def.label.toLowerCase(), points: def.unexcused || 0 });
      }
    });

    values(facts.adjustments).forEach(function (a) {
      var pts = Number(a.points) || 0;
      lines.push({ date: a.date || (a.createdAt ? ymd(a.createdAt) : null), order: 2, kind: pts < 0 ? 'credit' : 'adjustment', label: a.reason || (pts < 0 ? 'Credit' : 'Demerits'), detail: 'Standards' + (a.enteredBy || a.createdByName ? ' · ' + (a.enteredBy || a.createdByName) : ''), points: pts });
    });

    var led = ledgerSummary(facts.ledger, s, { asOf: asOf });
    led.charges.forEach(function (c) {
      if (c.amount - c.paid - c.waived <= 0.005 || c.waived || !c.demeritsIfLate || c.onPlan || c.planHeld) return;
      if (c.dueDate && daysBetween(c.dueDate, asOf) > (s.policy.dues.graceDays || 0)) {
        lines.push({ date: c.dueDate, order: 3, kind: 'payment', label: 'Unpaid past due: ' + c.item, detail: c.status === 'carried' ? 'Balance carried to ' + ((c.carriedTo && termLabels[c.carriedTo]) || c.carriedTo || 'the next term') + '; these points stay on this term.' : 'Removed once it is paid', points: c.demeritsIfLate });
      }
    });

    var svc = serviceSummary(facts.service, s, { pnm: opts.pnm });
    var credit = -(svc.extraHours * (s.policy.service.extraHourErases || 0));
    if (credit) lines.push({ date: ymd(asOf), order: 4, kind: 'credit', label: 'Extra service hours', detail: svc.extraHours + ' h past the ' + svc.hoursRequired + ' required', points: credit });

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
   * (pnmHours, pnmEvents), and no shortfall demerits, because pledge rules roll nothing into the next term.
   */
  function serviceSummary(entries, settings, opts) {
    var p = withDefaults(settings).policy.service;
    opts = opts || {};
    var hoursRequired = opts.pnm ? p.pnmHours : p.hoursRequired;
    var eventsRequired = opts.pnm ? p.pnmEvents : p.eventsRequired;
    var approved = 0, pending = 0, events = {};
    var list = values(entries);
    list.forEach(function (e) {
      var h = Number(e.hours) || 0;
      if (e.status === 'approved') {
        approved += h;
        // The Service Chair ticks "counts as a service event" when approving. Two
        // entries for the same event on the same day count once.
        if (e.countsAsEvent) events[nameKey(e.eventName) + '|' + (e.date || '')] = true;
      }
      else if (e.status === 'pending') pending += h;
    });
    var distinctEvents = Object.keys(events).filter(Boolean).length;
    var hoursShort = Math.max(0, hoursRequired - approved);
    var eventsShort = Math.max(0, eventsRequired - distinctEvents);
    return {
      approvedHours: approved, pendingHours: pending, distinctEvents: distinctEvents,
      hoursRequired: hoursRequired, eventsRequired: eventsRequired,
      hoursShort: hoursShort, eventsShort: eventsShort,
      extraHours: Math.max(0, approved - hoursRequired),
      met: hoursShort === 0 && eventsShort === 0,
      shortfallDemerits: opts.pnm ? 0 : hoursShort * p.perHourShort + eventsShort * p.perEventShort,
      entries: list
    };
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
      if (!charge.planDueDate || toDate(charge.planDueDate) >= stop) stop = toDate(charge.planAt);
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
      c.onPlan = !!c.planAt && !c.settled && !c.feeOnly && (!c.planDueDate || toDate(c.planDueDate) >= asOf);
      // The plan's protection ignores a carry: carrying a charge must not add the demerits the plan was holding off.
      c.planHeld = !!c.planAt && c.amount - c.paid - c.waived > 0.005 && (!c.planDueDate || toDate(c.planDueDate) >= asOf);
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
    return marked || any(facts.excuses) || any(facts.adjustments) || !!facts.rollover || any(facts.ledger) || any(facts.service);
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

  /** True when a charge's item reads as dues of this kind: 'brother' (dues, not PNM or late) or 'pnm'. */
  function isDuesItem(item, kind) {
    item = item || '';
    if (!/dues/i.test(item)) return false;
    return kind === 'pnm' ? /pnm/i.test(item) : !/pnm|late/i.test(item);
  }

  /**
   * The ONE rule for "has a dues charge": the brother's unreversed dues charge of this kind, from his ledgerSummary
   * (reversed charges are dropped from it). kind: 'brother' (dues, not PNM or late) or 'pnm'. The chapter's own charge
   * under its fixed key (dues_{term} or pnmdues_{term}, written by Semester Setup and Charge dues) comes first, so a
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

  /** What is still open in a term: who owes money, who holds a credit (paid more than owed; never carried), excuses and service entries waiting for a decision. */
  function openItems(all, settings, opts) {
    all = all || {};
    var unpaidPeople = 0, unpaidAmount = 0, creditPeople = 0, creditAmount = 0, pendingExcuses = 0, pendingService = 0;
    Object.keys(all.ledger || {}).forEach(function (uid) {
      var sum = ledgerSummary(all.ledger[uid], settings, opts);
      if (sum.balance > 0.005) { unpaidPeople++; unpaidAmount += sum.balance; }
      if (sum.overpaid > 0.005) { creditPeople++; creditAmount += sum.overpaid; }
    });
    Object.keys(all.excuseFlags || {}).forEach(function (eid) {
      var byUid = all.excuseFlags[eid] || {};
      Object.keys(byUid).forEach(function (uid) { if (/pending$/.test(String(byUid[uid]))) pendingExcuses++; });
    });
    Object.keys(all.service || {}).forEach(function (uid) {
      var byId = all.service[uid] || {};
      Object.keys(byId).forEach(function (id) { if (byId[id] && byId[id].status === 'pending') pendingService++; });
    });
    return { unpaidPeople: unpaidPeople, unpaidAmount: Math.round(unpaidAmount * 100) / 100, creditPeople: creditPeople, creditAmount: Math.round(creditAmount * 100) / 100, pendingExcuses: pendingExcuses, pendingService: pendingService };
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
      type: 'charge', item: opts.fromLabel + ' balance', amount: amount, dueDate: opts.dueDate || null, date: day,
      accruesLate: false, demeritsIfLate: 0, carriedFrom: opts.fromTerm
    } : null;
    return { amount: amount, carried: carried, charge: charge };
  }

  /**
   * Start's check against the LIVE database (a preview can be stale): input { id, old, terms, currentTerm }.
   * Returns an error message, or null when it is safe to close `old` and start `id`.
   */
  function startConflict(input) {
    var terms = input.terms || {}, id = input.id, old = input.old;
    if (terms[id] !== undefined && terms[id] !== null) return id + ' already exists. Pick the next semester\'s code.';
    if (input.currentTerm && input.currentTerm !== old) return 'The current term is now ' + input.currentTerm + '. Reload the page.';
    if (terms[old] && terms[old].status === 'closed') return old + ' is already closed. Reload the page.';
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
      var K = carryEntries(mine, input.settings, { asOf: today, date: today, fromTerm: old, fromLabel: input.fromLabel || old, toTerm: id, dueDate: input.dueDate || null });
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
   * history and semester updates stay (money and records are never deleted). {} for a uid that is not a safe key.
   */
  function accountDeleteWrites(uid) {
    if (typeof uid !== 'string' || uid === '' || /[.#$\[\]\/]/.test(uid)) return {};
    var out = {};
    ['users', 'directory', 'memberRecords', 'memberProfiles', 'memberPhotos'].forEach(function (n) { out[n + '/' + uid] = null; });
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
   * never be blocked) and the live-event pages, the Event timer and Attendance (the window opens right before the first
   * chapter: roll call and the timer must never be blocked either). auth.js keeps the same list (UPDATE_EXEMPT_PAGES)
   * so the voting pages never load this file: change both together; scripts/takeover-tests.js checks they agree on
   * every portal page.
   */
  var UPDATE_EXEMPT = { update: true, login: true, pending: true, voting: true, standards: true, regent: true, history: true, 'chapter-results': true, timer: true, attendance: true };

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
   * are plain text. The update page and the import refuse such a major, minor, phone or email, because those go to the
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
    if (sum.charges.some(function (c) { return c.item === EARLY_ALUM_ITEM; })) throw new Error('He already has an Early Alumnus fee in ' + term + '.');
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
   * The uids Start charges brother dues for newTerm, in directory order: his status in newTerm (the `to` of his entry in
   * changes, else his directory status) pays dues (paysDues: a status with chargedDues, not on pledge rules in newTerm),
   * and never a brother whose Early Alumnus request for newTerm is approved (earlyAlum/{newTerm}/{uid}.decision,
   * earlyAlumApproved), even when his status change was left out. changes: startStatusChanges; earlyAlum: by uid; any
   * may be null.
   */
  function startDuesPayers(directory, changes, earlyAlum, newTerm, settings) {
    var dir = isObj(directory) ? directory : {}, ea = isObj(earlyAlum) ? earlyAlum : {}, to = {};
    (changes || []).forEach(function (c) { if (isObj(c) && typeof c.uid === 'string' && typeof c.to === 'string') to[c.uid] = c.to; });
    return Object.keys(dir).filter(function (uid) {
      var d = dir[uid];
      if (!isObj(d) || earlyAlumApproved(ea[uid], null)) return false;
      return paysDues({ status: own(to, uid) ? to[uid] : d.status, pledgedIn: d.pledgedIn }, newTerm, settings);
    });
  }

  /**
   * The uids whose service shortfall Start may carry into the new term as a roll-over, in directory order: BOTH his
   * directory status (the closing term's, before Start) and his status in the new term (the `to` of his entry in
   * changes, else his directory status) count as active (isActiveStatus), and never a brother whose Early Alumnus
   * request for the new term is approved (earlyAlumApproved), even when his status change was left out. So a brother
   * Start makes Co-op, Abroad or Alumni carries none, as when his status was set by hand before Start (the new status,
   * which dues follow too), and one Start brings back from Co-op or Abroad carries none either (the closing status:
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

  /**
   * The one rule for "an approved Early Alumnus in this term, so he pays the Early Alumnus fee and never brother dues",
   * shared by Start (startDuesPayers) and the Treasurer's Charge dues: his decision (earlyAlum/{term}/{uid}, when it can
   * be read; null otherwise) is 'approved', or his ledgerSummary for the term (null when not given) holds an unreversed
   * Early Alumnus fee (an approval charges it; a denial reverses it). The ledger alone serves a finance holder who
   * cannot read the decisions.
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
   * approved before Start, which charges no dues to an approved Early Alumnus) }.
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
    if (input.decision === 'approved' && prior && prior.decision === 'approved') throw new Error('He is already approved.');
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
      if (fees.length > 1) throw new Error('He has more than one Early Alumnus fee in ' + term + '. Fix it on the Treasurer page first, then change the decision.');
      if (fees.length) {
        if (!canReverseCharge(fees[0])) throw new Error('Something was paid or carried on his Early Alumnus fee. Fix it on the Treasurer page first, then change the decision.');
        out.feeReversal = { type: 'reversal', reverses: fees[0].key, date: today, note: 'Early Alumnus denied ' + fmtDate(input.meetingDate) };
        writes[base + revKey()] = stamped(out.feeReversal);
      }
      // Read from the ledger, not from the last record: an approval after a denial reverses nothing (the dues are
      // already reversed), so its record holds no duesReversalKey, yet the dues stay reversed.
      out.duesStayReversed = keyReversed(ledger, 'dues_' + term);
      // Approved before the term started: Start charged him no dues (startDuesPayers), so he may have none at all.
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

  // ── Fall 2026 import (import-updates.html): the form's answers, downloaded as a .csv file, into memberRecords and
  // memberProfiles. Pure: the page reads the file and the database, shows the plan, and writes importWrites. ──

  /** The source the import stamps on what it writes. A record or profile with any other source is his own (never overwritten). */
  var IMPORT_SOURCE = 'form-F26-import';

  /**
   * The rows of a CSV text, each an array of cell strings: quoted cells (commas, doubled quotes and line breaks
   * inside), LF, CRLF or a lone CR between rows, a byte order mark dropped, no row for a last line break. A quote
   * opens a quoted cell only at the start of a cell (elsewhere it is a character). Never evaluates anything.
   * Throws when a quoted cell is never closed (a cut-off file), and when the text holds a replacement character
   * (U+FFFD: a file saved as Windows-1252, as Excel saves CSV, and read as UTF-8), so a bio is never stored with
   * characters that were lost.
   */
  function parseCsv(text) {
    var s = typeof text === 'string' ? text : '', rows = [], row = [], cell = '', quoted = false, start = true, i = 0, c;
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    if (!s) return rows;
    if (s.indexOf('\ufffd') !== -1) {
      throw new Error('Some characters in the file cannot be read: it was not saved as UTF-8. Download the sheet as a .csv file again (or save it as CSV UTF-8).');
    }
    while (i < s.length) {
      c = s.charAt(i);
      if (quoted) {
        if (c === '"' && s.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; }
        if (c === '"') quoted = false; else cell += c;
        i++; continue;
      }
      if (c === '"' && start) { quoted = true; start = false; i++; continue; }
      if (c === ',') { row.push(cell); cell = ''; start = true; i++; continue; }
      if (c === '\r' || c === '\n') {
        row.push(cell); rows.push(row); row = []; cell = ''; start = true;
        i += c === '\r' && s.charAt(i + 1) === '\n' ? 2 : 1;
        continue;
      }
      cell += c; start = false; i++;
    }
    if (quoted) throw new Error('The file ends inside a quoted cell. Download the sheet as a .csv file again.');
    if (cell !== '' || row.length || !start) { row.push(cell); rows.push(row); }
    return rows;
  }

  /**
   * The form's questions, most specific first: a header is the first of these it matches. Co-op or abroad, its
   * details, the Early Alumnus answer and the picture (columns L, M, N and T) are recognized only so that no other
   * field takes them: they are never imported.
   */
  var IMPORT_COLUMNS = [
    ['coopDetails', /^if yes to co-op/], ['coop', /co-op or abroad/], ['earlyAlum', /early alumnus/], ['picture', /picture/],
    ['bankOk', /okay to put your resume|resource bank/], ['resume', /resume/],
    ['timestamp', /^timestamp$/], ['name', /^name\b/], ['roll', /roll number/],
    ['major', /major/], ['minor', /minor/], ['gpa', /^gpa\b/], ['grad', /graduation/], ['phone', /phone/],
    ['personalEmail', /personal email/], ['schoolEmail', /school email/], ['birthday', /birthday/],
    ['linkedin', /linkedin/], ['bio', /^bio\b/], ['societies', /societies/]
  ];
  var IMPORT_REQUIRED = [['timestamp', 'Timestamp'], ['name', 'Name'], ['roll', 'Roll Number']];
  var IMPORT_LABELS = [['major', 'Major'], ['minor', 'Minor'], ['gpa', 'GPA'], ['grad', 'Graduation'], ['phone', 'Phone'],
    ['personalEmail', 'Personal email'], ['schoolEmail', 'School email'], ['birthday', 'Birthday'], ['linkedin', 'LinkedIn'],
    ['resume', 'Resume'], ['bankOk', 'Resume bank OK'], ['bio', 'Bio'], ['societies', 'Technical societies']];
  var IMPORT_SKIPPED = [['coop', 'co-op or abroad'], ['coopDetails', 'co-op details'], ['earlyAlum', 'Early Alumnus'], ['picture', 'picture']];
  function importLabel(field) {
    var all = IMPORT_REQUIRED.concat(IMPORT_LABELS, IMPORT_SKIPPED);
    for (var i = 0; i < all.length; i++) if (all[i][0] === field) return all[i][1];
    return field;
  }
  /** A column's letter as the sheet shows it: 0 -> A, 25 -> Z, 26 -> AA. */
  function columnLetter(i) {
    var out = '';
    for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + (i - 1) % 26) + out;
    return out;
  }

  /**
   * Which column holds which question: { map: { field: column index }, missing: [labels of fields not in the file],
   * problems: [...] }. Headers are trimmed, lower-cased and each run of spaces or line breaks made one space. A
   * problem (no Timestamp, Name or Roll Number column, or two columns for one question) means nothing can be imported.
   * A resume column without the resume bank question is listed as missing too (a resume is kept only with the OK).
   */
  function importHeaderMap(header) {
    var cells = Array.isArray(header) ? header : [], map = {}, twice = {}, problems = [];
    cells.forEach(function (h, i) {
      var t = String(h == null ? '' : h).replace(/\s+/g, ' ').trim().toLowerCase();
      for (var k = 0; k < IMPORT_COLUMNS.length; k++) {
        if (!IMPORT_COLUMNS[k][1].test(t)) continue;
        var f = IMPORT_COLUMNS[k][0];
        if (own(map, f)) (twice[f] = twice[f] || [map[f]]).push(i); else map[f] = i;
        return;
      }
    });
    IMPORT_REQUIRED.forEach(function (r) { if (!own(map, r[0])) problems.push('No ' + r[1] + ' column.'); });
    Object.keys(twice).forEach(function (f) {
      problems.push('Two columns look like the ' + importLabel(f) + ' question (columns ' + twice[f].map(columnLetter).join(' and ') + ').');
    });
    var missing = IMPORT_LABELS.filter(function (l) { return !own(map, l[0]) || (l[0] === 'resume' && !own(map, 'bankOk')); })
      .map(function (l) { return l[0] === 'resume' && own(map, 'resume') ? 'Resume (it needs the resume bank question)' : l[1]; });
    return { map: map, missing: missing, problems: problems };
  }

  /** The stored key each question fills ([question, key]); importRow lists the keys its file answers (fields). */
  var IMPORT_KEYS = [['gpa', 'gpa'], ['phone', 'phone'], ['personalEmail', 'personalEmail'], ['schoolEmail', 'schoolEmail'], ['birthday', 'birthday'],
    ['major', 'major'], ['minor', 'minor'], ['grad', 'gradTerm'], ['linkedin', 'linkedin'], ['resume', 'resumeUrl'], ['bankOk', 'resumeBankOk'],
    ['bio', 'bio'], ['societies', 'societies']];
  /** A GPA cell: one digit, decimals allowed (or only decimals), then "/4" or "/4.0" and the word GPA allowed. Nothing else is read as a GPA. */
  var IMPORT_GPA = /^(\d(?:\.\d+)?|\.\d+)\s*(?:\/\s*4(?:\.0+)?)?\s*(?:gpa)?$/i;

  /** An answer that means "nothing": N/A, NA, none, no, not applicable, a dash or a dot. */
  function importNone(v) { return /^(n\/?a|n\.a\.?|none|no|nope|not applicable|-+|\.+)$/i.test(v); }
  /** Text as one line: each run of spaces, tabs or line breaks made one space, trimmed. */
  function oneLine(v) { return String(v).replace(/\s+/g, ' ').trim(); }
  /** The answer quoted in a problem, cut to 60 characters. */
  function quoteAnswer(v) { var s = oneLine(v); return '"' + (s.length > 60 ? s.slice(0, 59) + '…' : s) + '"'; }

  /** A form timestamp ('12/14/2026 13:45:12', '12/14/2026 1:45:12 PM' or '2026-12-14 13:45:12') as ms in local time, else null. */
  function importTime(v) {
    var s = String(v).trim(), m, y, mo, d, h = 0, mi = 0, se = 0, ap = '';
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])?\.?m?\.?)?$/i.exec(s))) {
      mo = +m[1]; d = +m[2]; y = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); ap = (m[7] || '').toLowerCase();
    } else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s))) {
      y = +m[1]; mo = +m[2]; d = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0);
    } else return null;
    if (ap) { if (h < 1 || h > 12) return null; h = h % 12 + (ap === 'p' ? 12 : 0); }
    if (h > 23 || mi > 59 || se > 59) return null;
    var t = new Date(y, mo - 1, d, h, mi, se);
    return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d ? t.getTime() : null;
  }

  /** A birthday as YYYY-MM-DD from M/D/YYYY or YYYY-MM-DD (a four-digit year, a day that exists), else ''. */
  function importDay(v) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v), y, mo, d;
    if (m) { mo = +m[1]; d = +m[2]; y = +m[3]; }
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else return '';
    var t = new Date(y, mo - 1, d);
    if (y < 1900 || t.getFullYear() !== y || t.getMonth() !== mo - 1 || t.getDate() !== d) return '';
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }

  /**
   * A LinkedIn answer as the update page stores it (members-db.js): https:// added when no scheme was typed, any
   * linkedin.com host (m., a country, none) made www.linkedin.com, a profile path required; then it must pass
   * linkedinUrl, the check the Family Tree card makes before it shows the link. Else ''.
   */
  function importLinkedin(v) {
    if (/\s/.test(v) || (/^[a-z][a-z0-9+.\-]*:/i.test(v) && !/^https?:\/\//i.test(v))) return '';
    var m = /^(?:https?:\/\/)?([^\/?#]+)([\/?#].*)?$/i.exec(v);
    if (!m || !/^([a-z0-9\-]+\.)*linkedin\.com$/.test(m[1].toLowerCase())) return '';
    var rest = m[2] || '', out = 'https://www.linkedin.com' + (rest.charAt(0) === '/' ? rest : '/' + rest);
    return out === 'https://www.linkedin.com/' || out.length > 200 ? '' : linkedinUrl(out);
  }

  /** A resume upload cell (Drive links, comma-separated when several): the first as https://drive.google.com/file/d/<id>/view, else ''. */
  function importResume(v) {
    var first = v.split(/[,\s]+/)[0], m = /^https:\/\/drive\.google\.com\/open\?id=([A-Za-z0-9_\-]+)(?:&[^\s]*)?$/.exec(first) ||
      /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_\-]+)(?:[\/?][^\s]*)?$/.exec(first);
    var out = m ? 'https://drive.google.com/file/d/' + m[1] + '/view' : '';
    return out.length <= 500 ? httpsUrl(out) : '';
  }

  /**
   * One answer of the form: { roll, name, timestamp, timeMs, blank, record, profile, problems, fields }. map is
   * importHeaderMap(header).map, cells one row of parseCsv. roll is OpsCore.rollKey of the Roll Number ('' when
   * none); name and timestamp are the text (the name is only for the report and the name check); timeMs is the
   * timestamp in ms or null. record (memberRecords) and profile (memberProfiles) hold only values the rules and the
   * pages take: GPA a number 0 to 4 (the whole cell a GPA, like 3.5, 3.50/4.0 or 3.8 GPA; two decimals), phone its 10
   * digits, emails lower case, birthday YYYY-MM-DD, graduation a term code (gradTermFromText), LinkedIn and the resume
   * link only when the card would show them (the resume only when the bank answer starts with y), text within the
   * rules' lengths (never cut), and never a major, minor or email that starts like a spreadsheet formula (formulaLike:
   * they go to the Brother List). A value it cannot take is left out and named in problems; nothing is guessed from a
   * number inside other text. A blank or N/A answer is left out quietly. Co-op or abroad, its details, the Early
   * Alumnus answer and the picture are never read. Every value stays plain text. fields: the stored keys the file's
   * columns answer (a key whose question is not in the file keeps its stored value; the resume needs the bank question).
   */
  function importRow(map, cells) {
    var m = isObj(map) ? map : {}, r = Array.isArray(cells) ? cells : [], problems = [], record = {}, profile = {};
    function cell(f) { var i = m[f]; return typeof i === 'number' && r[i] != null ? String(r[i]) : ''; }
    var fields = IMPORT_KEYS.filter(function (k) { return own(m, k[0]) && (k[0] !== 'resume' || own(m, 'bankOk')); }).map(function (k) { return k[1]; });
    var out = { roll: '', name: '', timestamp: '', timeMs: null, blank: true, record: record, profile: profile, problems: problems, fields: fields };
    if (!r.some(function (c) { return c != null && String(c).trim() !== ''; })) return out;
    out.blank = false;
    out.roll = rollKey(cell('roll'));
    out.name = oneLine(cell('name'));
    out.timestamp = cell('timestamp').trim();
    out.timeMs = importTime(out.timestamp);
    function bad(label, v, why) { problems.push(label + ' ' + quoteAnswer(v) + ' ' + why); }
    function text(label, v, max, line) {
      var s = line ? oneLine(v) : v.replace(/\r\n?/g, '\n').trim();
      if (s.length > max) { problems.push(label + ' is ' + s.length + ' characters (' + max + ' at most). Shorten it by hand.'); return ''; }
      return s;
    }
    var v;
    if ((v = cell('gpa').trim()) && !importNone(v)) {
      var g = IMPORT_GPA.exec(v), n = g ? parseFloat(g[1]) : NaN;
      if (n >= 0 && n <= 4) record.gpa = Math.round(n * 100) / 100; else bad('GPA', v, 'is not a number from 0 to 4.');
    }
    if ((v = cell('phone').trim())) {
      var digits = v.replace(/\D/g, '');
      if (digits.length === 11 && digits.charAt(0) === '1') digits = digits.slice(1);
      if (digits.length === 10) record.phone = digits; else bad('Phone', v, 'is not a 10-digit number.');
    }
    var FORMULA = 'starts like a spreadsheet formula.';
    [['personalEmail', 'Personal email'], ['schoolEmail', 'School email']].forEach(function (e) {
      var t = cell(e[0]).trim().toLowerCase();
      if (!t) return;
      if (formulaLike(t)) bad(e[1], cell(e[0]), FORMULA);
      else if (t.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) record[e[0]] = t; else bad(e[1], cell(e[0]), 'is not an email address.');
    });
    if ((v = cell('birthday').trim())) { var day = importDay(v); if (day) record.birthday = day; else bad('Birthday', v, 'is not a date like 1/31/2005.'); }
    if ((v = text('Major', cell('major'), 200, true)) && !importNone(v)) { if (formulaLike(v)) bad('Major', v, FORMULA); else profile.major = v; }
    if ((v = text('Minor', cell('minor'), 200, true)) && !importNone(v)) { if (formulaLike(v)) bad('Minor', v, FORMULA); else profile.minor = v; }
    if ((v = cell('grad').trim())) {
      var term = gradTermFromText(v);
      if (term) profile.gradTerm = term; else bad('Graduation', v, 'is not a semester the site can read (like Spring 2028). Fix it by hand.');
    }
    if ((v = cell('linkedin').trim()) && !importNone(v)) { var li = importLinkedin(v); if (li) profile.linkedin = li; else bad('LinkedIn', v, 'is not a linkedin.com profile link.'); }
    var bank = /^y/i.test(cell('bankOk').trim());
    if ((v = cell('resume').trim()) && bank) { var cv = importResume(v); if (cv) profile.resumeUrl = cv; else bad('Resume', v, 'is not a Google Drive file link.'); }
    if (own(m, 'bankOk')) profile.resumeBankOk = bank;
    if ((v = cell('bio').trim()) && !importNone(v) && (v = text('Bio', v, 1000, false))) profile.bio = v;
    if ((v = cell('societies').trim()) && !importNone(v) && (v = text('Technical societies', v, 1000, true))) profile.societies = v;
    return out;
  }

  // Last names, to check that the name on an answer is the account's (the Family Tree card uses the same rule).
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
  /**
   * Whether the name on a form answer is the account's, for the import: the last names agree (namesAgree) and so do
   * the first names (the same, or one starts the other: Sam and Samuel, A. and Avery). A shared last name alone is not
   * enough, because two brothers can share one, and a mistyped roll must never put one man's answers on the other's
   * record. A nickname with another start (Mike and Michael) does not agree: the admin fixes the name in the file.
   */
  function importNamesAgree(accountName, formName) {
    var a = personWords(accountName)[0] || '', f = personWords(formName)[0] || '';
    return !!a && !!f && (a.indexOf(f) === 0 || f.indexOf(a) === 0) && namesAgree(accountName, formName);
  }

  /** A stored record or profile without its stamps, as text with sorted keys (to tell whether an import changes it). */
  function importValues(v) {
    var o = {};
    Object.keys(isObj(v) ? v : {}).sort().forEach(function (k) { if (k !== 'updatedAt' && k !== 'updatedBy' && k !== 'source') o[k] = v[k]; });
    return JSON.stringify(o);
  }
  /** Data on the site that is his own: anything stored that the import did not write (no source counts as his). */
  function ownData(v) { return isObj(v) && Object.keys(v).length > 0 && v.source !== IMPORT_SOURCE; }
  /**
   * The part an import writes: the answer's values, plus the stored value (the import's own, from before) of every key
   * whose question is not in this file (fields: the keys the file answers), so a deleted or renamed column never
   * removes what an earlier import stored. Stamps are not carried over.
   */
  function importMerge(stored, fresh, fields) {
    var o = {}, s = isObj(stored) ? stored : {}, f = isObj(fresh) ? fresh : {};
    Object.keys(f).forEach(function (k) { o[k] = f[k]; });
    Object.keys(s).forEach(function (k) {
      if (!own(o, k) && fields.indexOf(k) === -1 && k !== 'updatedAt' && k !== 'updatedBy' && k !== 'source') o[k] = s[k];
    });
    return o;
  }

  /**
   * What the import would do: { answers, blank, older, ready, same, skipped, unmatched }. rows: importRow results in
   * file order (rows[0] is sheet row 2); directory: directory/{uid}; records, profiles: memberRecords and
   * memberProfiles as stored now; updates: updates/{term}/{uid} of every term that could have one (optional).
   * Answers are grouped by roll (OpsCore.rollKey) and matched to the one brother account with that roll (pending and
   * pledge accounts are left out). In the group, every answer whose name does not agree with the account's
   * (importNamesAgree: a mistyped roll must never put one man's answers on another man's record) is its own Not
   * matched row; of the answers that agree, the latest wins (timeMs; the later row on a tie) and the others count as
   * older. Not matched, by row: no roll, no account, two accounts (every answer of the roll is listed), a name that
   * does not agree, two of his answers whose order cannot be told, or an answer while a later answer with his name is
   * not matched (a mistyped roll on the later one: neither is imported). Skipped, with why: a brother whose update was
   * sent on the site (any term), or whose record or profile has any source but the import's. ready: { uid, row, roll,
   * name (the account's), formName, record, profile, problems, write: { record, profile } } where a part changes
   * (a key whose question is not in the file keeps its stored value; a resume link only with the bank OK); same:
   * already imported with these values. answers counts non-blank rows, older his answers replaced by his later one.
   */
  function importPlan(rows, directory, records, profiles, updates) {
    var dir = isObj(directory) ? directory : {}, recs = isObj(records) ? records : {}, profs = isObj(profiles) ? profiles : {};
    var ups = isObj(updates) ? updates : {};
    var out = { answers: 0, blank: 0, older: 0, ready: [], same: [], skipped: [], unmatched: [] }, byRoll = {}, groups = {}, order = [], missed = [], found = [];
    Object.keys(dir).forEach(function (uid) {
      var d = dir[uid], k = isObj(d) && d.status !== 'pending' && d.status !== 'pnm' && (typeof d.rollNumber === 'string' || typeof d.rollNumber === 'number') ? rollKey(d.rollNumber) : '';
      if (k) (byRoll[k] = byRoll[k] || []).push(uid);
    });
    function miss(x, why, account) {
      var e = { row: x.row, roll: x.r.roll, formName: x.r.name, why: why };
      if (account) e.account = account;
      out.unmatched.push(e); missed.push(x);
    }
    /** Whether a not-matched answer u is not older than his answer p (a time that cannot be read cannot be ruled out). */
    function notOlder(u, p) {
      var a = u.r.timeMs, b = p.r.timeMs;
      return typeof a !== 'number' || typeof b !== 'number' || a > b || (a === b && u.row > p.row);
    }
    function sentUpdate(uid) {
      return Object.keys(ups).some(function (t) { var u = isObj(ups[t]) ? ups[t][uid] : null; return isObj(u) && Object.keys(u).length > 0; });
    }
    (Array.isArray(rows) ? rows : []).forEach(function (r, i) {
      if (!isObj(r) || r.blank) { out.blank++; return; }
      out.answers++;
      var x = { r: r, row: i + 2 };
      if (!r.roll) return miss(x, 'No roll number.');
      if (!own(groups, r.roll)) { groups[r.roll] = []; order.push(r.roll); }
      groups[r.roll].push(x);
    });
    order.forEach(function (key) {
      var g = groups[key], uids = byRoll[key] || [];
      if (uids.length !== 1) {
        g.forEach(function (x) { miss(x, uids.length ? 'Two or more accounts have this roll number.' : 'No brother account has this roll number.'); });
        return;
      }
      var uid = uids[0], name = typeof dir[uid].name === 'string' ? dir[uid].name.trim() : '', his = [];
      g.forEach(function (x) {
        if (importNamesAgree(name, x.r.name)) his.push(x);
        else miss(x, 'The name does not match the account with this roll number.', name || '(no name)');
      });
      if (!his.length) return;
      var pick = his[0];
      if (his.length > 1) {
        if (his.some(function (x) { return typeof x.r.timeMs !== 'number'; })) {
          his.forEach(function (x) { miss(x, 'Two or more answers for this roll number, and the time of one cannot be read.'); });
          return;
        }
        his.forEach(function (x) { if (x.r.timeMs >= pick.r.timeMs) pick = x; });
        out.older += his.length - 1;
      }
      found.push({ x: pick, uid: uid, roll: key, name: name });
    });
    var notMatched = missed.slice();
    found.forEach(function (f) {
      var pick = f.x, uid = f.uid, fields = Array.isArray(pick.r.fields) ? pick.r.fields : [];
      var item = { uid: uid, row: pick.row, roll: f.roll, name: f.name, formName: pick.r.name, record: pick.r.record, profile: pick.r.profile, problems: pick.r.problems };
      var why = sentUpdate(uid) ? 'His update was sent on the site.'
        : (ownData(recs[uid]) || ownData(profs[uid]) ? 'His details were saved on the site (by him or an officer).' : '');
      if (why) { item.why = why; out.skipped.push(item); return; }
      var later = notMatched.filter(function (u) { return importNamesAgree(f.name, u.r.name) && notOlder(u, pick); }).map(function (u) { return u.row; });
      if (later.length) {
        return miss(pick, later.length === 1
          ? 'A later answer with his name (row ' + later[0] + ') is not matched, so this one is not imported either. Fix that row in the file and pick it again.'
          : 'Later answers with his name (rows ' + later.join(', ') + ') are not matched, so this one is not imported either. Fix those rows in the file and pick it again.');
      }
      item.record = importMerge(recs[uid], pick.r.record, fields);
      item.profile = importMerge(profs[uid], pick.r.profile, fields);
      if (item.profile.resumeBankOk !== true) delete item.profile.resumeUrl;   // the rules and the Resume bank need the OK
      item.write = { record: importValues(recs[uid]) !== importValues(item.record), profile: importValues(profs[uid]) !== importValues(item.profile) };
      (item.write.record || item.write.profile ? out.ready : out.same).push(item);
    });
    function byName(a, b) { return a.name.localeCompare(b.name) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0); }
    out.ready.sort(byName); out.same.sort(byName); out.skipped.sort(byName);
    out.unmatched.sort(function (a, b) { return a.row - b.row; });
    return out;
  }

  /**
   * The one multi-path update for importPlan's ready list: memberRecords/{uid} and memberProfiles/{uid}, each part
   * that changes written whole with updatedAt (at), updatedBy (by: the admin's uid) and source form-F26-import, or
   * null when the new part is empty (what the import stored before is removed). Throws without by or at.
   */
  function importWrites(plan, by, at) {
    if (typeof by !== 'string' || !by) throw new Error('Sign in again to import.');
    if (typeof at !== 'string' || !at) throw new Error('The import needs the time (now).');
    var out = {};
    ((plan && Array.isArray(plan.ready)) ? plan.ready : []).forEach(function (it) {
      [['memberRecords/', 'record'], ['memberProfiles/', 'profile']].forEach(function (p) {
        if (!it.write || !it.write[p[1]]) return;
        var v = isObj(it[p[1]]) ? it[p[1]] : {}, keys = Object.keys(v), o = null;
        if (keys.length) { o = {}; keys.forEach(function (k) { o[k] = v[k]; }); o.updatedAt = at; o.updatedBy = by; o.source = IMPORT_SOURCE; }
        out[p[0] + it.uid] = o;
      });
    });
    return out;
  }

  // ── Pledges ──

  function pledgeReadiness(pledge, serviceEntries, settings, opts) {
    var p = withDefaults(settings).policy.pledge;
    var asOf = toDate((opts || {}).asOf) || new Date();
    var svc = serviceSummary(serviceEntries, settings, { pnm: true });
    var weeks = pledge && pledge.startDate ? Math.floor(daysBetween(pledge.startDate, asOf) / 7) : 0;
    var checks = [
      { key: 'hours',  label: svc.hoursRequired + ' service hours',  ok: svc.hoursShort === 0, value: svc.approvedHours + '/' + svc.hoursRequired },
      { key: 'events', label: svc.eventsRequired + ' service events', ok: svc.eventsShort === 0, value: svc.distinctEvents + '/' + svc.eventsRequired },
      { key: 'weeks',  label: p.minWeeks + ' weeks pledging',        ok: weeks >= p.minWeeks, value: weeks + '/' + p.minWeeks }
    ];
    if (p.nationalExam) checks.push({ key: 'nationalExam', label: 'National exam', ok: !!(pledge && pledge.nationalExam && pledge.nationalExam.passed), value: '' });
    if (p.chapterExam)  checks.push({ key: 'chapterExam',  label: 'Chapter exam',  ok: !!(pledge && pledge.chapterExam && pledge.chapterExam.passed), value: '' });
    return { checks: checks, ready: checks.every(function (c) { return c.ok; }), weeks: weeks, service: svc };
  }

  // ── Quorum ──

  function quorum(activeCount, kind, settings) {
    var q = withDefaults(settings).policy.quorum;
    var frac = kind === 'membership' ? q.membership : q.business;
    return Math.ceil(activeCount * frac);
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
    pledgedInAfter: pledgedInAfter,
    upgradeUser: upgradeUser,
    computeDemerits: computeDemerits,
    demeritTimeline: demeritTimeline,
    freeAbsences: freeAbsences,
    excusedMap: excusedMap,
    eventStart: eventStart,
    excuseTiming: excuseTiming,
    weeklyDates: weeklyDates,
    weekOf: weekOf,
    computeStanding: computeStanding,
    buyoutFor: buyoutFor,
    serviceSummary: serviceSummary,
    lateFeeFor: lateFeeFor,
    firstLateDay: firstLateDay,
    ledgerSummary: ledgerSummary,
    termOrder: termOrder,
    prevTerm: prevTerm,
    nextTerm: nextTerm,
    termStartDay: termStartDay,
    updateCounts: updateCounts,
    termSettings: termSettings,
    hasTermRecords: hasTermRecords,
    serviceDateProblem: serviceDateProblem,
    MAX_SERVICE_HOURS: MAX_SERVICE_HOURS,
    serviceHoursProblem: serviceHoursProblem,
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
    brotherListDiff: brotherListDiff,
    listText: listText,
    formulaLike: formulaLike,
    listNameMatches: listNameMatches,
    earlyAlumEntries: earlyAlumEntries,
    duesStatusFlag: duesStatusFlag,
    updateNotSent: updateNotSent,
    earlyAlumRequests: earlyAlumRequests,
    statusesToApply: statusesToApply,
    startStatusChanges: startStatusChanges,
    startDuesPayers: startDuesPayers,
    startCarryUids: startCarryUids,
    earlyAlumApproved: earlyAlumApproved,
    adminsAfter: adminsAfter,
    alumniBeforeGrad: alumniBeforeGrad,
    earlyAlumDecision: earlyAlumDecision,
    sheetCell: sheetCell,
    IMPORT_SOURCE: IMPORT_SOURCE,
    parseCsv: parseCsv,
    importHeaderMap: importHeaderMap,
    importRow: importRow,
    namesAgree: namesAgree,
    importNamesAgree: importNamesAgree,
    importPlan: importPlan,
    importWrites: importWrites,
    pledgeReadiness: pledgeReadiness,
    quorum: quorum,
    signupRequest: signupRequest
  };
})(typeof window !== 'undefined' ? window : this);
