# Voting pages in the heritage look. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five voting pages (voting, standards, regent, history, chapter-results) look like the rest of the portal
in the Collegiate heritage look, read well on phones and on a projector, and vote exactly as they do today.

**Architecture:** Move each page's inline `<style>` rules into page-scoped blocks of `portal/css/portal.css`, restyle
them to the design tokens, and change markup and JS template strings only where the look needs it. No vote logic, no
database path, no Firebase call, no timing changes.

**Tech Stack:** Static GitHub Pages, plain ES5, Firebase Realtime Database; node test suites
`scripts/election-tests.js` and `scripts/secret-ballot-tests.js`.

**Spec:** the owner's request (2026-12-15): "Look at and redesign voting pages with guidelines". Guidelines:
`.superdesign/design-system.md` and the approved drafts in `.superdesign/drafts/` (the look every other page now has).
Code map: `.superdesign/recon/voting.md` (fences, risks, checks).

## Global Constraints
- The owner lifted the voting freeze for this restyle only: vote logic, ballots, secrecy, quorum math, session flow,
  database paths and writes do not change. `scripts/election-tests.js` and `scripts/secret-ballot-tests.js` pass after
  every task, unchanged.
- Every id and class the voting scripts read or toggle stays; `.hidden` is never redefined; `header` and `main` stay
  direct children of `body`; the End-session overlay stays above the header.
- Phone first for `voting.html` (brothers vote on phones): 44px taps, 16px inputs, the access-code box never cropped,
  the sticky submit still sticks. Projector first for `regent.html` and `chapter-results.html`: readable at 1280x720,
  1024x768 and 1920x1080, high contrast, large type, white on maroon or ink on paper (never gold text on a light
  surface).
- Design tokens and shared classes from `portal.css` (`.page-title`, `.title-rule`, `.chip--*`, `.stat-tiles`, `.btn`
  variants, `.banner`, `.stack-list`). No em dashes. Plain commits. Bump `?v=` once in the last task.
- Never start, join, vote in, end or delete a real session while checking; use in-memory fake data or stubs.

## Review Focus
1. A brother on a phone mid-vote: the code box, candidate list, lock-in, Change vote and sticky submit all still work.
2. The projector views stay readable across the room (contrast, size) and never scroll at 1280x720.
3. The admin console: every control (start, close, end, kick, reveal, timer) still wired to the same ids.
4. A secret ballot never shows who voted for whom (no new data on any screen).
5. Old cached pages after deploy: the cache number bump.

### Task V0: Move voting inline styles into portal.css (no visual change)
- [ ] Move each voting page's inline `<style>` block into a page-scoped section of `portal.css` (scope by a body or
  main class added to that page), keeping every rule's effect identical; screenshots before and after at 375 and 1366
  match. Tests pass. Commit: `Voting pages: styles live in portal.css`.

### Task V1: The vote screen (voting.html)
- [ ] Heritage look per the design system: page title with term, join card with the access-code box, candidate list as
  cards with clear selected state, lock-in and Change vote, waiting screen ("Up next" in ink, not gold), results-hidden
  messages; phone first. Commit: `Vote screen in the heritage look`.

### Task V2: The admin console (standards.html)
- [ ] Session control as heritage cards: primary maroon, secondary outlined, danger red outlined (no gold buttons);
  counts and quorum as stat tiles; candidate and voter lists as stack lists; the End-session overlay unchanged in
  behavior. Commit: `Session console in the heritage look`.

### Task V3: Projector views (regent.html, chapter-results.html)
- [ ] Regent board: maroon field, white large type, gold only as thin rules; counter and "Still need to vote" readable
  at 1920x1080 and 1280x720; Chapter results as a paper sheet with aligned columns and no dangling separators.
  Commit: `Projector views in the heritage look`.

### Task V4: Session history (history.html)
- [ ] Session cards with heritage buttons in one row (Edit, Show chapter, Export, Delete), filters and dates in the
  shared style. Commit: `Session history in the heritage look`.

### Task V5: Full check
- [ ] All node suites; ids-check; screenshots of all five pages at 375, 1366 and the projector sizes with in-memory fake
  sessions; bump `?v=`. Commit: `Voting pages: cache number`.
