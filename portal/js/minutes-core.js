/**
 * MinutesCore: chapter minutes as data and as text (pure: no DOM, no Firebase; needs OpsCore for esc and dates).
 * The page brothers read, the preview before Publish and the email all come from view(), so they say the same in the same
 * order: what is coming up, forms and links, votes, then a short report by chair. minutes.js shows them, minutes-edit.js
 * writes them, minutes-import.js fills them in from the chapter slides, and the regent@ script runs this same file.
 * Tests: scripts/minutes-tests.js. Design: docs/specs/2026-12-23-minutes-and-email-design.md.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore;

  // Who reports, in the order of the chapter slides. A key never changes: it is where the text is stored.
  var SECTIONS = [['academic', 'Academic'], ['brotherhood', 'Brotherhood'], ['dei', 'DEI'], ['intramural', 'Intramural'], ['fundraising', 'Fundraising'],
    ['philanthropy', 'Philanthropy'], ['pd', 'Professional Development'], ['pr', 'Public Relations'], ['merch', 'Merchandising'], ['recruitment', 'Recruitment'],
    ['service', 'Service'], ['technology', 'Technology'], ['tailgate', 'Tailgate'], ['outreach', 'Outreach'], ['social', 'Social'], ['alumni', 'Alumni'],
    ['family', 'Family Weekend'], ['yearbook', 'Yearbook'], ['special', 'Special events'], ['regent', 'Regent'], ['viceregent', 'Vice Regent'], ['standards', 'Standards'],
    ['marshal', 'Marshal'], ['treasurer', 'Treasurer'], ['scribe', 'Scribe'], ['corsec', 'Corresponding Secretary'], ['other', 'Anything else'],
    ['cotw', 'Chair of the Week'], ['botw', 'Brother of the Week']];
  var MAIL_TO = { active: true, coop: true, abroad: true };   // statuses that get the minutes by email: never a pledge
  var SHOUT = { cotw: true, botw: true };   // these two close the minutes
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
      present: count(m.present), active: count(m.active), slidesUrl: str(m.slidesUrl), shareSlides: m.shareSlides === true || null, dates: [], links: [], business: [], sections: {} };
    list(m.dates).forEach(function (d) { var x = { day: str(d.day, 10), text: str(d.text, 300) }; if (x.day || x.text) out.dates.push(x); });
    list(m.links).forEach(function (l) { var x = { label: str(l.label, 160), url: str(l.url), due: str(l.due, 10) || null }; if (x.label || x.url || x.due) out.links.push(x); });
    list(m.business).forEach(function (b) {
      var x = { what: str(b.what, 600), result: RESULTS[b.result] ? b.result : 'discussed', yes: count(b.yes), no: count(b.no), abstain: count(b.abstain), note: str(b.note, 1000) };
      if (x.what || x.note || x.yes !== null || x.no !== null || x.abstain !== null) out.business.push(x);
    });
    SECTIONS.forEach(function (s) { var t = str((m.sections || {})[s[0]]); if (t) out.sections[s[0]] = t; });
    var cal = str((m.sections || {}).calendar); if (cal) out.sections.other = cal + (out.sections.other ? '\n' + out.sections.other : '');   // a heading of the first minutes page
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
    if (m.shareSlides && m.slidesUrl && badUrl(m.slidesUrl)) out.push('The slides need ' + badUrl(m.slidesUrl) + '.');
    m.dates.forEach(function (d) {
      if (!d.text) out.push('A date under Coming up does not say what happens.');
      if (!isDay(d.day)) out.push('"' + (d.text || 'A line') + '" under Coming up needs a date.');
    });
    m.links.forEach(function (l) {
      if (!l.label) out.push('A link has no name.');
      if (badUrl(l.url)) out.push('"' + (l.label || 'A link') + '" needs ' + badUrl(l.url) + '.');
      if (l.due && !isDay(l.due)) out.push('"' + (l.label || 'A link') + '" has a due date that is not a date.');
    });
    m.business.forEach(function (b) { if (!b.what) out.push('A vote does not say what it was about.'); });
    SECTIONS.forEach(function (s) { var t = m.sections[s[0]]; if (t && t.length > MAX_TEXT) out.push(s[1] + ' is too long: ' + t.length.toLocaleString('en-US') + ' characters, and ' + MAX_TEXT.toLocaleString('en-US') + ' is the most.'); });
    if (!m.dates.length && !m.links.length && !m.business.length && !Object.keys(m.sections).length) out.push('There is nothing in it yet.');
    return out;
  }

  /** Every text of the minutes with where it is, for warnings(). */
  function texts(m) {
    var out = [['Title', m.title], ['Place', m.place]];
    m.dates.forEach(function (d) { out.push(['Coming up', d.text]); });
    m.links.forEach(function (l) { out.push(['Forms and links', l.label + (/(?:venmo|paypal|zelle|cash\.app)/i.test(l.url) ? ' paypal' : '')]); });
    m.business.forEach(function (b) { out.push(['Votes', b.what + ' ' + b.note]); });
    SECTIONS.forEach(function (s) { if (m.sections[s[0]]) out.push([s[1], m.sections[s[0]]]); });
    return out.filter(function (t) { return t[1]; });
  }
  var LOOK = [
    [/(?:\+?1[ .-]?)?(?:\(\d{3}\)|\b\d{3})[ .-]?\d{3}[ .-]?\d{4}\b/, 'a phone number'],
    [/[\w.+-]+@(?!thetatauzd\.org\b)[\w-]+\.[\w.-]+/i, 'an email address'],
    [/\b(?:venmo|zelle|cash[ .]?app|paypal)\b/i, 'a payment address'],
    [/\b[A-Z]\d{8}\b/i, 'a student ID'],
    [/\b(?:ritual|password|oath|mottos?|secret (?:handshake|sign|grip))\b/i, 'ritual or a password'],
    [/\bwall of shame\b/i, 'names of people who have not done something']
  ];
  /** Things every brother would be able to read and maybe should not: { where, what }. Only a warning. */
  function warnings(raw) {
    var out = [];
    texts(clean(raw)).concat([['What changed', str(raw && raw.correctedNote)]]).forEach(function (t) { LOOK.forEach(function (l) { if (l[0].test(t[1])) out.push({ where: t[0], what: l[1] }); }); });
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

  /** 'Wed Nov 18', the same on every device. */
  function dayLabel(d) {
    if (!isDay(d)) return str(d);
    var x = new Date(d + 'T12:00:00');
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x.getDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getMonth()] + ' ' + x.getDate();
  }
  /** Coming up, soonest first; lines of the same day keep their order. */
  function byDay(dates) {
    return list(dates).map(function (d, i) { return { day: str(d.day), text: str(d.text), i: i }; }).filter(function (d) { return isDay(d.day) && d.text; })
      .sort(function (a, b) { return a.day.localeCompare(b.day) || a.i - b.i; }).map(function (d) { return { day: d.day, label: dayLabel(d.day), text: d.text }; });
  }
  /** What is still to come, today included, from the newest minutes that name any dates. */
  function comingUp(all, today) {
    var newest = sorted(all).filter(function (m) { return byDay(m.dates).length; })[0];
    return newest ? byDay(newest.dates).filter(function (d) { return d.day >= today; }) : [];
  }

  /** The minutes in the order everybody reads them. Every page and the email is made from this. */
  function view(raw, settings) {
    var m = clean(raw), v = { title: m.title || 'Chapter', day: m.date || '', facts: [], slides: m.shareSlides ? safeUrl(m.slidesUrl) : '', dates: byDay(m.dates), links: [], votes: [], reports: [], shout: [] };
    v.facts = [[m.place, timesText(m)].filter(Boolean).join(', '), presentText(m, settings)].filter(Boolean);
    m.links.forEach(function (l) { var u = safeUrl(l.url); if (l.label || u) v.links.push({ label: l.label || u, url: u, due: isDay(l.due) ? 'due ' + dayLabel(l.due) : '' }); });
    m.business.forEach(function (b) { v.votes.push({ what: b.what, result: voteText(b), note: b.note }); });
    SECTIONS.forEach(function (s) { if (m.sections[s[0]]) v[SHOUT[s[0]] ? 'shout' : 'reports'].push({ label: s[1], text: m.sections[s[0]] }); });
    return v;
  }

  /** The minutes as the portal shows them, without the title and the date. */
  function pageHtml(raw, settings) {
    var v = view(raw, settings), esc = C.esc, h = '';
    v.facts.forEach(function (f) { h += '<p class="card-sub">' + esc(f) + '</p>'; });
    if (v.dates.length) h += '<h3>Coming up</h3>' + datesHtml(v.dates);
    if (v.links.length) h += '<h3>Forms and links</h3>' + linksHtml(v.links);
    if (v.votes.length) h += '<h3>Votes</h3><ul class="minutes-business">' + v.votes.map(function (b) {
      return '<li><strong>' + esc(b.what) + '</strong><span>' + esc(b.result) + '</span>' + (b.note ? textHtml(b.note) : '') + '</li>';
    }).join('') + '</ul>';
    if (v.reports.length) h += '<h3>Reports</h3>' + v.reports.map(function (r) { return '<section class="minutes-report"><h4>' + esc(r.label) + '</h4><div class="minutes-text">' + textHtml(r.text) + '</div></section>'; }).join('');
    v.shout.forEach(function (r) { h += '<section class="minutes-report minutes-shout"><h4>' + esc(r.label) + '</h4><div class="minutes-text">' + textHtml(r.text) + '</div></section>'; });
    if (v.slides) h += '<p><a class="btn secondary" href="' + esc(v.slides) + '" target="_blank" rel="noopener">Open the slides</a></p>';
    return h;
  }
  /** Dates in a column, a day said once. dates: from view() or comingUp(). */
  function datesHtml(dates) {
    return '<ul class="minutes-dates">' + dates.map(function (d, i) {
      return '<li><span class="minutes-when">' + (i && dates[i - 1].day === d.day ? '<span class="visually-hidden">' + d.label + '</span>' : d.label) + '</span><span>' + C.esc(d.text) + '</span></li>';
    }).join('') + '</ul>';
  }
  function linksHtml(links) {
    return '<ul class="minutes-links">' + links.map(function (l) {
      return '<li>' + (l.url ? '<a href="' + C.esc(l.url) + '" target="_blank" rel="noopener">' + C.esc(l.label) + '</a>' : C.esc(l.label)) + (l.due ? ' <span class="muted-note">' + C.esc(l.due) + '</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  /** The email: { subject, text, html }. Without the slides: an email gets passed on, and they hold closed chapter. Mail programs drop style sheets, so every style is on its element. */
  function email(raw, settings, pageUrl) {
    var v = view(raw, settings), esc = C.esc, when = isDay(v.day) ? dayLabel(v.day) + ', ' + v.day.slice(0, 4) : v.day, url = safeUrl(pageUrl), t = [], h = '';
    var fixed = raw && (raw.correctedNote || raw.correctedAt) ? 'Corrected' + (str(raw.correctedNote) ? ': ' + str(raw.correctedNote, 300) : '') : '';
    var FONT = 'font-family:Arial,Helvetica,sans-serif;color:#2b2320;word-break:break-word;overflow-wrap:anywhere;',   // a long address must not make it wider than a phone
       LINK = 'color:#8b0000;';
    function head(s) { t.push('', s.toUpperCase()); h += '<h2 style="' + FONT + 'margin:26px 0 8px;padding-bottom:5px;border-bottom:2px solid #8b0000;font-size:17px;line-height:1.3;color:#8b0000;">' + esc(s) + '</h2>'; }
    function a(u, label) { return '<a href="' + esc(u) + '" style="' + LINK + '">' + esc(label) + '</a>'; }
    function p(html, more) { return '<p style="' + FONT + 'margin:0 0 6px;font-size:15px;line-height:1.5;' + (more || '') + '">' + html + '</p>'; }
    function body(text) {
      return textHtml(text).replace(/<p>/g, '<p style="' + FONT + 'margin:0 0 6px;font-size:15px;line-height:1.5;">').replace(/<ul>/g, '<ul style="margin:0 0 8px;padding-left:22px;">')
        .replace(/<li>/g, '<li style="' + FONT + 'margin:0 0 4px;font-size:15px;line-height:1.5;">').replace(/<a href=/g, '<a style="' + LINK + '" href=');
    }
    t.push(v.title + (when ? ', ' + when : '')); if (fixed) { t.push(fixed); h += p('<strong>' + esc(fixed) + '</strong>'); } v.facts.forEach(function (f) { t.push(f); h += p(esc(f), 'color:#5f5550;'); });
    if (v.dates.length) {
      head('Coming up');
      h += '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">' + v.dates.map(function (d, i) {
        var again = i && v.dates[i - 1].day === d.day; t.push('- ' + d.label + ': ' + d.text);
        return '<tr><td style="' + FONT + 'width:92px;padding:3px 10px 3px 0;font-size:15px;line-height:1.5;font-weight:bold;vertical-align:top;white-space:nowrap;">' + (again ? '&nbsp;' : d.label) + '</td><td style="' + FONT + 'padding:3px 0;font-size:15px;line-height:1.5;vertical-align:top;">' + esc(d.text) + '</td></tr>';
      }).join('') + '</table>';
    }
    if (v.links.length) { head('Forms and links'); v.links.forEach(function (l) { t.push('- ' + l.label + (l.due ? ' (' + l.due + ')' : '') + (l.url ? ': ' + l.url : '')); h += p((l.url ? a(l.url, l.label) : esc(l.label)) + (l.due ? ', ' + esc(l.due) : '')); }); }
    if (v.votes.length) head('Votes');
    v.votes.forEach(function (b) { t.push('- ' + b.what + '. ' + b.result + '.' + (b.note ? ' ' + b.note : '')); h += p('<strong>' + esc(b.what) + '</strong><br>' + esc(b.result)) + (b.note ? body(b.note) : ''); });
    if (v.reports.length) head('Reports');
    v.reports.concat(v.shout).forEach(function (r) { t.push('', r.label, r.text); h += '<h3 style="' + FONT + 'margin:16px 0 4px;font-size:15px;line-height:1.4;">' + esc(r.label) + '</h3>' + body(r.text); });
    if (url) h += '<div style="margin-top:26px;padding-top:12px;border-top:1px solid #ddd3c8;">' + p(a(url, 'All minutes and forms on the portal')) + '</div>';
    if (url) t.push('', 'All minutes and forms: ' + url);
    return { subject: (fixed ? 'Corrected chapter minutes' : 'Chapter minutes') + (isDay(v.day) ? ', ' + dayLabel(v.day).slice(4) : ''), text: t.join('\n'),
      html: '<div style="max-width:600px;margin:0 auto;padding:8px 4px;"><h1 style="' + FONT + 'margin:0 0 4px;font-size:23px;line-height:1.25;">' + esc(v.title) + '</h1>' + (when ? p(esc(when), 'color:#5f5550;') : '') + h + '</div>' };
  }

  global.MinutesCore = {
    MAIL_TO: MAIL_TO, SECTIONS: SECTIONS, RESULTS: RESULTS, clean: clean, problems: problems, warnings: warnings, voteText: voteText, presentText: presentText,
    timesText: timesText, dueSoon: dueSoon, comingUp: comingUp, sorted: sorted, dayLabel: dayLabel, textHtml: textHtml,
    view: view, pageHtml: pageHtml, datesHtml: datesHtml, linksHtml: linksHtml, email: email, str: str, safeUrl: safeUrl, list: list, isDay: isDay };
})(typeof window !== 'undefined' ? window : this);
