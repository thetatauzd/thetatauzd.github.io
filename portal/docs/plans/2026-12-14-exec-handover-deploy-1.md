# Exec handover, deploy 1: site-only Chapter Ops, phone fixes and bug fixes. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy 1 of the approved design: brothers see site numbers everywhere (My Tracker, past terms, home
tiles), every Tracker-sheet link is gone from the portal, every page works at 375px, and the audit bugs are fixed.

**Architecture:** New math goes into the pure `portal/js/ops-core.js` with tests first. A new term-settings rule
(saved term policy, then F26's `sheetPolicy`, then current settings) replaces the sheet-mode version in
`ops-db.js` before any sheet code is removed. Then the sheet plumbing is removed page by page, the phone CSS lands
in `portal.css`, and the bug fixes go into their page scripts.

**Tech Stack:** Static GitHub Pages, plain ES5 IIFEs, Firebase Realtime Database (Spark), node for the test runners.

**Spec:** `portal/docs/specs/2026-12-14-exec-handover-design.md` (approved 2026-12-14). This plan covers its
Phases 1 to 4. Phases 5 to 7 (restyle, docs, rules publish, off-site steps) get their own plan after deploy 1 is live.

## Global Constraints

- Plain ES5 in IIFEs: `var`, `function`, no arrow functions, no modules, no build step. `auth.js` already uses
  `const`/`let`; leave those lines alone, but new code is ES5.
- Third-party code only from a CDN `<script>` tag. Spark plan only.
- All demerit, dues, late-fee, service and pledge math lives in `portal/js/ops-core.js`. Pages never do math.
  Every new rule gets a test in `portal/ops-tests.html`; `node scripts/ops-tests.js` (Task 0) must print all OK.
- The ledger and adjustments are append-only. Fix mistakes with a reversal or a correcting entry.
- `firebase-database.rules.json` does not change in this plan, and nothing here needs a rule change. No rules publish.
- Do not change the voting system's code or behavior (`voting.*`, `standards.*`, `regent.*`, `history.*`,
  `chapter-results.*`, `js/slides.js`, `js/db.js`). In deploy 1 their only edit is the `?v=` number (Task 14).
  Their static "Import from Tracker sheet" links stay. Shared CSS in `portal.css` may change how they look.
- Anti-goal: no Fall 2026 total may change. `settings/sheetPolicy` (live `term` = `'F26'`) stays and is read.
- The repository is public. No real names, roll numbers or records in code, tests, docs or commits. Fixtures use
  invented names (Sam Rivera, Jordan Ellis, Taylor Brooks, Alex Moreno, Casey Patel).
- New user-facing copy has no em dashes.
- Database keys never contain `. # $ [ ] /`.
- Files are deleted only with `git rm` and only the files this plan lists.
- Commits: on `exec-handover` only, plain messages, no `Co-Authored-By` or other trailers, and only once the owner
  has said to commit. Never push or merge without the owner's say-so.
- Local pages use the LIVE database. The only writes allowed while building are the Task 14 click-through test
  entries on the owner's own account (owner's decision). Never press Semester Setup's "Start the semester".
- The local dev server is `python3 dev-server.py 8080` (sends `Cache-Control: no-store`). An admin is signed in
  in the owner's Chrome at `http://localhost:8080/portal/`.

## Review Focus

1. Treasurer "Record payment" when many brothers share a charge key (every brother has `dues_F26`): the amount,
   the placeholder and the method must come from the clicked brother's row. Today they come from the first row in
   the page. Pinned in Task 10.
2. Carrying a balance that has a partial payment and a late fee: the new-term charge equals the old balance on the
   start day, the old term then owes 0, and "Collected" does not change. Pinned in Task 1.
3. A closed term viewed months later: late fees and payment demerits stop at the term's `closedAt`. Pinned in
   Task 3 (every OpsCore call in a past view gets `asOf`; the reviewer checks none defaults to now).
4. A brother with no records at all in a closed term (joined later): that term has no row, and nothing errors.
   Pinned in Task 1 (`hasTermRecords` test) and Task 3.
5. Approving a service entry with the hours box blank or 0: blank is refused with a message, 0 approves 0 hours.
   Pinned in Task 12.

---

### Task 0: Test tools and the F26 baseline

**Files:**
- Modify: `portal/ops-tests.html` (the inline test `<script>` gets `id="ops-tests"`)
- Create: `scripts/ops-tests.js`, `scripts/layout-check.js`, `scripts/totals-check.js`

**Interfaces:**
- Produces: `node scripts/ops-tests.js` (exit 0 when every line is OK); `window.PortalLayoutCheck.run(pages, width)`
  returning a Promise of `{ page: { scrollWidth, overflow[], smallInputs[], smallTaps[] } }`;
  `window.PortalTotalsCheck.save(term, asOf)` and `.compare(term, asOf)` returning `{ same, differ: [uid] }`.

- [ ] **Step 1:** Add `id="ops-tests"` to the inline test script in `portal/ops-tests.html`. Write
  `scripts/ops-tests.js` on the pattern of `scripts/sync-tests.js`: load `portal/js/ops-core.js` and
  `portal/js/family-tree-core.js` into a `vm` context whose `window` is the sandbox, stub
  `document.getElementById`, run the `<script id="ops-tests">` block, print each `<li>` of `#results` as plain text,
  then `window.__opsTests`, and exit 1 if `fail > 0`.
- [ ] **Step 2:** Run `node scripts/ops-tests.js`. Expected: `All N checks passed.` and exit code 0 (N is today's count).
- [ ] **Step 3:** Write `scripts/layout-check.js` (ES5 IIFE, defines `window.PortalLayoutCheck`; if
  `typeof window === 'undefined'` it prints a usage line and exits 0). `run(pages, width)` opens each
  `/portal/<page>?lc=1` in a same-origin iframe `width` px wide and 800px tall, waits for load plus 4500 ms, and
  reports for visible elements:
  - `overflow`: elements whose right edge is past the viewport and that have no ancestor with `overflow-x` of
    `auto`, `scroll` or `hidden`, plus the page's `scrollWidth`;
  - `smallInputs`: `input` (not checkbox, radio, range, file, hidden), `select`, `textarea` with computed
    font-size under 16px;
  - `smallTaps`: `button`, `a.btn`, `.btn-text`, `select` shorter than 44px.
  It dedupes by `tag#id.classes` with a count. Load it in a signed-in tab with
  `var s=document.createElement('script'); s.src='/scripts/layout-check.js'; document.head.appendChild(s);`.
- [ ] **Step 4:** Write `scripts/totals-check.js` (ES5 IIFE, `window.PortalTotalsCheck`). `save(term, asOf)` runs
  `PortalOps.loadTermFacts(term)`, and for each uid in `directory` stores
  `[computeDemerits(uid, factsFor(term, uid, all), all.settings, { pnm, asOf }).total, .standing,
  ledgerSummary(facts.ledger, all.settings, { asOf }).balance, .service.approvedHours]` in
  `localStorage['totals-' + term]`. `compare(term, asOf)` recomputes and returns `{ same: n, differ: [uids] }`.
  It never prints names or numbers.
- [ ] **Step 5:** In the signed-in Chrome tab on `http://localhost:8080/portal/standards-board`, load the script and
  run `PortalTotalsCheck.save('F26', '2026-12-14')`, then `compare('F26', '2026-12-14')`. Expected:
  `differ` is empty. This baseline is taken BEFORE Task 2 and is reused by Tasks 2, 6 and 11.
- [ ] **Step 6:** Commit: `Test tools: node runner for ops-tests, layout check, totals check`.

### Task 1: OpsCore: term helpers, carried balances, open items, service dates

**Files:**
- Modify: `portal/js/ops-core.js` (`ledgerSummary` 551-611; export object 638-676)
- Modify: `portal/ops-tests.html` (new tests before the family tree section, line ~232)
- Modify: `portal/docs/ops-schema.md` (ledger type `carried`, `terms/{term}/policy`, charge `carriedFrom`)

**Interfaces:**
- Produces, all on `OpsCore`:
  - `termOrder(a, b)` → number. Comparator: by year, then S before F. Unknown codes sort after valid ones.
  - `prevTerm(id)` → `'F26'` for `'S27'`, `'S26'` for `'F26'`, `null` for anything not `/^[FS]\d{2}$/`.
  - `termSettings(settings, term, termPolicy)` → the settings to compute `term` with:
    `termPolicy` (`{ eventTypes, policy }`) laid over a deep copy when given; else `settings.sheetPolicy` laid over
    a deep copy when `sheetPolicy.term === term`; else `settings` itself (same object). The copy gets
    `termRules: 'term'` or `'sheet'`. Overlay is a deep merge, source wins, nulls skipped.
  - `ledgerSummary` understands `{ type: 'carried', chargeId, amount, date, carriedTo }`: `amount` is the fixed sum
    carried (amount 0, "the rest as of `date`", is still read for hand-made entries). Ruling after review: a carried
    charge keeps its payment demerits in the old term (closed terms never change), and the return also gains
    `overpaid` (money in beyond what a charge owed, for example a payment recorded on the old term after the carry). It settles the charge like a waiver, sets `c.carried`, `c.carriedTo`,
    status `'carried'` (checked before `'waived'`/`'paid'`), and is not added to `totalPaid`. The return gains
    `totalCarried`.
  - `carryEntries(entries, settings, opts)` with `opts = { asOf, date, fromTerm, fromLabel, toTerm, dueDate }` →
    `{ amount, carried: { 'carry_<chargeKey>': entry }, charge: entry | null }`. `carried` holds one
    `{ type: 'carried', chargeId, amount: <that charge's owed>, date, carriedTo: toTerm }` per charge with `owed > 0`
    (ruling after review: a fixed amount, so a later payment cannot change what was carried). `charge` is
    `{ type: 'charge', item: fromLabel + ' balance', amount, dueDate: dueDate || null, date, accruesLate: false,
    demeritsIfLate: 0, carriedFrom: fromTerm }`, or `null` when `amount` is 0. `amount` = `ledgerSummary(entries,
    settings, { asOf: date }).balance` (one day for everything; callers pass today's local `YYYY-MM-DD` as both).
    No audit fields (the caller adds them).
  - `openItems(all, settings, opts)` with `all = { ledger: {uid:{}}, excuseFlags: {eid:{uid:flag}},
    service: {uid:{id:entry}} }` → `{ unpaidPeople, unpaidAmount, pendingExcuses, pendingService }`. A flag is
    pending when it matches `/pending$/`.
  - `serviceDateProblem(date, today, termRec)` → `null`, `'missing'` (not `YYYY-MM-DD`), `'future'`
    (`date > today`) or `'before-term'` (`termRec.startDate` exists and `date < startDate`).
  - `hasTermRecords(facts)` → `true` when any of `attendance`, `excuses`, `adjustments`, `rollover`, `ledger`,
    `service` in a `loadMyFacts` result holds a record (`attendance` counts only events with a mark).

- [ ] **Step 1: Write the failing tests** in `ops-tests.html`, one `eq` each, invented names in comments:
  - `'term order: S26 < F26 < S27 < F27'`: `['F27','S27','F26','S26'].sort(C.termOrder)` →
    `['S26','F26','S27','F27']`.
  - `'prevTerm: S27 → F26, F26 → S26, junk → null'` → `['F26','S26',null]`.
  - `'termSettings: sheetPolicy applies to its own term only'`: settings with `sheetPolicy { term: 'F26', policy:
    { service: { hoursRequired: 8 } } }` → `[TS('F26').policy.service.hoursRequired,
    TS('S27').policy.service.hoursRequired]` = `[8, 12]`, and `TS('S27') === settings` is `true`.
  - `'termSettings: a saved term policy wins over sheetPolicy'`: `termSettings(s, 'F26', { policy: { service:
    { hoursRequired: 6 } } })` → 6.
  - `'termSettings: a closed term keeps its numbers after settings change'`: save `{ policy: TS.policy, eventTypes:
    TS.eventTypes }` from F26, change current `hoursRequired` to 15 → F26 still 8.
  - `'ledger: carried settles the rest, not counted as collected'`: charge 250 due `2026-10-15`, payment 100 on
    `2026-10-20`, asOf `2026-12-14`. With `K = C.carryEntries(entries, S, { asOf: '2026-12-14', date:
    '2026-12-14', fromTerm: 'F26', fromLabel: 'Fall 2026', toTerm: 'S27' })`:
    `[K.amount === before.balance, K.charge.amount === before.balance, after.balance, after.totalPaid,
    after.charges[0].status, after.totalCarried > 0]` → `[true, true, 0, 100, 'carried', true]`, where `after`
    is `ledgerSummary` of the entries plus `K.carried`, asOf `2026-12-31`.
  - `'ledger: nothing owed, nothing carried'`: a paid charge → `[K.amount, K.charge, Object.keys(K.carried).length]`
    = `[0, null, 0]`.
  - `'ledger: a reversed carried entry owes again'`: the entries plus `K.carried` plus
    `{ type: 'reversal', reverses: 'carry_c' }`, asOf `2026-12-14` → `balance === before.balance` is `true`.
  - `'hasTermRecords: an empty term has none; one ledger entry is enough'` → `[false, true]`.
  - `'openItems: counts unpaid people, pending excuses and pending service'`: two people, one owing 50; flags
    `pending`, `late_pending`, `approved`; service one pending, one approved → `[1, 50, 2, 1]`.
  - `'service date: future, before term, missing, ok'` → `['future', 'before-term', 'missing', null]`, and with a
    term record that has no `startDate`, `'2026-01-10'` → `null`.
- [ ] **Step 2:** Run `node scripts/ops-tests.js`. Expected: the new lines FAIL (functions undefined), exit 1.
- [ ] **Step 3:** Implement the seven functions in `ops-core.js` and export them. In `ledgerSummary`: add
  `carried: 0, carriedTo: null` to the charge record (line ~560); add a `carried` branch beside the waiver branch
  (577-582, same remainder rule); include `c.carried` in the settle tests (576, 582), `remaining` (598),
  `settled` (599) and `owed` (602); status order: `carried` > `waived` > `paid` inside the settled branch (604);
  `totalCarried += c.carried` (605) and return it (610). `totalPaid` stays `c.paid` only.
- [ ] **Step 4:** Run `node scripts/ops-tests.js`. Expected: all OK, exit 0. Open
  `http://localhost:8080/portal/ops-tests.html`: same count, all OK.
- [ ] **Step 5:** `ops-schema.md`: add ledger type `carried` (`chargeId`, `amount` 0 = the rest, `carriedTo`), the
  charge field `carriedFrom`, and `terms/{term}/policy` (`{ eventTypes, policy, savedAt }`, written when the term
  closes).
- [ ] **Step 6:** Commit: `OpsCore: term order, term settings, carried balances, open items, service dates`.

### Task 2: Term settings come from the term, not the sheet mode

**Files:**
- Modify: `portal/js/ops-db.js` (`overlay` 35-43, `termSettings` 45-64, `loadMyFacts` 453-470,
  `loadTermFacts` 481-492)
- Modify: `portal/js/semester.js:128-129, 138` and `portal/js/member.js:26` (callers)

**Interfaces:**
- Consumes: `OpsCore.termSettings(settings, term, termPolicy)` (Task 1).
- Produces: `PortalOps.termSettings(settings, term, termRecord)` →
  `OpsCore.termSettings(settings, term, termRecord && termRecord.policy)`. `loadMyFacts(term, uid)` and
  `loadTermFacts(term, wanted)` also read `terms/{term}` and return it as `termRecord` (`{}` when missing), and
  compute `settings` with it.

- [ ] **Step 1:** Rewrite `termSettings` as above; delete `overlay` and the `isReadOnly`/`SheetSyncCore`/`anyMode`
  logic from it. Add the `terms/{term}` read to both loaders.
- [ ] **Step 2:** `semester.js`: `TS = PortalOps.termSettings(S, term, all.termRecord)`; delete the `TS.sheetRules`
  sentence at 138. `member.js:26`: pass the selected term's record from the `terms` it already loads (line 133).
- [ ] **Step 3:** Verify: `node scripts/ops-tests.js` all OK. In Chrome on `/portal/standards-board`,
  `PortalTotalsCheck.compare('F26', '2026-12-14')` → `differ: []`. Open My Tracker, Standards Board, Treasurer,
  Service and Semester Setup (Preview only): no console errors.
- [ ] **Step 4:** Commit: `Term settings: a closed term's saved numbers, then F26's sheet numbers, then current`.

### Task 3: My Tracker on site data, with past terms

**Files:**
- Modify: `portal/tracker.html` (replace the body), `portal/tracker-preview.html` (becomes a redirect)
- Modify: `portal/js/ops-tracker.js`
- Modify: `portal/css/portal.css` (`.past-row`, `#term-banner`; inside the Chapter Ops kit)

**Interfaces:**
- Consumes: `PortalOps.loadMyFacts(term, uid)` with `termRecord` (Task 2), `OpsCore.termOrder` (Task 1).
- Produces: `PortalOpsTracker.renderTrackerPage(profile)` (reads `?term=`), `PortalOpsTracker.load(term)` →
  facts. Task 4 adds `renderHomeStats`.

- [ ] **Step 1:** `tracker.html`: title and `h1` stay "Theta Tau Tracker". `<main class="portal-container
  ops-section">` holding `tracker-preview.html`'s body (lines 42-110) WITHOUT `#ops-mode-banner`, `#sync-row`,
  `#sync-status` and the footer's sheet wording. Add `<p class="step-hint hidden" id="term-banner"></p>` above
  `#tracker-body`, and a last card `<details class="portal-card hidden" id="card-past"><summary><h2>Past
  terms</h2></summary><div id="past-list"></div></details>`. Scripts in order: the three Firebase scripts,
  `firebase-config.js`, `auth.js`, `ops-core.js`, `ops-db.js`, `ops-tracker.js`. Inline gate:
  `PortalAuth.requireAuth({ page: 'tracker' })` → `initNav(profile)` → `PortalOpsTracker.renderTrackerPage(profile)`.
- [ ] **Step 2:** `tracker-preview.html`: only a head with the viewport meta, an inline
  `window.location.replace('tracker' + window.location.search)` and a `<noscript>` link to `tracker`.
- [ ] **Step 3:** `ops-tracker.js`: delete `isSheet`, `canSync`, `setSync`, `loadMode`, `showMode`, `formButton`,
  `onCopyChanged`, `setUpMode`, `reloadAfterSync`, `refreshIfStale`, `wireSync`, the `mode`/`shared`/`BANNER_WHAT`
  state and the sheet header comment (rewrite it for site data). Then:
  - `load(term)` loads `PortalOps.loadMyFacts(term, me.uid)`.
  - `renderAll(opts)` with `opts = { asOf, past }` passes `asOf` to `computeDemerits`, `demeritTimeline` and
    `ledgerSummary`. A `carried` charge shows the pill "Carried to <label of carriedTo>" with the `is-waived` style.
  - `renderTrackerPage(profile)`: reads `terms`; `?term=X` is a past view only when X matches `/^[FS]\d{2}$/`,
    exists in `terms` and is not the current term. A past view uses `asOf = C.ymd(new Date(termRecord.closedAt))`
    (the LOCAL close day: `closedAt` is an ISO string in UTC, and `ymd` of the raw string reads the UTC day), shows
    `#term-banner` ("<label>, closed. Read only." plus a link back to `tracker`), and hides `#link-excuse`,
    `#link-service`, `#card-pledge` and `#card-past`. Otherwise it renders the current term and shows `#card-past`
    when there is at least one closed term.
  - Opening `#card-past` the first time (its `toggle` event) loads each closed term, newest first by
    `termOrder`. A term where `OpsCore.hasTermRecords(facts)` is false gets no row. A row is `<a class="past-row" href="tracker?term=F26">` with, on one line: the label, demerits and the
    standing chip, `money(balance) + ' left'` (or "Balance carried to <label>"), and
    `approvedHours + ' of ' + hoursRequired + ' h'`. A term that fails to load shows "Could not load <label>." and
    the others still render.
- [ ] **Step 3b (Review Focus 3):** In a past view, `computeDemerits`, `demeritTimeline` and `ledgerSummary` all
  get `{ asOf: C.ymd(new Date(termRecord.closedAt)) }`, and the row builder passes the same. No closed term exists yet, so this is
  checked by reading the code (the reviewer confirms it).
- [ ] **Step 4:** Verify in Chrome: `/portal/tracker-preview?x=1` lands on `/portal/tracker?x=1`; `/portal/tracker`
  shows Standing, Demerit history, Attendance, Dues & fees, Service hours; `#card-past` is hidden (no closed term
  exists yet); `/portal/tracker?term=F26` renders like the current view (F26 is the current term, so not a past
  view); no console errors.
- [ ] **Step 5:** Commit: `My Tracker reads the site, with past terms at the bottom; the preview URL redirects`.

### Task 4: Home tiles from site data; Home without the sheet

**Files:**
- Modify: `portal/index.html` (tiles 43-56, officer card 65-70, scripts 86-96, inline script 97-213)
- Modify: `portal/js/ops-tracker.js` (add `renderHomeStats`)
- Modify: `portal/css/portal.css:315-316` (add `.stat-tile.stat-warn`)
- Delete: `portal/js/tracker.js` (`git rm`)

**Interfaces:**
- Produces: `PortalOpsTracker.renderHomeStats(profile)` → fills `#stat-balance`, `#stat-service`,
  `#stat-demerits` and a new `#stat-standing`, unhides `#stat-grid`, and sets `#stat-status` to the link
  "See full tracker →" (`href="tracker"`). DOM contract kept: tile ids, `.stat-value` children, `stat-owing` /
  `stat-clear` on `#stat-balance` only.

- [ ] **Step 1:** `renderHomeStats(profile)`: `loadSettings` → `currentTerm()` → `loadMyFacts(term, profile.uid)` →
  `computeDemerits(uid, facts, facts.settings, { pnm: profile.status === 'pnm' })` and `ledgerSummary`. Tiles:
  Balance due `money(balance)` (`stat-owing` when > 0, else `stat-clear`); Service hours
  `approvedHours + ' of ' + hoursRequired`; Demerits `total`; Standing `Good` / `Warning` / `Bad standing` with
  `stat-clear` / `stat-warn` / `stat-owing`. On error, `#stat-status` shows the error message or
  "Could not load your tracker."
- [ ] **Step 2:** `index.html`: add the Standing tile; load `js/ops-tracker.js`; remove the `ops-mode.js` and
  `tracker.js` tags, `FORM_PAGES`, `SHEET_LABELS`, `SHEET_FORMS_ORDER`, `sheetSections`, `window.PortalHome`,
  `#officer-banner`, `#officer-note`, the `'tracker-preview'` icon key, the `modeReady` promise and the sheet
  comments. The officer card title is always "Officer tools". Call `PortalOpsTracker.renderHomeStats(profile)`.
- [ ] **Step 3:** `git rm portal/js/tracker.js`. `grep -rn "tracker.js\|PortalTracker\b" portal` → no hits.
- [ ] **Step 4:** Verify in Chrome on `/portal/`: four tiles with numbers that match `/portal/tracker`; officer card
  says "Officer tools"; calendar loads; no console errors.
- [ ] **Step 5:** Commit: `Home: tiles come from the site (with standing); the sheet fallback is gone`.

### Task 5: Menus and brother forms without the sheet

**Files:**
- Modify: `portal/js/auth.js` (NAV docs 349-354, NAV 361-362, 368, 374, 381; `initialHref` 401-405;
  `navItemsHtml` 410-412; `withOpsMode` 426-443; `applyModeToMenus` 445-480; call 497; export 550)
- Modify: `portal/js/excuse.js` (127-144, 150-158), `portal/excuse.html` (37-43, 115)
- Modify: `portal/js/log-service.js` (78-93, 99-102), `portal/log-service.html` (37-43, 96)
- Modify: the static `<a href="import">Import from Tracker sheet</a>` line in `admin.html:60`, and line 35 of
  `attendance`, `marshal`, `service`, `settings`, `standards-board`, `timer`, `treasurer`; `newsletters-admin.html:187`
- Modify: `portal/portal-links.html:41`

- [ ] **Step 1:** `auth.js`: remove the `form`/`siteOnly`/`sheetOnly` docs and keys, the "My Tracker (preview)"
  entry, the "Refresh from sheet" (`import`) entry, `initialHref` (use `it.href`), the `data-form`,
  `data-site-href`, `data-site-only`, `data-sheet-only` and `class="hidden"` attributes in `navItemsHtml`,
  `withOpsMode`, `applyModeToMenus`, its call and its export. Semester Setup must show in the menu for
  `settings` / `attendance` holders.
- [ ] **Step 2:** `excuse.js` and `log-service.js`: delete `showSheetNote` and `loadMode`; the init path becomes
  `return PortalOps.loadSettings();`. Delete the `#sheet-note` cards and the `ops-mode.js` tags in both HTML files.
- [ ] **Step 3:** Remove the 9 static import links; leave the 5 voting pages' copies. Delete the Google Forms help
  sentence in `portal-links.html:41`.
- [ ] **Step 4:** Verify: `grep -rn "form:\|siteOnly\|sheetOnly\|data-form\|formUrl\|sheet-note\|withOpsMode\|applyModeToMenus" portal/js portal/*.html`
  → no hits. In Chrome: the Chapter Ops menu shows Semester Setup and no preview entry; the Admin menu has no
  Refresh from sheet; `/portal/excuse` and `/portal/log-service` show their forms; no console errors.
- [ ] **Step 5:** Commit: `Menus, excuse and service forms: no sheet links or Google Form fallback`.

### Task 6: Officer pages without preview mode

**Files:**
- Modify: `portal/js/attendance.js`, `marshal.js`, `member.js`, `semester.js`, `service.js`,
  `standards-board.js`, `treasurer.js`, `settings.js` and their `.html` pages
- Modify: `portal/js/ops-db.js` (remove 17-21 sheet doc lines, 29, 85-335, the sheet exports at 590-599)
- Modify: `portal/css/portal.css` (delete 1497-1503 and 1505-1507; keep 1504 and 1508)

**Interfaces:**
- Produces: `PortalOps` exports exactly: `db, loadSettings, saveSettings, currentTerm, termSettings, audit,
  logChange, loadUsers, loadDirectory, saveUser, migrateUsers, needsUpgrade, hasPerm, loadMyFacts, loadTermFacts,
  DEMERIT_NODES, requireReadable, factsFor, saveAttendance, submitExcuses, withdrawExcuse, decideExcuse, flagValue,
  addLedgerEntry, exportTermJson`.

- [ ] **Step 1:** In each of the 8 page scripts: drop the `PortalOps.preview` item from `init` (keep
  `loadSettings` and the rest), delete the `readOnly` variable and every `readOnly` branch, keeping the write path.
  `attendance.js`: delete `refreshCopy`. `standards-board.js`: `canEdit = PortalOps.hasPerm(me, 'standards')`.
  `semester.js`: delete the `#card-locked` branch. `settings.js`: delete `lockInputs`, `renderSheetRules`,
  `renderSource`, `switchSource`, `mode` and their calls.
- [ ] **Step 2:** In the 8 HTML pages: delete `#ops-banner`, every `[data-readonly]` element, `#card-locked`
  (semester), `#card-source` and the `#sheet-rules` card (settings); drop the `data-write` attribute but keep its
  element; delete the `ops-mode.js` and `sheet-sync.js` script tags.
- [ ] **Step 3:** `ops-db.js`: delete `modeFrom`, `LOCK_MS`, `lockHeld`, `lockMs`, `loadMode`, `isReadOnly`,
  `lockWrites`, `isAdmin`, `canSync`, `showsBusy`, `drawBanner`, `watchLock`, `refreshed`, `sync`, `freeze`,
  `watchMode`, `preview`, the `.mode` line in `loadSettings`, the orphan doc line 472 and the sheet comments;
  reword the `loadMyFacts` / `loadTermFacts` docs. Delete the dead sheet CSS.
- [ ] **Step 4:** Verify:
  `grep -rn "OpsMode\|PortalSync\|SheetSyncCore\|PortalOps.preview\|isReadOnly\|lockWrites\|loadMode\|readOnly\|data-write\|data-readonly\|ops-banner\|ops-mode\|sheet-sync\|anyMode\|sheetRules\|copyIncomplete\|ops-mode-banner\|dd-preview-label" portal --include=*.js --include=*.html --include=*.css | grep -v "portal/import.html\|portal/js/import.js\|portal/js/sheet-sync\|portal/js/ops-mode.js\|portal/sync-tests.html"`
  → no hits. `PortalTotalsCheck.compare('F26', '2026-12-14')` → `differ: []`. Each of the 8 pages loads in
  Chrome with its write controls visible and no console errors.
- [ ] **Step 5:** Commit: `Officer pages: no preview mode; the site is the record`.

### Task 7: Delete the sheet code, the Gateway and their tests

**Files:**
- Delete (`git rm`): `portal/import.html`, `portal/js/import.js`, `portal/js/sheet-sync.js`,
  `portal/js/sheet-sync-core.js`, `portal/js/ops-mode.js`, `portal/sync-tests.html`, `scripts/sync-tests.js`,
  `scripts/sync-runner-tests.js`, `portal/apps-script/Gateway.gs`
- Modify: `_config.yml` (drop `portal/sync-tests.html`), `portal/apps-script/README.md` (Gateway sections; intro
  says "two"), `scripts/newsletter-tests.js:1076` (expects "two"), comments in `RosterGateway.gs`,
  `NewsletterGateway.gs`, `portal/js/newsletters.js`
- Modify (reword sheet text that stays): `treasurer.js:62, 64`, `settings.html:105`, `settings.js:136-137`,
  `attendance.js:3, 7`, `standards-board.js:2, 4`, `treasurer.js:5`, `service.js:6`, `member.js:6`, `marshal.js:4`,
  `semester.js:8`, `ops-core.js:8`, `auth.js:216, 228`
- Modify: `CLAUDE.md` and `AGENTS.md`, only the lines that name deleted files or the sync test commands (the full
  rewrite is deploy 2). "Every change" step 3 runs `node scripts/ops-tests.js` instead.

- [ ] **Step 1:** `git rm` the nine files. Apply the edits above.
- [ ] **Step 2:** Verify: `grep -rni "sheet-sync\|ops-mode\|sync-tests\|import\.html\|js/import\|Gateway\.gs\|Tracker sheet\|from sheet\|sheet import" portal scripts CLAUDE.md AGENTS.md _config.yml | grep -v "portal/docs/"`
  → only the 5 voting pages' import links and the `RosterGateway.gs` / `NewsletterGateway.gs` names. Report any
  other hit and reword it. Run every
  node suite: `for f in scripts/*tests.js; do node "$f" >/dev/null || echo "FAIL $f"; done` → no FAIL lines.
- [ ] **Step 3:** Commit: `Remove the Tracker sheet sync, the import page and the sheet Gateway`.

### Task 8: Phone fixes

**Files:**
- Modify: `portal/css/portal.css` (phone block 969-1066, timeline 1391-1406, family tree 1443-1489)
- Modify: `portal/js/standards-board.js:54-58` and `portal/standards-board.html:73` (column order)
- Modify: `portal/js/marshal.js:113-114` (Present/Absent buttons get class `mark-btn`)
- Modify: `portal/family-tree.html:5` (viewport becomes `width=device-width, initial-scale=1`)
- Modify: `portal/index.html:36-38` and `portal.css:337-350` (delete the dead active-poll banner)

- [ ] **Step 1:** In the `@media (max-width: 768px)` block:
  - `input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not(.access-code-input),
    select, textarea { font-size: 16px !important; }`
  - `button, a.btn, select, .nav-dropdown-toggle { min-height: 44px; }` and
    `.btn-text { min-height: 44px; display: inline-flex; align-items: center; }`
  - icon buttons (`.photo-chip-x`, `.ft-zoom button`, `.ft-panel-close`, `.ft-picker-clear`) get
    `min-width: 44px; min-height: 44px`.
  - The header's `.user-info` wraps (`flex-wrap: wrap; justify-content: flex-end; max-width: 100%`) so
    `regent` stops overflowing by 13px.
- [ ] **Step 2:** Timeline: phone columns `4.2rem 1fr 3.4rem 3.4rem`; `.tl-head` gets `letter-spacing: 0` and its
  spans `white-space: nowrap`.
- [ ] **Step 3:** Standards Board columns: Brother, Total, Standing, then the rest in today's order; the empty row
  keeps `colspan="14"`.
- [ ] **Step 4:** Verify with `PortalLayoutCheck.run(pages, 375)` and again at 1366, where `pages` is index,
  tracker, excuse, log-service, attendance, standards-board, treasurer, service, marshal, member, semester,
  settings, admin, portal-links, family-tree, timer, site-admin, newsletters-admin, voting, standards, regent,
  history, chapter-results: every page has `scrollWidth` equal to the width, and empty `overflow`, `smallInputs`
  and `smallTaps` at 375 (checkboxes are deploy 2). On `/portal/tracker` at 375, the "Change" and "Total" header spans do not
  overlap (`getBoundingClientRect`). Standards Board at 375 shows Total without scrolling the table.
- [ ] **Step 5:** Commit: `Phone fixes: 16px inputs, 44px taps, tracker headers, Standards Board total`.

### Task 9: Attendance fixes

**Files:**
- Modify: `portal/js/attendance.js` (`select` 81-107, `deleteEvent` 179-192)

- [ ] **Step 1:** In `select(eventId)`, when `ev.recorded`, `marks` comes only from `existing` (as line 87 does);
  otherwise every active brother starts at `null`. Drafts still restore only uids in `marks`.
- [ ] **Step 2:** `deleteEvent`: when `Object.keys(flags[id] || {}).length` is n > 0, the confirm adds
  "n excuse requests are filed for this event. They and their photos stay on file." (no reasons are read).
- [ ] **Step 3:** Verify in Chrome on a recorded F26 event: open it, change nothing, look at the save confirm: the
  absent list names only brothers who were marked absent before. Cancel the confirm. No write happens.
- [ ] **Step 4:** Commit: `Attendance: re-opening a recorded event no longer marks unmarked brothers absent`.

### Task 10: Treasurer fixes

**Files:**
- Modify: `portal/js/treasurer.js` (`renderDues` 35-42, `chargeDues` 44-72, `renderPerson` 149-168,
  `wireBalances` 170-210), `portal/treasurer.html:69-77`

- [ ] **Step 1 (Review Focus 1):** Find `.pay-amt` and `.pay-method` inside the clicked button's own `.rd` row
  (`this.closest('.rd').querySelector(...)`), never through `document.querySelector`.
- [ ] **Step 2:** Reverse on a charge: in `.rd-line`, a `btn-text` "reverse charge" button, shown when
  `c.paid <= 0.005`, the key does not start with `buyout_`, and the status is not `carried`. It writes
  `{ type: 'reversal', reverses: c.key, date, note }` after a reason prompt, like the existing history reverse.
- [ ] **Step 3:** "Already charged" note: `<p class="step-hint" id="tr-dues-note">` under the Charge buttons, with
  "Already charged this term: X of Y brothers who pay dues. Charging again skips them." X counts brothers with an
  unreversed charge whose item matches `/dues/i`; Y counts `isChargedStatus`. `renderDues` drops "not charged yet".
- [ ] **Step 4:** The `carried` status gets the `good` chip class. Reword lines 62 and 64 ("imported" →
  "entered earlier"). When a brother's `ledgerSummary(...).overpaid > 0.005`, his row shows "Overpaid $X: refund it
  or record it on this term's balance charge." (ruling after Task 1 review).
- [ ] **Step 5:** Verify with no writes: `grep -n "document.querySelector('.pay-" portal/js/treasurer.js` → no
  hits. In Chrome the note shows real counts, and reverse-charge buttons appear only on charges with nothing paid.
  The write itself is proven in Task 14.
- [ ] **Step 6:** Commit: `Treasurer: payments read their own row, reverse a charge, show who is already charged`.

### Task 11: Semester Setup: open items, carried balances, the old term's numbers

**Files:**
- Modify: `portal/js/semester.js` (`previewTerm` 121-143, `startTerm` 145-168, `init` 234-261),
  `portal/semester.html:121-126`

**Interfaces:**
- Consumes: `OpsCore.openItems`, `OpsCore.carryEntries`, `PortalOps.termSettings(S, term, termRecord)`,
  `PortalOps.hasPerm(me, 'finance')`.

- [ ] **Step 1:** `previewTerm` keeps `all` and `TS` on `preview` and adds, above the roll-over list:
  "Still open in <term>: N brothers owe $X (Treasurer), N excuses waiting (Standards Board), N service entries
  waiting (Service Hours). Settle them before you start if you can." Each count links to its page. Zero counts are
  left out; nothing open shows "Nothing is still open in <term>."
- [ ] **Step 2:** `startTerm` adds to its one multi-path update:
  `terms/{old}/policy = { eventTypes: TS.eventTypes, policy: TS.policy, savedAt: now }`,
  `terms/{old}/pnm = { <uid>: true }` for every brother whose status is `'pnm'` at the close (ruling after the Task 3
  review: past views compute each brother with his status in that term, not his status today), plus
  `terms/{old}/pnmSaved = true` (Firebase drops an empty map, so the marker says "saved, and nobody missing from the
  map was a pledge"), and, when the new
  checkbox `#nt-carry` (added after `#nt-dues`, ticked by default: "Carry unpaid balances into the new term") is ticked, for each brother with a balance:
  `ledger/{old}/{uid}/{carry_<chargeKey>}` entries and `ledger/{id}/{uid}/balance_{old}` from
  `C.carryEntries(all.ledger[uid], TS, { asOf: today, date: today, fromTerm: old, fromLabel, toTerm: id,
  dueDate: nt-due })` where `today = C.ymd(new Date())` (local day), each with `createdBy: me.uid, createdByName,
  createdAt: now`. The start button is
  disabled while the update runs.
- [ ] **Step 3:** Without `finance`, `#nt-dues` and `#nt-carry` are unticked and disabled, with the hint "Dues and
  balances need the Treasurer (finance). Ask them to charge dues after you start."
- [ ] **Step 4:** Verify in Chrome (Preview only, never Start): the open-items line shows plausible counts for F26;
  in the console, `C.carryEntries` on one brother's `preview.all.ledger[uid]` returns an amount equal to that
  brother's balance; `PortalTotalsCheck.compare('F26', '2026-12-14')` → `differ: []`.
- [ ] **Step 5:** Update `ops-schema.md` (what Start writes). Commit:
  `Semester Setup: list what is still open, carry unpaid balances, save the closing term's numbers`.

### Task 12: Service fixes

**Files:**
- Modify: `portal/js/service.js` (`reload` 24-26, `renderReview` 34-65, `bulkCredit` 124-142),
  `portal/js/log-service.js:53-76`, `portal/service.html:98`

- [ ] **Step 1 (Review Focus 5):** On approve: `if (!(hours >= 0))` shows "Enter the hours to approve (0 or
  more)." and stops; otherwise `upd.hours = hours`, so 0 approves 0 hours.
- [ ] **Step 2:** Stragglers: `reload` also reads `service/{C.prevTerm(term)}` and `terms/{C.prevTerm(term)}`; the
  previous term's pending entries join the queue with a pill naming their term, and approve/deny, the photo buttons and `logChange` use the entry's own term.
- [ ] **Step 3:** Dates: `log-service.js` and `bulkCredit` refuse a date when
  `C.serviceDateProblem(date, today, termRecord)` is not null ("That date is in the future." / "That date is before
  <label> started."). Approve refuses `'future'` and `'before-term'` against the entry's own term record, telling
  the officer to deny it instead. `#bk-date` gets `max` = today.
- [ ] **Step 4:** Verify in Chrome with no writes: blank hours on Approve shows the message; a future date in Bulk
  credit is refused before the confirm; the queue loads (F26 has no previous-term node, so no straggler pills).
- [ ] **Step 5:** Commit: `Service: 0 hours means 0, old-term stragglers stay approvable, dates are checked`.

### Task 13: Small items and doc errors

**Files:**
- Modify: `portal/js/marshal.js:125-137`, `portal/js/member.js:142-143`, `portal/js/auth.js` (179-188, 226-240,
  539, 544), `portal/js/settings.js:129-134`, `portal/settings.html:113`, `portal/docs/officer-guide.md:162`,
  `portal/docs/ops-schema.md:372`

- [ ] **Step 1:** Marshal `createClass`: if `classes[id]` exists, refuse with "A class with that name already
  exists. Pick another name." and write nothing.
- [ ] **Step 2:** `member.js`: sort terms with `.sort(C.termOrder).reverse()`.
- [ ] **Step 3:** `auth.js`: delete `requireRushChair`, the now-unused `requireOfficer`, and the `redirectByRole`
  export (keep the function; `requireAuth` uses it). `grep -rn "requireRushChair\|requireOfficer" portal` → no hits.
- [ ] **Step 4:** Positions editor: the `settings` checkbox is `disabled` (title "Only an admin can change this")
  unless `me.role === 'admin'`. `savePositions` still reads disabled boxes, so the stored value never changes.
- [ ] **Step 5:** Docs: `officer-guide.md:162` says admins (the Regent and Vice Regent among them) can see excuse
  reasons; `ops-schema.md:372` drops "Exactly two admins"; the capabilities legend at `settings.html:113` adds
  `tree`.
- [ ] **Step 6:** Verify: `node scripts/ops-tests.js` all OK; Marshal, Member and Chapter Settings load without
  console errors. Commit: `Small fixes: pledge class names, term order, dead auth helpers, settings capability`.

### Task 14: Cache number, full check, and the owner's checks

**Files:**
- Modify: every `portal/*.html` (`?v=48` → `?v=49`; Task 8's fixer already moved every page to 48), and any `?v=` still written inside `portal/js/*.js`

- [ ] **Step 1:** `sed -i '' -E 's/\?v=[0-9]+/?v=49/g' portal/*.html`; `grep -n "?v=" portal/js/*.js` and set any
  hit to 49. `grep -oh '?v=[0-9]*' portal/*.html | sort -u` → only `?v=49`.
- [ ] **Step 2:** `node scripts/ops-tests.js` and every other `scripts/*tests.js` → all pass. `ops-tests.html` in
  Chrome → all OK. `PortalTotalsCheck.compare('F26', '2026-12-14')` → `differ: []`. `PortalLayoutCheck` at 375 and
  1366 → as in Task 8.
- [ ] **Step 3:** Admin click-through on the owner's own account (owner's decision; every note says "test"):
  on the Treasurer page, type 2 in ANOTHER brother's dues amount box (do not submit), then record a $1 payment on
  the owner's dues: the new entry must be $1 (Review Focus 1); then reverse it; add a +1 adjustment with reason "test", then
  a −1 "test" correction; log a 1-hour "test" service entry as the owner and approve it with 0 hours and "counts as a service event"
  unticked, so no total changes; save Chapter Settings
  with no change; run Semester Setup Preview. Roll call and excuses: create a test event, mark the owner present,
  file and withdraw a test excuse, then delete the event. Check My Tracker after each step.
- [ ] **Step 4:** Non-officer check: the owner (or a brother) signs in as a non-officer and opens Home, My Tracker,
  `excuse`, `log-service` and a vote with a code. This needs the owner; ask them.
- [ ] **Step 5:** Commit: `Cache number to v=49`. Deploy 1 is ready to merge; merging and pushing wait for the owner.

## Not in this plan

- Phase 5 restyle, Phase 6 docs (`exec-handover.md`, full README / CLAUDE.md rewrite), Phase 7 rules publish
  (append-only adjustments, the capability rule, locking `mode`, `sheetAliases`, `sheetPolicy`, `imports`, the
  ledger whole-term clear) and the off-site steps in Chrome. They get the deploy 2 plan.
- Bulk credit replaces an earlier entry with the same event name and date. Left as is: it makes a repeated credit
  harmless.

## Execution rulings (recorded while building, 2026-12-14)

- Carried entries hold the fixed owed amount; `carryEntries` uses one day for everything; callers pass today's local
  `YYYY-MM-DD`. A carried charge keeps its payment demerits in the old term. `ledgerSummary` also returns `overpaid`
  (money only) and `planHeld`. `daysBetween` counts calendar days (clock changes no longer shift late fees).
- "Closed" means `status === 'closed'` and a parseable `closedAt` (`OpsCore.isClosedTerm`); a past view's day is the
  local close day (`OpsCore.closeDay`); a brother's pledge status in a closed term comes from `terms/{t}/pnm` +
  `pnmSaved` (`OpsCore.pnmInTerm`), written by Semester Setup at close.
- Task 11 builds everything Start writes for the closing term in one pure, tested function,
  `OpsCore.closingWrites(input)` (policy, pnm, pnmSaved, carried entries, the `balance_{old}` charge), and the preview's
  roll-over passes the pledge flag (pre-existing bug: pledges were measured against brother hours).
- `tracker-preview` redirects with `from=preview` so a cached old `tracker.html` cannot loop.
- The F26 totals baseline is re-saved by the controller before each data-path task, because the owner keeps working in
  the live database (3 dues waivers were recorded at 18:09 UTC on 2026-12-14 by the owner).
- Final cache number is 49 (Task 8's fixer moved every page to 48).
