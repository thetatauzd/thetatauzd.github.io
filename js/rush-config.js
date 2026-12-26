/**
 * When the next rush is, and what the Rush page and the home page show until the portal answers. Admins run the rush
 * page from the portal: Admin → Website saves to the database, and whatever is saved there wins over this file. This
 * file is used only when nothing is saved there yet, or the database cannot be reached.
 *
 * Nobody types the semester: it is worked out from the date (RUSH_DATES.next).
 *
 * To open rush from this file, because the Website page cannot be used: set isOpen to true, type the semester into
 * rushTitle ("Spring 2028 Rush") and set rushLinkUrl to the NEW GroupMe invite ("" hides the join button).
 * - staticCardsSemester: the semester of the poster and cards checked into rush.html
 *   (Images/rush/f26/). They show only while the open title names this semester, so last
 *   semester's dates never appear under a new title. Change it when you swap those files.
 * - interestFormUrl: a Google Form (name, email, major, year) shown in the closed banner all
 *   year so people can sign up before rush starts. "" hides it.
 */
(function (global) {
  'use strict';

  /** The semester of the next rush: spring until the end of January, fall until the end of September, then spring again. */
  function next(today) {
    var d = today || new Date(), year = d.getFullYear(), month = d.getMonth();
    return month < 1 ? 'Spring ' + year : month < 9 ? 'Fall ' + year : 'Spring ' + (year + 1);
  }

  /**
   * True when this text names a semester ("Spring 2027 Rush") whose rush is over: from February for spring, from October
   * for fall. open: a rush that is open now has one month more, because its last evenings can be in the next month
   * (February 1 and 2 in 2027). A text without a semester is never over.
   */
  function over(text, today, open) {
    var m = /\b(spring|fall)\s+(20\d\d)\b/i.exec(String(text || '')), d = today || new Date();
    if (!m) return false;
    return (d.getFullYear() - Number(m[2])) * 12 + d.getMonth() > (m[1].toLowerCase() === 'spring' ? 0 : 8) + (open ? 1 : 0);
  }

  /** What admins saved (site/rush), as it counts today: a rush that is over is not open, and a semester that is over is empty, so the next one takes its place. */
  function asOf(saved, today) {
    var out = {}, k;
    for (k in saved) out[k] = saved[k];
    if (out.isOpen === true && over(out.rushTitle, today, true)) out.isOpen = false;
    if (!out.nextSemester || over(out.nextSemester, today)) out.nextSemester = next(today);
    if (out.isOpen !== true && over(out.rushTitle, today)) out.rushTitle = next(today) + ' Rush';
    return out;
  }

  global.RUSH_DATES = { next: next, over: over, asOf: asOf };
})(window);

window.RUSH_CONFIG = {
  /** true = show the schedule, signup and GroupMe; false = the "Next rush" lines */
  isOpen: false,

  /** Shown when closed: "Next rush: " + this */
  nextSemester: RUSH_DATES.next(),

  /** When open: main rush heading */
  rushTitle: RUSH_DATES.next() + " Rush",

  /** When open: line under the title */
  ctaLine: "Join the Rush GroupMe to keep up with every event.",

  /** When open: the current GroupMe invite. "" hides the button. Replace every semester. */
  rushLinkUrl: "",

  /** All year: interest-list Google Form. "" hides the button. */
  interestFormUrl: "",

  /** The semester of the poster and cards checked into rush.html. */
  staticCardsSemester: "Fall 2026"
};
