# Exec handover, deploy 2: the Collegiate heritage look and docs exec can use. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every portal page wears the approved "Collegiate heritage" look (My Tracker, Home, Standards Board and
Treasurer exactly as their Superdesign drafts, every other page through the shared stylesheet and header), and the docs
tell the 2027 exec how the site really works.

**Architecture:** Restyle from the bottom up in `portal/css/portal.css`: tokens, then base type, then the shared header
(phone "Menu" sheet built in `auth.js initNav`), then the shared components and new patterns, then the four drafted pages
(markup and JS template strings only; no behavior or math changes), then a pass over every other page, then the docs.
Voting pages change only through the shared CSS plus their font link line.

**Tech Stack:** Static GitHub Pages, plain ES5 IIFEs, one shared stylesheet, Google Fonts (CDN link), node test runners.

**Spec:** `portal/docs/specs/2026-12-14-exec-handover-design.md` (approved 2026-12-14), Phase 5 and Phase 6. Visual
source of truth: the approved Superdesign drafts saved locally (git-ignored) in `.superdesign/drafts/`
(`my-tracker-ledger.html` = draft 788dd3e5, `home.html` = 7bb2fe61, `standards-board.html` = 3af13667,
`treasurer.html` = 90e12e4d) and `.superdesign/design-system.md`. Code maps per page: `.superdesign/recon/*.md`
(exact line numbers, template strings, risks). Deploy 1 is merged into local `main` (35b4a1c, not pushed).

## Global Constraints

- Plain ES5 in IIFEs, no build step, no frameworks; third-party code only from a CDN tag. Do NOT copy the drafts'
  Tailwind classes, iconify icons, view transitions or inner scroll containers: translate them into `portal.css`.
- Tokens exactly as the spec: maroon #8B0000, darker maroon #6B0000, gold #FFCC33 only on maroon, old gold #B8892B for
  rules on cream; cream #F7F2E8 page, paper #FFFDF8 cards, parchment #EFE7D6 tiles, line #E2D8C5; ink #1F1715,
  text #3A302B, muted #6E625A; status pairs from `.superdesign/design-system.md` §3. The `:root` set is the one in
  `.superdesign/recon/shared.md` §5, including the legacy aliases `--color-maroon`, `--color-maroon-dark`,
  `--color-gold`, `--color-gold-dark` at their OLD values (voting blocks and two admin pages use them).
- Fonts: Libre Baskerville (headings, with Georgia fallback for the Greek letters) and Source Sans 3 (body, tabular
  lining numbers), from this one link line, replacing Poppins on all 25 pages:
  `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Source+Sans+3:wght@400;600;700&display=swap">`
- Voting system (`voting.*`, `standards.*`, `regent.*`, `history.*`, `chapter-results.*`, `js/slides.js`, `js/db.js`):
  in the 5 voting pages only line 8 (the font link) and `?v=` may change; no code or behavior change. Never color
  `h1`, `p` or `li` globally or by container; never touch the `.hidden` rule; keep components scoped as they are today
  (`.btn`, `.count-pill`, `.field`, `.cand`, `.panel-collapse`, `.add-row`, `.step-*` stay under `.ops-section` or their
  page scope: voting pages define unscoped copies inline). The header's z-index stays below the voting End-session
  overlay.
- Behavior never changes: JS edits are limited to markup and template strings. Every id and class a script reads or
  toggles keeps existing; `<header>` and `<main>` stay direct children of `<body>` (the sign-in wall depends on it). No
  database writes, no rules change, no OpsCore math change. `node scripts/ops-tests.js` and every `scripts/*tests.js`
  pass after every task.
- Every page: nothing scrolls sideways at 320, 375 and 1366 px; inputs at least 16px; tap targets at least 44px on
  phones (checkboxes, segmented filters and text links get a 44px tap area); body text 16px; `prefers-reduced-motion`
  honored; visible focus (2px maroon outline).
- Copy: plain words, sentence case, no em dashes, money as $1,234.00, dates as "Sep 10".
- Public repository: drafts and tests use invented names; never commit screenshots or text with real brothers' data.
- Commits on branch `redesign`, plain messages, no trailers. Never push or merge without the owner's say-so. Keep
  `?v=52` on every page until Task 11 bumps it once to 53 (a live hotfix moved main to 52).
- Owner's calls already made: voting pages get the new look (font line + shared CSS only); Home keeps the Google
  Calendar embed as a heritage card and the officer tools card lists the officer pages the signed-in officer can open.

## Review Focus

1. A live vote: the 5 voting pages at 375 px and on a projector-sized window (1280x720, 1920x1080, 1024x768) still
   work and read well: buttons, the access-code box, the sticky submit button, the Regent view's white-on-maroon text,
   the End-session overlay above the header. Pinned in Tasks 1, 2, 3 and 9.
2. The phone "Menu" sheet for a plain brother never shows Admin or Chapter Ops links he cannot open, and works on the
   voting pages' unchanged header markup. Pinned in Task 2.
3. Long names and big numbers at 320 px (an invented "Alexandria Montgomery #901", "$15,240.50", "10.25 of 12 h") stay
   on one line in ledger rows and stacked tables: the dotted leader shrinks, nothing scrolls sideways. Pinned in
   Tasks 3 to 8.
4. A missing id after a markup change blanks a whole page. Pinned by the new `scripts/ids-check.js` (Task 0), run in
   every task.
5. Older iPhone Safari (no container queries) and reduced motion: every `cqi` size has a plain fallback, no animation
   when reduced motion is set. Pinned in Tasks 1 and 3.

---

### Task 0: Guard rails: id audit and phone-width checks

**Files:**
- Create: `scripts/ids-check.js`

**Interfaces:**
- Produces: `node scripts/ids-check.js` → for every `portal/*.html`, lists the ids its page scripts read
  (`$('x')`, `getElementById('x')`, `querySelector('#x')`) that exist neither in the page nor in an `id="x"` string in
  those scripts; exit 1 if any. (`PortalLayoutCheck.run(pages, 320)` already works: the width is a parameter.)

- [ ] **Step 1:** Write `scripts/ids-check.js` (node, no dependencies): for each page, read the `<script src="js/...">`
  files it loads, collect referenced ids, subtract ids present in the page's HTML and ids written as `id="..."` or
  `id: '...'` in those scripts; print `page: missing #id (file:line)`; exit 1 when any are missing. Known shared ids
  that `auth.js` builds for every page (`nav-*`, `dd-*`, `user-*`) count as present.
- [ ] **Step 2:** Run it on today's tree. Expected: exit 0 (or a short list of genuinely optional lookups guarded with
  `if ($('x'))`; whitelist those in the script with a comment naming the guard).
- [ ] **Step 3:** Commit: `Guard rails: id audit for page scripts`.

### Task 1: Tokens, base type and fonts

**Files:**
- Modify: `portal/css/portal.css` (`:root` 1-6; body/base; every Poppins at ~19, 1494, 1500, 1501, 1538; number classes)
- Modify: line 8 of all 25 `portal/*.html`; `portal/js/family-tree.js` canvas fonts (~635, 662, 666, 678, 679)

- [ ] **Step 1:** Replace `:root` with the set in `.superdesign/recon/shared.md` §5 (legacy aliases kept at their old
  values). Nothing else yet. Verify: 23-page layout check at 375 unchanged from today; the voting pages look identical.
- [ ] **Step 2:** Swap line 8 to the font link in Global Constraints on all 25 pages
  (`grep -c "family=Poppins" portal/*.html` → 0). Body: `font: 16px/1.55 var(--font-sans); color: var(--text);
  background: var(--cream)`. Headings `h1, h2, h3` in `.portal-header`, `.portal-card` titles and `.page-title` use
  `var(--font-serif)` (do not recolor headings globally). `font-variant-numeric: tabular-nums lining-nums` on
  `.stat-value`, `.rchip`, `.count-pill`, table cells, `.timeline`, `.kv dd`. Poppins → `var(--font-sans)` in CSS and
  'Source Sans 3' in family-tree.js canvas text. Weight 500 rules become 600.
- [ ] **Step 3:** Add `:focus-visible { outline: 2px solid var(--maroon); outline-offset: 2px; }` and a
  `@media (prefers-reduced-motion: reduce)` block that removes transitions/animations (nav tile translate, submit nudge,
  timer pulse, menus). The auth-wall spinner background becomes cream (higher-specificity override, see shared.md §6).
- [ ] **Step 4:** Verify: all node suites; `node scripts/ids-check.js`; layout check 23 pages at 320/375/1366 (no new
  overflow); voting pages (voting, standards, regent, history, chapter-results) render with the new fonts and nothing
  else changed. Commit: `Heritage tokens, fonts and base type on every page`.

### Task 2: The shared header and the phone Menu sheet

**Files:**
- Modify: `portal/css/portal.css` (header block, phone block ~984-1037, dropdowns), `portal/js/auth.js`
  (`initNav`, `buildMenus`), `portal/login.html` and `portal/pending.html` header CSS only

**Interfaces:**
- Produces: on phones (`max-width: 768px`) one `button#nav-menu-btn` ("Menu", 44px) that opens `div#nav-sheet`, a
  full-width sheet listing the sections the user can open (the same `visibleNav` sets as the laptop menus), closed by the
  button, Escape and a tap outside; focus moves into the sheet and back.

- [ ] **Step 1:** Header band: keep the 135deg maroon gradient, add `border-bottom: 2px solid var(--gold)`, title in
  `var(--font-serif)` white, crest link 44px; laptop toggles outlined white (30% white border/fill), Admin no longer
  gold-filled; menus paper with 1px line and 6px radius, section labels muted, sign-out in the bad color.
- [ ] **Step 2:** Phone sheet in `initNav`: built from the same item lists as the laptop dropdowns (so a brother sees
  only what `visibleNav` gives him; Admin items only when `role === 'admin'`); the laptop dropdowns stay as they are
  above 768px. It must work on the 5 voting pages without editing their HTML (they share the header ids).
- [ ] **Step 3:** Verify (Review Focus 2): as the signed-in admin, the sheet lists Chapter Ops and Admin; with
  `PortalAuth` profile stubbed to a plain active brother in the console (no writes), the sheet lists no Admin or officer
  items. Layout check 23 pages at 320/375/1366; login and pending at 375. On regent at 1280x720 the End-session overlay
  still covers the header. Commit: `Heritage header; one Menu sheet on phones`.

### Task 3: Shared components and new patterns

**Files:**
- Modify: `portal/css/portal.css` (component blocks; keep `.ops-section` scoping)

**Interfaces:**
- Produces (shared classes later tasks use): `.page-title` (serif 28px phone / 34px laptop, maroon, with
  `.page-title-term` italic subtitle) and `.title-rule` (the double old-gold rule: 48px wide, two 1px lines 3px apart);
  `.ledger` list with `.ledger-row` > `.ledger-label`, `.ledger-leader` (2px dotted line, `flex: 1; min-width: 0`),
  `.ledger-value` (`white-space: nowrap; flex-shrink: 0`, tabular); `.chip` + `.chip--good|warn|bad|info|waived`
  (pill, 13px 600); `.stat-tiles` (2 per row under 768px, 4 from 1024px; parchment; label 13px uppercase muted; value
  32px 700 ink, `.is-bad` maroon); `.stack-table` (under 768px rows become cards and `td::before { content:
  attr(data-label) }`); `.banner` (parchment, 3px old-gold left border); `.tap` helper giving any small control a 44px
  tap area without growing its visible size.

- [ ] **Step 1:** Restyle the existing components to the tokens, keeping their selectors and scoping (list and literal
  to token map in `.superdesign/recon/shared.md` §4-§5): `.portal-card`, card `h2`, `.btn` and variants, `.btn-small`,
  `.btn-text`, `.field`, chips (`.count-pill`, `.rchip`, `.pay-status`, `.att-badge`, `.standing-*`,
  `.stat-owing|clear|warn`), `.stat-grid`/`.stat-tile`, `.admin-table` header, `.cand`, `.req-card`, `.pick-list`,
  `.brother-list`, `.seg`, `.timeline`, `.panel-collapse`, `.status-line`, `.section-empty`, `.step-hint`, banners
  (`#term-banner`, `.req-note`, `.ft-note`).
- [ ] **Step 2:** Add the new patterns above. Every `cqi`-based size has a plain `font-size` line before it.
- [ ] **Step 3:** 44px tap areas: `.check-line`, `.pick-list label`, `.seg` buttons, `.btn-text` and text links in
  cards, via `.tap` or padding (visible size unchanged where it sits inside an input or chip).
- [ ] **Step 4 (Review Focus 3):** Add a throwaway check (not committed) on `/portal/tracker` that fills a `.ledger-row`
  with "Alexandria Montgomery #901" and "$15,240.50" and a `.stack-table` row with "10.25 of 12 h" at 320 px: values on
  one line, no page overflow.
- [ ] **Step 5:** Verify: node suites, ids-check, layout check 23 pages at 320/375/1366, voting pages checked at 375
  and 1366 (no change beyond fonts, colors and `.portal-card`). Commit: `Heritage components and the ledger, chip, tile and stacked-table patterns`.

### Task 4: My Tracker as the Ledger draft

**Files:**
- Modify: `portal/tracker.html`, `portal/js/ops-tracker.js` (template strings only), `portal/css/portal.css`
  (retire `#card-attendance` 1104-1109, `#term-banner`/`#card-past`/`.past-row` 1398-1409 in favor of the shared patterns)

- [ ] **Step 1:** Follow `.superdesign/recon/my-tracker.md` §1-§2: page title with italic term and double rule;
  standing summary as `.ledger` rows (Demerits, Standing chip, Balance due, Service hours, Buy-out only when it applies,
  Carry to next term); "How this adds up" collapsible; demerit history as ledger-style dated lines; attendance, dues and
  fees, service as ledger rows or `.stack-table`; excuses list; footer coat of arms (`Images/brand/coat-of-arms-240.webp`,
  40px).
- [ ] **Step 2:** Keep everything the draft lacks (recon §3): late-fee explanation, pending hours, review notes, excuse
  list, pledge card, Past terms card and rows, the closed-term banner and read-only past view, the "carried to" labels.
- [ ] **Step 3:** Laptop: content max 760px reading width for the summary column with the history, dues and service
  cards in a second column from 1024px when there is room; side cards use stacked rows (recon §6).
- [ ] **Step 4:** Verify: ids-check; `/portal/tracker` and `/portal/tracker?term=F26` render the signed-in admin's
  numbers equal to before the task (read the tiles before and after); layout 320/375/1366; past view with in-memory
  fake terms (no writes) renders the closed banner and a past row. Commit: `My Tracker in the heritage Ledger layout`.

### Task 5: Home as the Home draft

**Files:**
- Modify: `portal/index.html`, `portal/js/ops-tracker.js` (`renderHomeStats`, ~280 "See full tracker" link),
  `portal/js/portal-links-core.js` (only class names, if renamed), `portal/css/portal.css` (retire `#stat-grid` 322-325
  and the gold `.portal-nav-grid` rules 239-281, 973-976, 1053-1064, 1124-1131)

- [ ] **Step 1:** Follow `.superdesign/recon/home.md`: serif greeting "Hi, <first name>" with an italic "<term label> ·
  <status label>" line and the double rule; "Your standing" card as `.ledger` rows (Demerits, Standing chip, Balance
  due, Service hours as "10 of 12") whose rows keep `.stat-value` children (`setTile` needs them) and a 44px maroon "Open
  My Tracker" button replacing the "See full tracker" link; three quick actions (Request an excuse, Log service hours,
  Voting) as outlined buttons; Officer tools card (same `visibleNav('ops')` list); link sections as rows with a chevron
  (no descriptions: a new links field is out of scope); the Google Calendar embed in a heritage card (agenda mode on
  phones stays); coat of arms at the bottom.
- [ ] **Step 2:** `index.html`'s `<main>` gets `ops-section` (or equivalent scoping) so the shared chips and buttons
  apply. Laptop from 1024px: two columns (left: standing, quick actions, officer tools; right: link sections), calendar
  full width below; content max 1120px.
- [ ] **Step 3:** Verify: ids-check; Home numbers equal My Tracker's; "10 of 12" on one line at 320; a plain-brother
  stub shows no officer card; layout 320/375/1366. Commit: `Home in the heritage layout`.

### Task 6: Standards Board as its draft

**Files:**
- Modify: `portal/standards-board.html`, `portal/js/standards-board.js` (templates), `portal/css/portal.css` (retire
  `#db-table` 1083-1091; remove the 11 inline styles listed in `.superdesign/recon/standards-board.md` §2)

- [ ] **Step 1:** Follow the recon report: page title with term; dashboard with an "N brothers" chip and expandable
  `<details>` rows (name, roll, total, standing chip on the summary line; the dotted-leader breakdown that adds up to the
  total inside); excuse queue with `.seg` filters, per-request cards with the kind chip on the name line, the 44px label
  around each checkbox and the bulk bar at the bottom of the card; Adjustments form and list; Roll-over rows with their
  editable inputs.
- [ ] **Step 2:** Keep (recon §3): the four stat tiles, filter values incl. inactive, the member link, the `standing…`
  override, `#exc-search`, note, link-to-event select, Approve/Deny and the decided line, photo buttons, hints, status
  lines. Rows that were open stay open after a re-render (keep the open set by uid).
- [ ] **Step 3:** Laptop: one-column roster with one-line summary rows and a 3-column breakdown, then the existing
  `.live-grid` (excuses | adjustments + roll-over), max 1120px.
- [ ] **Step 4:** Verify: ids-check; totals on the board equal `PortalTotalsCheck` (compare F26 → `differ` empty);
  filters, search and row expand work; no writes; layout 320/375/1366. Commit: `Standards Board in the heritage layout`.

### Task 7: Treasurer as its draft

**Files:**
- Modify: `portal/treasurer.html`, `portal/js/treasurer.js` (templates), `portal/css/portal.css` (retire
  `.bal-stats`/`#bal-list` 331-345; remove the inline styles listed in `.superdesign/recon/treasurer.md` §2)

- [ ] **Step 1:** Follow the recon report: page title with term; 4 stat tiles at the top; Dues card; Charge a fee card;
  Balances with the export button above the list; `renderPerson` with the balance out of the chips, one row per charge
  and a `.pay-form` grid; coat of arms footer.
- [ ] **Step 2:** Keep (recon §3): `#page-status`, `#tr-status`, `#fee-status`, `#tr-late-rule`, the "Late fees apply"
  checkbox, reverse and reverse-charge links, overpaid, carried and plan-due lines, status pills, lowercase payment
  method values, `closest('.rd')` / `closest('details.cand')` structure and the `.pay-amt` placeholder. Scope new
  styles so `.cand`/`.rd`/`.rchip` on settings, service and the voting History page do not change.
- [ ] **Step 3:** Laptop: tiles full width (4 per row), forms in a 400px left column, Balances in the right column
  (`.live-grid--forms-left`).
- [ ] **Step 4:** Verify: ids-check; with `PortalOps.addLedgerEntry` stubbed (capture, no write), Record payment on one
  brother still captures that brother's uid and amount; the dues note and tile unchanged; layout 320/375/1366. Commit:
  `Treasurer in the heritage layout`.

### Task 8: Every other page

**Files:**
- Modify: `portal/css/portal.css`; inline colors in non-voting pages and scripts (counts per file in
  `.superdesign/recon/shared.md` §6); `portal/site-admin.html` save bar

- [ ] **Step 1:** For each non-drafted, non-voting page (excuse, log-service, attendance, service, marshal, member,
  semester, settings, admin, portal-links, family-tree, timer, site-admin, newsletters-admin, login, pending,
  tracker-preview): page title with the double rule where the page has a title; replace hard-coded colors with tokens;
  wide tables become `.stack-table` on phones where the key number would otherwise scroll off (admin's user table may
  keep its in-card scroll if stacking hurts editing: say which).
- [ ] **Step 2:** Verify each at 320/375/1366 (layout check plus a screenshot look); ids-check. Commit:
  `Heritage look on every other page`.

### Task 9: Voting pages under the new look

**Files:**
- Modify: `portal/css/portal.css` only (rules the voting pages use); NO edits to voting HTML or JS beyond Task 1's font
  line

- [ ] **Step 1:** Check voting, standards, regent, history and chapter-results at 375, 1366 and projector sizes
  (1280x720, 1920x1080, 1024x768) during a read-only look (do not join, vote or start a session). Fix through shared CSS
  only: primary buttons on the maroon Regent page get their own variant; "Change vote" stays grey; the access-code box is
  not cropped; the sticky submit still sticks. The two existing contrast bugs (Regent join paragraph white on a white
  card; "Up next" gold on a light card) are fixed only if their rule lives in `portal.css`; if it is inline in a voting
  page, leave it and list it for the owner.
- [ ] **Step 2:** Verify: `node scripts/election-tests.js` and `node scripts/secret-ballot-tests.js` pass; screenshots
  at each size look right. Commit: `Voting pages read well in the heritage look`.

### Task 10: Docs exec can use

**Files:**
- Modify: `CLAUDE.md`, `AGENTS.md`, `README.md` (root, if it mentions the portal), `portal/README.md`,
  `portal/apps-script/README.md`, `portal/docs/ops-schema.md`, `portal/docs/officer-guide.md`,
  `portal/docs/semester-checklist.md`
- Create: `portal/docs/exec-handover.md`

- [ ] **Step 1:** Apply every stale-passage fix in `.superdesign/recon/docs.md` (file:line and new wording per item):
  remove the sheet sections, mode helpers and imports flow; `sheetPolicy` is "F26 only, kept for history"; record
  `terms/{term}/policy`, `pnm`, `pnmSaved`, carried balances, the term-code guard, the start date, finance for carry,
  Reverse, overpaid, the one dues rule, the 24 h cap, stragglers, date checks, the attendance roll rule, who can grant
  settings/standards/tree; `CLAUDE.md:40` adds `tree`; the buy-out undo is three steps (reverse the payment, Waive the
  charge, a Standards counter-adjustment).
- [ ] **Step 2:** Write `portal/docs/exec-handover.md` from recon §9: every feature by role with the capability that
  opens it and the default position map; the yearly calendar; admin-only actions; owner-only steps (Firebase Owner,
  `scripts/publish-rules.sh`, RosterGateway and NewsletterGateway deployments); how to get help (roles only, no personal
  contact details); known gaps (Treasurer and Standards Board work on the current term only; settle the old term before
  starting a new one; balances not carried stay in the closed term; Phase 7 rules not yet published). The two facts the
  repo does not hold come from the owner: when elections happen each year, and which Google account owns RosterGateway.
- [ ] **Step 3:** Verify: every page or command a doc names exists (`grep` each path); no em dashes; no personal data.
  Commit: `Docs for the 2027 exec: handover guide, officer guide, checklist and schema`.

### Task 11: Cache number and the full check

- [ ] **Step 1:** `sed -i '' -E 's/\?v=[0-9]+/?v=53/g' portal/*.html`; `grep -oh '?v=[0-9]*' portal/*.html | sort -u` →
  only `?v=53`.
- [ ] **Step 2:** All node suites; `node scripts/ids-check.js`; layout check on every portal page at 320, 375 and 1366;
  `PortalTotalsCheck.compare('F26', '2026-12-14')` → `differ` empty; a screenshot pass of every page at 375 and 1366 and
  the voting pages at projector sizes. Commit: `Cache number 53`.

## Not in this plan

- Phase 7 (rules publish, archiving the live Gateway, closing the Forms, Tracker view-only, `sheetAliases` clean-up):
  separate, after deploy 2, each step with the owner's yes.
- Link descriptions on Home (needs a new `portalLinks` field and editor changes).
