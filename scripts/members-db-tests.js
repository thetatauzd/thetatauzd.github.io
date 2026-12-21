#!/usr/bin/env node
/**
 * Runs the real portal/js/members-db.js (PortalMembers, with the real OpsCore) against an in-memory stand-in for
 * firebase.database(): multi-path update with ancestor-path refusal, undefined and empty values refused, and
 * paths whose read is denied. Checks that send writes exactly the expected paths and shapes, that a brother's own
 * send never touches updateMarks, that an officer's adds the entered-by marks, that the photo is written only when
 * it changed, that a bad field refuses the whole send by name, that load survives denied reads, and that
 * openWindow closes the previous open window.
 * Never touches the live database. Every name is invented.
 * Usage: node scripts/members-db-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK — ' + name); }
  else { fail++; console.log('FAIL — ' + name + '\n  got  ' + g + '\n  want ' + w); }
}

// ── An in-memory firebase.database(): once, push, update and set on plain paths. Like Firebase, it refuses
// undefined and a key path longer than 768 bytes, drops nulls and empty objects, drops empty path segments
// ('rosterByName/' is 'rosterByName'), and refuses an update where one path is an ancestor of another. ──
var store = {};
var pushes = 0;
var denied = [];      // paths whose read the rules refuse
var updates = [];     // every multi-path update sent, as { path: value }
var reads = [];       // every path read with once()
function parts(p) { return String(p || '').split('/').filter(Boolean); }
function clean(v, where) {
  if (Buffer.byteLength(String(where), 'utf8') > 768) throw new Error('key path longer than 768 bytes at ' + String(where).slice(0, 40) + '...');
  if (v === undefined) throw new Error('undefined value at ' + where + ' (Firebase refuses it)');
  if (v === null || typeof v !== 'object') return v;
  var out = {}, any = false;
  Object.keys(v).forEach(function (k) {
    var c = clean(v[k], where + '/' + k);
    if (c !== null) { out[k] = c; any = true; }
  });
  return any ? out : null;
}
function read(p) {
  var cur = store, ps = parts(p);
  for (var i = 0; i < ps.length; i++) { if (cur == null) return null; cur = cur[ps[i]]; }
  return cur === undefined ? null : JSON.parse(JSON.stringify(cur));
}
function write(p, v) {
  var cur = store, ps = parts(p), last = ps[ps.length - 1];
  for (var i = 0; i < ps.length - 1; i++) { if (cur[ps[i]] == null) cur[ps[i]] = {}; cur = cur[ps[i]]; }
  var c = clean(v, p);
  if (c === null) delete cur[last]; else cur[last] = c;
}
function ref(p) {
  p = p || '';
  return {
    once: function () {
      reads.push(parts(p).join('/'));
      if (denied.some(function (d) { var q = parts(p).join('/'); return q === d || q.indexOf(d + '/') === 0 || d.indexOf(q + '/') === 0 && q === ''; })) return Promise.reject(new Error('PERMISSION_DENIED: ' + p));
      var v = read(p); return Promise.resolve({ val: function () { return v; }, exists: function () { return v !== null; } }); },
    push: function () { return { key: 'k' + (++pushes) }; },
    update: function (u) {
      var full = Object.keys(u).map(function (k) { return parts((p ? p + '/' : '') + k).join('/'); });
      var sorted = full.slice().sort();
      for (var i = 0; i + 1 < sorted.length; i++) {
        var a = sorted[i], b = sorted[i + 1];
        if (a === b || a === '' || b.indexOf(a + '/') === 0) throw new Error('Reference.update failed: path /' + a + ' is an ancestor of /' + b);
      }
      Object.keys(u).forEach(function (k, j) { clean(u[k], full[j]); });
      updates.push(JSON.parse(JSON.stringify(u, function (k, v) { return v === undefined ? '__undef' : v; })));   // all or nothing, like Firebase
      Object.keys(u).forEach(function (k) { write((p ? p + '/' : '') + k, u[k]); });
      return Promise.resolve();
    },
    set: function (v) { write(p, v); return Promise.resolve(); }
  };
}

var sandbox = { console: console, Date: Date, JSON: JSON, Math: Math, Object: Object, Array: Array, String: String, Number: Number, RegExp: RegExp, Promise: Promise, Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt };
sandbox.window = sandbox;
sandbox.firebase = { database: function () { return { ref: ref }; } };
var context = vm.createContext(sandbox);
function load(rel) { vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), context, { filename: rel }); }
load('portal/js/ops-core.js');
load('portal/js/members-db.js');
var M = sandbox.PortalMembers;

// ── Fixtures (invented people) ──
var BR = { uid: 'BR1', name: 'Rowan Vale' };
var OFF = { uid: 'OFF', name: 'Test Officer' };
var JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
var JPEG2 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgAB';
var PHOTO = { data: JPEG, w: 192, h: 192, bytes: 30 };
function reset() { store = {}; denied = []; updates = []; reads = []; }
function lastUpdate() { return updates.length ? updates[updates.length - 1] : null; }
function sorted(o) { return Object.keys(o || {}).sort(); }
function send(uid, parts, me) { return M.send(uid, 'F26', parts, me).then(function (r) { return r; }, function (e) { return { error: String(e && e.message || e) }; }); }
function full() {
  return {
    record: { gpa: '3.5', phone: '(803) 555-0101', personalEmail: 'rowan@example.com', schoolEmail: 'rv@example.com', birthday: '2004-02-29' },
    profile: { major: 'Mechanical Engineering', minor: '', gradTerm: 'Spring 2028', bio: 'Hello', linkedin: 'linkedin.com/in/rowan', societies: 'ASME', resumeBankOk: true, resumeUrl: 'drive.example.com/r1' },
    photo: PHOTO,
    update: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' } }
  };
}

Promise.resolve()
  // ── 1. A brother's own send ──
  .then(function () { reset(); return send('BR1', full(), BR); })
  .then(function (r) {
    var u = lastUpdate();
    eq('brother send: writes the record leaves, the profile leaves, the photo and the update, and nothing else',
      sorted(u).filter(function (k) { return !/\/(updatedAt|updatedBy|source)$/.test(k); }),
      ['memberPhotos/BR1', 'memberProfiles/BR1/bio', 'memberProfiles/BR1/gradTerm', 'memberProfiles/BR1/linkedin', 'memberProfiles/BR1/major', 'memberProfiles/BR1/resumeBankOk',
       'memberProfiles/BR1/resumeUrl', 'memberProfiles/BR1/societies', 'memberRecords/BR1/birthday', 'memberRecords/BR1/gpa', 'memberRecords/BR1/personalEmail',
       'memberRecords/BR1/phone', 'memberRecords/BR1/schoolEmail', 'updates/F26/BR1']);
    eq('brother send: never touches updateMarks', sorted(u).filter(function (k) { return k.indexOf('updateMarks') === 0; }), []);
    eq('brother send: stored shapes (gpa a number, term code, https links, blank minor not stored)',
      [read('memberRecords/BR1/gpa'), read('memberProfiles/BR1/gradTerm'), read('memberProfiles/BR1/linkedin'), read('memberProfiles/BR1/resumeUrl'), read('memberProfiles/BR1/resumeBankOk'), read('memberProfiles/BR1/minor')],
      [3.5, 'S28', 'https://www.linkedin.com/in/rowan', 'https://drive.example.com/r1', true, null]);
    eq('brother send: author stamps are the writer uid', [read('memberRecords/BR1/updatedBy'), read('memberProfiles/BR1/updatedBy'), read('memberPhotos/BR1/by')], ['BR1', 'BR1', 'BR1']);
    eq('brother send: the photo shape', sorted(read('memberPhotos/BR1')), ['by', 'bytes', 'createdAt', 'data', 'h', 'w']);
    var up = read('updates/F26/BR1');
    eq('brother send: the update has status, away, submittedAt and no earlyAlum', [up.status, sorted(up.away), typeof up.submittedAt, 'earlyAlum' in up], ['coop', ['distance', 'leaveDate', 'org', 'returnDate', 'where'], 'string', false]);
    eq('brother send: result lists the paths', r.paths.length, Object.keys(u).length);
  })
  // ── 2. The photo is written only when it changed ──
  .then(function () { return send('BR1', { photo: PHOTO }, BR); })
  .then(function () { eq('photo: the same picture sent again writes nothing', updates.length, 1); return send('BR1', { photo: { data: JPEG2, w: 10, h: 10, bytes: 9 } }, BR); })
  .then(function () { eq('photo: a different picture writes memberPhotos/BR1 only', [updates.length, sorted(lastUpdate())], [2, ['memberPhotos/BR1']]); return send('BR1', { photo: null }, BR); })
  .then(function () { eq('photo: null removes it', [sorted(lastUpdate()), read('memberPhotos/BR1')], [['memberPhotos/BR1'], null]); return send('BR1', { photo: null }, BR); })
  .then(function () { eq('photo: removing a photo that is not stored writes nothing', updates.length, 3); })
  // ── 3. An unchanged record writes nothing; a change writes only the changed leaf and the stamps ──
  .then(function () { return send('BR1', { record: full().record, profile: full().profile }, BR); })
  .then(function () { eq('unchanged: the same record and profile sent again write nothing', updates.length, 3); return send('BR1', { record: { phone: '803-555-0199' } }, BR); })
  .then(function () { eq('changed: one field writes that leaf and the stamps', sorted(lastUpdate()), ['memberRecords/BR1/phone', 'memberRecords/BR1/source', 'memberRecords/BR1/updatedAt', 'memberRecords/BR1/updatedBy']); })
  // ── 4. Blank fields remove stored values and write nothing when nothing is stored ──
  .then(function () { return send('BR1', { record: { gpa: '', birthday: '' }, profile: { bio: '', minor: '' } }, BR); })
  .then(function () {
    var u = lastUpdate();
    eq('blank: removes stored gpa, birthday and bio with null', [u['memberRecords/BR1/gpa'], u['memberRecords/BR1/birthday'], u['memberProfiles/BR1/bio']], [null, null, null]);
    eq('blank: a blank minor that is not stored is left out (no null leaf)', 'memberProfiles/BR1/minor' in u, false);
  })
  // ── 5. Resume bank ──
  .then(function () { return send('BR1', { profile: { resumeBankOk: false, resumeUrl: read('memberProfiles/BR1/resumeUrl') } }, BR); })
  .then(function (r) {
    eq('resume: unticking while sending the stored link back is accepted', r.error, undefined);
    var u = lastUpdate();
    eq('resume: unticking the bank writes resumeUrl null in the same update', [u['memberProfiles/BR1/resumeBankOk'], u['memberProfiles/BR1/resumeUrl'], 'memberProfiles/BR1/resumeUrl' in u], [false, null, true]);
    eq('resume: nothing of the link is stored after', [read('memberProfiles/BR1/resumeUrl'), read('memberProfiles/BR1/resumeBankOk')], [null, false]);
    return send('BR1', { profile: { resumeBankOk: false, resumeUrl: 'https://drive.example.com/r9' } }, BR);
  }).then(function (r) { eq('resume: a new link typed with the bank unticked is refused, not dropped', [/Tick OK for the resume bank/.test(r.error || ''), updates.length], [true, 6]); return send('BR1', { profile: { resumeBankOk: true, resumeUrl: 'http://drive.example.com/r9' } }, BR); })
  .then(function () { eq('resume: ticking with a link stores https', [read('memberProfiles/BR1/resumeUrl'), read('memberProfiles/BR1/resumeBankOk')], ['https://drive.example.com/r9', true]); return send('BR1', { profile: { resumeBankOk: true, resumeUrl: '' } }, BR); })
  .then(function () { eq('resume: ticked with the link cleared removes the link', [read('memberProfiles/BR1/resumeUrl'), read('memberProfiles/BR1/resumeBankOk')], [null, true]); })
  // ── 6. An officer enters it for the brother ──
  .then(function () { reset(); return send('BR2', { record: { phone: '803-555-0102' }, update: { status: 'active', earlyAlum: true } }, OFF); })
  .then(function () {
    var u = lastUpdate();
    eq('officer send: adds the entered-by marks in updateMarks', [u['updateMarks/F26/BR2/enteredBy'], u['updateMarks/F26/BR2/enteredByName'], typeof u['updateMarks/F26/BR2/enteredAt']], ['OFF', 'Test Officer', 'string']);
    eq('officer send: the stamps carry the officer uid and the update the early alumnus request', [read('memberRecords/BR2/updatedBy'), read('updates/F26/BR2/earlyAlum'), read('updates/F26/BR2/status')], ['OFF', true, 'active']);
    eq('officer send: no marks other than the entered-by ones', sorted(u).filter(function (k) { return k.indexOf('updateMarks') === 0; }), ['updateMarks/F26/BR2/enteredAt', 'updateMarks/F26/BR2/enteredBy', 'updateMarks/F26/BR2/enteredByName']);
    store.updateMarks.F26.BR2.appliedAt = '2026-12-20T00:00:00.000Z';
    return send('BR2', { update: { status: 'alumnus' } }, OFF);
  }).then(function () { eq('officer send: an existing applied mark survives a later send', read('updateMarks/F26/BR2/appliedAt'), '2026-12-20T00:00:00.000Z'); })
  // ── 7. A bad field refuses the whole send, by name, before any write ──
  .then(function () {
    var bad = [
      ['LinkedIn', { profile: { linkedin: 'https://example.com/in/x' } }, /LinkedIn/],
      ['LinkedIn scheme', { profile: { linkedin: 'javascript:alert(1)' } }, /LinkedIn/],
      ['resume scheme', { profile: { resumeBankOk: true, resumeUrl: 'ftp://x.example.com/r' } }, /Resume/],
      // Links the card and the Resume bank could not show (OpsCore.httpsUrl, linkedinUrl): refused here, not saved and dropped later.
      ['resume port', { profile: { resumeBankOk: true, resumeUrl: 'https://portfolio.example.com:8443/cv.pdf' } }, /Resume link/],
      ['resume user part', { profile: { resumeBankOk: true, resumeUrl: 'https://riley@portfolio.example.com/cv.pdf' } }, /Resume link/],
      ['resume underscore host', { profile: { resumeBankOk: true, resumeUrl: 'https://my_portfolio.example.com/cv.pdf' } }, /Resume link/],
      ['resume accented host', { profile: { resumeBankOk: true, resumeUrl: 'https://résumé.example.com/cv.pdf' } }, /Resume link/],
      ['resume trailing dot', { profile: { resumeBankOk: true, resumeUrl: 'https://example.com./cv.pdf' } }, /Resume link/],
      ['resume backslash', { profile: { resumeBankOk: true, resumeUrl: 'https://example.com/a\\b.pdf' } }, /Resume link/],
      ['LinkedIn backslash', { profile: { linkedin: 'https://www.linkedin.com/in/riley\\sample' } }, /LinkedIn/],
      ['graduation', { profile: { gradTerm: 'someday' } }, /Graduation/],
      ['gpa high', { record: { gpa: '4.5' } }, /GPA/],
      ['gpa text', { record: { gpa: 'abc' } }, /GPA/],
      ['birthday', { record: { birthday: '03/09/2004' } }, /Birthday/],
      ['birthday not real', { record: { birthday: '2004-02-31' } }, /Birthday/],
      ['leave date', { update: { status: 'coop', away: { leaveDate: 'Jan 5' } } }, /Leave date/],
      ['status', { update: { status: 'pnm' } }, /status/],
      ['phone long', { record: { phone: new Array(202).join('9') } }, /Phone/],
      ['photo not jpeg', { photo: { data: 'data:image/png;base64,AAAA', w: 1, h: 1, bytes: 1 } }, /Photo/],
      ['photo size', { photo: { data: 'data:image/jpeg;base64,' + new Array(90001).join('A'), w: 1, h: 1, bytes: 1 } }, /Photo/],
      // A value a spreadsheet would run goes nowhere near the Brother List: refused here, by name.
      ['major formula', { profile: { major: '=IMPORTDATA("https://example.com/x")' } }, /^Major looks like a spreadsheet formula\. Take out the =, \+, - or @ at the start\.$/],
      ['minor formula', { profile: { minor: '+SUM(1,2)' } }, /^Minor looks like a spreadsheet formula/],
      ['phone formula', { record: { phone: '=HYPERLINK("https://example.com","call")' } }, /^Phone looks like a spreadsheet formula/],
      ['school email formula', { record: { schoolEmail: '@x' } }, /^School email looks like a spreadsheet formula/],
      ['personal email formula', { record: { personalEmail: '-cmd@example.com' } }, /^Personal email looks like a spreadsheet formula/],
      ['gpa two commas', { record: { gpa: '3,5,1' } }, /GPA/]
    ];
    return bad.reduce(function (p, b) {
      return p.then(function () {
        reset(); var before = updates.length;
        var parts = full(); Object.keys(b[1]).forEach(function (k) { parts[k] = b[1][k]; });
        return send('BR1', parts, BR).then(function (r) { eq('bad field refuses the whole send, naming it: ' + b[0], [b[2].test(r.error || ''), updates.length - before, store], [true, 0, {}]); });
      });
    }, Promise.resolve());
  })
  .then(function () {
    // A link stored before this check (the card never showed it): unticking with it still in the box removes it.
    reset(); store.memberProfiles = { BR1: { resumeBankOk: true, resumeUrl: 'https://portfolio.example.com:8443/cv.pdf' } };
    return send('BR1', { profile: { resumeBankOk: false, resumeUrl: 'https://portfolio.example.com:8443/cv.pdf' } }, BR);
  })
  .then(function (r) {
    eq('resume: an old link the site cannot show is removed when he unticks the bank, not refused', [r.error, read('memberProfiles/BR1/resumeUrl'), read('memberProfiles/BR1/resumeBankOk')], [undefined, null, false]);
    return send('BR1', { profile: { resumeBankOk: true, resumeUrl: 'https://portfolio.example.com:8443/cv.pdf' } }, BR);
  })
  .then(function (r) {
    eq('resume: ticking the bank with that link again is refused and names the resume link', /Resume link/.test(r.error || ''), true);
    store.memberProfiles = { BR1: { resumeBankOk: true, resumeUrl: 'https://portfolio.example.com:8443/cv.pdf' } };
    return send('BR1', { profile: { resumeBankOk: false, resumeUrl: 'https://drive.example.com/new' } }, BR);
  })
  .then(function (r) { eq('resume: with such an old link stored, a new link typed with the bank unticked still says to tick OK', /Tick OK for the resume bank/.test(r.error || ''), true); })
  .then(function () { reset(); return send('BR1', { update: {} }, BR); })
  .then(function (r) { eq('an update without a status is accepted (pledges), writes submittedAt only', [r.error, Object.keys(read('updates/F26/BR1') || {})], [undefined, ['submittedAt']]); return send('BR1', { update: { status: 'pnm' } }, BR); })
  .then(function (r) { eq('a pnm status is still refused', /status/.test(r.error || ''), true); return send('../x', { record: {} }, BR); })
  .then(function (r) { eq('a brother key with a slash is refused', !!r.error, true); return M.send('BR1', 'fall', {}, BR).then(null, function (e) { return { error: e.message }; }); })
  .then(function (r) { eq('a term that is not a code is refused', /Term/.test(r.error || ''), true); })
  // ── 7b. statusAt: when his status answer last changed (OpsCore.statusesToApply counts from it, so a re-send that only
  // fixes his company name never brings an old answer back over a newer hand change) ──
  .then(function () { reset(); return send('BR1', { update: { status: 'coop', away: { org: 'Example Works' } } }, BR); })
  .then(function () {
    var up = read('updates/F26/BR1') || {};
    eq('statusAt: a first send stamps statusAt with submittedAt', [typeof up.statusAt, up.statusAt === up.submittedAt], ['string', true]);
    store.updates.F26.BR1.statusAt = '2026-12-10T15:00:00.000Z'; store.updates.F26.BR1.submittedAt = '2026-12-10T15:00:00.000Z';
    return send('BR1', { update: { status: 'coop', away: { org: 'Example Works LLC' } } }, BR);
  }).then(function () {
    var up = read('updates/F26/BR1') || {};
    eq('statusAt: the same status sent again (fixing the company name) keeps the old statusAt; submittedAt is new',
      [up.statusAt, up.submittedAt !== '2026-12-10T15:00:00.000Z', up.away && up.away.org], ['2026-12-10T15:00:00.000Z', true, 'Example Works LLC']);
    return send('BR1', { update: { status: 'abroad' } }, OFF);
  }).then(function () {
    var up = read('updates/F26/BR1') || {};
    eq('statusAt: a changed status (here entered by an officer) stamps a new statusAt', [up.statusAt === up.submittedAt, up.statusAt !== '2026-12-10T15:00:00.000Z'], [true, true]);
    store.updates.F26.BR1 = { status: 'abroad', submittedAt: '2026-12-11T15:00:00.000Z' };   // stored before statusAt existed
    return send('BR1', { update: { status: 'abroad' } }, BR);
  }).then(function () {
    eq('statusAt: a stored update without statusAt counts from its submittedAt when the status is the same', read('updates/F26/BR1/statusAt'), '2026-12-11T15:00:00.000Z');
    return send('BR1', { update: {} }, BR);
  }).then(function () {
    eq('statusAt: an update without a status (a pledge) has no statusAt', 'statusAt' in (read('updates/F26/BR1') || {}), false);
    reset(); denied = ['updates'];
    return send('BR1', { update: { status: 'coop' } }, BR);
  }).then(function (r) {
    eq('statusAt: his saved update cannot be read: refused by name, nothing written', [/your saved update/.test(r.error || ''), updates.length], [true, 0]);
    denied = [];
  })
  // ── 7c. Values that only look odd are kept: a + phone, a lone dash, = or + inside an email; a comma GPA (a phone set
  // to a region that writes decimals with a comma shows no point on its number pad) ──
  .then(function () { reset(); return send('BR1', { record: { phone: '+1 (803) 555-0199', personalEmail: 'a=b+c@example.com', gpa: '3,5' }, profile: { minor: '-', major: 'C++ and Systems' } }, BR); })
  .then(function (r) {
    eq('kept: a + phone, = and + inside an email, a lone dash, + inside a major; 3,5 is the GPA 3.5',
      [r.error, read('memberRecords/BR1/phone'), read('memberRecords/BR1/personalEmail'), read('memberProfiles/BR1/minor'), read('memberProfiles/BR1/major'), read('memberRecords/BR1/gpa')],
      [undefined, '+1 (803) 555-0199', 'a=b+c@example.com', '-', 'C++ and Systems', 3.5]);
    return Promise.all([',5', '3,50', '4,0'].map(function (g) { reset(); return send('BR' + g.length, { record: { gpa: g } }, { uid: 'BR' + g.length, name: 'X' }).then(function (x) { return x.error || read('memberRecords/BR' + g.length + '/gpa'); }); }));
  })
  .then(function (r) { eq('a comma GPA: ,5 is 0.5, 3,50 is 3.5, 4,0 is 4', r, [0.5, 3.5, 4]); })
  // ── 8. Normalising ──
  .then(function () { reset(); return send('BR1', { profile: { linkedin: 'HTTP://m.LinkedIn.com/in/rowan?x=1', gradTerm: 'May 2028' }, record: { gpa: 4, phone: '  803 555  ' } }, BR); })
  .then(function () {
    eq('normalise: LinkedIn http and m. become https www, host lower-case', read('memberProfiles/BR1/linkedin'), 'https://www.linkedin.com/in/rowan?x=1');
    eq('normalise: graduation words become a term code; gpa 4 and trimmed phone', [read('memberProfiles/BR1/gradTerm'), read('memberRecords/BR1/gpa'), read('memberRecords/BR1/phone')], ['S28', 4, '803 555  '.trim()]);
    return send('BR1', { profile: { linkedin: 'de.linkedin.com/in/rowan' } }, BR);
  }).then(function () { eq('normalise: a country host becomes www', read('memberProfiles/BR1/linkedin'), 'https://www.linkedin.com/in/rowan'); })
  // ── 9. Fresh record with only blanks writes no leaves (no null to a record that does not exist) ──
  .then(function () { reset(); return send('BR3', { record: { gpa: '', phone: '' }, profile: { bio: '' }, update: { status: 'active' } }, { uid: 'BR3', name: 'Self' }); })
  .then(function () { eq('blank on nothing stored: only the update path is written', sorted(lastUpdate()), ['updates/F26/BR3']); })
  // ── 10. load ──
  .then(function () {
    reset();
    store = { memberRecords: { BR1: { phone: '1' } }, memberProfiles: { BR1: { major: 'x' } }, updates: { F26: { BR1: { status: 'active', submittedAt: 't' } } }, updateWindows: { F26: { opensAt: '2026-12-01', opensAtMs: 1 } } };
    return M.load('BR1', 'F26');
  }).then(function (r) {
    eq('load: returns each part and {} for the missing ones', r, { record: { phone: '1' }, profile: { major: 'x' }, photo: {}, update: { status: 'active', submittedAt: 't' }, marks: {}, windowRec: { opensAt: '2026-12-01', opensAtMs: 1 } });
    denied = ['memberRecords', 'updateMarks', 'updateWindows'];
    return M.load('BR1', 'F26');
  }).then(function (r) {
    eq('load: a denied read gives {} and never rejects', [r.record, r.marks, r.windowRec, r.profile.major], [{}, {}, {}, 'x']);
    denied = ['memberRecords', 'memberProfiles', 'memberPhotos', 'updates', 'updateMarks', 'updateWindows'];
    return M.load('BR1', 'F26');
  }).then(function (r) { eq('load: everything denied gives all {}', r, { record: {}, profile: {}, photo: {}, update: {}, marks: {}, windowRec: {} }); })
  // ── 11. loadTerm ──
  .then(function () {
    reset();
    store = { updates: { F26: { BR1: { status: 'active' } } }, updateMarks: { F26: { BR1: { enteredBy: 'OFF' } } }, memberRecords: { BR1: { phone: '1' } }, memberProfiles: { BR1: { major: 'x' } }, earlyAlum: { F26: { BR1: { decision: 'denied' } } }, updateWindows: { F26: { opensAtMs: 1 } } };
    return M.loadTerm('F26');
  }).then(function (r) {
    eq('loadTerm: all six parts, nothing refused', r, { updates: { BR1: { status: 'active' } }, marks: { BR1: { enteredBy: 'OFF' } }, records: { BR1: { phone: '1' } }, profiles: { BR1: { major: 'x' } }, earlyAlum: { BR1: { decision: 'denied' } }, windowRec: { opensAtMs: 1 }, denied: [] });
    denied = ['memberRecords', 'updates'];
    return M.loadTerm('F26');
  }).then(function (r) {
    eq('loadTerm: denied parts are {}', [r.records, r.updates, r.profiles], [{}, {}, { BR1: { major: 'x' } }]);
    eq('loadTerm: ... and listed in denied, so a page can tell "cannot be read" from "nothing there"', r.denied, ['updates', 'records']);
    denied = ['memberRecords', 'memberProfiles', 'updates', 'updateMarks', 'earlyAlum', 'updateWindows'];
    return M.loadTerm('F26');
  }).then(function (r) {
    eq('loadTerm: everything refused lists every part', r.denied, ['updates', 'marks', 'records', 'profiles', 'earlyAlum', 'windowRec']);
    denied = []; store = {};
    return M.loadTerm('F26');
  }).then(function (r) { eq('loadTerm: nothing stored is not refused', [r.updates, r.denied], [{}, []]); })
  // ── 12. openWindow ──
  .then(function () {
    reset();
    store = { updateWindows: { F25: { opensAt: '2025-12-01', opensAtMs: 1000 }, S26: { opensAt: '2026-01-05', opensAtMs: 2000, closesAtMs: 3000 }, F26: { opensAt: '2026-12-01', opensAtMs: 5000 } } };
    return M.openWindow('S27', '2027-01-04', OFF);
  }).then(function () {
    var ms = new Date(2027, 0, 4).getTime(), w = read('updateWindows/S27');
    eq('openWindow: writes opensAt and a numeric opensAtMs', [w.opensAt, w.opensAtMs, w.createdBy, w.createdByName, typeof w.createdAt], ['2027-01-04', ms, 'OFF', 'Test Officer', 'string']);
    eq('openWindow: closes the previous open window with closesAtMs', read('updateWindows/F26/closesAtMs'), ms);
    eq('openWindow: closes an older window that was left open too, and leaves a closed one alone', [read('updateWindows/F25/closesAtMs'), read('updateWindows/S26/closesAtMs')], [ms, 3000]);
    eq('openWindow: one update, no closesAtMs on the new window', [updates.length, 'closesAtMs' in w], [1, false]);
    return M.openWindow('S27', '2027-01-06', OFF);
  }).then(function () {
    // Jan 4, 2027 is in the future until it passes; the cases below pin both sides with fixed years.
    var future = new Date(2027, 0, 4).getTime() > Date.now();
    eq('openWindow: opening the same term again before it opens: the window it closes follows the new day (after it opened: left as it was)',
      [read('updateWindows/F26/closesAtMs'), read('updateWindows/S27/opensAt')], [future ? new Date(2027, 0, 6).getTime() : new Date(2027, 0, 4).getTime(), '2027-01-06']);
  })
  .then(function () {
    reset();
    store = { updateWindows: { F98: { opensAt: '2098-08-01', opensAtMs: 5000 }, S99: { opensAt: '2099-01-01', opensAtMs: new Date(2099, 0, 1).getTime() } } };
    return M.openWindow('S99', '2099-01-01', OFF).then(function () { return M.openWindow('S99', '2099-01-10', OFF); });
  }).then(function () {
    eq('openWindow: a window not open yet moved later: the earlier window it was set to close keeps going until the new day',
      [read('updateWindows/F98/closesAtMs'), read('updateWindows/S99/opensAt')], [new Date(2099, 0, 10).getTime(), '2099-01-10']);
    return M.openWindow('S99', '2098-12-20', OFF);
  }).then(function () {
    eq('openWindow: moved earlier: the earlier window closes on the new day', read('updateWindows/F98/closesAtMs'), new Date(2098, 11, 20).getTime());
    reset();
    store = { updateWindows: { F19: { opensAt: '2019-08-01', opensAtMs: 5000, closesAtMs: new Date(2020, 0, 1).getTime() }, S20: { opensAt: '2020-01-01', opensAtMs: new Date(2020, 0, 1).getTime() } } };
    return M.openWindow('S20', '2020-01-10', OFF);
  }).then(function () {
    eq('openWindow: a window already open moved later: the earlier window stays closed (it is never opened again)',
      [read('updateWindows/F19/closesAtMs'), read('updateWindows/S20/opensAt')], [new Date(2020, 0, 1).getTime(), '2020-01-10']);
  })
  .then(function () { reset(); return M.openWindow('S27', '2027-01-04', OFF); })
  .then(function () { eq('openWindow: with no earlier window writes only the new one', sorted(lastUpdate()).filter(function (k) { return k.indexOf('closesAtMs') !== -1; }), []); return M.openWindow('S27', 'January', OFF).then(null, function (e) { return e.message; }); })
  .then(function (m) { eq('openWindow: a bad day is refused by name', /Opening day/.test(m), true); return M.openWindow('spring', '2027-01-04', OFF).then(null, function (e) { return e.message; }); })
  .then(function (m) { eq('openWindow: a bad term is refused', /Term/.test(m), true); })
  // ── 13. Write paths read strictly: a read that fails refuses the send, never diffs against nothing ──
  .then(function () {
    reset();
    store = { memberRecords: { BR1: { phone: '803-555-0101', gpa: 3.1 } } };
    denied = ['memberRecords'];
    return send('BR1', { record: { phone: '', gpa: '' }, update: { status: 'active' } }, BR);
  }).then(function (r) {
    eq('strict read: a refused read of his record refuses the whole send and writes nothing', [!!r.error, updates.length, read('memberRecords/BR1/phone')], [true, 0, '803-555-0101']);
    eq('strict read: the error says the saved info could not be read', /could not read/i.test(r.error || ''), true);
    denied = ['memberProfiles']; return send('BR1', { profile: { major: 'Physics' } }, BR);
  }).then(function (r) {
    eq('strict read: a refused read of his profile refuses the send', [!!r.error, updates.length], [true, 0]);
    denied = ['memberPhotos']; return send('BR1', { photo: PHOTO }, BR);
  }).then(function (r) {
    eq('strict read: a refused read of his photo refuses the send', [!!r.error, updates.length], [true, 0]);
    reset();
    store = { updateWindows: { F26: { opensAt: '2026-12-01', opensAtMs: 5000 } } };
    denied = ['updateWindows'];
    return M.openWindow('S27', '2027-01-04', OFF).then(function () { return {}; }, function (e) { return { error: e.message }; });
  }).then(function (r) {
    eq('strict read: openWindow with the windows unreadable writes nothing (it would leave the old one open)', [!!r.error, updates.length, read('updateWindows/F26/closesAtMs')], [true, 0, null]);
  })
  // ── 14. load and loadTerm with a bad brother or term key ──
  .then(function () {
    reset();
    store = { memberRecords: { BR1: { phone: '1' } }, memberProfiles: { BR1: { major: 'x' } }, updates: { BR1: { status: 'active' } }, updateWindows: { F26: { opensAtMs: 1 } } };
    return Promise.all([M.load('', 'F26'), M.load('a/b', 'F26'), M.load(null, 'F26'), M.load(undefined, 'F26')]);
  }).then(function (r) {
    var empty = { record: {}, profile: {}, photo: {}, update: {}, marks: {}, windowRec: {} };
    eq('load: a missing or bad brother key gives all {} and reads nothing (never a whole node)', [r, reads], [[empty, empty, empty, empty], []]);
    return Promise.all([M.load('BR1', 'fall'), M.load('BR1', ''), M.load('BR1', null)]);
  }).then(function (r) {
    eq('load: a bad or missing term gives {} for the update, marks and window and still loads his info',
      r.map(function (x) { return [x.update, x.marks, x.windowRec, x.record.phone, x.profile.major]; }), [[{}, {}, {}, '1', 'x'], [{}, {}, {}, '1', 'x'], [{}, {}, {}, '1', 'x']]);
    eq('load: no read under a bad term (updates/BR1 is not term BR1)', reads.filter(function (p) { return /^(updates|updateMarks|updateWindows)/.test(p); }), []);
    reads = [];
    return Promise.all([M.loadTerm('fall'), M.loadTerm(''), M.loadTerm(null)]);
  }).then(function (r) {
    var empty = { updates: {}, marks: {}, records: {}, profiles: {}, earlyAlum: {}, windowRec: {}, denied: [] };
    eq('loadTerm: a bad or missing term gives all {} and reads nothing', [r, reads], [[empty, empty, empty], []]);
  })
  // ── 15. Unknown keys and a non-boolean earlyAlum are refused by name, nothing written ──
  .then(function () {
    var bad = [
      ['a part the data layer does not know', { graduation: 'Spring 2028' }, /graduation/],
      ['a record field', { record: { gpa2: '3' } }, /gpa2/],
      ['a profile field', { profile: { graduation: 'Spring 2028' } }, /graduation/],
      ['a profile photo field (the photo is its own part)', { profile: { photo: JPEG } }, /photo/],
      ['an update field', { update: { status: 'active', enteredBy: 'OFF' } }, /enteredBy/],
      ['an away field', { update: { status: 'coop', away: { city: 'Greenville' } } }, /city/],
      ['earlyAlum as text', { update: { status: 'active', earlyAlum: 'true' } }, /Early Alumnus/],
      ['earlyAlum as a number', { update: { status: 'active', earlyAlum: 1 } }, /Early Alumnus/],
      ['earlyAlum null', { update: { status: 'active', earlyAlum: null } }, /Early Alumnus/]
    ];
    return bad.reduce(function (p, b) {
      return p.then(function () {
        reset();
        return send('BR1', b[1], BR).then(function (r) { eq('refused by name: ' + b[0], [b[2].test(r.error || ''), updates.length, reads], [true, 0, []]); });
      });
    }, Promise.resolve());
  })
  // ── 16. A field he can fix is marked (err.field); a page bug or a refused read is not (the page lets him go on) ──
  .then(function () {
    reset();
    function why(uid, term, parts) { return M.send(uid, term, parts, BR).then(function () { return 'sent'; }, function (e) { return [e.message.slice(0, 12), e.field === true]; }); }
    return Promise.all([
      why('BR1', 'F26', { record: { gpa: 'abc' } }), why('BR1', 'F26', { profile: { linkedin: 'example.com/x' } }), why('BR1', 'F26', { update: { status: 'pnm' } }),
      why('BR1', 'F26', { photo: { data: 'data:image/png;base64,AA', w: 1, h: 1, bytes: 1 } }),
      why('BR1', 'F26', { profile: { graduation: 'x' } }), why('BR1', 'F26', { update: { earlyAlum: 'yes' } }), why('BR1', 'fall', {}), why('a/b', 'F26', {})
    ]).then(function (r) {
      eq('err.field: GPA, LinkedIn, status and photo problems are fields he can fix', r.slice(0, 4).map(function (x) { return x[1]; }), [true, true, true, true]);
      eq('err.field: an unknown key, a non-boolean earlyAlum, a bad term or brother are not (a page problem)', r.slice(4).map(function (x) { return x[1]; }), [false, false, false, false]);
      denied = ['memberRecords'];
      return why('BR1', 'F26', { record: { phone: '1' } });
    }).then(function (r) { eq('err.field: a refused read is not a field', r[1], false); });
  })
  // ── 17. The shapes update.js sends (every box as typed text, blanks included) pass as they are ──
  .then(function () {
    reset();
    var page = {
      record: { gpa: '3.2', phone: '803-555-0100', schoolEmail: 'rv@example.edu', personalEmail: 'rowan@example.com', birthday: '2004-03-09' },
      profile: { major: 'Example Engineering', minor: 'Math', linkedin: 'https://www.linkedin.com/in/example', societies: 'ASME', bio: 'Hello there', resumeUrl: 'https://drive.example.com/r', gradTerm: 'Spring 2028', resumeBankOk: true },
      update: { status: 'coop', earlyAlum: true, away: { where: 'Greenville, SC', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: 'About 100 miles' } }
    };
    return send('BR1', page, BR).then(function (r) {
      eq('page shape: a brother\'s co-op update with every field is accepted', [r.error, read('updates/F26/BR1/status'), read('updates/F26/BR1/earlyAlum'), read('memberProfiles/BR1/gradTerm'), read('memberRecords/BR1/gpa')], [undefined, 'coop', true, 'S28', 3.2]);
      var blank = { record: { gpa: '', phone: '', schoolEmail: '', personalEmail: '', birthday: '' },
        profile: { major: '', minor: '', linkedin: '', societies: '', bio: '', resumeUrl: '', gradTerm: '', resumeBankOk: false }, update: {} };
      return send('PN1', blank, { uid: 'PN1', name: 'Pat Example' });
    }).then(function (r) {
      eq('page shape: a pledge with every box blank sends only his update (no null to a record that does not exist)', [r.error, sorted(lastUpdate())], [undefined, ['updates/F26/PN1']]);
      return send('BR1', { record: page.record, profile: page.profile, update: { status: 'alumnus', earlyAlum: false } }, BR);
    }).then(function (r) {
      eq('page shape: Graduating replaces the whole update (no away left, no request)', [r.error, read('updates/F26/BR1/status'), read('updates/F26/BR1/away'), read('updates/F26/BR1/earlyAlum')], [undefined, 'alumnus', null, null]);
    });
  })
  .then(function () { reset(); return send('BR1', { update: { status: 'active', earlyAlum: false } }, BR); })
  .then(function (r) { eq('earlyAlum false is accepted and stores no request', [r.error, 'earlyAlum' in (read('updates/F26/BR1') || {})], [undefined, false]); })
  // ── 18. A form left open (PROFILE-1): the page sends only the boxes changed since it loaded, and passes what it loaded
  // of his update ({ update }), so a newer save by an officer, the import or another tab is never undone ──
  .then(function () {
    reset();
    store = { updateWindows: { F26: { opensAt: '2026-12-01', opensAtMs: 1 } } };
    return M.load('BR1', 'F26', { strict: true });
  }).then(function (brotherTab) {
    // (a) The takeover opened his blank form; an exec then fills in his update for him.
    return send('BR1', { record: { phone: '803-555-0102', personalEmail: 'rowan@example.com' }, profile: { major: 'Example Engineering', gradTerm: 'Spring 2028' },
      update: { status: 'coop', away: { where: 'Greenville', org: 'Example Works', leaveDate: '2027-01-05', returnDate: '2027-05-01', distance: '100 miles' } } }, OFF)
      .then(function () {
        var before = JSON.stringify(store), n = updates.length;
        return M.send('BR1', 'F26', { update: { status: 'active', earlyAlum: false } }, BR, { update: brotherTab.update }).then(function () { return {}; }, function (e) { return e; })
          .then(function (e) {
            eq('(a) his stale tab sends a status: refused, nothing written, the officer\'s fill-in stands',
              [e.message, e.stale === true, e.field === true, updates.length - n, JSON.stringify(store) === before],
              ['Your update was saved again since this page opened (in another tab, or by an officer). Reload the page to see it. Nothing was saved.', true, false, 0, true]);
            return M.send('BR1', 'F26', { record: { birthday: '2004-03-09' } }, BR, { update: brotherTab.update });
          });
      }).then(function () {
        eq('(a) his stale tab sends only the box he changed: the officer\'s phone, email, major, graduation and Co-op all stay',
          [read('memberRecords/BR1/birthday'), read('memberRecords/BR1/phone'), read('memberRecords/BR1/personalEmail'), read('memberProfiles/BR1/major'), read('memberProfiles/BR1/gradTerm'), read('updates/F26/BR1/status')],
          ['2004-03-09', '803-555-0102', 'rowan@example.com', 'Example Engineering', 'S28', 'coop']);
      });
  })
  .then(function () {
    reset();
    store = { memberRecords: { BR1: { phone: '803-555-0100' } }, memberProfiles: { BR1: { linkedin: 'https://www.linkedin.com/in/old', bio: 'Old bio' } },
      updates: { F26: { BR1: { status: 'active', submittedAt: '2026-12-02T10:00:00.000Z', statusAt: '2026-12-02T10:00:00.000Z' } } }, updateWindows: { F26: { opensAt: '2026-12-01', opensAtMs: 1 } } };
    return M.load('BR1', 'F26', { strict: true });
  }).then(function (officerTab) {
    // (b) An officer opens Fill in for him; the brother then sends his own update from a fresh page.
    return M.load('BR1', 'F26', { strict: true }).then(function (mine) {
      return M.send('BR1', 'F26', { record: { phone: '803-555-0111' }, profile: { linkedin: 'linkedin.com/in/new' }, update: { status: 'coop', away: { where: 'Greenville', org: 'Example Works' } } }, BR, { update: mine.update });
    }).then(function (r) {
      eq('a send resolves with the update it wrote (so the page can send again without reloading)', [r.update && r.update.status, r.update && r.update.submittedAt === read('updates/F26/BR1/submittedAt')], ['coop', true]);
      var n = updates.length;
      return M.send('BR1', 'F26', {}, OFF, { update: officerTab.update }).then(function (r2) {
        eq('(b) the officer\'s stale page with nothing changed sends nothing', [r2.paths, updates.length - n], [[], 0]);
        return M.send('BR1', 'F26', { profile: { bio: 'New bio' } }, OFF, { update: officerTab.update });
      }).then(function () {
        return M.send('BR1', 'F26', { update: { status: 'active', earlyAlum: true } }, OFF, { update: officerTab.update }).then(function () { return {}; }, function (e) { return e; });
      }).then(function (e) {
        eq('(b) the officer\'s stale page sends a status: refused with his words, nothing written',
          [e.message, e.stale], ['His update was saved again since this page opened (by him or another officer). Reload the page to see it. Nothing was saved.', true]);
        eq('(b) only the bio the officer changed is written; the brother\'s newer phone, LinkedIn and Co-op stay, and no entered-by mark',
          [read('memberProfiles/BR1/bio'), read('memberRecords/BR1/phone'), read('memberProfiles/BR1/linkedin'), read('updates/F26/BR1/status'), read('updateMarks/F26/BR1')],
          ['New bio', '803-555-0111', 'https://www.linkedin.com/in/new', 'coop', null]);
      });
    });
  })
  .then(function () {
    reset();
    store = { memberProfiles: { BR1: { major: 'Old Major', resumeBankOk: true, resumeUrl: 'https://drive.example.com/r1' } }, updateWindows: { F26: { opensAt: '2026-12-01', opensAtMs: 1 } } };
    return M.load('BR1', 'F26', { strict: true });
  }).then(function (officerTab) {
    // (c) He takes his resume out of the bank; an officer's page opened before (box still ticked) then sends a new major.
    return send('BR1', { profile: { resumeBankOk: false } }, BR).then(function () {
      return M.send('BR1', 'F26', { profile: { major: 'New Major' } }, OFF, { update: officerTab.update });
    }).then(function () {
      eq('(c) his opt-out stands after the stale officer page sends: no link, bank off, not in the Resume bank',
        [read('memberProfiles/BR1/major'), read('memberProfiles/BR1/resumeBankOk'), read('memberProfiles/BR1/resumeUrl'), sandbox.OpsCore.resumeBankRows(store.memberProfiles, { BR1: { name: 'Rowan Vale' } }).length],
        ['New Major', false, null, 0]);
    });
  })
  .then(function () {
    reset();
    store = { updates: { F26: { BR1: { status: 'active', submittedAt: '2026-12-02T10:00:00.000Z' } } } };
    return M.load('BR1', 'F26', { strict: true }).then(function (l) {
      return M.send('BR1', 'F26', { update: { status: 'abroad' } }, BR, { update: l.update });
    }).then(function (r) {
      eq('his own second send, with the update the first one wrote, passes the check', [read('updates/F26/BR1/status'), typeof r.update.submittedAt], ['abroad', 'string']);
      return M.send('BR1', 'F26', { update: { status: 'coop' } }, BR, { update: r.update });
    }).then(function () { eq('... and so does the next one', read('updates/F26/BR1/status'), 'coop'); });
  })
  // ── 19. load({ strict: true }): the update page's load. Any read that fails rejects (the page then shows that it cannot
  // load), so a form is never filled with blanks a later send would write over what is stored ──
  .then(function () {
    reset();
    store = { memberRecords: { BR1: { phone: '1' } }, updateWindows: { F26: { opensAtMs: 1 } } };
    return M.load('BR1', 'F26', { strict: true });
  }).then(function (r) {
    eq('strict load: the same parts as load when every read works', r, { record: { phone: '1' }, profile: {}, photo: {}, update: {}, marks: {}, windowRec: { opensAtMs: 1 } });
    return Promise.all(['memberRecords', 'memberProfiles', 'memberPhotos', 'updates', 'updateMarks', 'updateWindows'].map(function (d) {
      denied = [d];
      return M.load('BR1', 'F26', { strict: true }).then(function () { return 'loaded'; }, function (e) { return /could not/i.test(e.message) ? 'refused' : e.message; });
    }));
  }).then(function (r) {
    eq('strict load: a refused read of any part rejects', r, ['refused', 'refused', 'refused', 'refused', 'refused', 'refused']);
    denied = [];
    return Promise.all([M.load('a/b', 'F26', { strict: true }), M.load('BR1', 'fall', { strict: true })].map(function (p) { return p.then(function () { return 'loaded'; }, function () { return 'refused'; }); }));
  }).then(function (r) { eq('strict load: a bad brother or term rejects (never a form for nothing)', r, ['refused', 'refused']); })
  .then(function () {
    console.log('');
    console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
    process.exit(fail ? 1 : 0);
  }).catch(function (err) { console.error(err); process.exit(2); });
