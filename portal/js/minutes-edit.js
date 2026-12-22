/**
 * Write minutes (attendance capability: the Scribe and exec). The draft saves itself to minutesDrafts/{term}/{id}, which
 * brothers cannot read; Publish writes minutes/{term}/{id} and removes the draft in one update.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore, esc = C.esc;
  var SAVE_AFTER = 2000;
  var me = null, term = null, S = null, directory = {}, events = {}, drafts = {}, live = {};
  var id = null, dirty = false, timer = null, saving = null, stamp = null, conflict = false;   // stamp: updatedAt of the draft this page last read or wrote
  var CONFLICT = 'Someone else changed this draft since you opened it, so your changes are not saved. Copy what you need, then open it again.';
  function $(x) { return document.getElementById(x); }
  function show(x, on) { $(x).classList.toggle('hidden', !on); }
  function say(msg, kind) { $('me-status').textContent = msg || ''; $('me-status').className = 'status-line' + (kind ? ' ' + kind : ''); }
  function pill(t, cls) { return '<span class="count-pill ' + (cls || '') + '">' + esc(t) + '</span>'; }
  function draftPath(k) { return 'minutesDrafts/' + term + '/' + k; }
  function val(path) { return PortalOps.db.ref(path).once('value').then(function (s) { return s.val(); }); }

  // ── The list ──

  function renderItems() {
    var all = {};
    Object.keys(live).forEach(function (k) { all[k] = live[k]; });
    Object.keys(drafts).forEach(function (k) { all[k] = drafts[k]; });
    var rows = M.sorted(all);
    $('me-items').innerHTML = rows.length ? rows.map(function (m) {
      var state = live[m.key] ? pill('Published', 'good') + (drafts[m.key] ? ' ' + pill('Unpublished changes', 'warn') : '') : pill('Draft', 'warn');
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + esc(m.title || 'No title yet') + '</span><span class="stack-row-key">' + state + '</span></div>' +
        '<div class="stack-row-meta"><span>' + esc(m.date ? C.shortDate(m.date) : 'No date yet') + '</span></div><p class="stack-row-note"><button type="button" class="btn-text me-open" data-id="' + esc(m.key) + '">Open</button></p></li>';
    }).join('') : '<li class="section-empty">No minutes yet this semester.</li>';
    $('me-items').querySelectorAll('.me-open').forEach(function (b) { b.addEventListener('click', function () { var k = this.getAttribute('data-id'); leave().then(function () { open(k); }).catch(saveFailed); }); });
  }

  function reload() {
    return Promise.all([val('minutes/' + term), val('minutesDrafts/' + term)]).then(function (r) { live = r[0] || {}; drafts = r[1] || {}; renderItems(); });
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
      return '<label class="field-label" for="s-' + s[0] + '">' + esc(s[1]) + '</label><textarea class="field me-sec" id="s-' + s[0] + '" data-k="' + s[0] + '" rows="3" maxlength="8000">' + esc((m.sections || {})[s[0]] || '') + '</textarea>';
    }).join('');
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

  function renderState() {
    var m = read(), warn = M.warnings(m), pub = live[id];
    $('me-quorum').textContent = M.presentText(m, S);
    $('me-state').textContent = pub ? 'Published ' + C.shortDate(pub.publishedAt) + (pub.publishedByName ? ' by ' + pub.publishedByName : '') + '. Brothers keep seeing that version until you publish again.' : 'Only officers can see this draft. Brothers see it once you publish.';
    $('btn-publish').textContent = pub ? 'Publish the changes' : 'Publish';
    $('btn-discard').textContent = pub ? 'Drop my changes' : 'Delete draft';
    show('btn-discard', !!drafts[id]); show('me-why-row', !!pub); show('me-warn', warn.length > 0);
    $('me-warn').innerHTML = warn.map(function (w) { return '<li>' + esc(w.where) + ' looks like it has ' + esc(w.what) + '. Every brother would see it.</li>'; }).join('');
  }

  function open(k) {
    id = k; dirty = false; conflict = false; say('');
    return Promise.all([val(draftPath(k)), val('minutes/' + term + '/' + k)]).then(function (r) {
      if (r[0]) drafts[k] = r[0]; else delete drafts[k];
      if (r[1]) live[k] = r[1]; else delete live[k];
      stamp = r[0] ? r[0].updatedAt || null : null;
      fill(r[0] || r[1]); show('editor', true); $('editor').scrollIntoView();
    }).catch(function () { say('Could not open it. Try again.', 'error'); });
  }
  function startNew() {
    return leave().then(function () {
      id = PortalOps.db.ref('minutesDrafts/' + term).push().key; stamp = null; dirty = false; conflict = false;
      fill({}); show('editor', true); say(''); $('editor').scrollIntoView();
    }).catch(saveFailed);
  }

  /** Title, date, start and the count present from the events list and roll call. */
  function pickEvent() {
    var ev = events[$('me-event').value]; if (!ev) return changed();
    var forId = id, key = $('me-event').value;
    $('me-title').value = ev.title || ''; $('me-date').value = ev.date || '';
    if (ev.time) $('me-start').value = ev.time;
    changed();
    val('attendance/' + term + '/' + key).then(function (marks) {
      if (id !== forId || $('me-event').value !== key || !marks) return;
      function active(u) { return directory[u] && C.isActiveStatus(directory[u].status, S); }
      $('me-present').value = Object.keys(marks).filter(function (u) { return active(u) && marks[u] && marks[u].present; }).length;
      $('me-active').value = Object.keys(directory).filter(active).length;
      changed();
    }).catch(function () { say('Roll call could not be read. Type the count yourself.', 'error'); });
  }

  // ── Saving ──

  function changed() { dirty = true; renderState(); clearTimeout(timer); timer = setTimeout(function () { save().catch(saveFailed); }, SAVE_AFTER); }
  function saveFailed(err) { say((err && err.message) || 'The draft did not save. Check your connection; it tries again at your next change.', 'error'); }

  /** Saves the draft now. Never over a draft someone else saved after this page read it. */
  function save() {
    clearTimeout(timer);
    if (saving) return saving.then(save, save);
    if (!dirty || !id) return Promise.resolve();
    if (conflict) return Promise.reject(new Error(CONFLICT));
    var k = id, m = read(), at = new Date().toISOString();
    dirty = false;
    saving = val(draftPath(k) + '/updatedAt').then(function (now) {
      if ((now || null) !== stamp) { conflict = true; throw new Error(CONFLICT); }
      m.updatedAt = at; m.updatedBy = me.uid; m.updatedByName = me.name || '';
      return PortalOps.db.ref(draftPath(k)).set(m);
    }).then(function () {
      saving = null; stamp = at; drafts[k] = m; renderItems();
      if (id === k) { renderState(); say('Draft saved at ' + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.'); }
    }, function (err) { saving = null; dirty = true; throw err; });
    return saving;
  }
  /** Before another one opens: the open one is saved first. After a conflict it cannot be, so ask. */
  function leave() {
    if (!conflict) return save();
    if (!confirm('Your changes are not saved, because someone else changed this draft. Leave them behind?')) return Promise.reject(new Error(CONFLICT));
    clearTimeout(timer); dirty = false; return Promise.resolve();
  }

  function publish() {
    var m = read(), pub = live[id], bad = M.problems(m, C.ymd(new Date())), k = id, now = new Date().toISOString(), why = $('me-why').value.trim();
    if (bad.length) return say(bad.join(' '), 'error');
    if (pub && !why) return say('Say what changed, so brothers know what to read again.', 'error');
    var warn = M.warnings(m);
    if (!confirm((pub ? 'Publish the changes to "' : 'Publish "') + m.title + '" to every brother?' + (warn.length ? '\n\nCheck first: ' + warn.map(function (w) { return w.where + ' looks like it has ' + w.what; }).join('; ') + '.' : ''))) return;
    var btn = $('btn-publish'); btn.disabled = true; say('Publishing…');
    dirty = true;
    save().then(function () {
      m.publishedAt = pub ? pub.publishedAt : now; m.publishedBy = pub ? pub.publishedBy : me.uid; m.publishedByName = pub ? pub.publishedByName || '' : me.name || '';
      if (pub) { m.correctedAt = now; m.correctedBy = me.uid; m.correctedNote = why; }
      var u = {}; u['minutes/' + term + '/' + k] = m; u[draftPath(k)] = null;
      return PortalOps.db.ref().update(u);
    }).then(function () {
      live[k] = m; delete drafts[k]; stamp = null; dirty = false;
      PortalOps.logChange(term, 'minutes', k, (pub ? 'Corrected the minutes of ' : 'Published the minutes of ') + m.date + (why ? ': ' + why : ''), me);
      renderItems(); fill(m); say(pub ? 'Changes published.' : 'Published. Every brother can read it now.', 'success');
    }).catch(function (err) { say((err && err.message) || 'Could not publish. Try again.', 'error'); }).then(function () { btn.disabled = false; });
  }

  function discard() {
    var k = id, pub = live[k];
    if (!confirm(pub ? 'Drop the changes you have not published? The published minutes stay.' : 'Delete this draft? This cannot be undone.')) return;
    clearTimeout(timer); dirty = false;
    (saving || Promise.resolve()).catch(function () {}).then(function () { return PortalOps.db.ref(draftPath(k)).remove(); }).then(function () {
      delete drafts[k]; stamp = null; dirty = false; renderItems();
      if (pub) { fill(pub); say('Changes dropped.'); } else { id = null; show('editor', false); }
    }).catch(function (err) { say((err && err.message) || 'Could not delete it. Try again.', 'error'); });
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
        $('editor').addEventListener('input', function (e) { if (e.target.id !== 'me-event' && e.target.id !== 'me-why') changed(); });
        $('btn-new').addEventListener('click', startNew);
        $('btn-link').addEventListener('click', function () { linkRow().querySelector('.l-label').focus(); });
        $('btn-business').addEventListener('click', function () { businessRow().querySelector('.b-what').focus(); });
        $('btn-publish').addEventListener('click', publish); $('btn-discard').addEventListener('click', discard); $('btn-copy').addEventListener('click', copyEmail);
        global.addEventListener('beforeunload', function (e) { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });
        return reload();
      }).then(function () { show('page-status', false); show('page-body', true); });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
