/**
 * Chapter numbers used on the public pages. The members, brothers, service hours and GPA come from the Brother
 * Portal: exec opening the portal recounts them once a day and saves the totals to site/stats (portal/js/ops-db.js,
 * updateSiteNumbers), which this file reads. The values typed here, and the same ones in the HTML, are what shows
 * until that answer arrives or when it can't be read. The other values (charter date, K-12 students) are typed only.
 *
 * Any element with data-stat="key" gets the value as its text.
 */
(function (global) {
  'use strict';

  var CHARTERED = '2011-02-05';

  var STATS = {
    charteredText: 'February 5, 2011',
    brothersAllTime: '520+',          // family tree, 2026-12-22: 523 initiated
    activeMembers: '87',              // portal, 2026-12-25, the Fall 2026 class included
    serviceHoursSince2026: '2,000+',  // portal, 2026-12-25. Spring 2026: 911.5, Fall 2026: 1,134
    serviceHoursLatest: '1,134',
    serviceHoursLatestTerm: 'Fall 2026',
    studentsReached: '1,000+',        // K-12 students at STEM Extravaganza 2026
    studentsReachedEvent: 'STEM Extravaganza 2026',
    averageGpa: '3.8'                 // portal, 2026-12-22: 3.79 over 59 actives
  };

  /** Whole years since the charter date (15 on Feb 5, 2026 and after, until Feb 5, 2027). */
  function yearsAtUSC(today) {
    var now = today || new Date();
    var parts = CHARTERED.split('-');
    var charter = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var years = now.getFullYear() - charter.getFullYear();
    var beforeAnniversary = now.getMonth() < charter.getMonth() ||
      (now.getMonth() === charter.getMonth() && now.getDate() < charter.getDate());
    if (beforeAnniversary) years -= 1;
    return years;
  }

  STATS.yearsAtUSC = String(yearsAtUSC());
  STATS.chartered = CHARTERED;

  function fill() {
    var els = document.querySelectorAll('[data-stat]');
    for (var i = 0; i < els.length; i++) {
      var key = els[i].getAttribute('data-stat');
      if (STATS[key] != null) els[i].textContent = STATS[key];
    }
  }

  global.SITE_STATS = STATS;
  global.SITE_STATS.yearsSince = yearsAtUSC;

  function commas(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, ','); }
  /** A whole number rounded down to the step, with a plus: 523 -> 520+, 1758 -> 1,750+. */
  function atLeast(n, step) { return commas(Math.floor(n / step) * step) + '+'; }
  function isNum(n, min) { return typeof n === 'number' && isFinite(n) && n >= min; }

  /** Puts the portal's totals over the typed ones. Anything missing or odd keeps the typed value. */
  function use(saved) {
    if (!saved || typeof saved !== 'object') return;
    if (isNum(saved.activeMembers, 20)) STATS.activeMembers = commas(Math.floor(saved.activeMembers));
    if (isNum(saved.brothersAllTime, 500)) STATS.brothersAllTime = atLeast(saved.brothersAllTime, 10);
    if (isNum(saved.serviceHoursSince2026, 900)) STATS.serviceHoursSince2026 = atLeast(saved.serviceHoursSince2026, 50);
    if (isNum(saved.serviceHoursLatest, 1) && /^(Fall|Spring) 20\d\d$/.test(saved.serviceHoursLatestTerm)) {
      STATS.serviceHoursLatest = commas(Math.floor(saved.serviceHoursLatest));
      STATS.serviceHoursLatestTerm = saved.serviceHoursLatestTerm;
    }
    if (isNum(saved.averageGpa, 2) && saved.averageGpa <= 4) STATS.averageGpa = saved.averageGpa.toFixed(1);
  }

  function start() {
    fill();
    if (!global.fetch || !document.querySelector('[data-stat]')) return;
    global.fetch('https://thetatauzd-2ab25-default-rtdb.firebaseio.com/site/stats.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (saved) { use(saved); fill(); })
      .catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
