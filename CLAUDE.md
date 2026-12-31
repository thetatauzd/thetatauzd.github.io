# thetatauzd.org: read this before changing anything

Website of Theta Tau, Zeta Delta chapter (University of South Carolina). Static site on GitHub Pages: only the `main`
branch deploys, the domain is in `CNAME`. The private **Brother Portal** lives in `portal/` and uses Firebase
(Google sign-in + Realtime Database) on the **free Spark plan**. Project id `thetatauzd-2ab25`.

## Hard rules
- No build step, no npm in the browser, no frameworks. Plain ES5 JavaScript in IIFEs like the existing files
  (`var`, `function`, no arrow functions, no modules). Third-party code only from a CDN `<script>` tag.
- Spark plan only: no Cloud Storage, no Cloud Functions, no servers. Photos are compressed JPEG data URLs stored in
  the database (`portal/js/ops-photos.js`).
- `firebase-database.rules.json` is the ONLY security. Every new database node needs a rule. Editing the file changes
  nothing until it is published with `scripts/publish-rules.sh` (Firebase CLI, logged in as a project Owner; see
  `portal/README.md` → Security Rules). It refuses to drop a live node. Never paste the file into the console.
  Commit and publish together, then check the live rules match: `firebase database:get "/.settings/rules"`.
- Do not change the voting system (`voting.*`, `standards.*`, `regent.*`, `history.*`, `chapter-results.*`,
  `js/slides.js`, `js/db.js`, the `sessions*` rules) or anything outside `portal/` unless the task says so.
- Only events that can give or take demerits go in `events/`. Service events are typed in by the brother, never listed.
- **What goes on the site (owner's decision, December 2026): only what comes back every semester.** Single events, trip
  planning, shirts and sign-ups stay in Google Sheets and GroupMe (what a brother owes for a trip is on the Treasurer page).
  Before adding a page, ask who would have to type something in for it each time; if the answer is "for every event", it does
  not belong here. No sign-up sheets.
- The chapter budget stays in Google Sheets. Money on the site is dues, the Early Alumnus fee, buy-outs and trips; never
  shirts or other purchases. PNM dues cover the pinning and national initiation fees (owner's decisions, December 2026).
- **The repository is public and GitHub Pages serves it.** Never commit personal data: no brothers' names next to
  demerits, standing, money, excuses or notes, no phone numbers, private emails, student IDs or addresses, and no
  export of the database, the retired Tracker spreadsheet or the family tree poster file (it was removed from the repository on
  purpose; never add it or any copy of it back). Test fixtures (`ops-tests.html`, `scripts/*tests.js`)
  use invented names. `_config.yml` keeps `CLAUDE.md`, `AGENTS.md` and `portal/docs/` off thetatauzd.org, but they
  are still public on GitHub, so the same rule applies there.
- **The site is the record** (since December 2026; `settings/mode/source` is `'site'`, and the switch is one-way).
  The Fall 2026 Tracker sheet is retired and the code that copied it was removed. Brothers use Stats
  (`tracker.html` + `js/ops-tracker.js`); the old `tracker-preview` address redirects there. Fall 2026 keeps the
  sheet's own numbers in `settings/sheetPolicy` (term F26): never delete it, or F26 totals change. No sheet sync, switch
  back or Google Form fallback may come back. Each closed term keeps its own numbers in `terms/{term}/policy`.
- Family tree standing (`familyTree/private`: resigned/removed, notes) is for officers only. Never put it back in
  `familyTree/members` or in a picture or file brothers can get.
- Commits: plain messages. No Co-Authored-By or other trailers.

## How Chapter Ops works
- Facts are stored, results are computed. ALL demerit, dues, late-fee, service and pledge math is in
  `portal/js/ops-core.js` (pure: no DOM, no Firebase). Pages never do math themselves. After changing `ops-core.js`,
  open `portal/ops-tests.html`: every line must say OK. Add a test for every new rule.
- Numbers (thresholds, fees, event types, positions, statuses) live in `settings/` and are edited on the Chapter
  Settings page; the defaults are `OpsCore.DEFAULTS`.
- Rules check capabilities (`users/{uid}/perms`: finance, attendance, standards, service, pd, pledges, settings, tree,
  members), never position names. Positions map to capabilities in Chapter Settings; only an admin may grant settings,
  standards, tree or members (`OpsCore.ADMIN_ONLY_PERMS`). Every exec position (Regent, Vice-Regent, Treasurer, Scribe, Corresponding Secretary, Marshal, Standards
  Chair) holds every capability there (owner's decision, December 2026). The page called Demerits is
  `standards-board.html`.
- Statuses: Active, Co-op, Abroad, Alumni, plus Pledge and Pending approval in the background. A new initiate is a full
  brother but keeps pledge rules for the term he pledged (`pledgedIn`, set on User Management: the current term, or the last one for
  somebody initiated late). Whoever pledged in the last term starts at 0 demerits, also when it is said after Start
  (`OpsCore.pledgedLastTerm`; owner's decision, December 2026). The Lock In event type gives -2 to everyone marked present: never also
  enter an adjustment for it.
- INVARIANT: every capability whose pages compute a demerit total (standards, finance, settings) can read all of
  `PortalOps.DEMERIT_NODES`. A page that WRITES a computed total (rollover, buy-out) calls
  `PortalOps.requireReadable(all)` first.
- The ledger and adjustments are append-only in code (the rules enforce it for the ledger and for adjustments, live
  since 2026-12-16). Fix mistakes with a reversal or a correcting entry, never by editing.
- Database keys must not contain `. # $ [ ] /`: use `OpsCore.nameKey` (ops) or `PortalDb.ballotKey` (voting).
- Excuse reasons and photos are readable only by the brother, holders of the `standards` capability and admins. Since
  December 2026 every exec position holds every capability (owner's decision), so all of exec can read them; other
  officers use the reason-free `excuseFlags` mirror. Keep it that way.
- PD hours (`pdHours`, `settings/pdKinds`, `policy.pd`) count from S27: 5 a semester, and each hour short is 1 demerit NEXT
  term, like service (owner's decision, December 2026). They never change the current total. Pledges owe none
  (`OpsCore.owesPd`), nor does a new brother in the term he pledged. Who may send: the rules and `PortalAuth.canSubmit`
  (excuses, service) or `canLogPd` (PD hours, no pledges) must agree.
- Chapter minutes (`minutes`, `minutesDrafts`): brothers read what is published, pledges and pending sign-ups never; a
  draft only `attendance` holders and admins. The rules and `PortalAuth.canReadMinutes` must agree. Counts, never names
  of who was absent. Exec meeting notes stay in Google Docs. They are filled in from the chapter slides by
  `js/minutes-import.js`, which must keep leaving out closed chapter (oath, ritual, decoding, nominations, voting codes). The
  regent@ script holds a copy of `ops-core.js`, `minutes-core.js`, `minutes-import.js` and `message-core.js`, and `RegentResumes.gs`: after
  changing one, it has to be pasted again (`scripts/regent-script.js --weekly` prints it all, always with `--weekly`, see `portal/apps-script/README.md`).
- Resumes: `js/resume-card.js` (Resume bank and update page) saves by itself, never through Send. Upload: first the regent@ script
  (file), then the database (link). Remove: first the database, then the file. "Saved" only after both. The script's Drive permission
  is `drive.file`, only files it made itself: never ask for more. A change to both sides: paste and deploy the script first, then merge.
- Pledges: 12 service hours, at least 4 internal, like the brothers (the Marshal's decision, December 2026; no number of events; Fall 2026 keeps its 8). `js/pledge-core.js` works out every number on their Home, the
  Weekly form (`pledgeWeeks`) and the Pledge dashboard (`marshal.html`; Marshal, Pledge Aunt, Pledge Uncle). A week opens by itself and stays open: nothing
  a pledge needs may wait for an officer. Holders of `pledges` may let a waiting pledge sign-up in, and nothing else on an account; the rules, `letIn` in
  `marshal-setup.js` and section 15 of `rules-check.js` must agree. Pledges never see the chapter calendar, Voting, minutes, or anything about the vote on them.
- Service hours: from S27 a brother's 12 hours are 4 internal and 8 external (`policy.service.kindsFrom`; owner's decision,
  December 2026), 1 demerit next term per hour short of either; F26 counts the total only, and from S27 on a pledge's 12 need 4 internal and no number of external. Always pass `term` to
  `computeDemerits`, `demeritTimeline` and `serviceSummary`. No number of service events is asked for (same decision), F26
  included (its own `eventsRequired` was set to 0 on 2026-12-26); pages show events only where a term's `eventsRequired` is above 0. `js/review-card.js` holds
  everything Review service hours and Review PD hours both do (reading the hours, the cards, Approve and Deny, Review again, Progress, the names to tick):
  change it there, once. The pages (`service.js`, `pd-hours.js`) keep their own words and checks.
- Leaderboards: `serviceBoard/{term}` and `pdBoard/{term}` hold only the finished result (ten people, class averages) and
  every member reads them. Never put anyone else's hours in them, or an average that gives one person's hours away
  (`OpsCore.serviceBoard` and `pdBoard`). `service-board.html` and `pd-board.html` are one page (`js/hours-board.js`): change both.
- Negative demerit totals are allowed (owner's decision, December 2026): never clamp a total at zero.
- Member records (`memberRecords`: GPA, phone, emails, birthday), the semester answers (`updates`), `updateMarks` and
  `earlyAlum` are readable only by the brother, `members` holders and admins; `memberProfiles`, `memberPhotos` and
  `updateWindows` by every approved member, pledges included. Keep it that way.
- Brother updates: while a window is open, `requireAuth` in `auth.js` sends a brother who has not sent to
  `update.html`. Its exempt pages (update, login, pending, the voting pages, timer, attendance, help) are in both `auth.js`
  `UPDATE_EXEMPT_PAGES` and `OpsCore.UPDATE_EXEMPT`: keep them in step. Start applies the statuses and needs an admin
  when they change. The Brother List sync (RosterGateway, exec only) is an approved write to the Drive Brother List,
  not the retired Tracker sheet sync the hard rules ban.
- The sign-in wall: `js/wall.js` is the first script in the head of every page with the wall and only draws (bar, text,
  Reload). `requireAuth` in `auth.js` alone opens it, when sign-in and the profile have both answered; never open it on a
  timer, and never take a failed profile read for a pending sign-up. `scripts/wall-tests.js` checks this and every page's head.
  Back to a page the browser kept shows it only while `portalOpenFor` in localStorage (written when a page is shown, removed at
  sign-out) still names the same person. `getUserProfile` rejects when the record cannot be read; null means there is none.
- A save meant for the current term calls `PortalOps.requireSameTerm(term)` right before the write (a page can stay open over a Start), and
  locks its button until that has settled. A save for a record's own term does not.
- A semester starts on January 1 or August 1 (`OpsCore.termDateDefaults`). **Finalize** on Semester Setup ends the old one first: no more hours from brothers and
  the update window for the next one opens, in one write; it starts nothing (owner's decisions, December 2026).
- Semester Setup: Start charges no dues, the Treasurer does (owner's decision, December 2026). Preview and Start read with `readAll` and work out with `figures` (`semester.js`), nothing else, so Start never writes what
  the officer was not shown. Nobody types a term: `OpsCore.nextTerm`, `termName`, `termLabel`; people read names (Fall 2026), never codes.
- A page that saves from what it read (a roll, a list of new events) must not let anyone save before that data is in: an empty
  start value looks like "nobody" and would be written over the real one (`scripts/attendance-tests.js`).
- `auth.js` switches off a hidden Google frame through private names of Firebase 9.22.0. After changing the Firebase version,
  sign in and open a page on a real phone.
- Schema and rules summary: `portal/docs/ops-schema.md`. Update it in the same commit as any schema or rule change.
- Menus and Home: `NAV` in `portal/js/auth.js` is the one list. Every page in a person's menu is on their Home once, with the same name as the
  page's heading (`js/home-lists.js`; `scripts/home-tests.js` compares the two). A new page is one line in `NAV`, never a link typed into Home.
  The Portal links page (admin) is only for links that leave the portal; defaults in `portal/js/portal-links-core.js`. "Officer" means admin,
  any position, or any capability (`PortalAuth.isOfficer`).

## Every change
1. Work on a branch. One pull request for each finished piece of work, with few commits; small fixes and docs wait for the next one
   (owner's decision, December 2026). GitHub Pages deploys `main` only.
2. If any portal JS or CSS changed, run `node scripts/site-parts.js`: it raises the cache number (`scripts/site-parts/portal-version.txt`)
   and writes it into every page. Never type a `?v=` by hand. `--check` fails while a script or style changed and the number did not.
   Without this, phones keep the old files and the fix looks broken.
3. Run locally: `python3 dev-server.py 8080` → http://localhost:8080/portal/ and
   http://localhost:8080/portal/ops-tests.html. Local pages use the live database. Also run
   `node scripts/ops-tests.js` and every other `scripts/*tests.js`, `node scripts/site-parts.js --check`, and `node scripts/ids-check.js` (every id a page
   script looks up must exist in the page). For a CSS or markup change also run `scripts/layout-check.js` in a signed-in
   tab at 375 and 1366 (no sideways scroll, inputs 16px, taps 44px). For a change to how totals are computed, run
   `scripts/totals-check.js` (`save`, then `compare`) so the F26 totals stay the same.
4. Test with a NON-admin account as well as an admin one.
5. After merging, load the live page with `?cb=<anything>` to skip the CDN cache.

## Docs
- `portal/docs/ops-schema.md`: data, rules, design decisions.
- **Officer help** (`portal/help.html`): the short steps officers follow. The text is `portal/js/help-guides.js`: when you change a button, a
  heading or what a page does, change it there in the same commit (`scripts/help-tests.js` fails when a named button is gone). Never type
  a semester or a name in it.
- `portal/docs/officer-guide.md`: the long version, with the reasons and the odd cases.
- `portal/docs/semester-checklist.md`: start and end of semester, elections, admin succession.
- `portal/docs/exec-handover.md`: every page by role, the yearly calendar, owner-only steps, known gaps. Start here.
- `portal/docs/specs/`: design specs with the reasons (what is built; not work orders).

## Page parts
What pages share is kept once in `scripts/site-parts/` and copied into every page by `node scripts/site-parts.js`. A portal page names its own
parts in comments: `part:portal-head TITLE`, `part:portal-header HEADING` and `part:portal-scripts ops-core ops-db NAME` (Firebase, the config and
`auth.js` come first by themselves). To load another script, add its name there and run the tool; never type the tags. A new page copies the three
comments from a page like it.

## Public pages
The eight pages in the root share one stylesheet (`css/design.css`). Their head, header, footer and rush facts live in
`scripts/site-parts/`: edit them there, then run `node scripts/site-parts.js` to copy them into every page, never by hand
in one page. Bump `?v=` in `site-parts/head.html` or `footer.html` when the stylesheet or `js/nav.js` changes. Copy is plain
facts: no slogans or hype. `newsletter.html` markup is checked by `scripts/newsletter-signup-tests.js`.
Member, service hour and GPA numbers come from `site/stats`, counted by the portal (`OpsCore.siteNumbers`, see
`ops-schema.md`); `js/site-stats.js` holds the typed fallback. Only totals may ever go in `site/stats`.

## Look
The portal's Collegiate heritage tokens (maroon, gold only on maroon, cream and paper surfaces) are the `:root` block at
the top of `portal/css/portal.css`; fonts are Libre Baskerville and Source Sans 3. Phones: inputs 16px, taps 44px, no
sideways scroll at 375px, wide tables use `.stack-table`. Text on a page never calls a brother or pledge he, his or him: say "the update", "they" or the name. Money shows as $1,234 (cents only when not whole).
