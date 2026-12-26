/**
 * CalendarCore: the chapter's Google calendar (its public ICS file, which RegentMail.readCalendar brings) as a list of events that
 * may carry demerits, for Semester Setup. Pure: no DOM, no Firebase, no network. No AI either: it goes by the titles the chapter
 * uses, and what a title does not say clearly is shown to the officer with the reason, never ticked.
 *   parse(ics)                 every entry of the file
 *   between(entries, from, to) every date in that range, repeats written out: [{ id, title, day, time, odd }]
 *   suggest(title)             what the title says: [{ title, type, sure, why }], [] when it carries no demerits
 *   plan(o)                    what the officer looks at. o: { entries, from, to, events: what the site has }
 *   say(day, time)             'Sun Jan 17 at 8:30 PM'; clock(time): '8:30 PM'
 * Days are 'YYYY-MM-DD' and times 'HH:MM', always New York, wherever the officer's phone is.
 * A new way of writing a title: TITLES below, and a line in scripts/calendar-tests.js.
 */
(function (global) {
  'use strict';

  var ZONE = 'America/New_York', SAME_ZONE = /^(?:America\/New_York|US\/Eastern|America\/Detroit)?$/;
  var newYork = null;
  function pad(n) { return ('0' + n).slice(-2); }

  // ── Dates ──

  /** A moment in UTC as a New York day and time. */
  function toNewYork(ms) {
    newYork = newYork || new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    var p = {};
    newYork.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return { day: p.year + '-' + p.month + '-' + p.day, time: pad(+p.hour % 24) + ':' + p.minute };
  }
  /** An ICS date -> { day, time (null: all day), odd: it is in another time zone }. null when it is not a date. */
  function when(v, zone) {
    var m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z?))?$/.exec(String(v || '').trim());
    if (!m) return null;
    if (m[6]) return toNewYork(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    var out = { day: m[1] + '-' + m[2] + '-' + m[3], time: m[4] ? m[4] + ':' + m[5] : null };
    if (!SAME_ZONE.test(zone || '')) out.odd = 'its time is in another time zone (' + zone + ')';
    return out;
  }
  function num(day) { var p = day.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5; }   // days are counted, so clock changes do not matter
  function fromNum(n) { return new Date(n * 864e5).toISOString().slice(0, 10); }
  function weekday(n) { return (n + 4) % 7; }   // 0 = Sunday; 1970-01-01 was a Thursday
  function clock(time) { var h = +time.slice(0, 2); return (h % 12 || 12) + time.slice(2, 5) + (h < 12 ? ' AM' : ' PM'); }
  function say(day, time) {
    var d = new Date(num(day) * 864e5);
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate() +
      (time ? ' at ' + clock(time) : '');
  }

  // ── The file ──

  function text(v) { return String(v).replace(/\\([\\;,nN])/g, function (x, c) { return /n/i.test(c) ? ' ' : c; }).replace(/\s+/g, ' ').trim(); }

  function parse(ics) {
    var out = [], ev = null, inside = 0;
    String(ics || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n').forEach(function (line) {
      if (line === 'BEGIN:VEVENT') { ev = { uid: '', title: '', cut: false, start: null, rule: '', except: [], of: null, cancelled: false }; inside = 0; return; }
      if (!ev) return;                                            // a time zone has a DTSTART and an RRULE of its own
      if (line === 'END:VEVENT') { if (ev.start) out.push(ev); ev = null; return; }
      if (/^BEGIN:/.test(line)) { inside++; return; }             // a reminder inside the entry
      if (/^END:/.test(line)) { inside--; return; }
      var m = !inside && /^([A-Za-z-]+)((?:;[^=;:]+=(?:"[^"]*"|[^";:]*))*):(.*)$/.exec(line);
      if (!m) return;
      var zone = (/;TZID=(?:"([^"]*)"|([^";:]*))/i.exec(m[2]) || []), v = m[3];
      zone = zone[1] || zone[2] || '';
      switch (m[1].toUpperCase()) {
        case 'UID': ev.uid = v.trim(); break;
        case 'SUMMARY': ev.title = withoutBirthdays(text(v)); ev.cut = BIRTHDAY.test(text(v)); break;
        case 'DTSTART': ev.start = when(v, zone); break;
        case 'RRULE': ev.rule = v.trim(); break;
        case 'EXDATE': v.split(',').forEach(function (x) { var d = when(x, zone); if (d) ev.except.push(d.day); }); break;
        case 'RECURRENCE-ID': ev.of = (when(v, zone) || {}).day || null; break;
        case 'STATUS': ev.cancelled = /^CANCELLED$/i.test(v.trim()); break;
      }
    });
    return out;
  }

  var DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  /** Every day a weekly entry falls on, up to `to`. COUNT counts the dates that were taken out as well, as the standard says. */
  function weekly(ev, to) {
    var r = {}, out = [], first = num(ev.start.day), last = num(to), n = 0;
    ev.rule.split(';').forEach(function (x) { var i = x.indexOf('='); r[x.slice(0, i).toUpperCase()] = x.slice(i + 1); });
    var days = (r.BYDAY ? r.BYDAY.split(',').map(function (d) { return DAYS[d.slice(-2)]; }) : [weekday(first)]);
    var start = r.WKST in DAYS ? DAYS[r.WKST] : 1, step = Math.max(1, +r.INTERVAL || 1), count = +r.COUNT || 0;
    var until = r.UNTIL ? when(r.UNTIL) : null, end = until ? until.day + (until.time || '24:00') : '';
    for (var week = first - (weekday(first) - start + 7) % 7; week <= last; week += 7 * step) {
      for (var i = 0; i < 7; i++) {
        var d = week + i, day = fromNum(d);
        if (d < first || days.indexOf(weekday(d)) === -1) continue;
        if (d > last || (end && day + (ev.start.time || '00:00') > end) || (count && n >= count)) return out;
        n++; out.push(day);
      }
    }
    return out;
  }

  /** A rule weekly() can follow. Any other (monthly, 'the third Sunday') gives only its first date. */
  function readable(rule) {
    var part = '(?:(?:FREQ|WKST|COUNT|UNTIL|INTERVAL)=[^;]*|BYDAY=(?:SU|MO|TU|WE|TH|FR|SA|,)+)';
    return /(?:^|;)FREQ=WEEKLY(?:;|$)/i.test(rule) && new RegExp('^' + part + '(?:;' + part + ')*$', 'i').test(rule);
  }
  /** Titles that repeat in a way the site cannot read, began before `from` and may still run: none of their dates would be seen. */
  function unread(entries, from) {
    var out = [];
    entries.forEach(function (e) {
      if (!e.rule || e.of || e.cancelled || readable(e.rule) || e.start.day >= from || !suggest(e.title).length) return;
      function get(k) { return (new RegExp('(?:^|;)' + k + '=([^;]*)', 'i').exec(e.rule) || [])[1] || ''; }
      var until = when(get('UNTIL')), days = { DAILY: 1, WEEKLY: 7, MONTHLY: 31 }[get('FREQ').toUpperCase()] || 366, count = +get('COUNT') || 0;
      if (until && until.day < from) return;
      if (count && num(e.start.day) + count * (+get('INTERVAL') || 1) * days < num(from)) return;
      if (out.indexOf(e.title) === -1) out.push(e.title);
    });
    return out;
  }

  /** Every date from `from` to `to`, in order. id stays the same when an entry is moved, renamed or given a new time. */
  function between(entries, from, to) {
    var changed = {}, out = [];
    entries.forEach(function (e) { if (e.of) changed[e.uid + '/' + e.of] = true; });
    function add(e, id, day, odd) { if (day >= from && day <= to) out.push({ id: id, title: e.title, cut: e.cut, day: day, time: e.start.time, odd: odd || e.start.odd || '' }); }
    entries.forEach(function (e) {
      if (e.cancelled) return;
      if (e.of) return add(e, e.uid + '/' + e.of, e.start.day);
      if (!e.rule) return add(e, e.uid, e.start.day);
      if (!readable(e.rule)) return add(e, e.uid, e.start.day, 'it repeats in a way the site cannot read: only its first date is here');
      weekly(e, to).forEach(function (day) { if (e.except.indexOf(day) === -1 && !changed[e.uid + '/' + day]) add(e, e.uid + '/' + day, day); });
    });
    return out.sort(function (a, b) { return (a.day + (a.time || '')).localeCompare(b.day + (b.time || '')) || a.title.localeCompare(b.title); });
  }

  // ── What a title says ──

  /** [type, the whole title is this: clear, the title has this somewhere: look at it]. The number after a title is taken off first. */
  var TITLES = [
    ['chapter',      /^(?:first |last )?chapter(?: meeting)?$/,                                           /\bchapter\b/],
    ['voting',       /^(?:(?:bid|pnm|first|second|final) )*voting(?: session)?$/,                         /\bvot(?:e|es|ing)\b/],
    ['rush',         /^(?:info(?:rmation)? night|speed dating|passion pitches|pd (?:dinner|workshop)|(?:social )?rush event)$/, /\brush\b|\brecruitment\b|^info(?:rmation)? (?:night|session)|^speed dating|^passion pitches|^pd\b/],
    ['initiation',   /^initiation$/,                                                                      /\binit\w*tion\b/],
    ['philanthropy', /^philanthropy(?: event)?$/,                                                         /\bphilanthrop\w*|\bcar smash\b/],
    ['committee',    null,                                                                                /\bcommittee\b/],
    ['lockin',       /^(?:chapter )?lock ?in$/,                                                           /\block ?in\b/]
  ];
  var BIRTHDAY = /(?:^|[^a-z])(?:birth[-\s]?|b[-'\u2018\u2019]?)days?\b/i;
  var PLEDGES = /\b(?:pnm|pledge)s? (?:chapter|meeting|retreat)\b/i;                                        // what the Marshal keeps
  var NEVER = new RegExp('^no\\b|' + PLEDGES.source, 'i');                                                 // and days without
  /** Words anywhere in a title that say not everyone has to be there, or not then. 'PNM' alone is not one: 'Chapter #4 (First PNM Voting)'. */
  var DOUBT = new RegExp('\\bdeferred\\b|\\boptional\\b|\\btentative\\b|\\btbd\\b|\\bcancel|\\bpostpone|\\bmoved\\b|\\breschedul|\\breserv|\\bset[ -]?up\\b|\\bif needed\\b|\\bmaybe\\b|' +
    '\\bno\\b|\\bnot\\b|\\bnon\\b|\\b(?:pnm|pledge)s? only\\b|\\(\\s*(?:pnm|pledge)s?\\s*\\)|\\?|' + PLEDGES.source, 'i');

  /** Lower case, plain letters, 'professional' as 'pd', no number: what two ways to write one event have in common. */
  function plain(t) {
    return String(t).toLowerCase().replace(/[\u2018\u2019']/g, '').replace(/\bprofessional(?: development)?\b/g, 'pd').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  /** The same event on the site and on the calendar: 'Chapter #4 (Pinning)' and 'Chapter 4', 'Chapter Lock-In' and 'Lock In'. */
  function sameKey(t) { return plain(String(t).replace(/\([^)]*\)/g, ' ')).replace(/^chapter lock ?in\b/, 'lock in').replace(/^chapter meeting\b/, 'chapter').replace(/^(voting) session\b/, '$1'); }

  /**
   * One part of a title. before: what the part before it was, in 'Speed Dating (Rush) + Voting'.
   * A vote in the weekly chapter leaves it a Chapter; Voting Chapter is only for the sessions after rush events (February 2026 motion).
   */
  function one(part, before) {
    var notes = (part.match(/\([^)]*\)/g) || []).join(' ').replace(/\(\s*rush\s*\)/ig, '').trim(), bare = part.replace(/\([^)]*\)/g, ' ').replace(/#/g, ' ').replace(/\s+/g, ' ').trim();
    var core = plain(bare).replace(/ \d+$/, ''), all = plain(part), tagged = /\(\s*rush\s*\)/i.test(part), type, why = '';
    var exact = TITLES.filter(function (t) { return t[1] && t[1].test(core); })[0], hits = exact ? [exact] : TITLES.filter(function (t) { return t[2].test(all); });
    function has(k) { return hits.some(function (t) { return t[0] === k; }); }
    if (tagged && !hits.length) hits = [TITLES[2]];
    if (!hits.length) return null;
    if (!exact && has('chapter') && has('voting')) {
      type = before && before.type === 'rush' ? 'voting' : 'chapter';
      if (type === 'chapter') why = 'A weekly chapter with a vote in it stays a Chapter. A voting session after a rush event is a Voting Chapter.';
    } else type = (exact || hits.filter(function (t) { return t[0] !== 'chapter' && t[0] !== 'rush'; })[0] || hits[0])[0];   // 'rush voting' is a vote: the more special word names it
    if (!why && !exact && !(tagged && type === 'rush') && !(before && type === 'voting')) why = 'Not sure what this is.';
    else if (!why && (DOUBT.test(part) || (type !== 'chapter' && notes))) why = 'Read the title: does everyone have to be there?';
    if (before && !why) why = 'One calendar entry for two events: set when this one starts.';
    return { title: bare + (notes ? ' ' + notes : ''), type: type, sure: !why, why: why };
  }

  function split(title) { return title.split(/\s*[+\/&]\s*|\s+and\s+/i); }
  function noBrackets(part) { return part.replace(/\([^)]*\)/g, ' ').trim(); }

  /** Birthdays are left out while the file is read, so no name is drawn or kept anywhere. An event in the same title stays: 'Chapter #8 (Ann's birthday)'. */
  function withoutBirthdays(title) {
    if (!BIRTHDAY.test(title)) return title;
    // On more signs than split(): in 'Chapter #5 - Ann and Ben's birthday' no part with a name may stay. What names no event goes too.
    var parts = title.replace(/\([^)]*\)/g, function (x) { return BIRTHDAY.test(x) ? ' ' : x; }).split(/\s*[+\/&,;]\s*|\s+and\s+|\s+[-\u2013\u2014]\s+|:\s/i);
    var rest = parts.filter(function (p) { return !BIRTHDAY.test(p) && suggest(p).length; }).join(' + ');
    return rest.replace(/\s+/g, ' ').trim();
  }

  function suggest(title) {
    title = withoutBirthdays(String(title || '').trim());
    if (/^no\b/i.test(title)) return [];
    var parts = split(title), own = parts.filter(function (p) { return !PLEDGES.test(noBrackets(p)); }), sure = !/[\/&]|\sand\s/i.test(title) && own.length === parts.length, out = [], whole;
    own.forEach(function (p) { var x = one(p, out[out.length - 1]); if (x) out.push(x); });
    if (!sure && own.length === parts.length && out.length < 2) { whole = one(title); out = whole ? [whole] : []; }                    // 'Resume & LinkedIn Workshop' is one thing
    if (out.some(function (x) { return x.type === 'chapter'; })) out = out.filter(function (x) { return x.type !== 'voting'; });   // the vote of 'Chapter #4 + PNM Voting' is part of the chapter
    if (!sure) out.forEach(function (x) { x.sure = false; x.why = 'The calendar says "' + title + '". Is it this?'; });   // 'Philanthropy/Committee Fair' is not the philanthropy event
    if (DOUBT.test(title)) out.forEach(function (x) { if (x.sure) { x.sure = false; x.why = 'Read the title: does everyone have to be there?'; } });   // 'Chapter #3 + Pinning (cancelled)'
    if (out.length > 1 && /^voting$/i.test(out[1].title)) out[1].title = out[0].title + ' Voting';
    return out;
  }

  // ── What the officer looks at ──

  /** Day, time and calendar note of an event on the site, to see whether somebody changed it since. */
  function stamp(ev) { return [ev.date || '', ev.time || '', (ev.cal || {}).was || ''].join('|'); }

  /**
   * What the calendar has and the site has not. Nothing in it is saved until the officer presses the button.
   *   rows     new events { title, date, time, type, on (ticked), why, cal }, and moves of events that are on the site
   *            { key, title, date, time, on, why, cal, had }: only the day and the time are written, never a title or a type.
   *            had: stamp() of the event then. Changed by somebody since: the move is not written
   *   already  how many are on the site and the same; taken: on the site with the roll taken. Never touched
   *   gone     events of the site whose calendar entry is not there any more: [{ key, title, date }]. Said, never removed
   *   extra    chapters of the site on a day the calendar has none: the same
   *   names    events of the site that the calendar calls something else: [{ key, title, date, calendar }]
   *   others   what carries no demerits: [{ title, date, time, cal }], birthdays not among them
   *   unread   titles that repeat in a way the site cannot read and began before the semester
   *   none     kinds a semester always has and that are neither on the site nor in rows, so that a missing one is noticed
   *   gaps     the Sundays of weeks without a chapter, between the first one and the last
   *   after    what the calendar has in the three weeks after `to`: [{ title, date }]. The last day may be wrong
   * cal: { id, was }, kept with the event (events/{term}/{id}/cal). was is what the calendar said then, 'day time title', so a day
   * changed by hand on the site is not undone, and only a change on the calendar comes up.
   */
  function plan(o) {
    var events = o.events || {}, keys = Object.keys(events), byId = {}, used = {}, linked = {}, lost = [], fresh = [], pairs = [], first;
    var out = { rows: [], already: 0, taken: 0, gone: [], extra: [], names: [], others: [], unread: unread(o.entries, fromNum(num(o.from) - 14)), none: [], gaps: [], after: [] };
    function was(e) { return [e.day, e.time || '', e.title].join(' '); }
    function isChapter(ev) { return ev.type === 'chapter' || (ev.type === 'voting' && /\bchapter\b/i.test(ev.title || '')); }
    function second(ev) { return /\+\d$/.test(ev.cal.id); }   // the vote of 'Speed Dating (Rush) + Voting': its time is set by hand
    /** The site still has the day and time the calendar had: nobody changed them by hand. */
    function follows(ev) { var w = String(ev.cal.was).split(' '); return w[0] === (ev.date || '') && (second(ev) || w[1] === (ev.time || '')); }
    /** The calendar's title says something else than when the event was read in: not this event any more, or 'cancelled', 'optional'. */
    function renamed(ev, now) {
      var before = String(ev.cal.was).split(' ').slice(2).join(' ');
      return before !== now && (!suggest(now).some(function (s) { return sameKey(s.title) === sameKey(ev.title); }) || (DOUBT.test(now) && !DOUBT.test(before)));
    }
    function where(ev) { return ev.date ? 'on ' + say(ev.date, ev.time) : 'without a date'; }
    between(o.entries, '2000-01-01', fromNum(num(o.to) + 366)).forEach(function (e) { byId[e.id] = e; });

    // Events that came from the calendar: found by the entry itself, whatever it is called now.
    keys.forEach(function (k) {
      var ev = events[k], id = ev.cal && ev.cal.id, e, w, time, inside;
      if (!id) return;
      used[k] = true; linked[id] = ev; e = byId[id.replace(/\+\d$/, '')];
      if (ev.recorded) { out.taken++; return; }
      if (!e) { lost.push(k); used[k] = false; return; }   // deleted, or made again: looked for by day and title below
      w = String(ev.cal.was).split(' '); time = (second(ev) ? '' : e.time) || ev.time || null;
      if ((w[0] === e.day && (!e.time || w[1] === e.time)) || (e.day === ev.date && time === (ev.time || null))) {   // not moved, or to where the site has it
        out.already++;
        if (renamed(ev, e.title)) out.names.push({ key: k, title: ev.title, date: ev.date || '', calendar: e.title });
        return;
      }
      inside = e.day >= o.from && e.day <= o.to;
      out.rows.push({ key: k, title: ev.title, date: e.day, time: time, on: inside && follows(ev) && !renamed(ev, e.title), cal: { id: id, was: was(e) }, had: stamp(ev),
        why: 'Moved on the calendar. The site has it ' + where(ev) + '.' + (inside ? '' : ' The new day is outside the semester.') + (renamed(ev, e.title) ? e.title ? ' The calendar calls it "' + e.title + '" now.' : ' The calendar calls it something else now.' : '') });
    });
    first = !Object.keys(linked).length;

    // Two weeks early too: an initiation or a first chapter before the first day of class.
    between(o.entries, fromNum(num(o.from) - 14), o.to).forEach(function (e) {
      var list = suggest(e.title), mine = linked[e.id];
      // 'Chapter #5' that became 'Initiation + Chapter #5': the entry's own id stays with the chapter on the site, the initiation is the new one.
      if (mine) list.sort(function (a, b) { return (sameKey(b.title) === sameKey(mine.title)) - (sameKey(a.title) === sameKey(mine.title)); });
      if (!list.length && e.title && e.day >= o.from && !NEVER.test(e.title)) out.others.push({ title: e.title, date: e.day, time: e.time, cal: { id: e.id, was: was(e) } });
      list.forEach(function (s, i) {
        var id = e.id + (i ? '+' + (i + 1) : '');
        if (!linked[id]) fresh.push({ title: s.title, date: e.day, time: e.time, type: s.type, on: s.sure && !e.cut, why: s.why || (e.cut ? 'The calendar has more in this title. Look at it there.' : ''), odd: e.odd, cal: { id: id, was: was(e) } });
      });
    });
    out.others = out.others.filter(function (x) { return !linked[x.cal.id]; });   // one the officer added

    // Events typed by hand (or from before): any chapter of that day, then the same title, the nearest day first. Each only once.
    // Two entries for one event: the clear one before 'Chapter Room Reservation', then the same title, then the same time.
    fresh.forEach(function (r) {
      keys.forEach(function (k) {
        var ev = events[k], far = ev.date ? Math.abs(num(ev.date) - num(r.date)) : 0, same = sameKey(ev.title) === sameKey(r.title), fit = (r.on ? 4 : 0) + (same ? 2 : 0) + (r.time && ev.time === r.time ? 1 : 0);
        if (used[k]) return;
        if (r.type === 'chapter' && isChapter(ev) && ev.date === r.date) pairs.push({ r: r, k: k, far: 0, rank: -1 - fit });
        else if (same && (sameKey(r.title) !== 'chapter' || !far)) pairs.push({ r: r, k: k, far: far, rank: far + 0.9 - fit / 10 });
      });
    });
    pairs.sort(function (a, b) { return a.rank - b.rank; }).forEach(function (p) {
      var ev = events[p.k], r = p.r, called = r.cal.was.split(' ').slice(2).join(' '), clear;
      if (r.done || used[p.k]) return;
      r.done = used[p.k] = true;
      if (ev.recorded) { out.taken++; return; }
      if (/\+\d$/.test(r.cal.id) && ev.time) r.time = ev.time;   // the vote of an entry for two: its time was set by hand
      if (!p.far && ((r.type === 'chapter' && sameKey(ev.title) !== sameKey(r.title)) || (DOUBT.test(r.title) && !DOUBT.test(ev.title)))) out.names.push({ key: p.k, title: ev.title, date: ev.date, calendar: r.title });
      if (!p.far && ev.date && (!r.time || ev.time === r.time)) { out.already++; return; }
      clear = (r.on || /\+\d$/.test(r.cal.id)) && !r.odd && !DOUBT.test(called) && (r.date >= o.from || ev.date === r.date);
      if (p.far && !(ev.cal && follows(ev))) clear = false;   // on another day only when its entry was deleted and made again
      out.rows.push({ key: p.k, title: ev.title, date: r.date, time: r.time || ev.time || null, on: clear, cal: r.cal, had: stamp(ev),
        why: (p.far ? 'The site has it ' + where(ev) + (ev.cal ? ', which is not on the calendar any more.' : '.') + (clear ? '' : ' Tick it to move it to this day.') : ev.date ? 'The same day, but the site has ' + (ev.time ? clock(ev.time) : 'no time') + '.' : 'The site has it without a date.') +
          (DOUBT.test(called) ? ' The calendar calls it "' + called + '".' : '') });
    });
    fresh = fresh.filter(function (r) { return !r.done; });
    lost.forEach(function (k) { if (!used[k]) out.gone.push({ key: k, title: events[k].title, date: events[k].date || '' }); });
    keys.forEach(function (k) { var ev = events[k]; if (!used[k] && !ev.recorded && lost.indexOf(k) === -1 && isChapter(ev) && ev.date >= o.from && ev.date <= o.to) out.extra.push({ key: k, title: ev.title, date: ev.date }); });

    fresh.forEach(function (r) {
      function doubt(why) { r.on = false; r.why = r.why || why; }
      if (r.odd) { r.on = false; r.why = (r.why ? r.why + ' ' : '') + 'Look at it: ' + r.odd + '.'; }
      if (!r.time) doubt('The calendar gives no time.');
      if (r.date < o.from) doubt('Before the first day of the semester.');
      var like = keys.filter(function (k) {   // one that nothing on the calendar was matched with may be this one under another name
        var ev = events[k], left = !used[k];
        return (sameKey(ev.title) === sameKey(r.title) && (sameKey(r.title) !== 'chapter' || ev.date === r.date)) || (left && r.type !== 'chapter' && ev.type === r.type) || (left && r.type === 'chapter' && ev.type === 'voting' && ev.date === r.date);
      }).map(function (k) { return events[k]; }).sort(function (a, b) {   // the likeliest one: the same title, then the same day
        function fit(ev) { return (sameKey(ev.title) === sameKey(r.title) ? 2 : 0) + (ev.date === r.date ? 1 : 0); }
        return fit(b) - fit(a);
      })[0];
      if (like) { r.on = false; r.why = (r.why ? r.why + ' ' : '') + 'The site already has ' + like.title + ' ' + where(like) + '. Is it the same?'; }
      fresh.forEach(function (x) {   // 'Chapter' without a number is every chapter's name: then two on one day are one too many
        if (x !== r && sameKey(x.title) === sameKey(r.title) && (x.date === r.date || sameKey(r.title) !== 'chapter')) doubt('The calendar has two of this name: the other is on ' + say(x.date) + '.');
      });
      if (!first) doubt('New on the calendar, or left out last time.');
      delete r.odd; out.rows.push(r);
    });

    out.none = ['chapter', 'rush', 'voting', 'initiation', 'philanthropy'].filter(function (t) {
      return !out.rows.some(function (r) { return r.type === t; }) && !keys.some(function (k) { return events[k].type === t; });
    });
    var weeks = {}, all = [], w;
    function week(day) { return Math.floor((num(day) + 4) / 7); }   // Sunday to Saturday
    out.rows.forEach(function (r) { if (r.key ? isChapter(events[r.key]) : r.type === 'chapter') all.push(week(r.date)); });
    keys.forEach(function (k) { if (isChapter(events[k]) && events[k].date && !out.rows.some(function (r) { return r.key === k; })) all.push(week(events[k].date)); });
    all.sort(function (a, b) { return a - b; }).forEach(function (x) { weeks[x] = true; });
    for (w = all[0] + 1; w < all[all.length - 1]; w++) if (!weeks[w]) out.gaps.push(fromNum(w * 7 - 4));
    out.after = between(o.entries, fromNum(num(o.to) + 1), fromNum(num(o.to) + 21)).filter(function (e) { return suggest(e.title).length; }).map(function (e) { return { title: e.title, date: e.day }; });
    out.rows.sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
    return out;
  }

  global.CalendarCore = { parse: parse, between: between, suggest: suggest, plan: plan, stamp: stamp, say: say, clock: clock, sameKey: sameKey };
})(typeof window !== 'undefined' ? window : this);
