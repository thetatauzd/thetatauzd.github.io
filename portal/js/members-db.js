/**
 * PortalMembers: the data layer of the Brother updates (profile, contact details, photo, semester update).
 * Depends on ops-core.js and firebase-config.js. Pages call these; the rules are in firebase-database.rules.json
 * and the layout is in portal/docs/ops-schema.md.
 *
 *   load(uid, term, opts)            -> { record, profile, photo, update, marks, windowRec }   ({} when missing, denied or a bad key;
 *                                      with opts.strict, a refused or failed read or a bad key rejects instead)
 *   send(uid, term, parts, me, loaded) -> one multi-path update (record, profile, photo, update, marks)
 *   openWindow(term, opensAt, me)    -> opens the update window and closes the previous open one
 *   loadTerm(term)                   -> { updates, marks, records, profiles, earlyAlum, windowRec, denied } for officers
 *
 * send() cleans and checks every field BEFORE it writes: the database refuses a whole multi-path update when one
 * leaf is wrong, so a bad field is named here, in plain words, and nothing is written. Such an error carries
 * field: true (he can fix it); an update saved by someone else since the page loaded carries stale: true (he reloads);
 * any other rejection (a refused read or write, a page problem) carries neither.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var db = function () { return firebase.database(); };

  var TERM_RE = /^[FS]\d\d$/;
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var STATUSES = { active: true, coop: true, abroad: true, alumnus: true };
  var PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+\/]+=*$/;
  var PHOTO_MAX_CHARS = 90000;   // the rule's limit on the data URL

  /** A value he typed is wrong: the error names the field and carries field: true (he can fix it and send again). */
  function fail(msg) { var e = new Error(msg); e.field = true; throw e; }
  /** Not his doing (a page sent something the data layer does not take): no field flag. */
  function bug(msg) { throw new Error(msg); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isBlank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  function keyOk(k) { return typeof k === 'string' && k !== '' && !/[.#$\[\]\/]/.test(k); }

  /** Safe read for pages that only show data: the value, or null when missing, denied or offline. */
  function read(path) {
    return db().ref(path).once('value').then(function (s) { return s.val(); }, function () { return null; });
  }
  /**
   * Strict read for the write paths (send, openWindow): the value, or null when missing; a refused or failed read
   * rejects, so a write is never worked out against "nothing stored" when the stored data could not be seen.
   */
  function readStrict(path, what) {
    return db().ref(path).once('value').then(function (s) { return s.val(); }, function () {
      throw new Error('Could not read ' + what + ', so nothing was saved. Check your connection and try again.');
    });
  }
  function obj(v) { return v && typeof v === 'object' ? v : {}; }

  // ── Field cleaning. Each returns the value to store, or null for blank, or throws an Error naming the field. ──

  function text(label, v, max) {
    if (isBlank(v)) return null;
    var s = String(v).trim();
    if (s.length > max) fail(label + ' is too long (' + max + ' characters at most).');
    return s;
  }

  function date(label, v) {
    if (isBlank(v)) return null;
    var s = String(v).trim(), m = DATE_RE.exec(s);
    if (!m) fail(label + ' must be a date like 2027-01-15.');
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) fail(label + ' is not a real date.');
    return s;
  }

  /**
   * A major, minor, phone or email that goes to the Brother List: text(), and never one a spreadsheet would run as a
   * formula (OpsCore.formulaLike: = first, or + - @ before a letter; a + phone or a lone dash is fine).
   */
  function listField(label, v, max) {
    var s = text(label, v, max);
    if (s !== null && C.formulaLike(s)) fail(label + ' looks like a spreadsheet formula. Take out the =, +, - or @ at the start.');
    return s;
  }

  /** A GPA from 0 to 4. A comma works as the decimal point (3,5): a phone set to such a region shows no point to type. */
  function gpa(v) {
    if (isBlank(v)) return null;
    var t = String(v).trim();
    if (/^\d*,\d+$/.test(t)) t = t.replace(',', '.');
    var n = typeof v === 'number' ? v : Number(t);
    if (!isFinite(n) || n < 0 || n > 4) fail('GPA must be a number from 0 to 4.');
    return n;
  }

  function gradTerm(v) {
    if (isBlank(v)) return null;
    var t = C.gradTermFromText(v);
    if (!t) fail('Graduation must be a semester, like Spring 2028 or May 2028.');
    return t;
  }

  /** Splits a typed web address into { host, rest } (lower-case host), adding https:// when no scheme was typed. */
  function splitUrl(label, v) {
    var s = String(v).trim();
    if (/\s/.test(s)) fail(label + ' cannot contain spaces.');
    if (/^[a-z][a-z0-9+.\-]*:/i.test(s) && !/^https?:\/\//i.test(s)) fail(label + ' must start with https://.');
    var m = /^(?:https?:\/\/)?([^\/?#]+)([\/?#].*)?$/i.exec(s);
    if (!m) fail(label + ' is not a web address.');
    return { host: m[1].toLowerCase(), rest: m[2] || '' };
  }

  /**
   * LinkedIn: https://www.linkedin.com/... only (m. and country hosts become www.). It must also pass
   * OpsCore.linkedinUrl, the check the Family Tree card makes before it shows the link.
   */
  function linkedin(v) {
    if (isBlank(v)) return null;
    var u = splitUrl('LinkedIn link', v);
    if (!/^([a-z0-9\-]+\.)*linkedin\.com$/.test(u.host) && u.host !== 'linkedin.com') fail('LinkedIn link must be a linkedin.com address.');
    var out = 'https://www.linkedin.com' + (u.rest.charAt(0) === '/' ? u.rest : '/' + u.rest);
    if (out === 'https://www.linkedin.com/') fail('LinkedIn link must point to your profile, like linkedin.com/in/yourname.');
    if (out.length > 200) fail('LinkedIn link is too long (200 characters at most).');
    if (!C.linkedinUrl(out)) fail('LinkedIn link has a character a web address cannot have. Copy it from your LinkedIn profile, like linkedin.com/in/yourname.');
    return out;
  }

  /**
   * Resume link: https:// only. It must also pass OpsCore.httpsUrl, the check the Family Tree card and the Resume bank
   * make before they show it (a plain host of letters, digits, dots and hyphens; no port, user name or backslash).
   */
  function resumeUrl(v) {
    if (isBlank(v)) return null;
    var u = splitUrl('Resume link', v);
    if (u.host.indexOf('.') === -1) fail('Resume link must be a web address, like https://drive.google.com/...');
    var out = 'https://' + u.host + u.rest;
    if (out.length > 500) fail('Resume link is too long (500 characters at most).');
    if (!C.httpsUrl(out)) fail('Resume link must be a plain web address, like https://drive.google.com/... (no port, user name or backslash).');
    return out;
  }

  /** Refuses any key the data layer does not know (a typo in a page would otherwise drop what the brother typed). */
  function onlyKeys(o, allowed, where) {
    Object.keys(o).forEach(function (k) {
      if (allowed.indexOf(k) === -1) bug('The form sent a field the site does not know: ' + where + k + '.');
    });
  }

  function photoPart(p) {
    if (!p || typeof p !== 'object') fail('Photo is not a picture.');
    onlyKeys(p, ['data', 'w', 'h', 'bytes'], 'photo.');
    var d = typeof p.data === 'string' ? p.data : '';
    if (!PHOTO_RE.test(d)) fail('Photo must be a JPEG picture.');
    if (d.length > PHOTO_MAX_CHARS) fail('Photo is too big. Choose a smaller picture.');
    ['w', 'h', 'bytes'].forEach(function (k) {
      if (typeof p[k] !== 'number' || !isFinite(p[k]) || p[k] < 0) fail('Photo is missing its ' + k + '.');
    });
    return { data: d, w: p.w, h: p.h, bytes: p.bytes };
  }

  // ── Building the write ──

  var RECORD_FIELDS = [['gpa', function (v) { return gpa(v); }], ['phone', function (v) { return listField('Phone', v, 200); }],
    ['personalEmail', function (v) { return listField('Personal email', v, 200); }], ['schoolEmail', function (v) { return listField('School email', v, 200); }],
    ['birthday', function (v) { return date('Birthday', v); }]];
  var PROFILE_FIELDS = [['major', function (v) { return listField('Major', v, 200); }], ['minor', function (v) { return listField('Minor', v, 200); }],
    ['gradTerm', gradTerm], ['bio', function (v) { return text('Bio', v, 1000); }], ['linkedin', linkedin],
    ['societies', function (v) { return text('Societies', v, 1000); }]];
  function names(fields) { return fields.map(function (f) { return f[0]; }); }
  var RECORD_KEYS = names(RECORD_FIELDS), PROFILE_KEYS = names(PROFILE_FIELDS).concat(['resumeBankOk', 'resumeUrl']);
  var PART_KEYS = ['record', 'profile', 'photo', 'update'], UPDATE_KEYS = ['status', 'away', 'earlyAlum'];
  var AWAY_KEYS = ['where', 'org', 'leaveDate', 'returnDate', 'distance'];

  /**
   * Leaf writes for a record or profile against what is stored. Only fields that changed are written, a blank
   * field removes the stored value (and writes nothing when nothing is stored), and the author stamps ride along
   * when anything changed. Returns the count of fields written.
   */
  function leaves(out, base, fields, input, stored) {
    var n = 0;
    fields.forEach(function (f) {
      if (!own(input, f[0]) || input[f[0]] === undefined) return;
      var clean = f[1](input[f[0]]), old = stored[f[0]] === undefined ? null : stored[f[0]];
      if (clean === old) return;
      out[base + '/' + f[0]] = clean; n++;
    });
    return n;
  }

  /** The profile's resume pair: the link only lives while the bank OK is ticked, and goes in the same update. */
  function resumeLeaves(out, base, input, stored, checkOnly) {
    var touched = (own(input, 'resumeBankOk') && input.resumeBankOk !== undefined) || (own(input, 'resumeUrl') && input.resumeUrl !== undefined);
    if (!touched) return 0;
    var bank = own(input, 'resumeBankOk') && input.resumeBankOk !== undefined ? input.resumeBankOk === true : stored.resumeBankOk === true;
    var url = own(input, 'resumeUrl') && input.resumeUrl !== undefined ? input.resumeUrl : stored.resumeUrl;
    var cleanUrl = bank ? resumeUrl(url) : null;
    // Unticked with a link: refused unless it is the stored one. An old stored link this page would no longer take
    // (saved before the link check) is compared as typed, so unticking still removes it and never fails on it.
    var storedClean = null;
    try { storedClean = isBlank(stored.resumeUrl) ? null : resumeUrl(stored.resumeUrl); } catch (e) { storedClean = null; }
    if (!bank && !isBlank(url) && !checkOnly && String(url).trim() !== String(stored.resumeUrl || '').trim() && resumeUrl(url) !== storedClean) {
      fail('Tick OK for the resume bank to save your resume link, or clear the link.');
    }
    var oldUrl = isBlank(stored.resumeUrl) ? null : stored.resumeUrl, n = 0;
    if (cleanUrl !== oldUrl) { out[base + '/resumeUrl'] = cleanUrl; n++; }
    var oldBank = stored.resumeBankOk === undefined ? null : stored.resumeBankOk;
    if (bank && oldBank !== true) { out[base + '/resumeBankOk'] = true; n++; }
    else if (!bank && oldBank !== null && oldBank !== false) { out[base + '/resumeBankOk'] = false; n++; }
    return n;
  }

  function cleanUpdate(u) {
    u = obj(u);
    onlyKeys(u, UPDATE_KEYS, 'update.');
    if (u.earlyAlum !== undefined && typeof u.earlyAlum !== 'boolean') bug('The Early Alumnus request must be ticked or not ticked.');
    var out = {};
    // Pledges are asked for an update but see no status section, so a missing status is fine; a wrong one is not.
    if (u.status !== undefined && u.status !== null && u.status !== '') {
      if (!own(STATUSES, u.status)) fail('Choose your status for the semester.');
      out.status = u.status;
    }
    var a = obj(u.away), away = {};
    onlyKeys(a, AWAY_KEYS, 'away.');
    var w = text('Where you will be', a.where, 200), o = text('Company or school', a.org, 200),
      ld = date('Leave date', a.leaveDate), rd = date('Return date', a.returnDate), dist = text('Distance from Columbia', a.distance, 200);
    if (w !== null) away.where = w;
    if (o !== null) away.org = o;
    if (ld !== null) away.leaveDate = ld;
    if (rd !== null) away.returnDate = rd;
    if (dist !== null) away.distance = dist;
    if (Object.keys(away).length) out.away = away;
    if (u.earlyAlum === true) out.earlyAlum = true;
    return out;
  }

  /** An update saved since the page loaded it (another tab, an officer, the brother): nothing is written. */
  function stale(officer) {
    var e = new Error(officer ? 'His update was saved again since this page opened (by him or another officer). Reload the page to see it. Nothing was saved.'
      : 'Your update was saved again since this page opened (in another tab, or by an officer). Reload the page to see it. Nothing was saved.');
    e.stale = true;
    throw e;
  }
  function stamp(u) { u = obj(u); return typeof u.submittedAt === 'string' ? u.submittedAt : null; }

  /**
   * Saves what the brother (or an officer for him) filled in, as ONE multi-path update.
   * parts: { record, profile, photo, update }. A part left out is not touched, and so is a field left out of a part;
   * a blank field removes its value. The update page sends only the boxes he changed since it loaded, so a newer value
   * saved meanwhile (an officer, the import, another tab) is never written over by a box he did not touch.
   * me: { uid, name }. When me.uid is not the brother, the update is marked as entered by that officer
   * (updateMarks/{term}/{uid}); a brother's own send never writes updateMarks. An update with a status gets statusAt:
   * the stored one when the status is the same as the stored update's, else now (submittedAt is always now).
   * loaded (optional): { update } as the page loaded it (or as its last send wrote it). The update is one answer and is
   * written whole, so when it is sent and the stored one is no longer that one (its submittedAt differs: saved in
   * another tab, or by an officer or the brother), nothing is written and the error carries stale: true.
   * Resolves { paths: [...], update (what was written to updates/{term}/{uid}, or null) }; rejects with an Error that
   * names the bad field, before anything is written.
   */
  function send(uid, term, parts, me, loaded) {
    try {
      if (!keyOk(uid)) bug('Brother is missing.');
      if (!TERM_RE.test(String(term))) bug('Term must be a code like F26.');
      if (!me || !keyOk(me.uid)) bug('Sign in again to send.');
      parts = obj(parts);
      onlyKeys(parts, PART_KEYS, '');
      if (parts.record !== undefined) onlyKeys(obj(parts.record), RECORD_KEYS, 'record.');
      if (parts.profile !== undefined) onlyKeys(obj(parts.profile), PROFILE_KEYS, 'profile.');
      var clean = {
        record: parts.record === undefined ? null : obj(parts.record),
        profile: parts.profile === undefined ? null : obj(parts.profile),
        photo: parts.photo === undefined ? undefined : (parts.photo === null ? null : photoPart(parts.photo)),
        update: parts.update === undefined ? null : cleanUpdate(parts.update)
      };
      var paths = {}, now = new Date().toISOString(), officer = me.uid !== uid;
      var source = (officer ? 'officer-update-' : 'update-') + term;
      var recBase = 'memberRecords/' + uid, profBase = 'memberProfiles/' + uid, photoPath = 'memberPhotos/' + uid;
      // Clean the field values first (they throw by name), then compare with what is stored.
      if (clean.record) RECORD_FIELDS.forEach(function (f) { if (own(clean.record, f[0]) && clean.record[f[0]] !== undefined) f[1](clean.record[f[0]]); });
      if (clean.profile) {
        PROFILE_FIELDS.forEach(function (f) { if (own(clean.profile, f[0]) && clean.profile[f[0]] !== undefined) f[1](clean.profile[f[0]]); });
        resumeLeaves({}, profBase, clean.profile, {}, true);
      }
      var upPath = 'updates/' + term + '/' + uid;
      return Promise.all([
        clean.record ? readStrict(recBase, 'your saved contact details') : null,
        clean.profile ? readStrict(profBase, 'your saved profile') : null,
        clean.photo !== undefined ? readStrict(photoPath, 'your saved photo') : null,
        clean.update ? readStrict(upPath, 'your saved update') : null
      ]).then(function (stored) {
        var rec = obj(stored[0]), prof = obj(stored[1]), ph = obj(stored[2]), was = obj(stored[3]);
        if (clean.update && loaded && own(loaded, 'update') && stamp(loaded.update) !== stamp(was)) stale(officer);
        if (clean.record && leaves(paths, recBase, RECORD_FIELDS, clean.record, rec)) {
          paths[recBase + '/updatedAt'] = now; paths[recBase + '/updatedBy'] = me.uid; paths[recBase + '/source'] = source;
        }
        if (clean.profile) {
          var n = leaves(paths, profBase, PROFILE_FIELDS, clean.profile, prof) + resumeLeaves(paths, profBase, clean.profile, prof);
          if (n) { paths[profBase + '/updatedAt'] = now; paths[profBase + '/updatedBy'] = me.uid; paths[profBase + '/source'] = source; }
        }
        if (clean.photo === null) { if (stored[2] !== null) paths[photoPath] = null; }
        else if (clean.photo && clean.photo.data !== ph.data) {
          paths[photoPath] = { data: clean.photo.data, w: clean.photo.w, h: clean.photo.h, bytes: clean.photo.bytes, createdAt: now, by: me.uid };
        }
        if (clean.update) {
          var up = clean.update; up.submittedAt = now;
          // statusAt: when his status answer last changed. The same status sent again (to fix a company name) keeps
          // the stored time, so OpsCore.statusesToApply never brings an old answer back over a newer hand change.
          if (up.status) {
            var since = typeof was.statusAt === 'string' && was.statusAt ? was.statusAt : was.submittedAt;
            up.statusAt = was.status === up.status && typeof since === 'string' && since ? since : now;
          }
          paths[upPath] = up;
          if (officer) {
            var marks = 'updateMarks/' + term + '/' + uid;
            paths[marks + '/enteredBy'] = me.uid;
            if (!isBlank(me.name)) paths[marks + '/enteredByName'] = String(me.name).slice(0, 200);
            paths[marks + '/enteredAt'] = now;
          }
        }
        var keys = Object.keys(paths), wrote = clean.update ? paths[upPath] : null;
        if (!keys.length) return { paths: [], update: null };
        return db().ref().update(paths).then(function () { return { paths: keys, update: wrote }; });
      });
    } catch (e) { return Promise.reject(e); }
  }

  /**
   * What is stored for one brother and term. Every part is {} when missing or when the rules refuse the read. A bad
   * brother key gives all {} and reads nothing (never a whole node); a bad or missing term gives {} for the update,
   * marks and window and reads none of them (updates/{uid} is not a term), while his info still loads.
   * opts.strict (the update page, whose boxes become what Send compares against): a refused or failed read, a bad
   * brother key or a bad term rejects instead, so a form is never shown blank where something is stored.
   */
  function load(uid, term, opts) {
    var strict = !!(opts && opts.strict);
    var t = TERM_RE.test(String(term)) ? term : null;
    if (strict && (!keyOk(uid) || !t)) return Promise.reject(new Error('The update to load is missing.'));
    if (!keyOk(uid)) return Promise.resolve({ record: {}, profile: {}, photo: {}, update: {}, marks: {}, windowRec: {} });
    var get = !strict ? read : function (path) {
      return db().ref(path).once('value').then(function (s) { return s.val(); }, function () {
        throw new Error('Could not read the saved update. Check your connection and try again.');
      });
    };
    return Promise.all([
      get('memberRecords/' + uid), get('memberProfiles/' + uid), get('memberPhotos/' + uid),
      t ? get('updates/' + t + '/' + uid) : null, t ? get('updateMarks/' + t + '/' + uid) : null, t ? get('updateWindows/' + t) : null
    ]).then(function (r) {
      return { record: obj(r[0]), profile: obj(r[1]), photo: obj(r[2]), update: obj(r[3]), marks: obj(r[4]), windowRec: obj(r[5]) };
    });
  }

  /**
   * Everything the officers' Brother updates screen needs for a term, by uid. Every part is {} when missing,
   * unreadable or the term is bad; denied lists the parts whose read was refused or failed (in the order below), so
   * the screen can say "cannot be read" instead of showing an empty list that looks real.
   */
  function loadTerm(term) {
    if (!TERM_RE.test(String(term))) return Promise.resolve({ updates: {}, marks: {}, records: {}, profiles: {}, earlyAlum: {}, windowRec: {}, denied: [] });
    var names = ['updates', 'marks', 'records', 'profiles', 'earlyAlum', 'windowRec'];
    var paths = ['updates/' + term, 'updateMarks/' + term, 'memberRecords', 'memberProfiles', 'earlyAlum/' + term, 'updateWindows/' + term];
    var refused = {};
    return Promise.all(paths.map(function (p, i) {
      return db().ref(p).once('value').then(function (s) { return s.val(); }, function () { refused[names[i]] = true; return null; });
    })).then(function (r) {
      var out = { denied: names.filter(function (n) { return refused[n]; }) };
      names.forEach(function (n, i) { out[n] = obj(r[i]); });
      return { updates: out.updates, marks: out.marks, records: out.records, profiles: out.profiles, earlyAlum: out.earlyAlum, windowRec: out.windowRec, denied: out.denied };
    });
  }

  /**
   * Opens the update window for a term on a day (YYYY-MM-DD, local midnight). The window of an earlier term that
   * is still open gets closesAtMs = this window's opening time, in the same update. When the term already has a
   * window that has not opened yet, a window set to close at its old opening time closes at the new one instead, so
   * the earlier window stays open until this one opens (a closing time already passed is never moved: that would
   * open the earlier window again). opensAtMs and closesAtMs are numbers because the rules compare them with the
   * server clock.
   */
  function openWindow(term, opensAt, me) {
    try {
      if (!TERM_RE.test(String(term))) bug('Term must be a code like F26.');
      var day = date('Opening day', opensAt);
      if (!day) fail('Opening day must be a date like 2027-01-15.');
      if (!me || !keyOk(me.uid)) bug('Sign in again to open the window.');
      var m = DATE_RE.exec(day), ms = new Date(+m[1], +m[2] - 1, +m[3]).getTime();
      return readStrict('updateWindows', 'the update windows').then(function (all) {
        all = obj(all);
        var u = {}, base = 'updateWindows/' + term;
        u[base + '/opensAt'] = day;
        u[base + '/opensAtMs'] = ms;
        u[base + '/createdBy'] = me.uid;
        if (!isBlank(me.name)) u[base + '/createdByName'] = String(me.name).slice(0, 200);
        u[base + '/createdAt'] = new Date().toISOString();
        if (obj(all[term]).closesAtMs !== undefined) u[base + '/closesAtMs'] = null;   // opening it again
        var oldMs = obj(all[term]).opensAtMs, now = Date.now();
        Object.keys(all).forEach(function (t) {
          var w = obj(all[t]);
          if (t === term || !TERM_RE.test(t) || typeof w.opensAtMs !== 'number' || w.opensAtMs > ms) return;
          if (w.closesAtMs === undefined) { u['updateWindows/' + t + '/closesAtMs'] = ms; return; }
          // Moving a window that has not opened yet: the earlier window it was going to close follows the new day.
          if (typeof oldMs === 'number' && w.closesAtMs === oldMs && oldMs > now && ms !== oldMs) u['updateWindows/' + t + '/closesAtMs'] = ms;
        });
        return db().ref().update(u).then(function () { return { paths: Object.keys(u) }; });
      });
    } catch (e) { return Promise.reject(e); }
  }

  global.PortalMembers = { load: load, send: send, openWindow: openWindow, loadTerm: loadTerm };
})(typeof window !== 'undefined' ? window : this);
