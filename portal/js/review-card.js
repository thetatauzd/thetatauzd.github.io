/**
 * The two pages where a chair approves hours (Service hours, PD hours). One waiting entry: who and what, the proof, how far he is (OpsCore.approvalHtml) and
 * what the chair decides. A row that is two columns on a laptop and one on a phone. The page saves; this only draws the card and
 * runs its small controls. Below it, one person's row on the Progress list.
 */
(function (global) {
  'use strict';

  var esc = global.OpsCore.esc;
  var KINDS = [['internal', 'Internal'], ['external', 'External']];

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
        '<label class="rv-why hidden"><span class="rv-why-label">Note</span><input class="field rv-note" maxlength="500"></label>' +
        '<div class="rv-btns"><button type="button" class="btn btn-primary btn-small rv-act" data-v="approved">Approve</button><button type="button" class="btn danger btn-small rv-act" data-v="denied">Deny</button>' +
          '<button type="button" class="btn-text rv-add">Add a note</button></div>' +
        '<div class="status-line rv-msg"></div></div></article>';
  }

  function kind(card) { var b = card.querySelector('.rv-k.selected'); return b ? b.getAttribute('data-v') : ''; }
  function setKind(card, v) {
    card.querySelectorAll('.rv-k').forEach(function (b) { var on = b.getAttribute('data-v') === v; b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on)); });
  }

  /** Opens the note box and says what it is for. */
  function openNote(card, label) {
    card.querySelector('.rv-why').classList.remove('hidden');
    card.querySelector('.rv-add').classList.add('hidden');
    if (label) card.querySelector('.rv-why-label').textContent = label;
  }

  /**
   * Call it when Deny is pressed: true the first time, when it opens the note box and asks for a reason instead (so a wrong tap denies
   * nothing); false once the chair has seen that question, or already typed a note.
   */
  function asksWhy(card) {
    var note = card.querySelector('.rv-note');
    if (card.askedWhy || note.value.trim()) return false;
    card.askedWhy = true;
    openNote(card, 'Why not? They will read this.');
    card.querySelector('.rv-act[data-v="denied"]').textContent = 'Deny now';
    if (note.focus) note.focus();
    return true;
  }

  /** Once, on the list that holds the cards. changed(card, onlyNote): after the chair changed something on a card. */
  function wire(list, changed) {
    list.addEventListener('click', function (ev) {
      var card = ev.target.closest('.rv-item'), k = ev.target.closest('.rv-k');
      if (!card) return;
      if (k) { setKind(card, k.getAttribute('data-v')); changed(card, false); }
      else if (ev.target.closest('.rv-add')) { openNote(card); if (card.querySelector('.rv-note').focus) card.querySelector('.rv-note').focus(); }
    });
    ['input', 'change'].forEach(function (t) {
      list.addEventListener(t, function (ev) {
        var card = ev.target.closest('.rv-item'), hours = card && card.querySelector('.rv-hours');
        if (!card) return;
        if (ev.target === hours && hours.value !== hours.getAttribute('data-sent')) openNote(card, 'They sent ' + hours.getAttribute('data-sent') + ' h. Why the change? (optional, they will read it)');
        changed(card, ev.target.classList.contains('rv-note'));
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

  global.PortalReview = { html: html, kind: kind, setKind: setKind, openNote: openNote, asksWhy: asksWhy, wire: wire, person: person, sum: sum };
})(typeof window !== 'undefined' ? window : this);
