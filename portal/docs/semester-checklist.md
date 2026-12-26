# Semester checklist

File locations (old tracker sheets, Budget, form responses, Apps Script projects): exec Drive →
"Portal handoff: file locations". Ask the Technology Chair for access.

## End of semester (do this first, before Start of semester)
Do this BEFORE Start: the Treasurer and Demerits pages show the current term only, so anything left in the old term has
no page to settle it (the Treasurer can only charge it again in the new term: officer guide, Treasurer, Mistakes).
1. Treasurer: record every payment, refund or re-record any Overpaid credit, and decide on the carry. Balances not
   carried stay owed in the closed term. Standards: rule on every pending excuse (they cannot carry). Scribe: publish the last
   chapter's minutes (Write minutes works on the current semester only). Service Chair and
   Professional Development Chair: approve or deny every pending entry.
2. Demerits → **Download term backup (JSON)** → save to the exec-only Drive folder "Portal backups/<term>" (it holds
   every excuse reason and photo, and every brother's demerits and balances), never a folder brothers can open.
3. Treasurer → **Export to Excel** → the same exec-only folder.
4. Family Tree → Export picture → **Download a backup file** (once a semester; officers-only Drive folder).

## Brother updates (before the semester: December for spring, July for fall)
1. **Semester Setup → Brother updates** card (settings capability): **Opens on** starts on today in the month before
   the semester (else on its first day); press **Open the window** (or pick another day first). Once it is open the box shows its day and the button says **Change the
   opening day**: never move an open window to a later day, it stops the window until then. Do it BEFORE Start: the card opens only the window of the semester after
   the current one, so once a semester has started its window can no longer be opened. Every Active, Co-op and Abroad
   brother and every pledge is asked when he opens the portal; Alumni are not. The voting pages, sign-in, the Event
   timer and Attendance are never taken over (the list is in `js/auth.js` and `OpsCore.UPDATE_EXEMPT`: add any new
   voting or live-event page to both).
2. **Brother updates** (Chapter Ops): follow up on **Not sent yet** (Fill in for him if he asks), record the Early
   Alumnus votes, and check the graduation terms of brothers who will be listed as graduating.
3. **Brother updates → Brother List**: send the changes to the Drive Brother List (do not sort its rows while it runs).
4. The window stays open all semester, until the next one opens. An update a brother sends after Start is not applied
   by Start: an admin applies its status change on Brother updates, one at a time.

## Start of semester (Technology Chair + Standards Chair, the week before the first chapter)
0. **Treasurer → Balances → Dues to fix**, BEFORE Start: reverse or refund the dues of every brother who is Co-op,
   Abroad or Alumni for the closing term. After Start the Treasurer page works on the new term only, and unpaid flagged dues are carried into a
   "<term> balance" charge that cannot be reversed (only waived whole). A brother who owed the closing term's dues as a
   brother and became Alumni at its end (he graduated) needs nothing: his row goes away at Start.
1. **User Management**: approve pending sign-ups. Start (step 3) applies the new statuses from the brothers' updates,
   Early Alumnus approvals and passed graduations, so set by hand only a status none of those gives. Brothers
   initiated in the closing term show **Pledged in** = that term (set when a pledge is made Active). Check it before
   Start in step 3, including for anyone initiated this term who signed up and was approved after initiation
   (approving does not set it): once the term is closed it cannot be set for it.
2. **User Management**: positions for the new exec board, chairs and directors. Remove positions from people who left them.
3. **Semester Setup → 1**, signed in as an admin (the Regent, Vice-Regent or Standards Chair by position, or the
   Technology Chair once made admin by hand: see Admin succession): Start needs an admin whenever statuses change at
   Start, and they nearly always do. Start needs the settings capability;
   carrying balances and charging dues need finance, which every exec position holds. Enter the new term code (F27 /
   S27: it must be new and later than the current one), label, dates (the **start date is required**) and the dues
   due date → **Preview**. The preview lists what is still open in the closing term, each linked to its page. Settle
   it, then Preview again.
   CHECK: the preview lists last term's real service shortfalls, normally a handful of brothers, not everyone. A
   roll-over needs the brother active both before and after Start (back from Co-op or Abroad: none).
   CHECK: the status changes. A brother whose graduation term has passed and who did not answer becomes Alumni. To
   keep his status, fill in his update on Brother updates before Start (open the window first if it is not open), or
   set him back on User Management after Start. Dues follow the new statuses and never go to an approved Early
   Alumnus. If the preview says the status changes cannot be read, Start is held for everyone: the database rules may
   not be published, or the account lacks Member records.
   Once the weekly emails are on (a test at regent@ since 2026-12-25), and also during the test: finish the End of semester steps, let the Wednesday evening run pass and start
   on the Thursday. What changes between that run and the start is emailed to nobody.
   Then **Start the semester**. There is no undo, so check the preview carefully. Closing saves the term's numbers
   and its pledge list.
4. **Semester Setup → 2** (creating events needs the attendance or standards capability, or admin): weekly chapters (first and last date, day, time, skipped weeks) → **Add these to the list
   below** → fix titles and types (voting chapters!) → add rush events, initiation, philanthropy, committee meetings →
   **Create these events**.
5. **Treasurer**: confirm dues were charged, or charge them when the national invoice arrives.
6. **Marshal**: create the pledge class after bid day.
7. **Semester Setup → 3** (admin): download the zip of the closed semester's photos to the exec-only Drive folder
   "Portal backups/<term>" (it holds every excuse reason and photo, and every brother's demerits and balances), never a
   folder brothers can open, then **Clear photos**.
8. **Chapter Settings**: change numbers only if the bylaws changed. Write the bylaw section in the note.

## Officer change (elections)
- User Management → edit positions on the old and the new holder. Permissions update the next time each person loads
  a page.
- Only an admin can give a position `settings`, `standards`, `tree` or `members` (Chapter Settings → Positions). If the chapter
  changed what a position may do, press **Recompute permissions from positions** on User Management afterwards. Until then their stored permissions are the old ones.
- After initiation: the Marshal or any exec officer adds the new class to the Family Tree (menu → Family tree →
  open each big → + Add a little). Export a picture for the chapter Instagram and download a backup file.
- Public site: put the new officers in `scripts/site-parts/footer.html` and run `node scripts/site-parts.js` (it copies the
  footer into every public page), then ship it.
- Each new officer reads their section of `portal/docs/officer-guide.md` (Chapter Ops menu → Officer guide).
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
  the Brother List by hand, because a phone that differs only in format is never listed); settle **Dues to fix**; then
  Start. The details are in `exec-handover.md` → Owner-only
  steps.
- Set **Pledged in** to F26 on User Management for the brothers initiated this fall, including any approved after
  initiation, BEFORE pressing Start for S27.

## Admin succession (do this BEFORE the Technology Chair graduates)
1. The incoming Technology Chair signs in to the portal once (creates their account) and is approved.
2. User Management → their **Edit** → **Make admin** (any admin can do this). The Technology Chair is the only admin
   made by hand. The Regent, the Vice-Regent and the Standards Chair are admins through their
   positions: after each election, assign the new officers' positions on User Management and remove the old ones,
   and admin moves with them. Admin can read every excuse reason and photo, so never make anyone else (the Treasurer,
   a friend) admin "just in case".
3. Firebase console → Project settings → Users and permissions: add the incoming Technology Chair and the Standards
   Chair as Owner, and remove Owners who left. An Owner can read the whole database in the console, so the same
   two-person limit applies. When the Standards Chair changes, swap the admin role and the Owner seat the same week.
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
   the portal home.
7. The incoming Technology Chair installs the Firebase CLI on their computer, logged in as a project Owner (to publish
   rules with `scripts/publish-rules.sh`), and gets GitHub write access to `main` (changes go through pull requests).
8. Write down who owns the Brother List spreadsheet and the roster Apps Script project (regent@thetatauzd.org; the
   Brother List is in the chapter shared drive, where that account needs Contributor or above, or Editor on the file), and point the new Technology Chair to `portal/docs/exec-handover.md`.
