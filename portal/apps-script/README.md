# Apps Script gateways

There are **three**, each with its own deployment and `/exec` URL. The first two are each bound to a spreadsheet:

| File | Lives in | Serves |
|---|---|---|
| [`RosterGateway.gs`](RosterGateway.gs) | **Brother list** (the chapter roll) | Roll number ↔ name, for sign-up autofill; the Brother List sync on the portal's Brother updates screen (exec only) |
| [`NewsletterGateway.gs`](NewsletterGateway.gs) | **Newsletter Subscribers** (owned by regent@thetatauzd.org) | The newsletter email list: public `subscribe` and `unsubscribe`, and the admin-only `notify` and `status` behind **Email subscribers** |
| [`RegentGateway.gs`](RegentGateway.gs) | A script project of its own in regent@'s Drive | **Write minutes**: reads the chapter slides (closed parts left out) and emails published minutes to brothers. **Email the chapter**: sends an email exec wrote to one group. **Semester Setup**: reads the public chapter calendar. **Resume bank**: keeps the members' resumes ([`RegentResumes.gs`](RegentResumes.gs), part of the same script). See [Regent gateway](#regent-gateway) |

Another file, [`RegentWeekly.gs`](RegentWeekly.gs), is **built and not live**: the weekly emails, which would run in the same
script as the Regent gateway. See [Weekly emails](#weekly-emails-built-not-switched-on).

They verify callers differently, and the reason matters:

- The **Roster** gateway's sign-up `lookup` can't check a portal account, because
  someone signing up has no portal account yet, which is the entire point of it. So
  it verifies the Firebase token directly with Google instead. A valid Google sign-in
  is required; a portal account is not. `lookup` never returns Phone or Email, and
  there is no "list everyone" action: every lookup is one exact match, and each Google
  account may ask only so often (see [What it returns](#what-it-returns)), so asking for
  one number after another does not pull the roll down. Its Brother List sync (`rowsFor`, `updateRows`)
  also checks the caller's portal account in the Realtime Database: admins and
  officers with Member records (exec) only. See
  [Brother List sync](#brother-list-sync-rowsfor-and-updaterows) below.
- The **Newsletter** gateway's `subscribe` is open to anyone (it can only add an
address), and `unsubscribe` needs the secret token from that person's email. Its
`notify` and `status` check that the caller is an admin in the Realtime Database. See
[Newsletter sign-up gateway](#newsletter-sign-up-gateway) below.

All belong to **regent@thetatauzd.org**, the Regent account in the chapter's Google Workspace. It passes from
Regent to Regent, so the scripts never stop because a brother graduates. Apps Script runs, and sends mail, as the
account that owns the project. Before December 2026 both belonged to the old chapter Gmail (thetatauusc@gmail.com).

## Moving to the Workspace (owner, December 2026; done 2026-12-21)

Done on 2026-12-21: RosterGateway version 2 and NewsletterGateway version 4 are deployed as regent@thetatauzd.org from
the Brother List and Newsletter Subscribers sheets in the chapter shared drive, and the site points at them. The steps
below stay for reference.

A new deployment makes a new `/exec` URL, so each script is deployed once in the Workspace and the site is pointed
at the new URL. Do it in a private window signed in only as regent@thetatauzd.org, so nothing is made under the
wrong account.

1. **Brother List.** Open the Brother List in the Workspace Drive. Its roll tab must still be named `BrotherList`,
   with the columns under [Expected columns](#expected-columns). **Extensions → Apps Script**, select everything in
   `Code.gs`, paste in [`RosterGateway.gs`](RosterGateway.gs) and press **Save**. Then **Deploy → New deployment →**
   gear → **Web app**, Execute as **Me**, Who has access **Anyone**, **Deploy**, and allow the permissions it asks
   for. Open the `/exec` URL with `?action=ping`: it must show `"version":3` and `"missing":[]`.
2. **Newsletter.** Share the old Newsletter Subscribers sheet with regent@thetatauzd.org, then, as regent@, open it
   and **File → Make a copy** into the Workspace Drive. The copy keeps every subscriber, their unsubscribe codes and
   the Sends tab, so links in emails already sent keep working and nobody gets an issue twice. In the copy:
   **Extensions → Apps Script**, paste in [`NewsletterGateway.gs`](NewsletterGateway.gs) over `Code.gs`, **Save**, run
   **setup** once and allow the permissions, then deploy it the same way. `?action=ping` must show
   `{"ok":true,"version":4}`.
3. If the deploy screen does not offer **Anyone**, a Workspace setting is blocking it: in the Admin console, the
   Drive and Docs sharing settings must let users share outside the organization. Sign-up
   autofill and the public sign-up form need **Anyone**: the scripts check every caller themselves.
4. Send both `/exec` URLs to whoever ships the site change: they go into `portal/js/roster.js`
   (`ROSTER_GATEWAY_URL`) and `js/newsletter-config.js` (`NEWSLETTER_GATEWAY_URL`), with the `?v=` bump, and the
   public sign-up page's contacts tip (`js/newsletter-signup.js`) then names regent@thetatauzd.org.
5. After the site change is live: sign up on the portal's sign-up page in a private window far enough to see the
   autofill work (then close it), and press **Send me a test** on the portal's Newsletters page.
6. Then, signed in as thetatauusc@gmail.com, archive the old deployments of both scripts (Deploy → Manage
   deployments → Archive) and stop sharing the old Brother List and Subscribers sheet with anyone who no longer needs
   them. Keep the old sheets themselves until the end of Spring 2027.

---

# Chapter roll gateway: setup

Bound to the **brother list** spreadsheet. The file is [`RosterGateway.gs`](RosterGateway.gs). It answers two
parts of the portal:

- **Sign-up autofill** (`lookup`): someone registering types a roll number or a name and the other fills itself in.
- **The Brother List sync** (`rowsFor`, `updateRows`, version 2): the Brother List tab of the Brother updates
  screen shows what differs between each brother's update and his Brother List row, and writes the changes the
  officer ticks. See [Brother List sync](#brother-list-sync-rowsfor-and-updaterows).

1. Open the **brother list** spreadsheet → **Extensions → Apps Script**.
2. Paste in [`RosterGateway.gs`](RosterGateway.gs).
3. **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
4. Authorize when prompted.
5. Copy the `/exec` URL. It lives in `portal/js/roster.js` as `ROSTER_GATEWAY_URL` (near the top). After changing it, bump
   the `?v=` number on every page that loads `roster.js` (see CLAUDE.md → Every change).
6. Set `FIREBASE_API_KEY` at the top of the script to the project's web key (the same key as
   `portal/js/firebase-config.js`; the key restriction is in `portal/README.md` → Firebase Setup, step 8).
   `FIREBASE_DB_URL` is the `databaseURL` from the same file.

## Who owns it

The roster Apps Script project is owned by regent@thetatauzd.org, the Workspace Regent account that owns the
Newsletter gateway below too. Apps Script runs as its owner and stops if that account is deleted, so it must never
belong to a graduating brother's own account. The Brother List spreadsheet lives in the chapter shared drive, and that account must be able to edit
it (**Contributor** or above on the drive, or **Editor** on the file): version 2 writes cells (the Brother List sync), not only reads them. If a protected range covers the six
columns it writes (Major, Minor(s), Graduation, Phone, School Email, Personal Email), it must allow that account too,
or nothing is written. The script may not notice: on 2026-12-27 the whole BrotherList tab was locked for regent@, every cell came back `updated` and
the Sheet had not changed. So the page reads the rows again after each send and records only what the Brother List really shows. Redeploying is an owner step: sign in as that account.

## Redeploy after a change

1. Before pasting a changed file, run `node scripts/roster-gateway-tests.js`. Every line must say OK.
2. Signed in as regent@thetatauzd.org, open the Brother List → **Extensions → Apps Script**. Select everything in
   `Code.gs`, paste in [`RosterGateway.gs`](RosterGateway.gs) and press **Save**.
3. Deploy → Manage deployments → pencil (**Edit**) → Version: **New version** → **Deploy**. That keeps the `/exec`
   URL. Never press "New deployment": it makes a new URL the site does not know, sign-up autofill stops until
   `roster.js` is changed, and the old version keeps serving.
4. If Google asks for permission again, allow it. Version 3 needs no new permission: it already reads the
   spreadsheet and connects to Google and Firebase.
5. Open the `/exec` URL with `?action=ping` on the end. It must show `"version":3` and `"missing":[]` under
   `brotherList`.
6. **First-send check** (once, after the version 2 redeploy, as soon as an update window is open: the Brother List
   tab lists only brothers who sent an update for it; harmless values only, never a link to another site). Use your
   own row. The tab compares phones on their digits, with a leading US `1` dropped, so a phone that differs from the
   cell only in its format (`+1 803 555 0100` and `803-555-0100`) is never listed: the check starts from an empty cell.
   1. On your own semester update in the portal, write your phone with `+1` in front (your own digits, for example
      `+1 803 555 0100`) and press Send.
   2. In the Brother List, note what your own Phone cell holds, then clear that cell by hand.
   3. Brother updates → **Brother List** → **Check the Brother List again**. Your phone is listed (empty to
      `+1 803 555 0100`). Tick only it and press **Update Brother List (1 selected)**.
   4. The page says "Updated" for it, never "The Brother List refused it" (a validation rule or a protection that
      rejects regent@thetatauzd.org). In the Brother List, your Phone cell shows exactly what you sent: every digit (the
      leading `+` kept), text and not a number, no formula or `#ERROR!`, and no apostrophe showing.
   5. Look over the six columns: typed values only, no formula and no ARRAYFORMULA.
   6. To have the old format back, type it into your Phone cell by hand in the Brother List. Changing your update
      back would list nothing: the portal never sends a phone that differs only in format.

The ping shows the version (`ROSTER_GATEWAY_VERSION` at the top of the script, now `{"ok":true,"version":3,...}`),
so if it shows no version or an older number, the live copy is not the one in this repository yet. Raise that number
with every change. Version 2 (2026-12) added `rowsFor` and `updateRows`: with an older one live, the Brother List tab
on Brother updates says "The Brother List script needs the new version (owner step)." and writes nothing. Version 3
(2026-12) limits `lookup` and refuses it by GET, and `lookup` and `ping` no longer return what no page used (the roll
as the sheet writes it, the names of the tabs).

**Order for version 3:** either order works: the site asks the same and works with version 2 and version 3. Until the
redeploy `lookup` has no limit.

## Expected columns

The tab named **BrotherList** (`WRITE_SHEET_NAME`). Its header row is found in the first 20 rows (a title row above
it is fine) and matched by name, trimmed and in any case:

| Roll Number | Name | Major | Minor(s) | Graduation | Phone | School Email | Personal Email |
|---|---|---|---|---|---|---|---|

`PC` and `Executive Roles` are never read out or written. A column the tab lacks is named in the ping
(`brotherList.missing`), and its changes come back as `no column`; nothing is guessed.

The six columns the sync writes (Major, Minor(s), Graduation, Phone, School Email, Personal Email) must hold plain
typed values. A cell with its own formula is never written over (`formula`), but a cell filled by an ARRAYFORMULA
spilling from another cell reads as a plain value, so a write there would break the spill: never fill these columns
with a formula.

Sign-up autofill reads only `Roll Number` and `Name`. It scans every tab and uses the one with the most rows; set
`ROLL_SHEET_NAME` at the top of the script if that ever picks the wrong tab. The Brother List sync uses the
BrotherList tab only, never another one.

Roll numbers are matched on their digits, so `396`, `"396"`, `396.0` and `0396` match, and office letters such as
`415X!` are ignored (the sheet keeps its own notation). The Brother List sync reads a roll as its first number, as the
rest of the portal does (`OpsCore.rollKey`): the text `396.0` is 396 and a portal roll `501 (F23)` is 501.

## What it returns

**`lookup`** (any Google sign-in, POST only): one exact match at a time, either direction.

- Given a roll number → that brother's name
- Given a name → that brother's roll number

If two brothers share a name it reports `ambiguous` rather than guessing, so
nobody ends up with the wrong roll number stamped on their portal account. It never returns contact details.

It answers 10 times for one Google account and 400 times for everybody together in 6 hours (`LOOKUPS_PER_ACCOUNT` and
`LOOKUPS_IN_ALL` at the top of the script; the count starts again at fixed times, every 6 hours). The sign-up page asks
once each time somebody leaves the name or the roll number box, one to four times in all, so a room of 40 new people
uses up to 160, and would not go over 400 if each of them used all 10. Somebody walking through the roll gets 10
numbers. Over the limit the autofill stays silent and the two boxes are filled in by hand: nobody is kept from
signing up. A lookup also stays without an answer when the script is busy for more than 10 seconds writing to the
Brother List.

## Brother List sync (rowsFor and updateRows)

Both are POST only (a GET is refused, so the sign-in token never goes in a URL) and answer only callers whose own
portal record says `role: 'admin'` or `perms.members: true` (Member records; every exec position holds it). The
script reads that record from the Realtime Database with the caller's own token.

- **`rowsFor { idToken, rolls }`** returns, for each roll number asked (at most 200), the name and the six columns
  (Major, Minor(s), Graduation, Phone, School Email, Personal Email) as the Sheet shows them. **This is the one
  action that returns contact details, and it returns them to exec only** (admins and members holders), only for
  roll numbers that belong to portal accounts (the `directory`), never `PC` or `Executive Roles`. A roll on two or
  more rows comes back `ambiguous`, with nothing from any of them; a roll the list cannot hold (no number of 1 to 6
  digits, or over 20 characters) comes back `bad roll` for that roll alone.
- **`updateRows { idToken, rows: [{ roll, name, fields: { major: { to, from }, ... } }] }`** writes only those cells
  of the one row with that roll number, and only while that row's Name is still `name` (what the officer saw, in
  any case or spacing). Each field comes back `updated`, `same` (the cell already shows it), `changed since` (the
  cell no longer shows `from`, what the officer saw: not written), `no column`, `bad value` (empty, over 200
  characters, more than one line or a line separator, or a value that starts like a formula: not written),
  `formula` (the cell holds a formula: never written over) or `refused` (the Sheet refused the write: a data
  validation rule that rejects input, a protected range or another Sheets error; the cell is put back as it was).
  A cell that is not written never stops the others. Each row comes back `updated` (at least one cell was really
  written), `skipped`, `not found`, `ambiguous` (2 or more rows: nothing written) or `changed since` (the row now has
  another name, so the roll may have moved to another brother: nothing written). It never adds or deletes a row,
  never writes Roll Number, Name, PC or Executive Roles, and never clears a cell (an empty value is refused).
  It works under a lock and saves (flush) before letting go. Each cell is written on its own and set to plain text
  first, so a phone keeps its digits and leading zero. A value that starts like a formula is refused as `bad value`:
  its first visible character is `=`, or it starts with `+`, `-` or `@` and then either a `(` comes first after the
  signs and spaces, or the value holds anywhere a letter or any character other than digits, spaces and ASCII
  punctuation (so `+1 803 555 0199 ext 12`, `-5 apples` and a phone written with en dashes are refused too). A phone
  such as `+1 (803) 555-0199`, `-5` or a lone `-` is written as text. As a second guard, a written cell the Sheet
  still holds as a formula is written again behind an apostrophe. The portal refuses the same values when a brother
  sends them (`OpsCore.formulaLike`).
- The script's log never holds a sign-in token: `auth=` values and anything shaped like a token are hidden.

## Checking it works

Add `?action=ping` to the `/exec` URL. You should get back `"version":3`, the row count of the roll and
`"brotherList":{"tab":"BrotherList","headerRow":...,"missing":[]}`, with no names and no contact details. `ping` is
the only action that does not require a sign-in token.

---

# Newsletter sign-up gateway

The second gateway, separate from the roster one. It has its own Google Sheet and its
own Apps Script project. The file is [`NewsletterGateway.gs`](NewsletterGateway.gs).

It runs two buttons:

- **Subscribe** on the public Newsletters page (`newsletter.html`). A visitor types
  their email and it goes into the Sheet.
- **Email subscribers** on the portal's Newsletters admin page. After an admin posts
  an issue, they press it. Everyone on the list gets one email about the issue (see
  [The email](#the-email)). **Send me a test** next to it sends the same email to the
  admin alone first.

Every email has an unsubscribe link. It opens the Newsletters page, which asks the
person to press **Unsubscribe**. Nothing happens on page load, because mail
filters (USC's Microsoft 365 among them) open links in emails to scan them.
Nobody gets an email when they sign up. That way nobody can use the form to make
the chapter email a stranger.

## Who owns it

The Workspace Regent account, **regent@thetatauzd.org**, owns the Sheet and the
script. The script sends through that account's Gmail. Emails go out as "Theta
Tau Zeta Delta" from regent@thetatauzd.org, and replies go to the same address. (The
USC mailbox, sotheta@mailbox.sc.edu, is Microsoft 365, so the script cannot send
from it.)

No email address goes into Firebase or this repository. The Sheet is the list.

## Setup (once)

Do all of this signed in as regent@thetatauzd.org. If your browser is signed in to
other Google accounts too, use a private window, so nothing is made under the
wrong account.

1. Go to sheets.google.com and make a blank spreadsheet. Name it
   **Newsletter Subscribers**.
2. **Extensions → Apps Script**. Name the project "Newsletter gateway".
3. Select everything in `Code.gs` and paste in
   [`NewsletterGateway.gs`](NewsletterGateway.gs). Press **Save**. This project is
   new, so there is nothing to keep. Never paste this file into another
   Apps Script project: both define `doGet` and `doPost`.
4. Project Settings (the gear) → tick **Show "appsscript.json" manifest file in
   editor**. Paste [`newsletter-appsscript.json`](newsletter-appsscript.json) over
   everything in `appsscript.json` and save. Then pick **setup** in the function menu
   at the top of `Code.gs` and press **Run**. Google asks for
   permission. Allow it. The script needs to edit this one spreadsheet, send email
   as you, see your address, and connect to Gmail and Firebase. If Google says the app is not
   verified, press **Advanced**, then **Go to Newsletter gateway**. That is normal
   for a script you made yourself.
   The log should say `Ready. Tabs: Subscribers and Sends. Emails left today: 90 of 90.`
   `NOT COMPLETE` means `appsscript.json` was not pasted. You can delete the empty `Sheet1` tab.
5. Optional: run **sendTestEmail**. It sends one sample (sample text, the chapter
   photo) to regent@thetatauzd.org so you can see how it looks. Its unsubscribe link
   is a sample and changes nothing. Once the site is set up, **Send me a test** on
   the portal does the same for a real issue, to your own address.
6. **Deploy → New deployment**. Press the gear and pick **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**

   Press **Deploy**. "Anyone" is needed so the public page can reach it. The admin
   check inside the script is what protects sending, not this setting.
7. Copy the **Web app URL**. It ends in `/exec`.
8. Open that URL with `?action=ping` on the end. You should see
   `{"ok":true,"version":5}`. If you get a Google sign-in page or an error, the
   access is probably not set to **Anyone**.
9. Paste the URL into `js/newsletter-config.js` as `NEWSLETTER_GATEWAY_URL`. Bump
   the `?v=` wherever that file is loaded (`newsletter.html` and
   `portal/newsletters-admin.html`). Commit and push. Until then, the public page
   says "Email regent@thetatauzd.org to get on the list" and the portal button
   says the script is not deployed yet.

## Redeploy after a change

1. Run `node scripts/newsletter-tests.js`. Every line must say OK.
2. As regent@thetatauzd.org, open the existing project (script.google.com → All
   Projects → **NewsletterGateway**). Paste `NewsletterGateway.gs` over everything in
   `Code.gs` and save.
3. If `newsletter-appsscript.json` differs from `appsscript.json` there, paste that too
   and save. If you do not see that file: Project Settings (the gear) → tick
   **Show "appsscript.json" manifest file in editor**.
4. Run **setup** and allow what Google asks. The log must say `Ready`, not
   `NOT COMPLETE`.
5. **Deploy → Manage deployments** → pencil (**Edit**) → Version: **New version** →
   **Deploy**. That keeps the `/exec` URL. Do not press New deployment: it makes
   a new URL the site does not know, and the old version keeps serving.
6. Check `?action=ping`, then press **Send me a test** on the Newsletters page.

The ping shows the version (`NEWSLETTER_GATEWAY_VERSION` at the top of the script, now `{"ok":true,"version":5}`), so if it shows an older number, the live copy is not the one in this repository yet. Raise that number with every change. Version 3 (2026-11) is the branded email with a photo, the description and the button to the website, plus the `test` action. It needs no new permissions. Version 4 (2026-12) is the move to the Workspace: replies go to regent@thetatauzd.org and the contacts tip names it. It too needs no new permissions, but a project made in the Workspace asks for them once when you run **setup**. Version 5 (2026-12) sends through Gmail itself and needs steps 3 and 4.

**Order for version 3: push the site first, then redeploy.** The email's pictures (`Images/email/`) and the issue links (`newsletter#issue-<id>`) must be live before any version 3 email goes out. In between, the old script answers the new portal page with an error ("The link must start with https://", or "Unknown action" for Send me a test), so nothing is sent. After redeploying, the ping must show version 3.

## What the Sheet holds

The script makes both tabs the first time it runs. Row 1 is the header. You can
move columns or add your own. The script finds columns by their header.

**Subscribers** has one row per email:

| Column | What it is |
|---|---|
| `email` | Lowercased and trimmed |
| `name` | Optional, from the form. Never used in an email, since anyone can type any name |
| `status` | `active` or `unsubscribed`. Blank counts as active. Anything else (for example `removed` or `paused`) gets no email, and the sign-up form cannot change it back |
| `subscribedAt` | When they signed up, or signed up again |
| `unsubscribedAt` | When they unsubscribed. Blank while active. On a `removed` or `paused` row, when they used the unsubscribe link (the link does not change that status) |
| `token` | The secret in their unsubscribe link. Do not edit or share it |
| `source` | Where they signed up (`newsletter-page`) |

**Sends** has one row per email sent: `newsletterId` (the issue's id under
`newsletters/` in Firebase), `email` and `sentAt`. This is how the script knows who
already has an issue. Leave these rows alone. If the rows for an issue are deleted
and someone presses Email subscribers on it again, everyone gets it again.

## Sending an issue

1. Post the issue on the Newsletters admin page as usual. Write a description (a few
   real sentences help the email stay out of spam folders) and pick the photo.
2. Press **Send me a test**. The email goes to your own portal address only. Check how
   it looks and whether it reached your inbox. If it landed in spam, mark it **Not
   spam** and add regent@thetatauzd.org to your contacts.
3. Press **Email subscribers** on that issue.
4. The script emails each active subscriber who does not have that issue yet. Each
   person gets their own email, so nobody sees the list.
5. If it says some are still to go, press it again. If it says the newsletter's limit
   is used up, wait until 25 hours after the last ones went out. It picks up where it
   stopped. Nobody gets the same issue twice.
6. If it says Gmail turned down some addresses, find those rows: sign in as
   regent@thetatauzd.org, open the script (Extensions → Apps Script from the Sheet),
   then **Executions** on the left. The latest `doPost` run's log names each refused
   row by number. Fix a typo in the `email` cell, or set the row's `status` to
   `removed` if the address is junk. If it says Gmail is not taking emails right now,
   the rows are fine: try again later. If the log says `insufficient authentication
   scopes` or `Gmail API has not been used`, do steps 3 to 5 of
   [Redeploy after a change](#redeploy-after-a-change).

## The email

Built by `renderEmail` in the script, as plain text and HTML together. The subject is
the issue's title (with "Zeta Delta Newsletter: " in front when the title does not
say newsletter), from "Theta Tau Zeta Delta" <regent@thetatauzd.org>.

- the maroon header with the palmetto and "Theta Tau / Zeta Delta", as on the website;
- the issue's photo, picked on the Newsletters admin page (each row has an **Email
  photo** list; older issues get the chapter group photo);
- "Newsletter · <month year>", the title, and the issue's description (or a standard
  sentence when it has none). A blank line in the description starts a paragraph;
- a **Read the newsletter** button to the issue on the public Newsletters page
  (`/newsletter#issue-<id>`, which scrolls to that issue and outlines it);
- the footer: the coat of arms, the chapter, the website and Instagram, why they get
  it, and the unsubscribe link.

It never links to the Drive file or to Apps Script. A short email whose button goes
straight to a Google Drive file is what phishing looks like, and the first version
of this email (one sentence and a Drive button) went to spam.

The pictures are files on the website, in `Images/email/`: JPEG photos 1200 px wide
(shown at 600) and the two PNG logos, which have their background color baked in so
dark mode cannot make them vanish. Emails already sent keep pointing at them, so
**never rename or delete a file there**. To add a photo: put a 1200 px wide JPEG of
at most about 150 KB in `Images/email/`, then add its key to `EMAIL_PHOTOS` in both
`NewsletterGateway.gs` (with its size and alt text) and `portal/js/newsletters.js`
(with its label). `node scripts/newsletter-tests.js` checks the two lists and the
files agree.

## Quota

- The script sends at most **90 emails in 24 hours** (`EMAILS_PER_DAY`). Gmail lets
  regent@thetatauzd.org send 500 in 24 hours, and that is shared: the regent@ script
  (minutes, Email the chapter) takes up to 400 (`MAX_A_DAY`), and mail written by hand
  counts too. Gmail does not say how many are left, so each script counts its own (here
  in Script Properties, `nl:sentByHour`: numbers only). Keep the two together under 500.
- When Google raises the limit of the Workspace (up to 2,000 a day once it has paid
  for a while), both numbers can go up. `portal/js/newsletters.js`, the officer guide and
  the exec handover name the 90 too.
- `sendTestEmail` and **Send me a test** count too (Send me a test at most 10 a day).
- One press sends what is left of the 90 (never more than 150) and stops after 4.5 minutes, because Apps Script stops
  any run at 6 minutes. Sends go out about one a second (`SEND_PAUSE_MS`), not in
  one burst, so 100 take about 2 to 3 minutes.
- So an issue to more than 90 subscribers takes more than a day: press again 25
  hours later, and it goes on where it stopped.
- Sign-ups are capped at 10 a minute, 30 an hour and 75 a day (UTC) for the whole
  list. That keeps a bot from adding more rows in a day than it can email. If
  real sign-ups hit the cap (say, right after a post asking alumni to sign up),
  raise `SIGNUPS_PER_MINUTE`, `SIGNUPS_PER_HOUR` and `SIGNUPS_PER_DAY` at the top of
  the script and redeploy. The daily count lives in Script Properties
  (`nl:rate:day`), because the cache forgets after 6 hours.

## Adding people by hand

To add people who already get the newsletter another way, paste their addresses
into the `email` column of **Subscribers**, one per row, under the last row. Leave
the other columns blank. A blank status counts as active, and the script gives each
row an unsubscribe token before the next send. Only add people who asked for the
newsletter or expect it.

## Take someone off, export, clean up

- **Take someone off**: set their `status` to `unsubscribed`. They can sign up
  again on the page. To keep an address off for good (a bot, a bounce, someone who
  asked), set `status` to `removed`: the form then answers "That address can't be
  added from this page" and changes nothing. The unsubscribe link does not change
  a `removed` or `paused` status either; it only fills in `unsubscribedAt`. So
  before you set such a row back to `active`, look at `unsubscribedAt`: a date
  there means the person asked to leave. If they want to be forgotten
  entirely, delete their row (and their rows in Sends).
- **Export**: on the Subscribers tab, File → Download → Comma-separated values
  (.csv). Or filter `status` to `active` and copy the `email` column. Keep the copy
  private and delete it when you are done.
- **Clean up**: rows with a bad address never get mail. Delete junk rows (a bot that
  got through) or set them to `removed` before you press Email subscribers. The
  portal's confirm box says how many people signed up since the last email; a
  number far above normal means bots. If one address has two rows and either one
  says `unsubscribed`, that person gets nothing.

## Privacy

- The Sheet holds personal email addresses. Keep it private. Share it with as few
  people as possible, and never as "Anyone with the link".
- Never commit the Sheet, an export of it, or any address from it to this
  repository. The repository is public.
- The public page can only add an address, or unsubscribe one with its token. It
  cannot read the list. The admin actions return counts, never addresses.
- The script can open only this one spreadsheet (`@OnlyCurrentDoc` at the top).

## Actions

Every call is a POST with a JSON body sent as `text/plain` (no CORS preflight). GET
answers only `?action=ping`. Replies are `{ "ok": true, ... }` or
`{ "ok": false, "code": ..., "error": ... }`.

| Action | Who | Sends | Gets back |
|---|---|---|---|
| `ping` | anyone | nothing | `version: 5` |
| `subscribe` | anyone | `email`, `name` (optional), `website` (honeypot, must be empty), `source` | `status`: `subscribed`, `already`, `resubscribed` or `held` (an admin set another status; nothing written). Errors: `invalid-email`, `rate-limited`, `bot` |
| `unsubscribe` | anyone with the link | `token` | `status`: `unsubscribed` or `already`. Only active rows become `unsubscribed`; a `removed` or `paused` row keeps its status and gets `unsubscribedAt`, and with no active row the answer is `already`. Error: `unknown-token` |
| `notify` | admins | `idToken`, `newsletterId`, `title`, `description`, `date`, `photo` | `sent`, `total`, `alreadySent`, `remaining`, `quotaLeft`, `done`, `failed`, `badAddresses` |
| `test` | admins | the same as notify (`newsletterId` optional) | `to`: the admin's own portal address, the only place it goes. Errors: `no-email`, `rate-limited` (10 a day), `quota`, `send-failed` |
| `status` | admins | `idToken` | `active`, `unsubscribed`, `newSinceLastSend`, `quotaLeft`, `issues: { <newsletterId>: { sent, total } }` |

A filled honeypot gets `subscribed` and nothing is written. Any action can also
return `bad-request`, `busy` or `server-error`. The admin actions can also return
`not-signed-in` and `not-admin`. A `url` from an older portal page is ignored.

For notify: `total` is everyone active now. `alreadySent` is how many of them had
the issue before this press. `sent` is this press. `remaining` is still to go.
`done` is true when everyone active has it. `failed` counts addresses Gmail refused
this press. They stay in `remaining` and are tried again next press, and they do
not count against the press's limit, so a bad address cannot use up a press.
`badAddresses` is how many of those refusals named the address (a bad row). The
others are Gmail refusing every email (a restricted account, a Gmail outage): after
5 of those in a row with nothing sent between them (`MAX_REFUSALS_IN_A_ROW`), the
press stops. Bad rows never stop a press, however many there are in a row. For
status, `unsubscribed` counts everyone who gets no email, and `newSinceLastSend`
counts active subscribers who signed up after the last press that sent something
read the list. That time is the Script Property `nl:lastPlanAt`, saved by notify,
so people who signed up while a press was sending count as new. Without it (before
the first send under version 2), it counts from the newest row in Sends, and
before any send it counts everyone with a sign-up date.

Admins are checked by reading the caller's own record: the script reads
`users/{uid}.json?auth=<idToken>` from the Realtime Database, and `role` must be
`admin`.

## Limits worth knowing

- There is no confirmation email. Anyone can type anyone's address, including an
  address that unsubscribed. That person gets nothing until the next issue, and
  every issue has the unsubscribe link. The honeypot and the caps keep most bots
  out. Look over new rows before you press Email subscribers.
- Names never start with `=`, `+`, `-` or `@` (the script drops those), so a CSV
  export opened in Excel cannot run a formula someone typed into the form.
- The answer `already` tells a visitor that an address is on the list.
- A new sender's first emails may still land in spam, or in Gmail's Promotions tab
  (still the inbox). What helps most: readers adding regent@thetatauzd.org to their
  contacts (the sign-up message asks them to), marking a stray copy **Not spam**,
  and replying. A description of a few real sentences helps too. Send yourself a
  test before every issue.
- Apps Script cannot add the `List-Unsubscribe` header, so Gmail's own unsubscribe
  button will not show. The link at the bottom of each email is the way out.

---

# Regent gateway

`RegentGateway.gs`, for **Write minutes**, **Email the chapter** and the calendar on **Semester Setup**, and `RegentResumes.gs`, for the **Resume bank**. The first three
actions are for admins and officers with the attendance capability (the Scribe and exec; `readCalendar` also with standards or pledges), the next two for admins and the members
capability (exec), the last two for every approved member. Each is checked against the database with the caller's own sign-in:

- `readSlides`: the text of a chapter deck, without closed chapter. The oath, ritual review, decoding, nominations and voting
  codes are dropped inside the script, so that text never leaves Google. It also gives the addresses of the slide pictures,
  so the page can read the QR codes.
- `readCalendar`: the public file of the chapter calendar (Google does not let a web page fetch it). Only an id is taken, never an address, and only
  titles, days, repeats and entry ids go on to the page: no descriptions, places or guests. The calendar has to be public. Used by Semester Setup and the Pledge dashboard.
- `sendMinutes`: emails published minutes to every Active, Co-op and Abroad brother, one message each. It reads the minutes
  and the addresses from the database itself, so nobody can make it send other text or write to anyone else. It keeps
  who got which version in the script's properties (account ids, no names or addresses).
- `sendMessage`: emails what an officer wrote to one group (every brother, Active, away, pledges, everyone with a position,
  exec), one message each. The page names the group; the script finds the people and their addresses itself and puts the
  sender's name under it. It keeps the newest 15 emails (subject, text, sender, account ids of who got it) in its
  properties, so a second press sends nothing twice and the rest can be sent the next day.
- `messages`: the list of those emails without their text, and how many emails regent@ may still send today.
- `saveResume`: keeps a member's PDF (5 MB at most) in the folder "Resume bank" of regent@'s Drive and answers with its link, which
  anyone can open. The next one replaces the content of the same file, so the link stays. The file is named after the account.
- `removeResume`: ends the sharing of that file, then moves it to the trash, where Google deletes it after 30 days. In that order: a
  file in the trash still opens for whoever has its link. A file that somebody put in the trash by hand is closed too.

A member saves and removes only their own resume; admins and the members capability also somebody else's.

It has no key to the database and never writes there: the page puts the link of a resume into the profile.

**What it may do in Drive**: its permission is `drive.file`, which covers only the files this script made itself. It cannot see or change
anything else in the Drive of regent@, so a mistake in it cannot reach the chapter's other files. Never give it the full Drive
permission (`auth/drive`), and never use `DriveApp` in it, which asks for that. The permission belongs to the script project: another
project cannot see the resumes this one saved. It finds a member's file by a private mark on it (the account id); its properties
hold only the id of the folder.

**It sends through Gmail itself**, not through Apps Script's own mailer (MailApp): that one may send only 100 a day from a new Workspace,
and the first test sent with it never arrived (December 2026). Gmail stops at 500 in 24 hours for a new Workspace and at 2,000 later
([limits](https://support.google.com/a/answer/166852)), and what is written by hand in regent@ and the newsletter count too. Gmail does not say how many are left, so the
script counts its own and stops at 400 in 24 hours (`MAX_A_DAY`), about four emails to the whole chapter. Over Google's limit, regent@ cannot send at all for up to a
day, by hand either: raise the number only when Google has raised the limit. It sends about one a second, because Gmail takes 60 a minute,
and answers the page after 45 seconds: the page then asks for the rest, so the whole chapter takes about two minutes.

## Setup (once, signed in as regent@thetatauzd.org)

Done on 2026-12-23: the script runs as regent@ and the site points at it. The steps stay for reference and for moving it.

About ten minutes. The script is put together from the files in this repository, so it sorts slides and writes the emails
exactly as the portal does.

1. Copy the script on the computer that has the repository:

   ```bash
   node scripts/regent-script.js --weekly | pbcopy
   ```
2. In a browser signed in **only** as regent@: [script.new](https://script.new). Name the project "Regent gateway". Select all in
   `Code.gs`, paste, save.
3. Project Settings (the gear) → tick **Show "appsscript.json" manifest file in editor**. Copy the manifest and paste it over
   everything in `appsscript.json`, then save:

   ```bash
   node scripts/regent-script.js --manifest --weekly | pbcopy
   ```
4. The manifest turns three services on: under **Services** on the left there should be the lines "Slides", "Gmail" and "Drive". If not,
   press **+** and add Google Slides API, Gmail API or Google Drive API (v3).
5. Choose the function `setup` and press **Run**. Google lists the permissions with a box in front of each: **tick every box**
   (see presentations, connect to an external service, send email, only the Drive files used with this app, and for the weekly emails
   the database and triggers) before Continue.
   If one was missed, run `setup` again and it asks again. The log should say "The script is complete.", "Runs as
   regent@thetatauzd.org" and "Resumes: can be saved.": it makes the folder "Resume bank" and uploads nothing. To check slides
   too, put the address of a deck in `CHECK_DECK` first.
6. **Deploy** → New deployment → Web app. Execute as **Me**, who has access **Anyone**. (The script checks every sign-in itself.)
7. Open the `/exec` address. It should say `{"ok":true,"version":5}`.
8. Put that address in `REGENT_GATEWAY_URL` in `portal/js/regent-mail.js`, bump `?v=` on every portal page, and ship it.
9. On Write minutes: Fill in from a real deck, then **Send me a test**.
10. On the Resume bank: upload a small test PDF and open its link in a private window, without any sign-in. Replace it with a PDF just
    under 5 MB: the link is the same and shows the new file. Remove it: the link opens nothing any more, and the file is in the trash of
    regent@'s Drive. (Google needs a minute or two before the link is dead everywhere.) Upload once more, put that file in the trash by hand, and press Remove: the link has to be dead again.
    If Google refuses the large one, the limit has to go down: `MAX_RESUME_BYTES` and the texts in `RegentResumes.gs`, and
    `MAX_BYTES` and the texts in `portal/js/resume-card.js`.

## The resumes in Drive

They are in the folder "Resume bank" in regent@'s Drive. The folder is not shared, only each file is. Do not move it or a file to the
trash by hand: the site would still show the link, which opens until Google deletes the file after 30 days and is dead after that. Use
**Remove** on the site, also when it has happened: that ends the sharing of a file in the trash too. When the account is deleted already,
do it by hand: stop sharing the file first, then delete it. A folder that is gone is made again with the next upload.

## Slides it can read

regent@ must be able to open the deck: share it (or the folder of chapter slides) with regent@thetatauzd.org as a viewer. Do not
open a deck to anyone with the link for this: then anyone with the link can read the closed parts.

## After a change

Paste the script again after any change to `RegentGateway.gs`, `RegentResumes.gs`, `RegentWeekly.gs`, `ops-core.js`, `minutes-core.js`,
`minutes-import.js`, `message-core.js` or `mail-core.js`:

1. Signed in as regent@, open the project "Regent gateway" that is already there ([script.google.com](https://script.google.com)). Never script.new: a new project
   has another address, and the site would go on with the old script. A new one cannot see the resumes either.
2. `node scripts/regent-script.js --weekly | pbcopy`, paste it over everything in `Code.gs`, save. **Always with `--weekly`**: the weekly
   emails run as a test (below), and a paste without it takes them out of the script, so their daily run fails.
3. When `node scripts/regent-script.js --manifest --weekly` prints something else than `appsscript.json` has, paste that too, save.
4. Run `setup` and allow what Google asks. The log has to say "The script is complete." and "Resumes: can be saved.", and nothing
   "NOT COMPLETE".
5. **Deploy → Manage deployments → pencil → New version**. The address stays the same; opened, it says the new version.

Until then the script keeps sorting and writing the old way. Nothing breaks, except that a page cannot use an action that is not there yet.

**Version 4 (resumes)** has been running since 2026-12-25, and step 10 of the setup was done with made-up PDFs that day: upload, replace
(5,242,870 bytes, 6.6 seconds, same link), remove, and remove after the file was put in the trash by hand.

## When something goes wrong

| Message | What it means |
|---|---|
| regent@ cannot open these slides | Share the deck with regent@thetatauzd.org as a viewer |
| The script may not read slides yet | Step 4 or the permissions of step 5 are missing |
| regent@ has no emails left today | 400 went out in 24 hours (`setup` logs what is left), or Gmail itself said that it is enough. Press **Email brothers** the next day: whoever got it is skipped |
| The chapter calendar is not public | Google Calendar, signed in as regent@: the settings of the calendar, **Make available to public** |
| Google refused to send | The log says why. "Gmail API has not been used", "is disabled" or "insufficient authentication scopes": step 3, 4 or 5 of the setup is missing |
| The regent@ script has to be updated (Email the chapter, Semester Setup) | The script in the regent@ account is older than the page: "After a change" above |
| This same email already went out | The same words went to the same group within a week. Change something in it if it is meant |
| The script may not save resumes yet | The Drive service (step 4 of the setup) or its permission (step 5) is missing. Paste the manifest again and run `setup` |
| Google did not let regent@ share the file | The Workspace does not allow links for anyone: Admin console → Apps → Google Workspace → Drive and Docs → Sharing settings. Otherwise Google had a bad moment: try again |
| The Drive of regent@ is full | Free some space, the trash counts too |
| Other resumes are being saved right now | Uploads go one at a time. Try again in a minute |
| regent@ is still sending emails, these or others | Someone else pressed Send. Wait a few minutes, then press again |

The log (Executions, in the script editor) holds counts and account ids, never addresses, sign-ins, slide text, or the name or link of a resume.
Tests: `node scripts/regent-gateway-tests.js` and `node scripts/regent-resume-tests.js` run exactly the text that step 1 copies.

---

# Weekly emails (running as a test, not on)

**No brother gets these emails.** Since 2026-12-25 the script runs them in the mode `test`: every email goes to regent@ alone. The mode `on`
waits for the owner's word. `node scripts/regent-script.js` without `--weekly` leaves them out, so never paste without it.

`RegentWeekly.gs` sends and remembers; `portal/js/mail-core.js` decides who hears what. Once a day around 6 pm it reads the database and
sends each brother at most one email:

| Kind | When | To |
|---|---|---|
| `changes` | Wednesday, only if something changed: demerits with the new total, excuse decisions, hours, dues and payments | That brother |
| `dues` | In the week before a due date, and when it is late | Who still owes |
| `update` | 2 days after the semester update opens, then weekly, and the day before it closes | Who has not sent it |
| `waiting` | Friday | The officers who review entries that wait |

- The switch is `settings/weeklyEmails` in the database: `{ "mode": "off" }`, `"test"` or `"on"`. Missing or anything else is off. A kind can be
  switched off alone: `"kinds": { "changes": false }`. There is no page for it.
- **The first run sends nothing.** It notes where everyone stands, so nobody hears about old entries. Someone new gets the same.
- `test` does everything `on` does, but every email goes to regent@, at most 10 a run, with "Test for (name)" in the subject. A run in one
  mode forgets what the other one remembered: the first run after switching to `on` is a first run again, also when it was on before. What
  changed in between is then told to nobody. To pause without losing news, use `off`.
- Of the 400 emails a day (`MAX_A_DAY` in `RegentGateway.gs`) it keeps 200 free for the minutes and other emails, and stops when it gets down to that.
- Whoever was not reached on Wednesday (limit, time, a refusal), and a Wednesday that did not run at all, is made up for the next day. So are dues and the
  semester update. Only the Friday email to the reviewers is not: it waits for the next Friday.
- **A new semester starts from nothing**: everyone hears what was carried in, and what changed between the last Wednesday run and the switch is told to
  nobody. So start the semester on a Thursday, after the Wednesday run.
- More than 250 emails in one run is a mistake: none goes out, and regent@ gets one email about it.
- It never writes to the database. What it told whom is in the script properties, by account id. The log holds counts and account ids.

## Switching it on (only when the owner says go)

1. **Sending limit.** As regent@, run `setup` in the script editor: it logs "Emails left today". It has to be more than 200 and the number of
   brothers together. On a day without other emails it is 400.
2. **Read access.** Done: regent@ is an Owner of the Firebase project since 2026-12-25, and that includes reading the database. If it is no Owner any
   more, the role **Firebase Realtime Database Viewer** is enough (Google Cloud console, project `thetatauzd-2ab25`, **IAM → Grant access**). The database rules
   do not apply to either: whoever has the sign-in of regent@ can read the whole database, excuse reasons and votes included.
3. **The script.** In the "Regent gateway" project, copy this, paste it over everything in `Code.gs`, and save:

   ```bash
   node scripts/regent-script.js --weekly | pbcopy
   ```
   Then copy the manifest, paste it over everything in `appsscript.json`, and save:

   ```bash
   node scripts/regent-script.js --manifest --weekly | pbcopy
   ```
4. Run `setup` and allow the two new permissions (the database, and triggers). The first one is not limited to reading; what regent@ may
   really do there is decided by the role of step 2.
5. Run `weeklyPreview`. It sends and stores nothing. The log has to say "The database can be read" and "Mode: off".
6. **Deploy → Manage deployments → pencil → New version**, so Write minutes runs the same code. Send yourself a test of the minutes.
7. In the Firebase console, Realtime Database → Data, add `settings/weeklyEmails/mode` with the value `"test"`.
8. Run `weeklyInstall`. Under Triggers there is now exactly one line, `weeklyRun`, once a day. Running it again changes nothing.
9. **Look at the tests** in the inbox of regent@ for two Wednesdays. Compare a few totals with Stats.
10. Set the mode to `"on"`. That evening is a first run: no emails. The first ones follow from the next day on, changes on Wednesday.

From then on paste with `--weekly` after every change, also to `mail-core.js` or `RegentWeekly.gs`. Without it the trigger fails every day.

## Stopping it at once

Set `settings/weeklyEmails/mode` to `"off"`: no later run sends anything. A run that is going out this minute does not look again: end it in the
script editor under **Executions**. `weeklyRemove`, run as regent@, takes the trigger away. It keeps its memory while it is off: switched on again,
the first evening tells everyone what changed in between.

## When something goes wrong

| In the log | What it means |
|---|---|
| regent@ may not read the database | The role of step 2 or a permission of step 4 is missing |
| nothing sent. regent@ has ... emails left today | Too many other emails went out in the last 24 hours. The next run makes up for it, except a Friday email to the reviewers |
| other emails are going out right now | The minutes were being sent. The next run makes up for it, except a Friday email to the reviewers |
| Sign in as regent@ first | Somebody else ran it. It would send as him, and he cannot see or remove the trigger of regent@ |
| ... in one run cannot be right | More than 250. Look at what changed in the portal |

A run that stops with an error shows as failed under Executions, and Google emails regent@ about it.
Tests: `node scripts/weekly-email-tests.js` runs exactly the text that step 3 copies, `node scripts/mail-core-tests.js` what the emails say.
