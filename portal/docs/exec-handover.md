# Exec handover: what the 2027 exec can do and where

For the incoming exec (Regent, Vice-Regent, Treasurer, Scribe, Corresponding Secretary, Marshal, Standards Chair) and
the Technology Chair. No coding needed except where marked **Owner-only**. This file is public on GitHub: it holds
roles only, never names, emails, phone numbers or any brother's numbers.

The site (thetatauzd.org/portal) is the chapter's record since December 2026. The old Tracker sheet is retired.
Details for each officer are in `officer-guide.md`; the start and end of every semester are in
`semester-checklist.md`; the data and rules are in `ops-schema.md`.

---

## 1. Who is who on the site

- **Admins** can open everything, including the Admin menu, and can read every excuse reason and photo. The Regent,
  Vice-Regent and Standards Chair are admins while they hold the position. The Technology Chair is made admin by hand
  (User Management → Edit → **Make admin**). Nobody can remove their own admin.
- **Officers** are admins, anyone with a position, or anyone with a capability. They see the Chapter Ops menu (on a
  phone: Menu → Chapter Ops) and the **Officer tools** card on the portal home.
- **Capabilities** open pages: `finance`, `attendance`, `standards`, `service`, `pledges`, `settings`, `tree`, `members` (member records). Pages
  check capabilities, never position names. Positions are mapped to capabilities in **Chapter Settings → Positions**,
  and an admin presses **Recompute permissions from positions** on User Management afterwards.
- **Every exec position holds every capability** (owner's decision, December 2026), so all of exec can open every
  Chapter Ops page and read excuse reasons and photos. Other officers see only who is excused. The built-in defaults in
  `OpsCore.DEFAULTS` now match (they apply only where nothing is saved), so Chapter Settings is still the place to check.
  Only an admin can give a position `settings`, `standards`, `tree` or `members`.

Default map, before the chapter's own settings:

| Position | Default capabilities |
|---|---|
| Regent | finance, attendance, standards, service, pledges, settings, tree, members (admin by position) |
| Vice-Regent | finance, attendance, standards, service, pledges, settings, tree, members (admin by position) |
| Scribe | finance, attendance, standards, service, pledges, settings, tree, members |
| Treasurer | finance, attendance, standards, service, pledges, settings, tree, members |
| Corresponding Secretary | finance, attendance, standards, service, pledges, settings, tree, members |
| Marshal | finance, attendance, standards, service, pledges, settings, tree, members |
| Standards Chair | finance, attendance, standards, service, pledges, settings, tree, members (admin by position) |
| Community Service Chair | service |
| Technology Chair | settings (admin by hand) |
| Other chairs, Standards Class Rep | none |

**Statuses** (User Management, admin): Active (on roll call, pays dues, votes), Co-op, Abroad and Alumni (all keep
sign-in), plus Pledge and Pending approval in the background. A pledge pays pledge dues ($295 by default) through
**Charge PNM dues**. A new initiate is a full brother (votes, on the roll and the Demerits page) but keeps **pledge
rules** for the term he pledged: the pledge service requirement (8 hours, 3 events), no brother dues for that term (any pledge dues charged while he was a pledge stand; **Charge PNM dues** reaches only
current pledges), no service roll-over. **Pledged in** on User Management holds this: it is set automatically when a pledge is made
Active, can only be the current term, and must be set BEFORE Semester Setup starts the next term.

---

## 2. Every page, by role

**Everyone** (any approved member)

| Page | What it does |
|---|---|
| Portal home | One "Your standing" card with four rows (Demerits, Standing, Balance due, Service hours); three quick actions (Request an excuse, Log service hours, Voting); links (Portal Links); chapter calendar; officers also see Officer tools |
| My Tracker | Standing, demerit history, attendance, dues and fees, service hours, pledge progress, **Past terms** (read-only, opens as `tracker?term=F26`; appears once a term has closed) |
| Request an excuse | Absent, arriving late or leaving early; send 24 hours before; sickness: the bylaws ask for a doctor's note, a photo of it is optional; take it back while pending. Active and Pledge only |
| Log service hours | Event name typed, up to 24 hours, not a future date, not before the term started, a photo or who vouches. Active and Pledge only |
| Voting | Enter the session code; only Active brothers vote |
| Family Tree | Search, families, PNG export, backup. Editing needs `tree`; standing and notes are for exec (admin or the `tree` capability) |
| Event Timer | Everyone views; admins and rush chairs control it |

**Chapter Ops menu** (the capability that opens each page; admins pass every check)

| Page | Opens with | What it does |
|---|---|---|
| Attendance | attendance or standards | Add, edit or remove events; roll call (Everyone present, mark Absent, Save); E, L and ? letters from excuse flags; Lock In events |
| Demerits | standards or settings (settings alone is read-only) | Demerit dashboard, excuse queue (approve, deny, bulk, link an unlisted event), adjustments, standing overrides, roll-over edits, **Download term backup (JSON)** |
| Treasurer | finance | Charge dues and PNM dues, fees, payments, plans, waivers, **reverse** and **reverse charge**, buy-outs, Overpaid note, balances, Export to Excel. Current term only |
| Service Hours | service or standards | Review queue (with last term's late entries), progress, week board, credit hours in bulk |
| Marshal | pledges or standards | Create a class (unique name), add PNMs, meeting attendance, exams, readiness, initiated or de-pledged |
| Semester Setup | settings or attendance | Step 1 Start a new semester (settings; dues and carry need finance), step 2 schedule events (needs attendance or standards), step 3 zip and clear old photos (admin) |
| Chapter Settings | settings | Bylaw numbers, event types, positions, member statuses, history |
| Officer guide | any officer | This folder's `officer-guide.md` on GitHub |
| Member Record (no menu entry) | any officer capability | One person's record for any term; opened from names on User Management, Demerits or Service progress |

**Admin menu** (admin only)

| Page | What it does |
|---|---|
| User Management | Approve sign-ups; status, positions, rename, roll number, **Pledged in**; Make or Remove admin; Recompute permissions from positions. Members are listed in sections by roll number |
| Portal Links | Home links (label, address, who sees them, hide), the chapter calendar link |
| Newsletters | Publish an issue (Drive link), **Send me a test**, **Email subscribers** (about 100 emails a day) |
| Website | The public rush page: open or close, titles, GroupMe and interest form, poster and event cards |
| Standards, Regent View, Session History | Secret-ballot voting sessions, the projector board, past results and Excel export |

**Lock In**: officers create the event with the **Lock In** type and take roll. Everyone marked present gets 2 demerits
taken off in that event's term; missing it costs nothing. Late and leaving-early count as present. Never enter a hand
adjustment for it (that would credit it twice). A lock-in held before the new term is started counts in the old term.
The September 2026 lock-in was credited by hand from the old sheet; leave its event type as Other (changing it to Lock
In would credit it twice).

**Money** shows with thousands separators and no cents for whole dollars ($23,095).

### What only an admin can do
- Everything on the Admin menu; approve sign-ups; set statuses and positions; make or remove admins.
- Recompute permissions after a Positions change.
- Grant `settings`, `standards` or `tree` to a position.
- Read every excuse reason and photo.
- Download and clear old photos (Semester Setup step 3).
- Restore the family tree from a backup (only when it is empty).
- Run voting sessions.

---

## 3. The yearly calendar

- **Elections**: once a year in late November. An election session (Standards page), then new positions on User
  Management. The new exec takes over in December. Admin moves with the Regent, Vice-Regent and Standards Chair
  positions; swap the Firebase Owner seat for the Standards Chair the same week.
- **Week before the first chapter of each semester**: follow `semester-checklist.md`: statuses and positions, settle the
  old term, Semester Setup Preview then Start (code S27 or F27, start date required), schedule events, dues, photos zip
  (to the exec-only Drive folder described below) and clear, Chapter Settings only if the bylaws changed.
- **National invoice** (Oct 15 for fall, Mar 1 for spring): the Treasurer sets the due date and presses Charge dues.
  Dues are late the day after the due date, then $5, $5, then $10 a week.
- **Weekly**: the Scribe takes roll; Standards rules on excuses; the Service Chair approves hours.
- **Rush** (each semester): Admin → Website open, then closed.
- **Bid day**: PNMs approved as Pledge; the Marshal creates the class.
- **Initiation**: the Marshal presses initiated, an admin sets them Active (this sets **Pledged in**), add the littles on
  the Family Tree, download the tree backup.
- **End of semester**: no pending excuses or service; balances and credits settled; Demerits term backup (JSON) and
  Treasurer Excel to the exec-only Drive folder "Portal backups/<term>" (it holds every excuse reason and photo, and
  every brother's demerits and balances), never a folder brothers can open; family tree backup.
- **Before the Technology Chair graduates**: admin succession in `semester-checklist.md`.
- **Yearly**: the domain renewal date (registrar); Firebase Owners and GitHub organisation Owners are current.

---

## 4. Owner-only steps (need accounts beyond the portal)

- **Firebase project Owner** (console → Project settings → Users and permissions; project id `thetatauzd-2ab25`). Owners
  can read the whole database, so keep it to the Technology Chair and the Standards Chair.
- **Publishing database rules**: only with `scripts/publish-rules.sh`, with the Firebase CLI logged in as an Owner and
  `firebase.json` present. Name every changed top-level node, for example `scripts/publish-rules.sh "settings,adjustments"`.
  It refuses to drop a live node, asks first and checks afterwards. Then compare with
  `firebase database:get "/.settings/rules"`. Never paste the file into the console. Commit and publish together.
- **Shipping code**: through a GitHub pull request; only `main` deploys. Bump the `?v=` number on every portal page after
  any JS or CSS change (CLAUDE.md → Every change).
- **Apps Script deployments** (Manage deployments → edit → New version keeps the URL; never "New deployment"):
  - **RosterGateway** (sign-up autofill from the Brother List; URL in `portal/js/roster.js`) is owned by the chapter
    Gmail account.
  - **NewsletterGateway** (the newsletter email list; URL in `js/newsletter-config.js`) is owned by the same chapter
    Gmail account.
  - Both stop if that account is deleted. Steps: `portal/apps-script/README.md`.
- **Retire the old Tracker (Phase 7, pending, owner, not yet done):**
  - close the excuse and service Google Forms (Forms, Responses, not accepting);
  - make the Tracker sheet view-only;
  - remove the Tracker's "Rebuild Template" menu;
  - retire the `theta-tau-tracker-sync` skill.

  Record the date here when each is done.
- **Google Cloud**: the API key is restricted to the Identity Toolkit and Token Service APIs; Firebase Authentication →
  Authorized domains lists the sign-in domains (`portal/README.md` → Firebase Setup).
- **GitHub** organisation Owners; **domain registrar** renewal; **Drive** ownership of the Budget sheet, Forms and old
  Tracker archive (move them to a chapter-owned account).

---

## 5. Known gaps

1. **Treasurer and Demerits work on the current term only.** Settle the old term before starting a new one. Only
   **Start** carries unpaid balances (and needs the finance capability); balances not carried stay in the closed term,
   with no page to settle them (the brother still sees them under Past terms).
2. Pending excuses cannot carry: Standards must rule on them before Start. An Overpaid credit is never carried: refund it
   or reverse the payment and record it again on what they owe.
3. A late service entry approved after Start changes the closed term only; Standards corrects the roll-over on Demerits.
4. Buy-outs and carried balances ("{term} balance") cannot be reversed on the Treasurer page. Undoing a buy-out takes
   three steps: reverse the payment, **Waive** the buy-out charge, and a Standards counter-adjustment.
5. A reversed dues charge cannot be charged again: charge a fee instead.
6. **Database rules hardening (Phase 7) is not published yet.** Positions and capabilities are guarded in the page, not
   yet in the rules; adjustments can still be edited from the console, and an admin can delete a whole term's ledger.
   Plan: `ops-schema.md` → Locked nodes. The old Apps Script Gateway web app still runs until it is archived (Phase 7,
   owner, in Chrome).
7. Co-op, Abroad and Alumni members see Request an excuse and Log service hours, but the rules refuse their submissions.
8. Photos count against the database's 1 GB (about 30 to 40 MB a semester): clear them each semester.
9. There is no Firebase emulator: write paths are tested on the live database with "test" entries reversed after.
10. Phones cache old files: every JS or CSS change needs the `?v=` bump on every `portal/*.html`.
11. **Brother Updates** (a semester update form, Early Alumnus, Brother List sync) is planned, not built:
    `portal/docs/specs/2026-12-14-brother-updates-design.md` and `portal/docs/plans/2026-12-15-brother-updates.md`.

---

## 6. How to get help

- Demerits: the Standards Chair.
- Money: the Treasurer.
- Hours: the Community Service Chair.
- Site problems and accounts: the Technology Chair (admin).
- File locations (old tracker sheets, Budget, form responses, Apps Script projects): exec Drive → "Portal handoff: file
  locations".
- Code and rules: `CLAUDE.md`, `portal/README.md`, `portal/docs/ops-schema.md`.
- Personal contact details are never written in this repository: ask the outgoing exec for them.
