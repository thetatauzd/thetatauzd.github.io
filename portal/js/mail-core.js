/**
 * The emails regent@ sends about a brother's own record, and the reminders. Pure: no DOM, no Firebase, no sending. The
 * script of regent@ reads the database once a day, calls plan(), sends what comes back, and keeps `told` for tomorrow.
 *
 * What a brother hears once a week is the difference between what he was told last and what Stats says now, so it does
 * not matter which page changed something, and a mistake that was fixed before the day of the email is never mentioned.
 * All numbers come from OpsCore. Never in an email: why an excuse was asked for, a review note, anybody else's record.
 */
(function (global) {
  'use strict';
  var C = global.OpsCore;
  var PORTAL = 'https://thetatauzd.org/portal/';
  var MAIL_TO = { active: true, coop: true, abroad: true, pnm: true };
  var DAYS = { changes: 3, waiting: 5 };                       // Wednesday and Friday (0 is Sunday)
  var DUES_AHEAD = 7, UPDATE_FIRST = 2, UPDATE_AGAIN = 7;      // days
  var KINDS = ['changes', 'dues', 'update', 'waiting'];

  /** What waits for a review, and whose job it is. before: entries of the semester before count too, as on the page. */
  var QUEUES = [
    { node: 'excuses', perm: 'standards', positions: ['regent', 'vice_regent', 'standards_chair'], one: 'excuse', many: 'excuses', page: 'standards-board#excuses' },
    { node: 'service', perm: 'service', before: true, one: 'service entry', many: 'service entries', page: 'service' },
    { node: 'pdHours', perm: 'pd', before: true, one: 'PD entry', many: 'PD entries', page: 'pd-hours' }
  ];

  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function keys(o) { return Object.keys(o || {}); }
  function at(o) { for (var i = 1; i < arguments.length; i++) o = own(o, arguments[i]) ? o[arguments[i]] : null; return o; }
  function str(v, n) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n || 120); }
  function plural(n, one, many) { return n + ' ' + (Math.abs(n) === 1 ? one : many || one + 's'); }
  function round(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function demerits(n) { return plural(round(n), 'demerit'); }
  function change(n) { n = round(n); return n ? (n > 0 ? '+' : '') + demerits(n) : 'no demerits'; }
  function day(v, today) { return C.toDate(v) ? C.shortDate(v, today) : ''; }
  function standing(s) { return s === 'bad' ? 'Bad standing' : s === 'warning' ? 'Warning' : 'Good'; }

  function factsOf(all, uid) {
    return { events: all.events, attendance: all.attendance, excuses: at(all.excuses, uid), adjustments: at(all.adjustments, uid), rollover: at(all.rollover, uid),
      ledger: at(all.ledger, uid), service: at(all.service, uid), pdHours: at(all.pdHours, uid), standingOverride: at(all.standing, uid) };
  }

  /** How things stand for one brother today, in the shape that is kept: demerit lines, decisions, ledger entries, late fees. */
  function stand(uid, person, all, today) {
    var facts = factsOf(all, uid), pledge = C.pledgeRules(person, all.term);
    var opts = { pnm: pledge, asOf: today, term: all.term }, dem = C.computeDemerits(uid, facts, all.settings, opts), lines = C.demeritTimeline(uid, facts, all.settings, opts).lines, led = C.ledgerSummary(facts.ledger, all.settings, opts);
    var told = { term: all.term, total: round(dem.total), lines: {}, seen: {}, fees: {}, sent: {} };
    lines.forEach(function (l) { told.lines[l.key] = round(l.points); });
    ['excuses', 'service', 'pdHours'].forEach(function (node) {
      keys(facts[node]).forEach(function (id) { var st = (facts[node][id] || {}).status; if (st === 'approved' || st === 'denied') told.seen[node + ':' + id] = st.charAt(0); });
    });
    keys(facts.ledger).forEach(function (id) { told.seen['ledger:' + id] = 1; });
    led.charges.forEach(function (c) { if (c.lateFee > 0.005) told.fees[c.key] = round(c.lateFee); });
    return { told: told, facts: facts, dem: dem, lines: lines, led: led, pledge: pledge };
  }

  // ── What changed, one section for each part ──

  function demeritNews(before, now, all, today) {
    var out = [];
    now.lines.forEach(function (l) {
      var was = own(before.lines, l.key) ? before.lines[l.key] : null, points = round(l.points);
      if (was === points) return;
      out.push(str(l.label) + (l.date && l.key !== 'extra' ? ', ' + day(l.date, today) : '') + '. ' + (l.detail && l.kind !== 'adjustment' && l.kind !== 'credit' ? str(l.detail) + '. ' : '') +
        (was === null ? cap(change(points)) : 'Now ' + change(points) + ' (it was ' + change(was) + ')') + '.');
    });
    keys(before.lines).forEach(function (k) {
      if (own(now.told.lines, k)) return;
      var id = k.slice(k.indexOf(':') + 1), what = /^event:/.test(k) ? str((at(all.events, id) || {}).title) || 'An event' : /^late:/.test(k) ? str((at(now.facts.ledger, id) || {}).item) || 'A charge' : k === 'extra' ? 'Extra service hours' : k === 'carried' ? 'Carried in from last semester' : 'An entry';
      if (before.lines[k]) out.push(what + ': no longer counted (it was ' + change(before.lines[k]) + ').');
    });
    if (!out.length && before.total === now.told.total) return null;
    return { title: 'Demerits', about: 'demerits', items: out, end: 'Total now: ' + demerits(now.told.total) + (before.total !== now.told.total ? ' (it was ' + round(before.total) + ')' : '') + '. Standing: ' + standing(now.dem.standing) + '.' };
  }

  function decided(before, now, node) {
    return keys(now.facts[node]).filter(function (id) { var k = node + ':' + id; return own(now.told.seen, k) && before.seen[k] !== now.told.seen[k]; })
      .map(function (id) { return now.facts[node][id]; });
  }

  function excuseNews(before, now, all, today) {
    var items = decided(before, now, 'excuses').map(function (x) {
      var ev = x.eventId ? at(all.events, x.eventId) || {} : { title: x.eventText, date: x.eventDate }, when = day(ev.date, today);
      return cap(x.status) + ': ' + (str(ev.title) || 'an event') + (when ? ', ' + when : '') + (x.kind === 'late' ? ' (coming late)' : x.kind === 'leaveEarly' ? ' (leaving early)' : '') + '.';
    });
    return items.length ? { title: 'Excuses', about: 'excuses', items: items } : null;
  }

  function hourNews(before, now, all, today, person) {
    var items = [], end = [], svc = now.dem.service, pd = now.dem.pd;
    function add(node, name) {
      decided(before, now, node).forEach(function (e) {
        var h = round(e.hours), asked = round(e.requestedHours), when = day(e.date, today);
        items.push(name + ', ' + (e.status === 'approved' ? 'approved' : 'not approved') + ': ' + (str(e.eventName || e.title) || 'your entry') + (when ? ', ' + when : '') + '. ' +
          (e.status === 'approved' ? plural(h, 'hour') + (asked > 0 && asked !== h ? ' of the ' + asked + ' you sent' : '') + '.' : 'Open Stats to see it.'));
      });
      return items.length;
    }
    var before1 = items.length, some = add('service', 'Service') > before1, before2 = items.length;
    if (some && C.owesHours(person, all.term, all.settings)) end.push('Service so far: ' + round(svc.approvedHours) + ' of ' + svc.hoursRequired + ' hours' + (svc.eventsRequired > 0 ? ' and ' + svc.distinctEvents + ' of ' + svc.eventsRequired + ' events' : '') + '.');
    if (add('pdHours', 'PD') > before2 && pd.applies && C.owesPd(person, all.term, all.settings)) end.push('PD so far: ' + pd.approvedHours + ' of ' + pd.hoursRequired + ' hours.');
    return items.length ? { title: 'Service and PD hours', about: 'hours', items: items, end: end.join(' ') } : null;
  }

  function moneyNews(before, now, all, today) {
    var led = now.facts.ledger || {}, items = [], fresh = keys(led).filter(function (id) { return !own(before.seen, 'ledger:' + id) && led[id] && led[id].type; }), gone = {};
    // Entered and taken back between two emails: neither is news.
    fresh.forEach(function (id) { var r = led[id].reverses; if (led[id].type === 'reversal' && fresh.indexOf(r) !== -1) gone[id] = gone[r] = true; });
    fresh.filter(function (id) { return !gone[id]; }).sort(function (a, b) { return String(led[a].date || '').localeCompare(String(led[b].date || '')); }).forEach(function (id) {
      var e = led[id], c = led[e.chargeId] || {}, item = str(c.item) || 'a charge', amount = Number(e.amount) || 0;
      if (e.type === 'charge') items.push('Charged: ' + (str(e.item) || 'a charge') + ', ' + C.money(amount) + (day(e.dueDate, today) ? ', due ' + day(e.dueDate, today) : '') + '.');
      else if (e.type === 'payment') items.push('Payment recorded: ' + C.money(amount) + ' for ' + item + '. Thank you.');
      else if (e.type === 'waiver') items.push('Waived: ' + (amount ? C.money(amount) + ' of ' : 'the rest of ') + item + '.');
      else if (e.type === 'plan') items.push('Payment plan for ' + item + (day(e.planDueDate, today) ? ', to be paid by ' + day(e.planDueDate, today) : '') + '.');
      else if (e.type === 'carried') items.push('Moved to ' + (C.termName(e.carriedTo) || 'the next semester') + ': what you still owe for ' + item + '.');
      else if (e.type === 'reversal') { var x = led[e.reverses] || {}; items.push('Taken back: ' + (x.type === 'charge' ? 'the charge ' + (str(x.item) || '') : 'a ' + (x.type || 'entry') + ' for ' + (str((led[x.chargeId] || {}).item) || 'a charge')).trim() + (x.amount ? ', ' + C.money(x.amount) : '') + '.'); }
    });
    now.led.charges.forEach(function (c) {
      var fee = now.told.fees[c.key] || 0, was = before.fees[c.key] || 0;
      if (fee > was + 0.005 && !c.settled) items.push('Late fee on ' + str(c.item) + ': ' + C.money(fee) + ' so far' + (was ? ' (it was ' + C.money(was) + ')' : '') + '.');
    });
    return items.length ? { title: 'Dues and payments', about: 'dues', items: items, end: now.led.balance > 0.005 ? 'You owe ' + C.money(now.led.balance) + ' now.' : 'You owe nothing now.' } : null;
  }

  // ── Reminders ──

  /** A charge comes up twice: once in the week before it is due, once when it is late. Each is marked, so a day the script did not run is made up for. */
  function duesReminder(now, sent, today) {
    var items = [];
    now.led.charges.forEach(function (c) {
      var due = c.onPlan ? c.planDueDate : c.dueDate, left = due ? C.daysBetween(today, due) : NaN, mark = c.key + ':' + due;
      if (!(c.owed > 0.005) || c.feeOnly) return;
      if (left >= 0 && left <= DUES_AHEAD && !own(sent, 'due:' + mark)) {
        sent['due:' + mark] = 1; items.push(str(c.item) + ': ' + C.money(c.owed) + ' is due ' + day(due, today) + (left === 0 ? ', today' : left === 1 ? ', tomorrow' : ', in ' + left + ' days') + '.');
      } else if (c.isLate && !own(sent, 'late:' + mark)) {
        sent['late:' + mark] = 1; items.push(str(c.item) + ' was due ' + day(due, today) + '. You owe ' + C.money(c.owed) + ' for it' + (c.lateFee > 0.005 ? ', with ' + C.money(c.lateFee) + ' in late fees' : '') + (c.accruesLate ? '. The late fee grows every week until it is paid' : '') + '.');
      }
    });
    return items.length ? { title: 'Dues', about: 'dues due', items: items, end: 'Paid already? Tell the Treasurer: payments are entered by hand.' } : null;
  }

  function updateReminder(uid, person, all, sent, today, nowMs) {
    var term = C.openUpdateTerm(all.updateWindows, nowMs), w = term && all.updateWindows[term];
    if (!term || !C.mustSendUpdate(person, w, at(all.updates, term, uid), nowMs)) return null;
    var had = sent.update && sent.update.term === term ? sent.update.day : null, closes = typeof w.closesAtMs === 'number' ? C.ymd(new Date(w.closesAtMs)) : null;
    var lastDay = !!closes && C.daysBetween(today, closes) <= 1 && !(had && C.daysBetween(had, closes) <= 1);   // the day before, or the day itself when that one did not run
    if (!lastDay && !(had ? C.daysBetween(had, today) >= UPDATE_AGAIN : C.daysBetween(C.ymd(new Date(w.opensAtMs)), today) >= UPDATE_FIRST)) return null;
    sent.update = { term: term, day: today };
    return { title: C.termName(term) + ' update', about: 'update', link: ['Send your update', 'update'],
      items: ['You have not sent your update for ' + C.termName(term) + ' yet. It takes a few minutes' + (closes ? ', and it closes ' + day(closes, today) : '') + '.'] };
  }

  /** Whose job a queue is: the positions named above, else every position that is not exec (exec holds every capability). */
  function reviews(person, queue, settings) {
    var defs = C.withDefaults(settings).positions;
    return keys(person.positions).some(function (p) {
      if (!person.positions[p] || !defs[p]) return false;
      return queue.positions ? queue.positions.indexOf(p) !== -1 : !!(defs[p].perms || {})[queue.perm] && C.positionGroup(defs[p]) !== 'officer';
    });
  }

  function waitingReminder(person, all, sent, today) {
    if (sent.waiting === today) return null;
    var links = [], items = QUEUES.filter(function (q) { return reviews(person, q, all.settings); }).map(function (q) {
      var n = C.pendingCount(all[q.node]) + (q.before ? C.pendingCount((all.before || {})[q.node]) : 0);
      if (n) links.push(q);
      return n ? plural(n, q.one, q.many) + ' to review.' : '';
    }).filter(Boolean);
    if (!items.length) return null;
    sent.waiting = today;
    return { title: 'Waiting for you', about: 'reviews', items: items, link: links.length === 1 ? ['Review ' + (links[0].many), links[0].page] : ['Open the portal', ''] };
  }

  // ── The email ──

  function cap(s) { return C.cap(s); }

  function subject(sections) {
    var about = sections.map(function (s) { return s.about; });
    if (about.length === 1) {
      return { demerits: 'Your demerits changed', excuses: 'Your excuse was decided', hours: 'Your hours were reviewed', dues: 'Your dues changed', 'dues due': 'Your dues', update: 'Send your ' + sections[0].title, reviews: 'Entries are waiting for your review' }[about[0]];
    }
    if (about.indexOf('reviews') !== -1 || about.indexOf('update') !== -1 || about.indexOf('dues due') !== -1) return 'From the Brother Portal: ' + about.map(function (a) { return a === 'dues due' ? 'dues' : a; }).filter(function (a, i, l) { return l.indexOf(a) === i; }).join(', ');
    return 'What changed: ' + about.join(', ');
  }

  /** { subject, text, html }. Mail programs drop style sheets, so every style is on its element. The subject never says a number: it shows on a locked phone. */
  function email(name, sections) {
    var esc = C.esc, FONT = 'font-family:Arial,Helvetica,sans-serif;color:#2b2320;word-break:break-word;overflow-wrap:anywhere;', first = str(name).split(' ')[0], t = ['Hi ' + (first || 'brother') + ','], h = p(esc(t[0]));
    function p(html, more) { return '<p style="' + FONT + 'margin:0 0 8px;font-size:15px;line-height:1.5;' + (more || '') + '">' + html + '</p>'; }
    function a(page, label) { return '<a href="' + esc(PORTAL + page) + '" style="color:#8b0000;">' + esc(label) + '</a>'; }
    sections.forEach(function (s) {
      t.push('', s.title.toUpperCase()); h += '<h2 style="' + FONT + 'margin:24px 0 8px;padding-bottom:5px;border-bottom:2px solid #8b0000;font-size:17px;line-height:1.3;color:#8b0000;">' + esc(s.title) + '</h2>';
      h += '<ul style="margin:0 0 8px;padding-left:22px;">' + s.items.map(function (i) { t.push('- ' + i); return '<li style="' + FONT + 'margin:0 0 5px;font-size:15px;line-height:1.5;">' + esc(i) + '</li>'; }).join('') + '</ul>';
      if (s.end) { t.push(s.end); h += p('<strong>' + esc(s.end) + '</strong>'); }
      if (s.link) { t.push(s.link[0] + ': ' + PORTAL + s.link[1]); h += p(a(s.link[1], s.link[0])); }
    });
    t.push('', 'Your record: ' + PORTAL + 'tracker', 'Something wrong? Reply to this email.');
    h += '<div style="margin-top:24px;padding-top:12px;border-top:1px solid #ddd3c8;">' + p(a('tracker', 'Your record on the portal')) + p('Something wrong? Reply to this email.', 'color:#5f5550;') + '</div>';
    return { subject: subject(sections), text: t.join('\n'), html: '<div style="max-width:600px;margin:0 auto;padding:8px 4px;">' + h + '</div>' };
  }

  /**
   * Today's emails. all: { term, settings (for that term, OpsCore.termSettings), users, events, attendance, excuses, adjustments, rollover, ledger, service, pdHours,
   * standing (each the node of that term), before: { service, pdHours } of the term before, updateWindows, updates }.
   * today 'YYYY-MM-DD', nowMs the same moment. told: uid -> what plan() gave back for that brother last time. on: { kind: false } switches a kind off.
   * late: { uid: true } (may be left out): who was not reached on the day of the changes email. For them today is that day.
   * -> { mails: [{ uid, to, kinds, subject, text, html, told }], start: { uid: told } }. Save a mail's told only after it went out, and start's at once:
   * a brother seen for the first time gets a starting point and no email about what is already there.
   */
  function plan(all, today, nowMs, told, on, late) {
    if (!all || !C.TERM_RE.test(String(all.term)) || !all.settings || !all.users) throw new Error('plan: the semester, the settings and the brothers are needed');
    var weekday = C.toDate(today).getDay(), out = { mails: [], start: {} };
    function wants(kind) { return !(on && on[kind] === false); }
    keys(all.users).forEach(function (uid) {
      var u = all.users[uid] || {}, to = str(u.email, 254), had = told && told[uid];
      if (!own(MAIL_TO, u.status) || u.role === 'pending' || !to) return;
      var now = stand(uid, u, all, today), sections = [], kinds = [];
      function add(kind, list) { list = list.filter(Boolean); if (list.length) { kinds.push(kind); sections = sections.concat(list); } }
      if (!had) {
        duesReminder(now, now.told.sent, today);
        now.told.sent.update = { term: C.openUpdateTerm(all.updateWindows, nowMs) || '', day: today };
        out.start[uid] = now.told;
        return;
      }
      var sent = JSON.parse(JSON.stringify(had.sent || {})), next = had, before = { total: 0, lines: {}, seen: {}, fees: {} };
      if (had.term === all.term) ['total', 'lines', 'seen', 'fees'].forEach(function (k) { if (had[k]) before[k] = had[k]; });   // a new semester starts from nothing: what was carried in is news
      if ((weekday === DAYS.changes || own(late, uid)) && wants('changes')) {
        add('changes', [demeritNews(before, now, all, today), excuseNews(before, now, all, today), hourNews(before, now, all, today, u), moneyNews(before, now, all, today)]);
        next = now.told;
      }
      if (wants('dues')) add('dues', [duesReminder(now, sent, today)]);
      if (wants('update')) add('update', [updateReminder(uid, u, all, sent, today, nowMs)]);
      if (weekday === DAYS.waiting && wants('waiting')) add('waiting', [waitingReminder(u, all, sent, today)]);
      if (!sections.length) return;
      var mail = email(u.name, sections);
      out.mails.push({ uid: uid, to: to, kinds: kinds, subject: mail.subject, text: mail.text, html: mail.html, told: { term: next.term, total: next.total, lines: next.lines, seen: next.seen, fees: next.fees, sent: sent } });
    });
    return out;
  }

  global.MailCore = { plan: plan, KINDS: KINDS, DAYS: DAYS };
})(typeof window !== 'undefined' ? window : this);
