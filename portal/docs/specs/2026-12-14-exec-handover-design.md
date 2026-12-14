# Exec handover: a site-only Chapter Ops, the Collegiate heritage look, and docs exec can use

Status: draft for the owner's approval, 2026-12-14 (the owner's four decisions of 2026-12-14 are written in). Branch: `exec-handover` (starts at main 3ce95b1 plus the merged
`semester-start-fixes`, portal `?v=46`).

## Why

The chapter switched the record from the Tracker Google Sheet to the site in December 2026
(`settings/mode/source` = `'site'`). The owner is leaving the exec board and hands the site to the 2027 exec. Three
things stand in the way:

1. The sheet plumbing still exists. It confuses readers of the code and docs, and it can do damage.
   - The switch back to the sheet is already gone (93e945c).
   - Brothers' home tiles still read the frozen sheet through the Apps Script Gateway.
2. Several portal pages are hard to use on a phone:
   - inputs under 16px make iPhones zoom;
   - tap targets are about 20px;
   - My Tracker's CHANGE/TOTAL headers overlap;
   - the Standards Board total column is off-screen.
3. The docs describe a sheet-first world, and there is no handover guide for officers.

## Goals

1. Every brother sees site numbers everywhere: My Tracker and the home tiles.
2. No Tracker-sheet linking is left in the portal code or docs, apart from what is listed under "Keep" below.
3. Every portal page works on a 375px phone and a 1366px laptop:
   - nothing scrolls sideways;
   - inputs are 16px on phones;
   - tap targets are at least 44px;
   - wide tables become stacked rows on phones, with the key number visible.
4. The portal wears the chosen **Collegiate heritage** look (`.superdesign/design-system.md`, local only; summary
   below). Four pages follow the approved Superdesign drafts:
   - My Tracker (Ledger);
   - Home;
   - Standards Board;
   - Treasurer.
5. The docs are current:
   - READMEs, `CLAUDE.md`, `AGENTS.md`, `ops-schema.md`, `officer-guide.md` and `semester-checklist.md`;
   - plus a new `portal/docs/exec-handover.md`: what every page does and who uses it, the yearly duties, and who to
     ask.
6. The bugs found in the 2026-12-14 audit that exec would hit are fixed (list under Phase 4).

## Non-goals

- No change to the voting system's code or behavior (`voting.*`, `standards.*`, `regent.*`, `history.*`,
  `chapter-results.*`, `js/slides.js`, `js/db.js`, the `sessions*` rules). The only edits to their files are the
  `?v=` number and the font link (owner's decision, see Phase 5). Their dead static "Import from Tracker sheet" links stay, because
  the code replaces them at load. See "Voting pages and the new look" for how the shared CSS reaches them.
- No change to the public site outside `portal/`.
- No new features beyond the home tiles moving to site data.
- The chapter budget stays in Google Sheets.

## Anti-goals (a failure even if it works)

- Any Fall 2026 total changes. `settings/sheetPolicy` stays and keeps feeding `termSettings` for F26.
- Any database data is lost or rewritten by the change itself. The code change writes nothing.
- Personal data enters the repository. The repo is public; fixtures use invented names.
- A way back to the sheet comes back: no sync, no switch, no Form fallback.

## Constraints

- Plain ES5 in IIFEs, no build step, CDN-only third-party code, Firebase Spark plan.
- All demerit, dues, late-fee, service and pledge math stays in `portal/js/ops-core.js`. After any change there,
  `portal/ops-tests.html` must say OK on every line, with a new test for every new rule.
- Bump `?v=` on every page whenever portal JS or CSS changes.
- Rules change only through `scripts/publish-rules.sh`, after the owner says yes, and after the code that stops using
  a node is live. The script refuses to drop a live node, so retired nodes are locked (`.write: false`), not removed.
- Test as an admin and as a non-officer brother before merging.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | **One branch, two deploys.** Deploy 1: sheet removal, phone fixes and the bug fixes. Deploy 2: the heritage restyle and the docs. | Each deploy is small enough to check live. The officers' flows change once in deploy 1; the look changes once in deploy 2. |
| B | One branch, one big deploy. | Fewer steps, but one failure hides among many changes and is hard to roll back. |
| C | Restyle first, then remove the sheet code. | We would restyle pages (preview banners, read-only states) that are about to be deleted. |

**Chosen: A** (owner's decision, 2026-12-14). Phases 1 to 4 make deploy 1; phases 5 and 6 make deploy 2; phase 7 comes after.

## Design

### Phase 1: brothers on site data

- `tracker.html` becomes the site's My Tracker:
  - it takes the body of `tracker-preview.html`, loads `js/ops-tracker.js` and gates with `PortalAuth.requireAuth`;
  - it leaves out the sheet parts of that body: `#ops-mode-banner`, the `#sync-row` "Refresh from sheet" button and
    its hint, `#sync-status`, the `ops-mode.js` / `sheet-sync.js` script tags and the inline `OpsMode.isSheet` gate;
  - `tracker-preview.html` becomes a one-line redirect to `tracker`, so old bookmarks still work.
- `js/ops-tracker.js` loses its own sheet path, which works even without `PortalOps.preview`: `isSheet` (true
  whenever OpsMode is missing), `canSync`, `loadMode`, `showMode`, `formButton`, `reloadAfterSync`,
  `refreshIfStale`, `wireSync` and the `setUpMode` fallback.
- Home tiles: a new `PortalOpsTracker.renderHomeStats(profile)` in `js/ops-tracker.js` fills the home card: demerits,
  standing, balance due and service hours. Standing is an existing computed value, not a new feature.
  - It reads `PortalOps.loadMyFacts` and computes with existing OpsCore functions: `computeDemerits`,
    `ledgerSummary`, and the approved service hours.
  - PNMs get their pledge numbers where the tracker page already shows them.
  - It does no math of its own; if a new rule is needed, it goes into `ops-core.js` with a test.
- `js/tracker.js` (Gateway `me`) is deleted once nothing loads it.

**Term history on My Tracker (owner's request, 2026-12-14).** Brothers can see their earlier terms at the bottom of
My Tracker.
- A "Past terms" card at the bottom lists each closed term, newest first.
  - Each row gives the term's final numbers on one line: demerits with the standing chip, balance left, and service
    hours ("10 of 12").
  - Tapping a row opens that term's demerit history, attendance, dues and fees, and service, read-only, with no
    excuse or log buttons.
  - The card is hidden until a term has closed (the first time will be when Spring 2027 starts).
- **Loaded only when opened:** a row reads that brother's own records for that one term (a few KB). Nothing new is
  stored, so the free Spark plan is enough. The rules already let a brother read his own `$term/$uid` records for any
  term; `terms` is readable by every approved member.
- **Computed with that term's own numbers**, so an old term never changes when exec edits Chapter Settings later:
  - When Semester Setup starts a new term, it saves a copy of the closing term's policy and event types at
    `terms/{old}/policy`, in the same update that closes the term. The existing `terms` write rule already covers it.
  - `termSettings(settings, term)` uses, in this order: `terms/{term}/policy` when present; `settings/sheetPolicy`
    when it belongs to that term (F26); otherwise the current settings. This replaces the sheet-only rule in Phase 2.
- **Term order:** a pure `OpsCore.termOrder` sorts term codes by year, then Spring before Fall (S27 after F26), with a
  test. `member.js` uses it too (Phase 4).
- A balance carried into the new term shows in the old term as "Carried to Spring 2027", not as owed.
- The officers' Member page keeps its own term list; Treasurer and Standards Board stay on the current term.

### Phase 2: remove the sheet plumbing

Remove, in this order, testing after each step:

1. `auth.js`:
   - remove `siteOnly`, `sheetOnly`, the `form:` keys, `applyModeToMenus`, `withOpsMode`, `initialHref` and the
     ops-mode loader;
   - remove the NAV entries `import` and "My Tracker (preview)".
   - Remove the static `<a href="import">Import from Tracker sheet</a>` from the admin menu shell of the 9 non-voting
     pages: admin, attendance, marshal, newsletters-admin, service, settings, standards-board, timer and treasurer.
     The voting pages' copies stay.
   - `excuse.js` and `log-service.js`: remove the sheet-note branches. In `excuse.html` and `log-service.html`,
     remove the sheet-note card with its hard-coded Google Form URLs.
   - Home (`index.html`):
     - remove the Form fallback (`FORM_PAGES`, `SHEET_LABELS`, `SHEET_FORMS_ORDER`, `sheetSections`,
       `PortalHome.sheetSections`);
     - remove the `#officer-banner` drawn by `OpsMode.banner`, the "Brothers still use the Theta Tau Tracker" note
       and the `tracker-preview` key in `OFFICER_ICONS`;
     - remove the `ops-mode.js` and `tracker.js` script tags.
   - `portal-links.html:41`: remove the help text about tiles opening the Google Forms.
2. The 9 `PortalOps.preview` callers (attendance, marshal, member, ops-tracker, semester, service, settings,
   standards-board, treasurer): drop `preview`, the `readOnly` guards, `data-write` / `data-readonly` markup and the
   sheet banners.
   - **First, rewrite `termSettings` (in `ops-db.js:52-64`).** Today it depends on `isReadOnly(settings.mode)`, on
     the `.mode` that `loadSettings` attaches, and on `SheetSyncCore.termSettings`. Removing those without this step
     makes every `loadMyFacts` / `loadTermFacts` call throw, which would break My Tracker, the home tiles and every
     officer page.
     - The small merge that applies a term's own numbers moves into `ops-core.js` (pure), in the order given under
       "Term history" in Phase 1: `terms/{term}/policy`, then `sheetPolicy` for its term, then current settings.
     - A test pins that every F26 total is unchanged, and another that a closed term keeps its numbers after the
       current settings change.
     - Semester Setup's `anyMode` option goes with it.
   - Then, in `ops-db.js`, remove:
     - `preview`, `isReadOnly`, `lockWrites`, `loadMode`, `watchMode`, `sync`, `drawBanner`, `refreshed`;
     - `modeFrom`, `LOCK_MS`, `lockHeld`, `lockMs`, `isAdmin`, `canSync`, `showsBusy`, `watchLock`, `freeze`;
     - the `.mode` that `loadSettings` attaches;
     - their exports and the sheet comments.
   - `settings.js` / `settings.html`: remove the "Source of truth" card and the sheet-rules panel.
3. Delete:
   - `import.html`, `js/import.js`, `js/sheet-sync.js`, `js/sheet-sync-core.js`;
   - then `js/ops-mode.js` last;
   - `portal/sync-tests.html`, `scripts/sync-tests.js`, `scripts/sync-runner-tests.js`;
   - the one `_config.yml` line for them (`portal/sync-tests.html`);
   - the `ops-mode.js` script tag on every page that loads it, and the `sheet-sync.js` tag on every page that loads
     it. Left in place they would fail to load, and some code treats a missing OpsMode as sheet mode.
   - the sheet banner CSS: `portal.css` 1497-1503 and 1505-1507 only. Line 1504 (`.ops-section a.btn`, which keeps
     link-buttons from being underlined) and 1508 (`.officer-note`) stay.
4. Delete `portal/apps-script/Gateway.gs` and its README sections, and reword the comments in `RosterGateway.gs`,
   `NewsletterGateway.gs` and `newsletters.js` that mention it.
   - `scripts/newsletter-tests.js:1068-1077` checks that the apps-script README says there are "three" gateways.
     Update it to two in the same step.
5. Reword the sheet text left in files that stay:
   - `treasurer.js:62, 68` ("dues charge from the sheet import");
   - the Positions hint in `settings.html:105` and `settings.js:136`;
   - the header comments in `attendance.js:3` and `standards-board.js:2`;
   - the `auth.js:216, 228` comments about preview pages.

**Keep:**
- `settings/sheetPolicy` for F26;
- `RosterGateway.gs` (sign-up autofill from the Brother List) and `NewsletterGateway.gs`;
- the Excel export for the budget sheet;
- the Suggestion and Standards Google Forms;
- the bylaws and CMT links.
- The database node `imports` stays in place until phase 7 locks it.
- `meta` is **not** sheet plumbing: User Management's upgrade writes `meta/schemaVersion`. It stays as it is.

### Phase 3: phone fixes that do not wait for the restyle

These go in `portal.css` and the few page scripts that set sizes inline:
- inputs and selects at 16px under 768px;
- a 44px minimum height for buttons, `.btn-text` actions and the small action links;
- the My Tracker header overlap;
- the Standards Board total kept on screen;
- `family-tree.html` loses `user-scalable=no`.

### Phase 4: the bug fixes exec would hit

Each fix gets a test in `ops-tests.html` when it touches `ops-core.js`.

1. Attendance: re-opening a past event and saving marks active brothers who had no mark as absent
   (`attendance.js:89`). Only people who were on the original roll call keep a mark; nobody is added.
2. Treasurer:
   - Payments, waivers and plans can already be reversed (`treasurer.js:155, 203-209`). What is missing is
     **Reverse on a charge itself**, as an append-only reversal entry.
     - It is allowed only when the charge has no payments left standing. The Treasurer reverses the payments first,
       so "Collected" never changes silently.
     - Buy-out charges cannot be reversed from the Treasurer page, because a buy-out also wrote a demerit
       adjustment. The officer guide explains the two-step undo (reverse the payment; Standards adds the
       counter-adjustment).
   - Show the "Already charged" note next to Charge dues.
3. Leftover business when a new term starts (owner's decision: settle before starting):
   - Semester Setup's preview lists what is still open in the closing term: unpaid charges, pending excuses and
     pending service entries, each with a count and a link to the page that settles it. It asks the officer to
     settle them first. It does not block the start, because some balances will never be paid.
   - Unpaid balances carry over. When the new term starts, each brother who still owes gets one charge in the new
     term, labeled "<old term> balance", for the amount `OpsCore.ledgerSummary` shows on that day.
     - The old term's open charges get an append-only `carried` entry that settles them there, so the closed term
       does not show money as still owed.
     - `carried` is a new ledger entry type in `ops-core.js`, with tests: it settles a charge like a payment does,
       but it is not counted in "Collected".
     - This step is part of the dues step: officers without `finance` see it turned off (item 5).
   - Pending excuses cannot carry over; the list tells Standards to rule on them first.
4. Service:
   - Roll-overs are worked out from approved hours only.
   - A straggler from the old term can still be approved after the new term starts. The guide says that Standards
     then corrects that brother's roll-over with an adjustment.
   - Zero hours means zero, not the claimed hours.
   - Dates: a future date is refused. A date before the term's `startDate` is refused only when the term has one
     (F26 has none). This is checked where entries are made (log-service, bulk credit, approve and edit), not in
     `OpsCore.serviceSummary`, so F26 totals do not change.
5. Semester Setup: starting a term works for a settings-only officer.
   - The dues step is turned off for an officer without `finance`, with a note to ask the Treasurer. No rules
     change.
6. Rules hardening, published in phase 7:
   - adjustments become append-only (`rules:204`);
   - a `settings` holder can no longer give any position the `settings` or `admin` capability (`settings.js:126/138`),
     so only admins can.
7. Small items:
   - Marshal `createClass` no longer wipes a class with the same label;
   - `member.js` sorts terms with `OpsCore.termOrder`, not alphabetically;
   - deleting an event warns about its excuses and photos;
   - remove the unused `requireRushChair` and the unused `redirectByRole` export. The `redirectByRole` function stays,
     because `requireAuth` uses it to send pending users to the waiting page.
   - remove the active-poll banner that never shows.
   - (`lookupRoll` goes away with `tracker.js` in phase 1. The missing `?v=` on `site-stats.js`, `awards.js` and
     `rush-config.js` is on the public site, outside this change; it is noted for later.)
8. Docs errors:
   - "exactly two admins";
   - "the Regent and Vice Regent never see excuse reasons" (they are admins, so they do);
   - the legend that leaves out `tree`.


### Phase 5: the Collegiate heritage look

Tokens:
- Brand colors:
  - maroon #8B0000, darker maroon #6B0000;
  - gold #FFCC33, used only on maroon;
  - old gold #B8892B for rules on cream.
- Surfaces:
  - page background cream #F7F2E8, cards paper #FFFDF8;
  - parchment #EFE7D6 for stat tiles;
  - lines #E2D8C5.
- Text: ink #1F1715 (headings), body text #3A302B, muted #6E625A.
- Status pairs (text on tint): good, warning, bad, info and waived.

Type: Libre Baskerville for headings and Source Sans 3 for the body, with tabular numbers. Both come from the Google
Fonts link, replacing Poppins.

Shared pieces, all in `portal.css`:
- the maroon header band with a 2px gold line;
- a single "Menu" button on phones;
- cards with a 1px border (no heavy shadows);
- a double old-gold rule under page titles;
- the dotted-leader "ledger row". The value never wraps (`white-space: nowrap; flex-shrink: 0`) and the dotted
  leader gives up the space instead, so "10 of 12" stays on one line down to a 320px phone;
- stat tiles: 2 per row on a phone, 4 on a laptop;
- status chips;
- a `.stack-table` pattern that turns a table into labeled rows under 768px.

Four pages follow their approved Superdesign drafts, laid out phone first. On a laptop they use two columns where the
draft's sections allow it.
- My Tracker: Ledger, draft `788dd3e5`.
- Home, Standards Board and Treasurer: the flow pages drawn from the Ledger draft.
- Home keeps two things from today where the draft differs:
  - The chapter's Google Calendar embed stays, restyled as a heritage card, in place of the draft's "upcoming
    events" list. The site's own events are only demerit events, so a list built from them would leave out socials.
  - The officer tools card lists the existing officer pages the signed-in officer can open (the same set as the
    Chapter Ops menu), not a fixed list.
- Every checkbox, segmented filter and small text link gets a 44px tap area (the drafts draw some at 20-33px).

Every other portal page gets the look through the shared CSS and the shared header, and is checked at 375px and
1366px.

**Voting pages and the new look (owner's decision: yes):** the voting pages load the same `portal.css`.
- They pick up the new colors and fonts through it. In each of the 5 voting pages, only the Google Fonts link line
  changes (Poppins to Libre Baskerville + Source Sans 3), plus the usual `?v=`; no code or behavior changes.
- The projector slides keep their own styles, and they are checked on a laptop and a projector-sized window before
  merging.

### Phase 6: docs

- `CLAUDE.md` and `AGENTS.md`: replace the "Fall 2026: the Tracker sheet is the record" rules with "the site is the
  record; no sheet sync, no switch, no Form fallback". Also remove or reword:
  - "The sheet copy" bullet;
  - the sync test steps in "Every change";
  - the `?v=` note about `ops-mode.js` and `sheet-sync-core.js`;
  - `sync-tests.html` in the fixtures list;
  - "the switch from the sheet to the site" in the semester-checklist line;
  - the matching `AGENTS.md` lines (7-9).
- `portal/README.md` and `portal/apps-script/README.md`: remove the Gateway and sheet sections. The root `README.md`
  has none.
- `ops-schema.md`:
  - remove the "Source of truth" section, the mode helpers and the imports flow;
  - record `sheetPolicy` as "F26 only, kept for history", and the new `terms/{term}/policy` copy saved at close;
  - record the locked nodes.
- `officer-guide.md`: one section per officer page as it now works, including Reverse.
- `semester-checklist.md`: drop the switch section, keep the start and end of semester, elections, and admin
  succession.
- `exec-handover.md` (new). For the 2027 exec:
  - every feature by role;
  - the yearly calendar;
  - what only an admin can do;
  - how to get help;
  - the known gaps (Treasurer and Standards Board work on the current term only; settle the old term before starting
    a new one);
  - the owner-only steps (Firebase Owner, rules publish, Apps Script deployments).

### Phase 7: after deploy

1. Check the live site with `?cb=` as an admin and as a non-officer brother.
2. With the owner's yes, publish the rules:
   - lock `settings/mode` and `settings/sheetAliases` with `.write: false`. Removing their rules would hand them to
     the `$group` rule, which lets any `settings` holder write them;
   - lock `sheetPolicy` (`.write: false`);
   - remove the ledger whole-term clear at `rules:238`;
   - lock `imports`;
   - adjustments become append-only;
   - the capability guard.
   Then compare the live rules with the repo file.
3. In the owner's Chrome, with the owner watching:
   - close the excuse and service Google Forms;
   - archive the Gateway deployment;
   - remove the Tracker's "Rebuild Template" menu;
   - make the Tracker sheet view-only.
4. Retire the `theta-tau-tracker-sync` skill (owner).

## Testing

- `ops-tests.html`: every line OK, with new tests for every `ops-core.js` change. The other node suites keep passing.
- A layout check run at 375px and 1366px across all portal pages, which reports:
  - sideways overflow;
  - inputs under 16px;
  - tap targets under 44px.
- Click-through as an admin of: roll call, excuse ruling, adjustment, charge/pay/plan/waive/reverse, service
  approval, a pledge class, Chapter Settings save, and Semester Setup's preview.
  - The Firebase emulator is not available on this Mac (no Java), so write paths run on the live database.
  - Owner's decision: test entries go on the owner's own portal account, each reversed right after, with "test" in
    the note so the reversals read clearly in his history. Roll call and excuses use a test event that is deleted
    after its test excuse is removed. Semester Setup's Start button is never pressed: only its preview runs.
- A non-officer check of Home, My Tracker, the excuse and log-service forms, and voting with a code. This needs the
  owner or a brother to sign in, since there is no non-officer test login.

## Left to the builder

- Class names, file splits inside `portal.css`, and the exact markup of the stacked rows.
- Whether the four redesigned pages share one layout helper.
- Ordering inside each phase, as long as each step is tested before the next.
