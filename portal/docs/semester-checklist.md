# Semester checklist

File locations (old tracker sheets, Budget, form responses, Apps Script projects): exec Drive →
"Portal handoff: file locations". Ask the Technology Chair for access.

## End of semester (do this first, before Start of semester)
Do this BEFORE Start: the Treasurer and Demerits pages show the current term only, so anything left in the old term has
no page to settle it.
1. Treasurer: record every payment, refund or re-record any Overpaid credit, and decide on the carry. Balances not
   carried stay owed in the closed term. Standards: rule on every pending excuse (they cannot carry). Service Chair:
   approve or deny every pending entry.
2. Demerits → **Download term backup (JSON)** → save to the exec-only Drive folder "Portal backups/<term>" (it holds
   every excuse reason and photo, and every brother's demerits and balances), never a folder brothers can open.
3. Treasurer → **Export to Excel** → the same exec-only folder.
4. Family Tree → Export picture → **Download a backup file** (once a semester; officers-only Drive folder).

## Start of semester (Technology Chair + Standards Chair, the week before the first chapter)
1. **User Management**: approve pending sign-ups. Set every returning member's status (Active / Co-op / Abroad /
   Alumni). Graduated last term → Alumni. Co-op or abroad and back → Active. Brothers initiated in the closing term
   show **Pledged in** = that term (set when a pledge is made Active). Check it before Start in step 3, including for
   anyone initiated this term who signed up and was approved after initiation (approving does not set it): once the
   term is closed it cannot be set for it.
2. **User Management**: positions for the new exec board and chairs. Remove positions from people who left them.
3. **Semester Setup → 1** (signed in as an admin: Regent, Vice-Regent, Standards Chair or Technology Chair; or the
   Treasurer). Start needs the settings capability; carrying balances and charging dues need finance, which every
   exec position holds. Enter the new term code (F27 / S27: it must be new and later than the current one), label,
   dates (the **start date is required**) and the dues due date → **Preview**. The preview lists what is still open
   in the closing term, each linked to its page. Settle it, then Preview again.
   CHECK: the preview lists last term's real service shortfalls, normally a handful of brothers, not everyone.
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
- Each new officer reads their section of `portal/docs/officer-guide.md` (Chapter Ops menu → Officer guide).
- When the Standards Chair changes, swap the admin role and the Firebase Owner seat the same week.

## Before Spring 2027 (steps for the owner)
- Set **Pledged in** to F26 on User Management for the brothers initiated this fall, including any approved after
  initiation, BEFORE pressing Start for S27.
- Check every brother's status (graduates to Alumni) before Start.
- Do not record a Lock In event until the redesign is live.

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
5. Google Drive: transfer ownership of the old Tracker archive, the Budget sheet and the Forms to a chapter-owned
   account. The Apps Script projects (RosterGateway and NewsletterGateway) already belong to the chapter Gmail account;
   check it, nothing to move.
   The old Gateway web app is archived in Phase 7. Apps Script web apps run as their owner and stop if
   that account is deleted.
6. The NEW admin (not the outgoing one) sets the outgoing admin's status to Alumni, removes the Technology Chair
   position, and presses **Remove admin** in their Edit panel on User Management (admin given by hand stays until
   someone removes it; nobody can remove their own). Check: the outgoing account opening `/portal/admin` is sent to
   the portal home.
7. The incoming Technology Chair installs the Firebase CLI on their computer, logged in as a project Owner (to publish
   rules with `scripts/publish-rules.sh`), and gets GitHub write access to `main` (changes go through pull requests).
8. Write down who owns the Brother List spreadsheet and the roster Apps Script project (the chapter Gmail account), and
   point the new Technology Chair to `portal/docs/exec-handover.md`.
