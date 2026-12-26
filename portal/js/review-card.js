/**
 * The two pages where a chair approves hours (Service hours, PD hours). One waiting entry: who and what, the proof, how far he is
 * (OpsCore.approvalHtml) and what the chair decides. A row that is two columns on a laptop and one on a phone. This draws the card, runs its
 * small controls, remembers what is not saved yet and writes the decision; the page says what to write. Below it, one person's row on the
 * Progress list.
 */
(function (global) {
  'use strict';

  var esc = global.OpsCore.esc;
  var KINDS = [['internal', 'Internal'], ['external', 'External']];
  var list = null, changed = null;            // the element that holds the cards, and what the page does when one changes (wire)
  // The list is drawn again after every decision, so by key(card): what the chair changed and has not saved, what is being saved, the line under the buttons
  var drafts = {}, saving = {}, said = {};

  /**
   * o: { term, uid, id, name, chips (html), date, title, facts (list of html lines), photos (html), hours,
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
        '<div class="rv-set"><label class="rv-box">Hours <input class="field rv-hours" type="number" min="0" max="24" step="0.25" inputmode="decimal" value="' + esc(o.hours) + '" data-sent="' + esc(o.hours) + '"></label>' + seg + '</div>' + (o.extra || '') +
        '<label class="rv-why hidden"><span class="rv-why-label"></span><input class="field rv-note" maxlength="500"></label>' +
        '<div class="rv-btns"><button type="button" class="btn btn-primary btn-small rv-act" data-v="approved">Approve</button><button type="button" class="btn danger btn-small rv-act" data-v="denied">Deny</button>' +
          '<button type="button" class="btn-text rv-add">Add a note</button></div>' +
        '<div class="status-line rv-msg"></div></div></article>';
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
      : otherHours(card) ? 'They sent ' + card.querySelector('.rv-hours').getAttribute('data-sent') + ' h. Why the change? (optional, they will read it)' : 'Note (they will read it)';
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
    }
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
   */
  function save(card, ref, upd, done) {
    lock(card, true);
    return ref.once('value').then(function (s) {
      if ((s.val() || {}).status !== 'pending') return false;
      return ref.update(upd).then(function () { return true; });
    }).then(function (saved) { delete drafts[key(card)]; return done(saved); })
      .then(function () { lock(card, false); }, function (err) { lock(card, false); say(card, (err && err.message) || 'Could not save. Try again.'); });
  }

  /** Once, on the element that holds the cards. onChange(card): it was drawn, or the chair changed the hours, the kind or the tick. decide(card, v): Approve or Deny was pressed. */
  function wire(el, onChange, decide) {
    list = el; changed = onChange;
    list.addEventListener('click', function (ev) {
      var card = ev.target.closest('.rv-item'), k = ev.target.closest('.rv-k'), act = ev.target.closest('.rv-act');
      if (!card) return;
      if (act) { if (!act.disabled) decide(card, act.getAttribute('data-v')); }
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

  // ── Progress, under the review list ──

  /** One person: { href, name, chips (html), left ('' when done), rows (OpsCore.goalRows), more (list of plain text) }. */
  function person(o) {
    var more = (o.more || []).filter(Boolean);
    return '<li class="pg-row"><p class="pg-who"><span class="rv-name"><a href="' + esc(o.href) + '">' + esc(o.name) + '</a> ' + (o.chips || '') + '</span><span class="count-pill ' + (o.left ? 'warn' : 'good') + '">' + esc(o.left || 'done') + '</span></p>' +
      global.OpsCore.goalsHtml(o.rows) + (more.length ? '<p class="pg-more">' + more.map(esc).join(' · ') + '</p>' : '') + '</li>';
  }
  /** Above the list: how many are done, and what the semester asks for (plain text). */
  function sum(met, people, text) {
    return (people ? global.OpsCore.goalsHtml([{ label: 'Done', now: met, then: null, goal: people }]) : '') + '<p class="step-hint">' + esc(text) + '</p>';
  }

  global.PortalReview = { html: html, kind: kind, draw: draw, asksWhy: asksWhy, say: say, save: save, wire: wire, person: person, sum: sum };
})(typeof window !== 'undefined' ? window : this);
