# Brother Updates on the portal. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Brothers send a semester update on the portal (status, Early Alumnus request, their info), statuses follow
the answers at Start, Early Alumnus requests are decided and billed on the site, and the Corresponding Secretary sends
reviewed changes to the Brother List in one batch.

**Architecture:** Pure rules in `portal/js/ops-core.js` (who must send, next status, the Brother List diff, the Early
Alumnus money entries), a small data layer `portal/js/members-db.js`, three new pages (the update form, the Brother
updates screen, the Resume bank), a takeover check in `portal/js/auth.js`, two new actions in
`portal/apps-script/RosterGateway.gs`, and new rules for five nodes.

**Tech Stack:** Static GitHub Pages, plain ES5 IIFEs, Firebase Realtime Database (Spark), Google Apps Script, node tests.

**Spec:** `portal/docs/specs/2026-12-14-brother-updates-design.md` (approved 2026-12-15). Code maps (local,
git-ignored, on the owner's Mac): `.superdesign/recon/` for the page look, and `.superdesign/recon/updates/`
(`startup.md`, `status-money.md`, `profile.md`, `gateway-rules.md`), the four reports this plan was written from.

## Corrections to the design (found while planning; binding)

- The users status key for Alumni is `alumnus` (label "Alumni"). Updates store `alumnus`, never `alumni`.
- Officer marks (`appliedAt`, `appliedBy`, `enteredBy`, `brotherList`) live in their own node `updateMarks/{term}/{uid}`,
  because a brother's own save of `updates/{term}/{uid}` would wipe them.
- The profile photo lives in `memberPhotos/{uid}`, not inside `memberProfiles`, so pages that list profiles do not
  download every photo.
- A brother's Early Alumnus request is `updates/{term}/{uid}/earlyAlum: true`; `earlyAlum/{term}/{uid}` is created at
  the decision. A recorded decision is locked except for admins.
- Approving Early Alumnus writes money, so only admins or `finance` holders can approve (every exec holds `finance`
  today). If his dues are already PAID, the page does not reverse them automatically: it tells the Treasurer to reverse
  the payment, reverse the charge, then refund or record the money (the existing route; a reversed paid charge would
  otherwise drop the payment from Collected).
- Brother List: tab `BrotherList`; header row `PC, Roll Number, Name, Major, Minor(s), Graduation, Executive Roles,
  Phone, School Email, Personal Email` (read 2026-12-14; match headers trimmed and lower-cased). Graduation is free text
  ("Spring 2028", "May 2026", "Autumn 2026", "2029").

## Global Constraints

- Branch `brother-updates` from `main` AFTER deploy 2 (branch `redesign`) is merged. Ship through a GitHub pull request
  (owner's rule), merged only with the owner's OK. Plain commits, no trailers.
- Plain ES5 IIFEs, no build step; the heritage look's shared classes (`.page-title`, `.title-rule`, `.ledger*`,
  `.chip--*`, `.stat-tiles`, `.stack-list`, `.banner`, `.tap`) for every new page; 44px taps, 16px inputs, no sideways
  scroll at 320/375/1366.
- Every new node gets a rule in `firebase-database.rules.json`; publishing is an OWNER step with
  `scripts/publish-rules.sh` (ask first). The RosterGateway redeploy is an OWNER step signed in as the chapter Gmail.
- Rules check capabilities (`members`, `finance`, `settings`), never position names.
- All status, money and diff logic is pure in `ops-core.js` with tests in `portal/ops-tests.html`
  (`node scripts/ops-tests.js`). The ledger stays append-only.
- Public repository: no real names, rolls, contact details or answers anywhere in the repo; fixtures use invented names.
- Never write the live Brother List or live member data from a test. Gateway tests run on a fake sheet in node.
- Copy: plain words, sentence case, no em dashes.
- Every portal page keeps `?v=` equal; bump once in the last task.

## Review Focus

1. A brother whose window, record or rules cannot be read (rules not yet published, offline, error) is never locked
   out: the takeover falls through to the page. Pinned in Task 4.
2. A voting page is never blocked by the takeover, whatever its URL query. Pinned in Task 4.
3. The Brother List button never writes an unticked cell, a roll that matches 0 or 2+ rows, or a cell that changed since
   the officer looked. Pinned in Task 7.
4. Early Alumnus approval with dues unpaid, partly paid, fully paid, or no dues charge at all: the right entries or a
   clear Treasurer instruction, never a silent money change. Pinned in Task 1 and Task 6.
5. Another brother (not exec, not admin) can never read GPA, phone, emails or birthday, and a brother's own save never
   wipes officer marks. Pinned in Task 2 (rules review) and Task 3.

---

### Task 0: Setup and the `members` capability

**Files:** `portal/js/ops-core.js` (`PERMS`, DEFAULTS positions), `portal/js/settings.js` (`ADMIN_ONLY_PERMS`),
`portal/js/auth.js` (NAV), `portal/ops-tests.html`, `scripts/nav-tests.js`, `portal/docs/ops-schema.md`

**Interfaces:** Produces capability key `members` ("Member records"): in `OpsCore.PERMS`, granted by admins only
(Chapter Settings guard), shown in the positions editor; NAV entries for the new pages with `perm: ['members']`
(Brother updates) and for everyone (Resume bank).

- [ ] **Step 1 (TDD):** tests: `'members is a capability'`, `'only admins grant members'` (the guard list); update the
  two tests that pin the exact capability lists (`ops-tests.html` and `scripts/nav-tests.js`).
- [ ] **Step 2:** add the capability, its label, the admin-only guard; DEFAULTS exec positions get every capability
  (matching the live `settings/positions`); NAV entries (pages arrive in later tasks: link targets `brother-updates`,
  `resume-bank`, `update`).
- [ ] **Step 3:** after merge, the owner (or controller with his OK) ticks `members` for the 7 exec positions on Chapter
  Settings and refreshes their access (as done for the other capabilities on 2026-12-14). Note it in the PR body.
- [ ] **Step 4:** Commit: `Member records capability`.

### Task 1: The pure rules (OpsCore)

**Files:** `portal/js/ops-core.js` (new section after `closingWrites`), `portal/ops-tests.html`

**Interfaces (all pure, exported on OpsCore):**
- `gradTermFromText(text)` -> 'S28' | 'F26' | null ('Spring 2028'/'May 2028' -> 'S28'; 'Fall 2026'/'Autumn 2026'/
  'December 2026' -> 'F26'; '2029' alone or junk -> null); `gradText(term)` -> 'Spring 2028' (uses `termName`).
- `mustSendUpdate(entry, windowRec, update, nowMs)` -> boolean: window open (`opensAtMs <= nowMs` and no
  `closesAtMs` or `nowMs < closesAtMs`), entry status in active/coop/abroad/pnm, no update yet.
- `isUpdateExempt(pathname)` -> true for `/portal/update`, `/portal/login`, `/portal/pending`, and the voting pages
  (`voting`, `standards`, `regent`, `history`, `chapter-results`), with or without `.html`, query or trailing slash.
- `nextStatus(entry, update, profile, newTerm, earlyAlumRec)` -> status key: approved Early Alumnus -> 'alumnus';
  pledge ('pnm') -> 'pnm'; an update's `status` ('active'|'coop'|'abroad'|'alumnus') -> it; no update and
  `profile.gradTerm` before `newTerm` (`termOrder`) -> 'alumnus'; else the current status.
- `statusChanges(directory, updates, profiles, earlyAlum, newTerm)` -> `[{ uid, from, to, why }]` (why: 'update',
  'graduated', 'early alumnus'), only where `to !== from`.
- `brotherListDiff(record, profile, row)` -> `[{ field, from, to }]` over major, minor, graduation (from
  `gradText(profile.gradTerm)`), phone, schoolEmail, personalEmail; values compared trimmed; empty `to` never clears a
  filled cell.
- `earlyAlumEntries(ledgerEntries, settings, opts)` with `opts = { term, date, meetingDate, dueDate }` ->
  `{ reversal: entry|null, charge: entry, paidDues: number }`: `reversal` only when his brother-dues charge exists and
  nothing is paid on it (`canReverseCharge`); `charge` = `{ type:'charge', item:'Early Alumnus fee', amount:
  settings.policy.dues.earlyAlumAmount, dueDate, date, accruesLate:true, demeritsIfLate: settings.policy.dues.demeritsIfLate||0 }`;
  `paidDues` = amount already paid on his dues (the page shows the Treasurer instruction when > 0).
- `duesStatusFlag(summary, status, settings)` -> null | 'reverse' (unpaid brother dues and the status no longer pays)
  | 'refund' (paid dues and the status no longer pays).

- [ ] **Step 1 (TDD):** one or more `eq` tests per function with invented fixtures, including: graduation texts above;
  `mustSendUpdate` for alumni (false), pending (false), pledge (true), window not yet open, window closed, already sent;
  `isUpdateExempt('/portal/voting?code=x')` true, `'/portal/tracker'` false; `nextStatus` for each branch;
  `statusChanges` skipping unchanged; `brotherListDiff` ignores an empty new value; `earlyAlumEntries` for dues unpaid
  (reversal + charge), partly paid (no reversal, paidDues > 0), fully paid, no dues charge (charge only); the fee item
  name must not count as dues (`duesCharge` ignores it); `duesStatusFlag` all three outcomes.
- [ ] **Step 2:** RED, implement, GREEN (`node scripts/ops-tests.js`). Commit: `Brother updates: the pure rules`.

### Task 2: Rules for the five new nodes

**Files:** `firebase-database.rules.json`, `portal/docs/ops-schema.md`, `scripts/rules-check.js` (new)

**Interfaces (rules):**
- `memberRecords/$uid` (gpa, phone, personalEmail, schoolEmail, birthday, updatedAt, source): read self, `members`,
  admin; write self (only while his record exists or creating it; never delete the whole node), `members`, admin.
  Validate: strings at most 200 chars; gpa a number 0-4.
- `memberProfiles/$uid` (major, minor, gradTerm, bio <= 1000, linkedin, societies, resumeUrl, resumeBankOk): read every
  approved member; write self, `members`, admin; `.indexOn: ['resumeBankOk']`.
- `memberPhotos/$uid`: same reads as profiles; write self, `members`, admin; validate the JPEG data URL prefix and
  length <= 90000 (the family tree's limit).
- `updates/$term/$uid` (status, away, earlyAlum, submittedAt): read self, `members`, admin; write self only while
  `updateWindows/$term` is open by `opensAtMs`/`closesAtMs` against `now`, plus `members`, admin.
- `updateMarks/$term/$uid` (appliedAt, appliedBy, enteredBy, brotherList): read self, `members`, admin; write `members`,
  admin.
- `updateWindows/$term` (opensAt, opensAtMs, closesAtMs, createdBy): read approved members; write admin, `settings`.
- `earlyAlum/$term/$uid`: read self, `members`, admin; write `members`, admin; a recorded `decision` changes only by admin.

- [ ] **Step 1:** write the rules (the exact patterns are in `gateway-rules.md` §2.3, expanded with the file's existing
  building blocks); update ops-schema.md (nodes, who reads, who writes).
- [ ] **Step 2:** `scripts/rules-check.js` (node): parses the rules file and asserts each new node exists with the
  intended read/write capability names, and that no new node is readable by approved members except
  `memberProfiles`, `memberPhotos`, `updateWindows`. Commit: `Brother updates: database rules (publish is an owner step)`.

### Task 3: Data layer

**Files:** `portal/js/members-db.js` (new, `window.PortalMembers`), `scripts/members-db-tests.js` (new, node with a fake db)

**Interfaces:** `PortalMembers.load(uid, term)` -> `{ record, profile, photo, update, marks, windowRec }` (each `{}`
when missing or unreadable; never rejects for a denied read); `PortalMembers.send(uid, term, { record, profile, photo,
update }, me)` -> one multi-path update of `memberRecords`, `memberProfiles`, `memberPhotos` (only if changed),
`updates/term/uid` (with `submittedAt`), plus `updateMarks/term/uid/enteredBy` when `me.uid !== uid`;
`PortalMembers.openWindow(term, opensAt, me)` (writes `opensAtMs`; closes the previous open window with `closesAtMs`);
`PortalMembers.loadTerm(term)` for officers -> `{ updates, marks, records, profiles, earlyAlum, windowRec }`.

- [ ] **Step 1 (TDD):** node tests against a fake db: send writes exactly the expected paths; a brother's send never
  touches `updateMarks`; an officer send adds `enteredBy`; the photo path is written only when the photo changed;
  load returns `{}` for denied reads. RED, implement, GREEN. Commit: `Brother updates: data layer`.

### Task 4: The update page and the takeover

**Files:** `portal/update.html`, `portal/js/update.js` (new); `portal/js/auth.js` (takeover in `requireAuth`, between
`redirectByRole` and `resolve(profile)`); `portal/css/portal.css`

- [ ] **Step 1:** the page per the design ("<Semester> update", name and roll read-only; status section for brothers
  only, with away details and the Early Alumnus request showing the fee from settings; "Your info" prefilled; photo via
  the shared photo helper (move the family tree's `squareThumb` into `PortalPhotos.square`); the visibility line; Send).
  `?uid=` lets an admin or `members` holder fill it in for someone (shows "Entering for <name>").
- [ ] **Step 2 (Review Focus 1, 2):** the takeover: in `requireAuth`, when `OpsCore.isUpdateExempt(location.pathname)`
  is false, load the window for the newest open term and the brother's update with a 4 s cap; if
  `mustSendUpdate(...)` is true, `location.replace('update?return=' + encodeURIComponent(path))`; on any error or
  timeout, continue normally. Pages that do not load `ops-core.js` get it loaded on demand. Node test (in nav-tests or a
  new `scripts/takeover-tests.js` with a stubbed document): exempt pages never redirect; a failed read never redirects;
  a brother who must send is redirected once.
- [ ] **Step 3:** verify in Chrome with a stubbed window and update (no writes): the form opens prefilled from the
  signed-in admin's data; Send is stubbed and captures the payload; the voting page with a code in the URL is never
  redirected. Commit: `Brother updates: the update page and the takeover`.

### Task 5: Opening the window (Semester Setup)

**Files:** `portal/semester.html`, `portal/js/semester.js`

- [ ] **Step 1:** a card "Brother updates": the next semester's code (from `OpsCore` term helpers), an "Opens on" date
  (default Jan 1 / Aug 1), Open button (admin or `settings`) calling `PortalMembers.openWindow`; shows the current
  window and how many sent. Verify with a stubbed write. Commit: `Brother updates: open the window on Semester Setup`.

### Task 6: The Brother updates screen and Early Alumnus

**Files:** `portal/brother-updates.html`, `portal/js/brother-updates.js` (new); `portal/js/treasurer.js` (flag)

- [ ] **Step 1:** counts; tab "Status" (everyone's next status from `statusChanges` with why, the "Status changes to
  apply" list with an admin-only Apply that calls `PortalOps.saveUser` and writes `updateMarks.appliedAt`); tab "Not
  sent yet"; Export to Excel (members only).
- [ ] **Step 2 (Review Focus 4):** Early Alumnus list: requests from updates; Approve/Deny with a meeting date for
  admin or `finance` holders. Approve writes, in one update: `earlyAlum/term/uid` (decision), the ledger entries from
  `earlyAlumEntries` (each with createdBy/createdByName/createdAt), and, when the semester has started, the status via
  `saveUser`; when `paidDues > 0` it writes no reversal and shows "Dues already paid: reverse the payment and the charge
  on the Treasurer page, then refund or record it." Verify each money case with stubbed writes and invented fixtures.
- [ ] **Step 3:** Treasurer: `duesStatusFlag` chip on a brother's row ("Charged dues, now Co-op") and a Balances filter
  option "Dues to fix". Commit: `Brother updates: officer screen, Early Alumnus, Treasurer flag`.

### Task 7: Brother List sync (RosterGateway v2)

**Files:** `portal/apps-script/RosterGateway.gs`, `portal/apps-script/README.md`, `scripts/roster-gateway-tests.js`
(new, the `newsletter-tests.js` sandbox pattern), `portal/js/brother-updates.js` (tab "Changes for the Brother List")

**Interfaces:** gateway actions per `gateway-rules.md` §1.5: POST-only `rowsFor { idToken, rolls }` (only rolls that
belong to portal accounts; returns name + the six fields) and `updateRows { idToken, rows: [{ roll, fields: { field:
{ to, from } } }] }` -> per-row and per-field results ('updated', 'same', 'no column', 'changed since', 'not found',
'ambiguous'); `requireMembers` reads the caller's `users/{uid}` through the REST API with his token;
`WRITE_SHEET_NAME = 'BrotherList'`; lock and flush; text-safe writes; `ROSTER_GATEWAY_VERSION = 2` in `ping`.

- [ ] **Step 1 (TDD, Review Focus 3):** node tests on a fake sheet: refuses GET, refuses a non-members caller, writes
  only given fields, skips a cell that changed since, 'ambiguous' for a duplicate roll and writes nothing, never writes
  name or roll, phone '8035551234' stays text. RED, implement, GREEN.
- [ ] **Step 2:** the tab: for each brother who sent, `brotherListDiff` against `rowsFor`; checkboxes ticked by default;
  "Update Brother List (N selected)"; results shown per field; `updateMarks.brotherList` records sent fields. Until the
  owner redeploys, the tab says "The Brother List script needs the new version (owner step)" when `ping` reports
  version < 2.
- [ ] **Step 3:** README: the redeploy steps (copy the newsletter section) and that `rowsFor` returns contact details to
  exec only. Commit: `Brother List sync: rowsFor and updateRows`.

### Task 8: Start applies statuses

**Files:** `portal/js/semester.js`, `portal/semester.html`

- [ ] **Step 1:** the Start preview lists `statusChanges(...)` for the new term; Start (admin) applies them in its
  multi-path update with `users`, `directory` and `statusHistory` paths built by a shared helper extracted from
  `PortalOps.saveUser` (`PortalOps.userWrites(uid, patch, me, settings)` -> paths); a non-admin starter sees the list
  with "An admin applies these" and the page's admin Apply button. Dues for the new term use the NEW statuses. Verify
  with stubbed writes. Commit: `Start applies next-semester statuses`.

### Task 9: Family Tree card and the Resume bank

**Files:** `portal/js/family-tree.js`, `portal/js/family-tree-core.js`, `portal/resume-bank.html`,
`portal/js/resume-bank.js` (new)

- [ ] **Step 1:** the card reads `memberProfiles/{uid}` and `memberPhotos/{uid}` for the tree member matched by roll
  number (the "Me" button's mapping), preferring them over `familyTree/members` values; pure merge
  `FamilyTreeCore.cardView(treeMember, profile)` with a test.
- [ ] **Step 2:** Resume bank page (every approved member): brothers with `resumeBankOk`, name, major, graduation,
  LinkedIn, resume link; heritage look. Commit: `Profiles on the Family Tree; Resume bank`.

### Task 10: Fall 2026 import

**Files:** `portal/import-updates.html`, `portal/js/import-updates.js` (new, admin only)

- [ ] **Step 1:** the admin downloads the "Brother Updates Fall 2026 (Responses)" sheet as CSV and picks it on this
  page; a pure `OpsCore.importRow(csvRow)` maps columns to record/profile fields (graduation via `gradTermFromText`,
  dates to YYYY-MM-DD, GPA 0-4, Drive links kept as links; co-op, Early Alumnus and the picture are not imported) with
  tests; the page matches rows to accounts by roll number (latest answer wins), previews counts (matched, no account,
  skipped), and writes only on the admin's confirm. Never commit the CSV. Commit: `Fall 2026 updates import`.

### Task 11: Docs, cache number, full check, owner steps

- [ ] **Step 1:** officer-guide (Brother updates, Early Alumnus, Resume bank), exec-handover (the yearly calendar now
  includes opening updates), semester-checklist (open the window; apply statuses at Start), ops-schema (done per task).
- [ ] **Step 2:** bump `?v=` on every page once; all node suites; ids-check; layout check on every page at 320, 375
  and 1366; a stubbed end-to-end in Chrome (open a window in memory, the takeover, send, the officer screen, a stubbed
  Brother List send, a stubbed approval).
- [ ] **Step 3:** the PR body lists the owner steps in order: publish the rules (`scripts/publish-rules.sh` naming the
  five new nodes), redeploy RosterGateway as the chapter Gmail, tick `members` for the exec positions, run the Fall 2026
  import, open the Spring 2027 window. Commit: `Brother updates: docs and cache number`.
