# Brother Portal: Technical Documentation

The Brother Portal is a Firebase-backed private member portal for active brothers of Theta Tau Zeta Delta. It lives in the `/portal/` directory and is hosted on GitHub Pages alongside the main site, no server required.

New exec: start with [`docs/exec-handover.md`](docs/exec-handover.md) (every page by role, the yearly calendar, owner-only steps, known gaps).

---

## Table of Contents

1. [Firebase Setup](#firebase-setup)
2. [First Admin User](#first-admin-user)
3. [Security Rules](#security-rules)
4. [File Structure](#file-structure)
5. [Authentication & Roles](#authentication--roles)
6. [Chapter Ops](#chapter-ops)
7. [Voting System](#voting-system)
8. [Session Flow](#session-flow)
9. [Database Schema](#database-schema)
10. [Session History & Export](#session-history--export)
11. [Event Timer](#event-timer)
12. [Website settings (rush page)](#website-settings-rush-page)
13. [Newsletters](#newsletters)
14. [What to Update](#what-to-update)

---

## Firebase Setup

1. **Create a Firebase project** at [console.firebase.google.com](https://console.firebase.google.com).

2. **Enable Google Sign-In**
   - Authentication → Sign-in method → Google → Enable. Set a support email.

3. **Enable Realtime Database**
   - Build → Realtime Database → Create Database. Choose a region. Start in **locked mode**.

4. **Apply security rules**
   - Brand-new database: `firebase use <your-project-id>`, then `firebase deploy --only database` (there is nothing live
     to lose yet). Every later change: `scripts/publish-rules.sh`, see [Security Rules](#security-rules).

   Note: newsletters intentionally do **not** use Firebase Storage, Cloud Storage for Firebase now requires the paid Blaze plan even within the free-tier quota, and this project stays on the free Spark plan. Newsletter PDFs live in Google Drive; only a share link is stored in the database. See [Newsletters](#newsletters).

5. **Get your web config**
   - Project Settings (gear icon) → Your apps → Add app → Web. Register the app, then copy the `firebaseConfig` object.

6. **Add config to the portal**
   - Open `portal/js/firebase-config.js` and replace the placeholder values with your Firebase project's config.
   - The Firebase web `apiKey` is public by design: it names the project, and the database rules protect the data. See step 8.

7. **Authorize your domain**
   - Authentication → Settings → Authorized domains. Add your GitHub Pages domain (e.g. `thetatauzd.github.io`) and any custom domain (e.g. `thetatauzd.org`).

8. **Restrict the API key** *(recommended)*
   - [Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials → your API key → **API restrictions**: allow only Identity Toolkit API and Token Service API (what Google sign-in uses), then check that signing in to the portal still works. Do not use a website (HTTP referrer) restriction: `RosterGateway.gs` checks sign-in tokens with this key from Apps Script, which sends no referrer, so sign-up autofill would stop working.

---

## First Admin User

Firebase has no built-in admin bootstrap. Set up the first admin manually:

1. Open the portal and sign in with Google. Submit the registration form with your name and roll number, this creates your user record in the database with `role: "pending"`.
2. In the Firebase console, go to **Realtime Database → users → {your-uid}**.
3. Change `role` from `"pending"` to `"admin"`, and add `status` with the value `"active"`.
4. Refresh the portal, you will be redirected to the portal home with full admin access.
5. On **User management**, open **Refresh everyone's permissions** and press **Recompute permissions from positions** once: it puts you in the directory, which the other pages read.

From there you can approve other brothers and assign roles from the **Admin** panel.

---

## Security Rules

Rules are in `firebase-database.rules.json` at the repo root. Key principles:

- Only approved members who are not pledges can find, read or join a voting session.
- Brothers can only write their own vote (`auth.uid === $uid`), in a session that exists and has not ended. A ballot is a
  choice of at most 220 characters without line breaks, or scores from -2 to 2.
- Only `admin` can create and close polls. The Regent, the Vice-Regent and the Standards Chair are admins.
- Only `admin` and `rush_chair` roles can control the event timer.
- `sessionHistory` is readable and writable only by `admin`.
- Connected brothers presence node (`connectedBrothers/$uid`) is written and read by that person and by `admin`, used for the list of who is here and for kick detection.
- `newsletters` is publicly readable (powers the public `/newsletter` page) but writable only by `admin`.
- Chapter Ops, family tree and site nodes check capabilities (`users/{uid}/perms`), not roles: see
  [`docs/ops-schema.md`](docs/ops-schema.md) → Rules summary and Locked nodes. The Phase 7 hardening (locked
  `settings/mode`, `sheetPolicy` and `sheetAliases`; append-only adjustments; no whole-term ledger delete;
  a rules guard on who may grant settings, standards, tree and members) is **live (published 2026-12-16)**.
- The Brother updates nodes (`memberRecords`, `memberProfiles`, `memberPhotos`, `updates`, `updateMarks`,
  `updateWindows`, `earlyAlum`) are **live (published 2026-12-16)**. GPA, phone, emails and birthday
  (`memberRecords`), the semester answers (`updates`), officer marks and Early Alumnus decisions are readable only by
  the brother, `members` holders (exec) and admins; profiles, photos and the windows by every approved member.
  Both were published together on 2026-12-16 with
  `scripts/publish-rules.sh "users,settings,terms,imports,ledger,adjustments,proof,memberRecords,memberProfiles,memberPhotos,updates,updateMarks,updateWindows,earlyAlum"`,
  and the script reported that the live rules match the file. After any later publish, check them again with
  `firebase database:get "/.settings/rules"`.
- `terms` are written one at a time; a closed one only by `admin`. Once a term is finalized (`finalizedAt`) brothers and pledges can no
  longer send, change or take back its service and PD hours. The change log only grows, and each line is signed by its writer.

**Publish the rules only with `scripts/publish-rules.sh`.** The live rules must never lose a node: an older copy of
this file (for example from before Chapter Ops) silently removes rules and can let any Google account make itself admin.
From the repo root, on a branch that has `firebase.json`:

```
scripts/publish-rules.sh                    # nothing at the top level may change
scripts/publish-rules.sh "site,familyTree"  # name every top-level node you meant to add or change
```

It stops without publishing if the file would remove a live node, touch a node you did not name, or drop the
`users/$uid` guard that keeps new sign-ups from making themselves admin. It prints every changed rule, asks before
publishing, and checks afterwards that the live rules equal the file. Never paste the file into the console instead.
Nodes the site no longer uses are named in `RETIRED` at the top of the script: their rules may go, but only once they hold no data. The order
matters, because a page that still uses such a node is refused as a whole:

1. Put the site that no longer uses the node live, and wait a day, so nobody has an old page open.
2. Back up the database, outside this repository. Delete the node (Firebase console).
3. Publish, not while a vote is running, and name every node whose rules change (without the names the script stops and lists them); for
   the rules of December 2026: `scripts/publish-rules.sh "users,sessionByCode,sessions,sessionHistory,terms,service,pdHours,changeLog"`.
   Then hold a short test vote with a brother who is not an admin: Yes, No, Abstain and a choice
   typed by hand with an accent.
4. Some weeks later, take the name out of `RETIRED`.

**The way back**, when something that worked is refused: take the rules file from before the change and publish it, naming every node that
differs, the retired ones too. For the rules of December 2026 (votes, terms, change log):

```
git show b94f06d:firebase-database.rules.json > firebase-database.rules.json
scripts/publish-rules.sh "users,sessionByCode,sessions,sessionHistory,terms,service,pdHours,changeLog,roster,rosterByName,imports"
git checkout firebase-database.rules.json
```

It needs the Firebase CLI logged in as a Firebase project Owner (see `docs/exec-handover.md` → Owner-only steps).

---

## File Structure

```
portal/
├── index.html            # Home
├── login.html            # Google Sign-In + self-registration
├── pending.html          # "Waiting for approval" screen (auto-redirects on approval)
├── voting.html           # Brother voting page (enter code → vote)
├── standards.html        # Standards session control panel
├── regent.html           # Regent display board (projector view)
├── admin.html            # User management (admin only)
├── history.html          # Session history & export (admin only)
├── chapter-results.html  # Chapter-friendly results view (pass/fail, no percentages)
├── timer.html            # Synchronized event timer
├── newsletters-admin.html # Upload & manage chapter newsletters (admin only)
├── tracker.html          # Stats: standing, demerits, attendance, dues, service, PD hours,
│                         #   pledge progress, Past terms (js/ops-tracker.js)
├── tracker-preview.html  # Redirect to tracker (old bookmarks)
├── excuse.html, log-service.html, log-pd.html   # Brothers' excuse, service-hours and PD-hours forms (active and pledge)
├── attendance, standards-board (menu: Demerits), treasurer, service, pd-hours, marshal, member, semester, settings .html
│                         # Officer tools (member = Member Record, opened from names)
├── brothers.html         # Everyone in the chapter now, with photos, search and name practice
├── pledge-week.html      # A pledge's weekly form; join.html: the short address of the pledge sign-up code
├── service-board.html, pd-board.html   # The leaderboards (service hours, PD hours), with a big-screen view for chapter
├── family-tree.html      # Big/little family tree
├── update.html           # The semester update (the takeover sends brothers here while a window is open)
├── brother-updates.html  # Officers (members capability): updates, statuses, Early Alumnus, Brother List sync
├── minutes.html, minutes-edit.html   # Chapter minutes (brothers, not pledges) and the Scribe's page to write them
├── email.html            # Exec writes an email to a group of brothers or pledges, sent from regent@
├── resume-bank.html      # A member's own resume (upload, replace, remove) and the ones members share (every approved member)
├── portal-links.html, site-admin.html   # Admin: home page links, public rush page
├── ops-tests.html       # Test page (pure code, invented names)
├── docs/                 # exec-handover.md, officer-guide.md, semester-checklist.md, ops-schema.md, specs/, plans/ (not served)
├── apps-script/          # RosterGateway.gs (sign-up autofill, Brother List sync), NewsletterGateway.gs, RegentGateway.gs (slides in, minutes and exec's emails out), RegentResumes.gs (the resumes in regent@'s Drive), RegentWeekly.gs (weekly emails: built, not live), setup README
│
├── css/
│   └── portal.css        # All portal styles: Collegiate heritage tokens at the top; shared header, cards,
│                         #   ledger rows, stat tiles, chips, .stack-table
│
└── js/
    ├── firebase-config.js  # Firebase project config, EDIT THIS with your keys
    ├── wall.js             # What the sign-in wall says while a page loads: bar, text, Reload (draws only)
    ├── auth.js             # Auth state, role checks, nav init, sign-in/out; opens the wall
    ├── db.js               # Realtime Database helpers (refs, vote submission, aggregation)
    ├── voting.js           # Brother voting page logic
    ├── standards.js        # Standards session and poll control logic
    ├── regent.js           # Regent display board logic
    ├── admin.js            # Admin user management logic
    ├── newsletters.js      # Newsletter upload/list/delete logic
    ├── timer.js            # Synchronized timer logic
    ├── ops-core.js         # Chapter Ops math (pure): demerits, dues, late fees, service, PD hours, pledges
    ├── ops-db.js           # Chapter Ops Firebase glue (PortalOps)
    ├── ops-tracker.js      # Stats and the home tiles
    ├── roster.js           # Sign-up autofill and the Brother List sync (PortalRoster; ROSTER_GATEWAY_URL)
    ├── members-db.js       # Brother updates data layer (PortalMembers: load, send, saveResume, openWindow, loadTerm)
    ├── update.js, brother-updates.js, resume-bank.js   # one script per Brother updates page
    ├── resume-card.js      # The card for one member's resume, on the Resume bank and the update page
    ├── attendance.js, standards-board.js, treasurer.js, service.js, pd-hours.js, marshal.js, semester.js, settings.js,
    │   member.js, excuse.js, log-service.js, log-pd.js    # one script per Chapter Ops page
    ├── pledge-core.js, pledge-db.js, home-pledge.js, pledge-week.js   # Pledges: pure code, reads, their Home, the weekly form
    ├── marshal-setup.js    # Set up tab of the Pledge dashboard (marshal.js has the other three)
    ├── minutes-core.js, minutes.js, minutes-edit.js   # Chapter minutes: pure code, the page, the Scribe's page
    ├── minutes-import.js, minutes-qr.js   # The chapter slides sorted into minutes (closed parts left out), and their QR codes
    ├── brothers.js         # The Brothers page (PortalBrothers)
    ├── hours-board.js      # Both leaderboard pages
    ├── review-card.js      # What Review service hours and Review PD hours both do: the hours, the cards, the decisions, Progress
    ├── home-lists.js       # The page lists and big buttons on Home, from NAV in auth.js (PortalHomeLists)
    ├── home-next.js        # Coming up on Home, from the chapter minutes (PortalHomeNext)
    ├── message-core.js, email.js   # Email the chapter: who gets it and the email (pure, also in the regent@ script), the page
    ├── regent-mail.js      # Asks the regent@ script for slides, the minutes email, exec's emails and the resumes (REGENT_GATEWAY_URL)
    ├── site-admin.js       # Admin → Website (rush page)
    └── family-tree-core.js, family-tree.js, portal-links-core.js, ops-photos.js, …
```

---

## Authentication & Roles

Sign-in is **Google only**, and Google asks every time which account to use. After signing in for the first time, brothers complete a self-registration form (name and roll number). Their account is set to `pending` until an admin approves it.

| Role | Access |
|---|---|
| `pending` | Waiting screen only. Auto-redirects to Home the instant an admin approves. |
| `brother` (and `pnm`, `standards`, `regent`) | Home, voting, results, Stats, family tree. A pledge (`pnm`) who opens the voting page only reads that voting is for brothers. |
| `rush_chair` | All above + Event Timer controls. |
| `admin` | Full access: all pages, Session control and Regent display, session history, user management, timer controls. The Regent, Vice-Regent and Standards Chair are admins while they hold the position; the Technology Chair is made admin by hand. |

Role is stored in `users/{uid}/role` in the Realtime Database. It is recomputed from status and positions when an
admin saves someone on User Management (`OpsCore.roleFor`; `legacyRole` is its fallback). The Session control and Regent display pages are admin-only, as
they were before Chapter Ops, whatever the role says.

Chapter Ops pages are opened by capabilities (`users/{uid}/perms`, derived from positions) instead of roles:
`finance`, `attendance`, `standards`, `service`, `pd`, `pledges`, `settings`, `tree` and `members` (Member records: the
Brother updates screen and the private member records). Only an admin may grant `settings`, `standards`, `tree` or
`members` (`OpsCore.ADMIN_ONLY_PERMS`). An **officer** is an admin, anyone with a position, or anyone with a capability
set to true (`PortalAuth.isOfficer`). Officers see the **Officer tools** menu and, on Home, the same list or, for a chair who runs one part of
the site, a card with a big button to it; the Regent, Vice-Regent, Standards Chair, Scribe and Treasurer get both, with their own job on the button (`js/home-officer.js`).
Menus and Home are built from `NAV` in `js/auth.js`, under headings; on a phone Officer tools and Admin fold open in the Menu list.

**The update takeover** (`requireAuth` in `js/auth.js`): while a semester update window is open, an Active, Co-op or
Abroad brother who has not sent his update is sent to `update.html` from every page except the exempt
ones (update, login, pending, the voting pages, timer, attendance, help; the same list as `OpsCore.UPDATE_EXEMPT`). A pledge is asked too, but only by the button on his Home. Any read
that fails lets the page load: nobody is ever locked out. Details: [`docs/ops-schema.md`](docs/ops-schema.md) →
Brother updates.

**Tools from other sites** (`PortalAuth.loadTool` in `js/auth.js`): the Excel, zip and QR code tools load from their CDN when a button
needs them, never with the page, and the browser runs a file only when it matches the hash in `TOOLS` there. A new version needs a new
hash. Session control alone has the zip tool in the page, for the slide import: its tag comes from `CDN` in `scripts/site-parts.js`, with the same hash.

---

## Chapter Ops

Attendance, excuses, demerits, dues, service hours, PD hours and pledges. The full reference is
[`docs/ops-schema.md`](docs/ops-schema.md); the steps for each officer are on the site (`help.html`, text in `js/help-guides.js`), the long version is [`docs/officer-guide.md`](docs/officer-guide.md);
the start and end of each semester are in [`docs/semester-checklist.md`](docs/semester-checklist.md). The 2027 exec's
guide is [`docs/exec-handover.md`](docs/exec-handover.md).

**The site is the record** (since December 2026; one-way). Brothers use Stats and the site's excuse and service
forms. Officers work on the Officer tools pages. Fall 2026 keeps the retired sheet's numbers in `settings/sheetPolicy`:
never delete it. Each closed term keeps its own numbers in `terms/{term}/policy`.

**Tests** (none of them touch Firebase):
```
node scripts/ops-tests.js           # OpsCore; also run every other scripts/*tests.js
node scripts/ids-check.js           # every id a page script looks up exists in the page
# in a browser, with python3 dev-server.py 8080 running:
#   http://localhost:8080/portal/ops-tests.html   OpsCore and FamilyTreeCore; every line must say OK
# in a signed-in tab (load the script with a script tag; usage is in each file's header comment):
#   scripts/layout-check.js   layout at 375 and 1366 px (overflow, inputs, taps)
#   scripts/totals-check.js   Fall 2026 totals unchanged (save, then compare)
```
There is no Firebase emulator, so write paths are tested on the live database with "test" entries that are reversed
right after.

**This repository is public**, and GitHub Pages serves every file on `main` except what `_config.yml` excludes
(`CLAUDE.md`, `AGENTS.md`, `portal/docs/`, and the tooling: READMEs, `portal/apps-script/`, `scripts/`, the test
page (`portal/ops-tests.html`), `dev-server.py` and the Firebase files). Excluded files are still public on GitHub. Never commit personal data: no brothers' names next to demerits,
standing, money or notes, no phone numbers, private emails or student IDs, no export of the database, the retired Tracker
sheet or the family tree poster file. Test fixtures use invented names.

---

## Voting System

### Poll Types

| Type | Ballot | Notes |
|---|---|---|
| **Rush Prelim** (`rush_prelim`) | +2 / +1 / 0 / -1 / -2 per candidate | Scorecard over ~200 candidates. Leaderboard sorted by total score. What-if min score in history. |
| **Rush Bid** (`rush_bid`) | Yes / No / Abstain | 75% threshold (yes / (yes+no)). Abstains excluded. |
| **Motion** (`motion`) | Yes / No / Abstain | Same math as Rush Bid. Threshold set at poll creation. |
| **PNM Vote** (`pnm_vote`) | Yes / No / Abstain | 75% threshold. Standards sees a flag for anyone 2 standard deviations below the mean. |
| **PNM De-pledge** (`pnm_depledge`) | Yes / No | >50% to de-pledge. No abstain. Triggered automatically when Standards confirms a flagged PNM. |
| **Regular Vote** (`regular`) | Custom options | Options defined at session creation (Yes/No, Yes/No/IDK, or custom text list). |
| **Ranked Scorecard** (`ranked`) | +2 / +1 / 0 / -1 / -2 per candidate | Older session type, same mechanics as Rush Prelim. |
| **Election** (session type `election`; each poll is `regular` with `election: true`) | That position's names, plus Abstain | One poll per position, each with its own names (`options`). A name is elected with more than half of all ballots cast, Abstain included (bylaws Art. III Sec. 2); otherwise **Runoff or revote** adds "<position> (round N)" after it, prefilled with the top two plus ties. Secret ballot: no per-name totals while the poll is open, no "Who voted what" table, history and exports keep totals only, and each ballot is deleted when the session ends. Helpers: `PortalDb.parseSlate`, `electionTally`, `runoffChoices` (tests: `node scripts/election-tests.js`). |

### Secret ballot (every vote)

Every vote is a secret ballot, not only elections. The portal never shows or saves who voted what:
- While a poll is open, Standards sees only how many ballots are in. The results show when the poll closes
  (next to the live "waiting on" list, moving totals would show how each brother voted).
- There is no "Who voted what" table, and the exports hold totals and percentages only.
- The Regent display reads the name, type, `rosterIndex` and status of the poll that is up and who has voted
  (`hasVoted`), never the whole poll: the ballots are in it.
- When Standards ends the session, voting stops at once (`meta/status` = `ended`, `meta/endedAt`). Then one atomic
  write (`finishEnding` in `portal/js/standards.js`) saves the totals to history (`aggregation`, `ballots`) and
  deletes every poll's `votes`, `hasVoted` and `progress`, so the record and the deletion never come apart. The same
  write deletes the slide deck (`roster`: photos, grades, test results), which only a running vote shows. If the
  session cannot be read, nothing is written. The access code is released after that write, and only while it
  still points at the session; until then pressing End session again, reloading Session control, or entering
  the code again finishes the job (a new session takes the code only once the old one is finished). A saved
  history (with any rename or label) is kept on a retry.
- A `.validate` rule refuses a ballot (`votes`, `hasVoted`, `progress`) in a session whose `meta/status` is
  `ended`, for everyone including admins (a `.write` grant higher up cannot override a `.validate`), so a phone
  that was offline cannot add one after the end. Deletes are not affected.
- Picks kept on a phone (`pending_{sid}_{pid}`, `quiz_{sid}_{pid}` in localStorage) are removed when the Voting
  page sees the session end or the brother removed (while open, or on the next visit), and every saved pick is
  removed at sign-out.
- History saved before December 2026 had a `voters` list. On 2026-12-06 those were turned into totals and
  deleted by a one-time script, `scripts/secret-ballot-cleanup.js`, since removed (it is in git history).
- Helpers in `portal/js/db.js`: `savedTotals`, `ballotCount`, `optionShares`, `candidateTotals`. A ranked
  aggregation keeps each candidate's score spread (`dist`, keys `s2` ... `s-2`) so history can still show it.
  Tests: `node scripts/secret-ballot-tests.js`.

### Thresholds

Thresholds are **not adjustable during an active vote**. They are fixed at poll creation. **Session History** shows each round's saved totals with a pass or fail mark (a scorecard round against its saved cutoff); it has no control to recalculate a past result.

---

## Session Flow

### Standards (session creator)

1. Go to **Session control** and choose a session type:
   - **Ranked Scorecard**, for Rush Prelim (add candidate list).
   - **Regular Vote**, choose Yes/No, Yes/No/IDK, or custom options.
   - **Election**, paste the slate, one position per line: `Regent vote: Alex Smith, Jordan Lee`. Each line becomes its own poll. More positions can be added once the session is open.
2. Enter an access code (e.g. `CHAPTER26`) and click **Open the session**.
3. Add polls to the queue (name + type). Hit **Enter** or the Add button.
4. Click **Open poll** to start voting. Brothers see the poll live.
5. Click **Close poll**, votes are locked, aggregation is saved and the results show, next poll auto-advances (an election poll stays on screen to show who has a majority and offer a runoff; press **Next poll** to move on).
6. Click **End session**, all brothers are disconnected, the totals are saved to history, and every ballot (and who voted) and the slide deck with its photos are deleted.

If the page is accidentally refreshed, the session auto-reconnects using the same code.

### Brothers (voters)

1. Go to **Voting** and enter the session code.
2. Wait for a poll to open, the waiting screen shows "Up next" and a poll counter.
3. Vote. Confirmation shown immediately. Individual votes are anonymous to other brothers.
4. If kicked by Standards, a kicked screen appears and they are removed from the session.
5. When Standards ends the session, an "ended" screen appears.

### Regent

1. Go to **Regent display** and enter the session code.
2. Real-time display of who has **not** voted (names disappear as they vote).
3. The vote count (voted / in session) updates live.
4. When all votes are in, an "Everyone has voted" banner appears.
5. When Standards closes a poll, the board says voting is closed until Standards moves on (an election stays there while Standards checks the majority and adds a runoff).

---

## Database Schema

```
users/
  {uid}/
    email, name, rollNumber, role, createdAt

sessionByCode/
  {CODE} = sessionId          # Lookup table: code → session ID. Removed when session ends.

sessions/
  {sessionId}/
    meta/
      accessCode, createdBy, createdAt, status ('active' | 'ended'), endedAt, sessionType
    currentPollIndex            # Index into pollOrder array
    pollOrder                   # Array of poll IDs in queue order
    roster/                     # Only with a slide deck: { number, name, photo, gpa, ... } per candidate.
                                # Deleted when the session ends.
    polls/
      {pollId}/
        name, type, status ('upcoming' | 'open' | 'closed')
        threshold               # For yes/no types
        minimumScore            # For ranked/prelim types
        candidates              # Array of names (ranked/prelim only)
        votes/
          {uid}/ vote, votedAt
        hasVoted/
          {uid} = true          # Lightweight node for Regent display
        aggregation/
          # yes/no types: { yes, no, abstain }
          # ranked types: { candidateScores: { name: { total, count, dist: { s2, s1, s0, s-1, s-2 } } }, totalVoters }
          # (votes are deleted when the session ends; the aggregation stays)
    connectedBrothers/
      {uid} = timestamp         # Presence. Removed on disconnect/kick.

sessionHistory/
  {sessionId}/                  # Totals saved when Standards ends session (secret ballot)
    accessCode, endedAt, createdAt, createdBy
    sessionTitle, label         # Editable later on the history page (Edit)
    polls/
      {pollId}/ name, type, threshold, minimumScore, candidates, options, aggregation, result, ballots, secret
                # never who voted what

timers/
  active/
    status ('running' | 'paused' | 'stopped')
    title, duration, switchingTime, repeat    # seconds
    currentPhase ('main' | 'switching'), round, startedAt, elapsed    # startedAt: when this phase began or was resumed; elapsed: seconds counted before that
    createdBy
```

Chapter Ops, the family tree, the portal home links and the rush page settings have their own nodes. They are listed
with their rules in [`docs/ops-schema.md`](docs/ops-schema.md).

---

## Session History & Export

Session history is saved automatically when Standards clicks **End session**. It is under **Officer tools → Session history** (admin only).

**History page features:**
- Sessions are grouped by year: one dropdown per year, newest first, and the newest year starts open.
- Click any session card to expand it. Candidates show each round's yes % (or score total and spread), other votes
  show each choice's share of the ballots. Secret ballot: totals and percentages only, never who voted what.
- **Edit**: rename a past session and give it a label (for example "Bid vote" or "Motion"). Saved as
  `sessionTitle` and `label`; clearing a field removes it.
- **Show chapter**: opens `chapter-results.html`, the list of who passed and who did not (highest share of yes first, without percentages), for the projector.
- **Export Excel**: downloads `.xlsx` with an **Overview** tab first (candidate or vote, round, result, ballots), then one
  tab per candidate and per other vote with each choice's share.
- **Delete**: permanently removes the session from history.

---

## Event Timer

The synchronized event timer at `/portal/timer.html` is controlled by admins and rush chairs. All connected devices see the same countdown in real time.

- **Start / Pause / Resume / Stop**, admin/rush_chair only.
- Supports decimal minutes (e.g. `2.5` = 2 minutes 30 seconds).
- Uses Firebase server time offset to stay synchronized across devices.
- Every open page goes on through the switch time and the next rounds by itself, also when no admin or rush chair has the page open.
- Every open page beeps at each change of phase or round, once somebody has tapped it (browsers block sound before that). A page that finds the change more than 3 seconds late, after sleeping for example, shows the right phase without a beep.

Timer state is stored in `timers/active` in the Realtime Database.

---

## Website settings (rush page)

Admins open **Admin → Website** (`portal/site-admin.html`, `portal/js/site-admin.js`) to run the public rush page
without touching code: open or close rush, set the title, the next semester, the GroupMe invite and an interest-form
link, upload the poster and one picture per event card, and reorder or remove cards.

- Text is saved under `site/rush` (state, titles, links, card titles and details: about 1 KB). Pictures are saved
  separately under `site/rushPictures` (poster and one per card), shrunk in the browser to JPEG data URLs of at most
  100,000 characters each, so the project stays on the Spark plan. Both are world-readable and admin-written only;
  nothing personal (no names, no emails) is ever saved there.
- `rush.html` decides open or closed from `js/rush-config.js` in the page head, requests `site/rush` right away
  (holding both states hidden for at most 1.5 s), and then applies whatever `site/rush` says. It downloads
  `site/rushPictures` only while rush is open, so a closed rush page costs visitors about 1 KB of the free plan's
  10 GB/month download allowance. The page reads the database with plain HTTPS requests, not the Firebase SDK.
- "Title while open" and "Next semester, shown while closed" are filled in from the date (`RUSH_DATES` in `js/rush-config.js`). A saved semester
  whose rush is over counts as empty on the public pages, and a rush left open closes itself there a month after its season (March 1 or
  November 1).
- New semester: swap the pictures, fix the dates, switch rush to open, save.
- When rush closes: switch to closed, check the next semester and save. Visitors download no pictures while rush is
  closed, so the pictures can stay for next semester. Do not use "Clear everything saved here" for this: it also wipes
  the interest-form link and the next semester, and the page falls back to `js/rush-config.js`.
- The poster and cards checked into `rush.html` belong to `staticCardsSemester` in `js/rush-config.js` (Fall 2026).
  They show only while the open title names that semester, so an old schedule never appears under a new title.
- The `site` and `familyTree` rules are live. A new top-level node needs its rule published with
  `scripts/publish-rules.sh "<node>"` before saving works.

## Newsletters

Chapter newsletters are published by admins from `/portal/newsletters-admin.html` and shown publicly (no login required) at `/newsletter`, the main site's newsletter archive.

**Deliberately does not use Firebase Storage.** As of late 2024, Cloud Storage for Firebase requires the paid Blaze plan even to stay within the free-tier quota. To keep this project on the free Spark plan (no billing, no card on file), newsletter PDFs live in **Google Drive** instead, only a share link is stored in Firebase.

**Admin publish flow** (`portal/newsletters-admin.html` + `portal/js/newsletters.js`):
1. Admin uploads the PDF to Drive and sets sharing to "Anyone with the link" (Viewer).
2. Admin pastes the Drive link into the form, along with a title, issue date, optional description, and the photo for the email (a list of photos already on the website).
3. A metadata record is written to Realtime Database under `newsletters/{pushId}`: `title`, `date`, `description`, `fileURL` (the Drive link), `photo` (a key of `EMAIL_PHOTOS`, for the email; older issues have none and get the chapter group photo), `uploadedAt`. Who published it is not stored: anyone can read this node. Each row of the table can change its email photo, which saves `photo` straight away.
4. **Delete** removes the database record (the file itself stays in Drive, delete it there separately if you want it fully gone).

**Public page** (`/newsletter.html`, repo root): reads the `newsletters` node directly (public read, no auth) and lists newsletters newest-first with a link to each PDF. Each issue has `id="issue-<pushId>"`; a newsletter email's button links to `/newsletter#issue-<pushId>`, and the page scrolls to that issue and outlines it once the list loads.

**Email list** (`js/newsletter-signup.js`, `js/newsletter-config.js`, `portal/apps-script/NewsletterGateway.gs`): the public page has a "Get the next issue by email" sign-up box. Addresses go to a private "Newsletter Subscribers" Google Sheet owned by regent@thetatauzd.org (in the chapter shared drive), through its own Apps Script web app; no address is stored in Firebase or this repo. After publishing, an admin presses **Send me a test** (the email goes to their own portal address only), then **Email subscribers** on the issue (in the table, or under the publish form); the script emails each active subscriber once, at most 90 in 24 hours (`EMAILS_PER_DAY`), and the next press carries on. The email is the chapter's: logo, the issue's photo, title, month and description, and a button to the issue on the public page (never to the Drive file, which looks like phishing to spam filters). Its pictures are `Images/email/` on the website; sent emails keep pointing at them, so never rename or delete one. Every email links to `/newsletter?unsubscribe=<token>`, where the person presses Unsubscribe. Until `NEWSLETTER_GATEWAY_URL` is set, the page shows "Email regent@thetatauzd.org to get on the list" instead of the form. Setup, limits and Sheet upkeep: [apps-script/README.md, "Newsletter sign-up gateway"](apps-script/README.md#newsletter-sign-up-gateway).

**Security model:** the Realtime Database `newsletters` node is publicly readable but only `admin`-writable (see [Security Rules](#security-rules)). Since there's no file upload, there's no separate Storage rules concern, the RTDB rule alone gates who can publish.

If you'd rather have one-click file uploads instead of a Drive-link paste step, that's possible by switching back to Firebase Storage, it just requires upgrading the Firebase project to the Blaze plan (billing stays $0/month at this scale, but a card must be on file).

---

## What to Update

| Task | Where |
|---|---|
| Firebase API keys | `portal/js/firebase-config.js` |
| Security rules | `firebase-database.rules.json` → `scripts/publish-rules.sh` (see Security Rules) |
| Embedded Google Calendar | **Admin → Portal Links** (calendar link); the fallback is `CALENDAR` in `portal/js/portal-links-core.js`. Semester Setup reads its events from the same calendar |
| Links on Home that leave the portal (bylaws, forms) | **Admin → Portal links**; the built-in set is in `portal/js/portal-links-core.js` |
| Header menus and the pages on Home | `NAV` in `portal/js/auth.js` |
| Chapter numbers (demerits, dues, service) | **Chapter Settings**; defaults in `OpsCore.DEFAULTS`. A change re-computes the whole current term, so one for the next semester is made after that semester is started (new dues: before the Treasurer charges them). |
| New semester | **Semester Setup** (see `docs/semester-checklist.md`) |
| Positions and what they may do | **Chapter Settings → Positions** (only an admin grants settings, standards, tree), then **User Management → Recompute permissions from positions** |
| Member statuses, "Pledged in" | **User Management** |
| Cache number after any JS or CSS change | `node scripts/site-parts.js` raises it on every page (see CLAUDE.md → Every change) |
| Apps Script web app URLs | `ROSTER_GATEWAY_URL` in `portal/js/roster.js`, `NEWSLETTER_GATEWAY_URL` in `js/newsletter-config.js`, `REGENT_GATEWAY_URL` in `portal/js/regent-mail.js` |
| Authorized sign-in domains | Firebase console → Authentication → Authorized domains |
