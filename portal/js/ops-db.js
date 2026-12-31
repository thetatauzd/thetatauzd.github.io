/**
 * PortalOps — Firebase glue for chapter operations. Depends on ops-core.js,
 * firebase-config.js and auth.js. Pages call these; all math lives in OpsCore.
 *
 * Node layout is documented in portal/docs/ops-schema.md.
 */
(function (global) {
  'use strict';

  var db = firebase.database();
  var C = global.OpsCore;
  var settingsCache = null;
  var termCache = null;

  // ── Settings & term ──

  // What loadSettings reads. Not the whole node: its history of every save is most of it, and only Chapter Settings
  // shows that. A new group of settings must be added here.
  var SETTINGS_PARTS = ['currentTerm', 'positions', 'statuses', 'eventTypes', 'policy', 'pdKinds', 'sheetPolicy'];
  var settingsAsked = null;   // the read on its way, so a second caller waits for the same one

  /**
   * Full settings (stored values over defaults). Cached per page load unless force.
   * Also carries .sheetPolicy: the retired Tracker's own numbers for the term it owned
   * (settings/sheetPolicy, see termSettings).
   */
  function loadSettings(force) {
    if (settingsCache && !force) return Promise.resolve(settingsCache);
    if (settingsAsked && !force) return settingsAsked;
    var asked = Promise.all(SETTINGS_PARTS.map(function (part) {
      return db.ref('settings/' + part).once('value').then(function (s) { return s.val(); });
    })).then(function (r) {
      var v = {};
      SETTINGS_PARTS.forEach(function (part, i) { v[part] = r[i]; });
      termCache = v.currentTerm || null;
      settingsCache = C.withDefaults({ positions: v.positions, statuses: v.statuses, eventTypes: v.eventTypes, policy: v.policy, pdKinds: v.pdKinds });
      settingsCache.currentTerm = termCache || guessTerm();
      settingsCache.sheetPolicy = v.sheetPolicy || null;
      settingsCache.rawPositions = v.positions || {};   // as stored, without defaults (Save positions compares against it)
      return settingsCache;
    });
    settingsAsked = asked;
    function over() { if (settingsAsked === asked) settingsAsked = null; }
    asked.then(over, over);
    return asked;
  }

  /**
   * The settings to compute `term` with: a closed term's saved numbers (termRecord.policy), else F26's sheet
   * numbers (settings/sheetPolicy) for the term the sheet owned, else `settings` unchanged. The rule is
   * OpsCore.termSettings; the copy it returns carries termRules 'term' or 'sheet'.
   */
  function termSettings(settings, term, termRecord) {
    if (!settings) return settings;
    term = term || settings.currentTerm;
    return C.termSettings(settings, term, termRecord && termRecord.policy);
  }
  function guessTerm() {
    var d = new Date();
    return (d.getMonth() >= 6 ? 'F' : 'S') + String(d.getFullYear()).slice(2);
  }
  function currentTerm() { return termCache || (settingsCache && settingsCache.currentTerm) || guessTerm(); }

  var SAME_TERM_MS = 12000;   // how long requireSameTerm waits for an answer (a weak line can need 9 s to connect again)
  /**
   * Right before a save that is meant for the current semester. term: the one the page was loaded with. Reads
   * settings/currentTerm and resolves when it still is that one, so a page left open over Semester Setup's Start files
   * nothing under the semester that is over. Rejects, with a sentence for the page, when another semester has started
   * (err.started is its code), when the read is refused, and when no answer has come after SAME_TERM_MS: without a
   * connection a read waits for good. Nothing is written then, and a late answer is ignored. The page keeps its button locked
   * until this has settled, and what was typed. A save meant for a closed semester (a late entry being approved) does not ask.
   */
  function requireSameTerm(term) {
    return new Promise(function (resolve, reject) {
      function no(text, started) { var e = new Error(text); if (started) e.started = started; reject(e); }
      var timer = setTimeout(function () { no('No answer from the site, so nothing was saved. Check your connection and try again.'); }, SAME_TERM_MS);
      db.ref('settings/currentTerm').once('value').then(function (s) {
        var now = s.val() || guessTerm();   // none stored: the page went by the date too (loadSettings)
        clearTimeout(timer);
        if (now === term) resolve(); else no(C.termName(now) + ' has started. Reload this page, then send it again.', now);
      }).catch(function () { clearTimeout(timer); no('The semester could not be checked, so nothing was saved. Try again.'); });
    });
  }

  /** requireSameTerm for hours a brother sends: it also rejects when the semester has been finalized since the page was opened. */
  function requireHoursOpen(term) {
    return requireSameTerm(term).then(function () { return db.ref('terms/' + term).once('value'); }).then(function (s) {
      var closed = C.hoursClosedText(s.val(), term);
      if (closed) throw new Error(closed);
    });
  }

  /** The two pages where a brother sends hours: once the semester is finalized a sentence takes the place of the form. */
  function showHoursClosed(rec, term, note, form) {
    note.textContent = C.hoursClosedText(rec, term);
    note.classList.toggle('hidden', !note.textContent);
    form.classList.toggle('hidden', !!note.textContent);
  }

  /**
   * Hours sent from a page left open while the semester `started` began (requireSameTerm: err.started): true when they are
   * dated before its first day, so that a reloaded page refuses them too (OpsCore.serviceDateProblem). Never rejects: when the
   * first day cannot be read, or not in SAME_TERM_MS, the first day it can have counts.
   */
  function datedBefore(started, date) {
    return new Promise(function (resolve) {
      function by(rec) { clearTimeout(timer); resolve(date < ((rec && rec.startDate) || C.termStartDay(started))); }
      var timer = setTimeout(by, SAME_TERM_MS);
      db.ref('terms/' + started).once('value').then(function (s) { by(s.val()); }).catch(function () { by(null); });
    });
  }

  /** Write one settings group (positions|statuses|eventTypes|policy|pdKinds) with a history row. */
  function saveSettings(group, value, profile, note) {
    return db.ref('settings/' + group).once('value').then(function (s) {
      var before = s.val();
      var updates = {};
      updates['settings/' + group] = value;
      updates['settings/history/' + db.ref().push().key] = {
        group: group, before: before == null ? null : before, after: value,
        changedBy: profile.uid, changedByName: profile.name || profile.email || '', changedAt: new Date().toISOString(), note: note || ''
      };
      return db.ref().update(updates);
    }).then(function () { settingsCache = null; });
  }

  // ── Audit helpers ──

  function audit(profile) {
    return { createdBy: profile.uid, createdByName: profile.name || profile.email || '', createdAt: new Date().toISOString() };
  }
  /** One line in the change log. With a key it is written once: a second line under the same key changes nothing. */
  function logChange(term, type, where, detail, profile, key) {
    var path = 'changeLog/' + term, line = { type: type, where: where, detail: detail, by: profile.uid, byName: profile.name || '', at: new Date().toISOString() };
    return (key ? db.ref(path + '/' + key).transaction(function (was) { return was ? undefined : line; }) : db.ref(path).push(line)).catch(function () {});
  }

  // ── People ──

  /** Everyone, keyed by uid (officers only — rules gate this). */
  function loadUsers() { return db.ref('users').once('value').then(function (s) { return s.val() || {}; }); }
  /** Names/roll/status/positions for every non-pending member; readable by any member. */
  function loadDirectory() { return db.ref('directory').once('value').then(function (s) { return s.val() || {}; }); }

  /** The public part of a user for directory/{uid}. pledgedIn (a new brother's pledge term, OpsCore.pledgeRules) only when set. */
  function directoryEntry(u) {
    var e = { name: u.name || '', rollNumber: u.rollNumber || '', status: u.status || 'active', positions: u.positions || {}, sortOrder: u.sortOrder || 0 };
    if (u.pledgedIn) e.pledgedIn = u.pledgedIn;
    return e;
  }

  /**
   * The paths one save of users/{uid} writes, as { path: value } (no reads, no write):
   *   users/{uid}                    cur (OpsCore.pendingBase) with the patch, perms and role recomputed, updatedBy, updatedAt
   *   statusHistory/{uid}/{pushKey}  when the status changes: { from, to, effective, by, byName, at }
   *   directory/{uid}                the public part (directoryEntry), or null for a pending record
   * cur: users/{uid} as stored now (null or {} when there is none); patch and profile: as saveUser (the effective day of
   * a status change is patch.statusEffective, 'YYYY-MM-DD', never stored; else today); settings: loadSettings(). saveUser
   * sends these with the sign-up autofill and its extra paths; Semester Setup's Start puts them in its own update.
   * Throws a refused pledgedIn (OpsCore.pledgedInAfter).
   */
  function userWrites(uid, cur, patch, profile, settings) {
    cur = cur || {};
    var base = C.pendingBase(cur);
    var next = Object.assign({}, base, patch || {});
    var effective = next.statusEffective || C.ymd(new Date());
    delete next.statusEffective;
    // patch.setAdmin true / false: an admin made them admin, or removed the admin they were given
    // by hand (OpsCore.roleFor). It is an instruction read only from the admin's save, never stored.
    var grant = patch && typeof patch.setAdmin === 'boolean' ? patch.setAdmin : undefined;
    delete next.setAdmin;
    if (!next.positions) next.positions = {};
    if (!next.status) next.status = cur.role === 'pending' ? 'pending' : 'active';
    // pnm -> active gets the current term; only the current or the last term can be set; a pending sign-up keeps none (OpsCore.pledgedInAfter).
    next.pledgedIn = C.pledgedInAfter(cur, patch, currentTerm());
    if (!next.pledgedIn) delete next.pledgedIn;
    if (next.status !== 'pending') delete next.requestedStatus;   // a sign-up's request, gone once approved
    next.perms = C.permsFor(next.positions, settings);
    // Admin: hand-made admins stay admin; the Regent, Vice-Regent and Standards Chair are admin
    // while they hold the position (OpsCore.roleFor).
    var r = C.roleFor(cur, next, grant);
    next.role = r.role;
    if (r.role === 'admin') next.perms.admin = true;
    if (r.adminVia) next.adminVia = r.adminVia; else delete next.adminVia;
    next.updatedBy = profile.uid;
    next.updatedAt = new Date().toISOString();
    var updates = {};
    updates['users/' + uid] = next;
    var before = cur.status || (cur.role === 'pending' ? 'pending' : (cur.role ? 'active' : ''));
    if (before !== next.status) {
      updates['statusHistory/' + uid + '/' + db.ref().push().key] = { from: before || null, to: next.status, effective: effective,
        by: profile.uid, byName: profile.name || profile.email || '', at: new Date().toISOString() };
    }
    if (next.status === 'pending') updates['directory/' + uid] = null;
    else updates['directory/' + uid] = directoryEntry(next);
    return updates;
  }

  /**
   * Save membership fields for one user. Recomputes perms and the legacy role
   * and mirrors the public part into directory/ in the same write.
   * patch may contain: name, rollNumber, status, positions, sortOrder, inactiveSince, notes, pledgedIn (the current
   * term, the one before it, or null to clear it), and statusEffective ('YYYY-MM-DD', not stored on the user) for the
   * status history row. A pledge made active (pnm -> active) without pledgedIn in the patch gets
   * pledgedIn = the current term, so he keeps pledge rules for the term he pledged (OpsCore.pledgeRules);
   * OpsCore.pledgedInAfter decides the stored value and refuses any other term. With the last term, send
   * OpsCore.pledgedLastTerm's writes as extra: what that term's end wrote for them is put right in the same update.
   * A save that takes admin from the last admin is refused (OpsCore.lastAdminRefusal, on the users read now).
   * A status change is also appended to statusHistory/{uid}. It takes effect at the next
   * roll call: attendance only counts events where the person was marked.
   * A pending record was written by the person signing up, so only its name, email, roll, created time
   * and requested category are kept, and only as text (OpsCore.pendingBase): approving him gives only what
   * the admin chose. The requested category is dropped once he is no longer pending.
   * The sign-up autofill (roster/, rosterByName/) follows OpsCore.rosterUpdates: it reads the entries first
   * and never replaces or removes another brother's entry.
   * extra (optional): more { path: value } writes that go in the SAME update, all or nothing (the Brother updates
   * screen sends an Early Alumnus decision with its ledger entries, or the applied mark, with the status change).
   * A path saveUser writes itself is refused.
   */
  function saveUser(uid, patch, profile, extra) {
    return Promise.all([loadSettings(), db.ref('users/' + uid).once('value')]).then(function (r) {
      var cur = r[1].val() || {};
      var updates = userWrites(uid, cur, patch, profile, r[0]);
      var next = updates['users/' + uid], losesAdmin = cur.role === 'admin' && next.role !== 'admin';
      // Roster lookup for sign-up autofill: read the entries this save would touch, then write only his own.
      var reads = C.rosterReads(cur, next);
      return Promise.all([losesAdmin ? loadUsers() : null].concat(reads.map(function (p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }))).then(function (vals) {
        var everyone = vals.shift(), found = {}, mine = {};
        mine[uid] = next;
        var refused = losesAdmin ? C.lastAdminRefusal(everyone, mine) : null;
        if (refused) throw new Error(refused);
        reads.forEach(function (p, i) { found[p] = vals[i]; });
        Object.assign(updates, C.rosterUpdates(cur, next, found));
        Object.keys(extra || {}).forEach(function (k) {
          if (Object.prototype.hasOwnProperty.call(updates, k)) throw new Error('saveUser: ' + k + ' is written by saveUser itself.');
          updates[k] = extra[k];
        });
        return db.ref().update(updates).then(function () { return next; });
      });
    });
  }

  /**
   * True for a legacy record (role only) that migrateUsers would upgrade. A record with a status is done:
   * saveUser and upgradeUser always write status, while an empty positions or perms map is never stored
   * by the database, so a brother with no position has neither and still counts as upgraded.
   */
  function needsUpgrade(u) { return !(u && u.status); }

  /** One-time upgrade of legacy user records (role only) to status/positions/perms. Idempotent. */
  function migrateUsers(profile) {
    return Promise.all([loadSettings(), loadUsers()]).then(function (r) {
      var settings = r[0], users = r[1];
      var updates = {}, count = 0;
      Object.keys(users).forEach(function (uid) {
        var u = users[uid];
        if (!needsUpgrade(u)) return;
        var up = C.upgradeUser(u, settings);
        up.updatedBy = profile.uid; up.updatedAt = new Date().toISOString();
        updates['users/' + uid] = up;
        // An old member record adds its directory and autofill entries. A pending sign-up adds neither: his
        // name and roll are whatever he typed, and saveUser adds them when an admin approves him.
        if (up.status !== 'pending') {
          updates['directory/' + uid] = directoryEntry(up);
          var rk = C.rollKey(up.rollNumber), nk = C.rosterNameKey(up.name);
          if (rk && up.name) updates['roster/' + rk] = { name: up.name };
          if (rk && nk) updates['rosterByName/' + nk] = { roll: rk, name: up.name };
        }
        count++;
      });
      updates['meta/schemaVersion'] = C.SCHEMA_VERSION;
      return db.ref().update(updates).then(function () { return count; });
    });
  }

  function hasPerm(profile, perm) {
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    return !!(profile.perms && profile.perms[perm]);
  }

  // ── Facts ──

  function val(ref) { return ref.once('value').then(function (s) { return s.val() || {}; }); }

  /**
   * What a brother can read about themselves for a term. out.settings are the settings to compute that
   * term with (termSettings, the same as loadTermFacts). out.termRecord is terms/{term} ({} when missing or unreadable).
   */
  function loadMyFacts(term, uid) {
    return Promise.all([
      loadSettings(),
      val(db.ref('events/' + term)),
      val(db.ref('myAttendance/' + term + '/' + uid)),
      val(db.ref('excuses/' + term + '/' + uid)),
      val(db.ref('adjustments/' + term + '/' + uid)),
      db.ref('rollover/' + term + '/' + uid).once('value').then(function (s) { return s.val(); }),
      val(db.ref('ledger/' + term + '/' + uid)),
      val(db.ref('service/' + term + '/' + uid)),
      db.ref('standing/' + term + '/' + uid).once('value').then(function (s) { return s.val(); }),
      val(db.ref('terms/' + term)).catch(function () { return {}; }),   // a tightened rule must not fail the whole load
      val(db.ref('pdHours/' + term + '/' + uid)).catch(function () { return null; })   // null: could not be read (Stats says so)
    ]).then(function (r) {
      // Re-shape my per-event marks into the attendance[event][uid] shape OpsCore expects.
      var attendance = {};
      Object.keys(r[2]).forEach(function (eid) { attendance[eid] = {}; attendance[eid][uid] = r[2][eid]; });
      return { settings: termSettings(r[0], term, r[9]), termRecord: r[9], events: r[1], attendance: attendance, excuses: r[3], adjustments: r[4], rollover: r[5], ledger: r[6], service: r[7], standingOverride: r[8], pdHours: r[10] };
    });
  }

  /**
   * Nodes a demerit total depends on. A total computed without one of them is wrong, not partial. pdHours is not one:
   * PD hours only add to what is carried into the next term, so Semester Setup asks for it by name.
   */
  var DEMERIT_NODES = ['events', 'attendance', 'excuseFlags', 'adjustments', 'rollover', 'service', 'ledger'];

  /**
   * Everything an officer page needs for a term. A node the viewer's position may not read comes back {}
   * and is listed in out.denied, so a page can tell "empty" from "not allowed". out.settings are the
   * settings to compute that term with (termSettings). out.termRecord is terms/{term} ({} when missing or unreadable).
   */
  function loadTermFacts(term, wanted) {
    var w = wanted || ['events', 'attendance', 'excuses', 'excuseFlags', 'adjustments', 'rollover', 'ledger', 'service', 'pdHours', 'standing'];
    var denied = [];
    return Promise.all([loadSettings(), loadDirectory(), val(db.ref('terms/' + term)).catch(function () { return {}; })].concat(w.map(function (n) {
      return db.ref(n + '/' + term).once('value').then(function (s) { return s.val() || {}; })
        .catch(function () { denied.push(n); return {}; });
    }))).then(function (r) {
      var out = { settings: termSettings(r[0], term, r[2]), termRecord: r[2], directory: r[1], denied: denied };
      w.forEach(function (n, i) { out[n] = r[i + 3]; });
      return out;
    });
  }

  /** Call before WRITING anything derived from a demerit total (rollover, buy-out). Throws if a fact is missing. */
  function requireReadable(all, nodes) {
    var missing = (nodes || DEMERIT_NODES).filter(function (n) { return !(n in all) || (all.denied || []).indexOf(n) !== -1; });
    if (missing.length) throw new Error('Your position cannot read ' + missing.join(', ') + ' for this term, so these numbers would be wrong. Ask the Standards Chair or an admin to do this step.');
  }

  /** Slice term-wide facts down to one uid for OpsCore.computeDemerits. */
  function factsFor(term, uid, all) {
    // Officers who cannot read excuse reasons still get who is excused from the flags mirror.
    var excusedEvents = {};
    Object.keys(all.excuseFlags || {}).forEach(function (eid) { if ((all.excuseFlags[eid] || {})[uid] === 'approved') excusedEvents[eid] = true; });
    return {
      events: all.events, attendance: all.attendance, excusedEvents: excusedEvents,
      excuses: (all.excuses || {})[uid], adjustments: (all.adjustments || {})[uid], rollover: (all.rollover || {})[uid],
      ledger: (all.ledger || {})[uid], service: (all.service || {})[uid], pdHours: (all.pdHours || {})[uid], standingOverride: (all.standing || {})[uid]
    };
  }

  // ── Writes used by more than one page ──

  /** Mark attendance for one event: writes the event map and each brother's mirror in one update. */
  function saveAttendance(term, eventId, marks, profile) {
    var updates = {};
    var now = new Date().toISOString();
    Object.keys(marks).forEach(function (uid) {
      var m = { present: !!marks[uid], markedBy: profile.uid, markedAt: now };
      updates['attendance/' + term + '/' + eventId + '/' + uid] = m;
      updates['myAttendance/' + term + '/' + uid + '/' + eventId] = m;
    });
    updates['events/' + term + '/' + eventId + '/recorded'] = true;
    updates['events/' + term + '/' + eventId + '/recordedAt'] = now;
    return db.ref().update(updates);
  }

  // ── Excuses ──
  // excuses/{term}/{uid}/{id} holds the request (reason, photos: the brother and Standards only).
  // excuseFlags/{term}/{eventId}/{uid} mirrors just the state so the Scribe can show a badge
  // and other officers can compute demerits without reading anyone's reasons.

  /**
   * The key for a new event with that title: the first one that is free. taken(key): the page has it already. flags: excuseFlags
   * of the term. An event removed earlier leaves the excuse requests that were filed for it: the officer says whether this is the
   * same event, or the requests would count for one they were never meant for.
   */
  function eventKey(title, taken, flags) {
    var base = C.nameKey(title) || 'event', key = base, n = 2;
    function other(k) {
      var filed = Object.keys((flags || {})[k] || {}).length;
      return filed > 0 && !global.confirm('An event called "' + title + '" was removed earlier, and ' + filed + (filed === 1 ? ' excuse request was' : ' excuse requests were') + ' filed for it.\n\nOK: this is the same event, they count for it.\nCancel: this is another event, it starts without them.');
    }
    while (taken(key) || other(key)) key = base + '_' + (n++);
    return key;
  }

  function flagValue(kind, status) { return (kind === 'late' ? 'late_' : (kind === 'leaveEarly' ? 'early_' : '')) + status; }

  /**
   * One request per target. base = { kind, time, category, reason, photoIds, lateSubmission? }
   * targets = [{ eventId }] for listed events or [{ eventText, eventDate }] when it is not listed yet.
   */
  function submitExcuses(term, uid, base, targets, settings, events) {
    var updates = {}, now = Date.now();
    targets.forEach(function (t) {
      var key = db.ref().push().key;
      var ev = t.eventId ? (events || {})[t.eventId] : { date: t.eventDate };
      var timing = C.excuseTiming(ev || {}, now, settings);
      var entry = Object.assign({}, base, {
        eventId: t.eventId || null, eventText: t.eventId ? null : (t.eventText || ''), eventDate: t.eventId ? null : (t.eventDate || null),
        status: 'pending', submittedAt: firebase.database.ServerValue.TIMESTAMP,
        lateSubmission: !timing.onTime, afterEvent: !!timing.after
      });
      updates['excuses/' + term + '/' + uid + '/' + key] = entry;
      if (t.eventId) updates['excuseFlags/' + term + '/' + t.eventId + '/' + uid] = flagValue(base.kind, 'pending');
    });
    return db.ref().update(updates);
  }

  /** The brother takes back a request Standards has not ruled on yet. */
  function withdrawExcuse(term, uid, id, x) {
    var updates = {};
    updates['excuses/' + term + '/' + uid + '/' + id] = null;
    if (x && x.eventId) updates['excuseFlags/' + term + '/' + x.eventId + '/' + uid] = null;
    return db.ref().update(updates);
  }

  /** Standards rules on (or re-rules on) a request. patch may carry eventId to link an unlisted event. */
  function decideExcuse(term, x, decision, note, profile, patch) {
    var eventId = (patch && patch.eventId) || x.eventId;
    var upd = Object.assign({}, patch || {}, { status: decision, reviewedBy: profile.uid, reviewedByName: profile.name || '', reviewedAt: new Date().toISOString(), reviewNote: note || '' });
    var updates = {};
    Object.keys(upd).forEach(function (k) { updates['excuses/' + term + '/' + x.uid + '/' + x.id + '/' + k] = upd[k]; });
    if (eventId) updates['excuseFlags/' + term + '/' + eventId + '/' + x.uid] = flagValue(x.kind, decision);
    return db.ref().update(updates);
  }

  function addLedgerEntry(term, uid, entry, profile, key) {
    var ref = key ? db.ref('ledger/' + term + '/' + uid + '/' + key) : db.ref('ledger/' + term + '/' + uid).push();
    return ref.set(Object.assign({}, entry, audit(profile)));
  }

  /**
   * JSON snapshot of a whole term (officers) for backup or moving elsewhere, with what it takes to read it without the
   * database: people (the names behind the uids), termRecord (terms/{term}) and settings (loadSettings, read again).
   * A part with nothing in it is null. A part that could not be read is null too and is named in notRead, which is there
   * only then: the page has to tell the officer.
   */
  function exportTermJson(term) {
    var parts = ['people', 'termRecord', 'settings', 'events', 'attendance', 'excuses', 'excuseFlags', 'adjustments', 'rollover', 'standing', 'ledger', 'service', 'pdHours', 'changeLog'];
    var notRead = [];
    function read(part) {
      if (part === 'settings') return loadSettings(true);
      if (part === 'people') return loadDirectory().then(function (dir) {
        var out = {};
        Object.keys(dir).forEach(function (uid) { out[uid] = { name: dir[uid].name || '', rollNumber: dir[uid].rollNumber || '', status: dir[uid].status || 'active' }; });
        return out;
      });
      return db.ref((part === 'termRecord' ? 'terms' : part) + '/' + term).once('value').then(function (s) { return s.val(); });
    }
    return Promise.all(parts.map(function (p) { return read(p).catch(function () { notRead.push(p); return null; }); })).then(function (r) {
      var out = { schemaVersion: C.SCHEMA_VERSION, term: term, exportedAt: new Date().toISOString() };
      if (notRead.length) out.notRead = notRead;
      parts.forEach(function (p, i) { out[p] = r[i]; });
      return out;
    });
  }

  // ── Numbers on the public pages ──

  /**
   * Recounts the public numbers and saves them to site/stats, which anyone can read: totals only (OpsCore.siteNumbers).
   * Home calls it for exec (the members capability) and it does nothing when they were saved in the last 20 hours; the
   * Website page's Update now passes force. Resolves with what it saved, or null when there was nothing to do.
   * Rejects, saving nothing, when a read or the save is refused or the counts look wrong.
   */
  function updateSiteNumbers(profile, force) {
    if (!hasPerm(profile, 'members')) return Promise.resolve(null);
    var ref = db.ref('site/stats');
    return (force ? Promise.resolve(false) : ref.child('updatedAt').once('value').then(function (s) { return C.siteNumbersFresh(s.val()); })).then(function (fresh) {
      if (fresh) return null;
      return Promise.all([loadSettings(), loadDirectory(), val(db.ref('memberRecords')), val(db.ref('familyTree/members')), val(db.ref('terms'))]).then(function (r) {
        var terms = C.siteTerms(Object.keys(r[4]).concat(currentTerm()));
        return Promise.all(terms.map(function (t) { return val(db.ref('service/' + t)); })).then(function (hours) {
          var service = {};
          terms.forEach(function (t, i) { service[t] = hours[i]; });
          var numbers = C.siteNumbers({ directory: r[1], records: r[2], tree: r[3], service: service });
          if (!numbers) throw new Error('The counts look wrong, so nothing was changed.');
          numbers.updatedAt = new Date().toISOString();
          return ref.set(numbers).then(function () { return numbers; });
        });
      });
    });
  }

  // ── The leaderboards ──

  var boardQueue = Promise.resolve();   // one at a time, so an older count never lands on a newer one
  /** The two leaderboards: where each is saved, the hours it is counted from, the capability that may save it, and the count. */
  var BOARDS = {
    service: { node: 'serviceBoard', hours: 'service', perm: 'service', count: C.serviceBoard },
    pd: { node: 'pdBoard', hours: 'pdHours', perm: 'pd', count: C.pdBoard }
  };
  /**
   * Counts a term's leaderboard again and saves it (serviceBoard/{term} or pdBoard/{term}) when it is different: after every
   * change of approved hours, and when the Service hours or PD hours page opens, which puts right whatever was missed.
   * facts: what loadTermFacts(term, [the hours]) gave, when the page has just read it. Needs family-tree-core.js for the
   * pledge classes. Only for the capability that approves those hours; no PD leaderboard for a term without PD hours.
   * Resolves with true when it saved, else false: it never stops the page that called it.
   */
  function updateBoard(which, profile, term, facts) {
    var b = BOARDS[which];
    if (!hasPerm(profile, b.perm)) return Promise.resolve(false);
    boardQueue = boardQueue.then(function () {
      var ref = db.ref(b.node + '/' + term);
      return Promise.all([facts || loadSettings(true).then(function () { return loadTermFacts(term, [b.hours]); }), db.ref('familyTree/members').once('value'), ref.once('value')]).then(function (r) {
        var x = r[0], saved = r[2].val();
        if ((x.denied || []).length || !Object.keys(x.directory || {}).length) throw new Error('the hours could not be read');
        if (which === 'pd' && !C.pdApplies(x.settings, term)) return false;
        var board = b.count(Object.assign({}, x, { term: term, saved: saved, classes: global.FamilyTreeCore.classByUid(r[1].val() || {}, x.directory) }));
        if (saved && C.boardText(saved) === C.boardText(board)) return false;
        board.updatedAt = new Date().toISOString();
        return ref.set(board).then(function () { return true; });
      });
    }).catch(function (err) { console.warn('Leaderboard (' + b.node + '): not saved.', err && (err.message || err)); return false; });
    return boardQueue;
  }

  global.PortalOps = {
    db: db,
    loadSettings: loadSettings, saveSettings: saveSettings, currentTerm: currentTerm, requireSameTerm: requireSameTerm, requireHoursOpen: requireHoursOpen, showHoursClosed: showHoursClosed, datedBefore: datedBefore, termSettings: termSettings,
    audit: audit, logChange: logChange,
    loadUsers: loadUsers, loadDirectory: loadDirectory, userWrites: userWrites, saveUser: saveUser, migrateUsers: migrateUsers, needsUpgrade: needsUpgrade, hasPerm: hasPerm,
    loadMyFacts: loadMyFacts, loadTermFacts: loadTermFacts, DEMERIT_NODES: DEMERIT_NODES, requireReadable: requireReadable, factsFor: factsFor,
    saveAttendance: saveAttendance, submitExcuses: submitExcuses, withdrawExcuse: withdrawExcuse, decideExcuse: decideExcuse, flagValue: flagValue, eventKey: eventKey,
    addLedgerEntry: addLedgerEntry, exportTermJson: exportTermJson, updateSiteNumbers: updateSiteNumbers, updateBoard: updateBoard
  };
})(typeof window !== 'undefined' ? window : this);
