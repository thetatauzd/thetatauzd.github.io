/**
 * The Fall 2026 import (import-updates.html, admins only). The admin downloads the Brother Updates Fall 2026
 * (Responses) sheet as a .csv file and picks it here. The file is read in this browser and never uploaded.
 * OpsCore does every step: parseCsv (the cells), importHeaderMap (which column is which question), importRow (each
 * answer as his record and profile, with what it left out), importPlan (his latest answer matched to the one brother
 * account with that roll and his name; skipped when his update was sent or his details saved on the site),
 * importWrites (the one update). The page reads directory, memberRecords, memberProfiles, updateWindows and
 * updates/{term} of every window's term, shows the plan, and writes only after the confirm: it reads them all again
 * first and writes nothing when the plan changed since the preview. Every value from the file goes into the page as
 * text (textContent), never as markup.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth;
  var MAX_BYTES = 5 * 1024 * 1024;   // the form's answers are a few hundred KB at most
  var me = null, rows = null, missing = [], plan = null, busy = false;

  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function say(id, msg, kind) { var e = $(id); e.textContent = msg || ''; e.className = 'status-line' + (kind ? ' ' + kind : ''); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function errText(err) { return String((err && (err.code || err.message)) || ''); }

  /** An element with a class and its text (as text). */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** One list row: the title, meta parts and notes, all as text. */
  function row(title, meta, notes) {
    var li = el('li', 'stack-row'), head = el('div', 'stack-row-head');
    head.appendChild(el('span', 'stack-row-title', title));
    li.appendChild(head);
    if (meta.length) {
      var line = el('div', 'stack-row-meta');
      meta.forEach(function (m) { line.appendChild(el('span', null, m)); });
      li.appendChild(line);
    }
    (notes || []).forEach(function (n) { li.appendChild(el('p', 'stack-row-note' + (n.cls ? ' ' + n.cls : ''), n.text)); });
    return li;
  }

  function fill(listId, cardId, items, make) {
    var list = $(listId);
    list.textContent = '';
    items.forEach(function (it) { list.appendChild(make(it)); });
    if (cardId) show(cardId, items.length > 0);
  }

  /** What an import writes for him, in words. */
  function parts(it) {
    if (it.write && it.write.record && it.write.profile) return 'Private details and profile';
    return it.write && it.write.record ? 'Private details' : 'Profile';
  }

  function render() {
    var p = plan;
    $('iu-summary').textContent = plural(p.answers, 'answer', 'answers') + ' in the file.' +
      (p.older ? ' ' + plural(p.older, 'older answer was', 'older answers were') + ' replaced by a later answer from the same brother.' : '');
    $('iu-missing').textContent = missing.length ? 'Not in the file, so not imported: ' + missing.join(', ') + '.' : '';
    show('iu-missing', missing.length > 0);
    $('iu-n-ready').textContent = String(p.ready.length);
    $('iu-n-same').textContent = String(p.same.length);
    $('iu-n-skipped').textContent = String(p.skipped.length);
    $('iu-n-unmatched').textContent = String(p.unmatched.length);

    $('iu-ready-hint').textContent = p.ready.length
      ? 'Import writes these answers to each brother\'s private details and profile. Anything left out is not written: fix it by hand later, or he fixes it on his next update.'
      : 'Nothing new to import.';
    fill('iu-ready-list', null, p.ready, function (it) {
      var meta = ['Roll ' + it.roll, 'Row ' + it.row, parts(it)], notes = [];
      if (it.formName && it.formName !== it.name) notes.push({ text: 'On the form: ' + it.formName });
      it.problems.forEach(function (pr) { notes.push({ text: 'Left out: ' + pr, cls: 'iu-left-out' }); });
      return row(it.name, meta, notes);
    });
    var b = $('btn-import');
    b.textContent = 'Import ' + plural(p.ready.length, 'brother', 'brothers');
    show('btn-import', p.ready.length > 0);

    fill('iu-unmatched-list', 'iu-card-unmatched', p.unmatched, function (it) {
      return row(it.formName || '(no name on the form)', (it.roll ? ['Roll ' + it.roll] : []).concat(['Row ' + it.row]),
        [{ text: it.why + (it.account ? ' The account: ' + it.account + '.' : '') }]);
    });
    fill('iu-skipped-list', 'iu-card-skipped', p.skipped, function (it) { return row(it.name, ['Roll ' + it.roll, 'Row ' + it.row], it.why ? [{ text: it.why }] : []); });
    fill('iu-same-list', 'iu-card-same', p.same, function (it) { return row(it.name, ['Roll ' + it.roll]); });
    show('iu-preview', true);
  }

  /**
   * directory, memberRecords, memberProfiles and the updates of every update window's term (updates/{term}: the whole
   * updates node cannot be read) as stored now. A refused or failed read rejects: the import is never planned against
   * "nothing stored" or "no update sent".
   */
  function loadStored() {
    var db = firebase.database();
    function read(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }
    return Promise.all([read('directory'), read('memberRecords'), read('memberProfiles'), read('updateWindows')]).then(function (r) {
      var terms = Object.keys(r[3] && typeof r[3] === 'object' ? r[3] : {}).filter(function (t) { return /^[FS]\d\d$/.test(t); });
      return Promise.all(terms.map(function (t) { return read('updates/' + t); })).then(function (u) {
        var updates = {};
        terms.forEach(function (t, i) { updates[t] = u[i]; });
        return { directory: r[0], records: r[1], profiles: r[2], updates: updates };
      });
    });
  }
  function planFrom(st) { return C.importPlan(rows, st.directory, st.records, st.profiles, st.updates); }
  /** What Import would write, to tell whether the plan changed since the preview. */
  function planKey(p) { return JSON.stringify(p.ready.map(function (it) { return [it.uid, it.row, it.write]; })); }

  function reset() {
    rows = null; plan = null; missing = [];
    show('iu-preview', false);
    say('iu-write-status', '');
  }

  function onText(text, name) {
    var table, head;
    try { table = C.parseCsv(text); } catch (e) { return say('iu-status', e.message, 'error'); }
    head = C.importHeaderMap(table[0]);
    if (head.problems.length) {
      return say('iu-status', 'This does not look like the form\'s answers. ' + head.problems.join(' ') + ' Download the Form Responses tab of the sheet as a .csv file.', 'error');
    }
    rows = table.slice(1).map(function (cells) { return C.importRow(head.map, cells); });
    missing = head.missing;
    say('iu-status', 'Checking ' + name + ' against the accounts…');
    loadStored().then(function (st) {
      plan = planFrom(st);
      render();
      say('iu-status', name + ' is read. Nothing is saved until you press Import.');
    }, function (err) {
      say('iu-status', /permission/i.test(errText(err))
        ? 'Member records cannot be read yet: the database rules for them are not published. Nothing can be imported until the owner publishes them.'
        : 'Could not read the accounts and member records. Check your connection and pick the file again.', 'error');
    });
  }

  function onFile() {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f || busy) return;
    reset();
    if (f.size > MAX_BYTES) return say('iu-status', 'That file is too big to be the form\'s answers. Download the Form Responses tab as a .csv file.', 'error');
    say('iu-status', 'Reading ' + f.name + '…');
    var rd = new FileReader();
    rd.onload = function () { onText(String(rd.result || ''), f.name); };
    rd.onerror = function () { say('iu-status', 'Could not read that file. Pick it again.', 'error'); };
    rd.readAsText(f);
  }

  function onImport() {
    if (busy || !plan || !plan.ready.length) return;
    var n = plan.ready.length, shown = planKey(plan);
    if (!global.confirm('Import the form answers of ' + plural(n, 'brother', 'brothers') + '? Their private details and profiles are written now. ' +
      'Brothers whose update was sent or whose details were saved on the site are not touched.')) return;
    busy = true;
    $('btn-import').disabled = true;
    say('iu-write-status', 'Checking again…');
    loadStored().then(function (st) {
      var fresh = planFrom(st);
      if (planKey(fresh) !== shown) {
        plan = fresh;
        render();
        say('iu-write-status', 'Something changed since the preview (a brother sent his own update, or an account changed). Nothing was imported. Check the list and press Import again.', 'error');
        return;
      }
      var writes = C.importWrites(fresh, me.uid, new Date().toISOString());
      say('iu-write-status', 'Importing…');
      return firebase.database().ref().update(writes).then(function () {
        var done = 'Imported ' + plural(n, 'brother', 'brothers') + '.';
        return loadStored().then(function (st2) { plan = planFrom(st2); render(); say('iu-write-status', done, 'success'); },
          function () { say('iu-write-status', done + ' Reload the page to see the list again.', 'success'); });
      });
    }).catch(function (err) {
      say('iu-write-status', 'Nothing was imported: ' + (/permission/i.test(errText(err))
        ? 'the database refused it. The rules for member records may not be published yet.'
        : ((err && err.message) || 'something went wrong. Try again.')), 'error');
    }).then(function () {
      busy = false;
      $('btn-import').disabled = false;
    });
  }

  A.requireAdmin().then(function (profile) {
    if (!profile) return;
    me = profile;
    A.initNav(profile);
    $('iu-file').addEventListener('change', onFile);
    $('btn-import').addEventListener('click', onImport);
  });
})(typeof window !== 'undefined' ? window : this);
