# Exec handover: what the 2027 exec can do and where

For the incoming exec (Regent, Vice-Regent, Treasurer, Scribe, Corresponding Secretary, Marshal, Standards Chair) and
the Technology Chair. No coding needed except where marked **Owner-only**. This file is public on GitHub: it holds
roles only, never names, emails, phone numbers or any brother's numbers.

The site (thetatauzd.org/portal) is the chapter's record since December 2026. The old Tracker sheet is retired.
Short steps for each job are in the portal (Officer tools → Officer help); details for each officer are in `officer-guide.md`; the start and end of every semester are in
`semester-checklist.md`; the data and rules are in `ops-schema.md`.

---

## 1. Who is who on the site

- **Admins** can open everything, including the Admin menu, and can read every excuse reason and photo. The Regent,
  Vice-Regent and Standards Chair are admins while they hold the position. The Technology Chair is made admin by hand
  (User Management → Edit → **Make admin**). Nobody can remove their own admin.
- **Officers** are admins, anyone with a position, or anyone with a capability. They see the **Officer tools** menu (on a
  phone: Menu, then tap Officer tools to open its list) and the same list on Home. A chair who runs
  one part of the site (service hours, PD hours, the Event timer) gets a maroon card at the top of the home page instead,
  with a big button to it and how many entries wait for a review. Five exec positions have that card as well as the list: the
  Regent, Vice-Regent and Standards Chair (Review excuses, with how many wait, and Demerits), the Scribe (Take attendance)
  and the Treasurer (Payment dashboard, which opens the Treasurer page).
- **Capabilities** open pages: `finance`, `attendance`, `standards`, `service`, `pd` (PD hours), `pledges`, `settings`, `tree`, `members` (member records). Pages
  check capabilities, never position names. Positions are mapped to capabilities in **Chapter Settings → Positions**,
  and an admin presses **Recompute permissions from positions** on User Management afterwards.
- **Every exec position holds every capability** (owner's decision, December 2026), so all of exec can open every
  officer page and read excuse reasons and photos. Other officers see only who is excused. The built-in defaults in
  `OpsCore.DEFAULTS` now match (they apply only where nothing is saved), so Chapter Settings is still the place to check.
  Only an admin can give a position `settings`, `standards`, `tree` or `members`.

Default map, before the chapter's own settings:

| Position | Default capabilities |
|---|---|
| Regent | finance, attendance, standards, service, pd, pledges, settings, tree, members (admin by position) |
| Vice-Regent | finance, attendance, standards, service, pd, pledges, settings, tree, members (admin by position) |
| Scribe | finance, attendance, standards, service, pd, pledges, settings, tree, members |
| Treasurer | finance, attendance, standards, service, pd, pledges, settings, tree, members |
| Corresponding Secretary | finance, attendance, standards, service, pd, pledges, settings, tree, members |
| Marshal | finance, attendance, standards, service, pd, pledges, settings, tree, members |
| Standards Chair | finance, attendance, standards, service, pd, pledges, settings, tree, members (admin by position) |
| Community Service Chair | service |
| Professional Development Chair | pd |
| Technology Chair | settings (admin by hand) |
| Pledge Aunt, Pledge Uncle | pledges |
| Other chairs, directors, Standards Class Rep | none |

**Statuses** (User Management, admin): Active (on roll call, pays dues, votes), Co-op, Abroad and Alumni (all keep
sign-in), plus Pledge and Pending approval in the background. A pledge pays pledge dues ($325 by default) through
**Charge PNM dues**. A new initiate is a full brother (votes, on the roll and the Demerits page) but keeps **pledge
rules** for the term he pledged: the pledge service requirement (12 hours, at least 4 internal), no brother dues for that term (any pledge dues charged while he was a pledge stand; **Charge PNM dues** reaches only
current pledges, so a new brother without them is charged with **Charge people you pick**), no roll-over: whoever pledged in a semester starts the
next one at 0 demerits. **Pledged in** on User Management holds this. It is asked when a pledge is made Active: this semester, or last
semester for somebody initiated late, who is then a regular brother at once (all hours, brother dues) and starts at 0 too.

**Statuses at Start** come from the brothers' semester updates: each brother's answer, approved Early Alumni, and
Alumni for a brother whose graduation term has passed and who did not answer. Start applies them (an admin's Start
only), so set a status by hand only when none of those gives it.

---

## 2. Every page, by role

**Everyone** (any approved member)

| Page | What it does |
|---|---|
| Home | Every page in a person's menu, once, under the same name. At the top one "Your standing" card (Demerits, Standing, Balance due, Service hours, PD hours from Spring 2027); big buttons (Request an excuse, Log service hours, Voting, Log PD hours: only the ones he may use, and Semester update while the form is open); Coming up (the next dates and the forms still due, from the chapter minutes; not for pledges); then the lists of the menu: Officer tools, Chapter, Admin; the forms and resources outside the portal (Portal links); Weekly winners (Brother and Chair of the Week, from the same minutes); chapter calendar; a chair who runs one part of the site has a big button to it at the top; the Regent, Vice-Regent and Standards Chair have Review excuses and Demerits there, the Scribe Take attendance, the Treasurer Payment dashboard |
| Stats | Standing, demerit history, attendance, dues and fees, service hours, PD hours, pledge progress, **Past terms** (read-only, opens as `tracker?term=F26`; appears once a term has closed) |
| Chapter minutes | What is coming up, forms due soon, every form and link by week, and each meeting's minutes. Brothers only: a pledge does not see it |
| Request an excuse | Absent, arriving late or leaving early; send 24 hours before; sickness: the bylaws ask for a doctor's note, a photo of it is optional; take it back while pending. Active only: a pledge does not see it |
| Leaderboards | Service hours and PD hours (PD from Spring 2027): the ten people with the most approved hours, the average of each pledge class (left out when it would give one or two people's hours away), and a big-screen view for chapter. Pledges see it too |
| Log service hours | Event name typed, internal or external (from S27 a brother needs 4 internal and 8 external of his 12), up to 24 hours, not a future date, not before the term started, a photo or who vouches. Active and Pledge only |
| Log PD hours | From Spring 2027. Pick what it was (it sets the hours), the company or event, a photo or who vouches. Active only: pledges owe none |
| Voting | Enter the session code; only Active brothers vote. A pledge does not see it |
| Weekly form | Pledges only. The brothers he had a coffee chat with and the events he went to, one form for each week; it opens on Monday and stays open until an officer closes it. His Home shows this week, the next date of the class, his numbers and the links instead of the brothers' card and the calendar |
| Brothers | Everyone in the chapter now with photo, class, major, graduation and position; search, sort, and name practice (every approved member, pledges included) |
| Family Tree | Search, families, PNG export, backup; each card shows the brother's profile from his update. Editing needs `tree`; standing and notes are for exec (admin or the `tree` capability) |
| Semester update | While a window is open, every Active, Co-op and Abroad brother is taken here until he sends; a pledge is asked by a button on Home: status (brothers), away details, Early Alumnus request, profile, photo, GPA, phone, emails, birthday; and the resume, which saves by itself. Alumni are not asked. Menu entry only while he is asked |
| Resume bank | Your own resume (upload a PDF, replace it, remove it) and the ones members chose to share (every approved member, pledges included) |
| Event timer | Everyone who has the address views it; in the menu and on Home of admins and Recruitment Chairs, who control it |

**Officer tools menu** (the capability that opens each page; admins pass every check). Its headings: Week to week
(Attendance, Write minutes, Email the chapter, Demerits, Treasurer, Review service hours, Review PD hours, Event timer), Voting (admins only: Session control, Regent display, Session history), Pledges and members (Pledge dashboard, Brother updates),
Semester (Semester setup, Chapter settings), Help (Officer help). A heading shows only with a page under it that you can open.

| Page | Opens with | What it does |
|---|---|---|
| Attendance | attendance or standards | Add, edit or remove events; roll call (Everyone present, mark Absent, Save); add somebody who is missing from the list, also to a saved roll; E, L and ? letters from excuse flags; Lock In events |
| Write minutes | attendance | The Scribe's page: a draft that saves itself, filled in from roll call and the chapter slides (closed parts left out), then a last look and Publish, with an email to every brother from regent@; Copy for email |
| Email the chapter | members | Exec writes an email to one group (brothers, Active, away, pledges, everyone with a position, exec); the regent@ script sends one to each and keeps who got it, so nothing goes twice and the rest can follow the next day |
| Demerits | standards or settings (settings alone is read-only) | Demerit dashboard, excuse queue (approve, deny, bulk, link an unlisted event), adjustments, standing overrides, roll-over edits, **Download term backup (JSON)** and the backup of the semester before |
| Treasurer | finance | Charge dues and PNM dues, trips (no shirts or other purchases), payments, plans, waivers, **reverse** and **reverse charge**, buy-outs, Overpaid note, balances, Export to Excel. Current term only |
| Review service hours | service or standards | Review queue (with last term's late entries), Already decided (Review again takes a decision back), progress, week board, credit hours in bulk |
| Review PD hours | pd | Review queue (with last term's late entries), Already decided (Review again takes a decision back), who is met or short, credit an event in bulk. Starts Spring 2027 |
| Pledge dashboard | pledges (Marshal, Pledge Aunt, Pledge Uncle, exec); standards reads | The class (dates, links), letting pledges in, the weekly form (who sent it, events, Close), meeting attendance, exams, readiness, Initiated or De-pledge |
| Brother updates | members | Sent and not sent counts, status changes (Apply: admin), Early Alumnus approve (admin or finance) and deny, Fill in for them, Change it (an update that was sent), Refresh (what came in since the page opened), Brother List sync, Export to Excel (holds GPA and contact details: exec devices only) |
| Semester Setup | settings or attendance | Finalize the semester (settings): no more hours, and the next update window opens; open the update window (settings); correct the dates of this semester; step 1 Start a new semester: Preview names everyone it changes, then Start (settings; carrying balances needs finance; an admin when statuses change; held for everyone while they cannot be read), step 2 schedule events: read in from the chapter calendar, looked over, then saved (needs attendance or standards), step 3 zip and clear old photos (admin) |
| Chapter Settings | settings | Bylaw numbers, event types, what counts as PD hours, positions, member statuses, history |
| Session control, Regent display, Session history | admin | Under Voting: secret-ballot voting sessions, the projector board, past results and Excel export |
| Officer help | any officer | Short steps for every job, the reader's own first, with a search; "Start a new semester" as one list, in which every step ticks itself off or says what is left. The text is in `js/help-guides.js` |
| Member Record (no menu entry) | any officer capability | One person's record for any term; opened from names on User Management, Service or PD progress, and with Member page on Demerits |

**Admin menu** (admin only). Its headings: People (User management), Site (Website, Newsletters, Portal links).

| Page | What it does |
|---|---|
| User Management | Approve sign-ups (with when a brother pledged); status, positions, rename, roll number, **Pledged in**; Make or Remove admin; Recompute permissions from positions; Delete (also removes his member record, profile, photo and uploaded resume; refused while money is owed this semester). Members are listed in sections by roll number |
| Website | The public rush page: open or close, titles, GroupMe and interest form, poster and event cards. The chapter numbers on the public pages: what they are now, and **Update now** (they recount by themselves once a day when exec opens the portal) |
| Newsletters | Publish an issue (Drive link), **Send me a test**, **Email subscribers** (at most 90 emails in 24 hours) |
| Portal links | The links on Home that leave the portal, such as the forms and the bylaws (label, address, who sees them, hide), the chapter calendar link. The portal's own pages are on Home by themselves |

**Lock In**: officers create the event with the **Lock In** type and take roll. Everyone marked present gets 2 demerits
taken off in that event's term; missing it costs nothing. Late and leaving-early count as present. Never enter a hand
adjustment for it (that would credit it twice). A lock-in held before the new term is started counts in the old term.
The September 2026 lock-in was credited by hand from the old sheet; leave its event type as Other (changing it to Lock
In would credit it twice).

**The update takeover**: while a window is open, a brother who has not sent his update is taken to the update
page from any portal page except the update page, sign-in, pending, the voting pages (voting, standards, regent,
history, chapter-results), the Event timer, Attendance and Officer help (a pledge is never taken there: he has the button on Home), so a live vote or roll call is never blocked. If his window
or record cannot be read, or his send is refused, the page lets him go on. The exempt list is in both `js/auth.js`
(`UPDATE_EXEMPT_PAGES`) and `OpsCore.UPDATE_EXEMPT`: a new voting or live-event page must be added to both
(`scripts/takeover-tests.js` checks they agree).

**Money** shows with thousands separators and no cents for whole dollars ($23,095).

### What only an admin can do
- Everything on the Admin menu; approve sign-ups; set statuses and positions; make or remove admins.
- Recompute permissions after a Positions change.
- Grant `settings`, `standards`, `tree` or `members` to a position.
- Start a semester when statuses change at Start; Apply a status change on Brother updates; change an Early Alumnus
  decision.
- Read every excuse reason and photo.
- Download and clear old photos (Semester Setup step 3).
- Restore the family tree from a backup (only when it is empty).
- Run voting sessions.

---

## 3. The yearly calendar

- **Elections**: once a year in late November. An election session (Session control), then new positions on User
  Management. The new exec takes over in December. Admin moves with the Regent, Vice-Regent and Standards Chair
  positions (give the new ones first, then take the old ones away); swap the Firebase Owner seat for the Standards Chair the same week.
- **End of each semester**: once every service and PD hour is decided, finalize it on Semester Setup. That stops new hours and opens the next semester's
  update window, which has to be open BEFORE Start: a semester started without its window never gets one. Brothers are asked when they open the portal. Exec follows up on Not sent yet, decides Early
  Alumnus requests after the chapter vote, and sends the changes to the Brother List.
- **Week before the first chapter of each semester**: follow `semester-checklist.md` step by step: settle the old semester, backups, User
  Management, Semester Setup Preview then Start (an admin; no undo; it charges no dues), events, photos, Chapter Settings only if the bylaws changed. From January 1 and
  August 1 portal Home reminds the exec until it is done.
- **National invoice** (Oct 15 for fall, Mar 1 for spring): the Treasurer sets the due date and presses Charge dues.
  Dues are late the day after the due date, then $5, $5, then $10 a week.
- **Weekly**: the Scribe takes roll and publishes the minutes; Standards rules on excuses; the Service Chair and the Professional Development Chair approve hours.
- **Rush** (each semester): Admin → Website open, then closed. The next semester fills itself in; read it before you save.
- **First pledge meeting**: the Marshal makes the class on the Pledge dashboard before it. The pledges sign up with the code there and are let in.
- **Initiation**: the Marshal presses Initiated, an admin sets them Active and picks the semester they pledged (last semester when they are
  initiated late), add the littles on the Family Tree, download the tree backup.
- **End of semester**: every roll saved; no pending excuses, service or PD hours; balances and credits settled. After Start, the Demerits backup of the old
  semester to the Drive folder "Exec/Portal backups/<term>" (shared drive; only exec can open what is under Exec) (it holds every excuse reason, but not the photos, and
  every brother's demerits and balances), never a folder brothers can open; family tree backup.
- **Before the Technology Chair graduates**: admin succession in `semester-checklist.md`.
- **Yearly**: the domain renewal date (registrar); Firebase Owners and GitHub organisation Owners are current.

---

## 4. Owner-only steps (need accounts beyond the portal)

- **Firebase project Owner** (console → Project settings → Users and permissions; project id `thetatauzd-2ab25`). Owners
  can read and change the whole database, votes and excuse reasons included, and the rules do not apply to them: keep it to the
  Technology Chair, the Standards Chair and regent@thetatauzd.org (since 2026-12-25). So whoever has the sign-in of regent@ has all of it.
- **Publishing database rules**: only with `scripts/publish-rules.sh`, with the Firebase CLI logged in as an Owner and
  `firebase.json` present. Name every changed top-level node, for example `scripts/publish-rules.sh "settings,adjustments"`.
  It refuses to drop a live node, asks first and checks afterwards. Then compare with
  `firebase database:get "/.settings/rules"`. Never paste the file into the console. Commit and publish together.
- **Shipping code**: through a GitHub pull request; only `main` deploys. After any JS or CSS change run
  `node scripts/site-parts.js`: it raises the `?v=` number on every portal page (CLAUDE.md → Every change).
- **Apps Script deployments** (Manage deployments → edit → New version keeps the URL; never "New deployment"):
  - **RosterGateway** (sign-up autofill from the Brother List, and the Brother List sync on Brother updates, exec only:
    it returns and writes contact details; URL in `portal/js/roster.js`) is owned by **regent@thetatauzd.org**, the
    Regent account in the chapter's Google Workspace. The Brother List lives in the chapter shared drive, and that
    account must be able to edit it (Contributor or above on the drive, or Editor on the file), because the sync
    writes cells; `?action=ping` must show `"version":3`.
  - **NewsletterGateway** (the newsletter email list; minutes and exec's emails go out through the regent@ script; URL in
    `js/newsletter-config.js`) is owned by the same account, so newsletters come from regent@thetatauzd.org.
  - Both stop if that account is deleted, so it passes from Regent to Regent. Until the December 2026 move both
    belonged to the old chapter Gmail (thetatauusc@gmail.com). Steps, and the move itself:
    `portal/apps-script/README.md` → Moving to the Workspace.
- **Retire the old Tracker (Phase 7, owner):**
  - **Done 2026-12-21.** The excuse and service Google Forms are closed, renamed ARCHIVE, and their closed message
    points to the portal;
  - **Done 2026-12-21.** The Tracker's Gateway web app is archived, and the Tracker is renamed ARCHIVE;
  - **Done 2026-12-21.** The Tracker is view-only: every editor of the old "Theta Tau: Zeta Delta (ARCHIVE)" folder is
    now a Viewer (regent@thetatauzd.org stays an Editor);
  - **Done** (already gone by 2026-12-21). The Tracker's "Rebuild Template" menu;
  - **Pending (owner, in the Claude app).** Delete the `theta-tau-tracker-sync` skill.
- **Brother updates, after the pull request is merged (owner, in this order):**
  1. **Done 2026-12-16.** The rules (the Phase 7 nodes and the seven Brother updates nodes together) were published
     and checked; the script reported that the live rules match the file:

     ```
     scripts/publish-rules.sh "users,settings,terms,imports,ledger,adjustments,proof,memberRecords,memberProfiles,memberPhotos,updates,updateMarks,updateWindows,earlyAlum"
     firebase database:get "/.settings/rules"
     ```

     Start is no longer held by the rules.
  2. **Done 2026-12-21.** Chapter Settings → Positions, signed in as an admin: **Member records** ticked for the seven
     exec positions and saved, then **Recompute permissions from positions** on User Management (all seven exec
     holders have it, nobody else). The boxes showed ticked before they were ever saved, because the page fills in
     the built-in defaults: a box counts only once **Save positions** has stored it.
  - **Done 2026-12-23. The regent@ script** (`portal/apps-script/README.md`, "Regent gateway"): Write minutes reads the slides
    from their link and emails the published minutes. It sends at most 400 emails in 24 hours, about four to the whole
    chapter. Keep the chapter slides in a folder regent@thetatauzd.org can open.
  - **Resume uploads.** Members pick a PDF on the Resume bank or the semester update, and the regent@ script
    keeps it in regent@'s Drive, in the folder "Resume bank", open to anyone with the link. The script side (version 4) runs
    since 2026-12-25: `portal/apps-script/README.md`, "Regent gateway". Without it the card says "Resume uploads are not set up yet."
    The script's Drive permission reaches only files it made itself; never give it the whole Drive.
  - **Pending (owner). The weekly emails** (demerits, dues, reminders, from regent@) run as a test since 2026-12-25: only regent@
    gets them. Sending them to the brothers waits for the owner's word: `portal/apps-script/README.md`, "Weekly emails".
  - **Done 2026-12-22. PD hours and chapter minutes.** Rules published, pages live, **Recompute permissions from
    positions** pressed (the seven exec positions have PD hours), and the Spring 2027 chairs entered on User Management
    from the Vice-Regent's list. After any change to what a position may do: **reload** User Management before pressing
    Recompute, because a page opened earlier still has the old list.
  3. **Done 2026-12-21.** Move both Apps Script gateways to regent@thetatauzd.org (the Brother List now lives in the Workspace):
     `portal/apps-script/README.md` → Moving to the Workspace. Send the two new `/exec` URLs for the site change;
     the Brother List ping must show `"version":2` and `"missing":[]`.
  4. **Done 2026-12-21:** the Fall 2026 form answers were imported (67 brothers; 29 resume files shared), and the
     import page was removed afterwards. **Keep the old chapter Gmail (thetatauusc@gmail.com):** the imported Resume
     bank links are files in its Drive, so deleting that account breaks every one of them until their owners upload a PDF
     on the Resume bank or the resumes move to the Workspace. An upload never touches the old file. If another of those files ever has to be shared, share that one file
     ("anyone with the link can view"), never the whole form-upload folder (it holds every upload, pictures and other
     resumes too) or the responses sheet.
  5. Open the Spring 2027 window on Semester Setup (the imported answers are in, so each form opens
     filled in): **Opens on** starts on today in December (Jan 1 if done in January, which opens it at once too), so press **Open the window**
     and check the confirm names that day. Never press it again with a
     later day while brothers are sending: that stops the window until then. Then send your own update, with your
     phone written with `+1` in front: that send is the first step of the first-send check below, and until you send,
     the takeover sends you to the form from the officer pages (Semester Setup, Brother updates, User Management,
     Settings). Then do the rest of the first-send check in `portal/apps-script/README.md` on your own row, before
     anyone sends to the Brother List: clear your own Phone cell in the Brother
     List by hand (a phone that differs only in format is never listed), then send that one cell from the Brother
     List tab and look at it.
  6. Treasurer → Balances → **Dues to fix**, BEFORE Start: reverse or refund the dues of each brother who is Co-op,
     Abroad or Alumni for Fall 2026. After Start the Treasurer page works on Spring 2027 only, and unpaid flagged dues are carried into a
     "Fall 2026 balance" that cannot be reversed. A brother who owed Fall 2026 dues as a brother and became Alumni at its
     end (he graduated) needs nothing: his row goes away at Start.
  7. Portal links: nothing to do (checked 2026-12-27: the chapter has never saved its links, so Home shows the
     built-in ones). The Resume bank is on Home and in the Chapter menu by itself.
  8. Right after the semester switch is live on the site: paste the regent@ script again, always with `--weekly` (`ops-core.js` changed;
     `portal/apps-script/README.md`).
  9. Start Spring 2027 (Semester Setup, admin; `semester-checklist.md` → Start of semester), then hand the next Regent
     the regent@thetatauzd.org sign-in (`semester-checklist.md` → Officer change).
- **Google Cloud**: the API key is restricted to the Identity Toolkit and Token Service APIs; Firebase Authentication →
  Authorized domains lists the sign-in domains (`portal/README.md` → Firebase Setup).
- **Chapter calendar** (on Home): "Theta Tau Calendar", owned by regent@thetatauzd.org and public, id
  `c_e3cd2f2a09d31783e746aed225811361d871d8527283c4056172c572e4cf7fc3@group.calendar.google.com`. Its address is
  `CALENDAR` in `portal/js/portal-links-core.js`; another one can be set on Portal Links. Semester Setup reads the same calendar through the
  regent@ script, so it has to stay public (it can only read a public one). It replaced the old thetataucalendar9@gmail.com calendar on 2026-12-21
  (every event was copied). Add events there, signed in as regent@ or as someone it is shared with. Exec has
  "Make changes and manage sharing" (owner's decision, December 2026), so any of them can add or remove people, and could
  also delete the calendar. That level needs Admin console → Apps → Google Workspace → Calendar → General settings →
  External sharing options for secondary calendars on "Share all information, and allow managing of calendars". "Add to your calendar" under the card's title on Home opens the buttons that add it to a brother's own calendar.
- **Bylaws** (portal Resources): the public "Bylaws" folder in the chapter shared drive (Theta Tau Resource Bank →
  Bylaws), anyone with the link can view.
- **GitHub** organisation Owners; **domain registrar** renewal; **Drive** ownership of the Budget sheet and the old
  Tracker archive (move them into the chapter shared drive; the forms the portal links to moved on 2026-12-21).

---

## 5. Known gaps

1. **Treasurer and Demerits work on the current term only.** Settle the old term before starting a new one. Only
   **Start** carries unpaid balances (and needs the finance capability); balances not carried stay in the closed term,
   with no page to settle them (the brother still sees them under Past terms). The Treasurer can charge that money again in the
   new term (officer guide, Treasurer, Mistakes).
2. Pending excuses cannot carry: Standards must rule on them before Start. An Overpaid credit is never carried: refund it
   or reverse the payment and record it again on what they owe.
3. After Start nobody can send or credit hours dated in the old semester: the form sends them to the Standards Chair, who can correct the roll-over. A late service entry approved after Start changes the closed term only; Standards corrects the roll-over on Demerits.
4. Buy-outs and carried balances ("{term} balance") cannot be reversed on the Treasurer page. Undoing a buy-out takes
   three steps: reverse the payment, **Waive** the buy-out charge, and a Standards counter-adjustment.
5. A reversed dues charge is not charged again by **Charge dues**: use **Charge people you pick** and choose Brother dues.
6. **Database rules hardening (Phase 7) and the Brother updates rules are live (published 2026-12-16).** Positions and
   capabilities are guarded in the rules as well as the page, adjustments are append-only, and no one can delete a
   whole term's ledger. See `ops-schema.md` → Locked nodes. The old Apps Script Gateway web app was archived on
   2026-12-21 (Phase 7).
7. PD hours: 5 a semester, 1 demerit next semester for each hour short, none for pledges. The bylaws text was still to come
   in December 2026: when it is written, check the numbers on Chapter settings against it.
8. Photos count against the database's 1 GB (about 30 to 40 MB a semester): clear them each semester.
9. There is no Firebase emulator: write paths are tested on the live database with "test" entries reversed after.
10. Phones cache old files: every JS or CSS change needs a new `?v=` number (`node scripts/site-parts.js`).
    A page that is slow to open says so: a bar after 2 seconds, what it waits for after 4, and after 10 "This is taking
    longer than usual" with **Reload**. That is nearly always the phone's connection: reload, or switch between wifi and
    mobile data. "Part of the page did not load" is a file that did not arrive (reload). "We could not load your account"
    for one person only, again and again, means their own record could not be read: have them sign in in another browser, then look at them in User Management.
    When everybody gets it, open the Firebase console first (the free plan's monthly download limit, or a rules change).
11. **Brother updates** (the semester update, Early Alumnus, the Brother List sync, the Resume bank) is
    built: `portal/docs/specs/2026-12-14-brother-updates-design.md`, `ops-schema.md` → Brother updates.
    Known gaps:
    - A resume file that the script could not delete: **Remove** stays on the card only until the page is reloaded. After that,
      upload and remove again, or go to the folder "Resume bank" in regent@'s Drive: stop sharing the file first, then delete it.
      A file in the trash still opens for whoever has its link. Deleting the account asks the script for the file again.
    - No page changes a graduation term while no update window is open: open the window, then fill in his update.
    - Approved, then denied: the confirm reads oddly when his dues were reversed and charged again as a fee "Dues".
    - A Treasurer page that cannot read the Early Alumnus decisions (no Member records access, or a failed read) knows
      an approved Early Alumnus only by his fee, so with a $0 fee Charge dues could charge him dues.
    - A `statusAt` or `appliedAt` typed in the database console, or a phone with a wrong clock, can change which
      answer counts; two admins pressing Start at the same moment are not stopped.
    - The Brother List sync cannot see a formula spilled from another cell (ARRAYFORMULA): keep the six columns typed
      values. Sorting the Brother List during a send is not detected.
    - A profile value a brother clears falls back to the Family Tree's value on his card. The card matches a profile
      by roll number and a shared last name, so brothers (siblings) who share a last name and a mistyped roll could
      swap profiles, and a name typed "Last, First" may not match.

---

## 6. How to get help

- Demerits: the Standards Chair.
- Money: the Treasurer.
- Service hours: the Community Service Chair. PD hours: the Professional Development Chair.
- Site problems and accounts: the Technology Chair (admin).
- File locations (old tracker sheets, Budget, form responses, Apps Script projects): exec Drive → "Portal handoff: file
  locations".
- Code and rules: `CLAUDE.md`, `portal/README.md`, `portal/docs/ops-schema.md`.
- Personal contact details are never written in this repository: ask the outgoing exec for them.
