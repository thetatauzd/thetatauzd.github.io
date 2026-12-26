/**
 * The line under the home page photo: when the next rush is, or that rush is open. It follows the same
 * setting as the Rush page: what admins save on the portal's Website page (site/rush) wins over
 * js/rush-config.js, except a rush that is over (RUSH_DATES.asOf). With no JavaScript the line typed in index.html stays.
 */
(function () {
  var text = document.getElementById('rush-strip'), link = document.getElementById('rush-strip-link');
  if (!text || !link) return;
  function show(c) {
    if (c.isOpen === true) { text.textContent = (c.rushTitle || 'Rush') + ' is open now.'; link.textContent = 'See the schedule'; }
    else if (c.nextSemester) { text.textContent = 'Next rush: ' + c.nextSemester + '.'; link.textContent = 'How to rush'; }
  }
  show(window.RUSH_CONFIG || {});
  if (!window.fetch) return;
  fetch('https://thetatauzd-2ab25-default-rtdb.firebaseio.com/site/rush.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (saved) { if (saved && typeof saved.isOpen === 'boolean') show(window.RUSH_DATES.asOf(saved)); })
    .catch(function () {});
})();
