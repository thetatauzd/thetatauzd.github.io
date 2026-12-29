/**
 * PledgeCore: a pledge class, its weekly form and one pledge's numbers. Pure: no DOM, no Firebase, no network. Needs OpsCore, and
 * CalendarCore only for fromCalendar. Used by the pledge's Home, the Weekly form and the Pledge dashboard, so all three say the same.
 *   dates(cls)                   the days of the class in order: [{ key, title, date, pay, where, order }]; without a day last. A class from
 *                                before December 2026 has no row for its initiation: it gets one from targetInitiation
 *   roll(cls)                    the days with a roll: all but the initiation
 *   nextDate(cls, today)         the first of them that is today or later, or null
 *   about(cls, row)              { when: day, time and place in one line, note }. The meeting time, place and note belong to the rows named meeting;
 *                                a retreat or a test has only what its own row says
 *   nextPayment(cls, paid)       { amount, date, title } of the first day by which more is to be paid than paid is, or null
 *   lastPayDay(cls)              the last day something is to be paid, or ''
 *   takesIn(cls, today, term)    false once its initiation is over, or, without a day for it, once the semester after it has started: nobody
 *                                is put into last semester's class by mistake
 *   termOf(day)                  the semester a class belongs to, by its first day: 'S27' until the end of July, then 'F27'
 *   newestClass(classes)         the id of the class that began last, or null
 *   links(cls)                   [{ label, url }] in their order, only those with an address
 *   weeks(cls)                   the weeks with a form: [{ key, from, to, n }]. key and from are the Monday, to the Sunday
 *   state(week, form, today)     'later' before its Monday, then 'open' until an officer closes it, then 'closed'
 *   fillable(cls, forms, today)  the weeks that can be filled in now, newest first
 *   answer(boxes, was)           what Send stores, without empty parts
 *   food(text)                   the answer to the food question, '' for None and the like
 *   totals(o)                    one pledge's numbers, and each week for the dashboard
 *   dues(ledger, settings)       { charged, amount, paid, late } of the PNM dues, from OpsCore.ledgerSummary
 *   mark(m)                      a stored mark: 'present', 'late' (there, but late), 'excused' or 'absent'; '' without one. markOf(v): what is stored for it
 *   meetings(cls, marks)         { have, of, late, excused, text }: of the days with a roll where this pledge has a mark. Late counts as there, excused
 *                                does not. text: '1 late, 2 excused', or ''
 *   say(day), span(week)         'Sun, Feb 14' and 'Feb 8 to 14'
 *   fromCalendar(o)              the calendar entries that may go on the lists of events
 * Days are 'YYYY-MM-DD'.
 */
(function (global) {
  'use strict';

  var C = global.OpsCore;
  var NO_END_WEEKS = 10; // as long as the class has no initiation day
  var INITIATION = 'init';   // the row of the class that is the initiation: its day is targetInitiation, and no form goes past it

  /** The rows a first class starts with. A later one starts with the rows of the class before (firstRows). */
  var ROWS = [
    { key: 'm0', title: 'First meeting' }, { key: 'm1', title: 'Meeting 1 and pinning', pay: 30 }, { key: 'm2', title: 'Meeting 2' }, { key: 'm3', title: 'Meeting 3', pay: 160 },
    { key: 'm4', title: 'Retreat' }, { key: 'm5', title: 'Meeting 4' }, { key: 'm6', title: 'Meeting 5' }, { key: 'm7', title: 'Big/Little' }, { key: 'm8', title: 'Meeting 6' },
    { key: 'm9', title: 'PNM test' }, { key: INITIATION, title: 'Initiation', pay: 135 }
  ];

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function text(v) { return typeof v === 'string' ? v.trim() : ''; }
  function isDay(v) { return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && C.ymd(v) === v; }
  function shift(day, n) { var d = C.toDate(day); d.setDate(d.getDate() + n); return C.ymd(d); }
  function monday(day) { return shift(day, -((C.toDate(day).getDay() + 6) % 7)); }
  function money(v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; }

  /** Also for a moment ('2027-02-15T01:30:00.000Z'), which is the evening before here. */
  function say(day) { var d = /T/.test(String(day)) ? new Date(day) : C.toDate(day); return d && !isNaN(d) ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''; }
  function span(week) {
    function md(day) { return C.toDate(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
    return md(week.from) + ' to ' + (week.from.slice(0, 7) === week.to.slice(0, 7) ? Number(week.to.slice(8)) : md(week.to));
  }

  // ── The class ──

  function dates(cls) {
    var rows = isObj(cls) && isObj(cls.meetings) ? cls.meetings : {};
    var out = Object.keys(rows).map(function (k) {
      var r = rows[k] || {};
      return { key: k, title: text(r.title) || 'Meeting', date: isDay(r.date) ? r.date : '', pay: money(r.pay), where: text(r.where), order: Number(r.order) || 0 };
    });
    if (isObj(cls) && !own(rows, INITIATION) && isDay(cls.targetInitiation)) out.push({ key: INITIATION, title: 'Initiation', date: cls.targetInitiation, pay: 0, where: '', order: out.length });
    return out.sort(function (a, b) { return (a.date || '9').localeCompare(b.date || '9') || a.order - b.order || a.key.localeCompare(b.key); });
  }

  function roll(cls) { return dates(cls).filter(function (r) { return r.key !== INITIATION; }); }

  function nextDate(cls, today) {
    var day = C.ymd(today);
    return dates(cls).filter(function (r) { return r.date && r.date >= day; })[0] || null;
  }

  function about(cls, row) {
    var meeting = /meeting/i.test(row.title);
    return { when: [say(row.date)].concat(row.where ? [row.where] : meeting ? [text(cls.time), text(cls.place)] : []).filter(Boolean).join(', '), note: meeting ? text(cls.note) : '' };
  }

  /** paid: what was paid or waived. The amounts add up in the order of the days, so money paid early counts for the next one. */
  function nextPayment(cls, paid) {
    var sum = 0, have = Number(paid) || 0, hit = null;
    dates(cls).forEach(function (r) {
      sum += r.pay;
      if (!hit && r.date && r.pay && sum - have > 0.005) hit = { amount: Math.round((sum - have) * 100) / 100, date: r.date, title: r.title };
    });
    return hit;
  }

  function lastPayDay(cls) { return dates(cls).reduce(function (last, r) { return r.pay && r.date > last ? r.date : last; }, ''); }

  function takesIn(cls, today, term) {
    if (!isObj(cls)) return false;
    return isDay(cls.targetInitiation) ? cls.targetInitiation >= C.ymd(today) : !(cls.termId && term && C.termOrder(cls.termId, term) < 0);
  }

  function termOf(day) { return isDay(day) ? (Number(day.slice(5, 7)) < 8 ? 'S' : 'F') + day.slice(2, 4) : ''; }

  /** By the first day, not by the name: Fall 2027 comes before Spring 2027 in the alphabet. */
  function newestClass(classes) {
    var ids = Object.keys(classes || {}).sort(function (a, b) { return String((classes[a] || {}).startDate || '').localeCompare(String((classes[b] || {}).startDate || '')) || a.localeCompare(b); });
    return ids[ids.length - 1] || null;
  }

  function links(cls) {
    var all = isObj(cls) && isObj(cls.links) ? cls.links : {};
    return C.sortByOrder(Object.keys(all).map(function (k) { var l = all[k] || {}; return { label: text(l.label), url: text(l.url), order: Number(l.order) || 0 }; }))
      .filter(function (l) { return l.label && /^https?:\/\//i.test(l.url); }).map(function (l) { return { label: l.label, url: l.url }; });
  }

  function weeks(cls) {
    var start = isObj(cls) && isDay(cls.startDate) ? cls.startDate : '', end = isObj(cls) && isDay(cls.targetInitiation) ? cls.targetInitiation : '', out = [];
    if (!start) return out;
    for (var at = monday(start), n = 1; n <= 40; at = shift(at, 7), n++) {
      if (end ? shift(at, 6) >= end : n > NO_END_WEEKS) break;   // the week of the initiation has none: they are brothers before it ends
      out.push({ key: at, from: at, to: shift(at, 6), n: n });
    }
    return out;
  }

  /** What the page saves for a class: startDate is its first day, targetInitiation the day of the initiation row. */
  function classDays(rows) {
    var days = rows.map(function (r) { return r.date; }).filter(isDay).sort(), init = rows.filter(function (r) { return r.key === INITIATION; })[0];
    return { startDate: days[0] || '', targetInitiation: init && isDay(init.date) ? init.date : '' };
  }

  /** The rows a new class starts with: those of the class before without their days, else ROWS. A class without an amount on any of its days is from before there were amounts: ROWS too. */
  function firstRows(before) {
    var usable = isObj(before) && dates(before).some(function (r) { return r.pay; }), rows = usable ? dates(before).sort(function (a, b) { return a.order - b.order; }) : ROWS;
    return rows.map(function (r, i) { return { key: r.key, title: r.title, date: '', pay: r.pay || 0, where: '', order: i }; });
  }

  // ── The form of a week ──

  /** form: pledgeForms/{class}/{monday}, or nothing. A week needs no record: it opens on its Monday and stays open until somebody closes it. */
  function state(week, form, today) {
    return C.ymd(today) < week.from ? 'later' : isObj(form) && form.closed === true ? 'closed' : 'open';
  }
  function fillable(cls, forms, today) {
    return weeks(cls).filter(function (w) { return state(w, (forms || {})[w.key], today) === 'open'; }).reverse();
  }

  // ── The answers ──

  /** One entry per line, twice the same is one. A comma parts nothing: "Bowling, then dinner" is one event, "Al Umnus, class of 2019" one person. */
  function lines(v) {
    var seen = {};
    return text(v).split(/\n+/).map(function (l) { return l.replace(/^\s*(?:[-*\u2022]\s*|\d{1,2}[.)]\s+)/, '').replace(/\s+/g, ' ').trim(); }).filter(function (l) {
      var k = C.nameKey(l);
      if (!k || own(seen, k)) return false;
      return (seen[k] = true);
    });
  }
  function ticked(map) { return Object.keys(isObj(map) ? map : {}).filter(function (k) { return map[k] === true || map[k] === 'exec'; }); }

  /**
   * b: what is filled in: { chats: { uid: true }, events: { key: true }, alumni, other, note, diet }. was: { exec: uids of exec now, chats: this week's
   * chats as they were sent before, diet: the answer about food so far }. A chat with somebody on exec is kept as 'exec', so it still counts as one
   * after elections. A food answer that was emptied is kept as None, because the newest answer counts.
   */
  function answer(b, was) {
    var out = {}, chats = ticked(b.chats), events = ticked(b.events), w = was || {}, before = isObj(w.chats) ? w.chats : {};
    if (chats.length) { out.chats = {}; chats.forEach(function (u) { out.chats[u] = (w.exec || []).indexOf(u) !== -1 || before[u] === 'exec' ? 'exec' : true; }); }
    if (events.length) { out.events = {}; events.forEach(function (k) { out.events[k] = true; }); }
    ['alumni', 'other', 'note', 'diet'].forEach(function (k) { if (text(b[k])) out[k] = text(b[k]); });
    if (!out.diet && text(w.diet)) out.diet = 'None';
    return out;
  }

  /** Everybody who holds one of the exec positions now, by name. */
  function exec(directory, settings) {
    var pos = C.withDefaults(settings).positions, dir = directory || {};
    return Object.keys(dir).filter(function (u) {
      var held = (dir[u] || {}).positions || {};
      return dir[u].status !== 'pnm' && Object.keys(held).some(function (k) { return held[k] && own(pos, k) && pos[k].group === 'officer'; });
    }).sort(function (a, b) { return String(dir[a].name).localeCompare(String(dir[b].name)); });
  }

  /** What the food question says, '' for None and the like. */
  function food(v) { v = text(v); return /^(?:no|none|nope|nothing|n\/?a)\.?$/i.test(v) ? '' : v; }

  /**
   * o: { cls, forms, answers: pledgeWeeks/{class}/{uid}, directory, settings, today }. Each brother and each alumnus counts once, however
   * often they met. An event counts while it is on the week's list; the lines somebody typed count too. A week that was sent counts also
   * when the class has other dates since (n is 0 then), as long as it is kept under a Monday.
   *   brothers, exec, alumni   { have, need }. exec has left too: the uids of exec now they have not met. Whoever was on exec at the time counts
   *   events                   { have, listed: how many were on the lists up to today }
   *   weeks                    [{ key, from, to, n, state, sent, chats: [uid], alumni: [name], events: [title], note }], first week first.
   *                            sent: null when nothing was sent, else when
   *   met                      { uid: true }; diet: the answer to that question that was sent last
   *   missed                   the weeks that are over and not sent, closed ones too
   */
  function totals(o) {
    var goals = C.withDefaults(o.settings).policy.pledge, forms = o.forms || {}, answers = o.answers || {}, today = C.ymd(o.today);
    var met = {}, onExec = {}, old = {}, events = 0, listed = 0, diet = '', dietAt = '', officers = exec(o.directory, o.settings);
    var all = weeks(o.cls), known = {};
    all.forEach(function (w) { known[w.key] = true; });
    Object.keys(answers).filter(function (k) { return isDay(k) && monday(k) === k && !own(known, k); }).forEach(function (k) { all.push({ key: k, from: k, to: shift(k, 6), n: 0 }); });
    var rows = all.sort(function (a, b) { return a.key.localeCompare(b.key); }).map(function (w) {
      var f = forms[w.key] || {}, a = isObj(answers[w.key]) ? answers[w.key] : null, list = isObj(f.events) ? f.events : {}, keys = Object.keys(list);
      listed += keys.filter(function (k) { return String((list[k] || {}).date || w.from) <= today; }).length;
      var row = { key: w.key, from: w.from, to: w.to, n: w.n, state: state(w, forms[w.key], today), sent: a ? String(a.sentAt || '') : null, chats: [], alumni: [], events: [], note: '' };
      if (!a) return row;
      row.chats = ticked(a.chats); row.alumni = lines(a.alumni); row.note = text(a.note);
      row.events = ticked(a.events).filter(function (k) { return own(list, k); }).map(function (k) { return text((list[k] || {}).title); }).concat(lines(a.other));
      row.chats.forEach(function (u) { met[u] = true; if (a.chats[u] === 'exec' || officers.indexOf(u) !== -1) onExec[u] = true; });
      row.alumni.forEach(function (n) { old[C.nameKey(n)] = n; });
      events += row.events.length;
      if (text(a.diet) && row.sent >= dietAt) { diet = text(a.diet); dietAt = row.sent; }   // an old week can be sent later
      return row;
    });
    return {
      brothers: { have: Object.keys(met).length, need: Number(goals.chats) || 0 },
      exec: { have: Object.keys(onExec).length, need: officers.length, left: officers.filter(function (u) { return !own(met, u); }) },
      alumni: { have: Object.keys(old).length, need: Number(goals.alumniChats) || 0 },
      events: { have: events, listed: listed },
      weeks: rows, met: met, diet: food(diet),
      missed: rows.filter(function (r) { return r.sent === null && r.to < today; }).map(function (r) { return r.key; })
    };
  }

  function dues(ledger, settings) {
    var c = ledger && C.duesCharge(ledger, 'pnm');
    return c ? { charged: true, amount: c.amount, paid: Math.round((c.paid + c.waived) * 100) / 100, late: c.settled ? 0 : c.lateFee } : { charged: false, amount: Number(C.withDefaults(settings).policy.dues.pnmAmount) || 0, paid: 0, late: 0 };
  }

  /** The four marks of a meeting, in the order of the buttons. A mark from before there were four is Present or Unexcused. */
  var MARKS = [['present', 'Present', 'good'], ['late', 'Late', 'warn'], ['excused', 'Excused', 'warn'], ['absent', 'Unexcused', 'bad']];
  function mark(m) { return !isObj(m) ? '' : m.present === true ? (m.late === true ? 'late' : 'present') : m.excused === true ? 'excused' : 'absent'; }
  function markOf(v) { return v === 'present' ? { present: true } : v === 'late' ? { present: true, late: true } : v === 'excused' ? { present: false, excused: true } : { present: false }; }

  /** marks: { meeting key: mark } of one pledge. */
  function meetings(cls, marks) {
    var mine = roll(cls).map(function (r) { return mark((marks || {})[r.key]); }).filter(Boolean);
    function n(v) { return mine.filter(function (m) { return m === v; }).length; }
    var late = n('late'), excused = n('excused');
    return { have: n('present') + late, of: mine.length, late: late, excused: excused, text: [late ? late + ' late' : '', excused ? excused + ' excused' : ''].filter(Boolean).join(', ') };
  }

  // ── The events of the calendar ──

  /** Titles that are never offered: what only some brothers go to, and what is only for brothers. */
  var NEVER = /^no\b|\b(?:exec|officers?|standards|trial|rituals?|initiation|bids?|vot(?:e|es|ing)|delib\w*|pnms?|pledges?|cancel\w*)\b/i;
  var NOT = { chapter: true, voting: true, initiation: true, committee: true, lockin: true };

  /**
   * o: { entries: CalendarCore.parse(ics), cls, forms }. [{ week, key, title, date, time, on }] in the order of the days, without what is on a
   * list already. on is false for an entry without a time (a home game, a break): it is offered, not ticked.
   */
  function fromCalendar(o) {
    var K = global.CalendarCore, ws = weeks(o.cls), out = [], seen = {};
    if (!ws.length) return out;
    K.between(o.entries, ws[0].from, ws[ws.length - 1].to).forEach(function (e) {
      var title = text(e.title).slice(0, 120), key = C.nameKey(title);
      if (!key || NEVER.test(title) || K.suggest(title).some(function (s) { return NOT[s.type]; })) return;
      var w = ws.filter(function (x) { return x.from <= e.day && e.day <= x.to; })[0], id = e.day + '_' + key;
      if (!w || own(seen, id) || own(((o.forms || {})[w.key] || {}).events, id)) return;
      seen[id] = true;
      out.push({ week: w.key, key: id, title: title, date: e.day, time: e.time || '', on: !!e.time });
    });
    return out;
  }

  global.PledgeCore = {
    INITIATION: INITIATION, dates: dates, roll: roll, nextDate: nextDate, about: about, nextPayment: nextPayment, lastPayDay: lastPayDay, takesIn: takesIn, termOf: termOf, newestClass: newestClass, links: links, weeks: weeks, classDays: classDays,
    firstRows: firstRows, state: state, fillable: fillable, lines: lines, answer: answer, food: food, exec: exec, totals: totals, dues: dues, MARKS: MARKS, mark: mark, markOf: markOf, meetings: meetings, say: say, span: span, fromCalendar: fromCalendar, isDay: isDay
  };
})(typeof window !== 'undefined' ? window : this);
