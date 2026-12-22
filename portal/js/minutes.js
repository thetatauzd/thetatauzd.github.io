/** Chapter minutes: what every brother reads (minutes/{term}). Pledges cannot (the rules refuse them; NAV leaves it out). */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore, esc = C.esc;
  var me = null, term = null, siteS = null, S = null, terms = {};   // siteS: settings as stored; S: with the shown term's own numbers
  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  function linksHtml(links) {
    return '<ul class="minutes-links">' + links.map(function (l) {
      var url = M.safeUrl(l.url), label = esc(l.label || url);
      return '<li>' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + label + '</a>' : label) + (l.due ? ' <span class="muted-note">due ' + esc(C.shortDate(l.due)) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function meetingHtml(m, open) {
    var body = '', links = M.list(m.links), business = M.list(m.business), slides = M.safeUrl(m.slidesUrl);
    var facts = [m.place, M.timesText(m)].filter(Boolean).join(', ');
    if (facts) body += '<p class="card-sub">' + esc(facts) + '</p>';
    if (M.presentText(m, S)) body += '<p class="card-sub">' + esc(M.presentText(m, S)) + '</p>';
    if (m.correctedAt) body += '<p class="minutes-fixed">Corrected ' + esc(C.shortDate(new Date(m.correctedAt))) + (m.correctedNote ? ': ' + esc(m.correctedNote) : '') + '</p>';
    if (slides) body += '<p><a class="btn secondary" href="' + esc(slides) + '" target="_blank" rel="noopener">Open the slides</a></p>';
    if (links.length) body += '<h3>Links and forms</h3>' + linksHtml(links);
    if (business.length) body += '<h3>New business</h3><ul class="minutes-business">' + business.map(function (b) {
      return '<li><strong>' + esc(b.what) + '</strong><span>' + esc(M.voteText(b)) + '</span>' + (b.note ? M.textHtml(b.note) : '') + '</li>';
    }).join('') + '</ul>';
    M.SECTIONS.forEach(function (s) { var t = (m.sections || {})[s[0]]; if (t) body += '<h3>' + esc(s[1]) + '</h3><div class="minutes-text">' + M.textHtml(t) + '</div>'; });
    return '<details class="portal-card card-collapse"' + (open ? ' open' : '') + ' id="m-' + esc(m.key) + '"><summary><h2>' + esc(m.title || 'Chapter') + '</h2><span class="minutes-day">' + esc(C.shortDate(m.date)) + '</span></summary>' + body + '</details>';
  }

  function load(t) {
    term = t;
    return PortalOps.db.ref('minutes/' + t).once('value').then(function (s) {
      if (t !== term) return;   // another semester was picked meanwhile
      S = PortalOps.termSettings(siteS, t, terms[t]);
      var all = s.val() || {}, rows = M.sorted(all), due = t === PortalOps.currentTerm() ? M.dueSoon(all, C.ymd(new Date())) : [];
      var want = (location.hash || '').slice(3), found = rows.some(function (m) { return m.key === want; }), linked = rows.filter(function (m) { return M.list(m.links).length; });   // #m-<key>, as in the email
      $('mn-term').textContent = C.termLabel(terms[t], t);
      show('card-due', due.length > 0);
      $('mn-due').innerHTML = due.map(function (l) { return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener"><span>' + esc(l.label) + '<br><span class="muted-note">Due ' + esc(C.shortDate(l.due)) + '</span></span></a>'; }).join('');
      $('mn-list').innerHTML = rows.length ? rows.map(function (m, i) { return meetingHtml(m, found ? m.key === want : i === 0); }).join('')
        : '<div class="portal-card"><p class="section-empty">No minutes yet for ' + esc(C.termName(t)) + '. They show here once the Scribe publishes them.</p></div>';
      show('card-links', linked.length > 0);
      $('mn-links').innerHTML = linked.map(function (m) { return '<h3>' + esc(C.shortDate(m.date)) + ', ' + esc(m.title || 'Chapter') + '</h3>' + linksHtml(M.list(m.links)); }).join('');
    });
  }

  function init() {
    PortalAuth.requireAuth({ page: 'minutes' }).then(function (profile) {
      if (!profile) return null;
      me = profile; PortalAuth.initNav(profile);
      if (!PortalAuth.canReadMinutes(me)) { $('page-status').textContent = 'The chapter minutes are for brothers.'; return null; }
      return Promise.all([PortalOps.loadSettings(), PortalOps.db.ref('terms').once('value').then(function (s) { return s.val() || {}; })]);
    }).then(function (r) {
      if (!r) return null;
      siteS = r[0]; terms = r[1];
      var now = PortalOps.currentTerm(), list = Object.keys(terms).filter(function (t) { return C.TERM_RE.test(t) && C.termOrder(t, 'S27') >= 0; });   // no minutes before S27
      if (list.indexOf(now) === -1) list.push(now);
      list.sort(C.termOrder).reverse();
      var asked = new URLSearchParams(location.search).get('term'), first = list.indexOf(asked) === -1 ? now : asked;
      $('mn-pick').innerHTML = list.map(function (t) { return '<option value="' + esc(t) + '"' + (t === first ? ' selected' : '') + '>' + esc(C.termLabel(terms[t], t)) + '</option>'; }).join('');
      show('mn-past', list.length > 1);
      show('mn-write', PortalOps.hasPerm(me, 'attendance'));
      $('mn-pick').addEventListener('change', function () { load(this.value).catch(PortalAuth.loadFailed); });
      return load(first).then(function () {
        show('page-status', false); show('page-body', true);
        var at = location.hash && document.getElementById(location.hash.slice(1)); if (at) at.scrollIntoView();
      });
    }).catch(PortalAuth.loadFailed);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : this);
