# The semester switch without the owner: design

Approved by the owner on 2026-12-25. Must be live before Spring 2027 is started (first chapter January 10 or 17, 2027).

## What he asked for
1. Whoever pledged in the last semester starts the next one at 0 demerits, whatever happened.
2. Pledges who are initiated late (they pledged in the fall, their initiation is in January) are regular brothers in the
   spring: brother dues, 12 service hours (4 internal, 8 external), PD hours. They count as having pledged in the fall.
3. Semester codes fill themselves in: F26, S27, F27, S28, F28. Nobody types one.
4. Exec runs Semester Setup without him, so the page itself has to stop mistakes.

An audit played four switches on the real pages with the real rules. Its findings are the reason for the rest of this list.

## A. Who pledged when (`ops-core.js`, `ops-db.js`, `admin.js`)
- `OpsCore.pledgedInAfter(cur, patch, current)` takes one more value: the semester before the current one (`prevTerm`).
  Still refused: any other term, a later one, junk. A pledge made active without a value still gets the current term.
- With `pledgedIn` = last semester a brother is on brother rules now (`pledgeRules` is false), so nothing else has to change
  for dues, service hours, PD hours or the roll-over into the semester after.
- **Pledge to Active on User Management.** The status list of a pledge has two entries in place of "Active":
  "Active, pledged Spring 2027" and "Active, pledged Fall 2026 (initiated late)", with the names of the current and the last
  semester. The confirm text says what each means in one or two sentences. For the late one also: "Charge their dues on the
  Treasurer page, under Charge people you pick."
- **Approving a sign-up.** "Approve as" has no answer chosen for anyone who asks to be a brother: "Choose…", "Brother, pledged
  before Fall 2026", "New brother, pledged Fall 2026", "New brother, pledged Spring 2026 (initiated late)", "Pledge",
  "Alumnus" (names from the current semester). Approve without an answer says to choose first and saves nothing. Someone who
  asked for Pledge or Alumnus still starts on that answer. What they asked for stays visible.
- **The last admin stays.** A save on User Management that would leave the portal with no admin (positions, status, admin taken
  away, or the account deleted) is refused with a sentence that says to make another person an admin first
  (`OpsCore.adminsAfter`, as Start does).
- **"Pledged in"** offers none, the current semester and the last one, plus a stored older one so that it still shows. Shown as
  names (Fall 2026), stored as codes.
- **Setting it to the last semester after that semester was closed** also, in the same update (`saveUser`'s `extra`):
  - a roll-over they were given is set to 0 with a note that says why, so rule 1 holds afterwards too. The confirm says so
    ("They carried 18 demerits into Spring 2027. That is set to 0.");
  - they are added to the closed semester's own list of pledges (`terms/{t}/pnm/{uid}`), because closed semesters go by that
    list, so their Fall 2026 page asks for pledge hours.
  Both only if the published rules allow it for whoever may use User Management. If one is refused by the rules file, leave
  that part out, say so on the page, and report it. No rule is changed for this.

## B. Semester Setup (`semester.html`, `semester.js`, `ops-core.js`)
- **The next semester is not typed.** The page shows "Spring 2027 (S27)" from `nextTerm(current)` and `termName`; the code box
  and the label box are gone, and `terms/{id}/label` is the name. `startConflict` also refuses anything but the next semester,
  as its last check, so an old open tab cannot do it either.
- **Dates.** The start has to lie in the semester being started (January to May, August to December), the end after the start
  and in the same half year, the dues date after today and not before the start of the month in which the semester starts. A
  refusal says which date and why. Starts and Ends start on sensible days that are plainly a suggestion to check. Dues due starts
  empty (changed after the review: late fees count from it, and the real day comes with the national invoice). A date in the skipped
  weeks box that cannot be read is named.
- **"Change the dates"** for the current semester: start and end, for whoever may write `terms` under the present rules, with
  the same checks and a line in the change log. If the rules do not allow it, leave it out and report it.
- **Start never uses old numbers.** The roll-overs are worked out by one shared function, in Preview and again in Start from
  records read at that moment. Any difference in people or points stops Start with the text that asks for a new Preview.
- **The preview names people**, in this order, each group only when it has someone:
  1. "Start at 0: pledged Fall 2026": everyone on pledge rules in the closing semester who is a brother now.
  2. "Still pledges": everyone who stays a pledge. Initiated already: make them Active first. Initiated later: make them
     Active then and choose "initiated late". Do not charge them PNM dues again.
  3. "Carry demerits in": as now, with the hours still waiting beside the name ("10 h, 2 h waiting"), those people first, and
     for an admin a button "Pledged Fall 2026: start at 0" that sets Pledged in and makes the preview again.
  4. "Alumni who still have access": everyone who becomes Alumni at Start and holds a position or is an admin, with a link to
     User Management. Nothing is removed automatically.
- **One person left out.** Each name in "Carry demerits in" has a tick, on at first. Taken off, that person carries nothing, the
  confirm says how many were left out, and the change log says so by count. A row says when someone was not Active for part of
  the closing semester ("Co-op until Dec 20"), from their status history: they may not have owed the hours. It is never
  decided for the officer.
- **More that is still open**, in the list the preview already has: events of the closing semester that have passed and have
  no saved roll (they are lost for good at Start), and an update window for the new semester that was never opened, or that
  nobody has answered.
- **Roll-over box not ticked**: the preview, the confirm and the change log all say that nobody carries demerits in, and the
  log counts what was really written.
- The question before Start says plainly that it cannot be undone.
- The page's own checklist and help text match all of this and stay short.

## C. Pages left open over a switch (`ops-db.js` and the pages that save)
- `PortalOps.requireSameTerm(term)`: reads `settings/currentTerm` right before a save and rejects with "Spring 2027 has started.
  Reload this page, then send it again." when it is not the semester the page was loaded with. A save that is meant for a
  closed semester (an officer who picked an older one on purpose) is not stopped.
- Used by: `excuse.js`, `log-service.js`, `log-pd.js`, `attendance.js`, `standards-board.js`, `treasurer.js`, and
  `service.js`, `pd-hours.js` where they add something for the current semester. `brother-updates.js` keeps its own check or
  uses this one. What was typed stays on the screen; an unsaved roll on the phone stays under its own semester.
- Half demerits: roll-over edits, adjustments and buy-outs take 4.5 (two decimals), not 4.

## D. Semesters in other places
- **Reminder**: from January 1 and August 1 until the new semester is started, whoever may start it sees one line on portal
  Home, with a link: "Spring 2027 has not been started yet." Semester Setup says the same. Nobody else sees it.
- **Rush line** (`js/rush-config.js` and what reads it): the next rush is worked out from the date (spring until the end of
  January, fall until the end of September, then spring), so the public pages never advertise one that is over. A semester
  saved on the Website page that has passed counts as empty. **Today every public page must read exactly as it does now**
  ("Next rush: Spring 2027").
- **Website page**: boxes and hints use the computed semester. The button and the built-in list "Start from the Fall 2026 cards"
  go away if nothing else uses them; the public page's own fallback cards stay hidden for any other semester, as now.
- Examples in gray (`marshal.html`, `update.html`, `newsletters-admin.html`, `site-admin.html`) come from the current semester
  or name none. Names (Fall 2026) instead of codes wherever a brother or officer reads a sentence. The voting pages
  (`standards.html`, `standards.js`) are left alone.
- Not touched, because they are real start dates: `kindsFrom`, `pd.fromTerm`, `PLEDGE_HOURS_ELSEWHERE`, `SITE_FIRST_TERM`, the first
  semester of the leaderboards and of the minutes.

## Rules of the build
- No change to `firebase-database.rules.json`, to voting, or to how a demerit total is computed. `scripts/totals-check-tests.js` and
  every F26 total stay as they are.
- Every rule above gets a test that fails without it. ES5 only. Texts are short, plain, without slang and without em dashes,
  and say "they" for a person. Phones: 16px inputs, 44px taps, no sideways scroll at 375.
- Tests use invented names. The repository is public.
- Cache number 95 on every portal page.
