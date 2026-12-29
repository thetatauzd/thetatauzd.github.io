/**
 * Chapter Settings — every number the site computes from, editable with
 * history: policy groups, event types, positions (and what they can do),
 * member statuses, and the term rollover wizard.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var esc = C.esc;
  var me = null, S = null, term = null;

  function $(id) { return document.getElementById(id); }

  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }

  // ── Saving ──

  var saving = '';   // the status line of the save that is on its way
  function notRead(id) { setStatus(id, 'The stored numbers could not be read, so nothing was saved. Try again.', 'error'); }
  /**
   * What a Save button does. id: its status line; save: reads the boxes and calls store. What is stored is read first, so
   * that the save is built on it and undoes nothing that was saved since this page was opened. One at a time.
   */
  function onSave(id, save) {
    if (saving === id) return;   // pressed twice: it is on its way
    if (saving) return setStatus(id, 'Another change is still being saved. Press Save again in a moment.', 'error');
    saving = id; setStatus(id, 'Saving…');
    reload().then(function () { saving = ''; save(); }, function () { saving = ''; notRead(id); });
  }
  /** Locks the group or table around a status line while it is saved, or what is typed in it meanwhile is lost without a word. Gives back what unlocks it. */
  function lock(id) {
    var held = Array.prototype.filter.call(($(id).closest('.setup-step') || $(id).closest('.portal-card')).querySelectorAll('input, select, button'), function (el) { return !el.disabled; });
    held.forEach(function (el) { el.disabled = true; });
    return function () { held.forEach(function (el) { el.disabled = false; }); };
  }
  /**
   * Asks why and saves settings/{node}. what: the group or table to draw again (reload); done: what the status line says then.
   * The question can stay open for a while, and value does not hold what somebody else saved meanwhile: then nothing is saved.
   */
  function store(node, value, what, id, ask, done) {
    var seen = JSON.stringify(S[node]), note = prompt(ask, ''); if (note === null) return setStatus(id, '');
    var unlock = lock(id);
    saving = id;
    reload().then(function () {
      if (JSON.stringify(S[node]) !== seen) return setStatus(id, 'Somebody else saved a change just now, so nothing was saved. Press Save again.', 'error');
      return PortalOps.saveSettings(node, value, me, note).then(function () {
        setStatus(id, done, 'success');
        return reload(what).catch(function () { setStatus(id, 'Saved. The page could not read the numbers again: reload it to see them.', 'success'); });
      }, function (err) { setStatus(id, err.message || 'Could not save. Try again.', 'error'); });
    }, function () { notRead(id); }).then(function () { saving = ''; unlock(); });
  }

  // ── Policy groups: a schema drives the form ──

  var GROUPS = [
    { key: 'standing', title: 'Standing', source: 'Standards Board procedures XV', fields: [
      ['warningThreshold', 'Warning at (demerits)', 'int'], ['badStandingThreshold', 'Bad standing at (demerits)', 'int']] },
    { key: 'service', title: 'Service', source: 'Standards Board procedures XI–XIII; hours set by the chapter', fields: [
      ['service.hoursRequired', 'Brother hours per term', 'num'], ['service.internalRequired', 'Of those, internal', 'num'], ['service.externalRequired', 'Of those, external', 'num'],
      ['service.kindsFrom', 'First term internal and external count (like S27)', 'term'],
      ['service.pnmHours', 'PNM hours', 'num'], ['service.pnmInternal', 'Of those, internal (PNM)', 'num'], ['service.pnmEvents', 'PNM different service events', 'int'], ['service.pnmEventsFrom', 'First term PNM events count (like S27)', 'term'], ['service.perHourShort', 'Demerits per hour short (next term)', 'num'],
      ['service.extraHourErases', 'Demerits erased per extra hour', 'num']] },
    { key: 'pd', title: 'PD hours', source: 'Passed by the chapter; not in the bylaws text yet. Pledges owe none.', fields: [
      ['pd.fromTerm', 'First term they count (like S27)', 'term'], ['pd.hoursRequired', 'Brother hours per term', 'num'],
      ['pd.perHourShort', 'Demerits per hour short (next term, 0 for none)', 'num']] },
    { key: 'buyout', title: 'Buy-out fine', source: 'Standards Board procedures XV.ii', fields: [
      ['buyout.base', 'Base amount ($)', 'num'], ['buyout.baseDemerits', 'At demerits', 'int'], ['buyout.step', 'Step amount ($)', 'num'], ['buyout.stepDemerits', 'Per further demerits', 'int'], ['buyout.cap', 'Cap ($)', 'num']] },
    { key: 'dues', title: 'Dues and late fees', source: 'Bylaws Art. V Sec. 1', fields: [
      ['dues.amount', 'Brother dues ($)', 'num'], ['dues.pnmAmount', 'PNM dues ($)', 'num'], ['dues.earlyAlumAmount', 'Early alumnus dues ($)', 'num'],
      ['dues.graceDays', 'Days after due date before late', 'int'], ['dues.lateLadder', 'Late fee per week, first weeks ($, comma-separated)', 'list'], ['dues.lateAfterLadder', 'Late fee per week after that ($)', 'num'],
      ['dues.demeritsIfLate', 'Demerits for unpaid dues past due', 'int']] },
    { key: 'attendance', title: 'Attendance', source: 'Bylaws Art. II Sec. 11', fields: [
      ['attendance.excuseHoursBefore', 'Excuse must arrive (hours before)', 'int'], ['attendance.sicknessNeedsNote', "Sickness needs a doctor's note", 'bool']] },
    { key: 'quorum', title: 'Quorum', source: 'Bylaws Art. III Sec. 13', fields: [
      ['quorum.business', 'Business (fraction of active)', 'num'], ['quorum.membership', 'Membership / elections / bylaws (fraction)', 'num']] },
    { key: 'pledge', title: 'Pledging', source: 'Bylaws Art. II Sec. 5–8', fields: [
      ['pledge.minWeeks', 'Minimum weeks', 'int'], ['pledge.chats', 'Coffee chats with brothers (goal)', 'int'], ['pledge.alumniChats', 'Coffee chats with alumni (goal)', 'int'], ['pledge.bidPct', 'Bid: % favorable', 'num'], ['pledge.initiationPct', 'Initiation: % favorable', 'num'], ['pledge.initiationMinActiveFraction', 'Initiation: fraction of active brothers voting', 'num'],
      ['pledge.depledgePct', 'De-pledge: % favorable', 'num'], ['pledge.flagStdDevs', 'Flag PNMs this many std. dev. below mean', 'num'],
      ['pledge.nationalExam', 'National exam required', 'bool'], ['pledge.chapterExam', 'Chapter exam required', 'bool'], ['pledge.pinningFee', 'Pinning fee ($, for information: inside PNM dues)', 'num'], ['pledge.initiationFee', 'Initiation fee ($, for information: inside PNM dues)', 'num']] },
    { key: 'gpa', title: 'GPA', source: 'Bylaws Art. II Sec. 2, Art. III Sec. 1', fields: [['gpa.member', 'Members', 'num'], ['gpa.officer', 'Officers', 'num']] }
  ];

  function get(obj, path) { return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj); }
  function set(obj, path, v) { var ks = path.split('.'); var o = obj; ks.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; }); o[ks[ks.length - 1]] = v; }

  function box(f) { return $('pf-' + f[0].replace(/\./g, '-')); }
  function boxText(f, v) { return f[2] === 'list' ? (v || []).join(', ') : v == null ? '' : String(v); }
  /** What a number box holds, or NaN when that is nothing or no number. */
  function num(text) { var v = text.trim() === '' ? NaN : Number(text); return isFinite(v) ? v : NaN; }

  /** The boxes and buttons of every group, drawn once. fillGroup keeps them up to date. */
  function renderPolicy() {
    var p = S.policy;
    $('policy-groups').innerHTML = GROUPS.map(function (g) {
      var inputs = g.fields.map(function (f) {
        var v = get(p, f[0]); var id = 'pf-' + f[0].replace(/\./g, '-');
        var input = f[2] === 'bool' ? '<label style="display:flex; gap:0.4rem; align-items:center; margin-top:1.2rem;"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '> yes</label>'
          : '<input id="' + id + '" class="field" ' + (f[2] === 'list' ? '' : f[2] === 'term' ? 'maxlength="3" autocapitalize="characters" autocomplete="off" ' : 'type="number" step="' + (f[2] === 'int' ? '1' : 'any') + '" ') + 'value="' + esc(boxText(f, v)) + '">';
        return '<div style="flex:1 1 200px;"><label class="field-label" for="' + id + '">' + esc(f[1]) + '</label>' + input + '</div>';
      }).join('');
      return '<section class="setup-step"><h3>' + esc(g.title) + ' <span class="step-hint group-source" style="margin:0; font-weight:400;">' + esc(g.source) + '</span></h3><div class="add-row">' + inputs + '</div>' +
        '<div class="add-row" style="align-items:center; margin-top:0.5rem;"><button type="button" class="btn btn-primary btn-small pol-save" data-g="' + g.key + '" style="margin:0;">Save ' + esc(g.title.replace(/^[A-Z](?=[a-z])/, function (x) { return x.toLowerCase(); })) + '</button><span class="status-line" id="pol-status-' + g.key + '" style="margin:0;"></span></div></section>';
    }).join('');
    $('policy-groups').querySelectorAll('.pol-save').forEach(function (b) { var g = b.getAttribute('data-g'); b.addEventListener('click', function () { onSave('pol-status-' + g, function () { savePolicyGroup(g); }); }); });
  }

  /** The stored numbers in the boxes of a group. was: the numbers before; a box that shows another one has been typed in and stays. Without it every box is filled. */
  function fillGroup(g, was) {
    g.fields.forEach(function (f) {
      var el = box(f), v = get(S.policy, f[0]), old = was && get(was, f[0]);
      if (f[2] === 'bool') { if (!was || el.checked === !!old) el.checked = !!v; }
      else if (!was || el.value === boxText(f, old)) el.value = boxText(f, v);
    });
  }

  function savePolicyGroup(gkey) {
    var g = GROUPS.find(function (x) { return x.key === gkey; });
    var next = JSON.parse(JSON.stringify(S.policy));
    var changes = [], problem = null;
    g.fields.forEach(function (f) {
      var el = box(f), v, bad = null;
      if (f[2] === 'bool') v = el.checked;
      else if (f[2] === 'term') { v = el.value.trim().toUpperCase(); if (!C.TERM_RE.test(v)) bad = f[1] + ': type a term code like S27 or F27.'; }
      else if (f[2] === 'list') { v = el.value.split(',').filter(function (x) { return x.trim() !== ''; }).map(num); if (!v.length || v.some(isNaN)) bad = f[1] + ': type a number.'; }
      else {
        v = num(el.value);
        if (isNaN(v)) bad = f[1] + ': type a number.';
        else if (f[2] === 'int' && v % 1 !== 0) bad = f[1] + ': type a whole number.';
      }
      problem = problem || bad;
      if (JSON.stringify(v) !== JSON.stringify(get(S.policy, f[0]))) changes.push(f[1] + ': ' + JSON.stringify(get(S.policy, f[0])) + ' → ' + JSON.stringify(v));
      set(next, f[0], v);
    });
    var sv = next.service || {};
    if (!problem && gkey === 'service' && sv.internalRequired + sv.externalRequired > sv.hoursRequired) problem = 'Internal and external hours together are more than the hours per term.';
    if (!problem && gkey === 'service' && sv.pnmInternal > sv.pnmHours) problem = 'The internal hours of a PNM are more than the PNM hours.';
    if (problem) return setStatus('pol-status-' + gkey, problem, 'error');
    if (!changes.length) return setStatus('pol-status-' + gkey, 'Nothing changed.');
    store('policy', next, gkey, 'pol-status-' + gkey, 'Why is this changing? (kept in the history)\n\n' + changes.join('\n'), 'Saved.');
  }

  // ── The tables ──

  function boxes(tr) { return Array.prototype.slice.call(tr.querySelectorAll('input, select')); }
  /** True when a box holds something else than it was drawn with. */
  function typedIn(el) {
    if (el.type === 'checkbox') return el.checked !== (el.getAttribute('checked') !== null);
    var o = el.tagName === 'SELECT' && el.querySelector('option[selected]');
    return el.value !== (o ? o.value : el.getAttribute('value') || '');
  }
  /** Puts what is typed in a row into fresh, the same row as it is stored now. Its other boxes hold the newest numbers. */
  function keepTyped(tr, fresh) {
    boxes(tr).filter(typedIn).forEach(function (el) {
      var to = boxes(fresh).filter(function (x) { return x.className === el.className && x.getAttribute('data-p') === el.getAttribute('data-p'); })[0];
      if (to) { to.value = el.value; to.checked = el.checked; }
    });
  }
  /**
   * Draws the rows of a table. was: the rows as they were stored before; then only a row that is stored differently now is drawn
   * again, and a box somebody typed in keeps that until its own table is saved. Without it every row is drawn.
   */
  function drawTable(id, all, row, was) {
    var body = $(id), list = C.sortByOrder(C.values(all));
    if (!was) { body.innerHTML = list.map(row).join(''); return; }
    var open = PortalAuth.openRows(body);
    list.forEach(function (o) {
      var html = row(o), tr = Array.prototype.filter.call(body.querySelectorAll('tr'), function (x) { return x.getAttribute('data-key') === o.key; })[0];
      if (tr && html === row(was[o.key])) return;
      body.insertAdjacentHTML('beforeend', html);
      if (!tr) return;
      var fresh = body.removeChild(body.children[body.children.length - 1]);
      keepTyped(tr, fresh); body.replaceChild(fresh, tr);
    });
    PortalAuth.openRows(body, open);
  }

  /** Add puts its row under the others. Drawing the whole table again would drop what is typed there and not saved. */
  function addRow(tbody, row, all, key) { var o = {}; o[key] = all[key]; $(tbody).insertAdjacentHTML('beforeend', row(C.values(o)[0])); }

  // ── Event types ──

  /** Attending 'Other' or 'Pledge' gives no credit: the box is hidden there (it would double-credit an event like the September lock-in) unless it already holds a number. */
  function noAttendedBox(t) { return (t.key === 'other' || t.key === 'pledge') && !Number(t.attended); }
  function eventTypeRow(t) {
    return '<tr data-key="' + esc(t.key) + '"><td class="phone-hide"><code>' + esc(t.key) + '</code></td><td class="wide" data-label="Label"><input class="field et-label" value="' + esc(t.label) + '" style="max-width:180px; padding:0.3rem 0.4rem;"></td>' +
      '<td data-label="Unexcused"><input class="field et-un" type="number" step="1" value="' + esc(t.unexcused || 0) + '" style="max-width:70px; padding:0.3rem 0.4rem;"></td><td data-label="Excused"><input class="field et-ex" type="number" step="1" value="' + esc(t.excused || 0) + '" style="max-width:70px; padding:0.3rem 0.4rem;"></td>' +
      '<td data-label="Free / term"><input class="field et-free" type="number" step="1" value="' + esc(t.freePerTerm || 0) + '" style="max-width:70px; padding:0.3rem 0.4rem;"></td><td data-label="Attended">' + (noAttendedBox(t) ? '<span class="muted-note">Not used</span>' : '<input class="field et-att" type="number" step="1" value="' + esc(t.attended || 0) + '" style="max-width:70px; padding:0.3rem 0.4rem;">') + '</td><td class="wide" data-label="Source"><input class="field et-src" value="' + esc(t.source || '') + '" style="max-width:320px; padding:0.3rem 0.4rem;"></td></tr>';
  }
  function saveEventTypes() {
    var next = {}, problem = null;
    $('et-tbody').querySelectorAll('tr').forEach(function (tr, i) {
      var k = tr.getAttribute('data-key'), cur = S.eventTypes[k] || {}, label = tr.querySelector('.et-label').value.trim() || k;
      function whole(box) {
        var el = tr.querySelector(box), v = el ? num(el.value) : 0;   // no box: Attended is not used there
        if (v % 1 !== 0) problem = problem || label + ': type a whole number for ' + el.closest('td').getAttribute('data-label') + '.';
        return v;
      }
      next[k] = { label: label, order: cur.order || (100 + i), unexcused: whole('.et-un'), excused: whole('.et-ex'), freePerTerm: whole('.et-free'), attended: whole('.et-att'), source: tr.querySelector('.et-src').value.trim() };
    });
    if (problem) return setStatus('et-status', problem, 'error');
    store('eventTypes', next, 'eventTypes', 'et-status', 'Why are the event types changing? (kept in the history)', 'Saved.');
  }
  function addEventType() {
    var label = $('et-new').value.trim(); if (!label) return;
    var key = C.nameKey(label); if (S.eventTypes[key]) return setStatus('et-status', 'That key already exists.', 'error');
    S.eventTypes[key] = { label: label, order: 50, unexcused: 0, excused: 0, freePerTerm: 0, attended: 0, source: '' };
    $('et-new').value = ''; addRow('et-tbody', eventTypeRow, S.eventTypes, key); setStatus('et-status', 'Added. Set its numbers and click Save event types.');
  }

  // ── PD hours: what counts ──

  function pdKindRow(k) {
    return '<tr data-key="' + esc(k.key) + '"><td class="wide" data-label="Name"><input class="field pk-label" maxlength="80" aria-label="Name" value="' + esc(k.label) + '" style="padding:0.3rem 0.4rem;"></td>' +
      '<td data-label="Hours"><input class="field pk-hours" aria-label="Hours" type="number" min="0" max="24" step="0.25" inputmode="decimal" value="' + esc(k.hours || 0) + '" style="max-width:80px; padding:0.3rem 0.4rem;"></td>' +
      '<td data-label="Asks for a date"><input type="checkbox" class="pk-dated" aria-label="Asks for a date"' + (k.dated === false ? '' : ' checked') + '></td>' +
      '<td data-label="Offered"><input type="checkbox" class="pk-on" aria-label="Offered"' + (k.off ? '' : ' checked') + '></td>' +
      '<td class="wide" data-label="What to send as proof"><input class="field pk-hint" aria-label="What to send as proof" value="' + esc(k.hint || '') + '" style="padding:0.3rem 0.4rem;"></td></tr>';
  }
  function savePdKinds() {
    var next = {}, problem = null;
    $('pk-tbody').querySelectorAll('tr').forEach(function (tr, i) {
      var k = tr.getAttribute('data-key'), cur = S.pdKinds[k] || {}, label = tr.querySelector('.pk-label').value.trim() || k, hours = num(tr.querySelector('.pk-hours').value);
      if (isNaN(hours)) problem = problem || label + ': type a number for Hours.';
      else if (hours < 0 || hours > C.MAX_SERVICE_HOURS) problem = problem || label + ': hours must be between 0 and ' + C.MAX_SERVICE_HOURS + '.';
      next[k] = { label: label, order: cur.order || (100 + i), hours: hours, dated: tr.querySelector('.pk-dated').checked, off: !tr.querySelector('.pk-on').checked, hint: tr.querySelector('.pk-hint').value.trim() };
    });
    if (problem) return setStatus('pk-status', problem, 'error');
    store('pdKinds', next, 'pdKinds', 'pk-status', 'Why is this list changing? (kept in the history)', 'Saved. Entries already sent keep their hours.');
  }
  function addPdKind() {
    var label = $('pk-new').value.trim(); if (!label) return;
    var key = C.nameKey(label); if (S.pdKinds[key]) return setStatus('pk-status', 'That one is already in the list.', 'error');
    S.pdKinds[key] = { label: label, order: 95, hours: 1, dated: true, hint: '' };
    $('pk-new').value = ''; addRow('pk-tbody', pdKindRow, S.pdKinds, key); setStatus('pk-status', 'Added. Set its hours and press Save list.');
  }

  // ── Positions ──

  // Only an admin may grant these: settings (this page and terms), standards (excuse reasons and photos) and
  // tree (family tree standing) and members (member records). A non-admin sees the boxes disabled, and savePositions
  // keeps their stored value. The list is OpsCore.ADMIN_ONLY_PERMS, the same four the database rules guard.
  function lockedFor(perm) { return C.ADMIN_ONLY_PERMS.indexOf(perm) !== -1 && !(me && me.role === 'admin'); }

  function positionRow(p) {
    var perms = C.PERMS.filter(function (x) { return x !== 'admin'; });
    return '<tr data-key="' + esc(p.key) + '"><td class="phone-hide"><code>' + esc(p.key) + '</code></td><td class="fold-keep"><input class="field pos-label" aria-label="Label" value="' + esc(p.label) + '" style="max-width:220px; padding:0.3rem 0.4rem;">' + PortalAuth.ROW_MORE + '</td>' +
      '<td data-label="Group"><select class="field pos-group" style="max-width:120px; padding:0.3rem 0.4rem;">' + Object.keys(C.POSITION_GROUPS).map(function (g) { return '<option value="' + g + '"' + (C.positionGroup(p) === g ? ' selected' : '') + '>' + g + '</option>'; }).join('') + '</select></td>' +
      '<td data-label="Order"><input class="field pos-order" type="number" value="' + esc(p.order || 0) + '" style="max-width:70px; padding:0.3rem 0.4rem;"></td>' +
      '<td class="wide perm-cell" data-label="Can do">' + perms.map(function (k) { return '<label style="display:inline-flex; gap:0.25rem; align-items:center; margin-right:0.6rem; font-size:0.85rem;"><input type="checkbox" class="pos-perm" data-p="' + k + '"' + ((p.perms || {})[k] ? ' checked' : '') + (lockedFor(k) ? ' disabled title="Only an admin can change this"' : '') + '> ' + esc(C.PERM_LABELS[k] || k) + '</label>'; }).join('') + '</td></tr>';
  }
  function savePositions() {
    var next = {};
    $('pos-tbody').querySelectorAll('tr').forEach(function (tr) {
      var k = tr.getAttribute('data-key'), checked = {}, locked = {};
      // Store false too, or a default true comes back. A box this officer cannot change keeps its RAW stored value
      // (not the defaults-merged one), or a non-admin save would send a value that differs from the database.
      tr.querySelectorAll('.pos-perm').forEach(function (cb) { var p = cb.getAttribute('data-p'); checked[p] = cb.checked; locked[p] = lockedFor(p); });
      var perms = C.positionPermsToSave((((S.rawPositions || {})[k]) || {}).perms, checked, locked);
      next[k] = { label: tr.querySelector('.pos-label').value.trim() || k, group: tr.querySelector('.pos-group').value, order: parseInt(tr.querySelector('.pos-order').value, 10) || 0, perms: perms };
    });
    store('positions', next, 'positions', 'pos-status', 'Why are positions changing? (kept in the history)', 'Saved. Now press Recompute permissions from positions on User management.');
  }
  function addPosition() {
    var label = $('pos-new').value.trim(); if (!label) return;
    var key = C.nameKey(label); if (S.positions[key]) return setStatus('pos-status', 'That key already exists.', 'error');
    S.positions[key] = { label: label, group: 'chair', order: 60, perms: {} };
    $('pos-new').value = ''; addRow('pos-tbody', positionRow, S.positions, key); PortalAuth.openRows($('pos-tbody'), [key]); setStatus('pos-status', 'Added. Tick what it can do and click Save positions.');
  }

  // ── Statuses ──

  function statusRow(s) {
    var locked = s.key === 'pending' || s.key === 'active' || s.key === 'pnm';
    return '<tr data-key="' + esc(s.key) + '"><td class="phone-hide"><code>' + esc(s.key) + '</code></td><td class="wide" data-label="Label"><input class="field st-label" value="' + esc(s.label) + '" style="max-width:200px; padding:0.3rem 0.4rem;"></td>' +
      ['countsAsActive', 'chargedDues', 'votes'].map(function (f) { return '<td data-label="' + { countsAsActive: 'Counts as active', chargedDues: 'Charged dues', votes: 'Votes' }[f] + '"><input type="checkbox" class="st-' + f + '"' + (s[f] ? ' checked' : '') + (locked && f !== 'chargedDues' ? ' disabled' : '') + '></td>'; }).join('') + '</tr>';
  }
  function saveStatuses() {
    var next = {};
    $('st-tbody').querySelectorAll('tr').forEach(function (tr) {
      var k = tr.getAttribute('data-key'); var cur = S.statuses[k] || {};
      next[k] = { label: tr.querySelector('.st-label').value.trim() || k, order: cur.order || 0, countsAsActive: tr.querySelector('.st-countsAsActive').checked, chargedDues: tr.querySelector('.st-chargedDues').checked, votes: tr.querySelector('.st-votes').checked };
    });
    store('statuses', next, 'statuses', 'st-status', 'Why are statuses changing?', 'Saved.');
  }

  // ── History ──

  function renderHistory() {
    PortalOps.db.ref('settings/history').limitToLast(40).once('value').then(function (s) {
      var list = C.values(s.val() || {}).sort(function (a, b) { return String(b.changedAt).localeCompare(String(a.changedAt)); });
      $('hist-list').innerHTML = list.length ? list.map(function (h) {
        return '<details class="cand"><summary><span class="cand-name">' + esc(C.fmtDate(h.changedAt)) + ' · ' + esc(h.group) + ' · ' + esc(h.changedByName || '') + (h.note ? ' — ' + esc(h.note) : '') + '</span></summary><div class="rd"><pre style="white-space:pre-wrap; font-size:0.78rem; margin:0;">' + esc(JSON.stringify(h.after, null, 1)) + '</pre></div></details>';
      }).join('') : '<p class="section-empty">No changes recorded yet.</p>';
    }).catch(function () { $('hist-list').innerHTML = '<p class="section-empty">History not readable.</p>'; });
  }

  // Each table: its body, its part of the settings, its row.
  var TABLES = [['et-tbody', 'eventTypes', eventTypeRow], ['pk-tbody', 'pdKinds', pdKindRow], ['pos-tbody', 'positions', positionRow], ['st-tbody', 'statuses', statusRow]];

  /** Reads everything stored and shows it. saved: the group or table that was just saved, drawn whole. In all others what is typed and not saved stays. */
  function reload(saved) {
    return PortalOps.loadSettings(true).then(function (s) {
      var was = S;
      // A row that was added and not saved yet is still on the page, so the settings go on holding it.
      if (was) TABLES.forEach(function (t) { Object.keys(was[t[1]]).forEach(function (k) { if (!s[t[1]][k]) s[t[1]][k] = was[t[1]][k]; }); });
      S = s; term = PortalOps.currentTerm();
      $('term-pill').textContent = C.termName(term);
      $('pos-admin-hint').classList.toggle('hidden', !lockedFor('settings'));
      if (was) GROUPS.forEach(function (g) { fillGroup(g, g.key === saved ? null : was.policy); }); else renderPolicy();
      TABLES.forEach(function (t) { drawTable(t[0], S[t[1]], t[2], was && t[1] !== saved ? was[t[1]] : null); });
      renderHistory();
    });
  }

  function init() {
    PortalAuth.requirePerm('settings').then(function (profile) {
      if (!profile) return;
      me = profile; PortalAuth.initNav(profile);
      [['btn-et-save', 'et-status', saveEventTypes], ['btn-pk-save', 'pk-status', savePdKinds], ['btn-pos-save', 'pos-status', savePositions], ['btn-st-save', 'st-status', saveStatuses]]
        .forEach(function (b) { $(b[0]).addEventListener('click', function () { onSave(b[1], b[2]); }); });
      $('btn-et-add').addEventListener('click', addEventType);
      $('btn-pk-add').addEventListener('click', addPdKind);
      $('btn-pos-add').addEventListener('click', addPosition);
      return reload();
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
