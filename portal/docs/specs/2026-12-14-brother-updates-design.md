# Brother Updates on the portal: the semester update form, Early Alumnus requests, and Brother List sync

Status: for the owner's approval (2026-12-15). Built after deploy 2 (the heritage redesign) ships.

## Why

Every semester the chapter collects "Brother Updates" with a Google Form: next semester's status, contact details,
graduation, GPA, co-op or abroad plans, Early Alumnus requests, resume and bio. The answers land in a Google Sheet that
officers copy by hand into the Brother List (the chapter's roster spreadsheet, the source of truth for names and roll
numbers). The owner wants everything to go through the portal: brothers keep their info current on the site, the
status they choose drives dues and requirements, Early Alumnus requests are decided and billed on the site, and the
Corresponding Secretary keeps the Brother List current from one screen.

## Goals

- Each semester, every brother who has not yet sent that semester's update sees the update form before any other
  portal page, on every visit, until he sends it. The form stays open the whole semester.
- The form opens prefilled: name and roll number from his account; everything else from his last update (the first
  time, from the Fall 2026 Google Form responses). He changes only what is different.
- The big questions sit at the top: his status for the semester (Active, Co-op, Abroad, Graduating / Alumni) and whether
  he requests Early Alumnus status.
- A brother who has not answered keeps the previous semester's status, unless his graduation semester has passed: then
  he becomes Alumni.
- Admins can fill in or change any brother's update for him.
- Early Alumnus: the request goes to a list; the chapter votes at a meeting; the Regent or Vice Regent records the result
  with the meeting date; on approval he owes only the Early Alumnus fee ($90): his brother dues for that semester are
  reversed and the fee is charged, and he becomes Alumni.
- The Corresponding Secretary sees every change against the Brother List on one screen, unticks anything wrong, and
  sends the rest to the Brother List with one button. Never automatic.
- Profile info (photo, bio, LinkedIn, technical societies, major, minor, graduation) shows to brothers on his Family Tree
  card; resumes he marks OK for the resume bank appear on a Resume bank page brothers can open. GPA, phone, personal and
  school email and birthday are readable only by the brother, exec and admins.

## Non-goals

- Storing resume PDFs (the Spark plan has no file storage): the form takes a link (Google Drive or similar).
- Phone push notifications (need a server). Reminders and notifications are a separate project.
- Running the Early Alumnus vote through the portal's voting system (it stays in the room for now).
- Replacing the Brother List as the source of truth for roll numbers and names.

## Anti-goals (a failure even if it works)

- Any private field visible to a brother other than its owner, or present in the public repository.
- A brother locked out of the portal with no way to send the form (a broken form, a missing record, an error).
- The Brother List button writing to the wrong row, or overwriting a cell the officer did not tick.
- A brother blocked from voting during a live chapter vote because he has not sent his update.
- A dues charge silently left standing for a brother who is co-op, abroad, alumni or an approved Early Alumnus.

## Constraints

- Static GitHub Pages, plain ES5 IIFEs, no build step; Firebase Realtime Database on the free Spark plan;
  `firebase-database.rules.json` is the only security; every new node needs a rule; rules are published only with
  `scripts/publish-rules.sh` after the owner says yes. Only admins may write `users` (status changes go through
  `PortalOps.saveUser`).
- Rules check capabilities, never position names. Since 2026-12-14 every exec position (Regent, Vice-Regent,
  Treasurer, Scribe, Corresponding Secretary, Marshal, Standards Chair) holds every capability (owner's decision,
  already applied on the live site); this build adds the new `members` capability to those positions too.
- The Brother List is a Google Sheet (tab "BrotherList": PC, Roll Number, Name, Major, Minor(s), Graduation, Executive
  Roles, Phone, School Email, Personal Email), read today by `portal/apps-script/RosterGateway.gs` (Apps Script bound
  to it, owned by the chapter Gmail, verifies the caller's Firebase ID token). A new script version needs a redeploy
  by the chapter Gmail.
- The ledger is append-only: a dues reversal is a `reversal` entry, a fee is a `charge` entry.
- The repository is public: no real names or answers in code, tests or docs; fixtures use invented names.
- Photos: compressed JPEG data URLs in the database, as `portal/js/ops-photos.js` does for excuse photos.

## Approaches considered

1. **Portal-native form, private and public member records, batch Brother List writes through RosterGateway
   (chosen).** Matches "everything through here" and the owner's batch choice.
2. Keep the Google Form and import its responses. Rejected: the owner wants everything on the site.
3. Portal form plus a download in the Brother List's columns to paste by hand. Rejected by the owner in favor of the
   batch button.

## Design

### New capability

`members` ("Member records"): read every private member record and update, run the Brother updates screen, decide
Early Alumnus requests, fill in an update for a brother. Given to every exec position and implied for admins; only
admins can grant it (same guard as settings, standards and tree).

### Data (all new nodes need rules)

- `memberRecords/{uid}` (private): `gpa`, `phone`, `personalEmail`, `schoolEmail`, `birthday`, `updatedAt`, `source`.
  Read: the brother, `members`, admin. Write: the brother (his own), `members`, admin.
- `memberProfiles/{uid}` (brothers can read): `major`, `minor`, `gradTerm` (e.g. 'S28'), `bio`, `linkedin`,
  `societies`, `photo` (data URL), `resumeUrl` and `resumeBankOk` (the URL is stored only when he says OK).
  Read: every approved member. Write: the brother (his own), `members`, admin. The Family Tree card shows these fields
  for brothers who have them (falling back to today's `familyTree/members` values).
- `updates/{term}/{uid}`: one per brother per semester. `status` ('active' | 'coop' | 'abroad' | 'alumni'), `away`
  (where, company or school, leave date, return date, distance from Columbia; required for coop/abroad), `earlyAlum`
  (boolean), `submittedAt`, `enteredBy` (set when an admin or `members` holder fills it in), `appliedAt`/`appliedBy`
  (when the status was applied), and `brotherList` (`sentAt`, `sentBy`, `fields` sent). Read: the brother (his own),
  `members`, admin. Write: the brother (his own, for the current semester only), `members`, admin. Never locked.
- `updateWindows/{term}`: `opensAt` (date), `createdBy`. Read: every signed-in member. Write: admin/`settings`. The
  window for a semester stays open until the next semester's window opens.
- `earlyAlum/{term}/{uid}`: `requestedAt`, `decision` ('approved' | 'denied'), `meetingDate`, `decidedBy`,
  `decidedAt`, `feeChargeKey`, `duesReversalKey`. Read: the brother (his own), `members`, admin. Write: `members`, admin.

### Opening the form

- On Semester Setup, an admin opens the update window for the semester (default date: January 1 for spring, August 1
  for fall; the admin can change it).
- From that date, every signed-in brother with status active, coop or abroad, and every pledge, who has no
  `updates/{term}/{uid}` is sent to the update page before any other portal page, on every visit. Exempt pages: the
  update page itself, sign-in, pending, and the voting pages (a brother must never be blocked from a live vote).
  Alumni are not asked.
- The takeover lives in the shared page start-up (`portal/js/auth.js`). If the window or his record cannot be read,
  the portal works normally (never lock a brother out because of an error).

### The update page

- Header: "<Semester> update", his name and roll number (from his account, read-only).
- First section (brothers only; pledges skip it): his status this semester (Active / Co-op / Abroad / Graduating,
  becoming Alumni), with the co-op/abroad details when away, and "Request Early Alumnus status (needs a chapter vote;
  the fee is $X)" where X is `policy.dues.earlyAlumAmount` (90 today).
- Second section, "Your info", prefilled from `memberRecords` and `memberProfiles`: every other field of the current
  Google Form. The resume is a link with the "OK for the resume bank" checkbox; the photo uses the compressed-photo
  helper. A short line says who can see what ("Brothers see your profile; only exec sees GPA and contact details").
- Send writes the three nodes in one update. He can reopen the page and change his answers all semester.
- Admins and `members` holders can open any brother's update page and fill it in for him (marked "entered by").

### Status rules

- At Start the semester (Semester Setup), for the semester being started, each brother's status becomes:
  his sent `status` for that semester if he sent one; otherwise Alumni if his graduation semester (from
  `memberProfiles.gradTerm`) is before the new semester; otherwise unchanged. Approved Early Alumni become Alumni.
  Pledges keep 'pnm' (initiation changes it, not this form). The Start preview lists every change before anyone
  confirms; Start applies them in its multi-path update with `statusHistory` entries when the person pressing Start is
  an admin, and otherwise lists them with an "Apply statuses" button for an admin.
- During the semester, a later answer (sent after Start, or entered by an admin) that changes his status shows in a
  "Status changes to apply" list on the Brother updates screen; an admin applies it with one click (logged).
- When an applied status no longer pays dues (coop, abroad, alumni) and he has an unpaid brother-dues charge for the
  semester, the Treasurer page flags it ("charged dues, now Co-op") with the existing Reverse charge button. If he
  already paid, the flag says to refund or credit it.
- All of this math is pure and lives in OpsCore with tests: `nextStatus(user, update, profile, newTerm)`,
  `statusChanges(directory, updates, profiles, earlyAlum, newTerm)`.

### Early Alumnus

- A request appears in an "Early Alumnus requests" list on the Brother updates screen.
- After the chapter votes, the Regent or Vice Regent marks it Approved or Denied with the meeting date.
- Approved: in the semester the decision is recorded, his unpaid brother-dues charge for that semester (if any) gets a
  `reversal` (reason "Early Alumnus approved <meeting date>"); a charge "Early Alumnus fee" of
  `policy.dues.earlyAlumAmount` is written (key `earlyalum_<term>`, due 30 days after the decision, the usual late-fee
  rules); his status becomes Alumni (right away through `PortalOps.saveUser` if the semester has started, else at
  Start). If his dues were already paid, the Treasurer sees an overpaid credit to refund or apply.
- Denied: nothing changes; his update shows "Early Alumnus denied (meeting date)".

### The Corresponding Secretary's screen ("Brother updates", `members`)

- Counts: sent / not sent this semester.
- Tab "Changes for the Brother List": for each brother who sent an update, the fields whose value differs from his
  current Brother List row (read through RosterGateway), each with a checkbox ticked by default; "Update Brother List
  (N selected)" sends every ticked change at once. Sent changes show "sent" with the date and the officer; a brother who
  edits again afterwards reappears with only the new differences.
- Tab "Status": everyone's status this semester (sent, unchanged, graduated to Alumni), the Status changes to apply,
  and the Early Alumnus requests.
- Tab "Not sent yet": names and roll numbers.
- Export to Excel of all updates (private: `members` only).

### Brother List sync (RosterGateway)

- New action `updateRows` (POST): `{ idToken, rows: [{ roll, fields: { major, minor, graduation, phone, schoolEmail,
  personalEmail } }] }`. The gateway verifies the token (as `lookup` does), confirms the caller holds `members` or is
  an admin (reads the caller's own `users/{uid}` through the Realtime Database REST API with the caller's ID token),
  finds each row by roll number in column B, writes only the given fields, and returns per-row results (`updated`,
  `not found`, `skipped`). It never adds or deletes rows and never touches roll numbers or names.
- New action `rowsFor` returns the current Brother List values for the requested roll numbers, only to `members` or
  admin callers, so the screen can show what will change.
- Deploying the new script version is an owner step (signed in as the chapter Gmail).

### First-time data (Fall 2026)

- Once, at launch, an admin import copies each brother's latest Fall 2026 Google Form answer (matched by roll number)
  into `memberRecords` and `memberProfiles` (`source: 'form-F26-import'`). Answers that match no account are reported,
  not imported. It runs from the signed-in admin's browser; nothing passes through the repository.

## Privacy and rules

- Rules for `memberRecords`, `memberProfiles`, `updates`, `updateWindows`, `earlyAlum` as above; published with
  `scripts/publish-rules.sh` after the owner approves.
- Docs and project rules record that every exec position reads excuse reasons and member records (owner's decision);
  the excuse form's privacy line says exec can read requests.

## Testing

- OpsCore tests: who must send (status, pledge, alumni, window), exempt pages, `nextStatus` and `statusChanges`
  (sent answer, no answer, graduation passed, pledge, approved Early Alumnus), the change list against a Brother List
  row, the Early Alumnus money entries (reversal only when unpaid, fee amount from settings).
- RosterGateway: a harness for `updateRows` and `rowsFor` (permission refusal, roll not found, only ticked fields
  written), run against a copy of the sheet, never the live Brother List.
- Browser: a non-officer account sees the form on every page until he sends it; voting pages stay usable; an admin fills
  one in for someone; the Family Tree card and Resume bank show only the profile fields.

## Calls made while writing (owner can change any)

- Graduating brothers get a "Graduating / Alumni" choice; a brother whose graduation semester has passed becomes Alumni
  even without answering.
- Pledges fill in their info but skip the status and Early Alumnus questions; their status changes only at initiation.
- Sending to the Brother List never locks an update; later edits reappear.
- The Early Alumnus fee uses the existing setting `policy.dues.earlyAlumAmount` ($90 today), is due 30 days after
  approval, and follows the usual late-fee rules.
- Contact details and GPA are split from profile info so brothers can see profiles without seeing private data.

## Left to the builder

- Page names and exact copy (plain words, no em dashes); the photo size; how the change list looks on a phone.
- Whether the Early Alumnus list is a section of the Brother updates page or its own small page.
- GPA validation (0.00 to 4.00) and date formats.
