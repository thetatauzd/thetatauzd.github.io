/**
 * The Resume bank (resume-bank.html). Every approved member, pledges included (PortalAuth.isMember; never a pending
 * sign-up), has the card for their own resume at the top (js/resume-card.js), whatever the list does, and sees the resumes
 * members chose to share: memberProfiles where resumeBankOk is true (read through that index), with
 * the name from the directory, major, graduation, LinkedIn and the resume link. OpsCore.resumeBankRows picks the rows
 * and checks every link (https; LinkedIn on linkedin.com only). Nothing else is shown: no phone, email, status or bio.
 * Every value goes into the page as text (textContent), never as markup. A read the rules refuse (not yet published)
 * says the bank cannot be read yet.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore, A = global.PortalAuth;

  function $(id) { return document.getElementById(id); }
  function setStatus(msg) { $('page-status').textContent = msg || ''; }

  /** An element with a class and its text (as text). */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  /** A link that opens in a new tab and tells the other site nothing about this page. */
  function link(href, label, aria) {
    var a = el('a', 'tap', label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute('aria-label', aria);
    return a;
  }

  function render(rows) {
    var list = $('rb-list');
    list.textContent = '';
    rows.forEach(function (r) {
      var li = el('li', 'stack-row'), head = el('div', 'stack-row-head');
      head.appendChild(el('span', 'stack-row-title', r.name));
      li.appendChild(head);
      // One text for the meta line, so a long major wraps as words instead of leaving a divider at a line start.
      var meta = [r.major, r.grad ? 'Graduation ' + r.grad : ''].filter(Boolean).join(' · ');
      if (meta) {
        var line = el('div', 'stack-row-meta');
        line.appendChild(el('span', null, meta));
        li.appendChild(line);
      }
      var links = el('p', 'rb-links');
      links.appendChild(link(r.resumeUrl, 'Resume ↗', 'Resume of ' + r.name + ' (opens in a new tab)'));
      if (r.linkedin) links.appendChild(link(r.linkedin, 'LinkedIn ↗', 'LinkedIn profile of ' + r.name + ' (opens in a new tab)'));
      li.appendChild(links);
      list.appendChild(li);
    });
    $('rb-count').textContent = rows.length === 1 ? '1 resume' : rows.length + ' resumes';
  }

  function load() {
    var db = firebase.database();
    return Promise.all([
      db.ref('memberProfiles').orderByChild('resumeBankOk').equalTo(true).once('value'),
      db.ref('directory').once('value')
    ]).then(function (r) { return C.resumeBankRows(r[0].val(), r[1].val()); });
  }

  /** Reads and shows the list: when the page opens, and again when the card above it has changed the bank. */
  function list() {
    load().then(function (rows) {
      render(rows);
      setStatus(rows.length ? '' : 'No member has shared a resume yet.');
      $('rb-card').classList.toggle('hidden', !rows.length);
    }, function (err) {
      var msg = String((err && (err.code || err.message)) || '');
      setStatus(/permission/i.test(msg) ? 'The resume bank cannot be read yet.' : 'Could not load the resume bank. Try again later.');
      $('rb-card').classList.add('hidden');
    });
  }

  A.requireAuth({ page: 'resume-bank' }).then(function (profile) {
    // A pending sign-up: requireAuth is already sending him to the pending page (it still hands back his profile).
    if (!profile || profile.role === 'pending') return;
    if (!A.isMember(profile)) { global.location.href = '/portal'; return; }
    A.initNav(profile);
    global.ResumeCard.mount($('resume-card'), { uid: profile.uid, me: { uid: profile.uid, name: profile.name || '' }, changed: list });
    list();
  });
})(typeof window !== 'undefined' ? window : this);
