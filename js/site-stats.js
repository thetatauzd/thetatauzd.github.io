/**
 * Chapter numbers used on the public pages. Edit the values here and every
 * page updates. Sources: the Brother Portal (members, service hours, GPA), the family tree
 * roll numbers and the STEM Extravaganza count. Update once a semester.
 *
 * Any element with data-stat="key" gets the value as its text. The numbers
 * are also typed into the HTML as a fallback; this file wins.
 */
(function (global) {
  'use strict';

  var CHARTERED = '2011-02-05';

  var STATS = {
    charteredText: 'February 5, 2011',
    brothersAllTime: '520+',          // family tree, 2026-12-22: 523 initiated
    activeMembers: '88',              // portal, 2026-12-22, the Fall 2026 class included
    serviceHoursSince2026: '1,750+',  // Spring 2026: 911.5, Fall 2026: 847
    serviceHoursLatest: '847',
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
  else fill();
})(window);
