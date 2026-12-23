/**
 * Write minutes (attendance capability: the Scribe and exec). The chapter slides fill them in (fillFrom: read by the
 * regent@ script, or pasted), the Scribe edits, and review() shows the email once more before it goes out. The draft saves
 * itself to minutesDrafts/{term}/{id}, which brothers cannot read; Publish writes minutes/{term}/{id}, then removes the draft.
 * Nothing typed may get lost: a save never goes over someone else's, the form is locked while one step runs (step), and
 * what is not saved yet is also kept on this device (keep). Tests: scripts/minutes-edit-tests.js.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore, I = global.MinutesImport, Mail = global.RegentMail, esc = C.esc;
  var SAVE_AFTER = 2000, SLOW_AFTER = 8000;
  var me = null, term = null, S = null, directory = {}, events = {}, drafts = {}, live = {};
  var id = null, dirty = false, timer = null, saving = null, conflict = false, busy = false, dropping = false, tried = false;
  var stamp = null, seen = null;   // what this page last read or wrote: the draft's updatedAt, and version() of the published one
  var sent;                        // the updatedAt of the last draft that was sent: it may arrive although the answer never does
  var kept = {}, TAB = Math.random().toString(36).slice(2, 8);   // copies on this device (keep); each tab has its own
  var more = null;                 // what Fill in did not put in the minutes: { topics, look, leftOut, day, deck }
  var waiting = '';                // what to say when a step takes long
  var mores = {};                  // that list for each minutes opened while the page is open
  var sendIt = null;               // the tick for the email, once the person has touched it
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
  function options(first, keys) { return '<option value="">' + first + '</option>' + keys.map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>'; }).join(''); }
  /** A box as tall as its text. */
  function grow(n) { if (n.style && n.scrollHeight) { n.style.height = 'auto'; n.style.height = n.scrollHeight + 2 + 'px'; } }
  function growAll() { $('me-form').querySelectorAll('textarea').forEach(grow); }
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
    var next = nextChapter(all), ev = events[next];
    show('btn-next', !!next); $('btn-next').setAttribute('data-id', next || '');
    if (next) $('btn-next').textContent = 'Write up ' + (ev.title || 'chapter') + ', ' + C.shortDate(ev.date);
  }
  /** The latest chapter that has no minutes yet. */
  function nextChapter(all) {
    var today = C.ymd(new Date()), done = {};
    Object.keys(all).forEach(function (k) { if (all[k].eventId) done[all[k].eventId] = true; });
    return Object.keys(events).filter(function (k) { return events[k].type === 'chapter' && events[k].date && events[k].date <= today && !done[k]; })
      .sort(function (a, b) { return events[b].date.localeCompare(events[a].date); })[0] || '';
  }

  function reload() {
    return Promise.all([val('minutes/' + term), val('minutesDrafts/' + term)]).then(function (r) { live = r[0] || {}; drafts = r[1] || {}; readKept(); renderItems(); });
  }

  // ── The editor ──

  function moveHtml(but) { return '<label class="row-move"><span class="visually-hidden">Move to</span><select class="field m-to">' + options('Move to…', M.SECTIONS.filter(function (s) { return s[0] !== but; })) + '</select></label>'; }
  /** A row's Move to: its text goes to the end of that report. */
  function wireMove(n, lines, gone) {
    var to = n.querySelector('.m-to'), keys = false;   // with the keyboard every letter picks something: there Enter moves it
    function move() {
      var k = to.value, box = $('s-' + k), t = k ? lines().filter(Boolean).join('\n') : '';
      if (!k) return;
      if (t) box.value = (box.value.trim() ? box.value.replace(/\s+$/, '') + '\n' : '') + t;
      to.value = ''; keys = false; gone(); showReport(k, true); grow(box); changed(); if (!conflict) say('Moved to ' + label(k) + '. Not saved yet.');
    }
    to.addEventListener('pointerdown', function () { keys = false; });
    to.addEventListener('keydown', function (e) { if (e.key === 'Enter' && to.value) { e.preventDefault(); move(); } else if (e.key !== 'Tab') keys = true; });
    to.addEventListener('change', function () { if (!keys) move(); else if (to.value && !conflict) say('Press Enter to move it to ' + label(to.value) + '.'); });
    to.addEventListener('blur', function () { if (keys) { keys = false; to.value = ''; } });
  }
  function label(k) { return M.SECTIONS.filter(function (s) { return s[0] === k; })[0][1]; }
  function drop(n) { n.parentNode.removeChild(n); }
  function dateRow(d) {
    d = d || {};
    var n = document.createElement('div'); n.className = 'minutes-row minutes-date me-date';
    n.innerHTML = '<label class="d-when"><span class="visually-hidden">Date</span><input class="field d-day" type="date" value="' + esc(d.day || '') + '"></label>' +
      '<label class="d-what"><span class="visually-hidden">What happens</span><textarea class="field d-text" rows="1" maxlength="300" placeholder="What happens, when and where">' + esc(d.text || '') + '</textarea></label>' +
      moveHtml() + '<button type="button" class="btn-text row-x">Remove</button>';
    $('me-dates').appendChild(n); wireRemove(n);
    wireMove(n, function () { var t = oneLine(n.querySelector('.d-text').value), day = n.querySelector('.d-day').value; return [t || day ? '- ' + (day ? M.dayLabel(day) + (t ? ': ' : '') : '') + t : '']; }, function () { drop(n); });
    return n;
  }
  function oneLine(t) { return t.replace(/\s*\n\s*/g, ' ').trim(); }
  function linkRow(l) {
    l = l || {};
    var n = document.createElement('div'); n.className = 'minutes-row me-link';
    n.innerHTML = '<label class="field-label">Name<input class="field l-label" maxlength="160" autocomplete="off" value="' + esc(l.label || '') + '"></label>' +
      '<label class="field-label">Address<input class="field l-url" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="' + esc(l.url || '') + '"></label>' +
      '<label class="field-label">Due (optional)<input class="field l-due" type="date" value="' + esc(l.due || '') + '"></label><button type="button" class="btn-text row-x" aria-label="Remove this link">Remove</button>';
    $('me-links').appendChild(n); wireRemove(n); return n;
  }
  function businessRow(b) {
    b = b || {};
    function num(cls, label, v) { return '<label class="field-label">' + label + '<input class="field ' + cls + '" type="number" min="0" max="9999" inputmode="numeric" value="' + esc(v == null ? '' : v) + '"></label>'; }
    var n = document.createElement('div'); n.className = 'minutes-row me-biz';
    n.innerHTML = '<label class="field-label">What it was<textarea class="field b-what" rows="2" maxlength="600">' + esc(b.what || '') + '</textarea></label>' +
      '<label class="field-label">What came of it<select class="field b-result">' + Object.keys(M.RESULTS).map(function (k) { return '<option value="' + k + '"' + (k === (b.result || 'passed') ? ' selected' : '') + '>' + esc(M.RESULTS[k]) + '</option>'; }).join('') + '</select></label>' +
      '<div class="minutes-counts">' + num('b-yes', 'For', b.yes) + num('b-no', 'Against', b.no) + num('b-abstain', 'Abstained', b.abstain) + '</div>' +
      '<label class="field-label">Note (optional)<textarea class="field b-note" rows="2" maxlength="1000">' + esc(b.note || '') + '</textarea></label><div class="minutes-tools">' + moveHtml() + '<button type="button" class="btn-text row-x">Remove this vote</button></div>';
    $('me-business').appendChild(n); wireRemove(n);
    wireMove(n, function () {
      var v = M.clean({ business: [readBusiness(n)] }).business[0] || {}, counted = v.yes != null || v.no != null || v.abstain != null;
      return [v.what, counted || v.result === 'failed' || v.result === 'tabled' ? M.voteText(v) : '', v.note];
    }, function () { drop(n); });
    return n;
  }
  function readBusiness(n) { return { what: n.querySelector('.b-what').value, result: n.querySelector('.b-result').value, yes: n.querySelector('.b-yes').value, no: n.querySelector('.b-no').value, abstain: n.querySelector('.b-abstain').value, note: n.querySelector('.b-note').value }; }
  function wireRemove(n) { n.querySelector('.row-x').addEventListener('click', function () { drop(n); changed(); }); }
  function showReport(k, on) { $('r-' + k).classList.toggle('hidden', !on); }

  function fill(m) {
    var why = m && !m.publishedAt && m.correctedNote; m = M.clean(m);
    $('me-event').value = m.eventId && events[m.eventId] ? m.eventId : '';
    $('me-title').value = m.title || ''; $('me-date').value = m.date || ''; $('me-place').value = m.place || '';
    $('me-start').value = m.start || ''; $('me-end').value = m.end || '';
    $('me-present').value = m.present == null ? '' : m.present; $('me-active').value = m.active == null ? '' : m.active;
    $('me-slides').value = m.slidesUrl || ''; $('me-share').checked = !!m.shareSlides; $('me-why').value = why || '';
    fillParts(m);
    picked = $('me-event').value; rollNote = ''; tried = false;
    renderState();
  }
  /** Coming up, links, votes and reports: what the slides fill in. */
  function fillParts(m) {
    $('me-dates').innerHTML = ''; M.list(m.dates).slice().sort(function (a, b) { return String(a.day || '9').localeCompare(String(b.day || '9')); }).forEach(dateRow);
    $('me-links').innerHTML = ''; M.list(m.links).forEach(linkRow);
    $('me-business').innerHTML = ''; M.list(m.business).forEach(businessRow);
    $('me-sections').innerHTML = M.SECTIONS.map(function (s) {
      var t = (m.sections || {})[s[0]] || '';
      return '<div class="me-report' + (t ? '' : ' hidden') + '" id="r-' + s[0] + '"><div class="minutes-tools"><label class="field-label" for="s-' + s[0] + '">' + esc(s[1]) + '</label>' + moveHtml(s[0]) + '</div>' +
        '<textarea class="field me-sec" id="s-' + s[0] + '" data-k="' + s[0] + '" rows="3">' + esc(t) + '</textarea></div>';
    }).join('');
    M.SECTIONS.forEach(function (s) { var box = $('s-' + s[0]); wireMove($('r-' + s[0]), function () { return [box.value.trim()]; }, function () { box.value = ''; showReport(s[0], false); }); });
    growAll();
  }
  function read() {
    var m = { eventId: $('me-event').value, title: $('me-title').value, date: $('me-date').value, place: $('me-place').value, start: $('me-start').value, end: $('me-end').value,
      present: $('me-present').value, active: $('me-active').value, slidesUrl: $('me-slides').value, shareSlides: !!$('me-share').checked, dates: [], links: [], business: [], sections: {} };
    if (events[m.eventId]) m.type = events[m.eventId].type || '';
    $('me-dates').querySelectorAll('.me-date').forEach(function (n) { m.dates.push({ day: n.querySelector('.d-day').value, text: oneLine(n.querySelector('.d-text').value) }); });
    $('me-links').querySelectorAll('.me-link').forEach(function (n) { m.links.push({ label: n.querySelector('.l-label').value, url: n.querySelector('.l-url').value, due: n.querySelector('.l-due').value }); });
    $('me-business').querySelectorAll('.me-biz').forEach(function (n) { m.business.push(readBusiness(n)); });
    $('me-sections').querySelectorAll('.me-sec').forEach(function (n) { m.sections[n.getAttribute('data-k')] = n.value; });
    return M.clean(m);
  }
  /** With what changed since they were published: the email says it first. */
  function noted(m) { var pub = live[id], why = $('me-why').value.trim() || (pub && pub.correctedNote); if (pub && why) m.correctedNote = why; return m; }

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
    $('btn-publish').textContent = pub ? 'Look over the changes and publish' : 'Look it over and publish'; $('btn-publish').disabled = conflict;
    show('btn-mail', !!pub && Mail.isConfigured() && !conflict);
    $('btn-discard').textContent = conflict ? 'Open the newer version' : pub ? 'Drop my changes' : 'Delete draft';
    show('btn-discard', conflict || !!drafts[id]); show('me-why-row', !!pub); show('me-warn', warn.length > 0); show('me-bad', bad.length > 0);
    $('me-warn').innerHTML = items(warn); $('me-bad').innerHTML = items(bad);
  }

  // ── One step at a time ──

  function lock(on) {
    busy = on; $('me-form').disabled = on; $('btn-new').disabled = on;
    ['btn-next', 'btn-send', 'btn-test', 'btn-back'].forEach(function (b) { $(b).disabled = on; });
    $('me-items').querySelectorAll('.me-open').forEach(function (b) { b.disabled = on; });
  }
  /** Runs work with the form locked, so nothing typed meanwhile is lost or lands in other minutes. sorry: what to say when it fails. */
  function step(msg, sorry, work) {
    if (busy) return Promise.resolve();
    lock(true); say(msg); waiting = SLOW;
    var slow = setTimeout(function () { say(waiting); }, SLOW_AFTER);
    return roll.then(work).catch(function (err) { say(err && err.plain ? err.message : sorry + ' Check your connection and try again.', 'error'); })
      .then(function () { clearTimeout(slow); lock(false); if (id) renderState(); });
  }

  /** Shows minutes k. was: { stamp, seen } and, from a copy on this device, { sent }. */
  function begin(k, m, was) {
    id = k; stamp = was.stamp || null; seen = was.seen || null; sent = was.sent;
    dirty = false; conflict = false;
    sendIt = null; endReview(); note(''); $('me-paste').value = '';
    show('editor', true); fill(m); showMore(mores[k] || null); $('editor').scrollIntoView();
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
  /** ev: the chapter they are about, when it is known. */
  function startNew(ev) {
    if (ev && id && $('me-event').value === ev) return Promise.resolve();   // pressed twice
    return step('', 'Could not start new minutes.', function () {
      return leave().then(function () { begin(PortalOps.db.ref('minutesDrafts/' + term).push().key, {}, {}); say(''); if (ev) { $('me-event').value = ev; pickEvent(); } });
    });
  }

  /** Title, date, start and the count present from the events list and roll call. quiet: what was typed stays, because nobody picked it by hand. */
  function pickEvent(quiet) {
    var key = $('me-event').value, ev = events[key] || {}, had = picked, k = id;
    // What came with the chapter picked before does not fit this one. What was typed before any was picked stays.
    function put(x, v) { if ((v || had) && !(quiet && $('me-' + x).value)) $('me-' + x).value = v || ''; }
    put('title', ev.title); put('date', ev.date); put('start', ev.time); put('present', ''); put('active', '');
    picked = key; rollNote = key ? 'Reading roll call…' : ''; changed();
    if (!key) return;
    var was = [$('me-present').value, $('me-active').value];
    roll = val('attendance/' + term + '/' + key).then(function (marks) {
      if (id !== k || picked !== key) return;
      function active(u) { return directory[u] && C.isActiveStatus(directory[u].status, S); }
      if (marks) {
        // A count typed while roll call was being read stays.
        if ($('me-present').value === was[0] && !(quiet && was[0])) $('me-present').value = Object.keys(marks).filter(function (u) { return active(u) && marks[u] && marks[u].present; }).length;
        if ($('me-active').value === was[1] && !(quiet && was[1])) $('me-active').value = Object.keys(directory).filter(active).length;
        rollNote = ''; changed();
      } else { rollNote = 'No roll call was saved for this one. Type the count yourself.'; renderState(); }
    }).catch(function () { if (id === k && picked === key) { rollNote = 'Roll call could not be read. Type the count yourself.'; renderState(); } });
  }

  // ── From the slides ──

  function note(t, kind) { $('fill-note').textContent = t; $('fill-note').className = 'status-line' + (kind ? ' ' + kind : ''); }
  function count(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  /** May the slides replace what is there? */
  function mayFill() {
    var m = read();
    return !(m.dates.length || m.links.length || m.business.length || Object.keys(m.sections).length) ||
      confirm('Fill in again? The dates, links, votes and reports below are replaced by what the slides say.');
  }
  /** Puts a deck (MinutesImport.readDeck or fromText) into the form. s: what sort() made of it. */
  function fillFrom(deck, s, extra) {
    if (deck.day && !$('me-event').value) {
      var ev = Object.keys(events).filter(function (k) { return events[k].date === deck.day && events[k].type === 'chapter'; })[0];
      if (ev && (!$('me-date').value || $('me-date').value === deck.day)) { $('me-event').value = ev; pickEvent(true); }
    }
    if (deck.day && !$('me-date').value) $('me-date').value = deck.day;
    fillParts(s); showMore(s); changed();
    var off = deck.day && $('me-date').value !== deck.day, reports = Object.keys(s.sections).length;
    note('Filled in: ' + [count(s.dates.length, 'date'), count(s.links.length, 'link'), count(s.business.length, 'vote'), count(reports, 'report')].join(', ') + '. Read it over and cut what nobody needs.' + (extra ? ' ' + extra : '') +
      (off ? ' These slides are from ' + C.shortDate(deck.day) + ', and the date below is another one.' : ''), off ? 'error' : 'success');
  }
  function found(s) { return !!(s.dates.length || s.links.length || s.business.length || Object.keys(s.sections).length); }
  function sortDeck(deck) { return I.sort(deck, deck.day || $('me-date').value); }
  function fillFromText() {
    var t = $('me-paste').value, deck;
    if (!t.trim()) return note('Paste the text of the slides first.', 'error');
    deck = I.fromText(t);
    if (!deck.slides.some(function (s) { return s.heading && s.lines.length; })) return note('No heading of the chapter slides was found in that text. Paste all of it, headings too.', 'error');
    var s = sortDeck(deck);
    if (!found(s)) { showMore(s); return note('Nothing for the minutes was found in that text, so nothing was changed.', 'error'); }
    if (!mayFill()) return;
    $('me-paste').value = ''; fillFrom(deck, s);
  }
  function fillFromSlides() {
    var url = $('me-slides').value.trim();
    if (!I.deckId(url)) return note('That is not the address of a Google Slides presentation. Open the slides and copy the address from the top of the browser.', 'error');
    if (!mayFill()) return;
    note('');
    return step('Reading the slides…', 'Could not read the slides.', function () {
      waiting = 'Still reading the slides…';
      return Mail.readSlides(url).then(function (deck) {
        var s = sortDeck(deck);
        return global.MinutesQr.read(M.list(deck.pictures), function (page, code) { I.addQr(s, deck, page, code); }).then(function (r) {
          var n = r.unread + (deck.noPicture || 0); return n ? count(n, 'picture') + ' could not be checked for a QR code.' : '';
        }, function () { return 'The QR codes could not be read: add those links yourself.'; }).then(function (extra) {
          if (found(s)) return fillFrom(deck, s, extra);
          showMore(s); note('Nothing of the chapter slides was found in that presentation, so nothing was changed. Is it the right one?', 'error');
        });
      }, function (err) { note(err.message, 'error'); $('fill-paste').open = true; throw plain('Nothing was filled in.'); });
    });
  }
  /** What the slides also had: headings it does not know, slides that are only a picture, and what was left out. */
  function showMore(s) {
    var h = '', deck = I.deckId($('me-slides').value);
    more = s; if (id) mores[id] = s;
    function at(x) { var t = (x.heading || 'No heading') + (x.n ? ' (slide ' + x.n + ')' : '');   // pasted text has no slide numbers
      return deck && x.page ? '<a href="' + esc(I.slideUrl(deck, x.page)) + '" target="_blank" rel="noopener">' + esc(t) + '</a>' : esc(t); }
    if (s && s.topics.length) h += '<h3>Also in the slides</h3><p class="step-hint">Not in the minutes unless you add it.</p><ul class="minutes-topics">' + s.topics.map(function (t, i) {
      return '<li><div><strong>' + at(t) + '</strong><span>' + esc(t.lines.map(function (l) { return l.t; }).join(' ').slice(0, 140)) + '</span></div><button type="button" class="btn secondary t-add" data-i="' + i + '">Add to ' + esc(label(t.under)) + '</button></li>';
    }).join('') + '</ul>';
    if (s && s.look.length) h += '<h3>Only a picture</h3><p class="step-hint">Look at these yourself: ' + s.look.map(at).join(', ') + '.</p>';
    if (s && s.leftOut.length) h += '<h3>Left out</h3><p class="step-hint">Closed chapter, or names of who has not done something: ' + esc(s.leftOut[0].n ? 'slide' + (s.leftOut.length === 1 ? ' ' : 's ') + ranges(s.leftOut) + '.' : parts(s.leftOut) + '. Check that nothing else is missing there.') + '</p>';
    $('fill-more').innerHTML = h; show('fill-more', !!h);
    $('fill-more').querySelectorAll('.t-add').forEach(function (b) { b.addEventListener('click', function () {
      var t = more.topics[+this.getAttribute('data-i')], m = read();
      I.addTopic(m, t, more.day || $('me-date').value || C.ymd(new Date())); fillParts(m);
      more.topics = more.topics.filter(function (x) { return x !== t; }); showMore(more); changed(); note((t.heading || 'That slide') + ' is added.', 'success');
    }); });
  }
  /** For pasted text: '3 parts (Regent, after Service)' */
  function parts(out) {
    var at = []; out.forEach(function (x) { var t = x.heading || (x.under ? 'after ' + x.under : ''); if (t && at.indexOf(t) === -1) at.push(t); });
    return count(out.length, 'part') + (at.length ? ' (' + at.join(', ') + ')' : '');
  }
  /** '2, 17 (Regent), 48 to 75' */
  function ranges(slides) {
    var out = [];
    slides.forEach(function (s) {
      var last = out[out.length - 1];
      if (last && !s.heading && !last.name && s.n === last.to + 1) last.to = s.n; else out.push({ from: s.n, to: s.n, name: s.heading });
    });
    return out.map(function (r) { return r.from + (r.to > r.from ? ' to ' + r.to : '') + (r.name ? ' (' + r.name + ')' : ''); }).join(', ');
  }

  // ── Saving ──

  // What is not in the database yet is kept on this device too: a phone can close the page without asking. Only a save, or a
  // person who chose to drop it, removes a copy; never a question at the start, because a browser may answer that by itself.
  function keepKey(k) { return 'minutes:' + me.uid + ':' + term + ':' + k; }
  /** True when the copy is on the device. */
  function keep() { var m = read(), why = $('me-why').value.trim(); if (why) m.correctedNote = why; try { localStorage.setItem(keepKey(id) + ':' + TAB, JSON.stringify({ m: m, at: new Date().getTime(), stamp: stamp, seen: seen, sent: sent })); return true; } catch (e) { return false; } }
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
      if ([drafts[k], live[k]].some(function (m) { return m && JSON.stringify(M.clean(m)) === same && (!x.m.correctedNote || x.m.correctedNote === m.correctedNote); })) return unkeep(key);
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
    var k = id, m = read(), why = live[id] ? $('me-why').value.trim() : '', at = new Date().toISOString(), slow = setTimeout(function () { say(SLOW); }, SLOW_AFTER);
    m.updatedAt = at; m.updatedBy = me.uid; m.updatedByName = me.name || ''; if (why) m.correctedNote = why;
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

  // ── Publish ──

  function pageUrl() { return location.origin + '/portal/minutes' + (id ? '?term=' + term + '#m-' + id : ''); }
  function readers() { return Object.keys(directory).filter(function (u) { return directory[u] && M.MAIL_TO[directory[u].status]; }).length; }
  function endReview() { show('review', false); show('me-form', true); }
  /** Saves the draft, then shows the email as it goes out. */
  function review() {
    return step('Checking…', 'Could not check it.', function () {
      tried = true;
      if (problems(read()).length) throw plain('Not published. What is missing is listed above the Publish button.');
      return save().then(function () {
        var m = noted(read()), pub = live[id], warn = warnings(m), mail = Mail.isConfigured(), n = readers();
        $('rv-to').textContent = mail ? 'This is the email. The portal shows the same.' : 'This is what brothers read. The site cannot send email yet: publish, then press Copy for email and paste it into the email you send.';
        $('rv-warn').innerHTML = warn.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join(''); show('rv-warn', warn.length > 0);
        $('rv-mail').innerHTML = M.email(m, S, pageUrl()).html;
        $('rv-mail').querySelectorAll('a').forEach(function (a) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); });
        show('rv-send-row', mail); show('btn-test', mail);
        $('rv-send').checked = mail && (sendIt === null ? !pub : sendIt); $('rv-send-text').textContent = (pub ? 'Email this version too, to ' : 'Email it to ') + count(n, 'brother') + ' (Active, Co-op and Abroad)';
        sendLabel(); show('me-form', false); show('review', true); $('review').scrollIntoView(); $('rv-head').focus({ preventScroll: true }); say('');
      });
    });
  }
  function sendLabel() { $('btn-send').textContent = (live[id] ? 'Publish the changes' : 'Publish') + ($('rv-send').checked ? ' and email it' : ''); }
  /** Emails published minutes to everyone who has not had this version. The script stops after a few minutes: then it is asked again. */
  function mailOut(k) {
    var sent = 0;
    waiting = 'Still sending the email. Keep this page open.';
    function go(round) {
      return Mail.sendMinutes(term, k).then(function (r) {
        sent += r.sent || 0;
        if (r.left > 0 && r.sent > 0 && round < 5) { say('Sending the email: ' + sent + ' so far…'); return go(round + 1); }
        return { sent: sent, left: r.left || 0, failed: r.failed || 0 };
      }, function (err) {
        // What already went out went out, and no answer is not a no.
        var again = ' Press Email brothers ' + (err.code === 'quota' ? 'tomorrow' : 'in a few minutes') + ': nobody gets it twice.';
        throw plain(sent ? 'Emailed to ' + count(sent, 'brother') + ' so far, then: ' + err.message + again : /^(?:network|bad-reply|busy)$/.test(err.code || '') ? 'It is not known yet whether the email went out: ' + err.message + again : 'The email did not go out: ' + err.message + ' Press Email brothers to try again.');
      });
    }
    return go(0);
  }
  function mailed(r) {
    if (!r.sent && !r.left && !r.failed) return 'Everyone already has this version.';
    return 'Emailed to ' + count(r.sent, 'brother') + '.' + (r.left ? ' ' + count(r.left, 'brother') + ' did not get it yet: press Email brothers again later.' : '') + (r.failed ? ' ' + count(r.failed, 'address', 'addresses') + ' did not work.' : '');
  }
  function publish() {
    var mail = !!$('rv-send').checked;
    return step('Publishing…', 'Could not publish.', function () {
      var m = read(), k = id, pub = live[k], why = $('me-why').value.trim(), now, said;
      if (!m.shareSlides) delete m.slidesUrl;   // brothers can read all of what is published, also what the page does not show
      endReview(); dirty = true;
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
        live[k] = m; seen = version(m); dirty = false; sendIt = null; delete mores[k];
        // They are out. A draft someone else saved in the meantime stays, and the next save here notices it.
        return putDraft(k, null).then(function () { delete drafts[k]; stamp = null; }, function () { conflict = false; });
      }).then(function () {
        forget(k);
        PortalOps.logChange(term, 'minutes', k, (pub ? 'Corrected the minutes of ' : 'Published the minutes of ') + m.date + (why ? ': ' + why : ''), me);
        renderItems(); fill(m); said = pub ? 'Changes published.' : 'Published. Every brother can read it now.';
        if (!mail) return say(said, 'success');
        say(said + ' Sending the email…');
        return mailOut(k).then(function (r) { say(said + ' ' + mailed(r), r.left || r.failed ? 'error' : 'success'); },
          function (err) { say(said + ' ' + err.message, 'error'); });
      });
    });
  }
  function emailAgain() {
    if (!confirm('Email the published minutes to every brother who has not had this version yet?')) return;
    return step('Sending the email…', 'Could not send it.', function () {
      return mailOut(id).then(function (r) { say(mailed(r), r.left || r.failed ? 'error' : 'success'); });
    });
  }
  function sendTest() {
    return step('Sending you a test…', 'Could not send it.', function () {
      return Mail.sendMinutes(term, id, true).then(function () { say('Sent to your own sign-in address only.', 'success'); }, function (err) { throw plain(err.message); });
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

  /** The formatted email, so a paste into Gmail or Mailchimp keeps its headings and links; plain text where that is all there is. */
  function copyEmail() {
    var mail = M.email(noted(read()), S, live[id] ? pageUrl() : location.origin + '/portal/minutes'), rich = global.ClipboardItem && global.Blob && navigator.clipboard && navigator.clipboard.write;
    function done() { say('Copied. Paste it into the email.', 'success'); }
    function text() { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(mail.text).then(done, byHand); else byHand(); }
    function byHand() {
      var t = document.createElement('textarea'); t.value = mail.text; document.body.appendChild(t); t.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(t); if (ok) done(); else say('Your browser did not allow copying.', 'error');
    }
    if (!rich) return text();
    navigator.clipboard.write([new global.ClipboardItem({ 'text/html': new global.Blob([mail.html], { type: 'text/html' }), 'text/plain': new global.Blob([mail.text], { type: 'text/plain' }) })]).then(done, text);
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
        $('me-event').addEventListener('change', function () { pickEvent(); });
        $('me-add').innerHTML = options('Pick a heading', M.SECTIONS);
        $('me-add').addEventListener('change', function () { var k = this.value; this.value = ''; if (k) { showReport(k, true); $('s-' + k).focus(); } });
        $('me-form').addEventListener('input', function (e) {
          var n = e.target; if (n.tagName === 'TEXTAREA') grow(n);
          if (!/^me-(?:event|paste|add)$/.test(n.id) && !n.classList.contains('m-to')) changed();
        });
        $('btn-new').addEventListener('click', function () { startNew(); }); $('btn-next').addEventListener('click', function () { startNew(this.getAttribute('data-id')); });
        $('btn-date').addEventListener('click', function () { dateRow().querySelector('.d-day').focus(); });
        $('btn-fill').addEventListener('click', fillFromSlides); $('btn-paste').addEventListener('click', fillFromText);
        $('btn-link').addEventListener('click', function () { linkRow().querySelector('.l-label').focus(); });
        $('btn-business').addEventListener('click', function () { businessRow().querySelector('.b-what').focus(); });
        $('btn-publish').addEventListener('click', review); $('btn-send').addEventListener('click', publish); $('btn-test').addEventListener('click', sendTest); $('btn-mail').addEventListener('click', emailAgain);
        $('btn-back').addEventListener('click', function () { endReview(); growAll(); $('card-send').scrollIntoView(); $('btn-publish').focus({ preventScroll: true }); });
        $('rv-send').addEventListener('change', function () { sendIt = !!this.checked; sendLabel(); });
        show('btn-fill', Mail.isConfigured()); $('fill-paste').open = !Mail.isConfigured();
        $('btn-discard').addEventListener('click', discard); $('btn-copy').addEventListener('click', copyEmail);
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
