/**
 * FamilyTreeCore — pure helpers for the big/little family tree (no DOM, no
 * Firebase). The page stores facts (who is whose big) and this file turns them
 * into a drawing: families, rows per pledge class, a tidy layout, search and
 * the checks that keep the tree a tree. Tested in portal/ops-tests.html.
 *
 *   member = { id, name, roll, major, pledgeClass, bigId, big2Id, familyName,
 *              color, mark, linkedin, note, hasPhoto }
 *
 * Privacy: a member's standing (`status`: resigned / removed) and `note` are
 * officers-only. They are stored apart, under familyTree/private/{id}, because
 * every approved account can read familyTree/members. splitMember / mergeMember
 * move those two fields between the shapes; the page merges them back only for
 * officers.
 */
(function (global) {
  'use strict';

  var GREEK = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa', 'Lambda', 'Mu',
    'Nu', 'Xi', 'Omicron', 'Pi', 'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega'];

  /** Pledge classes in order: Alpha … Omega, then Beta Gamma … Beta Omega (the Brother List's names), then Gamma Gamma … */
  function classList(count) {
    var out = [], series = 0;
    while (out.length < count) {
      for (var i = 0; i < GREEK.length && out.length < count; i++) {
        if (series > 0 && i < 2) continue;              // the second series starts at Beta Gamma
        out.push(series === 0 ? GREEK[i] : GREEK[series] + ' ' + GREEK[i]);
      }
      series++;
    }
    return out;
  }
  var DEFAULT_CLASSES = classList(46);                  // Alpha … Beta Omega

  /**
   * Theta Tau's official signs of office (the letters after roll numbers in the
   * Brother List): a current holder signs X!, a past holder XX!, national (grand)
   * officers XXX! / XXXX!. member.offices = { regent: 'past', marshal: 'current' }.
   */
  var OFFICE_LEVELS = { current: [1, ''], past: [2, 'Past '], grand: [3, 'Grand '], pastGrand: [4, 'Past Grand '] };
  var OFFICES = [
    { key: 'regent', label: 'Regent', sign: 'X' },
    { key: 'vice_regent', label: 'Vice Regent', sign: 'Y' },
    { key: 'scribe', label: 'Scribe', sign: 'V' },
    { key: 'treasurer', label: 'Treasurer', sign: 'Z' },
    { key: 'corresponding_secretary', label: 'Corresponding Secretary', sign: 'R' },
    { key: 'marshal', label: 'Marshal', sign: 'W' },
    { key: 'inner_guard', label: 'Inner Guard', sign: 'T' },
    { key: 'outer_guard', label: 'Outer Guard', sign: 'U' }
  ];
  /** [{ sign: 'XX!', label: 'Past Regent' }, …] in official order. */
  function signs(offices) {
    var out = [];
    OFFICES.forEach(function (o) {
      var v = (offices || {})[o.key]; if (v === true) v = 'past';
      var lv = OFFICE_LEVELS[v]; if (!lv) return;
      var s = ''; for (var i = 0; i < lv[0]; i++) s += o.sign;
      out.push({ key: o.key, sign: s + '!', label: lv[1] + o.label });
    });
    return out;
  }
  /** 'UUXX' (as typed after a roll number) → { outer_guard: 'past', regent: 'past' }. */
  function parseSigns(text) {
    var out = {}, runs = String(text || '').toUpperCase().replace(/[^A-Z]/g, '').match(/(.)\1*/g) || [];
    runs.forEach(function (run) {
      var o = OFFICES.filter(function (x) { return x.sign === run.charAt(0); })[0];
      if (!o) return;
      var level = Object.keys(OFFICE_LEVELS).filter(function (k) { return OFFICE_LEVELS[k][0] === Math.min(run.length, 4); })[0];
      out[o.key] = level;
    });
    return out;
  }
  function signText(offices) { return signs(offices).map(function (s) { return s.sign; }).join(' '); }

  /** Standing in the chapter. Anyone not a brother any more stays in the tree (their littles keep their big) but is drawn in black. */
  var STATUSES = { '': 'Brother', resigned: 'Resigned', removed: 'Removed by Nationals' };

  /** The class after the last one in `classes` (so a new class is one tap). */
  function nextClass(classes) {
    var list = classes || DEFAULT_CLASSES;
    var all = classList(list.length + 24);
    var last = list[list.length - 1];
    var i = all.indexOf(last);
    return i === -1 ? all[list.length] : all[i + 1];
  }

  function classIndex(name, classes) {
    var i = (classes || DEFAULT_CLASSES).indexOf(name || '');
    return i === -1 ? (classes || DEFAULT_CLASSES).length : i;   // unknown classes sort last
  }

  // ── Structure ──

  /** Index members: byId, children per big, roots (no big, or big missing). */
  function index(members, classes) {
    var byId = {}, children = {}, list = [];
    Object.keys(members || {}).forEach(function (id) {
      var m = members[id]; if (!m) return;
      var c = Object.assign({ id: id }, m);
      byId[id] = c; list.push(c);
    });
    list.forEach(function (m) {
      var big = m.bigId && byId[m.bigId] ? m.bigId : '';
      m.bigId = big;
      if (m.big2Id && !byId[m.big2Id]) m.big2Id = '';
      if (big) (children[big] = children[big] || []).push(m.id);
    });
    var cmp = memberSorter(byId, classes);
    Object.keys(children).forEach(function (k) { children[k].sort(cmp); });
    var roots = list.filter(function (m) { return !m.bigId; }).map(function (m) { return m.id; }).sort(cmp);
    return { byId: byId, children: children, roots: roots, list: list };
  }

  function memberSorter(byId, classes) {
    return function (a, b) {
      var A = byId[a], B = byId[b];
      var d = classIndex(A.pledgeClass, classes) - classIndex(B.pledgeClass, classes);
      if (d) return d;
      d = (num(A.roll) || 1e9) - (num(B.roll) || 1e9);
      if (d) return d;
      return (A.name || '').localeCompare(B.name || '');
    };
  }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }

  /** Every member below `id` (littles, grand-littles …), not including id. */
  function descendants(idx, id) {
    var out = [], stack = (idx.children[id] || []).slice();
    while (stack.length) {
      var cur = stack.pop(); out.push(cur);
      stack = stack.concat(idx.children[cur] || []);
    }
    return out;
  }

  /** The root of the family `id` belongs to. */
  function rootOf(idx, id) {
    var cur = id, guard = 0;
    while (idx.byId[cur] && idx.byId[cur].bigId && guard++ < 1000) cur = idx.byId[cur].bigId;
    return cur;
  }

  /** True if making `bigId` the big of `id` would create a loop (someone their own ancestor). */
  function wouldCycle(idx, id, bigId) {
    if (!bigId || bigId === id) return bigId === id;
    var cur = bigId, guard = 0;
    while (cur && guard++ < 1000) {
      if (cur === id) return true;
      cur = idx.byId[cur] ? idx.byId[cur].bigId : '';
    }
    return false;
  }

  /**
   * True for a one-person "family": no big in the tree, no littles, and no co-big link either
   * way. They are not drawn as a family of their own but in a column to the right of the tree.
   */
  function isSingle(idx, id) {
    var m = idx.byId[id];
    if (!m || m.bigId || m.big2Id || (idx.children[id] || []).length) return false;
    return !idx.list.some(function (o) { return o.big2Id === id; });
  }
  /** The singles, in tree order (class, then roll, then name). */
  function singles(idx) {
    return idx.roots.filter(function (rid) { return isSingle(idx, rid); });
  }

  /**
   * Families: one per root, with a name (the root's familyName or "<root> family") and a colour.
   * One-person families are left out unless opts.withSingles (the person card still needs theirs).
   */
  function families(idx, opts) {
    var all = opts && opts.withSingles;
    return idx.roots.filter(function (rid) { return all || !isSingle(idx, rid); }).map(function (rid) {
      var r = idx.byId[rid];
      var ids = [rid].concat(descendants(idx, rid));
      return { rootId: rid, name: r.familyName || ((r.name || 'Unnamed') + ' family'), color: r.color || 'gold', ids: ids, size: ids.length };
    });
  }

  /** What a person's card shows: big, co-big, grand-big, littles, grand-littles, family. */
  function relations(idx, id) {
    var m = idx.byId[id]; if (!m) return null;
    var big = m.bigId ? idx.byId[m.bigId] : null;
    var littles = (idx.children[id] || []).map(function (k) { return idx.byId[k]; });
    var grand = [];
    littles.forEach(function (l) { (idx.children[l.id] || []).forEach(function (g) { grand.push(idx.byId[g]); }); });
    return {
      big: big, big2: m.big2Id ? idx.byId[m.big2Id] : null, grandBig: big && big.bigId ? idx.byId[big.bigId] : null,
      littles: littles, grandLittles: grand, rootId: rootOf(idx, id),
      twins: big ? (idx.children[big.id] || []).filter(function (k) { return k !== id; }).map(function (k) { return idx.byId[k]; }) : []
    };
  }

  // ── Layout ──
  // Rows are pledge classes (fixed y). Each family is a tidy tree packed left to
  // right with a per-row contour, so a big in Alpha whose little joined in Omega
  // stays in one column and nothing overlaps. Units: 1 = one node width.
  // One-person families (isSingle) go in a column right of every family, each on
  // their pledge class's row; two in the same class sit side by side.

  function layout(idx, classes, opts) {
    opts = opts || {};
    var gap = opts.gap || 0.25, familyGap = opts.familyGap || 0.9;
    var pos = {}, fams = families(idx), bounds = [];
    var cursor = 0, totalCont = {};
    fams.forEach(function (f) {
      var r = place(f.rootId);
      var shift = cursor;
      Object.keys(r.cont).forEach(function (row) {
        if (totalCont[row]) shift = Math.max(shift, totalCont[row][1] + familyGap - r.cont[row][0]);
      });
      var minX = Infinity, maxX = -Infinity;
      Object.keys(r.pos).forEach(function (id) {
        pos[id] = { x: r.pos[id] + shift, row: rowOf(id) };
        minX = Math.min(minX, pos[id].x); maxX = Math.max(maxX, pos[id].x);
      });
      Object.keys(r.cont).forEach(function (row) {
        var a = r.cont[row][0] + shift, b = r.cont[row][1] + shift;
        totalCont[row] = totalCont[row] ? [Math.min(totalCont[row][0], a), Math.max(totalCont[row][1], b)] : [a, b];
      });
      bounds.push({ rootId: f.rootId, name: f.name, color: f.color, minX: minX, maxX: maxX, size: f.size });
      cursor = maxX + 1;
    });
    var lone = singles(idx).sort(memberSorter(idx.byId, classes)), loneX = 0, perRow = {};   // the page may hand in unsorted roots
    if (lone.length) {
      var right = -Infinity;
      Object.keys(totalCont).forEach(function (row) { right = Math.max(right, totalCont[row][1]); });
      loneX = right === -Infinity ? 0 : right + familyGap + 0.5;
      lone.forEach(function (id) {
        var row = rowOf(id), n = perRow[row] || 0;
        pos[id] = { x: loneX + n * (1 + gap), row: row };
        perRow[row] = n + 1;
      });
    }
    var width = 0, maxRow = 0;
    Object.keys(pos).forEach(function (id) { width = Math.max(width, pos[id].x + 0.5); maxRow = Math.max(maxRow, pos[id].row); });
    return { pos: pos, families: bounds, singles: lone.length ? { ids: lone, x: loneX, topId: lone[0] } : null,
      width: width, rows: maxRow + 1 };

    function rowOf(id) { return classIndex(idx.byId[id].pledgeClass, classes); }

    function place(id) {
      var kids = idx.children[id] || [];
      var row = rowOf(id);
      if (!kids.length) {
        var c = {}; c[row] = [-0.5, 0.5];
        var p = {}; p[id] = 0;
        return { pos: p, cont: c };
      }
      var merged = {}, P = {}, first = null, last = null;
      kids.forEach(function (k) {
        var sub = place(k);
        var shift = 0;
        Object.keys(sub.cont).forEach(function (r2) {
          if (merged[r2]) shift = Math.max(shift, merged[r2][1] + gap - sub.cont[r2][0]);
        });
        Object.keys(sub.pos).forEach(function (sid) { P[sid] = sub.pos[sid] + shift; });
        Object.keys(sub.cont).forEach(function (r2) {
          var a = sub.cont[r2][0] + shift, b = sub.cont[r2][1] + shift;
          merged[r2] = merged[r2] ? [Math.min(merged[r2][0], a), Math.max(merged[r2][1], b)] : [a, b];
        });
        if (first === null) first = P[k];
        last = P[k];
      });
      var x = (first + last) / 2;
      // A little in the same class as their big sits beside, not under, them.
      if (merged[row]) x = Math.max(x, merged[row][1] + gap + 0.5);
      P[id] = x;
      merged[row] = merged[row] ? [Math.min(merged[row][0], x - 0.5), Math.max(merged[row][1], x + 0.5)] : [x - 0.5, x + 0.5];
      return { pos: P, cont: merged };
    }
  }

  // ── Search & validation ──

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  /** Members matching a query by name, roll number, major or class (best first). */
  function search(idx, q, limit) {
    var n = norm(q); if (!n) return [];
    var hits = idx.list.map(function (m) {
      var name = norm(m.name), full = norm((m.fullName || '') + ' ' + (m.nickname || '')), score = 0;
      if (name === n) score = 100;
      else if (name.indexOf(n) === 0) score = 80;
      else if (name.indexOf(n) !== -1) score = 60;
      else if (String(m.roll || '') === n) score = 90;
      else if (full.indexOf(n) !== -1) score = 55;
      else if (norm(m.major).indexOf(n) === 0) score = 30;
      else if (norm(m.pledgeClass) === n) score = 20;
      else if (n.split(' ').every(function (w) { return name.indexOf(w) !== -1 || full.indexOf(w) !== -1; })) score = 50;
      return { m: m, score: score };
    }).filter(function (h) { return h.score > 0; });
    hits.sort(function (a, b) { return b.score - a.score || (a.m.name || '').localeCompare(b.m.name || ''); });
    return hits.slice(0, limit || 12).map(function (h) { return h.m; });
  }

  /** Problems with a member record before it is saved. Returns [] when fine. */
  function validate(idx, id, m) {
    var errs = [];
    if (!m.name || !String(m.name).trim()) errs.push('A name is needed.');
    if (String(m.name || '').length > 80) errs.push('That name is too long.');
    if (m.roll !== '' && m.roll != null && (!/^\d{1,5}$/.test(String(m.roll)))) errs.push('Roll number must be a whole number.');
    if (m.bigId && !idx.byId[m.bigId]) errs.push('That big is not in the tree.');
    if (m.bigId && wouldCycle(idx, id, m.bigId)) errs.push('That would make someone their own big (a loop).');
    if (m.big2Id && m.big2Id === m.bigId) errs.push('Big and co-big are the same person.');
    if (m.big2Id && m.big2Id === id) errs.push('Someone cannot be their own co-big.');
    if (m.linkedin && !/^https:\/\/(www\.)?linkedin\.com\//.test(m.linkedin)) errs.push('LinkedIn link must start with https://www.linkedin.com/.');
    return errs;
  }

  /** Database keys and photo size limits, shared with the rules file. */
  var LIMITS = { nameChars: 80, photoChars: 90000, photoSide: 192, noteChars: 1000 };

  /** Cleaned record to store: trims strings, numbers roll, drops empty fields. */
  function cleanRecord(m) {
    var out = {
      name: String(m.name || '').trim(), pledgeClass: String(m.pledgeClass || '').trim(),
      major: String(m.major || '').trim(), bigId: m.bigId ? String(m.bigId) : '', big2Id: m.big2Id ? String(m.big2Id) : '',   // the rules want string ids
      linkedin: String(m.linkedin || '').trim(), note: String(m.note || '').trim(),
      familyName: String(m.familyName || '').trim(), color: m.color || ''
    };
    var r = parseInt(m.roll, 10); if (!isNaN(r)) out.roll = r;
    if (m.hasPhoto) out.hasPhoto = true;
    ['fullName', 'nickname', 'grad', 'minor', 'roles'].forEach(function (k) { out[k] = String(m[k] || '').trim(); });
    if (STATUSES[m.status] && m.status) out.status = m.status;
    var offices = {};
    OFFICES.forEach(function (o) { var v = (m.offices || {})[o.key]; if (OFFICE_LEVELS[v]) offices[o.key] = v; });
    if (Object.keys(offices).length) out.offices = offices;
    Object.keys(out).forEach(function (k) { if (out[k] === '' || out[k] === false) delete out[k]; });
    return out;
  }

  // ── Officers-only part: standing and notes ──

  /** Fields that live under familyTree/private/{id}, never under familyTree/members/{id}. */
  var PRIVATE_FIELDS = ['status', 'note'];
  function present(v) { return v !== '' && v != null && v !== false; }

  /**
   * One record → { member, priv }: `member` is what every approved account may read,
   * `priv` holds standing and note (null when there is neither).
   */
  function splitMember(m) {
    var member = {}, priv = {};
    m = m || {};
    Object.keys(m).forEach(function (k) { if (PRIVATE_FIELDS.indexOf(k) === -1) member[k] = m[k]; });
    PRIVATE_FIELDS.forEach(function (k) { if (present(m[k])) priv[k] = m[k]; });   // always status, then note
    return { member: member, priv: Object.keys(priv).length ? priv : null };
  }

  /** The record with its officers-only part put back. A value in `priv` wins over one inside the record. */
  function mergeMember(m, priv) {
    var out = Object.assign({}, m || {});
    PRIVATE_FIELDS.forEach(function (k) { if (priv && present(priv[k])) out[k] = priv[k]; });
    return out;
  }

  /** members map → { members, priv }: the public map and the officers-only map (only ids that have one). */
  function splitAll(members) {
    var out = { members: {}, priv: {} };
    Object.keys(members || {}).forEach(function (id) {
      if (!members[id]) return;
      var p = splitMember(members[id]);
      out.members[id] = p.member;
      if (p.priv) out.priv[id] = p.priv;
    });
    return out;
  }

  /** members map + officers-only map → merged records. Private entries without a member are dropped. */
  function mergeAll(members, priv) {
    var out = {};
    Object.keys(members || {}).forEach(function (id) {
      if (members[id]) out[id] = mergeMember(members[id], priv && priv[id]);
    });
    return out;
  }

  /**
   * What the page draws from: the public records, with standing and notes only when the
   * viewer is an officer and familyTree/private loaded (priv is null otherwise). Anything
   * private left inside a public record is ignored, so non-officers never see it.
   */
  function viewMembers(members, priv) {
    return mergeAll(splitAll(members).members, priv || null);
  }

  /**
   * "Officer" for the family tree: admin, anyone holding a position, or the `tree`
   * capability. Mirrors the familyTree/private and familyTree/history read rule.
   */
  function isOfficer(profile) {
    // The exec board: admins and holders of the tree capability. Chairs hold positions without it,
    // so they see the tree like any brother (owner's call, 2026-11-02). Same test as the
    // familyTree/private and familyTree/history .read rules.
    if (!profile) return false;
    if (profile.role === 'admin') return true;
    return !!(profile.perms && profile.perms.tree === true);
  }

  /**
   * What "Restore from a backup file" writes. Reads both file shapes: older files keep
   * status/note inside each member, newer ones keep them in a separate `private` map.
   * Returns { members: {id: public record}, priv: {id: {status, note}}, photoIds, privateCount, problems }.
   * Every record is cleaned; hasPhoto is true only when the file has that photo. `problems` lists
   * what the database rules would refuse (the restore is one write, so one bad record stops it all).
   */
  function restorePlan(seed) {
    seed = seed || {};
    var mem = seed.members || {}, ph = seed.photos || {}, extra = seed['private'] || {};
    var members = {}, priv = {}, problems = [];
    function hasData(id) { return !!(ph[id] && ph[id].data); }
    Object.keys(mem).forEach(function (id) {
      if (!mem[id] || typeof mem[id] !== 'object') return;
      var rec = cleanRecord(Object.assign(mergeMember(mem[id], extra[id]), { hasPhoto: hasData(id) }));
      var p = splitMember(rec), who = rec.name || id;
      if (/[.#$\[\]\/]/.test(id)) problems.push(who + ': the id "' + id + '" cannot be a database key.');
      if (!rec.name) problems.push(id + ': no name.');
      else if (rec.name.length > LIMITS.nameChars) problems.push(who + ': the name is longer than ' + LIMITS.nameChars + ' characters.');
      if (rec.linkedin && !/^https:\/\/(www\.)?linkedin\.com\//.test(rec.linkedin)) problems.push(who + ': the LinkedIn link is not a linkedin.com address.');
      if (rec.note && rec.note.length > LIMITS.noteChars) problems.push(who + ': the note is longer than ' + LIMITS.noteChars + ' characters.');
      members[id] = p.member;
      if (p.priv) priv[id] = p.priv;
    });
    Object.keys(ph).forEach(function (id) {
      if (members[id] && hasData(id) && (String(ph[id].data).length > LIMITS.photoChars || !/^data:image\/jpeg;base64,/.test(ph[id].data))) problems.push((members[id].name || id) + ': the photo is not a small JPEG.');
    });
    return { members: members, priv: priv, photoIds: Object.keys(ph).filter(function (id) { return members[id] && hasData(id); }),
      privateCount: Object.keys(priv).length, problems: problems };
  }

  /**
   * The backup file. Members never carry standing or notes. The officers-only part goes in a
   * separate `private` map only when o.includePrivate (an officer whose copy loaded); otherwise
   * the file has no `private` key at all.
   *   o = { members (merged records), photos, classes, includePrivate, exportedAt }
   */
  function backupFile(o) {
    var parts = splitAll(o.members);
    var out = { source: 'Brother Portal family tree backup', exportedAt: o.exportedAt || '', classes: o.classes || DEFAULT_CLASSES, members: parts.members };
    if (o.includePrivate) out['private'] = parts.priv;
    out.photos = o.photos || {};
    return out;
  }

  // ── A brother's own profile on his card (memberProfiles, sent on his semester update) ──
  // These three use OpsCore (rollKey, gradText, httpsUrl, linkedinUrl): every page and test that loads this file loads
  // ops-core.js first.

  /**
   * Ids grouped by roll number (OpsCore.rollKey: the first number, leading zeros and office signs dropped):
   * { '42': ['b'] }. rollOf(value) gives the roll to read; a value with no roll is left out.
   */
  function byRollKey(map, rollOf) {
    var out = {}, rk = global.OpsCore.rollKey;
    Object.keys(map || {}).forEach(function (id) {
      var v = map[id];
      if (!v || typeof v !== 'object') return;
      var r = rollOf(v);
      var key = typeof r === 'string' || typeof r === 'number' ? rk(r) : '';
      if (key) (out[key] = out[key] || []).push(id);
    });
    return out;
  }

  // Last names, to check that an account and a tree member with the same roll are the same man.
  var NAME_SUFFIXES = { jr: true, sr: true, ii: true, iii: true, iv: true };
  /** A name's words: lower case, accents and apostrophes dropped ("José O'Brien-Lee Jr." -> jose, obrien, lee, jr). */
  function nameWords(v) {
    var s = typeof v === 'string' ? v : '';
    if (typeof s.normalize === 'function') s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toLowerCase().replace(/['\u2019]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  }
  /** The last name in a name's words: the last word (Jr., Sr., II, III, IV skipped) of two or more, two letters at least; else ''. */
  function lastName(words) {
    var w = words.slice();
    while (w.length > 1 && NAME_SUFFIXES[w[w.length - 1]]) w.pop();
    var last = w.length > 1 ? w[w.length - 1] : '';
    return last.length > 1 ? last : '';
  }
  /**
   * Whether an account's name and a tree member's (name or fullName) can be the same man: they share a last name. The
   * account's last name is one of the tree name's or full name's words after the first, or the tree's last name is one
   * of the account name's words after the first. "Sam Rivera" agrees with "Samuel J. Rivera" and "Sam Rivera Garcia";
   * "Parker Pledge" does not agree with "Founder Twelve", "Sam Parker" does not agree with "Parker Pledge", and a first
   * name alone agrees with nobody.
   */
  function namesAgree(accountName, member) {
    var m = member && typeof member === 'object' ? member : {};
    var acc = nameWords(accountName), tName = nameWords(m.name), tFull = nameWords(m.fullName);
    var treeLater = tName.slice(1).concat(tFull.slice(1)), accLast = lastName(acc);
    if (accLast && treeLater.indexOf(accLast) !== -1) return true;
    return [lastName(tName), lastName(tFull)].some(function (w) { return w && acc.indexOf(w, 1) !== -1; });
  }

  /**
   * Tree member id -> account uid, matched by roll number: members is familyTree/members, directory is
   * directory/{uid} ({ name, rollNumber, status, ... }). Only a roll that exactly one account and exactly one tree
   * member hold matches, and only when their names agree (namesAgree). Pending and pledge accounts are left out: a
   * pledge has no roll number yet (what is in his box he typed, or the sign-up autofill guessed from his name). A
   * shared roll, no roll, or names that do not agree match nobody: the card then shows the tree's values only (never a
   * guess, so a typo in a roll never puts one man's profile on another man's card).
   */
  function profileUids(members, directory) {
    var dir = {}, out = {}, mem = members || {};
    Object.keys(directory || {}).forEach(function (uid) {
      var d = directory[uid];
      if (d && typeof d === 'object' && d.status !== 'pending' && d.status !== 'pnm') dir[uid] = d;
    });
    var accounts = byRollKey(dir, function (d) { return d.rollNumber; });
    var tree = byRollKey(mem, function (m) { return m.roll; });
    Object.keys(tree).forEach(function (key) {
      var id = tree[key][0], uid = accounts[key] && accounts[key][0];
      if (tree[key].length === 1 && accounts[key] && accounts[key].length === 1 && namesAgree(dir[uid].name, mem[id])) out[id] = uid;
    });
    return out;
  }

  /** The Me button: the id of the one tree member with this roll number whose name agrees with his (the same rule), or null. */
  function memberByRoll(members, rollNumber, name) {
    var key = typeof rollNumber === 'string' || typeof rollNumber === 'number' ? global.OpsCore.rollKey(rollNumber) : '';
    var ids = key ? byRollKey(members, function (m) { return m.roll; })[key] : null;
    return ids && ids.length === 1 && namesAgree(name, members[ids[0]]) ? ids[0] : null;
  }

  /**
   * What a person's card shows: the tree member's record with his profile's values over it where they are present
   * and valid: major, minor (text), graduation (a term code, in words: OpsCore.gradText), LinkedIn (linkedin.com
   * only), plus bio, technical societies and the resume link (https, and only while resumeBankOk is true). Name,
   * roll, class, family, offices, standing and notes always come from the tree. A bad LinkedIn left in the tree is
   * dropped too. profile null, undefined or junk: the tree's values. Changes neither argument.
   */
  function cardView(member, profile) {
    var C = global.OpsCore, out = Object.assign({}, member || {});
    var p = profile && typeof profile === 'object' ? profile : {};
    function text(v, max) { return typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : ''; }
    var major = text(p.major, 200), minor = text(p.minor, 200), grad = C.gradText(p.gradTerm), linkedin = C.linkedinUrl(p.linkedin);
    if (major) out.major = major;
    if (minor) out.minor = minor;
    if (grad) out.grad = grad;
    out.linkedin = linkedin || C.linkedinUrl(out.linkedin);
    out.bio = text(p.bio, 1000);
    out.societies = text(p.societies, 1000);
    out.resumeUrl = p.resumeBankOk === true ? C.httpsUrl(p.resumeUrl) : '';
    return out;
  }

  /** Counts for the summary line: members, families, classes, photos. */
  function stats(idx, classes) {
    var fams = families(idx), photos = 0, cls = {};
    idx.list.forEach(function (m) { if (m.hasPhoto) photos++; if (m.pledgeClass) cls[m.pledgeClass] = true; });
    return { members: idx.list.length, families: fams.length, singles: singles(idx).length, classes: Object.keys(cls).length, photos: photos,
      largest: fams.reduce(function (a, f) { return !a || f.size > a.size ? f : a; }, null) };
  }

  /**
   * How much one wheel event zooms the tree: a factor for the page's zoomAt (above 1 zooms in).
   * The step follows how far the wheel or the fingers moved. A trackpad sends dozens of tiny
   * events a second, so a fixed step per event (it was 15%) made it fly.
   * Distances are counted in pixels: a line is 33 (Chrome's own 100 px a 3-line notch) and a page
   * 800. Firefox rarely reports lines here: the page reads deltaY before deltaMode, which makes
   * Firefox convert lines to pixels itself.
   *   Scrolling: 0.2% a pixel, at most 50 px an event, so one wheel notch (100 px in Chrome on
   *   Windows) is about 10% and a trackpad swipe of 600 px about 3x.
   *   A plain notched mouse on a Mac: Chrome and Safari report a slow notch as 4.000244140625 px
   *   (0.1 line x 40) and faster spins as whole multiples of it. Those count 12 times over, so a
   *   slow click is also about 10% instead of 0.8% (Mapbox spots Mac wheels by the same number).
   *   Trackpads and smooth-scrolling mice never send those exact values.
   *   Pinch: browsers send a trackpad pinch as wheel events with ctrlKey. Chrome's deltaY is
   *   -100 x ln(pinch scale), so exp(-deltaY / 100) follows the fingers. At most 10% an event,
   *   which also keeps Ctrl + wheel at one notch's 10%.
   */
  var WHEEL = { linePx: 33, pagePx: 800, macNotchPx: 4.000244140625, macNotchTimes: 12, scrollPerPx: 0.002, scrollMaxPx: 50,
    pinchPerPx: 0.01, pinchMax: 0.1 };
  function wheelZoom(deltaY, deltaMode, ctrlKey) {
    var d = Number(deltaY) || 0;
    if (deltaMode === 1) d *= WHEEL.linePx; else if (deltaMode === 2) d *= WHEEL.pagePx;
    else if (!ctrlKey && d % WHEEL.macNotchPx === 0) d *= WHEEL.macNotchTimes;
    var k = ctrlKey ? Math.max(-WHEEL.pinchMax, Math.min(WHEEL.pinchMax, -d * WHEEL.pinchPerPx))
      : -Math.max(-WHEEL.scrollMaxPx, Math.min(WHEEL.scrollMaxPx, d)) * WHEEL.scrollPerPx;
    return k ? Math.exp(k) : 1;
  }

  global.FamilyTreeCore = {
    WHEEL: WHEEL, wheelZoom: wheelZoom,
    GREEK: GREEK, DEFAULT_CLASSES: DEFAULT_CLASSES, LIMITS: LIMITS, OFFICES: OFFICES, OFFICE_LEVELS: OFFICE_LEVELS, STATUSES: STATUSES,
    classList: classList, nextClass: nextClass, classIndex: classIndex, signs: signs, signText: signText, parseSigns: parseSigns,
    index: index, descendants: descendants, rootOf: rootOf, wouldCycle: wouldCycle, families: families, isSingle: isSingle, singles: singles, relations: relations,
    layout: layout, search: search, validate: validate, cleanRecord: cleanRecord, stats: stats,
    PRIVATE_FIELDS: PRIVATE_FIELDS, splitMember: splitMember, mergeMember: mergeMember, splitAll: splitAll, mergeAll: mergeAll,
    viewMembers: viewMembers, isOfficer: isOfficer, restorePlan: restorePlan, backupFile: backupFile,
    namesAgree: namesAgree, profileUids: profileUids, memberByRoll: memberByRoll, cardView: cardView
  };
})(typeof window !== 'undefined' ? window : this);
