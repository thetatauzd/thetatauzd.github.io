/**
 * Coming up, on every brother's Home: the next dates and the forms due soon, from the chapter minutes of this semester
 * (minutes/{term}). Not for pledges, who cannot read the minutes. Nothing shows when there is nothing to come or
 * the minutes cannot be read, so the rest of Home never waits for it or depends on it.
 */
(function (global) {
  'use strict';
  var MEETINGS = 4, DATES = 6, FORMS = 4;   // the newest minutes read (their keys are in the order they were started), and the most lines shown

  /** { dates, forms, more } to show today, all: minutes by key. */
  function next(all, today) {
    var M = global.MinutesCore, dates = M.comingUp(all, today), forms = M.dueSoon(all, today);
    return { dates: dates.slice(0, DATES), more: Math.max(0, dates.length - DATES) + Math.max(0, forms.length - FORMS), forms: forms.slice(0, FORMS).map(function (l) { return { label: l.label || l.url, url: l.url, due: 'due ' + M.dayLabel(l.due) }; }) };
  }

  function render(profile) {
    if (!global.PortalAuth.canReadMinutes(profile)) return Promise.resolve();
    var ops = global.PortalOps, card = document.getElementById('next-card');
    return ops.loadSettings().then(function () {
      return ops.db.ref('minutes/' + ops.currentTerm()).orderByKey().limitToLast(MEETINGS).once('value');
    }).then(function (s) {
      var n = next(s.val() || {}, global.OpsCore.ymd(new Date())), M = global.MinutesCore;
      if (!n.dates.length && !n.forms.length) return;
      document.getElementById('next-list').innerHTML = (n.dates.length ? M.datesHtml(n.dates) : '') + (n.forms.length ? '<h3>Forms due</h3>' + M.linksHtml(n.forms) : '');   // both escape what the minutes say
      document.getElementById('next-all').textContent = n.more ? 'See ' + n.more + ' more in the chapter minutes' : 'Read the chapter minutes';
      card.classList.remove('hidden');
    }).catch(function (err) { console.error('Coming up:', err); });
  }

  global.PortalHomeNext = { next: next, render: render };
})(typeof window !== 'undefined' ? window : this);
