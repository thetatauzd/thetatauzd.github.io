# Brother Portal: officer guide

Everything runs at **thetatauzd.org/portal**. Sign in with your Google account. Your position decides which pages
appear under **Chapter Ops** in the header (on a phone: **Menu** → Chapter Ops). If a page you need is missing, ask the
Technology Chair to check your position on User Management. New to the exec? Read `exec-handover.md` first.

The site is the record. Every number it uses (demerits per event, thresholds, dues, late fees, service requirement)
comes from **Chapter Settings**, so the site always follows the bylaws as they are written there. Each closed term
keeps the numbers it was run with, and brothers see their own past terms on My Tracker.

Every exec position (Regent, Vice-Regent, Treasurer, Scribe, Corresponding Secretary, Marshal, Standards Chair)
holds every capability, so every exec officer can open every Chapter Ops page and read excuse reasons and photos.
Other officers see only who is excused.

This guide is public on GitHub. Never write a brother's name next to demerits, standing, money or notes here.

---

## Scribe: Attendance

**Every chapter or event**
1. Open **Attendance** and tap tonight's event. (Events are scheduled at the start of the semester on Semester Setup.
   If it's missing, add it under **Add an event**. **Edit or remove this event** changes or deletes one.)
2. Tap **Everyone present**, then tap **Absent** next to each empty seat.
3. Press **Save attendance**. The confirm box lists everyone marked absent: read it out loud before you press OK.

**The letters next to names**
- **E**: Standards approved an excuse. If they aren't there, still mark them **Absent**. They are charged the
  excused rate, not the unexcused one.
- **L**: approved to arrive late or leave early. Mark them **Present**.
- **?**: Standards hasn't ruled yet. Mark what you see.

**Lock In**: create the event with the **Lock In** type and take roll like any other. Everyone marked present gets 2
demerits taken off, and missing it costs nothing. Brothers marked late or leaving early count as present. Never also
enter an adjustment for it: that would credit it twice. A lock-in held before the new term is started counts in the
old term. The September 2026 lock-in was credited by hand from the old sheet; leave its event type as Other (changing
it to Lock In would credit it twice).

**If something goes wrong**
- Your phone reloaded or locked: open the event again and say **OK** to "Restore it?". Your taps are kept on the phone
  until you save.
- Wrong mark after saving: open the event, fix it, save again. The latest save wins. Re-opening a recorded event shows
  exactly the people on that night's roll; brothers who became active later are not added as absent.
- Removing an event also removes its attendance (demerits from it disappear). If excuses were filed for it, the
  confirm says so; the excuses and their photos stay on file.
- Never take roll for the same event on two phones at once.

---

## Standards Chair: Demerits

The page is called **Demerits** in the menu. ("Standards Board" still means the chapter body.)

**Every week**
1. **Excuse requests** → *To decide* → *By event*.
2. Each card shows what is at stake, whether it came in on time (24 h), how many free absences they have left and
   how many requests they've sent. Open the photos if any.
3. Tick routine requests and press **Approve** (or **Deny**) in the bar at the bottom, or approve and deny one at a time. Add a note when you deny.
4. Sickness: the "no doctor's note" pill means the bylaws want a note.
5. "Unlisted event": pick the real event in **Link to an event…** before approving, or the approval can't count.

**Adjustments**: always give a reason. Credits are negative (sober monitoring), hearing demerits positive. Do not enter
Lock In attendance: it is credited automatically from the roll call.

**Standing override**: set good, warning or bad with a reason when the chapter decides it. It beats the computed standing.

**Roll-over from last term**: edit a brother's roll-over number when last term's count was wrong. The edit is logged.
This is also where you correct a late service entry approved after the new term started.

**Download term backup (JSON)** at the end of each term, to the exec-only Drive folder (it holds every excuse reason and
photo, and every brother's demerits and balances), never a folder brothers can open.

**Before the semester starts**: rule on every pending excuse. Excuses cannot carry over, and this page shows the current
term only.

**Undo**
- A ruling: *Decided* tab → **Change to approved/denied**.
- An adjustment: add the opposite adjustment, reason "correction of <date> entry". Entries are never deleted.
- A buy-out (your half): add the counter-adjustment (+N, reason "buy-out reversed"). The Treasurer does the other two
  steps (see Treasurer).

Every exec officer can read excuse reasons; other officers who open this page see the dashboard read-only.

---

## Treasurer: Treasurer

The page shows the **current term only**: settle the old term before Semester Setup starts a new one.

**When the national invoice comes (Oct 15 / Mar 1)**
1. Set the due date (the bylaws make dues late one day after).
2. Press **Charge dues to all active** once. Under the buttons, "Already charged this term: X of Y brothers who pay
   dues" tells you where you are. Anyone who already has a dues charge is skipped, including anyone whose dues
   were reversed: charge them a fee if they owe. Press **Charge PNM dues** separately.

**Fees** (BEWE $135, pinning $30, initiation $90…): *Charge a fee or event*, name it, amount, due date, tick people,
**Charge selected**.

**Payments**: open the person, type the amount, pick the method, **Record payment**. A blank box records the full
amount owed; 0, a negative number or text is refused; amounts are whole cents.

**Late fees** are added automatically by the bylaws ladder ($5, $5, then $10 a week). Never add one by hand.
A charge marked **Late fee owed** means the dues are paid and only the fee is left. It costs no demerits.
**Waive** waives everything still owed on that charge, fee included.

**Payment plan**: enter the final due date (YYYY-MM-DD). Late fees pause and payment demerits stop until then. A plan
does not carry into the next term.

**Mistakes**
- Wrong payment, waiver or plan: press **reverse** on that history entry. Every reverse needs a reason.
- A charge entered by mistake: **reverse charge** on the charge line. It shows only while nothing is paid or carried
  on it: reverse its payments first. Buy-outs and carried balances ("{term} balance") cannot be reversed here: waive a
  wrong balance charge, with a reason.
- **Overpaid** chip: "Overpaid $X. Refund it, or reverse the payment and record it again on what they owe." A credit
  is never carried to the next term.
- The ledger is never edited.

**Buy-outs**: only after Standards confirms bad standing. **Record buy-out paid** charges and pays the fine and resets
the demerits. To undo one, three steps: (1) reverse the buy-out payment; (2) **Waive** the buy-out charge (it cannot
be reversed, so it would stay owed); (3) ask Standards to add the counter-adjustment.

**Balances**: show everyone charged, owing, late, on a plan or paid up. The tiles show Collected, Outstanding, Dues paid
and Late.
**Export to Excel** gives you every balance. Keep the file in the exec-only Drive folder (it holds every excuse reason and
photo, and every brother's demerits and balances), never a folder brothers can open.

**End of term**: record every payment, refund or re-record any overpaid credit, and settle balances. Only
**Start the semester** carries unpaid balances forward (it needs the finance capability, which every exec holds). The
Treasurer page does not show the closed term, so anything left behind stays owed there.

**Budget**: still the Budget Google Sheet.

---

## Community Service Chair: Service Hours

- Approve entries as they come in. **Approve** takes 0 to 24 hours: type 0 to approve 0, and a blank box is refused.
  To give fewer hours than claimed, lower the hours box first.
- The **counts as a service event** box is ticked by default. Untick it for hours that aren't one of the required events.
- A future date, or one before the term started, cannot be approved: deny it and ask the brother to file again.
- Deny with a note so they know why.
- Last term's late entries show in the queue with their term and can still be approved. Then ask Standards to fix that
  brother's roll-over.
- Event your committee ran: **Credit hours in bulk**, type the event name, hours and date, tick who came,
  **Credit selected**. Future or pre-term dates are refused, and a credit with the same event and date replaces the
  earlier one.
- Member Record (tap a name on the progress list): edit an approved entry's hours or "counts as a service event".
- The week board is the weekly leaderboard.

---

## Marshal: Marshal

1. After bid day, make sure every PNM is approved as **Pledge** on User Management (ask the Technology Chair).
2. **Create class**: label, start date, target initiation, one line per meeting (`Meeting 1, 2026-09-08`). A class name
   must be new: the page refuses a duplicate.
3. Each meeting: pick it under *Meeting attendance*, mark people, **Save attendance**.
4. Tick the national and chapter exams as they pass. *Readiness* shows hours, events, weeks and exams. **De-pledge**
   removes someone from the class.
5. At initiation press **initiated**, then tell the Technology Chair to set them **Active** the same night. Until
   then they aren't on roll call, don't pay brother dues and can't vote. Setting them Active also sets **Pledged in**
   to the current term: they vote and are on roll call from then on, but keep the pledge service requirement (8
   hours, 3 events), owe no brother dues for that term (pledge dues already charged while they were pledges stand; **Charge PNM dues** reaches only current pledges) and have no service roll-over until the term closes.

---

## Regent / Vice-Regent

- You are admins by position, so you can do everything on every page, including approving excuses, adjustments and
  standing overrides, and you can read excuse reasons. Leave rulings and adjustments to the Standards Chair unless they
  ask.
- **Semester Setup** step 2 schedules the semester's events.
- **Chapter Settings**: change numbers only between semesters and after a chapter vote, and write the bylaw section in
  the note. A change re-computes the whole current term; closed terms keep their saved numbers. Only an admin can tick
  `settings`, `standards`, `tree` or `members` for a position.

---

## Semester Setup

Open it with the settings capability (step 1) or the attendance capability (step 2). The full steps are in
`semester-checklist.md`.
- **Preview** lists what is still open in the closing term (unpaid balances, credits, pending excuses, pending
  service), each linked to its page. Settle it, then Preview again.
- The new term code must be new and later than the current one, and the start date is required.
- Without the finance capability the dues and carry boxes are off.
- **Start the semester** has no undo.
- Step 3 (zip and clear old photos) is admin only. Save the zip to the exec-only Drive folder (it holds every excuse
  reason and photo, and every brother's demerits and balances), never a folder brothers can open.

## Chapter Settings

Bylaw numbers, Event types, Positions, Member statuses and History. Every save asks why and keeps a history row. After
changing Positions, an admin presses **Recompute permissions from positions** on User Management.

## Member Record

Tap a name on User Management, on the Demerits dashboard or in Service Hours progress. A term picker shows each term,
and the sections follow what your capability may read.

---

## Every exec officer: Family Tree

- Menu → **Family tree**. Every brother can look; exec (Regent, Vice-Regent, Scribe, Treasurer, Corresponding
  Secretary, Marshal, Standards Chair) can edit. Only an admin can give a chair the `tree` capability (Chapter Settings → Positions).
- **After initiation**: open the big, press **+ Add a little**, type the name, roll number, major, choose the new
  pledge class (**+ New class** adds it once for everyone) and a photo (any phone picture; it is cropped square and
  shrunk). A brother with two bigs gets a **Co-big** (dashed line).
- **Fix a line**: open the person → **Edit** → change *Big*. A loop (someone their own grand-big) is refused.
- **Family names**: open a family's root (the top person) → Edit → *Family name* and *Family colour*.
- **Export picture**: whole chapter or one family, with a title and background, as a PNG for Instagram, the
  rush slideshow or a poster. On a phone, export one family at a time (iPhones cannot draw the whole chapter in one
  picture); use a laptop for the full poster. Officers can choose black pills for resigned and removed brothers. The
  default draws everyone alike, which is the safe choice for anything you post.
- **Backup**: Export picture → *Download a backup file*, once a semester. When an officer downloads it, the file has
  standing and private notes, so keep it in an officers-only Drive folder, never in a shared or public one. The same
  file restores the tree on the page if it is ever emptied.
- **Offices held** show as the official signs (XX! past Regent, W! current Marshal …) on the pill and the card; set
  them in Edit → *Offices held*. The Brother List details (full name, minor, graduation, exec roles) are under a
  fold in the editor.
- **Someone resigns or is removed**: Edit → *Standing (officers only)*. They stay in the tree so their littles keep
  their big. Never delete them. Only officers see the black pill, the standing and private notes. Other brothers see
  an ordinary pill.
- **Still check by eye** after the first fill: the Drive **Brother List** was the source of truth, so roll numbers and
  classes that were wrong on the poster are fixed, and the Drive big/little match sheets (Spring 2022 to Fall 2025)
  confirmed the lines. A few brothers on the Brother List but not on the poster have no big yet. A brother who
  transferred in has no Zeta Delta roll number. Two removed brothers whose names are withheld are kept as numbered
  placeholder pills so their littles' lines stay whole. Some Alpha founders drawn one above the other on the poster
  were kept as big and little. Ask the Technology Chair if you need to know who is who.

---

## Technology Chair (admin)

- **User Management**: approve sign-ups (each row says what the person asked for on the sign-up page: Active brother, Pledge (PNM) or Alumnus; the Approve menu starts on that choice, and you can change it), set statuses (the confirm box explains what each one means), edit positions
  after elections, **rename** people. Members are listed in sections (Active, Co-op & Abroad, Pledges, Alumni), each by
  roll number. **Pledged in** holds a new initiate's pledge rules: it is set automatically when a pledge is made
  Active, can only be the current term, and must be set BEFORE Semester Setup starts the next term.
- **Portal Links**: change the home-page links (the Suggestion Box and Standards forms, etc.). The excuse and service
  links open the site's own forms; the home page draws no icons, so there is nothing to pick; paste new Google Form links only for the Suggestion Box and the Standards forms.
- After changing what a position can do on Chapter Settings, press **Recompute permissions from positions** on User
  Management (or re-save each holder). Until then they keep their old permissions.
- **Newsletters**: publish an issue (Drive link), **Send me a test**, then **Email subscribers** (about 100 emails a
  day). **Website**: open or close the public rush page. The voting pages (**Standards**, **Regent View**, **Session
  History**) are admin only.
- **Family Tree, if it is ever emptied**: open Family Tree and press **Restore from a backup file** (admin, empty tree
  only), and pick the private backup from the officers-only Drive folder. Never put that file, or any file with
  brothers' personal data, in the repository: it is public.
- **Admins can read every excuse reason and photo** (deaths, family emergencies). The Regent, the Vice-Regent and
  the Standards Chair are admins through their positions (assign the position on User Management; removing it
  removes admin). The only other admin should be the Technology Chair, made admin by hand: User Management → Edit
  → **Make admin** (any admin can make or remove an admin there, but not remove their own).
- If you change code or CSS, bump the `?v=` cache number on every portal page (CLAUDE.md → Every change), and ship it
  through a GitHub pull request.
- Follow `semester-checklist.md` each semester, and its admin-succession section before you graduate.

---

## Every brother and PNM

- **My Tracker**: standing, demerits with a dated history, free chapter absences left,
  attendance, dues and fees, service hours, pledge progress for PNMs, and **Past terms** (from Spring 2027). The portal
  home shows one "Your standing" card with four rows: Demerits, Standing, Balance due, Service hours.
- **Request an excuse**: tick every event it covers. For partial absences choose *Arriving late* or *Leaving early*
  (you'll be marked present). Send it 24 h ahead. For sickness the bylaws ask for a doctor's note; a photo of it is optional. Take it back while it is pending. Only you,
  the exec officers and admins can read your reason.
- **Log service hours**: type the event name, hours (up to 24) and date (not in the future, not before the term
  started), add a photo or who can vouch for you. Take it back while it is pending.
- **Family Tree**: find anyone, tap a name for their big, littles and family, press **Me** for your own line.
  Wrong or missing? Tell any exec officer; they can fix it on the spot.
- A number looks wrong? Demerits: Standards Chair. Money: Treasurer. Hours: Service Chair. Site problems: Technology
  Chair.
