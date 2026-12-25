# Easier minutes, and email from regent@: design

2026-12-23. The owner finds the first minutes page too much work: minutes are a summary of the chapter slides and should
fill themselves in, then be edited. He also wants the portal to email brothers from regent@, demerit updates included.
Approved 2026-12-23. The minutes part is built (see the end); the regent@ script runs since 2026-12-23.
The weekly emails are built and **not live**: they wait for the full Workspace (see the end). This design replaces the Write minutes page of `2026-12-22-minutes-design.md`; who may read stays the same.

## The owner's answers (2026-12-23)

| Question | Answer |
|---|---|
| How the slides get in | The site pulls the text from the Google Slides link; the Scribe trims it. No AI service, no recording |
| Layout | Important first: dates, forms and links, votes, then short reports by chair |
| When minutes are published | The full minutes go to brothers by email. This replaces the Mailchimp email |
| Emails about a brother's own record | Demerits, excuse decisions, service and PD hours, dues and payments |
| Reminders | Semester update not sent; dues due soon or late; officers with entries waiting |
| Demerit emails | Once a week, with what, why and the new total. Never the excuse reason |

## What was checked first

- This fall's emails are the slides pasted by hand. The form links are lost because the slides show them as QR codes.
- jsQR read the address from 3 of 3 QR slides tried, from the slide picture, in about 60 ms each.
- regent@ can read a deck that is shared with it. Sharing the folder of chapter slides with regent@ is enough for all of them.
- The slides also cover closed chapter, so the script has to leave that out, and the minutes do not link to the slides.

## Approaches

1. **One Apps Script owned by regent@ (picked).** It reads slides for the Scribe, sends the minutes, and once a day reads
   the database and emails what changed. Free, no server, and it sees a change no matter which page made it.
2. Each portal page sends its own email when an officer saves. Instant, but a closed tab loses the email, every page has
   to change, and a mistake goes out before it can be fixed.
3. Keep Mailchimp and paste. No work to build, and none of the asks are met.

## Write minutes

1. The page opens on the latest chapter without minutes, with date and count present from roll call.
2. **Paste the slides link, press Fill in.** The script returns the text by heading. The page sorts it: lines with a date
   to Coming up, addresses and QR codes to Forms and links, the New business slides to Votes, the rest under each chair.
3. The Scribe edits one page that looks like the finished minutes. Every line can be changed, moved to another part or removed.
4. **Publish** shows the email once more, then posts the minutes and sends them. A correction does not email again unless ticked.

- Only headings on a known list are filled in. Any other heading is listed unticked. The script drops the oath, ritual review,
  decoding, nominations and voting codes itself, so that text never reaches the page or the database.
- Drafts, corrections, the private-data warnings and the rules on who reads stay. Pledges get no minutes email.
- Pasting by hand still works when a deck cannot be read.

## Emails

| Email | When | To |
|---|---|---|
| Minutes | On Publish | Active, Co-op and Abroad |
| Demerits: what, why, new total | Wednesday evening, only when something changed since the last one | That brother |
| Excuse decision, hours approved or denied, dues charged, payment recorded, late fee | The same evening, as one email | That brother |
| Dues | 7 days before the due date, and the day after it is late | Who still owes |
| Semester update | 2 days after the window opens, then weekly, and the day before it closes | Who has not sent |
| Entries waiting | Friday evening | The officers whose queue has some |

Wednesday leaves three days to fix a Sunday roll call. The days are settings.

- To the address he signs in with. Replies go to regent@.
- Totals come from the same `ops-core.js`, so an email never disagrees with Stats.
- The script remembers what it told each person. The first run only takes a starting point, so nobody is emailed about old entries.
- **Test mode first**: every email goes to one test address until the owner turns it on. Each kind has its own on and off switch.
- A run that would send far more than usual stops and tells regent@ instead.
- About 90 people; the account allows about 1,500 emails a day.

## Access

- The script checks the sign-in and the `attendance` capability before it reads slides or sends minutes.
- The daily run needs regent@ to have **read-only** access to the database (Google Cloud role Firebase Realtime Database Viewer).
  It never writes there. To prove first, before anything else is built on it.
- No new database node is needed for the minutes. The switches go in `settings/`.

## Owner steps

1. Approve this design. 2. Give regent@ the read-only role. 3. Create the script as regent@ and allow its permissions.
4. Say yes to the daily run, then to turning test mode off.

## Order

Minutes first (the first spring chapter needs them), then excuse, hours and dues emails, then demerits, then reminders.

## As built: the minutes part (2026-12-23)

- The page does not open on the latest chapter by itself: a visit would start a draft. It offers one button, "Write up
  Chapter 2, Jan 24", which does the same in one press.
- Until the regent@ script is set up, the slides go in by pasting their text (Google Slides: File, Download, Plain text), and the
  minutes go out with Copy for email, now with layout and links.
- Slides that name who has not done something ("wall of shame") are left out like closed chapter: minutes give counts, not names.
- The minutes need no read-only role for regent@: the script reads with the officer's own sign-in. Only the daily emails need it.

## As built: the weekly emails (2026-12-24, not live)

The owner: build them, but not live until the chapter has the full Workspace. So the script that runs today does not have them
(`node scripts/regent-script.js`, without `--weekly`), nothing starts them, and nothing in the portal sets `settings/weeklyEmails`, which means off.

- `portal/js/mail-core.js` decides who hears what; `portal/apps-script/RegentWeekly.gs` reads, sends and remembers.
- Everything that changed on a brother's own record comes in one email on Wednesday: excuse decisions, hours, dues and payments too, not
  the same evening as in the table above. The reminders come on their own days, in the same email if it is the same day.
- Test mode sends to regent@ itself, at most 10 a run. More than 250 emails in one run is what counts as far more than usual.
- 200 emails a day stay free for the minutes. Since 2026-12-25 the script sends through Gmail itself, 400 a day at most, instead of MailApp,
  which may send only 100 a day from a new Workspace. So the limit does not hold the weekly emails back any more.
- Not proven yet: that regent@ can read the database with the read-only role. `weeklyPreview` shows it, before anything is sent.
- The days are in `mail-core.js` (`DAYS`), not in the settings.
- Steps to switch it on and to stop it: `portal/apps-script/README.md`, "Weekly emails".
