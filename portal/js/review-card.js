/**
 * The two pages where a chair approves hours (Service hours, PD hours). Everything both do is here: reading the hours (book), the waiting
 * entries and what Approve and Deny do, "Already decided" (a wrong decision goes back to the waiting ones), Progress, and the names to tick
 * for a bulk credit. The pages keep their own words, their own checks and what only one of them has. A waiting entry is one card: who and
 * what, the proof, how far they are (OpsCore.approvalHtml) and what the chair decides. Two columns on a laptop and one on a phone.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, esc = C.esc;
  var KINDS = [['internal', 'Internal'], ['external', 'External']];
  var page = null;                            // the hours of the page that is open (book)
  var list = null, changed = null;            // the element that holds the cards, and what the page does when one changes (wire)
  // The list is drawn again after every decision, so by key(card): what the chair changed and has not saved, what is being saved, the line under the buttons
  var drafts = {}, saving = {}, said = {};

  function $(id) { return document.getElementById(id); }
  function setStatus(id, msg, kind) { var el = $(id); el.textContent = msg || ''; el.className = 'status-line' + (kind ? ' ' + kind : ''); }

  // ── The hours ──

  /**
   * Once, before anything else here: the hours of the page's semester and, for entries filed late, of the one before it. o: { node ('service'
   * or 'pdHours'), type ('service' or 'pd': its leaderboard, its photos and its lines in the change log), me, term, draw() (draws the page) }.
   *   load(first)    reads everything, also after every change; first: the page is opening and has just read the settings
   *   all, S, prev   after that: what loadTermFacts gave, its settings, the semester before (null: none)
   *   of(t), rec(t), settings(t), label(t)   of one of the two semesters: the hours by uid, terms/{t}, its settings, its name
   *   name(uid); people(filter): the uids by name; badDay(t, date): what is wrong with the day of an entry, is ('missing', 'future',
   *   'before-term') and in words, or null
   */
  function book(o) {
    var O = global.PortalOps, b = Object.assign({ all: null, S: null, prev: null }, o), before = {}, beforeRec = {};
    // A failed read of the semester before means no late entries.
    function orEmpty(path) { return O.db.ref(path).once('value').then(function (s) { return s.val() || {}; }).catch(function () { return {}; }); }
    b.of = function (t) { return (t === b.term ? b.all[b.node] : before) || {}; };
    b.rec = function (t) { return t === b.term ? (b.all.termRecord || {}) : beforeRec; };
    b.settings = function (t) { return t === b.term ? b.S : O.termSettings(b.S, t, b.rec(t)); };
    b.label = function (t) { return C.termLabel(b.rec(t), t); };
    b.name = function (uid) { var d = b.all.directory[uid]; return d ? d.name : uid; };
    b.people = function (filter) {
      return Object.keys(b.all.directory).filter(function (uid) { var d = b.all.directory[uid]; return d.status !== 'pending' && filter(d); })
        .sort(function (x, y) { return b.name(x).localeCompare(b.name(y)); });
    };
    b.badDay = function (t, date) {
      var p = C.serviceDateProblem(date, C.ymd(new Date()), b.rec(t));
      return p ? { is: p, text: p === 'future' ? 'in the future' : 'before ' + b.label(t) + ' started' } : null;
    };
    b.load = function (first) {
      b.prev = C.prevTerm(b.term);
      // The settings again too: a page that stays open must not count with old numbers.
      return O.loadSettings(first !== true).then(function () {
        return Promise.all([O.loadTermFacts(b.term, [b.node]), b.prev ? orEmpty(b.node + '/' + b.prev) : {}, b.prev ? orEmpty('terms/' + b.prev) : {}]);
      }).then(function (r) {
        if (r[0].denied.indexOf(b.node) !== -1) throw new Error((b.type === 'pd' ? 'PD' : 'Service') + ' hours could not be read.');   // never show "all caught up" for a refused read
        b.all = r[0]; b.S = r[0].settings; before = r[1]; beforeRec = r[2]; b.draw();
        O.updateBoard(b.type, b.me, b.term, b.all);   // the leaderboard: after every change here, and once when the page opens
      });
    };
    /** The leaderboard of the semester before, once when the page opens: one that is missing or missed the last approval is put right. */
    b.countPrevious = function () {
      if (b.prev && Object.keys(before).some(function (uid) { return C.values(before[uid]).some(function (e) { return e.status === 'approved'; }); })) O.updateBoard(b.type, b.me, b.prev);
    };
    return page = b;
  }
  /**
   * Every entry of the two semesters. Where an entry is stored says whose it is, never a field inside it: whoever sends one can write any.
   */
  function entries() {
    var out = [];
    [page.term].concat(page.prev || []).forEach(function (t) {
      Object.keys(page.of(t)).forEach(function (uid) {
        Object.keys(page.of(t)[uid] || {}).forEach(function (id) { out.push(Object.assign({}, page.of(t)[uid][id], { term: t, uid: uid, id: id })); });
      });
    });
    return out;
  }

  // ── The waiting entries ──

  /**
   * o: { term, uid, id, name, chips (html), date, title, facts (list of html lines), photos (html), hours, sent (the hours they sent: other
   *      ones when it was approved with a change and put back),
   *      kind ('internal', 'external' or ''; undefined where hours have no kind), extra (html under the hours) }
   */
  function html(o) {
    var seg = o.kind === undefined ? '' : '<span class="seg rv-kind" role="group" aria-label="Internal or external?">' + KINDS.map(function (k) {
      return '<button type="button" class="rv-k' + (o.kind === k[0] ? ' selected' : '') + '" data-v="' + k[0] + '" aria-pressed="' + (o.kind === k[0]) + '">' + k[1] + '</button>';
    }).join('') + '</span>';
    return '<article class="rv-item" data-term="' + esc(o.term) + '" data-uid="' + esc(o.uid) + '" data-id="' + esc(o.id) + '">' +
      '<div class="rv-what"><p class="rv-who"><span class="rv-name"><strong>' + esc(o.name) + '</strong> ' + (o.chips || '') + '</span><span class="rv-date">' + esc(o.date) + '</span></p>' +
        (o.title ? '<p class="rv-title">' + esc(o.title) + '</p>' : '') + o.facts.filter(Boolean).map(function (f) { return '<p class="rv-fact">' + f + '</p>'; }).join('') + (o.photos || '') + '</div>' +
      '<div class="rv-decide"><div class="rv-total" aria-live="polite"></div>' +
        '<div class="rv-set"><label class="rv-box">Hours <input class="field rv-hours" type="number" min="0" max="24" step="0.25" inputmode="decimal" value="' + esc(o.hours) + '" data-sent="' + esc(o.sent > 0 ? o.sent : o.hours) + '"></label>' + seg + '</div>' + (o.extra || '') +
        '<label class="rv-why hidden"><span class="rv-why-label"></span><input class="field rv-note" maxlength="500"></label>' +
        '<div class="rv-btns"><button type="button" class="btn btn-primary btn-small rv-act" data-v="approved">Approve</button><button type="button" class="btn danger btn-small rv-act" data-v="denied">Deny</button>' +
          '<button type="button" class="btn-text rv-add">Add a note</button></div>' +
        '<div class="status-line rv-msg"></div></div></article>';
  }

  /** Credited to everybody who came: nobody sent it. It waits for a review only after "Review again". */
  function isBulk(id) { return /^bulk_/.test(id); }
  /** The line on the card of an entry that has no photo and no voucher. */
  function noProof(e) {
    if (global.PortalPhotos.photoIdList(e.photoIds).length || e.vouchedBy) return '';
    return isBulk(e.id) ? 'Credited in bulk, not sent by them' : '<span class="rv-missing">No photo or voucher</span>';
  }

  function kind(card) { var b = card.querySelector('.rv-k.selected'); return b ? b.getAttribute('data-v') : ''; }
  function setKind(card, v) {
    card.querySelectorAll('.rv-k').forEach(function (b) { var on = b.getAttribute('data-v') === v; b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on)); });
  }

  function key(card) { return card.getAttribute('data-term') + '/' + card.getAttribute('data-uid') + '/' + card.getAttribute('data-id'); }
  /** The card of the same entry that is on the page now: the list may have been drawn again while something was saved. */
  function live(card) {
    var k = key(card), found = list ? Array.prototype.filter.call(list.querySelectorAll('.rv-item'), function (c) { return key(c) === k; })[0] : null;
    return found || card;
  }
  /** The hours in the box are not the ones that were sent. */
  function otherHours(card) { var h = card.querySelector('.rv-hours'), sent = h.getAttribute('data-sent'); return sent !== '' && (h.value === '' || Number(h.value) !== Number(sent)); }

  /** The note box: opened once there is something to explain (Deny was pressed, other hours) or "Add a note" was; and what it asks for. */
  function drawNote(card) {
    if (card.askedWhy || otherHours(card) || card.querySelector('.rv-note').value) card.noteOpen = true;
    card.querySelector('.rv-why').classList.toggle('hidden', !card.noteOpen);
    card.querySelector('.rv-add').classList.toggle('hidden', !!card.noteOpen);
    card.querySelector('.rv-why-label').textContent = card.askedWhy ? 'Why not? They will read this.'
      : otherHours(card) ? (isBulk(card.getAttribute('data-id')) ? 'They were credited ' : 'They sent ') + card.querySelector('.rv-hours').getAttribute('data-sent') + ' h. Why the change? (optional, they will read it)' : 'Note (they will read it)';
    card.querySelector('.rv-act[data-v="denied"]').textContent = card.askedWhy ? 'Deny now' : 'Deny';
  }
  function focusNote(card) { var n = card.querySelector('.rv-note'); if (n.focus) n.focus(); }

  function keep(card) {
    var counts = card.querySelector('.rv-counts');
    drafts[key(card)] = { hours: card.querySelector('.rv-hours').value, kind: kind(card), counts: counts ? counts.checked : null, note: card.querySelector('.rv-note').value, asked: !!card.askedWhy, open: !!card.noteOpen };
  }
  /** A card that was just drawn: puts back what the chair had changed on it and what it said, and keeps the buttons off while it is being saved. */
  function restore(card) {
    var d = drafts[key(card)], counts = card.querySelector('.rv-counts');
    if (d) {
      card.querySelector('.rv-hours').value = d.hours; setKind(card, d.kind); card.querySelector('.rv-note').value = d.note;
      if (counts && d.counts !== null) counts.checked = d.counts;
      card.askedWhy = d.asked; card.noteOpen = d.open; drawNote(card);
    } else if (otherHours(card)) drawNote(card);
    if (said[key(card)]) say(card, said[key(card)]);
    if (saving[key(card)]) lock(card, true);
  }

  /**
   * Draws the list. The card the cursor is in stays where it is and only gets its new facts: taking it out of the page would close the
   * keyboard of a phone in the middle of a word.
   */
  function draw(markup) {
    var at = document.activeElement, kept = at && list.contains(at) ? at.closest('.rv-item') : null, fresh = document.createElement('div'), twin = null, below = false;
    fresh.innerHTML = markup;
    if (kept) twin = Array.prototype.filter.call(fresh.querySelectorAll('.rv-item'), function (c) { return key(c) === key(kept); })[0];
    if (!twin) { kept = null; list.innerHTML = markup; }
    else {
      kept.replaceChild(twin.querySelector('.rv-what'), kept.querySelector('.rv-what'));
      Array.prototype.slice.call(list.childNodes).forEach(function (n) { if (n !== kept) list.removeChild(n); });
      Array.prototype.slice.call(fresh.childNodes).forEach(function (n) {
        if (n === twin) below = true;
        else if (below) list.appendChild(n);
        else list.insertBefore(n, kept);
      });
    }
    list.querySelectorAll('.rv-item').forEach(function (card) { if (card !== kept) restore(card); changed(card); });
  }

  /** Draws the waiting entries, the oldest first. own(e): what only this page knows for html(): chips, date, title, facts, kind, extra. */
  function drawPending(own) {
    var pending = entries().filter(function (e) { return e.status === 'pending'; }).sort(function (a, b) { return (a.submittedAt || 0) - (b.submittedAt || 0); });
    $('rv-count').textContent = pending.length ? pending.length + ' pending' : 'nothing pending';
    draw(pending.map(function (e) {
      return html(Object.assign({ term: e.term, uid: e.uid, id: e.id, name: page.name(e.uid), photos: global.PortalPhotos.buttonsHtml(page.type, e.term, e.uid, e.photoIds), hours: e.hours, sent: e.requestedHours }, own(e)));
    }).join('') || '<p class="section-empty">All caught up.</p>');
    global.PortalPhotos.wire(list);
    if (pending.length <= 12) global.PortalPhotos.loadAll(list);
  }
  /**
   * How far they are, and what this entry adds the way the card is filled in. A late entry goes by its own semester. more: what the card
   * says besides the hours; summary: OpsCore.serviceSummary or pdSummary; owes: OpsCore.owesHours or owesPd; note: a line under it, only
   * where the hours are kept somewhere else (then there is no goal).
   */
  function drawTotals(card, more, summary, owes, note) {
    var uid = card.getAttribute('data-uid'), t = card.getAttribute('data-term'), rec = page.rec(t), settings = page.settings(t), who = page.all.directory[uid];   // nobody there: the account was deleted, so no goal
    var closed = C.isClosedTerm(rec), pnm = closed ? C.pnmInTerm(rec, uid, (who || {}).status) : C.pledgeRules(who, t), raw = card.querySelector('.rv-hours').value;
    var p = C.approvalPreview(page.of(t)[uid], card.getAttribute('data-id'), C.serviceHoursProblem(raw) ? null : Object.assign({ hours: parseFloat(raw) }, more),
      function (l) { return summary(l, settings, { pnm: pnm, term: t }); }, !!who && !note && (closed || owes(who, t, settings))), markup = C.approvalHtml(p, note);
    if (card.shownTotals !== markup) card.querySelector('.rv-total').innerHTML = card.shownTotals = markup;   // the same text again would be read out again
  }

  /**
   * Call it when Deny is pressed: true the first time, when it opens the note box and asks for a reason instead (so a wrong tap denies
   * nothing); false once the chair has seen that question, or already typed a note.
   */
  function asksWhy(card) {
    if (card.askedWhy || card.querySelector('.rv-note').value.trim()) return false;
    card.askedWhy = true; drawNote(card); keep(card); focusNote(card);
    return true;
  }

  /** The line under the buttons. '' takes it away. */
  function say(card, text) {
    var m = live(card).querySelector('.rv-msg');
    if (text) said[key(card)] = text; else delete said[key(card)];
    m.textContent = text || ''; m.className = 'status-line rv-msg' + (text ? ' error' : '');
  }
  function lock(card, on) {
    if (on) saving[key(card)] = true; else delete saving[key(card)];
    [card, live(card)].forEach(function (c) { c.querySelectorAll('.rv-act').forEach(function (b) { b.disabled = on; }); });
  }
  /**
   * Saves what the chair decided. The page may be old, so the entry is read first: one that was taken back, or that somebody else
   * decided, is left as it is. done(saved): what the page does next (read the list again), saved false when nothing was written. The buttons are off
   * until all of that is over, so two quick presses save once; when it fails the card says why and can be tried again.
   * Something small is asked for first: hours a page keeps live (PortalOps.keepLive) would be read from this browser, and on a phone that was
   * asleep that can be old. Once the site has answered they are up to date.
   */
  function save(card, ref, upd, done) {
    function read() { return ref.once('value'); }
    lock(card, true);
    return global.PortalOps.db.ref('settings/currentTerm').once('value').then(read, read).then(function (s) {
      if ((s.val() || {}).status !== 'pending') return false;
      return ref.update(upd).then(function () { return true; });
    }).then(function (saved) { delete drafts[key(card)]; return done(saved); })
      .then(function () { lock(card, false); }, function (err) { lock(card, false); say(card, (err && err.message) || 'Could not save. Try again.'); });
  }

  /**
   * What Approve or Deny does. v: 'approved' or 'denied'. check(entry, upd, t): puts what an approval saves besides the hours into upd, or
   * returns why it cannot be approved. done(upd, t, uid): it was saved; the page logs it, says so and reads again.
   */
  function decide(card, v, check, done) {
    var uid = card.getAttribute('data-uid'), id = card.getAttribute('data-id'), t = card.getAttribute('data-term');
    say(card, ''); setStatus('rv-status', '');
    if (v === 'denied' && asksWhy(card)) return;
    var upd = { status: v, reviewedBy: page.me.uid, reviewedByName: page.me.name || '', reviewedAt: new Date().toISOString(), reviewNote: card.querySelector('.rv-note').value.trim() };
    if (v === 'approved') {
      var raw = card.querySelector('.rv-hours').value, problem = C.serviceHoursProblem(raw) || check((page.of(t)[uid] || {})[id] || {}, upd, t);
      if (problem) return say(card, problem);
      upd.hours = parseFloat(raw);
    }
    save(card, global.PortalOps.db.ref(page.node + '/' + t + '/' + uid + '/' + id), upd, function (saved) {
      if (saved) return done(upd, t, uid);
      return page.load().then(function () { setStatus('rv-status', page.name(uid) + '\'s entry was taken back or already reviewed, so nothing was changed.', 'error'); });
    });
  }
  /**
   * After an approval for a semester that is over: its hours change, but the roll-overs of the one that followed were fixed at its start.
   * now: that one, or for an entry of this page's own semester the current one (the page was left open over Start).
   */
  function carried(now) { return C.termName(now) + ' roll-overs were set at the start: ask Standards to correct this brother\'s roll-over with an adjustment if needed.'; }

  /** Once, on the element that holds the cards. onChange(card): it was drawn, or the chair changed the hours, the kind or the tick. pressed(card, v): Approve ('approved') or Deny ('denied') was. */
  function wire(el, onChange, pressed) {
    list = el; changed = onChange;
    list.addEventListener('click', function (ev) {
      var card = ev.target.closest('.rv-item'), k = ev.target.closest('.rv-k'), act = ev.target.closest('.rv-act');
      if (!card) return;
      if (act) { if (!act.disabled) pressed(card, act.getAttribute('data-v')); }
      else if (k) { setKind(card, k.getAttribute('data-v')); keep(card); changed(card); }
      else if (ev.target.closest('.rv-add')) { card.noteOpen = true; drawNote(card); keep(card); focusNote(card); }
    });
    ['input', 'change'].forEach(function (t) {
      list.addEventListener(t, function (ev) {
        var card = ev.target.closest('.rv-item');
        if (!card) return;
        if (ev.target.classList.contains('rv-hours')) drawNote(card);
        keep(card);
        if (!ev.target.classList.contains('rv-note')) changed(card);
      });
    });
  }

  // ── Already decided, under the review list: the way to take a wrong decision back ──

  var SHOWN = 30;
  // What wireDecided was given; the entries, the newest decision first; one is being put back, so the buttons are off; by entryKey: why one was not
  var words = null, decided = [], opening = false, failed = {};

  function entryKey(e) { return e.term + '/' + e.uid + '/' + e.id; }   // as key(card)

  /** Once. o: for an entry chips(e) (html), what(e), date(e), hours(e) (plain text). The page has #dn-search, #dn-list and #rv-status. */
  function wireDecided(o) {
    words = o;
    $('dn-search').addEventListener('input', drawDecided);
    $('dn-list').addEventListener('click', function (ev) {
      var b = ev.target.closest('.dn-again');
      if (b && !opening) putBack(decided.filter(function (e) { return entryKey(e) === b.getAttribute('data-k'); })[0]);
    });
  }
  /**
   * Of the semester before only what was denied: its approved hours were counted into the roll-over demerits at Start. Never a total taken
   * over from the old sheet. What the rows said is gone: this was just read.
   */
  function showDecided() {
    failed = {};
    decided = entries().filter(function (e) { return e.reviewedAt && !/^sheet_/.test(e.id) && (e.status === 'denied' || (e.status === 'approved' && e.term === page.term)); })
      .sort(function (a, b) { return String(b.reviewedAt).localeCompare(String(a.reviewedAt)); });
    drawDecided();
  }
  /** A row that says why it was not put back is always shown: the search may have been changed while it was being saved. */
  function drawDecided() {
    var q = $('dn-search').value.trim().toLowerCase();
    var found = decided.filter(function (e) { return !q || failed[entryKey(e)] || (page.name(e.uid) + ' ' + words.what(e)).toLowerCase().indexOf(q) !== -1; });
    $('dn-list').innerHTML = found.filter(function (e, i) { return i < SHOWN || failed[entryKey(e)]; }).map(function (e) {
      var k = entryKey(e), ok = e.status === 'approved', who = esc(page.name(e.uid)), what = esc(words.what(e));
      return '<li class="stack-row"><div class="stack-row-head"><span class="stack-row-title">' + who + ' ' + words.chips(e) + '</span><span class="stack-row-key"><span class="count-pill ' + (ok ? 'good">Approved' : 'bad">Denied') + '</span></span></div>' +
        '<p class="stack-row-note">' + what + '</p><div class="stack-row-meta"><span>' + esc(words.date(e)) + '</span><span>' + esc(words.hours(e)) + '</span></div>' +
        '<p class="stack-row-note">Decided by ' + esc(e.reviewedByName || 'somebody') + ', ' + esc(C.shortDate(new Date(e.reviewedAt))) + '.' + (e.reviewNote ? ' Note: ' + esc(e.reviewNote) : '') + '</p>' +
        '<div class="req-actions"><button type="button" class="btn secondary btn-small dn-again" data-k="' + esc(k) + '" aria-label="Review again: ' + who + ', ' + what + '"' + (opening ? ' disabled' : '') + '>Review again</button></div>' +
        (failed[k] ? '<p class="status-line error">' + esc(failed[k]) + '</p>' : '') + '</li>';
    }).join('') + (found.length > SHOWN ? '<li class="section-empty">These are the newest ' + SHOWN + ' of ' + found.length + '. Search finds the rest.</li>'
      : found.length ? '' : '<li class="section-empty">' + (q ? 'Nothing matches.' : 'Nothing decided yet.') + '</li>');
  }
  function whyNot(err) {
    var m = (err && err.message) || '';
    if (err && err.started) return C.termName(err.started) + ' has started. Reload this page. Nothing was changed.';   // requireSameTerm says "send it again", and nothing was sent here
    return /permission/i.test(m) ? 'Nothing was changed: only the chair of these hours or an admin can do this.' : m || 'Could not save. Try again.';
  }
  /**
   * "Review again": the entry waits again, with its hours, kind and photos; who decided and the note go. Read first, as in save, and left as
   * it is unless it still is what the row shows: somebody else may have decided it again, the same way, or corrected its hours. Not from a
   * page left open over Start: its approved hours are demerits by then, and nobody would see an entry of two semesters ago wait.
   */
  function putBack(e) {
    var k = entryKey(e), who = page.name(e.uid), back = false;
    if (e.status === 'approved' && !confirm('Review this entry of ' + who + ' again?\n\n' + e.hours + (e.hours === 1 ? ' h stops' : ' h stop') + ' counting until you approve it again.')) return;
    opening = true; failed = {}; drawDecided();
    global.PortalOps.requireSameTerm(page.term).then(function () {
      var ref = global.PortalOps.db.ref(page.node + '/' + k);
      return ref.once('value').then(function (s) {
        var x = s.val() || {};
        if (x.status !== e.status || x.reviewedAt !== e.reviewedAt || words.hours(x) !== words.hours(e)) return;
        return ref.update({ status: 'pending', reviewedBy: null, reviewedByName: null, reviewedAt: null, reviewNote: null }).then(function () { back = true; });
      });
    }).then(function () {
      if (back) { delete drafts[k]; delete said[k]; global.PortalOps.logChange(e.term, page.type, e.uid, 'back to review (was ' + e.status + ', ' + words.hours(e) + ') for ' + who, page.me); }
      return page.load();
    }).then(function () {
      setStatus('rv-status', who + (back ? '\'s entry is back under To review.' : '\'s entry was changed meanwhile, so it was left as it is.'), back ? 'success' : 'error');
      $('rv-status').scrollIntoView({ block: 'center' });   // up to the entry, which is what comes next
    }).catch(function (err) { failed[k] = back ? 'It is back under To review, but this page could not be loaded again. Reload it.' : whyNot(err); })
      .then(function () { opening = false; drawDecided(); });
  }

  // ── Progress, under the review list ──

  /** One person: { href, name, chips (html), left ('' when done), rows (OpsCore.goalRows), more (list of plain text) }. */
  function person(o) {
    var more = (o.more || []).filter(Boolean);
    return '<li class="pg-row"><p class="pg-who"><span class="rv-name"><a href="' + esc(o.href) + '">' + esc(o.name) + '</a> ' + (o.chips || '') + '</span><span class="count-pill ' + (o.left ? 'warn' : 'good') + '">' + esc(o.left || 'done') + '</span></p>' +
      C.goalsHtml(o.rows) + (more.length ? '<p class="pg-more">' + more.map(esc).join(' · ') + '</p>' : '') + '</li>';
  }
  /**
   * Everybody in uids: above the list how many are done and what the semester asks for (text, plain), below it the people that #pg-search and
   * #pg-filter let through, the fewest hours first. summary(uid); own(s, uid): what person() takes besides the name and the goals.
   */
  function drawProgress(uids, summary, text, own) {
    var q = $('pg-search').value.trim().toLowerCase(), f = $('pg-filter').value;
    var rows = uids.map(function (uid) { return { uid: uid, name: page.name(uid), s: summary(uid) }; });
    var met = rows.filter(function (r) { return r.s.met; }).length, hours = Math.round(rows.reduce(function (t, r) { return t + r.s.approvedHours; }, 0) * 100) / 100;
    $('pg-term').textContent = C.termName(page.term);
    $('pg-sum').innerHTML = (rows.length ? C.goalsHtml([{ label: 'Done', now: met, then: null, goal: rows.length }]) : '') + '<p class="step-hint">' + esc(text + ' Approved so far: ' + hours + ' h.') + '</p>';
    $('pg-list').innerHTML = rows.filter(function (r) {
      return (!q || r.name.toLowerCase().indexOf(q) !== -1) && (f === 'short' ? !r.s.met : f === 'met' ? r.s.met : true);
    }).sort(function (a, b) { return (a.s.approvedHours - b.s.approvedHours) || a.name.localeCompare(b.name); }).map(function (r) {
      return person(Object.assign({ href: 'member?uid=' + encodeURIComponent(r.uid), name: r.name, rows: C.goalRows(r.s, null, true) }, own(r.s, r.uid)));
    }).join('') || '<li class="section-empty">Nobody matches.</li>';
  }

  // ── Bulk credit: who came ──

  var ticked = {};
  function picked() { return Object.keys(ticked).filter(function (u) { return ticked[u]; }); }
  function unpick() { ticked = {}; }
  /** The names to tick; those #bk-search does not find are only hidden. chips(uid) (html): behind a name, on the page that has them. */
  function drawPicks(uids, chips) {
    var q = $('bk-search').value.trim().toLowerCase();
    function count() { $('bk-count').textContent = picked().length + ' selected'; }
    $('bk-list').innerHTML = uids.map(function (uid) {
      var hide = q && page.name(uid).toLowerCase().indexOf(q) === -1;
      return '<li' + (hide ? ' class="hidden"' : '') + '><label style="display:flex; gap:0.5rem; align-items:center; width:100%; cursor:pointer;"><input type="checkbox" class="bk-cb" data-uid="' + esc(uid) + '"' + (ticked[uid] ? ' checked' : '') + '><span class="bro-name">' + esc(page.name(uid)) + '</span>' + (chips ? chips(uid) : '') + '</label></li>';
    }).join('');
    $('bk-list').querySelectorAll('.bk-cb').forEach(function (cb) { cb.addEventListener('change', function () { ticked[this.getAttribute('data-uid')] = this.checked; count(); }); });
    count();
  }

  global.PortalReview = { book: book, noProof: noProof, kind: kind, wire: wire, drawPending: drawPending, drawTotals: drawTotals, decide: decide, carried: carried, wireDecided: wireDecided, showDecided: showDecided,
    drawProgress: drawProgress, picked: picked, unpick: unpick, drawPicks: drawPicks };
})(typeof window !== 'undefined' ? window : this);
