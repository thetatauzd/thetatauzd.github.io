# Semester checklist

File locations (old tracker sheets, Budget, form responses, Apps Script projects): exec Drive →
"Portal handoff: file locations". Ask the Technology Chair for access.

The same steps, shorter: portal → Officer tools → Officer help → Start a new semester. Every step ticks itself
off there or says what is left ("3 of 88 sent"); Preview on Semester Setup shows the same with the names of the events.

Do the first three parts in this order. Semester Setup says by itself when a semester still has to be started (from January 1 and
August 1), which one is next, and in its preview what is still open and what Start will change. The examples below are the start
of Spring 2027; the pages name the right semesters themselves.

## Finalize the old semester, then the brother updates
1. **Semester Setup → Finalize** card (settings capability): from two weeks before the last day on, once every service and PD hour is decided, press
   **Finalize the semester**. Nobody can send hours for the old semester any more, and the update window opens. The new semester is started later.
   Only to open the updates on another day, use the **Brother updates** card: **Open the window**. Brothers are asked from
   the day in **Opens on** (filled in with today in December and July; pick a later day if you want). Once it is open the box shows its day and the button says **Change the
   opening day**: never move an open window to a later day, it stops the window until then. Do it BEFORE Start: the card opens only the window of the semester after
   the current one, so once a semester has started its window can no longer be opened. Every Active, Co-op and Abroad
   brother is asked when they open the portal, a pledge by a button on Home; Alumni are not. The voting pages, sign-in, the Event
   timer, Attendance and Officer help are never taken over (the list is in `js/auth.js` and `OpsCore.UPDATE_EXEMPT`: add any new
   voting or live-event page to both).
2. **Brother updates** (Officer tools): follow up on **Not sent yet** (Fill in for them if somebody cannot send it), record the Early
   Alumnus votes, and check the graduation terms of brothers who will be listed as graduating.
3. **Brother updates → Brother List**: send the changes to the Drive Brother List (do not sort its rows while it runs).
4. The window stays open all semester, until the next one opens. An update a brother sends after Start is not applied
   by Start: an admin applies its status change on Brother updates, one at a time.

## End of semester (before Start)
After Start the Treasurer, Demerits and Attendance pages show the new semester only, so what is left open there has no page to settle it
(the Treasurer can only charge the money again: officer guide, Treasurer, Mistakes). Service and PD hours that were already sent can still be
approved, but the roll-over does not follow: Standards corrects it on Demerits. **Preview** on Semester Setup lists most of what is open. It
changes nothing, so press it as often as you like.
1. Everybody: tell the chapter a last day to send service and PD hours. Once the semester is finalized nobody can send hours for it.
2. Scribe: **Save attendance** for every event that has passed, and remove an event that did not take place. After Start its roll can never
   be saved. Publish the last chapter's minutes.
3. Standards: rule on every pending excuse (they cannot carry).
4. Service Chair and Professional Development Chair: approve or deny every pending entry.
5. Treasurer: record every payment, refund or re-record any Overpaid credit. **Balances → Dues to fix**: reverse or refund the dues of
   every brother who is Co-op, Abroad or Alumni for the closing semester; carried along they become a balance of the old semester that cannot
   be reversed, only waived. A brother who owed the dues as a brother and became Alumni at the end (he graduated) needs nothing:
   his row goes away at Start.
6. Treasurer, if a spreadsheet is wanted: **Export to Excel**. The full backup comes after Start, when nothing in the old semester changes any more.
   Family Tree → Export picture → **Download a backup file**, to the Drive folder "Exec/Portal backups" (shared drive; only exec can open what is under
   Exec), never a folder brothers can open.

## Start of semester (from January 1 or August 1 on, before the first chapter)
Who: an admin, so the Regent, the Vice-Regent or the Standards Chair (or the Technology Chair, once made admin by hand). Start needs
one whenever a status changes, and that is nearly always. Everything else it needs, every exec position has.

1. **User Management**:
   - **New officers** first: give them their positions (Edit). Then take the old positions away, also from everyone who graduates: an
     Alumnus keeps what a position lets them open until somebody takes it away.
   - **Sign-ups**: check the name and roll, choose the answer under **Approve as**, then **Approve**. For a brother the answer says when
     they pledged ("New brother, pledged Fall 2026"), which decides their hours and dues.
   - **Pledges who have been initiated**: change their status from Pledge to **Active, pledged Fall 2026** (the semester that is ending). Somebody who pledged a semester earlier gets the choice with "(initiated late)". They
     then start the next one at 0 demerits. A pledge who is initiated only after Start stays Pledge: step 6.
   - Leave a brother on Co-op or Abroad as they are: Start brings back whoever says so in their update. The preview names those who sent
     none ("Still Co-op or Abroad: no update sent"). Set Active by hand before Start, they
     would carry demerits for hours they did not owe. Set by hand only a status that no update, Early Alumnus approval or passed
     graduation gives.
2. **Semester Setup → 1 Start a new semester**. The page shows the next semester ("Spring 2027 (S27)"); nobody types it.
   - Leave **Starts** on January 1 or August 1: hours dated before it are refused, so a later day would lose the hours from the break. Check **Ends**
     against the university calendar.
   - Start charges no dues. The Treasurer does that later: step 4.
   - Leave both boxes ticked. Without the first one nobody carries demerits in.
   - Press **Preview** and read it from top to bottom:
     - **Still open in Fall 2026**: settle it on the page each line links to, then press Preview again.
     - **Start at 0: pledged Fall 2026**: everybody who pledged in the semester that is ending and is a brother now has to be here.
     - **Still pledges**: only those whose initiation is still to come. Anyone initiated already: step 1, then Preview again.
     - **Carry demerits in**: the brothers who fell short of their service or PD hours. This can be a long list. Those with hours
       still waiting come first: approve or deny them, then press Preview again. Somebody who pledged this semester does not belong here: press
       **Pledged Fall 2026: start at 0** next to the name (saved at once). "Marked as pledged in Spring 2026" stands there instead of the button for
       somebody marked with another semester: if that is wrong, correct **Pledged in** on User Management, then press Preview again. A line such as "Co-op until Dec 20" means they may not have owed the hours, and
       "Their sign-up was approved Jan 5" that they could not send any here before: ask them, then you decide. Take the tick off and that person
       carries nothing.
     - The **status changes**. A brother whose graduation term has passed and who did not answer becomes Alumni. To keep their status, fill
       in their update on Brother updates before Start (open the window first if it is not open), or set them back on User Management
       after Start.
     - **Still Co-op or Abroad: no update sent**: Start leaves them as they are. If somebody is back, fill in their update on Brother
       updates first (open the window first if it is not open), then press Preview again.
     - **Alumni who still have access**: take their positions away on User Management. Start does not do it.
   - No Start button? The preview says why: only an admin can start when a status changes, or the status changes cannot be read (the
     database rules may not be published, or the account lacks Member records).
   - Once the weekly emails are on (a test at regent@ since 2026-12-25), and also during the test: let the Wednesday evening run pass and
     start on the Thursday. What changes between that run and the start is emailed to nobody.
   - Press **Start the semester** right after a Preview you have read, read the question, press OK. There is no undo. If anything
     changed since the preview it starts nothing and asks for a new Preview. Nobody else saves anything while you press it, above all the
     Treasurer: a payment recorded in that very second can be missing from the balance that moves over.
   - Ask the officers to reload the portal pages they have open. A page left open refuses whatever is meant for the current semester (new
     hours, excuses, charges, payments, rolls, demerits): it says "Spring 2027 has started. Reload this page, then send it again." Only a decision on
     something already sent (hours, an excuse) is still saved, under the semester it was sent for. It does not change a roll-over any more: if
     hours are approved late, Standards corrects the roll-over on Demerits.
   - A wrong first or last day can be corrected afterwards: **Change the dates** at the top of Semester Setup.
3. **Semester Setup → 2** (saving events needs the attendance or standards capability, or admin), after Start and once the semester is on the
   chapter's Google calendar: **Get events from the calendar** → read the ones without a tick and the notes above the list → **edit** what is
   wrong (**Voting Chapter** is only for the voting sessions after rush events; a weekly chapter with a vote in it stays a Chapter Meeting) →
   **+ Add a row** for what the calendar does not have (philanthropy, committee meetings) → **Save the ticked events**. If the calendar cannot
   be read, **Or fill in the weekly meetings by hand** does the chapters. Press the button again whenever the calendar changed during the semester.
4. **Treasurer**, when the national invoice arrives: set the due date from it and press **Charge dues to all active**. It goes by everybody's
   status that day and leaves out an approved Early Alumnus. Dues charged with a wrong day have to be reversed one person at a time. Whoever is approved or made Active after
   the dues were charged has not been charged yet: **Charge people you pick**. **Charge PNM dues** leaves out a pledge of last semester, who paid them then.
5. **Marshal**: before the first pledge meeting, Pledge dashboard → Set up → **New class**. At the meeting: **Sign-up code**, then **Let them in**.
6. **Pledges of last semester who are initiated only now**: once they are initiated, User Management → status → **Active, pledged ...
   (initiated late)**. They start at 0 demerits and are regular brothers from now on: all service hours, PD hours, brother dues. If this
   semester's dues have been charged already: Treasurer → **Charge people you pick** → Brother dues. If not, there is nothing to do: **Charge
   dues to all active** includes them. No PNM dues again.
7. **Standards Chair**: Demerits → **Download the backup of ...** (the old semester; every excuse reason, demerit and balance, not the photos), to
   "Exec/Portal backups/<term>". **Semester Setup → 3** (admin): **Download zip** of the closed semester's photos to the exec-only Drive folder
   "Exec/Portal backups/<term>" (the zip is the only copy of the photos), never a folder brothers can open, then **Clear photos**.
8. **Chapter Settings**: change numbers only if the bylaws changed. Write the bylaw section in the note.

Found out later that somebody pledged last semester, after they started with demerits? User Management → **Pledged in** → last
semester. That sets what they carried to 0, and last semester then asks them for the pledge hours only. Picked the wrong person? Set it back to
**none**: last semester no longer counts them as a pledge, but their roll-over stays 0. The question says what it was: Standards types it in again on Demerits.

## Officer change (elections)
- User Management → **Edit**: give the new officers their positions first, then take the old ones away. A change that would
  leave the portal without an admin is refused. Permissions update the next time each person loads a page.
- Only an admin can give a position `settings`, `standards`, `tree` or `members` (Chapter Settings → Positions). If the chapter
  changed what a position may do, press **Recompute permissions from positions** on User Management afterwards. Until then their stored permissions are the old ones.
- After initiation: the Marshal or any exec officer adds the new class to the Family Tree (menu → Family tree →
  open each big → + Add a little). Export a picture for the chapter Instagram and download a backup file.
- Public site: put the new officers in `scripts/site-parts/footer.html` and run `node scripts/site-parts.js` (it copies the
  footer into every public page), then ship it.
- Each new officer opens Officer tools → Officer help: their own part comes first. The long version is `portal/docs/officer-guide.md`.
- When the Standards Chair changes, swap the admin role and the Firebase Owner seat the same week.
- When the Regent changes, the outgoing Regent hands the new one the sign-in of **regent@thetatauzd.org** (the
  Workspace account that owns the site's Apps Script gateways, the newsletter email and the chapter calendar, and
  manages the chapter shared drive) and changes its password and recovery details to the new Regent's.
- Chapter calendar: signed in as regent@, open the calendar's settings → Shared with, add the new exec with "Make changes and
  manage sharing" and remove the ones who left: that level can also delete the calendar.

## Before Spring 2027 (steps for the owner)
- Done: the rules (published 2026-12-16); **Member records** on the seven exec positions and **Recompute permissions
  from positions** (2026-12-21); both Apps Script gateways moved to regent@thetatauzd.org (2026-12-21); the Fall 2026
  import (2026-12-21: 67 brothers, 29 resume files shared); PD hours and chapter minutes, with the Spring 2027 chairs
  entered on User Management (2026-12-22).
- Still to do, in order: open the Spring 2027 window (Opens on today) and do the Brother List first-send check on your
  own row (it starts with your own update sent with your phone written with `+1`, then you clear your own Phone cell in
  the Brother List by hand, because a phone that differs only in format is never listed). The details are in
  `exec-handover.md` → Owner-only steps. Then the parts above, in order.
- Right after this version of the site is live: `ops-core.js` changed, so paste the script at regent@ again
  (`node scripts/regent-script.js --weekly | pbcopy`, steps in `portal/apps-script/README.md`). Until then the script there works with its old copy.
- Every brother initiated this fall has to show **Pledged in** Fall 2026 on User Management, also anyone approved after
  initiation. The preview lists them under "Start at 0: pledged Fall 2026". Fall pledges whose initiation is in January stay
  Pledge until then (Start of semester, step 6).

## Admin succession (do this BEFORE the Technology Chair graduates)
1. The incoming Technology Chair signs in to the portal once (creates their account) and is approved.
2. User Management → their **Edit** → **Make admin** (any admin can do this). The Technology Chair is the only admin
   made by hand. The Regent, the Vice-Regent and the Standards Chair are admins through their
   positions: after each election, assign the new officers' positions on User Management and remove the old ones,
   and admin moves with them. Admin can read every excuse reason and photo, so never make anyone else (the Treasurer,
   a friend) admin "just in case".
3. Firebase console → Project settings → Users and permissions: add the incoming Technology Chair and the Standards
   Chair as Owner, and remove Owners who left. An Owner can read the whole database in the console, so there are only
   three: the Technology Chair, the Standards Chair and regent@thetatauzd.org. When the Standards Chair changes, swap the admin role and the Owner seat the same week.
4. GitHub → thetatauzd organisation → People: make them Owners. Domain registrar for thetatauzd.org: add them and
   check the renewal date.
5. Google Drive: move the Budget sheet and the old Tracker archive into the chapter shared drive (the forms the
   portal links to moved there on 2026-12-21). The Apps Script projects (RosterGateway and NewsletterGateway) belong to regent@thetatauzd.org, the
   Workspace Regent account: hand its sign-in to the new Regent, nothing to move. Check that account can still edit
   the Brother List in the chapter shared drive (Contributor or above on the drive, or Editor on the file): the
   Brother List sync writes to it.
   The old Gateway web app was archived on 2026-12-21 (Phase 7). Apps Script web apps run as their owner and stop if
   that account is deleted.
6. The NEW admin (not the outgoing one) sets the outgoing admin's status to Alumni, removes the Technology Chair
   position, and presses **Remove admin** in their Edit panel on User Management (admin given by hand stays until
   someone removes it; nobody can remove their own). Check: the outgoing account opening `/portal/admin` is sent to
   Home.
7. The incoming Technology Chair installs the Firebase CLI on their computer, logged in as a project Owner (to publish
   rules with `scripts/publish-rules.sh`), and gets GitHub write access to `main` (changes go through pull requests).
8. Write down who owns the Brother List spreadsheet and the roster Apps Script project (regent@thetatauzd.org; the
   Brother List is in the chapter shared drive, where that account needs Contributor or above, or Editor on the file), and point the new Technology Chair to `portal/docs/exec-handover.md`.
