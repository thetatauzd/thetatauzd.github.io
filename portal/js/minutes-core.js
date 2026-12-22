/**
 * MinutesCore: chapter minutes as data (pure: no DOM, no Firebase; needs OpsCore for esc and dates).
 * minutes.js shows them, minutes-edit.js writes them. Tests: scripts/minutes-tests.js. Design:
 * docs/specs/2026-12-22-minutes-design.md.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore;

  // The headings of the chapter slides, in their order. A key never changes: it is where the text is stored.
  var SECTIONS = [['calendar', 'Calendar'], ['academic', 'Academic'], ['brotherhood', 'Brotherhood'], ['dei', 'DEI'], ['intramural', 'Intramural'],
    ['fundraising', 'Fundraising'], ['philanthropy', 'Philanthropy'], ['pd', 'Professional development'], ['pr', 'Public relations'],
    ['recruitment', 'Recruitment'], ['service', 'Service'], ['technology', 'Technology'], ['special', 'Special event'], ['regent', 'Regent'],
    ['viceregent', 'Vice Regent'], ['marshal', 'Marshal'], ['treasurer', 'Treasurer'], ['corsec', 'Corresponding Secretary'],
    ['standards', 'Standards'], ['cotw', 'Chair of the Week'], ['botw', 'Brother of the Week'], ['other', 'Anything else']];
  var RESULTS = { passed: 'Passed', failed: 'Did not pass', tabled: 'Tabled', discussed: 'Discussed, no vote' };
  var MAX_TEXT = 8000, MAX_URL = 2000;   // the rules refuse a longer address

  function str(v, max) { v = String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim(); return max ? v.slice(0, max) : v; }
  function count(v) { return v === '' || v == null || !/^\d{1,4}$/.test(String(v).trim()) ? null : parseInt(v, 10); }
  function list(v) { return Array.isArray(v) ? v.filter(Boolean) : (v && typeof v === 'object' ? Object.keys(v).map(function (k) { return v[k]; }).filter(Boolean) : []); }
  function isDay(d) { return /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && C.ymd(new Date(d + 'T12:00:00')) === d; }
  function safeUrl(u) { u = str(u); return u.length <= MAX_URL && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ''; }

  /** What is stored: trimmed, with empty rows, headings and fields left out. An address or a report is never cut: problems() says it is too long. */
  function clean(m) {
    m = m || {};
    var out = { title: str(m.title, 120), date: str(m.date, 10), type: str(m.type, 40), eventId: str(m.eventId, 80), place: str(m.place, 120), start: str(m.start, 5), end: str(m.end, 5),
      present: count(m.present), active: count(m.active), slidesUrl: str(m.slidesUrl), links: [], business: [], sections: {} };
    list(m.links).forEach(function (l) { var x = { label: str(l.label, 160), url: str(l.url), due: str(l.due, 10) || null }; if (x.label || x.url || x.due) out.links.push(x); });
    list(m.business).forEach(function (b) {
      var x = { what: str(b.what, 600), result: RESULTS[b.result] ? b.result : 'discussed', yes: count(b.yes), no: count(b.no), abstain: count(b.abstain), note: str(b.note, 1000) };
      if (x.what || x.note || x.yes !== null || x.no !== null || x.abstain !== null) out.business.push(x);
    });
    SECTIONS.forEach(function (s) { var t = str((m.sections || {})[s[0]]); if (t) out.sections[s[0]] = t; });
    Object.keys(out).forEach(function (k) { if (out[k] === '' || out[k] === null) delete out[k]; });
    return out;
  }

  /** What stops Publish, in plain words. An empty list: it can go out. */
  function problems(raw, today) {
    var m = clean(raw), out = [];
    if (!m.title) out.push('Give the meeting a title.');
    if (!isDay(m.date)) out.push('Set the date the meeting happened.');
    else if (today && m.date > today) out.push('The meeting date is in the future.');
    if (m.present != null && m.active != null && m.present > m.active) out.push('More people are present than there are active brothers.');
    function badUrl(u) { return u.length > MAX_URL ? 'a shorter address (this one is over ' + MAX_URL.toLocaleString('en-US') + ' characters)' : safeUrl(u) ? '' : 'an address that starts with https://'; }
    if (m.slidesUrl && badUrl(m.slidesUrl)) out.push('The slides need ' + badUrl(m.slidesUrl) + '.');
    m.links.forEach(function (l) {
      if (!l.label) out.push('A link has no name.');
      if (badUrl(l.url)) out.push('"' + (l.label || 'A link') + '" needs ' + badUrl(l.url) + '.');
      if (l.due && !isDay(l.due)) out.push('"' + (l.label || 'A link') + '" has a due date that is not a date.');
    });
    m.business.forEach(function (b) { if (!b.what) out.push('A new business row does not say what it was.'); });
    SECTIONS.forEach(function (s) { var t = m.sections[s[0]]; if (t && t.length > MAX_TEXT) out.push(s[1] + ' is too long: ' + t.length.toLocaleString('en-US') + ' characters, and ' + MAX_TEXT.toLocaleString('en-US') + ' is the most.'); });
    if (!m.links.length && !m.business.length && !Object.keys(m.sections).length) out.push('There is nothing in it yet.');
    return out;
  }

  /** Every text of the minutes with where it is, for warnings(). */
  function texts(m) {
    var out = [['Title', m.title], ['Place', m.place]];
    m.links.forEach(function (l) { out.push(['Links and forms', l.label]); });
    m.business.forEach(function (b) { out.push(['New business', b.what + ' ' + b.note]); });
    SECTIONS.forEach(function (s) { if (m.sections[s[0]]) out.push([s[1], m.sections[s[0]]]); });
    return out.filter(function (t) { return t[1]; });
  }
  var LOOK = [
    [/(?:\+?1[ .-]?)?(?:\(\d{3}\)|\b\d{3})[ .-]?\d{3}[ .-]?\d{4}\b/, 'a phone number'],
    [/[\w.+-]+@(?!thetatauzd\.org\b)[\w-]+\.[\w.-]+/i, 'an email address'],
    [/\b(?:venmo|zelle|cash ?app|paypal)\b/i, 'a payment address'],
    [/\b[A-Z]\d{8}\b/i, 'a student ID'],
    [/\b(?:ritual|password|secret handshake)\b/i, 'ritual or a password']
  ];
  /** Things every brother would be able to read and maybe should not: { where, what }. Only a warning. */
  function warnings(raw) {
    var out = [];
    texts(clean(raw)).forEach(function (t) { LOOK.forEach(function (l) { if (l[0].test(t[1])) out.push({ where: t[0], what: l[1] }); }); });
    return out;
  }

  function voteText(b) {
    var n = [];
    if (b.yes != null) n.push(b.yes + ' for');
    if (b.no != null) n.push(b.no + ' against');
    if (b.abstain != null) n.push(b.abstain + ' abstained');
    return (RESULTS[b.result] || RESULTS.discussed) + (n.length ? ', ' + n.join(', ') : '');
  }
  /** '72 of 88 active brothers present. Quorum for business and for membership votes.' ('' without a count). */
  function presentText(m, settings) {
    if (m.present == null) return '';
    if (!m.active) return m.present + ' present';
    var b = m.present >= C.quorum(m.active, 'business', settings), v = m.present >= C.quorum(m.active, 'membership', settings);
    return m.present + ' of ' + m.active + ' active brothers present. ' + (v ? 'Quorum for business and for membership votes.' : b ? 'Quorum for business, not for membership votes.' : 'No quorum.');
  }
  function clock(t) {
    var x = /^(\d{2}):(\d{2})$/.exec(t || ''); if (!x) return '';
    var h = +x[1]; return (h % 12 || 12) + ':' + x[2] + (h < 12 ? ' AM' : ' PM');
  }
  function timesText(m) { var a = clock(m.start), b = clock(m.end); return a && b ? a + ' to ' + b : a ? 'Started ' + a : b ? 'Ended ' + b : ''; }

  /** Links with a due date today or later in every meeting given, soonest first. The same address counts once, with the date the newest meeting gave it. */
  function dueSoon(all, today) {
    var seen = {}, out = [];
    sorted(all).forEach(function (m) { list(m.links).forEach(function (l) {
      var url = safeUrl(l.url); if (!l.due || !url || seen[url]) return;
      seen[url] = true; if (l.due >= today) out.push({ label: l.label, url: url, due: l.due, from: m.date });
    }); });
    return out.sort(function (a, b) { return a.due.localeCompare(b.due) || String(a.label).localeCompare(String(b.label)); });
  }
  /** Newest meeting first, each with its key. */
  function sorted(all) {
    return Object.keys(all || {}).map(function (k) { return Object.assign({}, all[k], { key: k }); })
      .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')); });
  }

  /** Text as HTML: escaped, lines that start with - or a bullet as a list ('-5 points' and '**' are not bullets), https addresses as links. */
  function textHtml(text) {
    var html = '', inList = false;
    function links(s) {
      return C.esc(s).replace(/https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s])+/gi, function (u) {
        var tail = (/[.,;:!?)]+$/.exec(u) || [''])[0]; if (tail === ';' && /&\w+;$/.test(u)) tail = '';
        var url = tail ? u.slice(0, -tail.length) : u;
        return '<a href="' + url + '" target="_blank" rel="noopener">' + url + '</a>' + tail;
      });
    }
    str(text).split('\n').forEach(function (line) {
      var b = /^\s*(?:[-\u2013](?![\d.$\-\u2013])|\*(?=\s|$)|[\u2022\u25CF\u25CB\u25AA\u25A0\uF0B7])\s*(.*)$/.exec(line);
      if (b) { if (!inList) { html += '<ul>'; inList = true; } if (b[1].trim()) html += '<li>' + links(b[1].trim()) + '</li>'; return; }
      if (inList) { html += '</ul>'; inList = false; }
      if (line.trim()) html += '<p>' + links(line.trim()) + '</p>';
    });
    return html + (inList ? '</ul>' : '');
  }

  /** The whole minutes as plain text, for the email the Scribe sends. */
  function emailText(raw, settings, pageUrl) {
    var m = clean(raw), out = [m.title || 'Chapter minutes'];
    function day(d) { return isDay(d) ? C.fmtDate(d) : d; }
    out.push([day(m.date), m.place, timesText(m)].filter(Boolean).join(', '));
    if (presentText(m, settings)) out.push(presentText(m, settings));
    if (m.slidesUrl) out.push('Slides: ' + m.slidesUrl);
    if (m.links.length) out.push('', 'LINKS AND FORMS'), m.links.forEach(function (l) { out.push('- ' + l.label + (l.due ? ' (due ' + day(l.due) + ')' : '') + ': ' + l.url); });
    if (m.business.length) out.push('', 'NEW BUSINESS'), m.business.forEach(function (b) { out.push('- ' + b.what + '. ' + voteText(b) + '.' + (b.note ? ' ' + b.note : '')); });
    SECTIONS.forEach(function (s) { if (m.sections[s[0]]) out.push('', s[1].toUpperCase(), m.sections[s[0]]); });
    if (pageUrl) out.push('', 'All minutes and forms: ' + pageUrl);
    return out.join('\n');
  }

  global.MinutesCore = { SECTIONS: SECTIONS, RESULTS: RESULTS, clean: clean, problems: problems, warnings: warnings, voteText: voteText, presentText: presentText,
    timesText: timesText, dueSoon: dueSoon, sorted: sorted, textHtml: textHtml, emailText: emailText, safeUrl: safeUrl, list: list, isDay: isDay };
})(typeof window !== 'undefined' ? window : this);
