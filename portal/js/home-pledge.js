/**
 * Home for a pledge (index.html): the weekly form with every week that is open and not sent, the next day of the class, his numbers,
 * what the Marshal wrote about the semester and the PD project, all dates and the links. In place of the brothers' standing and the chapter calendar. The numbers come from
 * PledgeCore, the same as on the Pledge dashboard.
 */
(function (global) {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

  function row(list, label, value, cls) {
    var li = el('li', 'ledger-row ledger-row--wrap' + (cls ? ' ' + cls : ''));
    li.appendChild(el('span', 'ledger-label', label)); li.appendChild(el('span', 'ledger-leader')); li.appendChild(el('span', 'ledger-value', value));
    list.appendChild(li);
  }

  function renderWeeks(d, t, today) {
    var P = global.PledgeCore, open = P.fillable(d.cls, d.forms, today), first = P.weeks(d.cls)[0], now = open.filter(function (w) { return w.from <= today && today <= w.to; })[0];
    function sent(w) { return t.weeks.filter(function (x) { return x.key === w.key; })[0].sent; }
    function note(node, w) { node.textContent = sent(w) === null ? 'Not sent yet' : 'Sent ' + P.say(sent(w)); node.className = 'chair-page-note' + (sent(w) === null ? ' waiting' : ''); }
    if (now) { $('week-now').textContent = 'This week, ' + P.span(now); note($('week-now-note'), now); }
    else $('week-now-note').textContent = first && today < first.from ? 'Starts ' + P.say(first.from) : '';
    $('week-missed').textContent = '';
    open.filter(function (w) { return w !== now && sent(w) === null; }).reverse().forEach(function (w) {   // the oldest first
      var a = el('a', 'chair-page'), n = el('span'), arrow = el('span', 'chair-page-arrow');
      a.href = 'pledge-week?week=' + w.key; a.appendChild(el('span', '', P.span(w))); note(n, w); a.appendChild(n); arrow.setAttribute('aria-hidden', 'true'); a.appendChild(arrow);
      $('week-missed').appendChild(a);
    });
  }

  function renderNext(d, due, today) {
    var P = global.PledgeCore, C = global.OpsCore, box = $('class-next'), next = d.cls && P.nextDate(d.cls, today), pay = d.cls && due && P.nextPayment(d.cls, due.paid);
    box.textContent = '';
    function line(text, cls) { if (text) box.appendChild(el('p', cls || '', text)); }
    if (!d.cls) line('You are not in a pledge class yet. The Marshal, the Pledge Aunt or the Pledge Uncle puts you in it.');
    else if (!next) line(P.dates(d.cls).some(function (r) { return !r.date; }) ? 'The next date is not set yet.' : 'No more dates.');
    else {
      line(next.title, 'class-next-title');
      line(P.about(d.cls, next).when);
      line(P.about(d.cls, next).note);
      line('Can\u2019t come, or coming late? Tell the Marshal as soon as you know.');
    }
    if (pay) line(next && pay.date === next.date ? 'Bring ' + C.money(pay.amount) + '.' : C.money(pay.amount) + (pay.date < today ? ' was due ' : ' is due ') + P.say(pay.date) + '.', 'class-next-pay');
    show('class-next-card', true);
  }

  function renderNumbers(d, t, due) {
    var C = global.OpsCore, P = global.PledgeCore, grid = $('pledge-grid'), svc = C.serviceSummary(d.service, d.settings, { pnm: true, term: d.term }), met = P.meetings(d.cls, d.marks);
    function of(x) { return x.need ? x.have + ' of ' + x.need : String(x.have); }
    grid.textContent = '';
    if (d.cls) {
      row(grid, 'Coffee chats with brothers', of(t.brothers));
      row(grid, 'Coffee chats with exec', of(t.exec));
      row(grid, 'Coffee chats with alumni', of(t.alumni));
      row(grid, 'Events', String(t.events.have));
    }
    row(grid, 'Service hours', svc.approvedHours + ' of ' + svc.hoursRequired + (svc.pendingHours ? ', ' + svc.pendingHours + ' waiting' : ''));
    if (svc.internalRequired) row(grid, 'Internal service hours', svc.internalHours + ' of ' + svc.internalRequired);
    if (svc.eventsRequired) row(grid, 'Different service events', svc.distinctEvents + ' of ' + svc.eventsRequired);
    if (met.of) row(grid, 'Meetings', met.have + ' of ' + met.of + (met.text ? ', ' + met.text : ''));
    if (due) row(grid, 'Paid', C.money(due.paid) + ' of ' + C.money(due.amount) + (due.late ? ', ' + C.money(due.late) + ' late fee' : ''), due.late ? 'stat-owing' : '');
    grid.classList.remove('hidden');
  }

  function renderTexts(d) {
    ['overview', 'project'].forEach(function (k) {
      var text = d.cls && typeof d.cls[k] === 'string' ? d.cls[k].trim() : '';
      $('class-' + k).textContent = text; show('class-' + k + '-card', !!text);
    });
  }

  function renderDates(d, today) {
    var P = global.PledgeCore, C = global.OpsCore, all = d.cls ? P.dates(d.cls) : [], list = d.cls ? P.links(d.cls) : [];
    $('class-dates').textContent = ''; $('class-links').textContent = '';
    all.forEach(function (r) { row($('class-dates'), r.title + (r.pay ? ' (' + C.money(r.pay) + ')' : ''), r.date ? P.say(r.date) : 'Not set yet', r.date && r.date < today ? 'is-past' : ''); });
    list.forEach(function (l) { var a = el('a'); a.href = l.url; a.target = '_blank'; a.rel = 'noopener'; a.appendChild(el('span', '', l.label)); $('class-links').appendChild(a); });
    show('class-dates-card', all.length > 0); show('class-links-card', list.length > 0);
  }

  function render(profile) {
    var status = $('stat-status');
    show('calendar-card', false); show('week-form-card', true);
    status.textContent = 'Loading\u2026';
    return global.PledgeDb.mine(profile.uid).then(function (d) {
      var C = global.OpsCore, P = global.PledgeCore, today = C.ymd(new Date());
      var t = P.totals({ cls: d.cls, forms: d.forms, answers: d.answers, directory: d.directory, settings: d.settings, today: today });
      var due = d.cls && d.ledger ? P.dues(C.ledgerSummary(d.ledger, d.settings), d.settings) : null;
      renderWeeks(d, t, today); renderNext(d, due, today); renderNumbers(d, t, due); renderTexts(d); renderDates(d, today);
      $('greeting-term').textContent = (d.cls && d.cls.label) || C.termName(d.term) + ' \u00b7 Pledge';
      status.textContent = '';
    }).catch(function (err) {
      console.error('The pledge Home could not be loaded', err);
      status.textContent = 'Your numbers could not be loaded. Reload the page.';
      status.className = 'status-line error';
    });
  }

  global.PortalHomePledge = { render: render };
})(typeof window !== 'undefined' ? window : this);
