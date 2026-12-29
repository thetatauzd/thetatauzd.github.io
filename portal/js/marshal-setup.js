/**
 * Set up, the last tab of the Pledge dashboard (marshal.html): who is waiting to be let in, and the class itself (name, time and place,
 * dates with what is due, the overview and the PD project in words, links). Uses what js/marshal.js has read (global.PledgeDash).
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, P = global.PledgeCore, esc = C.esc;
  var D = null, $ = null;
  var waiting = [], letting = false;                             // waiting: [{ uid, name, email, sub, pending }]
  var form = null, formOf = null, dirty = false, saving = false; // form: what is typed, { isNew, label, time, place, note, overview, project, rows, links }; formOf: its class
  var version = '';                                              // updatedAt of the class as the form shows it

  // ── Waiting to be let in ──

  /** Sign-ups that asked for Pledge, and pledges who are in no class or were de-pledged. */
  function loadWaiting() {
    return Promise.all([D.read('users'), D.read('pledges'), D.read('pledgeClasses')]).then(function (r) {
      // A class made on another phone since this page was opened: the page is read again, or it would ask for one.
      var known = D.get().classes, isNew = Object.keys(r[2] || {}).some(function (k) { return !known[k]; });
      if (!isNew) return r;
      return D.reload().then(function () {
        // Last semester's class was shown until now. It gives way to the new one, unless something here is not saved yet.
        var d = D.get(), id = openOne(d);
        if (id && id !== d.classId && !P.takesIn(d.classes[d.classId], D.today(), d.term) && !dirty && !(form && form.isNew && form.asked) && !d.typing) return D.pickClass(id);
      }).then(function () { return r; }, function () { return r; });
    }).then(function (r) {
      var d = D.get(), all = r[0] || {}, pledges = r[1] || {};
      waiting = Object.keys(all).map(function (uid) {
        var u = all[uid] || {}, p = pledges[uid] || {}, asks = u.role === 'pending' && u.requestedStatus === 'pnm';
        var out = u.status === 'pnm' && u.role !== 'admin' && (!p.classId || !d.classes[p.classId] || !!p.depledgedAt);
        if (!asks && !out) return null;
        return { uid: uid, name: u.name || u.email || uid, email: u.email || '', pending: asks, gone: !!p.depledgedAt, sub: p.depledgedAt ? 'De-pledged ' + C.shortDate(p.depledgedAt) : asks ? '' : 'In no class' };
      }).filter(Boolean).sort(function (a, b) { return (b.pending - a.pending) || a.name.localeCompare(b.name); });
      renderWaiting();
    }, function () { waiting = []; renderWaiting(); D.setStatus('su-status', 'The sign-ups could not be read. Reload the page.', 'error'); });
  }

  /** The newest class that still takes people in, or null. */
  function openOne(d) {
    var on = {}; Object.keys(d.classes).forEach(function (k) { if (P.takesIn(d.classes[k], D.today(), d.term)) on[k] = d.classes[k]; });
    return P.newestClass(on);
  }

  function renderWaiting() {
    var d = D.get(), other = d.classes[openOne(d)], cls = d.classes[d.classId], asks = waiting.filter(function (w) { return w.pending; }).length, open = P.takesIn(cls, D.today(), d.term), kept = {};
    D.each('#su-list .su-cb', function (c) { if (c.checked) kept[c.value] = true; });
    $('su-list').innerHTML = waiting.map(function (w) {
      return '<li><label><input type="checkbox" class="su-cb" value="' + esc(w.uid) + '"' + (kept[w.uid] ? ' checked' : '') + (D.may() ? '' : ' disabled') + '><span class="pick-main"><span>' + esc(w.name) + '</span><span class="pick-sub">' + esc([w.sub, w.email].filter(Boolean).join(', ')) + '</span></span></label></li>';
    }).join('') || '<li class="section-empty">Nobody is waiting.</li>';
    $('su-waiting').textContent = asks ? String(asks) : ''; $('su-waiting').classList.toggle('hidden', !asks);
    $('su-class').textContent = !waiting.length ? '' : open ? 'They go into ' + (cls.label || 'the class') + '. Tick only people you know.' : other ? 'Pick ' + (other.label || 'this semester\u2019s class') + ' at the top first.' : 'Make this semester\u2019s class first, below.';
    $('btn-su-in').classList.toggle('hidden', !D.may() || !waiting.length); $('btn-su-all').classList.toggle('hidden', !D.may() || waiting.filter(function (w) { return !w.gone; }).length < 2);
    $('btn-su-in').disabled = letting || !open;
  }

  /** What puts one person into the class, and marks them present when its first meeting is today. old: pledges/{uid} as it is now. */
  function classWrites(uid, old, d, cls) {
    var out = {}, now = new Date().toISOString(), first = P.roll(cls)[0];
    var entry = old.classId === d.classId ? Object.assign({}, old) : {};
    delete entry.depledgedAt;
    out['pledges/' + uid] = Object.assign(entry, { classId: d.classId, startDate: cls.startDate || D.today(), updatedBy: d.me.uid, updatedAt: now });
    if (first && first.date === D.today()) out['pledgeAttendance/' + d.classId + '/' + first.key + '/' + uid] = { present: true, markedBy: d.me.uid, markedAt: now };
    return out;
  }

  /**
   * One after the other, each in one save, so that one who is refused does not stop the rest. Each is read again right before: two
   * officers can do this at the same meeting, and whoever is in the class already keeps what is stored (exams, the first day).
   */
  function letIn() {
    var d = D.get(), cls = d.classes[d.classId], picked = [], failed = [], done = 0;
    if (letting || !P.takesIn(cls, D.today(), d.term)) return;
    D.each('#su-list .su-cb', function (c) { if (c.checked) picked.push(c.value); });
    var people = waiting.filter(function (w) { return picked.indexOf(w.uid) !== -1; });
    if (!people.length) return D.setStatus('su-status', 'Tick who you let in.', 'error');
    letting = true; $('btn-su-in').disabled = true;
    function one(w) {
      function now() { return Promise.all([D.read('users/' + w.uid), D.read('pledges/' + w.uid)]).then(function (r) { return { u: r[0] || {}, old: r[1] || {} }; }); }
      function add(x) {
        if (x.u.status !== 'pnm') throw new Error('no longer a sign-up or a pledge');
        if (x.old.classId !== d.classId || x.old.depledgedAt) return PortalOps.db.ref().update(classWrites(w.uid, x.old, d, cls));
      }
      return now().then(function (x) {
        if (x.u.role !== 'pending') return add(x);
        // Refused, because the other officer's save came in between? Then they are a pledge now, and most often in the class too.
        return PortalOps.saveUser(w.uid, { status: 'pnm', rollNumber: '' }, d.me, classWrites(w.uid, x.old, d, cls)).catch(function (err) {
          return now().then(function (y) { if (y.u.role === 'pending') throw err; return add(y); }, function () { throw err; });
        });
      });
    }
    people.reduce(function (before, w) {
      return before.then(function () { D.setStatus('su-status', 'Saving ' + (done + failed.length + 1) + ' of ' + people.length + '\u2026'); return one(w); }).then(function () { done++; }, function () { failed.push(w.name); });
    }, Promise.resolve()).then(function () {
      return D.reload().catch(function () {}).then(loadWaiting);
    }).then(function () {
      letting = false; renderWaiting();
      D.setStatus('su-status', failed.length ? (done ? done + ' let in. ' : '') + 'Not saved: ' + failed.join(', ') + '. Try again, or ask an admin to approve them on User management.' : done + (done === 1 ? ' pledge is' : ' pledges are') + ' in the class.', failed.length ? 'error' : 'success');
    });
  }

  // ── The class ──

  /** The boxes with one text each: [id, field]. A class keeps them under the same names. */
  var BOXES = [['pc-label', 'label'], ['pc-time', 'time'], ['pc-place', 'place'], ['pc-note', 'note'], ['pc-overview', 'overview'], ['pc-project', 'project']];
  /** What the first class starts with: a name without an address is not shown to the pledges. */
  var FIRST_LINKS = ['PNM handout', 'Contact sheet'];

  function rowsOf(cls) { return P.dates(cls).map(function (r) { return { key: r.key, title: r.title, date: r.date, pay: r.pay, where: r.where }; }); }
  function withInit(rows) { return rows.some(function (r) { return r.key === P.INITIATION; }) ? rows : rows.concat([{ key: P.INITIATION, title: 'Initiation', date: '', pay: 0, where: '' }]); }
  function linksOf(cls, addresses) {
    var all = (cls && cls.links) || {};
    return C.sortByOrder(Object.keys(all).map(function (k) { return { label: all[k].label || '', url: addresses ? all[k].url || '' : '', order: Number(all[k].order) || 0 }; }));
  }

  /** The semester a new class is most likely for: this one, or the next when this one has its class. Also before Start. */
  function newTerm(d) {
    var term = C.termDue(d.term, D.today()) || d.term, taken = Object.keys(d.classes).some(function (k) { return (d.classes[k] || {}).termId === term; });
    return taken && C.nextTerm(term) || term;
  }

  /** asked: New class was pressed, so it stays when the page is drawn again. */
  function openClass(isNew, asked) {
    var d = D.get(), cls = d.classes[isNew ? P.newestClass(d.classes) : d.classId] || null;
    dirty = false; formOf = isNew ? '' : d.classId; version = isNew ? '' : String(cls.updatedAt || '');
    form = isNew
      ? { isNew: true, asked: !!asked, label: C.termName(newTerm(d)) + ' PC', time: (cls && cls.time) || '', place: (cls && cls.place) || '', note: (cls && cls.note) || '', overview: (cls && cls.overview) || '', project: (cls && cls.project) || '', rows: P.firstRows(cls),
        links: cls ? linksOf(cls, false) : FIRST_LINKS.map(function (l) { return { label: l, url: '' }; }) }
      : { isNew: false, label: cls.label || '', time: cls.time || '', place: cls.place || '', note: cls.note || '', overview: cls.overview || '', project: cls.project || '', rows: withInit(rowsOf(cls)), links: linksOf(cls, true) };
    drawClass();
  }

  function drawClass() {
    $('pc-title').textContent = form.isNew ? 'New class' : 'The class';
    $('btn-pc-new').classList.toggle('hidden', form.isNew || !D.may());
    $('btn-pc-save').textContent = form.isNew ? 'Create the class' : 'Save the class';
    BOXES.forEach(function (x) { $(x[0]).value = form[x[1]]; });
    drawRows(); drawLinks(); drawPay();
    ['btn-pc-save', 'btn-pc-date', 'btn-pc-link'].forEach(function (id) { $(id).classList.toggle('hidden', !D.may()); });
  }

  function box(cls, i, f, label, value, more) { return '<label class="pc-' + f + '"><span class="field-label">' + label + '</span><input class="field ' + cls + '" data-i="' + i + '" data-f="' + f + '" value="' + esc(value) + '"' + (more || '') + ' autocomplete="off"></label>'; }
  function drop(cls, i, what) { return D.may() ? '<button type="button" class="btn-text ' + cls + '" data-i="' + i + '" aria-label="Remove ' + esc(what || 'this row') + '">Remove</button>' : ''; }

  function drawRows() {
    $('pc-dates').innerHTML = form.rows.map(function (r, i) {
      return '<li class="pc-row">' + box('pc-d', i, 'title', 'What', r.title, ' maxlength="80"') + box('pc-d', i, 'date', 'Day', r.date, ' type="date"') + box('pc-d', i, 'pay', 'Due ($)', r.pay || '', ' inputmode="decimal"') +
        box('pc-d', i, 'where', 'Time and place, if another', r.where, ' maxlength="120"') + (r.key === P.INITIATION ? '' : drop('pc-drop', i, r.title)) + '</li>';
    }).join('');
    D.each('#pc-dates .pc-d', function (e) { e.addEventListener('input', function () { form.rows[Number(this.getAttribute('data-i'))][this.getAttribute('data-f')] = this.value; dirty = true; drawPay(); }); });
    D.each('#pc-dates .pc-drop', function (b) { b.addEventListener('click', function () { dropRow(Number(this.getAttribute('data-i'))); }); });
  }
  function dropRow(i) {
    var r = form.rows[i], marks = D.get().marks;
    if (!form.isNew && !marks) return D.setStatus('pc-status', 'This class could not be loaded, so nothing can be removed. Reload the page.', 'error');
    if (!form.isNew && marks[r.key]) return D.setStatus('pc-status', '"' + r.title + '" has a saved roll, so it cannot be removed.', 'error');
    form.rows.splice(i, 1); dirty = true; D.setStatus('pc-status', ''); drawRows(); drawPay();
  }
  function drawLinks() {
    $('pc-links').innerHTML = form.links.map(function (l, i) { return '<li class="pc-row pc-row--link">' + box('pc-l', i, 'label', 'Name', l.label, ' maxlength="80"') + box('pc-l', i, 'url', 'Address', l.url, ' inputmode="url" maxlength="2000"') + drop('pc-unlink', i, l.label) + '</li>'; }).join('') || '<li class="section-empty">No links yet.</li>';
    D.each('#pc-links .pc-l', function (e) { e.addEventListener('input', function () { form.links[Number(this.getAttribute('data-i'))][this.getAttribute('data-f')] = this.value; dirty = true; }); });
    D.each('#pc-links .pc-unlink', function (b) { b.addEventListener('click', function () { form.links.splice(Number(this.getAttribute('data-i')), 1); dirty = true; drawLinks(); }); });
  }

  /** What is in the boxes now: filling in by the browser does not always say so. */
  function collect() {
    BOXES.forEach(function (x) { form[x[1]] = $(x[0]).value; });
    D.each('#pc-dates .pc-d', function (e) { form.rows[Number(e.getAttribute('data-i'))][e.getAttribute('data-f')] = e.value; });
    D.each('#pc-links .pc-l', function (e) { form.links[Number(e.getAttribute('data-i'))][e.getAttribute('data-f')] = e.value; });
  }

  function amount(v) { var s = String(v == null ? '' : v).replace(/[$,\s]/g, ''); return s === '' ? 0 : /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; }
  /** What adds up, and the day the Treasurer gives as the due date: the site has one due date for each charge. */
  function drawPay() {
    var sum = form.rows.reduce(function (s, r) { return s + (amount(r.pay) || 0); }, 0), last = form.rows.reduce(function (d, r) { return amount(r.pay) && r.date > d ? r.date : d; }, '');
    var owed = Number(D.get().S.policy.dues.pnmAmount) || 0;
    $('pc-pay').textContent = !sum ? '' : 'Together ' + C.money(sum) + '.' + (owed && sum !== owed ? ' Pledge dues are ' + C.money(owed) + ' in Chapter Settings.' : '') + (last ? ' When the Treasurer charges the pledge dues, the due date is ' + P.say(last) + '.' : '');
  }

  /** The class as it is stored, or { error }. */
  function readForm() {
    var rows = [], links = {}, meetings = {}, bad = '', n = 0;
    form.rows.forEach(function (r) {
      var title = String(r.title || '').trim(), pay = amount(r.pay);
      if (!title && !r.date && !pay) return;   // an empty row
      if (!title) bad = bad || 'Every date needs a name.';
      if (isNaN(pay)) bad = bad || '"' + title + '": type the amount as a number, like 160.';
      rows.push({ key: r.key, title: title, date: r.date || '', pay: pay, where: String(r.where || '').trim() });
    });
    form.links.forEach(function (l) {
      var label = String(l.label || '').trim(), url = String(l.url || '').trim();
      if (!label && !url) return;
      if (!label) { bad = bad || 'Every link needs a name.'; return; }
      if (url && !/^https?:\/\//i.test(url)) { if (/^[\w-]+(\.[\w-]+)+([\/?#]\S*)?$/.test(url)) url = 'https://' + url; else bad = bad || '"' + label + '" needs an address that starts with https://.'; }
      links['l' + n] = url ? { label: label, url: url, order: n } : { label: label, order: n }; n++;
    });
    var label = form.label.trim(), days = P.classDays(rows), init = rows.filter(function (r) { return r.key === P.INITIATION; })[0];
    if (!label) bad = bad || 'Give the class a name.';
    if (!days.startDate) bad = bad || 'Fill in the day of the first meeting.';
    if (days.targetInitiation && rows.some(function (r) { return r.date > days.targetInitiation; })) bad = bad || 'A date is after ' + init.title + '. Check the days.';
    if (bad) return { error: bad };
    rows.forEach(function (r, i) {
      var m = meetings[r.key] = { title: r.title, date: r.date || null, order: i };
      if (r.pay) m.pay = r.pay;
      if (r.where) m.where = r.where;
    });
    return { termId: P.termOf(days.startDate), label: label, time: form.time.trim() || null, place: form.place.trim() || null, note: form.note.trim() || null, overview: form.overview.trim() || null, project: form.project.trim() || null, startDate: days.startDate, targetInitiation: days.targetInitiation || null, meetings: meetings, links: n ? links : null };
  }

  function save() {
    if (saving) return;
    collect();
    var d = D.get(), isNew = form.isNew, out = readForm(), id = isNew ? C.nameKey(form.label) : d.classId, stamp = new Date().toISOString(), sent;
    if (isNew && (!id || d.classes[id])) return D.setStatus('pc-status', id ? form.label.trim() + ' is already there. Pick it at the top.' : 'Give the class a name.', 'error');
    if (out.error) return D.setStatus('pc-status', out.error, 'error');
    saving = true; $('btn-pc-save').disabled = true; $('btn-pc-new').disabled = true; $('pc-select').disabled = true;
    D.setStatus('pc-status', 'Saving\u2026'); sent = JSON.stringify(form);
    // The name of a new class comes from the semester. One that is there must still be the one the form was filled from: it is saved as a whole.
    (isNew ? PortalOps.requireSameTerm(d.term) : Promise.resolve()).then(function () { return Promise.all([D.read('pledgeClasses/' + id), isNew ? null : D.read('pledgeAttendance/' + id)]); }).then(function (r) {
      var was = r[0], rolls = r[1] || {}, gone, updates = {}, at = 'pledgeClasses/' + id;
      if (isNew && was) throw new Error('A class with that name already exists. Reload the page.');
      if (!isNew && String((was || {}).updatedAt || '') !== version) throw new Error('Somebody else changed this class in the meantime, so nothing was saved. Reload the page.');
      if (isNew) updates[at] = Object.assign({}, out, PortalOps.audit(d.me), { updatedBy: d.me.uid, updatedAt: stamp });
      else {
        // The roll can have been taken on another phone since this page was opened.
        gone = Object.keys(was.meetings || {}).filter(function (k) { return rolls[k] && !out.meetings[k]; })[0];
        if (gone) throw new Error('"' + ((was.meetings[gone] || {}).title || 'A date') + '" has a saved roll, so it cannot be removed. Reload the page.');
        // An older class can have begun before its first meeting. That day only changes when the first meeting does.
        if (was.startDate && P.classDays(P.dates(was)).startDate === out.startDate) { out.startDate = was.startDate; out.termId = P.termOf(was.startDate) || out.termId; }
        Object.keys(out).forEach(function (k) { updates[at + '/' + k] = out[k]; });
        updates[at + '/updatedBy'] = d.me.uid; updates[at + '/updatedAt'] = stamp;
        // Their weeks are counted from the day kept with each of them.
        if (was.startDate !== out.startDate) Object.keys(d.pledges).forEach(function (u) { if (d.pledges[u].classId === id && d.pledges[u].startDate === was.startDate) updates['pledges/' + u + '/startDate'] = out.startDate; });
      }
      return PortalOps.db.ref().update(updates);
    }).then(function () {
      if (JSON.stringify(form) === sent) dirty = false;
      if (isNew) form.isNew = false;
      formOf = id; version = stamp;
      // The class that is shown stays: marks of the roll that are not saved yet stay with it.
      return (isNew ? D.pickClass(id) : D.reload().catch(function () {})).then(loadWaiting).then(function () { D.setStatus('pc-status', isNew ? 'Created.' : 'Saved.', 'success'); });
    }).catch(function (err) { D.setStatus('pc-status', D.said(err), 'error'); }).then(function () {
      saving = false; $('btn-pc-save').disabled = false; $('btn-pc-new').disabled = false; $('pc-select').disabled = false;
    });
  }

  // ── For js/marshal.js ──

  /** Drawn again after every read. What is being typed stays. */
  function render() {
    var d = D.get();
    if (!d.classId) { if (!form || !form.isNew) openClass(true); }
    else if (!dirty && !(form && form.isNew && form.asked)) openClass(false);
    else if (form && !form.isNew && formOf !== d.classId) openClass(false);
    renderWaiting();
  }
  /** Before another class is shown: false when what was typed should stay. */
  function leave() {
    if (dirty && !confirm('What you changed in this class is not saved. Leave it?')) return false;
    dirty = false; form = null; D.setStatus('pc-status', ''); return true;
  }

  function wire() {
    D = global.PledgeDash; $ = D.$;
    $('btn-su-in').addEventListener('click', letIn);
    // Whoever was de-pledged goes back into a class only when they are ticked one by one.
    $('btn-su-all').addEventListener('click', function () { D.each('#su-list .su-cb', function (c) { c.checked = c.checked || !waiting.some(function (w) { return w.gone && w.uid === c.value; }); }); });
    $('btn-su-again').addEventListener('click', function () { D.setStatus('su-status', ''); loadWaiting(); });
    BOXES.forEach(function (x) { $(x[0]).addEventListener('input', function () { form[x[1]] = this.value; dirty = true; }); });
    $('btn-pc-date').addEventListener('click', function () {
      // Never the key of a day that was removed: its roll would be there already.
      var d = D.get(), used = form.rows.map(function (r) { return r.key; }).concat(form.isNew ? [] : Object.keys((d.classes[d.classId] || {}).meetings || {}), form.isNew ? [] : Object.keys(d.marks || {}));
      var top = used.reduce(function (n, k) { var m = /^m(\d+)$/.exec(k); return m ? Math.max(n, Number(m[1])) : n; }, -1);
      var row = { key: 'm' + (top + 1), title: '', date: '', pay: 0, where: '' }, last = form.rows[form.rows.length - 1];
      form.rows.splice(last && last.key === P.INITIATION ? form.rows.length - 1 : form.rows.length, 0, row); dirty = true; drawRows();
    });
    $('btn-pc-link').addEventListener('click', function () { form.links.push({ label: '', url: '' }); dirty = true; drawLinks(); });
    $('btn-pc-new').addEventListener('click', function () { if (dirty && !confirm('What you changed in this class is not saved. Leave it?')) return; D.setStatus('pc-status', ''); openClass(true, true); });
    $('btn-pc-save').addEventListener('click', save);
  }

  global.PledgeSetup = { wire: wire, render: render, leave: leave, loadWaiting: loadWaiting };
})(typeof window !== 'undefined' ? window : this);
