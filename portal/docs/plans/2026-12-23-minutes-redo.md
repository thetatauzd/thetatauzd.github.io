# Minutes from the slides: build plan

**Goal:** the Scribe fills the minutes in from the chapter slides, edits one page, and publishes; brothers read what matters
first. **Spec:** `../specs/2026-12-23-minutes-and-email-design.md` (the minutes part; the daily emails come later).

## Constraints
- Plain ES5, no build step, no new database node, no rules change. `?v=` on every portal page.
- Closed chapter (oath, ritual review, decoding, nominations, voting codes) never leaves the script that reads the deck.
- Every save, conflict and device-copy rule of `minutes-edit.js` stays, with its tests.
- The page works before the regent@ script exists: paste the text of the slides instead.
- Invented slides, names and text in every test.

## Parts
1. **`js/minutes-core.js`**: `dates[]: { day, text }` (Coming up); `view(m, S)` is the one order (coming up, forms and links,
   votes, reports, chair and brother of the week); `pageHtml`, `email` (`{ subject, text, html }`) and `comingUp` come from it.
2. **`js/minutes-import.js`** (pure): `readDeck(json)` and `fromText(text)` give `{ title, day, slides, leftOut }` without closed
   slides; `sort(deck, day)` gives `{ dates, links, business, sections, topics, look, leftOut }`; `addTopic`, `addQr`.
3. **`js/regent-mail.js`**: the client of the script (`readSlides`, `sendMinutes`). Blank address: not set up yet.
   **`js/minutes-qr.js`**: reads QR codes from slide pictures in the browser (jsQR from the CDN, loaded when needed).
4. **`minutes-edit`**: Fill in from the slides; headings it does not know wait with an Add button; Coming up, Forms and links,
   Votes, Reports (only the ones with text); Move to; a last look at the email before Publish. **`minutes`**: the new order.
5. **`apps-script/RegentGateway.gs`**: `ping`, `readSlides`, `sendMinutes` (test, or everyone who has not had this version).
   `scripts/regent-script.js` prints the whole script in one piece to paste (gateway, ops-core, minutes-core, minutes-import).
6. Docs, `?v=77`, tests, layout check at 375 and 1366, independent review, pull request.

## What is most likely to bite
- A deck whose closed part has harmless headings ("Key", "Example"): the whole part goes, not single words.
- Fill in pressed twice, or over text that was typed: it asks, and never mixes.
- Publish went through but the email did not: it says so, and pressing again only reaches who has not had it.
- A second press, two officers, or a correction: nobody gets the same version twice.
- Another person's draft or a lost answer: as before, nothing typed is lost.
