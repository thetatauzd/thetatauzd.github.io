#!/usr/bin/env node
/**
 * The Fall 2026 import page (portal/import-updates.html + portal/js/import-updates.js), run for real in node with the
 * real ops-core.js, a stub document, a stub FileReader and a stub Firebase (reads answered from an in-memory world,
 * refused on request; a multi-path update lands in that world or is refused as a whole). Checks:
 *   - admins only: anyone else is sent to the portal home and nothing is read;
 *   - nothing is read before a file is picked; then directory, memberRecords, memberProfiles and updateWindows, once
 *     each, and updates/{term} of every window's term;
 *   - the preview: counts, the brothers to import (with what is left out), not matched (with why), skipped (his own
 *     update, with why), already imported; every value from the file goes in as text (innerHTML is never set);
 *   - Import writes only after the confirm, reads everything again first, and stops (writing nothing) when the plan
 *     changed since the preview; the write is ONE update of whole records and profiles stamped form-F26-import, the
 *     admin's uid and the time; a second import of the same file writes nothing;
 *   - a file that is not the form's answers, a cut-off file, a file not saved as UTF-8, a refused read and a refused
 *     write each say so.
 * Every name, roll, phone, email and link is invented. Never touches the live database.
 * Usage: node scripts/import-updates-tests.js
 */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var root = path.join(__dirname, '..');
var HTML = fs.readFileSync(path.join(root, 'portal/import-updates.html'), 'utf8');
var CORE = fs.readFileSync(path.join(root, 'portal/js/ops-core.js'), 'utf8');
// The one ?v= cache number every portal page carries (CLAUDE.md: every page is bumped together), or null if they differ.
var PAGE_V = (function () {
  var seen = {};
  fs.readdirSync(path.join(root, 'portal')).filter(function (f) { return /\.html$/.test(f); }).forEach(function (f) {
    (fs.readFileSync(path.join(root, 'portal', f), 'utf8').match(/\?v=\d+/g) || []).forEach(function (m) { seen[m.slice(3)] = true; });
  });
  var all = Object.keys(seen);
  return all.length === 1 ? all[0] : null;
})();
var PAGE_FILE = path.join(root, 'portal/js/import-updates.js');
var PAGE = fs.existsSync(PAGE_FILE) ? fs.readFileSync(PAGE_FILE, 'utf8') : '';
var pass = 0, fail = 0;
function eq(name, got, want) {
  var g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; console.log('OK: ' + name); }
  else { fail++; console.log('FAIL: ' + name + '\n  got  ' + g + '\n  want ' + w); }
}
function ok(name, cond) { eq(name, !!cond, true); }
process.on('unhandledRejection', function (e) { fail++; console.log('FAIL: an unhandled rejection: ' + (e && e.stack || e)); });

// ── A small DOM: elements, text, ids, classes, attributes, listeners. Setting innerHTML is recorded (never with data). ──
function Doc() { this.byId = {}; this.innerHtmlWrites = []; }
function El(doc, tag) { this.ownerDocument = doc; this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.text = ''; this.parentNode = null; this.listeners = {}; this.disabled = false; this.value = ''; this.files = null; }
El.prototype = {
  get id() { return this.attrs.id || ''; }, set id(v) { this.attrs.id = String(v); this.ownerDocument.byId[v] = this; },
  get className() { return this.attrs['class'] || ''; }, set className(v) { this.attrs['class'] = String(v); },
  get textContent() { return this.text + this.children.map(function (c) { return c.textContent; }).join(''); },
  set textContent(v) { this.children = []; this.text = v == null ? '' : String(v); },
  set innerHTML(v) { this.ownerDocument.innerHtmlWrites.push({ id: this.id, html: String(v) }); this.children = []; this.text = ''; },
  get innerHTML() { return ''; },
  get classList() {
    var self = this;
    function list() { return self.className.split(/\s+/).filter(Boolean); }
    return {
      contains: function (c) { return list().indexOf(c) !== -1; },
      add: function (c) { var a = list(); if (a.indexOf(c) === -1) a.push(c); self.className = a.join(' '); },
      remove: function (c) { self.className = list().filter(function (x) { return x !== c; }).join(' '); },
      toggle: function (c, on) { var has = list().indexOf(c) !== -1; if (on === undefined) on = !has; if (on) this.add(c); else this.remove(c); return on; }
    };
  },
  setAttribute: function (k, v) { if (k === 'id') this.id = v; else this.attrs[k] = String(v); },
  getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
  appendChild: function (c) { c.parentNode = this; this.children.push(c); return c; },
  addEventListener: function (type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
  fire: function (type) { var self = this; (this.listeners[type] || []).forEach(function (fn) { fn.call(self, { type: type, target: self, preventDefault: function () {} }); }); },
  all: function () { var out = []; this.children.forEach(function (c) { out.push(c); out = out.concat(c.all()); }); return out; }
};
Doc.prototype.createElement = function (tag) { return new El(this, tag); };
Doc.prototype.getElementById = function (id) { return this.byId[id] || null; };

/** The page's own elements with an id, from import-updates.html (tag, id and class only). */
function pageDoc() {
  var doc = new Doc(), re = /<([a-z0-9]+)\b([^>]*)\bid="([^"]+)"([^>]*)>/gi, m;
  while ((m = re.exec(HTML))) {
    var el = new El(doc, m[1]), cls = /\bclass="([^"]*)"/.exec(m[2] + m[4]);
    if (cls) el.className = cls[1];
    el.id = m[3];
    var txt = new RegExp('id="' + m[3] + '"[^>]*>([^<]*)<').exec(HTML);
    if (txt) el.text = txt[1];
  }
  return doc;
}

// ── A stub Firebase: reads from `world` (refused when listed in world.refuse), one multi-path update at a time ──
function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function stubDb(world, log) {
  function ref(p) {
    return {
      once: function () {
        log.reads.push(p);
        if ((world.refuse || []).indexOf(p) !== -1) {
          var err = new Error('permission_denied at /' + p + ': Client doesn\'t have permission to access the desired data.');
          err.code = 'PERMISSION_DENIED';
          return Promise.reject(err);
        }
        var v = world[p] === undefined ? null : clone(world[p]);
        return Promise.resolve({ val: function () { return v; } });
      },
      update: function (paths) {
        log.updates.push(clone(paths));
        if (world.refuseWrite) { var e = new Error('PERMISSION_DENIED: Permission denied'); e.code = 'PERMISSION_DENIED'; return Promise.reject(e); }
        Object.keys(paths).forEach(function (k) {
          var s = k.split('/');
          world[s[0]] = world[s[0]] || {};
          if (paths[k] === null) delete world[s[0]][s[1]]; else world[s[0]][s[1]] = clone(paths[k]);
        });
        return Promise.resolve();
      }
    };
  }
  return { ref: function (p) { return ref(p || ''); } };
}

/** Runs the page for one profile against one world. The returned handle picks files and presses buttons. */
function run(profile, world, opts) {
  opts = opts || {};
  var doc = pageDoc(), log = { reads: [], updates: [], navs: [], confirms: [] }, loc = { href: '/portal/import-updates' };
  var ctx = { console: console, Promise: Promise, Object: Object, Array: Array, String: String, Number: Number, JSON: JSON, Math: Math, Date: Date, RegExp: RegExp,
    Error: Error, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt, setTimeout: setTimeout };
  ctx.window = ctx; ctx.document = doc; ctx.location = loc;
  ctx.confirm = function (msg) { log.confirms.push(msg); return opts.confirm === undefined ? true : (typeof opts.confirm === 'function' ? opts.confirm(msg) : opts.confirm); };
  ctx.FileReader = function () {
    var self = this;
    self.readAsText = function (f) { setTimeout(function () { self.result = f.text; if (self.onload) self.onload(); }, 0); };
  };
  var db = stubDb(world, log);
  ctx.firebase = { database: function () { return db; } };
  ctx.PortalAuth = {
    // As the real requireAdmin: anyone but an admin is sent to the portal home and gets null.
    requireAdmin: function () { if (!profile || profile.role !== 'admin') { loc.href = '/portal'; return Promise.resolve(null); } return Promise.resolve(profile); },
    initNav: function (p) { log.navs.push(p.uid); }
  };
  vm.createContext(ctx);
  vm.runInContext(CORE, ctx, { filename: 'ops-core.js' });
  if (PAGE) vm.runInContext(PAGE, ctx, { filename: 'import-updates.js' });
  function settle() { return new Promise(function (r) { setTimeout(r, 30); }); }
  return settle().then(function () {
    return {
      doc: doc, log: log, loc: loc, world: world, settle: settle,
      pick: function (text, name) {
        var input = doc.getElementById('iu-file');
        input.files = [{ name: name || 'Brother Updates Fall 2026 (Responses) - Form Responses 1.csv', size: text.length, text: text }];
        input.fire('change');
        return settle();
      },
      press: function (id) { var b = doc.getElementById(id); if (!b.disabled && !b.classList.contains('hidden')) b.fire('click'); return settle(); }
    };
  });
}

// ── The file: the form's header row (its questions) and invented answers ──
var HEAD = ['Timestamp', 'Name (First + Last)', 'Roll Number ', 'Current Major(s)', 'Minor(s)', 'GPA', 'Expected Graduation Semester', 'Phone Number',
  'Personal Email Address (Not School)', 'School Email Address (@email.sc.edu)', 'Birthday', 'Will you be on co-op or abroad this semester?',
  'If yes to co-op or study abroad:\nWhere?\nWhat company or institution?\nWhen do you leave?\nWhen do you return?\nHow far from Columbia is it?',
  'Are you planning on requesting Early Alumnus Status this semester? ($90 Fee)', 'LinkedIn Link', 'Upload Current Resume',
  'Is it okay to put your resume in the resource bank?', 'Bio', 'List any technical societies that you are part of', 'Business Casual / Professional Picture of Yourself'];
var FIELDS = ['timestamp', 'name', 'roll', 'major', 'minor', 'gpa', 'grad', 'phone', 'personalEmail', 'schoolEmail', 'birthday', 'coop', 'coopDetails',
  'earlyAlum', 'linkedin', 'resume', 'bankOk', 'bio', 'societies', 'picture'];
var BASE = { timestamp: '12/14/2026 13:45:12', major: 'Mechanical Engineering', minor: 'N/A', gpa: '3.5', grad: 'Spring 2028', phone: '803-555-0101',
  personalEmail: 'someone@example.com', schoolEmail: 'someone@example.edu', birthday: '1/31/2005', coop: 'No', earlyAlum: 'No',
  linkedin: 'linkedin.com/in/someone', resume: 'https://drive.google.com/open?id=Res1', bankOk: 'Yes', bio: 'Hello.', societies: 'ASME' };
function answer(o) { var r = clone(BASE); Object.keys(o).forEach(function (k) { r[k] = o[k]; }); return FIELDS.map(function (f) { return r[f] == null ? '' : String(r[f]); }); }
function csv(rows) { return '﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n') + '\r\n'; }
var FILE = csv([HEAD,
  answer({ name: 'Avery Quill', roll: '901', bio: '<img src=x onerror=alert(1)>', timestamp: '12/1/2026 9:00:00' }),
  answer({ name: 'Blake Fenn', roll: '902', gpa: 'great' }),
  answer({ name: '<b>Someone</b> Else', roll: '906' }),
  answer({ name: 'Jo Nobody', roll: '999' }),
  answer({ name: 'Gray Moss', roll: '907' }),
  answer({ name: 'Avery Quill', roll: '901', bio: '<img src=x onerror=alert(1)>' })
]);
function world() {
  return {
    directory: {
      u1: { name: 'Avery Quill', rollNumber: '901', status: 'active' }, u2: { name: 'Blake Fenn', rollNumber: '902', status: 'coop' },
      u7: { name: 'Finn Lund', rollNumber: '906', status: 'alumnus' }, u8: { name: 'Gray Moss', rollNumber: '907', status: 'active' }
    },
    memberRecords: { u8: { phone: '8035550199', updatedAt: '2026-12-15T12:00:00.000Z', updatedBy: 'u8', source: 'update-S27' } },
    memberProfiles: {}
  };
}
var ADMIN = { uid: 'uA', role: 'admin', name: 'Jordan Admin', status: 'active' };

function texts(doc, listId) { return doc.getElementById(listId).children.map(function (li) { return li.textContent; }); }
function titles(doc, listId) {
  return doc.getElementById(listId).children.map(function (li) { return li.all().filter(function (e) { return /stack-row-title/.test(e.className); }).map(function (e) { return e.textContent; })[0]; });
}
function tiles(doc) { return ['iu-n-ready', 'iu-n-same', 'iu-n-skipped', 'iu-n-unmatched'].map(function (id) { return doc.getElementById(id).textContent; }); }
function hidden(doc, id) { return doc.getElementById(id).classList.contains('hidden'); }
function status(doc, id) { return doc.getElementById(id || 'iu-status').textContent; }

if (!PAGE) { fail++; console.log('FAIL: portal/js/import-updates.js exists'); }

var chain = Promise.resolve();
function test(fn) { chain = chain.then(fn).catch(function (e) { fail++; console.log('FAIL: a test threw: ' + (e && e.stack || e)); }); }

test(function () {
  var w = world();
  return run({ uid: 'uE', role: 'member', name: 'Exec Example', perms: { members: true, settings: true, finance: true } }, w).then(function (pg) {
    eq('not an admin (an exec with every capability): sent to the portal home, no menus, nothing read', [pg.loc.href, pg.log.navs, pg.log.reads], ['/portal', [], []]);
    return pg.pick(FILE).then(function () { eq('not an admin: picking a file does nothing', [pg.log.reads, pg.log.updates], [[], []]); });
  });
});

test(function () {
  var w = world();
  return run(ADMIN, w).then(function (pg) {
    eq('admin: the menus are built, nothing is read before a file is picked, the preview is hidden', [pg.log.navs, pg.log.reads, hidden(pg.doc, 'iu-preview')], [['uA'], [], true]);
    return pg.pick(FILE).then(function () {
      eq('preview: reads the directory, member records and profiles and the update windows once each (no window, no updates to read), writes nothing',
        [pg.log.reads.slice().sort(), pg.log.updates], [['directory', 'memberProfiles', 'memberRecords', 'updateWindows'], []]);
      eq('preview: shown, with the counts (to import, already imported, skipped, not matched)', [hidden(pg.doc, 'iu-preview'), tiles(pg.doc)], [false, ['2', '0', '1', '2']]);
      eq('preview: the summary counts the answers and the older one replaced', status(pg.doc, 'iu-summary'), '6 answers in the file. 1 older answer was replaced by a later answer from the same brother.');
      eq('preview: to import, by name', titles(pg.doc, 'iu-ready-list'), ['Avery Quill', 'Blake Fenn']);
      ok('preview: what is left out is named on his row', texts(pg.doc, 'iu-ready-list')[1].indexOf('Left out: GPA "great" is not a number from 0 to 4.') !== -1);
      ok('preview: each row says its roll and the sheet row of the answer used (the latest)', texts(pg.doc, 'iu-ready-list')[0].indexOf('Roll 901') !== -1 && texts(pg.doc, 'iu-ready-list')[0].indexOf('Row 7') !== -1);
      eq('preview: not matched, by row, with why (the name on the form as text, the account named)', texts(pg.doc, 'iu-unmatched-list'), [
        '<b>Someone</b> ElseRoll 906Row 4The name does not match the account with this roll number. The account: Finn Lund.',
        'Jo NobodyRoll 999Row 5No brother account has this roll number.']);
      eq('preview: skipped (his own update on the site), with why', texts(pg.doc, 'iu-skipped-list'), ['Gray MossRoll 907Row 6His details were saved on the site (by him or an officer).']);
      eq('preview: the cards with nothing in them stay hidden', [hidden(pg.doc, 'iu-card-unmatched'), hidden(pg.doc, 'iu-card-skipped'), hidden(pg.doc, 'iu-card-same')], [false, false, true]);
      eq('preview: the button says how many', [pg.doc.getElementById('btn-import').textContent, hidden(pg.doc, 'btn-import'), pg.doc.getElementById('btn-import').disabled], ['Import 2 brothers', false, false]);
      eq('preview: nothing from the file is ever written as markup (innerHTML never set)', pg.doc.innerHtmlWrites, []);
      return pg.press('btn-import');
    }).then(function () {
      eq('import: asks first, reads everything again before the write and once more after it', [pg.log.confirms.length, pg.log.reads.length], [1, 12]);
      eq('import: one update, whole records and profiles of the two brothers', pg.log.updates.map(function (u) { return Object.keys(u).sort(); }),
        [['memberProfiles/u1', 'memberProfiles/u2', 'memberRecords/u1', 'memberRecords/u2']]);
      var u = pg.log.updates[0] || {};
      eq('import: stamped form-F26-import, the admin\'s uid and the time', Object.keys(u).map(function (k) { return [u[k].source, u[k].updatedBy, /^\d{4}-\d\d-\d\dT/.test(u[k].updatedAt)]; }),
        [['form-F26-import', 'uA', true], ['form-F26-import', 'uA', true], ['form-F26-import', 'uA', true], ['form-F26-import', 'uA', true]]);
      eq('import: the latest answer, converted; the bio stays text; a value left out is not written',
        [u['memberRecords/u1'] && u['memberRecords/u1'].phone, u['memberProfiles/u1'] && u['memberProfiles/u1'].bio, u['memberProfiles/u1'] && u['memberProfiles/u1'].resumeUrl,
          u['memberRecords/u2'] && 'gpa' in u['memberRecords/u2'], u['memberProfiles/u1'] && 'minor' in u['memberProfiles/u1']],
        ['8035550101', '<img src=x onerror=alert(1)>', 'https://drive.google.com/file/d/Res1/view', false, false]);
      eq('import: says so, and the list now shows both as already imported', [status(pg.doc, 'iu-write-status'), tiles(pg.doc), hidden(pg.doc, 'btn-import')],
        ['Imported 2 brothers.', ['0', '2', '1', '2'], true]);
      eq('import: Gray Moss (his own update) is untouched', pg.world.memberRecords.u8.source, 'update-S27');
      return pg.pick(FILE);
    }).then(function () {
      eq('the same file again: nothing to import, nothing written', [tiles(pg.doc), hidden(pg.doc, 'btn-import'), status(pg.doc, 'iu-ready-hint'), pg.log.updates.length],
        [['0', '2', '1', '2'], true, 'Nothing new to import.', 1]);
      return pg.press('btn-import');
    }).then(function () {
      eq('the same file again: the hidden button does nothing', [pg.log.updates.length, pg.log.confirms.length], [1, 1]);
      eq('never any markup from data', pg.doc.innerHtmlWrites, []);
    });
  });
});

test(function () {
  var w = world();
  return run(ADMIN, w, { confirm: false }).then(function (pg) {
    return pg.pick(FILE).then(function () { return pg.press('btn-import'); }).then(function () {
      eq('cancel at the confirm: nothing read again, nothing written', [pg.log.confirms.length, pg.log.reads.length, pg.log.updates], [1, 4, []]);
    });
  });
});

test(function () {
  var w = world();
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(FILE).then(function () {
      // Avery sends his own update while the preview is open.
      w.memberProfiles.u1 = { major: 'Physics', updatedAt: '2026-12-15T12:30:00.000Z', updatedBy: 'u1', source: 'update-S27' };
      return pg.press('btn-import');
    }).then(function () {
      eq('changed since the preview: nothing written, the new plan shown, it says why', [pg.log.updates, tiles(pg.doc), /^Something changed since the preview/.test(status(pg.doc, 'iu-write-status'))],
        [[], ['1', '0', '2', '2'], true]);
      eq('changed since the preview: his own update is kept', w.memberProfiles.u1.major, 'Physics');
      eq('changed since the preview: the button is usable again for the new list', [pg.doc.getElementById('btn-import').textContent, pg.doc.getElementById('btn-import').disabled], ['Import 1 brother', false]);
    });
  });
});

test(function () {
  var w = world(); w.refuse = ['memberRecords'];
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(FILE).then(function () {
      eq('records cannot be read (rules not published): it says so, no preview, nothing written',
        [status(pg.doc), hidden(pg.doc, 'iu-preview'), pg.log.updates],
        ['Member records cannot be read yet: the database rules for them are not published. Nothing can be imported until the owner publishes them.', true, []]);
    });
  });
});

test(function () {
  var w = world(); w.refuseWrite = true;
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(FILE).then(function () { return pg.press('btn-import'); }).then(function () {
      eq('a refused write: nothing imported (one update, all or nothing), it says so, the button works again',
        [status(pg.doc, 'iu-write-status'), pg.doc.getElementById('btn-import').disabled, tiles(pg.doc)],
        ['Nothing was imported: the database refused it. The rules for member records may not be published yet.', false, ['2', '0', '1', '2']]);
    });
  });
});

test(function () {
  var w = world();
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(csv([['Timestamp', 'Name', 'GPA'], ['12/14/2026 13:45:12', 'Avery Quill', '3.5']]), 'other.csv').then(function () {
      eq('not the form\'s answers (no Roll Number column): it says so, nothing read', [status(pg.doc), pg.log.reads, hidden(pg.doc, 'iu-preview')],
        ['This does not look like the form\'s answers. No Roll Number column. Download the Form Responses tab of the sheet as a .csv file.', [], true]);
      return pg.pick('Timestamp,Name,Roll Number\r\n"12/14/2026,Avery Quill,901\r\n');
    }).then(function () {
      eq('a cut-off file (a quote never closed): it says so, nothing read', [status(pg.doc), pg.log.reads], ['The file ends inside a quoted cell. Download the sheet as a .csv file again.', []]);
      return pg.pick(csv([HEAD]));
    }).then(function () {
      eq('a file with no answers: nothing to import', [tiles(pg.doc), status(pg.doc, 'iu-summary'), hidden(pg.doc, 'btn-import')], [['0', '0', '0', '0'], '0 answers in the file.', true]);
      return pg.pick(csv([HEAD.filter(function (h) { return h !== 'Bio'; }), answer({ name: 'Avery Quill', roll: '901' }).filter(function (c, i) { return FIELDS[i] !== 'bio'; })]));
    }).then(function () {
      eq('a question missing from the file is named (not imported)', [hidden(pg.doc, 'iu-missing'), status(pg.doc, 'iu-missing')], [false, 'Not in the file, so not imported: Bio.']);
    });
  });
});

test(function () {
  // Avery was imported before and sent his S27 update on the site without changing a field (his record keeps the
  // import's source). A later download has a newer form answer of his: he is skipped, never overwritten.
  var w = world();
  w.updateWindows = { S27: { opensAt: '2027-01-10', opensAtMs: 1799557200000 }, F26: { opensAt: '2026-08-20', opensAtMs: 1787198400000 }, junk: { opensAt: 'x' } };
  w['updates/S27'] = { u1: { status: 'active', submittedAt: '2027-01-11T12:00:00.000Z' } };
  w['updates/F26'] = null;
  w.memberRecords.u1 = { phone: '8035550101', updatedAt: '2026-12-15T13:00:00.000Z', updatedBy: 'uA', source: 'form-F26-import' };
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(FILE).then(function () {
      eq('with update windows: the updates of every window\'s term are read too (and nothing else)', pg.log.reads.slice().sort(),
        ['directory', 'memberProfiles', 'memberRecords', 'updateWindows', 'updates/F26', 'updates/S27']);
      eq('his update was sent on the site: skipped, with why, not in the list to import', [titles(pg.doc, 'iu-ready-list'), texts(pg.doc, 'iu-skipped-list')],
        [['Blake Fenn'], ['Avery QuillRoll 901Row 7His update was sent on the site.', 'Gray MossRoll 907Row 6His details were saved on the site (by him or an officer).']]);
      return pg.press('btn-import');
    }).then(function () {
      eq('his update was sent on the site: the import never writes his record or profile', [Object.keys(pg.log.updates[0] || {}).sort(), w.memberRecords.u1.updatedBy],
        [['memberProfiles/u2', 'memberRecords/u2'], 'uA']);
    });
  });
});

test(function () {
  var w = world();
  w.updateWindows = { S27: { opensAt: '2027-01-10', opensAtMs: 1799557200000 } };
  w.refuse = ['updates/S27'];
  return run(ADMIN, w).then(function (pg) {
    return pg.pick(FILE).then(function () {
      eq('the updates cannot be read: it says so, no preview, nothing written (never planned against "no update sent")',
        [status(pg.doc), hidden(pg.doc, 'iu-preview'), pg.log.updates],
        ['Member records cannot be read yet: the database rules for them are not published. Nothing can be imported until the owner publishes them.', true, []]);
    });
  });
});

test(function () {
  var w = world();
  return run(ADMIN, w).then(function (pg) {
    // A file re-saved as Windows-1252 (Excel's CSV) and read as UTF-8: the curly apostrophe, the dash and the accents
    // become replacement characters.
    return pg.pick(csv([HEAD, answer({ name: 'Avery Quill', roll: '901', bio: 'I\ufffdm a junior \ufffd I like robots.', societies: 'Soci\ufffdt\ufffd of Engineers' })])).then(function () {
      eq('a file not saved as UTF-8: it says so, nothing read, no preview',
        [status(pg.doc), pg.log.reads, hidden(pg.doc, 'iu-preview')],
        ['Some characters in the file cannot be read: it was not saved as UTF-8. Download the sheet as a .csv file again (or save it as CSV UTF-8).', [], true]);
    });
  });
});

test(function () {
  ok('the page script is ES5 (no arrow functions, let, const, classes or template strings)', PAGE && !/=>|\blet\s|\bconst\s|\bclass\s|`/.test(PAGE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')));
  ok('the page loads ops-core.js and its script at the cache number every portal page uses, and the file input takes .csv',
    !!PAGE_V && HTML.indexOf('js/ops-core.js?v=' + PAGE_V) !== -1 && HTML.indexOf('js/import-updates.js?v=' + PAGE_V) !== -1 && /id="iu-file" accept="\.csv,text\/csv"/.test(HTML));
  ok('the page never sets innerHTML', PAGE && PAGE.indexOf('innerHTML') === -1);
});

chain.then(function () {
  console.log('');
  console.log(fail ? fail + ' of ' + (pass + fail) + ' checks FAILED.' : 'All ' + pass + ' checks passed.');
  process.exit(fail ? 1 : 0);
});
