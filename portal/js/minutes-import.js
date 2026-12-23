/**
 * MinutesImport: from the chapter slides to minutes (pure: no DOM, no Firebase, no network; needs OpsCore and MinutesCore).
 *   readDeck(json)   A Google Slides presentation as its API gives it, to a list of slides by heading. It leaves out closed
 *                    chapter: this runs inside the regent@ script, so that text never leaves Google.
 *   fromText(text)   The same list from text a person pasted, when a deck cannot be read.
 *   sort(deck, day)  That list to minutes: dates to Coming up, addresses to Forms and links, New business to Votes, the
 *                    rest under each chair. A heading it does not know waits in topics until the Scribe ticks it.
 * What is closed (markClosed): ritual closes everything after it until a divider that is known (OPENS: CHAIR REPORTS, NEW
 * BUSINESS), also slides named after an officer, because ritual is reviewed officer by officer. Other closed headings (oath,
 * nominations, voting codes) close the unknown headings after them. A slide is also closed by its own text, and by sharing its heading
 * with a closed one. When in doubt a slide is left out and named by its number, never by its words. A "wall of shame" (names of
 * who has not done something) is left out the same way: minutes never name them.
 * Tests: scripts/minutes-import-tests.js (invented slides only).
 */
(function (global) {
  'use strict';
  var C = global.OpsCore, M = global.MinutesCore;

  // Headings, tried without the bullet and the punctuation around them. RITUAL opens a closed part that only OPENS ends.
  var RITUAL = new RegExp(['\\b(?:ri(?:tu[ae]l|taul|tul|ual|utal)|rtiual)', '(?:de|en)-?(?:cod|crypt|cipher)(?!\\w* (?:your|the|an?)\\b)', '\\bcipher', '\\bmottos?\\b', '\\bsecre(?:t|ts|cy)\\b(?! (?:santa|snowflake))', '\\bgrips?\\b', '^(?:the|our|secret) (?:signs?|handshakes?|knocks?|raps?)$',
    '^(?:the |our )?signs? (?:and|of|&) (?:grips?|words?|raps?|knocks?|handshakes?|office|recognition)\\b', '\\bpass ?(?:words?|codes?|phrases?)\\b(?! (?:resets?|managers?|changes?))', '\\bwatch ?words?\\b', '\\bhailing\\b', '^(?:the )?creed$', '\\bword of the day\\b', '^(?:(?:start|begin|beginning|going into) (?:of )?)?closed$',
    '\\bclosed?[ :-]+(?:chapter|session|meeting|portion|business)\\b', '^(?:active |initiated )?(?:actives?|brothers?|members|initiates) only$', '^(?:good ?bye|bye|no|dismiss) (?:pledges|new members)$', '^(?:pledges|new members) (?:out|dismissed|go home)$', '^pledge dismissal$', '^marshal (?:review|quiz)$', '\\bexecutive session\\b', '^(?:the )?(?:opening|closing) ceremony$', '^symbolism$'].join('|'), 'i');
  var REVIEW = /^(?:closed? (?:chapter|session|meeting)|ri(?:tu[ae]l|taul|tul|ual)s? (?:reviews?|(?:quiz|kahoot|practice|time)$)|decoding(?! (?:your|the|an?)\b)|ritual$)\b/i;   // the start of closed chapter, also as a line of text
  var OFFICE = '(?:regent|scribe|treasurer|marshal|secretary|exec(?:utive)?|officers?|chairs?)';
  var WHO = '(?:vice[ -]?|corresponding )?' + OFFICE;
  var NAMES = new RegExp('^' + WHO + '\\b[^:,\u2013-]{0,20}[:,\u2013-]\\s*\\S', 'i');   // "Regent: Ann, Ben"
  var ALONE = new RegExp('^' + WHO + '\\W*$', 'i');   // "Regent:", its names below it or not written yet
  var OTHER = new RegExp(['\\boaths?\\b', '\\bobligations?\\b', '^recognition$', '^close$', '^(?:the |a )?vot(?:e|ing)$', '^noms?$', '\\bvot(?:e|es|ing)(?: (?:for|on)|:) (?:the |our |a )?(?:new |next )?' + WHO + '\\b(?! of)', '\\belections?\\b\\W+' + WHO + '\\b', '\\b' + OFFICE + ' noms?$', '\\bdiscuss\\w* (?:(?:of|on|about) )?(?:the )?(?:pnms?|pledges?|candidates?)\\b', '\\bcountersigns?\\b', '^(?:the )?(?:opening|closing) (?:charge|chant|prayer)$', '^(?:signs?|handshakes?|knocks?|raps?)$', '^(?:who.?s? (?:is |are )?)?running for ' + OFFICE + '\\b', '\\bpinning\\b', '\\binit(?:i?ation|aition)\\b(?! (?:fees?|dues))', '\\bnomi[nm]\\w*(?:ti?ons?|ees?)\\b', '\\b(?:vot(?:e|er|ing)|ballot|access|session|join) (?:codes?|pins?)\\b', '\\bcode ?words?\\b', '^code\\b(?! of\\b)', '\\bfinal vot(?:e|es|ing)\\b',
    '^bids?$', '\\bbids$', '\\bbids? (?:lists?|sessions?|decisions?|offers?|extend)', '\\bvot(?:e|es|ing)(?: (?:on|for)|:) (?:the )?(?:new |potential new )?(?:pnms?|pledges?|members?|bids?|candidates?)\\b', '\\b(?:pnm|pledge|pledge class|candidate|membership|new member|rush|bid)s? (?:vot(?:e|es|ing)|discussions?|names|lists?|evaluations?|concerns?|profiles?|introductions?|reviews?(?! sessions?))\\b', '^(?:pnms?|(?:potential|prospective) (?:new )?(?:members?|pledges?)|rushees)$', '^(?:closed|private|brothers?) (?:vot(?:e|ing)|discussion)$', '^vot(?:e|ing) (?:time|results)$',
    '\\bcandidates?\\b', '\\bslates?\\b', '\\b' + OFFICE + ' (?:vot(?:e|es|ing)|speeches|ballots?)$', '\\b(?:regent|scribe|treasurer|marshal|secretary) elections?$', '\\bdeliberat', '\\bhearings?\\b', '^trials?$', '\\b(?:suspension|expulsion|removal)s?\\b', '\\bvot(?:e|ing) to (?:remove|suspend|expel)\\b', '\\bstandards cases?\\b',
    '\\bof shame\\b', '\\bwho owes\\b', '\\bmissing dues\\b'].join('|'), 'i');
  // The dividers: "CHAIR REPORTS", "Exec Board Updates", "New Business (1/2)", "CHAIR OF THE WEEK". Not "Officers" alone; "EXEC" alone only on a big slide.
  var OPENS = /^(?:(?:chair|exec(?:utive)?|officer|committee|e)s?'? ?-?(?:board |chair )?(?:reports?|updates?)(?: \(?cont.*)?|open (?:chapter|session|meeting|floor)|reports|(?:new|old|unfinished)(?: (?:and|&) new)? business(?: items?)?(?: \(?\d+ ?\/ ?\d+)?|(?:chair|brother)s? of the week|cotw|botw|closing remarks)$/;
  // "Closed chapter, pledges please leave", wherever it is written.
  var LEAVE = /\b(?:pledges?|pnms?|new members?)\b(?:.{0,20}\b(?:please|must|may|should|can|now)\b.{0,12})? ?\b(?:leave|step out|exit|go outside)(?: (?:now|quietly|us|chapter|the (?:chapter )?(?:room|meeting)|at this (?:time|point)))*\W*$|\b(?:pledges?|pnms?|new members?)\b.{0,20}\b(?:please|may|can)\b(?: now)? go\W*$|\b(?:pledges?|new members?)\b.{0,12}\b(?:dismissed|excused)\b|\b(?:please|must|now)\b.{0,20}\bleave the room\W*$/i;
  // Text, line by line. FINE is taken out first: codes and passwords that are nobody's secret, and "this is not closed chapter".
  var CLOSED_TEXT = /\boaths?\b|\bri(?:tu[ae]l|taul)s?\b|\bwall of shame\b|\bdecod(?:e|ed|er|ing)\b|\bmottos?\b|\bsolemnly\b|\bsecret (?:signs?|grips?|words?|knocks?|handshakes?)\b|\bgrips?\b|\b(?:the|our) handshake\b(?! (?:app|site|page|link|profile|event))|\bsigns? (?:and|of|&) recognition\b|\braps? of (?:the )?gavel\b|\bclosed (?:chapter|session)\b|\bpass ?(?:words?|codes?|phrases?)\b|\b(?:vot(?:e|ing)|access|session|join|room|meeting) codes?\b|\bcode\b\W{0,5}(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{4,8}\b/i;
  var FINE = /\b(?:dress|promo|discount|course|online|coupon|show|source|zip|class|order|qr|use|area|error) codes?\b\W{0,5}[A-Za-z0-9]*|\b(?:reset|forgot|change)\b[^.]{0,30}\bpass ?words?\b|\b(?:portal|wi-?fi|drive|zoom) pass ?words?\b|\b(?:not|no)(?: a)? closed (?:chapter|session)(?: or ritual)?\b/gi;
  // A code next to a vote: any word can be one. "Code: owls", or "Enter code" with the word on the next line.
  var VOTE = /\b(?:vot(?:e|es|ing)|ballots?|elections?|polls?|portal)\b/i, CODE = /\bcode\b(?:\s*[:=]\s*| is )\S|\btonight.?s code\b|^(?:(?:enter|use) )?(?:the )?code\W*$/i, CODE_CAPS = /\b[Cc](?:ode|ODE)\b\W{0,3}[A-Z0-9]{3,}\b/;
  // Another time than now: "Ritual review next week" is news, not the start of it.
  var SOON = /\b(?:next (?:week|month|semester|chapter|meeting|time|\w+day)|soon|tomorrow|upcoming|(?:mon|tues|wednes|thurs|fri|satur)day)\b|\b\d{1,2}(?::\d\d)?\s*[ap]\.?m\b/i;
  // Lines with the names of people voted on, or what happens at a ceremony. With a date they are an event.
  var CEREMONY = /^(?:pnm|pledge|bid|rush|membership|new member)s? (?:vot(?:e|es|ing)|lists?)\b|^(?:bids?|candidates?|nominations?|nominees?)\W*$|\bvot(?:e|es|ing) on (?:the )?(?:new )?(?:pnms?|pledges?|bids?|candidates?)\b|\b(?:pinning|initiation) ceremony\b|\bnominees?\s*$|\bnominees?\b[^:]{0,40}:\s*\S|\bnomi[nm]\w*ations?\b(?![^:]*\b(?:form|open|close|due)\b)[^:]{0,60}:\s*\S/i;
  var SKIP = /^(?:agenda|closing remarks|constitutional corner|roll call|call to order|questions?|any questions|attendance|chapter|thank you|minutes)$/;
  var DATES = /\bdates\b|^(?:(?:our|the|full|chapter|weekly|monthly|semester|spring|summer|fall|winter|jan\w*|feb\w*|mar\w*|apr\w*|may|june?|july?|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|20\d\d) )*(?:calendar|schedule)(?: 20\d\d)?$|^upcoming(?: events)?$|^this week$|^coming up$/;
  var ALIAS = { academics: 'academic', scholarship: 'academic', 'diversity equity and inclusion': 'dei', 'diversity equity inclusion': 'dei', intramurals: 'intramural', im: 'intramural', ims: 'intramural', sports: 'intramural',
    fundraiser: 'fundraising', 'professional development': 'pd', professional: 'pd', profession: 'pd', 'public relations': 'pr', merchandise: 'merch', merchandising: 'merch', rush: 'recruitment', 'community service': 'service', tech: 'technology', website: 'technology',
    tailgates: 'tailgate', tailgating: 'tailgate', 'special event': 'special', 'special events': 'special', alumnus: 'alumni', 'family weekend': 'family', 'parents weekend': 'family', vr: 'viceregent', 'vice regent': 'viceregent', marshall: 'marshal',
    treasury: 'treasurer', secretary: 'scribe', 'corresponding secretary': 'corsec', 'corresponding sec': 'corsec', 'cor sec': 'corsec', 'corr sec': 'corsec', 'chair of the week': 'cotw', 'chairs of the week': 'cotw', cotw: 'cotw', 'brother of the week': 'botw', 'brothers of the week': 'botw', botw: 'botw' };
  M.SECTIONS.forEach(function (s) { ALIAS[s[0]] = ALIAS[s[0]] || s[0]; });
  var LABEL = {}; M.SECTIONS.forEach(function (s) { LABEL[s[0]] = s[1]; });
  var EXEC = { regent: 1, viceregent: 1, standards: 1, marshal: 1, treasurer: 1, scribe: 1, corsec: 1 };

  function squash(s) { return M.str(s).replace(/[\u200b-\u200d\u2060\u00ad]/g, '').replace(/\s+/g, ' ').trim(); }
  function norm(h) {
    return squash(h).toLowerCase().replace(/&/g, ' and ').replace(/\(.*?\)|\b\d+\s*(?:\/|of)\s*\d+\b/g, ' ').replace(/[^a-z]+/g, ' ').trim()
      .replace(/ (?:chairs?|reports?|updates?|committee|directors?|continued|cont)$/, '').replace(/^the /, '');
  }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function keyOf(h) { var n = norm(h); return has(ALIAS, n) ? ALIAS[n] : ''; }
  /** Fancy letters as plain ones, to look for words: "\ud835\udc11" is "R". */
  function plain(t) { return t.normalize ? t.normalize('NFKC') : t; }
  function bare(h) { return squash(plain(M.str(h))).replace(/^[\s*\-\u2013\u2022"'\u201c]+/, '').replace(/[\s:;.,!?*"'\u201d\u2013\u2014-]+$/, ''); }
  /** A heading without "(1/3)", "Round 2" or "cont." at its end. */
  function unnumbered(h) { return bare(h.replace(/\s*\(?\b\d{1,2}\s*(?:\/|of)\s*\d{1,2}\)?$|\s*(?:#|round |part )?\b\d\)?$|\s*\(?\bcont(?:inued)?\.?\)?$/i, '')); }
  /** 'ritual', 'other' or '': what a heading closes. */
  function closedHead(h) {
    h = bare(h); if (/^(?:[a-z]\W+){4,}[a-z]$/i.test(h)) h = h.replace(/\W+/g, '');   // R I T U A L
    h = unnumbered(h).replace(/\bfinancial obligations?\b|\b(?:wi-?fi|portal|drive|zoom) pass ?words?\b/i, ' '); return RITUAL.test(h) ? 'ritual' : OTHER.test(h) ? 'other' : '';
  }
  function opens(s) { var h = bare(s.heading).replace(/\)$/, '').toLowerCase(); return OPENS.test(h) || (s.divider && /^(?:chairs?|exec|exec(?:utive)? board|e-?board|announcements)$/.test(h)); }
  function hasDay(t) { return !!findDay(t, '2027-01-01'); }
  /** Not for the minutes. "Attendance Update" is news, though norm() makes it "attendance". */
  function skips(s) { return SKIP.test(norm(s.heading)) && !/\b(?:updates?|reports?)\b/i.test(s.heading); }
  /** Tells a page number from a date: "Service (1/3)" is one when another slide is "Service (2/3)". */
  function pageNumbers(heads) {
    function page(h) { var m = /(\d{1,2})\s*(?:\/|of)\s*(\d{1,2})\s*\)?$/.exec(squash(h)); return m && +m[1] <= +m[2] ? norm(h) + '/' + m[2] : ''; }
    var seen = {}; heads.forEach(function (h) { var k = page(h); if (k) seen[k] = (seen[k] || 0) + 1; });
    return function (h) { return seen[page(h)] > 1; };
  }

  // ── Reading a deck ──

  /** A very long paragraph in pieces of at most 1,000 characters, cut at a space where there is one. */
  function pieces(t) {
    var out = [];
    while (t.length > 1000) { var at = t.lastIndexOf(' ', 1000); if (at < 500) at = 1000; out.push(t.slice(0, at)); t = t.slice(at).trim(); }
    return out.concat(t);
  }
  /** The paragraphs of a shape: { t, b (a bullet), urls: [{ url, label }] }. */
  function paragraphs(text) {
    var out = [], cur = null;
    M.list(text && text.textElements).forEach(function (e) {
      if (e.paragraphMarker || !cur) { cur = { t: '', b: !!(e.paragraphMarker && e.paragraphMarker.bullet), urls: [] }; out.push(cur); }
      if (!e.textRun) return;
      var link = e.textRun.style && e.textRun.style.link && e.textRun.style.link.url;
      var was = cur.urls[cur.urls.length - 1], run = e.textRun.content || '';
      if (link && !own(address(link))) {
        if (was && was.url === String(link) && was.end === cur.t.length) { was.raw += run; was.label = squash(was.raw); was.end += run.length; }   // one link in several styles
        else cur.urls.push({ url: String(link), label: squash(run), raw: run, end: cur.t.length + run.length });
      }
      cur.t += e.textRun.content || '';
    });
    var lines = [];
    out.forEach(function (p) {
      p.t.split(/[\u000b\n]+/).forEach(function (t) {
        // Arrows drawn with dashes point at a picture of a QR code: noise in text.
        t = squash(t.replace(/[-\u2013\u2014=_]{3,}\s*>*|[-\u2013\u2014=]+>+/g, ' ')); if (!t && !p.urls.length) return;
        pieces(t).forEach(function (x) { lines.push({ t: x, b: p.b, urls: p.urls.map(function (u) { return { url: u.url, label: u.label }; }) }); p.urls = []; });
      });
    });
    return lines;
  }
  /** A transform inside a group's: what is in a group is placed from the group. */
  function within(P, t) {
    if (!P) return t || {}; t = t || { scaleX: 1, scaleY: 1 };
    function n(o, k) { return o[k] || 0; }
    return { scaleX: n(P, 'scaleX') * n(t, 'scaleX') + n(P, 'shearX') * n(t, 'shearY'), shearX: n(P, 'scaleX') * n(t, 'shearX') + n(P, 'shearX') * n(t, 'scaleY'), translateX: n(P, 'scaleX') * n(t, 'translateX') + n(P, 'shearX') * n(t, 'translateY') + n(P, 'translateX'),
      shearY: n(P, 'shearY') * n(t, 'scaleX') + n(P, 'scaleY') * n(t, 'shearY'), scaleY: n(P, 'shearY') * n(t, 'shearX') + n(P, 'scaleY') * n(t, 'scaleY'), translateY: n(P, 'shearY') * n(t, 'translateX') + n(P, 'scaleY') * n(t, 'translateY') + n(P, 'translateY') };
  }
  /** The middle of an element on the slide, both from 0 to 1. Null when the deck does not say. */
  function middle(e, page, group) {
    var t = within(group, e.transform), s = e.size, W = page && page.width && page.width.magnitude, H = page && page.height && page.height.magnitude;
    if (!s || !s.width || !s.height || !W || !H) return null;
    var w = s.width.magnitude, h = s.height.magnitude, sx = t.scaleX || 0, sy = t.scaleY || 0;
    return { x: ((t.translateX || 0) + (sx * w + (t.shearX || 0) * h) / 2) / W, y: ((t.translateY || 0) + (sy * h + (t.shearY || 0) * w) / 2) / H };
  }

  /** Every slide as written, closed ones too: only for readDeck, which must not pass them on. */
  function rawSlides(deck) {
    var out = [];
    M.list(deck && deck.slides).forEach(function (s, i) {
      if (s.slideProperties && s.slideProperties.isSkipped) return;
      var x = { n: i + 1, page: s.objectId || '', heading: '', sub: '', titled: false, divider: false, lines: [], pic: false, boxes: [] }, titles = [], other = [], art = [];
      (function walk(els, group) {
        M.list(els).forEach(function (e) {
          if (e.elementGroup) return walk(e.elementGroup.children, e.transform || group ? within(group, e.transform || { scaleX: 1, scaleY: 1 }) : null);
          if (e.wordArt) { var w = squash(e.wordArt.renderedText); if (w) art.push({ lines: [{ t: w, b: false, urls: [] }], text: w, big: true }); return; }
          if (e.image) { x.pic = true; return; }
          if (e.table) {
            M.list(e.table.tableRows).forEach(function (r) {
              var cells = M.list(r.tableCells).map(function (c) { return paragraphs(c.text); }).filter(function (c) { return c.length; });
              // A row of a list is one line: the date in one cell, what happens and where in the next.
              var all = [].concat.apply([], cells), row = all.map(function (l) { return l.t; }).join(', ');
              if (cells.length > 1 && cells[0].length === 1 && cells.every(function (c) { return c.length <= 3; }) && row.length <= 300) cells = [[{ t: row, b: false, urls: [].concat.apply([], all.map(function (l) { return l.urls; })) }]];
              cells.forEach(function (c) { other.push({ lines: c, at: null, loose: false }); });
            });
            return;
          }
          if (!e.shape) return;
          var type = (e.shape.placeholder || {}).type || '', lines = paragraphs(e.shape.text); if (!lines.length) return;
          var title = type === 'TITLE' || type === 'CENTERED_TITLE';
          if (title) titles.push({ lines: lines, text: lines.map(function (l) { return l.t; }).join(' '), big: type === 'CENTERED_TITLE' });
          else if (type === 'SUBTITLE') { x.sub += ' ' + lines.map(function (l) { return l.t; }).join(' '); other.push({ lines: lines, at: null, loose: false }); }
          else other.push({ lines: lines, at: middle(e, deck.pageSize, group), loose: type !== 'BODY' });
        });
      })(s.pageElements, null);
      if (!titles.length) titles = art; else art.forEach(function (t) { other.push({ lines: t.lines, at: null, loose: false }); });
      // Two titles on one slide: the heading is the one that is a chair's; the other is what the slide says.
      var head = titles.filter(function (t) { return keyOf(t.text); })[0] || titles[0];
      titles.forEach(function (t) { if (t !== head) x.lines = x.lines.concat(t.lines); });
      other.forEach(function (o) {
        x.lines = x.lines.concat(o.lines);
        var t = o.lines.map(function (l) { return l.t; }).join(' ');
        if (o.loose && o.at && t.length <= 60) x.boxes.push({ t: t, x: Math.round(o.at.x * 1000) / 1000, y: Math.round(o.at.y * 1000) / 1000 });
      });
      if (head) { x.heading = squash(head.text); x.divider = head.big; x.titled = true; }
      else if (x.lines.length && x.lines[0].t.length <= 40) x.heading = x.lines.shift().t;
      out.push(x);
    });
    return out;
  }

  function closedLine(t) { t = plain(t).replace(FINE, ' '); return CLOSED_TEXT.test(t) || LEAVE.test(t) || (CEREMONY.test(t) && !hasDay(t) && !/\b(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i.test(t)); }
  /** "Regent: Ann, Ben Smith": an office and people. Not "Scribe: takes the minutes and keeps the records". */
  function people(t) {
    var who = NAMES.test(t) ? bare(t.replace(/^[^:,\u2013-]*[:,\u2013-]/, '')).split(/\s*(?:[,\/&+;]|\band\b)\s*/) : [];
    return who.some(function (x) { return /^[A-Z]/.test(x); }) && who.every(function (x) { return x.split(' ').length <= 3; });
  }
  function closedText(s) {
    var text = s.lines.map(function (l) { return l.t; }), all = [s.heading].concat(text);
    if (/^(?:the )?(?:pinning|initiation) ceremony$/i.test(bare(s.heading)) && text.some(hasDay)) all = text;   // the day is under it: an event
    if (text.some(people) && /\b(?:nomi[nm]|noms\b|elections?\b|ballots?\b|running\b|run-?offs?\b|speeches\b|vot(?:e|ing) (?:for|on)\b)/i.test(all.join(' '))) return true;
    return all.some(closedLine) || (VOTE.test(all.join(' ')) && all.some(function (t) { t = plain(t).replace(FINE, ' '); return CODE.test(t) || CODE_CAPS.test(t); }));
  }
  /**
   * What a slide closes: 'part' (everything up to a divider that is known), 'chair' (what follows, up to the next chair), 'self' (only
   * this slide) or '' (nothing). When in doubt more is closed: the Scribe is told which slides, and can type what is missing.
   */
  function closes(s, dated) {
    var h = s.heading, sub = squash(s.sub), kind = closedHead(h) || ((sub.length <= 40 || REVIEW.test(sub)) && !hasDay(sub) && !SOON.test(sub) ? closedHead(sub) : ''), text = s.lines.map(function (l) { return l.t; });
    if (text.some(function (t) { return t.length <= 120 && LEAVE.test(t); }) || LEAVE.test(h)) return 'part';
    if (kind && !s.divider && SOON.test(h)) return 'self';
    if (kind === 'ritual' && !s.divider && (/\b(?:equipment|supplies|robes?)\b/i.test(h) || (/\b(?:practice|rehearsal)\b/i.test(h) && (dated || text.some(function (t) { return hasDay(t) || SOON.test(t); }))))) return 'self';
    // "Marshal", and "Ritual review" is all it says. Without a title box any short line may be the heading.
    if (text.length === 1 && text[0].length <= 40 && !hasDay(unnumbered(text[0])) && !SOON.test(text[0]) && REVIEW.test(unnumbered(text[0]))) kind = 'ritual';
    if (!kind && s.titled === false) text.forEach(function (t) { if (t.length <= 40 && !hasDay(t) && !SOON.test(t) && bare(t).split(' ').length <= 4 && kind !== 'ritual') kind = closedHead(t) || kind; });
    // Nominations or elections with no day, form or link are happening now. With the names on the slide only it is closed, else the offices that follow have them.
    var listed = text.some(function (t) { return NAMES.test(t); }) || text.filter(function (t) { return ALONE.test(t); }).length > 1, now = !listed && !(s.pic && !s.divider) && !text.some(function (t) { return SOON.test(t); }) && !s.lines.some(function (l) { return hasDay(l.t) || l.urls.length || /\b(?:forms?|open|clos\w+|due|submit)\b/i.test(l.t); });
    var e = dated ? '' : unnumbered(bare(h).replace(/\s*(?:(?:spring|fall) )?20\d\d$/i, ''));
    if (!kind && /\belections?$/i.test(e)) return listed ? 'self' : now && (s.divider || /^elections?$/i.test(e)) ? 'part' : '';
    if (kind !== 'other') return kind ? 'part' : '';
    if (/\bnomi[nm]/i.test(h) && /\bof the week\b|\bcotw\b|\bbotw\b|\bawards?\b|\bhomecoming\b/i.test(h)) return 'self';
    if (/\bnomi[nm]/i.test(h) && !text.length && s.pic && !s.divider) return 'chair';
    if (s.b && !text.length) return 'self';   // a bullet that ends a report
    if (dated) return 'self';   // an event with its day in the title
    if (/\b(?:init|pinning)/i.test(h) && (text.some(hasDay) || (!text.length && s.pic))) return '';   // so is one with the day, or a flyer, under it; closedText still reads it
    if (/\b(?:shame|codes?|pins?|owes|dues)\b/i.test(h)) return 'chair';
    if (/\bnomi[nm]|^noms?$/i.test(h) && text.length) return listed ? 'self' : now ? 'part' : 'chair';
    return s.divider || !text.length ? 'part' : 'chair';
  }
  /** Marks what is closed: s.closed is '' (open), 'head' (its heading, or the part of the deck it is in) or 'text' (its own words). */
  function markClosed(slides) {
    var part = '', names = {}, paged = pageNumbers(slides.map(function (s) { return s.heading; }));
    slides.forEach(function (s) {
      var n = norm(s.heading), key = keyOf(s.heading), dates = DATES.test(n), kind = closes(s, hasDay(s.heading) && !paged(s.heading) && !/\(\s*\d\s*\/\s*\d\s*\)\s*$/.test(s.heading));   // "Nominations (1/2)" is a page number
      if (kind === 'part') part = 'part';
      else if (kind === 'chair') part = part || 'chair';
      else if (!kind && (opens(s) || (part === 'chair' && key))) part = '';
      var inside = part;
      if (part && !kind && dates) {   // a calendar in between stays, with only its lines that have a date; the part goes on after it
        var kept = s.lines.filter(function (l) { return hasDay(l.t); });
        if (kept.length || !s.lines.length) {
          s.cut = kept.length < s.lines.length; s.lines = kept; inside = '';
          s.boxes = M.list(s.boxes).filter(function (b) { return hasDay(b.t); });   // a box can name a QR code
        }
      }
      s.closed = kind || inside ? 'head' : closedText(s) ? 'text' : '';
      if (s.closed && !key && !dates && s.heading && !opens(s)) names[n || s.heading] = true;
    });
    slides.forEach(function (s) { if (!s.closed && s.heading && !keyOf(s.heading) && has(names, norm(s.heading) || s.heading)) s.closed = 'head'; });
    return slides;
  }
  /**
   * The slides that may leave the script: { title, day, slides, leftOut }. leftOut: what is closed, by its number and, only when
   * that is a chair's or a calendar's, its heading; from pasted text (no numbers) under: the chair it came after.
   */
  function open(title, all) {
    var out = { title: squash(title), day: '', slides: [], leftOut: [] };
    markClosed(all).forEach(function (s, i) {
      var n = norm(s.heading);
      if (s.closed) { if (!SKIP.test(n)) { var x = { n: s.n, heading: keyOf(s.heading) || DATES.test(n) ? s.heading : '' }; if (s.under) x.under = s.under; out.leftOut.push(x); } return; }
      if (s.cut) out.leftOut.push({ n: s.n, heading: s.heading });
      if (i === 0) { var d = coverDay(s.heading + ' ' + s.lines.map(function (l) { return l.t; }).join(' ')) || coverDay(title); if (d) { out.day = d; if (/^chapter\b/i.test(s.heading)) return; } }
      out.slides.push({ n: s.n, page: s.page, heading: s.heading, divider: s.divider, lines: s.lines, pic: s.pic, boxes: s.boxes });
    });
    return out;
  }
  function readDeck(deck) { return open(deck && deck.title, rawSlides(deck)); }
  function coverDay(t) {
    var m = /(\d{1,2})\/(\d{1,2})\/(20\d\d)/.exec(t || ''); if (!m) return '';
    var d = m[3] + '-' + two(m[1]) + '-' + two(m[2]); return M.isDay(d) ? d : '';
  }
  function two(n) { return ('0' + n).slice(-2); }

  var DIVIDER = /^(?:(?:chair|exec) reports?|new business|old business|chair|exec)$/i;
  /** Pasted text: a line that is a chair's heading, a known divider or a closed heading starts a new slide. It has no slide numbers (n is 0). */
  function fromText(text) {
    var all = [], rows = [], BULLET = /^\s*(?:[-*\u2022\u25CF\u25CB\u25AA\u25A0\uF0B7])\s+/;
    M.str(text).replace(/\r/g, '').split(/[\n\u000b\f]/).forEach(function (line) {
      var t = squash(line.replace(BULLET, '').replace(/[-\u2013\u2014=_]{3,}\s*>*/g, ' '));
      if (t) pieces(t).forEach(function (x) { rows.push({ t: x, b: BULLET.test(line), urls: [] }); });
    });
    // The big headings of the deck stand on two lines: "CHAIR" and "REPORTS", "VICE" and "REGENT", "VOTING" and "CODE".
    for (var i = 0; i + 1 < rows.length; i++) {
      var a = rows[i], c = rows[i + 1], both = a.t + ' ' + c.t;
      if (a.b || c.b || a.t.length > 24 || c.t.length > 24 || !/^[a-z .&'-]+$/i.test(a.t)) continue;
      if (DIVIDER.test(both) || (keyOf(both) && (!keyOf(a.t) || /^(?:chairs?|reports?|updates?|committee|directors?)$/i.test(c.t))) || (SKIP.test(norm(both)) && !SKIP.test(norm(a.t))) || (closedHead(both) && !closedHead(a.t) && !closedHead(c.t))) { a.t = both; rows.splice(i + 1, 1); }
    }
    function start(t, divider, under) { return { n: 0, page: '', heading: t, divider: divider, lines: [], pic: false, boxes: [], under: under || '' }; }
    var cur = start('', false), chair = '', paged = pageNumbers(rows.map(function (r) { return r.t; }));
    function push() { if (cur.heading || cur.lines.length) all.push(cur); }
    rows.forEach(function (r) {
      var t = r.t, n = norm(t), kind = closedHead(t), fact = (cur.heading || cur.lines.length) && ((hasDay(t) && !paged(t)) || /\$\s*\d/.test(t)), many = /^(?:\S )+\S$/.test(bare(t)) ? 1 : bare(t).split(' ').length;
      // A closed heading: short, no date and no amount. A sentence about ritual closes its own chair's report instead (closedText).
      if (!kind && !fact && !r.b && /^elections?$/i.test(bare(t))) kind = 'other';
      if (kind === 'other' && !/\bas follows\b/i.test(t) && /\b(?:open|opens|closes?|due|is|are|will|starts?|forms?|shirts?)\b/i.test(t)) kind = '';
      if (LEAVE.test(t) || (t.length <= 80 && REVIEW.test(bare(t)))) { push(); cur = start(t, false, chair); return; }
      if (kind && !fact && t.length <= 80 && (many <= 5 || /^nomi/i.test(bare(t))) && (!r.b || kind === 'ritual' || many <= 3)) {
        push(); cur = start(t, false, chair); cur.b = r.b && kind === 'other'; return;
      }
      var winner = !cur.lines.length && /^(?:cotw|botw)$/.test(keyOf(cur.heading)) && keyOf(t) && !/^(?:cotw|botw)$/.test(keyOf(t));   // the chair of the week is a chair's name: not a new heading
      if (!r.b && t.length <= 40 && !/[.!?:]$/.test(t) && !winner && (DIVIDER.test(t) || (!fact && (keyOf(t) || (SKIP.test(n) && (n !== 'chapter' || !cur.heading)) || DATES.test(n))))) {
        push(); cur = start(t, DIVIDER.test(t)); chair = keyOf(t) ? LABEL[keyOf(t)] : '';
      } else cur.lines.push(r);
    });
    push();
    return open('', all);
  }

  // ── Dates ──

  var MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  var WEEKDAY = '(?:\\b(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\\b\\.?,?\\s*)?';
  var BY_NAME = new RegExp(WEEKDAY + '\\b' + MONTH + '\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d\\d)\\b)?', 'i');
  var BY_NUMBER = new RegExp(WEEKDAY + '(^|[^\\d/$.])(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?(?![\\d/%])', 'i');
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  /** The first date in a line: { day, from, to, range }, or null. Without a year it is the one closest to the meeting. */
  function findDay(t, meeting) {
    var a = BY_NAME.exec(t), b = BY_NUMBER.exec(t), m = a && b ? (a.index <= b.index ? a : b) : a || b, mo, d, y, from, to;
    if (!m) return null;
    if (m === a) { mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1; d = +m[2]; y = m[3]; from = m.index; if (m[1] === 'may') return null; }   // "you may 2..." is not May 2
    else { mo = +m[2]; d = +m[3]; y = m[4]; from = m.index + (m[0].indexOf(m[1]) === 0 ? m[1].length : 0); }
    to = m.index + m[0].length;
    if (/^\s*(?:demerits?|points?|pts|hours?|majority|(?:brothers|members|people|pledges|actives) (?:signed|have|are|were|came|voted|paid|did|done|need)|(?:spots?|slots?|seats?|shirts?|tickets?|tables?) (?:left|sold|ordered|filled|taken)|done|sold|filled|of)\b/i.test(t.slice(to))) return null;
    // "1/2 will go to charity" and "3 1/2 hours" are fractions; "Sat 1/2", "due 1/2" and "1/2: Bowling" are dates.
    var lead = t.slice(0, m.index + m[0].search(/\d/));   // up to the month, its weekday included
    if (m === b && !y && /^(?:1\/2|1\/3|2\/3|1\/4|3\/4)$/.test(mo + '/' + d)) {
      var rest = t.slice(to), named = /(?:day|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat|due|by|on|until|till|@|\()\.?,?\s*$/i.test(lead), weekday = /(?:day|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\.?,?\s*$/i.test(lead);
      if (/\d\s$/.test(lead) || (/^\s*votes?\b/i.test(rest) && !weekday) || (!named && !/^\s*(?:$|[:,|)@\u2013\u2014-]|(?:at |from )?\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m\b|[-\u2013]))/i.test(rest))) return null;
    }
    var base = +String(meeting).slice(0, 4), years = y ? [y.length === 2 ? 2000 + +y : +y] : [base - 1, base, base + 1], best = null;
    years.forEach(function (yr) { var day = yr + '-' + two(mo) + '-' + two(d); if (M.isDay(day) && (!best || Math.abs(C.daysBetween(meeting, day)) < Math.abs(C.daysBetween(meeting, best)))) best = day; });
    if (!best) return null;
    var after = t.slice(to), range = /^\s*(?:-|\u2013|\u2014|to\b|&|and\b|through\b|thru\b)\s*(?:[a-z]+\.?\s+)?\d{1,2}(?:\/\d{1,2})?(?:st|nd|rd|th)?\b(?!\s*(?::|[ap]\.?m\b|\d))/i.test(after);
    return { day: best, from: from, to: to, range: range };
  }
  /** What is left of a line once its date is out. '' when that says nothing by itself. */
  function without(t, d) {
    var head = t.slice(0, d.from);
    if (d.range || /\b(?:until|till|through|thru|before|after|from|since)\s*$/i.test(head)) return t;   // the date is part of what it says
    var s = squash(head.replace(/\b(?:by|on)\s*$/i, '') + ' ' + t.slice(d.to)).replace(/\(\s*[-,:|@]?\s*\)/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+([,:;.)])/g, '$1').replace(/([:,|])\s*[:,|]+/g, '$1').replace(/\(\s*[,:|]\s*/g, '(').replace(/(\s[-\u2013])(?:\s*[-\u2013])+(?=\s|$)/g, '$1');
    return squash(s.replace(/^[\s:,;|@\u2013\u2014-]+/, '').replace(/[\s:,;|@(\u2013\u2014-]+$/, ''));
  }
  function thin(s) { return !/[a-z]{3}/i.test(s.replace(/\b(?:a\.?m\.?|p\.?m\.?|noon|midnight|due|by|at|on|from|until|till|starts?|ends?|when|date|time|day|the|to|and|this|next|week|tonight|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(?:day)?\b/gi, '')); }

  /** The words that tell two lines of one day apart: times and numbers count ("Shift 1" is not "Shift 2"). */
  function words(s) {
    return s.toLowerCase().replace(/(\d{1,2})(?::00)?\s*([ap])\.?m\b\.?/g, '$1$2m').replace(/[^a-z0-9:]+/g, ' ').split(' ')
      .filter(function (w) { return w && !/^(?:from|with|will|this|that|your|at|the|in|on|to|for|and|of|is|be|we|our|you|by)$/.test(w); });
  }
  /** Adds a date line unless the same day already says it; the fuller of the two stays. Returns the one that is in the list. */
  function addDate(dates, x) {
    var w = words(x.text);
    for (var i = 0; i < dates.length; i++) {
      if (dates[i].day !== x.day) continue;
      var o = words(dates[i].text), inIt = function (a, b) { return a.length > 0 && a.every(function (q) { return b.indexOf(q) !== -1; }); };
      if (dates[i].text === x.text || inIt(w, o)) return dates[i];
      if (inIt(o, w)) { dates[i] = x; return x; }
    }
    dates.push(x); return x;
  }

  // ── Addresses ──

  var URL = /\bhttps?:\/\/[^\s"'<>]+|\b(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|org|edu|gov|net|io|gle|ly|me|app|co)(?:\/[^\s"'<>]*)?(?![\w@])/gi;
  function address(u) {
    u = M.str(u).replace(/[.,;:!?)]+$/, ''); if (!u || /^(?:mailto|tel|#|javascript|data):?/i.test(u) || u.charAt(0) === '#') return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return M.safeUrl(u);
  }
  function own(u) { return /^https?:\/\/(?:www\.)?thetatauzd\.org\/?(?:portal\/?(?:(?:voting|standards|regent)\b.*)?)?$/i.test(u); }   // the portal itself is not a form, and a voting address can hold the code
  function addLink(links, x) {
    if (!x.url || own(x.url)) return false;
    var k = x.url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '');
    if (links.some(function (l) { return l.url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '') === k; })) return false;
    links.push({ label: squash(x.label).slice(0, 160), url: x.url, due: x.due || '' }); return true;
  }
  var NO_NAME = /^(?:(?:click|tap|press|use|see|go|scan)\s+)?(?:on\s+)?(?:(?:here|this|link|form|url|website|sign ?-?up|qr code)|(?:this|the) (?:link|form|url)|see|use|tap|the|and)$/i;
  /** A line without its addresses, and without the "sign up at" that pointed to them. */
  function noUrl(t) {
    var s = squash(t.replace(URL, function (u, at) { return t.charAt(at - 1) === '@' ? u : ' '; })); if (s === squash(t)) return t;
    return s.replace(/(?:[\s,;:|(\u2013\u2014-]|\b(?:at|here|via|using|link)\b)+$/i, '').replace(/^[\s:,;|@)\u2013\u2014-]+/, '');
  }
  /** The addresses of a line: { url, label }. An email address is not one. above: a name the lines before gave it. */
  function addresses(l, heading, above) {
    var found = [], t = l.t.replace(/[\w.+-]+@[\w.-]+/g, ' '), rest = noUrl(t).replace(/[\s:,;|@(\u2013\u2014-]+$/, '').replace(/^[\s:,;|@)\u2013\u2014-]+/, ''), said = rest.replace(/[\s,:-]*\b(?:(?:click|tap|press) )?(?:here|this link|link)$/i, '');
    function name(run) {
      if (run && !new RegExp(URL.source, 'i').test(run) && run.length > 2 && !NO_NAME.test(run)) return run;
      return said.length > 2 && said.length <= 60 && !NO_NAME.test(said) ? said : above || (heading ? heading + ' link' : 'Link');
    }
    M.list(l.urls).forEach(function (u) { var a = address(u.url); if (a) found.push({ url: a, label: name(u.label) }); });
    (t.match(URL) || []).forEach(function (u) { var a = address(u); if (a && !found.some(function (f) { return f.url.indexOf(a.replace(/^https?:\/\//, '')) !== -1; })) found.push({ url: a, label: name('') }); });
    return { found: found, rest: rest };
  }

  // ── Sorting ──

  // "Upcoming events:" names nothing; "Mixer with KD:" does.
  var GENERIC = /^(?:(?:this|next|the coming) (?:week|month|semester)|when|where|what|soon|upcoming|coming up|info|details)$|^(?:(?:the|our|all|this|next|coming|upcoming|important|remaining|other|more|new|useful|weekly|monthly|week'?s|month'?s) )*(?:events|dates|schedule|calendar|reminders?|deadlines?|opportunities|links|forms|notes|updates|announcements|line ?-?up|sign ?-?ups)$/i;
  /** Is what is left of a dated line only a time, a place or "opens"? Then it needs the name of the thing. */
  function needsName(s) { return thin(s) || /^(?:\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m\b|[-\u2013])|(?:at|in|from|by|opens?|close[sd]?|starts?|ends?|begins?|due|deadline|where|doors?|tickets?|noon|midnight)\b|@)/i.test(s); }
  /** Only when and where: "at 7pm", "8 PM at The Loft", "Opens". "6 PM Chapter" says what it is. */
  function onlyWhen(s) { return thin(s.replace(/(?:^|[\s,])(?:at|@|in|vs\.?|with)\s.*$/i, ' ').replace(/\b(?:opens?|close[sd]?|begins?|deadline|doors?|tickets?)\b/gi, '')); }
  var DETAIL = /^(?:where|time|place|location|cost|price|who|attire|dress(?: code)?|theme)\s*:/i;   // "Where: The Loft" is no name
  var DEADLINE = /\b(?:due|deadline|rsvp|clos\w+|deposit|by|until|till|orders?|sign ?-?ups?)\b/i;
  var WHEN_WHERE = /^(?:when|where|time|place|location)\s*:\s*\S|^(?:at\b|@|from\b)?\s*\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m\b|[-\u2013]\s*\d{1,2}(?::\d\d)?\s*[ap]\.?m\b)/i;
  function named(name, rest) { return squash(name + (rest ? (/^(?:\d|at\b|@|in\b|from\b|noon|midnight)/i.test(rest) ? ', ' : ': ') + rest : '')); }

  /**
   * The lines of one slide into minutes m. Returns what stays as text. label: whose slide it is, for a line that is only a date;
   * topic: label is the slide's own heading, not a chair. list: a calendar, so a day that is over goes with what stands under it. A date or an address often stands under the line that says what it is.
   */
  function take(m, lines, label, meeting, topic, list) {
    var rows = lines.map(function (l) {
      var t = noUrl(l.t), d = findDay(t, meeting);
      return { t: l.t, b: l.b, l: l, text: t, d: d && d.day > meeting && C.daysBetween(meeting, d.day) <= 240 ? d : null, dated: !!d, link: addresses(l, label).found.length > 0, head: /:\s*$/.test(l.t) && l.t.length <= 60, gone: false };
    });
    /** The row that names row i: the "Mixer with KD:" it is under, or the short plain line right above it. */
    function nameOf(i) {
      var k = i - 1, r; while (k > 0 && DETAIL.test(rows[k].t)) k--; r = rows[k];
     
      if (r && !r.head && !r.dated && !r.link && (r.b === rows[i].b || !r.b) && r.t.length <= 60 && /[a-z]{3}/i.test(r.t) && !/[.!?]$/.test(r.t) && !GENERIC.test(bare(r.t))) return r;
      while (k >= 0 && !rows[k].head) { if (rows[i].b && !rows[k].b) return null; k--; }
      r = rows[k]; return r && !GENERIC.test(bare(r.t)) && norm(r.t) !== norm(label) && (rows[i].b || k === i - 1 || rows.slice(k + 1, i).every(function (x) { return x.dated || x.link; })) ? r : null;
    }
    // A list of days: "Sat 1/30", what happens then, "Sun 1/31", what happens then. What stands above a day is the day before's,
    // unless each day stands under a name of its own.
    function bareDay(r) { var x = r && r.dated ? findDay(r.text, meeting) : null, left = x && !x.range ? without(r.text, x) : 'none'; return !/\d/.test(left) && !/\bdue\b/i.test(left) && thin(left); }
    /** A line that is only when or where goes onto the entry above it. */
    function join(row, entry) {
      var also = row.text.replace(/^(?:when|where|time|place|location)\s*:\s*/i, '');
      row.entry = entry; row.gone = true;
      if (entry.text.toLowerCase().indexOf(also.toLowerCase()) === -1) entry.text = squash(entry.text + ', ' + also).slice(0, 300);
    }
    var days = rows.filter(bareDay), first = days.length > 1 ? nameOf(rows.indexOf(days[0])) : null, now = null;
    function above1(r) { return rows[rows.indexOf(r) - 1]; }
    var top = days.length > 1 ? above1(days[0]) : null, unsure = !!top && !first && top.b === days[0].b && !top.dated && !top.head && !GENERIC.test(bare(top.t));   // "Mixer with KD!" may be its name or not: then nothing is guessed
    var perDay = days.length > 1 && !unsure && (!first || first.head) && !days.slice(1).some(function (r) { var x = above1(r); return x.head || (r.b && !x.b); }) && days.every(function (r) { var x = rows[rows.indexOf(r) + 1]; return x && !x.dated && !x.head; });
    rows.forEach(function (row, i) {
      if (now && i > now.i + 1 && !row.b && /[.?!]$|\$\s*\d/.test(row.t)) now = null;   // a closing remark
      if (perDay && (row.dated || row.head || (now && !row.b && rows[now.i + 1].b))) now = (row.d || list) && row.dated && bareDay(row) ? { day: row.d ? row.d.day : '', i: i } : null;
      if (now && (now.i === i || !now.day)) { row.gone = true; return; }
      if (list && row.dated && !row.d && over(row.t, meeting)) { row.gone = true; return; }
      var by = (perDay || (unsure && days.indexOf(row) !== -1)) && row.dated ? null : nameOf(i), above = by ? bare(by.t) : '', a = addresses(row.l, label, above), d = row.d, used = false;
      a.found.forEach(function (f) { addLink(m.links, { url: f.url, label: f.label, due: d && /\b(?:due|deadline|close[sd]?|by)\b/i.test(row.t) ? d.day : '' }); if (above && f.label === above) used = true; });
      if (a.found.length && !/[a-z]{3}/i.test(a.rest)) row.gone = true;
      else if (now && rows[i - 1].entry && WHEN_WHERE.test(row.text) && onlyWhen(row.text)) join(row, rows[i - 1].entry);   // its "8 PM"
      else if (now) { row.entry = addDate(m.dates, { day: now.day, text: row.text.slice(0, 300) }); row.gone = row.text.length <= 300; }
      else if (d) {
        var rest = without(row.text, d); if (thin(rest)) rest = rest.replace(/^(?:when|date|time|day)\b[\s:\u2013-]*/i, '');
        var form = rows[i - 1] && rows[i - 1].link && /^\W*(?:due|deadline|closes?|by)\b/i.test(row.text) && onlyWhen(rest) && m.links.filter(function (l) { return addresses(rows[i - 1].l, label).found.some(function (f) { return f.url === l.url; }); })[0];   // its own form, not whichever came last
        if (form && (!form.due || form.due === d.day) && !a.found.length) { form.due = d.day; rest = named(form.label, rest || 'due'); }   // "Due 2/5" under its form
        else if (above && (by.head || d.from === 0 ? needsName(rest) : onlyWhen(rest))) { rest = named(above, rest); used = true; }
        else if (topic ? needsName(rest) : thin(rest)) rest = topic ? named(label, rest) : squash(label + (rest ? ', ' + rest : ''));
        if (!rest) return;   // a bare date on a slide with no heading says nothing
        row.entry = addDate(m.dates, { day: d.day, text: rest.slice(0, 300) }); row.gone = rest.length <= 300;
      } else if (i && rows[i - 1].entry && !DEADLINE.test(rows[i - 1].entry.text + ' ' + (rows[i - 1].dated ? rows[i - 1].text : '')) && !a.found.length && !row.head && WHEN_WHERE.test(row.text) && row.text.length <= 80 && (/^(?:[a-z]+\s*:|at\b|@)/i.test(row.text) || onlyWhen(row.text))) {   // "7 PM" and "Where: Room 300" under it
        join(row, rows[i - 1].entry);
      } else if (a.found.length === 1 && a.rest.toLowerCase() === a.found[0].label.toLowerCase()) {   // its name and address are under Forms and links
        if (m.links.some(function (l) { return l.label.toLowerCase() === a.rest.toLowerCase(); })) row.gone = true; else row.t = a.rest;
      }
      if (used) by.used = true;
      // The line that only named it goes, unless more is said about it below.
      if (used && !by.head && row.gone) { var x = rows[i + 1], y = rows[i + 2]; if (!x || x.head || (!x.dated && !x.link && y && (y.dated || y.link))) by.gone = true; }
    });
    // "This week:" with nothing left under it goes too, but not a name that is nowhere else now.
    rows.forEach(function (r, i) {
      if (!r.head || r.gone || !(r.used || GENERIC.test(bare(r.t)))) return;
      var under = 0, left = 0, b = false;   // its lines: up to the next such line, or where the bullets end
      for (var j = i + 1; j < rows.length && !rows[j].head && (rows[j].b || !b); j++) { b = rows[j].b; under++; if (!rows[j].gone) left++; }
      if (under && !left) r.gone = true;
    });
    return rows.filter(function (r) { return !r.gone; }).map(function (r) { return (r.b ? '- ' : '') + r.t.replace(/^[-\u2013]\s*(?=\D)/, r.b ? '' : '- '); });
  }
  function append(sections, key, lines) {
    var had = sections[key] ? sections[key].split('\n') : [];
    // A slide shown twice, or built up line by line, counts once. "7 PM" under two events stays twice.
    var at = had.indexOf(lines[0]), n = 0; while (at !== -1 && n < lines.length && had[at + n] === lines[n]) n++;
    had = had.concat(n && (n === lines.length || at + n === had.length) ? lines.slice(n) : lines);
    if (had.length) sections[key] = had.join('\n');
  }

  /** Is a line about something that has ended? "1/18 to 2/1" has not when the meeting is in between. */
  function over(t, meeting) {
    var d = findDay(t, meeting); if (!d || d.day > meeting) return false;
    var after = t.slice(d.to), e = findDay(after.replace(/^\s*[-\u2013\u2014]\s*/, ' '), meeting), day = /^\s*[-\u2013\u2014]\s*(\d{1,2})\b(?!\s*(?:[:\/]|[ap]\.?m))/i.exec(after);
    return !((e && e.day >= meeting) || (day && d.day.slice(0, 8) + two(day[1]) >= meeting));
  }

  /**
   * deck (readDeck or fromText) to { dates, links, business, sections, topics, look, leftOut, day }.
   *   topics  slides with a heading it does not know: { n, page, heading, under, lines }, for addTopic
   *   look    slides that are only a picture: { n, page, heading }
   */
  function sort(deck, meeting) {
    var m = { dates: [], links: [], business: [], sections: {}, topics: [], look: [], leftOut: deck.leftOut || [], day: deck.day || '' }, last = '', business = false, exec = false;
    if (!M.isDay(meeting)) meeting = deck.day || C.ymd(new Date());
    var paged = pageNumbers(M.list(deck.slides).map(function (s) { return s.heading; }));
    /** "Tailgate 2/6" as a title is a date too. */
    function headDay(s) { var d = paged(s.heading) ? null : findDay(s.heading, meeting); return !!d && d.day > meeting && C.daysBetween(meeting, d.day) <= 240; }
    M.list(deck.slides).forEach(function (s) {
      var n = norm(s.heading), key = keyOf(s.heading), lines = M.list(s.lines), full = squash(s.heading).toLowerCase();
      if (business && !s.heading && !lines.length && s.pic) business = false;   // a picture may be the next part's divider: what follows is no vote
      if (/^new business/.test(full)) { business = true; last = ''; }
      else if (s.divider || key) business = false;
      if (/^(?:closing remarks|(?:any )?questions?|thank you|constitutional corner)$/.test(n)) business = false;
      if (/^exec\b/.test(full) && s.divider) { exec = true; last = ''; }
      if (/^chair\b(?! of)/.test(full) && s.divider) { exec = false; last = ''; }
      if (key) { last = key; if (EXEC[key]) exec = true; }
      if (business && !key && (lines.length || !/^new business/.test(full)) && s.heading) {
        var text = lines.map(function (l) { return l.t; }), what = /^new business/.test(full) ? text.shift() : s.heading;
        lines.forEach(function (l) { addresses(l, s.heading).found.forEach(function (f) { addLink(m.links, f); }); });
        m.business.push({ what: squash(what).slice(0, 600), result: 'discussed', note: text.join('\n').slice(0, 1000) });
        if (text.join('\n').length > 1000) m.topics.push({ n: s.n, page: s.page, heading: s.heading, under: 'other', lines: lines });   // too long for a note: offered whole
        return;
      }
      if (key !== 'cotw' && key !== 'botw' && headDay(s)) lines = [{ t: s.heading, b: false, urls: [] }].concat(lines);
      if (!lines.length) { if (s.pic && !skips(s) && !(key === 'cotw' || key === 'botw')) m.look.push({ n: s.n, page: s.page, heading: s.heading }); return; }
      if (skips(s) && !headDay(s)) return;
      var said = key && /\(([^)]*\b[a-z]{3,}[^)]*)\)\s*$/.exec(s.heading);   // "Social (Halloween party)", not a chair's name
      if (said && !/^(?:cont|part|slide|page)\b/i.test(said[1])) lines = [{ t: said[1], b: false, urls: [] }].concat(lines);
      if (key) return append(m.sections, key, take(m, lines, LABEL[key], meeting));
      if (DATES.test(n)) return append(m.sections, 'other', take(m, lines, s.heading, meeting, false, true));
      var under = last && (exec || n.indexOf(norm(LABEL[last])) === 0) ? last : exec ? 'other' : 'special';
      m.topics.push({ n: s.n, page: s.page, heading: s.heading, under: under, lines: lines });
    });
    return m;
  }
  /** A ticked topic into minutes m (dates, links, sections): its heading becomes a line of its own above its text. */
  function addTopic(m, topic, meeting) {
    var t = { dates: [], links: [] }, left = take(t, topic.lines, topic.heading, meeting, true), d = findDay(topic.heading, meeting), name = bare(d ? without(topic.heading, d) : topic.heading);
    /** What leaves the slide takes the slide's name along. */
    function full(s) { return !name || GENERIC.test(name) || s.toLowerCase().indexOf(name.toLowerCase()) !== -1 ? s : name + ': ' + s; }
    t.dates.forEach(function (x) { addDate(m.dates, { day: x.day, text: full(x.text).slice(0, 300) }); });
    t.links.forEach(function (l) { l.label = full(l.label); addLink(m.links, l); });
    if (left.length) append(m.sections, topic.under, (topic.heading ? [topic.heading] : []).concat(left));
    return m;
  }

  /** The slides worth looking at for a QR code: a picture, and nothing closed. */
  function pictures(deck) { return M.list(deck.slides).filter(function (s) { var n = norm(s.heading), k = keyOf(s.heading); return s.pic && s.page && !skips(s) && n !== 'calendar' && k !== 'cotw' && k !== 'botw'; }).map(function (s) { return s.page; }); }
  /**
   * A QR code found on slide page, its middle at x, y (0 to 1), into m.links, named after the text box closest to it. The
   * line that only named it leaves the report. False when there is nothing to add.
   */
  function addQr(m, deck, page, code) {
    var s = M.list(deck.slides).filter(function (x) { return x.page === page; })[0], url = /^https?:\/\//i.test(code.data || '') ? address(code.data) : '';
    if (!s || !url || own(url)) return false;
    var key = keyOf(s.heading), who = key ? LABEL[key] : s.heading, best = '', far = 0.45;
    M.list(s.boxes).forEach(function (b) { var d = Math.sqrt(Math.pow(b.x - code.x, 2) + Math.pow(b.y - code.y, 2)); if (d < far && /[a-z]{3}/i.test(b.t)) { far = d; best = b.t; } });
    if (!best) best = (M.list(s.lines).filter(function (l) { return /\b(?:forms?|rsvp|sign[- ]?ups?|surveys?|sheets?|scan|qr)\b/i.test(l.t) && l.t.length <= 50; })[0] || {}).t || '';
    var label = best.replace(/[\s:,;!|(\u2013\u2014>-]+$/, '') || 'form';
    if (who && norm(label).indexOf(norm(who)) === -1) label = who + ': ' + label;
    if (!addLink(m.links, { label: label, url: url })) return false;
    if (best && key && m.sections[key]) {
      m.sections[key] = m.sections[key].split('\n').filter(function (l) { return l.replace(/^- /, '') !== best; }).join('\n');
      if (!m.sections[key]) delete m.sections[key];
    }
    return true;
  }

  /** The id of a Google Slides address, or ''. */
  function deckId(u) { var m = /^https:\/\/docs\.google\.com\/(?:a\/[^/]+\/)?presentation\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,120})(?:[/?#]|$)/.exec(M.str(u)); return m ? m[1] : ''; }
  function slideUrl(id, page) { return 'https://docs.google.com/presentation/d/' + id + '/edit' + (page ? '#slide=id.' + page : ''); }

  global.MinutesImport = { readDeck: readDeck, fromText: fromText, sort: sort, addTopic: addTopic, addLink: addLink, pictures: pictures, addQr: addQr, findDay: findDay, without: without, keyOf: keyOf, deckId: deckId, slideUrl: slideUrl };
})(typeof window !== 'undefined' ? window : this);
