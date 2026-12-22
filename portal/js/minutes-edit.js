/**
 * Write minutes (attendance capability: the Scribe and exec). The draft saves itself to minutesDrafts/{term}/{id}, which
 * brothers cannot read; Publish writes minutes/{term}/{id}, then removes the draft.
 * Nothing typed may get lost: a save never goes over someone else's, the form is locked while one step runs (step), and
 * what is not saved yet is also kept on this device (keep). Tests: scripts/minutes-edit-tests.js.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore, esc = C.esc;
  var SAVE_AFTER = 2000, SLOW_AFTER = 8000;
  var me = null, term = null, S = null, directory = {}, events = {}, drafts = {}, live = {};
  var id = null, dirty = false, timer = null, saving = null, conflict = false, busy = false, dropping = false, tried = false;
  var stamp = null, seen = null;   // what this page last read or wrote: the draft's updatedAt, and version() of the published one
  var sent;                        // the updatedAt of the last draft that was sent: it may arrive although the answer never does
  var kept = {}, TAB = Math.random().toString(36).slice(2, 8);   // copies on this device (keep); each tab has its own
  var picked = '', roll = Promise.resolve(), rollNote = '';   // the chapter picked last, and its roll call being read
  var CONFLICT = 'Someone else changed these minutes since you opened them, so your changes are not saved. Copy what you need, then press Open the newer version at the bottom.';
  var SLOW = 'No answer yet. Check your connection and keep this page open.';
  function $(x) { return document.getElementById(x); }
  function show(x, on) { $(x).classList.toggle('hidden', !on); }
  /** The line at the bottom of the screen while minutes are open, else the one under the list. */
  function say(msg, kind) {
    var at = $('editor').classList.contains('hidden') ? 'me-list-status' : 'me-status';
    ['me-status', 'me-list-status'].forEach(function (x) { var t = x === at ? msg || '' : ''; if ($(x).textContent !== t) $(x).textContent = t; });
    $(at).className = 'status-line' + (at === 'me-status' ? ' minutes-save' : '') + (kind ? ' ' + kind : '');
  }
  function plain(msg) { var e = new Error(msg); e.plain = true; return e; }   // an error whose text is for the person
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function draftPath(k) { return 'minutesDrafts/' + term + '/' + k; }
  function livePath(k) { return 'minutes/' + term + '/' + k; }
  function val(path) { return PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); }
  function version(m) { return m ? m.correctedAt || m.publishedAt || null : null; }

  // ── The list ──

  function renderItems() {
    var all = {};
    Object.keys(live).forEach(function (k) { all[k] = live[k]; });
    Object.keys(drafts).forEach(function (k) { all[k] = drafts[k]; });
    Object.keys(kept).forEach(function (k) { all[k] = kept[k].m; });
    var rows = M.sorted(all);
    $('me-items').innerHTML = rows.length ? rows.map(function (m) {
      var state = live[m.key] ? pill('Published', 'good') + (drafts[m.key] ? ' ' + pill('Unpublished changes', 'warn') : '') : drafts[m.key] ? pill('Draft', 'warn') : '';
      if (kept[m.key]) state += ' ' + pill('Not saved yet', 'bad');
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(m.title || 'No title yet') + '</span><span class="stack-row-key">' + state + '</span></div>' +
        '<div class="stack-row-meta"><span>' + esc(m.date ? C.shortDate(m.date) : 'No date yet') + '</span></div><p class="stack-row-note"><button type="button" class="btn-text me-open" data-id="' + esc(m.key) + '"' + (busy ? ' disabled' : '') + '>Open</button></p></li>';
    }).join('') : '<li class="section-empty">No minutes yet this semester.</li>';
    $('me-items').querySelectorAll('.me-open').forEach(function (b) { b.addEventListener('click', function () { open(this.getAttribute('data-id')); }); });
  }

  function reload() {
    return Promise.all([val('minutes/' + term), val('minutesDrafts/' + term)]).then(function (r) { live = r[0] || {}; drafts = r[1] || {}; readKept(); renderItems(); });
  }

  // ── The editor ──

  function linkRow(l) {
    l = l || {};
    var n = document.createElement('div'); n.className = 'minutes-row me-link';
    n.innerHTML = '<label class="field-label">Name<input class="field l-label" maxlength="160" autocomplete="off" value="' + esc(l.label || '') + '"></label>' +
      '<label class="field-label">Address<input class="field l-url" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(l.url || '') + '"></label>' +
      '<label class="field-label">Due (optional)<input class="field l-due" type="date" value="' + esc(l.due || '') + '"></label><button type="button" class="btn-text row-x">Remove this link</button>';
    $('me-links').appendChild(n); wireRemove(n); return n;
  }
  function businessRow(b) {
    b = b || {};
    function num(cls, label, v) { return '<label class="field-label">' + label + '<input class="field ' + cls + '" type="number" min="0" max="9999" inputmode="numeric" value="' + esc(v == null ? '' : v) + '"></label>'; }
    var n = document.createElement('div'); n.className = 'minutes-row me-biz';
    n.innerHTML = '<label class="field-label">What it was<textarea class="field b-what" rows="2" maxlength="600">' + esc(b.what || '') + '</textarea></label>' +
      '<label class="field-label">Result<select class="field b-result">' + Object.keys(M.RESULTS).map(function (k) { return '<option value="' + k + '"' + (k === (b.result || 'passed') ? ' selected' : '') + '>' + esc(M.RESULTS[k]) + '</option>'; }).join('') + '</select></label>' +
      '<div class="minutes-counts">' + num('b-yes', 'For', b.yes) + num('b-no', 'Against', b.no) + num('b-abstain', 'Abstained', b.abstain) + '</div>' +
      '<label class="field-label">Note (optional)<textarea class="field b-note" rows="2" maxlength="1000">' + esc(b.note || '') + '</textarea></label><button type="button" class="btn-text row-x">Remove this row</button>';
    $('me-business').appendChild(n); wireRemove(n); return n;
  }
  function wireRemove(n) { n.querySelector('.row-x').addEventListener('click', function () { n.parentNode.removeChild(n); changed(); }); }

  function fill(m) {
    m = m || {};
    $('me-event').value = m.eventId && events[m.eventId] ? m.eventId : '';
    $('me-title').value = m.title || ''; $('me-date').value = m.date || ''; $('me-place').value = m.place || '';
    $('me-start').value = m.start || ''; $('me-end').value = m.end || '';
    $('me-present').value = m.present == null ? '' : m.present; $('me-active').value = m.active == null ? '' : m.active;
    $('me-slides').value = m.slidesUrl || ''; $('me-why').value = '';
    $('me-links').innerHTML = ''; M.list(m.links).forEach(linkRow);
    $('me-business').innerHTML = ''; M.list(m.business).forEach(businessRow);
    $('me-sections').innerHTML = M.SECTIONS.map(function (s) {
      return '<label class="field-label" for="s-' + s[0] + '">' + esc(s[1]) + '</label><textarea class="field me-sec" id="s-' + s[0] + '" data-k="' + s[0] + '" rows="3">' + esc((m.sections || {})[s[0]] || '') + '</textarea>';
    }).join('');
    picked = $('me-event').value; rollNote = ''; tried = false;
    renderState();
  }
  function read() {
    var m = { eventId: $('me-event').value, title: $('me-title').value, date: $('me-date').value, place: $('me-place').value, start: $('me-start').value, end: $('me-end').value,
      present: $('me-present').value, active: $('me-active').value, slidesUrl: $('me-slides').value, links: [], business: [], sections: {} };
    if (events[m.eventId]) m.type = events[m.eventId].type || '';
    $('me-links').querySelectorAll('.me-link').forEach(function (n) { m.links.push({ label: n.querySelector('.l-label').value, url: n.querySelector('.l-url').value, due: n.querySelector('.l-due').value }); });
    $('me-business').querySelectorAll('.me-biz').forEach(function (n) {
      m.business.push({ what: n.querySelector('.b-what').value, result: n.querySelector('.b-result').value, yes: n.querySelector('.b-yes').value, no: n.querySelector('.b-no').value, abstain: n.querySelector('.b-abstain').value, note: n.querySelector('.b-note').value });
    });
    $('me-sections').querySelectorAll('.me-sec').forEach(function (n) { m.sections[n.getAttribute('data-k')] = n.value; });
    return M.clean(m);
  }

  /** What to look at before publishing. It only warns. */
  function warnings(m) {
    var out = M.warnings(m).map(function (w) { return w.where + ' looks like it has ' + w.what + '. Every brother would see it.'; });
    var twin = m.eventId && [live, drafts].some(function (all) { return Object.keys(all).some(function (k) { return k !== id && all[k].eventId === m.eventId; }); });
    if (twin) out.unshift('The list at the top already has minutes for this chapter.');
    return out;
  }
  /** What stops Publish. */
  function problems(m) { return M.problems(m, C.ymd(new Date())).concat(live[id] && !$('me-why').value.trim() ? ['Say what changed, so brothers know what to read again.'] : []); }

  function renderState() {
    var m = read(), warn = warnings(m), bad = tried ? problems(m) : [], pub = live[id];
    function items(a) { return a.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); }
    $('me-quorum').textContent = M.presentText(m, S) || rollNote;
    $('me-state').textContent = pub ? 'Published ' + C.shortDate(new Date(pub.publishedAt)) + (pub.publishedByName ? ' by ' + pub.publishedByName : '') + '. Brothers keep seeing that version until you publish again.' : 'Only officers can see this draft. Brothers see it once you publish.';
    $('btn-publish').textContent = pub ? 'Publish the changes' : 'Publish'; $('btn-publish').disabled = conflict;
    $('btn-discard').textContent = conflict ? 'Open the newer version' : pub ? 'Drop my changes' : 'Delete draft';
    show('btn-discard', conflict || !!drafts[id]); show('me-why-row', !!pub); show('me-warn', warn.length > 0); show('me-bad', bad.length > 0);
    $('me-warn').innerHTML = items(warn); $('me-bad').innerHTML = items(bad);
  }

  // ── One step at a time ──

  function lock(on) {
    busy = on; $('me-form').disabled = on; $('btn-new').disabled = on;
    $('me-items').querySelectorAll('.me-open').forEach(function (b) { b.disabled = on; });
  }
  /** Runs work with the form locked, so nothing typed meanwhile is lost or lands in other minutes. sorry: what to say when it fails. */
  function step(msg, sorry, work) {
    if (busy) return Promise.resolve();
    lock(true); say(msg);
    var slow = setTimeout(function () { say(SLOW); }, SLOW_AFTER);
    return roll.then(work).catch(function (err) { say(err && err.plain ? err.message : sorry + ' Check your connection and try again.', 'error'); })
      .then(function () { clearTimeout(slow); lock(false); if (id) renderState(); });
  }

  /** Shows minutes k. was: { stamp, seen } and, from a copy on this device, { sent }. */
  function begin(k, m, was) {
    id = k; stamp = was.stamp || null; seen = was.seen || null; sent = was.sent;
    dirty = false; conflict = false;
    show('editor', true); fill(m); $('editor').scrollIntoView();
  }
  function close() { clearTimeout(timer); id = null; dirty = false; conflict = false; show('editor', false); }
  /** Opens minutes k: what this device kept goes first, unless stored asks for what the database has. */
  function load(k, stored) {
    return Promise.all([val(draftPath(k)), val(livePath(k))]).then(function (r) {
      if (r[0]) drafts[k] = r[0]; else delete drafts[k];
      if (r[1]) live[k] = r[1]; else delete live[k];
      readKept();
      renderItems();
      var x = !stored && kept[k];
      if (x) { begin(k, x.m, x); if (keep()) unkeep(x.key); delete kept[k]; dirty = true; return save(); }   // now this tab's copy; save() sees whether it still may
      if (!r[0] && !r[1]) { close(); throw plain('That draft is not there any more. Someone deleted it.'); }
      begin(k, r[0] || r[1], { stamp: r[0] && r[0].updatedAt, seen: version(r[1]) }); say('');
    });
  }
  function open(k, stored) { return step('Opening…', 'Could not open it.', function () { return leave().then(function () { return load(k, stored); }); }); }
  function startNew() {
    return step('', 'Could not start new minutes.', function () {
      return leave().then(function () { begin(PortalOps.db.ref('minutesDrafts/' + term).push().key, {}, {}); say(''); });
    });
  }

  /** Title, date, start and the count present from the events list and roll call. */
  function pickEvent() {
    var key = $('me-event').value, ev = events[key] || {}, had = picked, k = id;
    // What came with the chapter picked before does not fit this one. What was typed before any was picked stays.
    function put(x, v) { if (v || had) $('me-' + x).value = v || ''; }
    put('title', ev.title); put('date', ev.date); put('start', ev.time); put('present', ''); put('active', '');
    picked = key; rollNote = key ? 'Reading roll call…' : ''; changed();
    if (!key) return;
    var was = [$('me-present').value, $('me-active').value];
    roll = val('attendance/' + term + '/' + key).then(function (marks) {
      if (id !== k || picked !== key) return;
      function active(u) { return directory[u] && C.isActiveStatus(directory[u].status, S); }
      if (marks) {
        // A count typed while roll call was being read stays.
        if ($('me-present').value === was[0]) $('me-present').value = Object.keys(marks).filter(function (u) { return active(u) && marks[u] && marks[u].present; }).length;
        if ($('me-active').value === was[1]) $('me-active').value = Object.keys(directory).filter(active).length;
        rollNote = ''; changed();
      } else { rollNote = 'No roll call was saved for this one. Type the count yourself.'; renderState(); }
    }).catch(function () { if (id === k && picked === key) { rollNote = 'Roll call could not be read. Type the count yourself.'; renderState(); } });
  }

  // ── Saving ──

  // What is not in the database yet is kept on this device too: a phone can close the page without asking. Only a save, or a
  // person who chose to drop it, removes a copy; never a question at the start, because a browser may answer that by itself.
  function keepKey(k) { return 'minutes:' + me.uid + ':' + term + ':' + k; }
  /** True when the copy is on the device. */
  function keep() { try { localStorage.setItem(keepKey(id) + ':' + TAB, JSON.stringify({ m: read(), at: new Date().getTime(), stamp: stamp, seen: seen, sent: sent })); return true; } catch (e) { return false; } }
  function unkeep(key) { try { localStorage.removeItem(key); } catch (e) {} }
  function forget(k) { unkeep(keepKey(k) + ':' + TAB); }
  /** Fills kept with what this device kept earlier: the newest copy of each. A copy that did arrive goes. */
  function readKept() {
    var pre = keepKey(''), keys = [], i;
    kept = {};
    try { for (i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (e) { return; }
    keys.forEach(function (key) {
      if (key.indexOf(pre) !== 0 || key.slice(-TAB.length - 1) === ':' + TAB) return;   // this tab's own copy is on the screen
      var k = key.slice(pre.length).split(':')[0], x = null;
      try { x = JSON.parse(localStorage.getItem(key)); } catch (e) { x = null; }
      if (!x || !x.m) return unkeep(key);
      var same = JSON.stringify(M.clean(x.m));
      if ([drafts[k], live[k]].some(function (m) { return m && JSON.stringify(M.clean(m)) === same; })) return unkeep(key);
      if (!kept[k] || (x.at || 0) > (kept[k].at || 0)) { x.key = key; kept[k] = x; }
    });
  }

  function changed() {
    dirty = true; keep(); renderState(); clearTimeout(timer);
    if (conflict) return say(CONFLICT, 'error');
    say('Not saved yet.'); timer = setTimeout(function () { save().catch(saveFailed); }, SAVE_AFTER);
  }
  function saveFailed(err) { say(err.message, 'error'); renderState(); }
  function clash() { conflict = true; return plain(CONFLICT); }

  /** Refuses when someone else saved or deleted the draft, or published, since this page last read or wrote them. A write of this page that arrived without an answer is not someone else's. */
  function unchanged(k) {
    return Promise.all([val(draftPath(k) + '/updatedAt'), val(livePath(k) + '/correctedAt'), val(livePath(k) + '/publishedAt')]).then(function (r) {
      var d = r[0] || null, v = r[1] || r[2] || null;
      if (d === sent) stamp = d;
      if (d !== stamp || v !== seen) throw clash();
    });
  }
  /**
   * One write that only goes through while fits(what is there now) is true: the database settles a tie, and Firebase never
   * sends it again later on its own, as it does with a plain update. It asks with null before it has read: had says that
   * something was there, and then null is the answer, so what someone deleted meanwhile does not come back. A failure is
   * passed on one tick later: until then Firebase answers a read from its old copy, not from the database.
   */
  function put(path, m, fits, had) {
    return PortalOps.db.ref(path).transaction(function (now) { return now ? (fits(now) ? m : undefined) : had ? null : m; }, undefined, false)
      .then(function (r) { if (!r.committed || (m && !r.snapshot.exists())) throw clash(); },
        function (err) { return new Promise(function (ok, no) { setTimeout(function () { no(err); }, 0); }); });
  }
  /** Writes the draft; null deletes it. */
  function putDraft(k, m) {
    sent = m ? m.updatedAt : null;
    return put(draftPath(k), m, function (now) { return (now.updatedAt || null) === stamp; }, !!stamp);
  }
  /** Saves the draft now. */
  function save() {
    clearTimeout(timer);
    if (saving) return saving.then(save, save);
    if (!dirty || !id || dropping) return Promise.resolve();
    if (conflict) return Promise.reject(plain(CONFLICT));
    var k = id, m = read(), at = new Date().toISOString(), slow = setTimeout(function () { say(SLOW); }, SLOW_AFTER);
    m.updatedAt = at; m.updatedBy = me.uid; m.updatedByName = me.name || '';
    dirty = false;
    saving = unchanged(k).then(function () { var p = putDraft(k, m); keep(); return p; }).then(function () {
      clearTimeout(slow); saving = null; stamp = at; drafts[k] = m; renderItems(); renderState();
      if (dirty) return;   // typed since: its own save is on the way
      forget(k); say('Draft saved at ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.');
    }, function (err) {
      clearTimeout(slow); saving = null; dirty = true;
      throw err && err.plain ? err : plain('The draft did not save. Check your connection; it tries again at your next change.');
    });
    return saving;
  }
  /** Before other minutes open: the open ones are saved first. After a conflict they cannot be, so ask. */
  function leave() {
    if (!conflict) return save();
    if (!confirm('Your changes are not saved, because someone else changed these minutes. Leave your changes behind?')) return Promise.reject(plain(CONFLICT));
    clearTimeout(timer); forget(id); dirty = false; return Promise.resolve();
  }

  function publish() {
    return step('Checking…', 'Could not publish.', function () {
      var m = read(), k = id, pub = live[k], why = $('me-why').value.trim(), warn = warnings(m), now;
      tried = true;
      if (problems(m).length) throw plain('Not published. What is missing is listed above the Publish button.');
      if (!confirm((pub ? 'Publish the changes to "' : 'Publish "') + m.title + '" to every brother?' + (warn.length ? '\n\nCheck first:\n' + warn.join('\n') : ''))) return say(dirty ? 'Not saved yet.' : '');
      say('Publishing…'); dirty = true;
      return save().then(function () {
        say('Publishing…'); now = new Date().toISOString();
        m.publishedAt = pub ? pub.publishedAt : now; m.publishedBy = pub ? pub.publishedBy : me.uid; m.publishedByName = pub ? pub.publishedByName || '' : me.name || '';
        if (pub) { m.correctedAt = now; m.correctedBy = me.uid; m.correctedNote = why; }
        return put(livePath(k), m, function (cur) { return version(cur) === seen; }).catch(function (err) {
          if (conflict) throw err;
          // No answer is not a no: look whether they went out before saying that they did not.
          return val(livePath(k)).then(function (cur) { if (version(cur) !== version(m)) throw version(cur) === seen ? err : clash(); });
        }).catch(function (err) { if (conflict) { dirty = true; keep(); } throw err; });   // someone else published first: this text is on the screen only
      }).then(function () {
        live[k] = m; seen = version(m); dirty = false;
        // They are out. A draft someone else saved in the meantime stays, and the next save here notices it.
        return putDraft(k, null).then(function () { delete drafts[k]; stamp = null; }, function () { conflict = false; });
      }).then(function () {
        forget(k);
        PortalOps.logChange(term, 'minutes', k, (pub ? 'Corrected the minutes of ' : 'Published the minutes of ') + m.date + (why ? ': ' + why : ''), me);
        renderItems(); fill(m); say(pub ? 'Changes published.' : 'Published. Every brother can read it now.', 'success');
      });
    });
  }

  function discard() {
    if (conflict) return open(id, true);   // leave() asks first
    var k = id, pub = live[k];
    if (!confirm(pub ? 'Drop the changes you have not published? The published minutes stay.' : 'Delete this draft? This cannot be undone.')) return;
    return step(pub ? 'Dropping your changes…' : 'Deleting…', pub ? 'Could not drop them.' : 'Could not delete it.', function () {
      clearTimeout(timer); dropping = true;   // a save that was waiting its turn does not start any more
      return (saving || Promise.resolve()).catch(function () {}).then(function () { return unchanged(k); }).then(function () { return putDraft(k, null); }).then(function () {
        forget(k); delete drafts[k]; dirty = false;
        if (pub) return load(k, true).then(function () { say('Changes dropped.', 'success'); });
        close(); renderItems(); say('Draft deleted.', 'success');
      }).then(function () { dropping = false; }, function (err) { dropping = false; throw err; });
    });
  }

  function copyEmail() {
    var text = M.emailText(read(), S, location.origin + '/portal/minutes' + (live[id] ? '?term=' + term + '#m-' + id : ''));
    function done() { say('Copied. Paste it into the email.', 'success'); }
    function byHand() {
      var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(t); if (ok) done(); else say('Your browser did not allow copying.', 'error');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, byHand); else byHand();
  }

  function init() {
    PortalAuth.requirePerm(['attendance']).then(function (profile) {
      if (!profile) return null;
      me = profile; PortalAuth.initNav(profile);
      return PortalOps.loadSettings();
    }).then(function (s) {
      if (!s) return null;
      term = PortalOps.currentTerm(); S = PortalOps.termSettings(s, term);
      $('me-term').textContent = C.termName(term);
      return Promise.all([PortalOps.loadDirectory(), val('events/' + term)]).then(function (r) {
        directory = r[0]; events = r[1] || {};
        var today = C.ymd(new Date());
        $('me-event').innerHTML = '<option value="">Not on the list</option>' + Object.keys(events).filter(function (k) { return events[k].date && events[k].date <= today; })
          .sort(function (a, b) { return events[b].date.localeCompare(events[a].date); }).map(function (k) { return '<option value="' + esc(k) + '">' + esc(events[k].title + ' · ' + C.shortDate(events[k].date)) + '</option>'; }).join('');
        $('me-event').addEventListener('change', pickEvent);
        $('editor').addEventListener('input', function (e) { if (e.target.id === 'me-why') renderState(); else if (e.target.id !== 'me-event') changed(); });
        $('btn-new').addEventListener('click', startNew);
        $('btn-link').addEventListener('click', function () { linkRow().querySelector('.l-label').focus(); });
        $('btn-business').addEventListener('click', function () { businessRow().querySelector('.b-what').focus(); });
        $('btn-publish').addEventListener('click', publish); $('btn-discard').addEventListener('click', discard); $('btn-copy').addEventListener('click', copyEmail);
        global.addEventListener('beforeunload', function (e) { if (dirty || saving || busy) { e.preventDefault(); e.returnValue = ''; } });
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && dirty && !busy) save().catch(saveFailed); });
        return reload();
      }).then(function () { show('page-status', false); show('page-body', true);
        if (Object.keys(kept).length) say('This device has minutes that were not saved. Open them in the list above to save them.', 'error');
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
