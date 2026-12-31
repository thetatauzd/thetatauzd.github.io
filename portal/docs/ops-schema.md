# Chapter Ops: data schema and rules

This is the reference for everything the portal stores about chapter operations. It is written so a person or an AI tool can change a rule safely: **facts are stored, results are computed** by `portal/js/ops-core.js`, and `portal/ops-tests.html` proves the computations against cases shaped like the retired Fall 2026 Tracker sheet (every name in it is invented). Change `ops-core.js`, open the test page, and every line must read OK.

Authorization is entirely `firebase-database.rules.json`, published with `scripts/publish-rules.sh` (see `portal/README.md`). There is no server.

The repository is public and GitHub Pages serves it. Never commit personal data: no real names next to demerits,
standing, money or notes, no phone numbers, private emails or student IDs, and no export of the database or the
retired Tracker sheet. Test fixtures use invented names. `_config.yml` keeps `CLAUDE.md`, `AGENTS.md` and `portal/docs/` off
thetatauzd.org, but they are still public on GitHub.

## Principles

1. **Configuration is data.** Positions, statuses, event types and every policy number live under `settings/` and are edited on the Settings page (with history). Defaults are in `OpsCore.DEFAULTS`; `OpsCore.withDefaults(stored)` fills gaps, so a missing setting is never an error.
2. **Rules know capabilities, not positions.** `users/{uid}/perms` is derived from the person's positions (`OpsCore.permsFor`) every time an admin saves them. Rules check `perms/finance`, `perms/attendance`, `perms/standards`, `perms/service`, `perms/pd` (label "PD hours"), `perms/pledges`, `perms/settings`, `perms/tree`, `perms/members` (member records, label "Member records"; every exec position holds it, like every other capability); admin (`role === 'admin'`) passes everything. Adding a position never touches rules. Only an admin may give a position `settings`, `standards`, `tree` or `members` (Chapter Settings → Positions; the list is `OpsCore.ADMIN_ONLY_PERMS`, the page locks those boxes for non-admins and `savePositions` sends their raw stored value, or nothing when none is stored, via `OpsCore.positionPermsToSave`); the rules guard enforces the same four.
3. **Terms.** Operational nodes are keyed by term (`F26`, `S27`). `settings/currentTerm` names the live one. Starting a term carries service (and, once they have a number, PD) shortfall demerits (`rollover/`) and, when ticked, unpaid balances (`carried` entries and one `balance_{old}` charge). It also saves the closing term's numbers (`terms/{old}/policy`) and pledge list (`pnm`, `pnmSaved`). See Term rollover.
4. **Append-only money and discipline.** Ledger entries and adjustments are never edited; add a `reversal` or a correcting entry. The ledger rule refuses overwrites (`!data.exists()`); adjustments are append-only by the rules too (Phase 7, live since 2026-12-16). Every officer write carries `createdBy`, `createdByName`, `createdAt` (`PortalOps.audit`).
5. **Legacy `role` string stays.** Older pages and the voting rules key on `users/{uid}/role`. It is recomputed by `OpsCore.roleFor` on every save:
   - a hand-made admin (role `admin`, no `adminVia`: **Make admin** on User Management, which saves with `setAdmin: true`) stays admin until an admin presses **Remove admin** (`setAdmin: false`). `setAdmin` is an instruction read only from the admin's save (the patch), never from the stored record, and it is never stored;
   - **the Regent, the Vice-Regent and the Standards Chair are admins while they hold the position** (`OpsCore.ADMIN_POSITIONS`, owner's call 2026-11-30), stored as `role: 'admin'` with `adminVia: 'position'`. Removing the position, or a status of pending, pnm, inactive, alumnus or graduated, takes it away at the next save. The list is in code, not Chapter Settings, so a `perms/settings` holder cannot grant admin;
   - otherwise `OpsCore.legacyRole`: standards_chair → `standards`; regent → `regent`; recruitment_chair → `rush_chair`; status pnm → `pnm`; pending → `pending`; else `brother`.
   A role only changes when an admin saves the person on User Management (or presses its refresh-everyone button).
6. **What a page reads again after every action is kept live.** Demerits, Treasurer (`attendance/{term}`, `service/{term}`, `events/{term}`, `directory`) and Review service hours (`service/{term}`, `directory`, `familyTree/members`) call `PortalOps.keepLive(paths)` once before their first read: a silent listener, so Firebase answers the later reads from the browser and downloads only what changed. It draws nothing. Never the `ledger` (the Treasurer page reads it to find out whether a lost write arrived) and nothing in Semester Setup. Without a connection such a read gives what was last known, so a check right before a write first asks for something that is not kept (`save` in `review-card.js`, `requireSameTerm`).

## People

```
users/{uid}          { email, name, rollNumber, createdAt,
                       role, adminVia ('position' when admin comes from the Regent/Vice-Regent/Standards Chair position),
                       status, inactiveSince, sortOrder, notes,
                       pledgedIn ('F26': the term a new brother pledged; see "Pledge rules" below),
                       positions: { treasurer: true }, perms: { finance: true, settings: true },
                       updatedBy, updatedAt }
directory/{uid}      { name, rollNumber, status, positions, sortOrder, pledgedIn }   -- no emails; every member may read;
                                                                  -- pledgedIn only when set
statusHistory/{uid}/{id}  { from, to, effective, by, byName, at }                   -- appended on every status change (userWrites:
                                                                                    -- saveUser, and an admin's Semester Start)
meta/schemaVersion   2                                                    -- left by the one-time upgrade of role-only records; nothing reads or writes it
```
Statuses (`settings/statuses`): `pending, active, coop, abroad, pnm, alumnus` (labels Pending approval, Active, Co-op, Abroad, Pledge, Alumni; `inactive` and `graduated` were removed in December 2026, when nobody held them). Each has `countsAsActive` (on roll call, quorum, "active brothers"), `chargedDues`, `votes`. Every non-pending status can sign in. Only `active` votes. A status change takes effect at the next roll call: attendance only counts events where the person has a mark, and roll call only writes marks for people whose status `countsAsActive` that night.

Write path: `PortalOps.saveUser(uid, patch, profile, extra)`, which recomputes perms and role and mirrors `directory/` in one multi-path update. The users, directory and statusHistory paths come from `PortalOps.userWrites(uid, cur, patch, profile, settings)` (no reads, no write; the effective day is `patch.statusEffective`), which Semester Setup's Start also uses for the new term's statuses. A save that takes admin from the last admin (a position, a status, admin by hand) is refused
(`OpsCore.lastAdminRefusal(users, next)`); Delete on User Management asks it too.

**Pledge rules** (owner's decision, December 2026). New initiates are full brothers from the day they are made
active (they vote, are on roll call and the Demerits roster, and see brother links), but for the ONE term they
pledged they keep the pledge rules: the pledge service requirement (`policy.service.pnmHours`), no
brother dues, no PD hours and no roll-over: whoever pledged in the last term starts the next one at 0 demerits (owner's
decision, December 2026). The next term they are regular actives, with no status change. A pledge who is initiated after
Start ("initiated late") pledged in the last term, so they are on brother rules from the day they are made active. `OpsCore.pledgeRules(entry, term)` is the one rule: true when `entry.status === 'pnm'` or
`entry.pledgedIn === term`. It decides requirements, dues and roll-over only; voting, links, roster membership and
the Pledge dashboard still go by status.
- A pending sign-up carries `requestedStatus` (`active`, `pnm` or `alumnus`; the sign-up page makes the person choose). It is a request, not a status: the rules only let a self-written record carry `status: 'pending'`, and they accept the extra field. `OpsCore.signupRequest(record)` maps it (missing or unknown means `active`; a pledge may leave the roll number blank). **Approve as** starts on it for a pledge or an alumnus; for a brother it starts on
  "Choose…", because only an officer knows when they pledged, and Approve saves nothing without an answer. Approve saves
  `requestedStatus: null`, so it is gone once approved.
- `pledgedIn` lives on `users/{uid}` and is copied to `directory/{uid}` (the officer pages read the directory; the
  Marshal's `pledges` capability writes users only to let a waiting pledge in, and the Treasurer and Service Chair cannot read `pledges/`).
- `saveUser` stores what `OpsCore.pledgedInAfter(cur, patch, currentTerm)` gives: the current term when the status
  goes from `pnm` to `active` (or to Co-op or Abroad, so that who comes back in the same term is still a new brother) and the patch does not set it; none for a pending sign-up (the rules let a pending user
  write his own record, so a `pledgedIn` there is his own, and Approve drops it); the stored value otherwise, dropped
  when it is not a term code (so it never blocks an approval or a rename). A patch may set the current term or the one
  before it (or send the stored value back unchanged); any other value is refused.
- User Management asks for it: a pledge's status list has "Active, pledged {current}" and "Active, pledged {last}
  (initiated late)" in place of "Active", **Approve as** has the same two for a new brother, and **Pledged in** offers none, the
  current and the last term (a stored older one still shows).
- **The last term, said after it was closed.** `OpsCore.pledgedLastTerm({ uid, current, termRec, rollover, adjustments, me, now })`
  returns what goes into the same update (`saveUser`'s `extra`): `rollover/{current}/{uid}` `points` 0 with a `note` that says why ("Set to 0:
  pledged in Fall 2026 (was 18)"), `updatedBy` and `updatedAt`, only when points were carried from that term; and `terms/{last}/pnm/{uid}: true`, because
  a closed term goes by its own list, only when that term saved one and they are not on it. The confirm says what is set to 0, and
  names adjustments Standards may have entered for the same demerits (`credited`). A `rollover` line goes in the change log.
  Taken away again ("none"), `OpsCore.pledgedLastTermBack({ uid, current, termRec, rollover })` gives `terms/{last}/pnm/{uid}: null` for the same update; the
  roll-over stays 0, and the confirm says what it was (`was`, from the note). User Management asks `requireSameTerm` before and after its question.
- Where it is used: every `computeDemerits` / `serviceSummary` call for the current term passes
  `pnm: pledgeRules(entry, term)` (Stats, Home, member page, Demerits, Treasurer, Semester Setup,
  excuse and service pages); past terms keep `pnmInTerm`. Under pledge rules `serviceSummary` gives
  `shortfallDemerits` 0 and so `computeDemerits` gives `serviceShortfallNext` 0: nothing rolls over, and Semester
  Setup's preview and Start leave them out. The Treasurer's "brothers who pay dues" and "Charge dues to all active"
  skip them ("Charge PNM dues" is status `pnm` only) and their row has a "New brother" chip; the Review service hours
  progress row shows the pledge requirement with the same chip. `closingWrites` saves them in `terms/{old}/pnm`, so
  past views compute that term with the pledge rules.

Sign-up autofill: `js/roster.js` asks the script of the Brother List (`apps-script/RosterGateway.gs`, `lookup`) by roll number or by name, with the sign-in of whoever is signing up. When it does not answer the form is typed by hand. The database holds no copy of the roll for it (`roster/` and `rosterByName/` did until December 2026).

Approving a sign-up: the person signing up writes his own record while it is pending (the rules allow it), so when an admin saves a pending record (Approve, or a roll edit on the pending row) `saveUser` keeps only its name, email, roll, created time and requested category (`email`, `name`, `rollNumber`, `createdAt`, `requestedStatus`; `OpsCore.pendingBase`), and each only when it is text. Anything else he wrote there (`setAdmin`, `adminVia`, `positions`, `perms`, notes, dates, a number or an object as his name) is dropped, so approval gives only the status the admin chose. The requested category lives only on a pending record: `saveUser` drops it once the status is not pending, so approval keeps only his name, email, roll and created time. Admin comes later, and only from an admin: **Make admin**, or assigning the Regent, Vice-Regent or Standards Chair position. Any other record is saved on top of the whole stored record.

## Settings

```
settings/currentTerm            'F26'
settings/positions/{key}        { label, group: officer|board|chair|director, order, perms: {...} }
settings/statuses/{key}         { label, order, countsAsActive, chargedDues, votes }
settings/eventTypes/{key}       { label, order, unexcused, excused, freePerTerm, attended, source }   -- attended (default 0): points added for each PRESENT mark; negative is a credit (Lock In: -2)
settings/policy                 see OpsCore.DEFAULTS.policy (thresholds, service, buyout, dues, attendance, quorum, pledge, gpa)
settings/history/{push}         { group, before, after, changedBy, changedByName, changedAt, note }   -- write-once
settings/mode                   { source: 'site', ...old lastSync*/syncing fields }   -- retired; the switch is gone and the site is
                                                               -- the record. `.write: false` (Phase 7, live 2026-12-16).
                                                               -- Removing the rule would hand it to `$group` (settings holders).
settings/sheetPolicy            { term, eventTypes, policy }   -- F26 only, kept for history: the retired sheet's own numbers
                                                               -- for Fall 2026 (incl. the 12 hour service requirement).
                                                               -- Never delete it (F26 totals change). Locked in Phase 7 (live 2026-12-16).
settings/sheetAliases/{nameKey} { name, uid } | { name, ignore: true }   -- retired (names only); locked in Phase 7 (live 2026-12-16)
settings/weeklyEmails           { mode: 'off' | 'test' | 'on', kinds?: { changes, dues, update, waiting: false switches one off } }
                                                               -- the weekly emails of regent@: a test since 2026-12-25. Nothing in the portal writes it.
                                                               -- Missing or anything else is off. Set by hand in the Firebase console.
terms/{termId}                  { label ('Spring 2027', always OpsCore.termName; F26's is its code), startDate, endDate, duesDueDate, duesChargedAt, status: active|closed, closedAt (ISO, written at close), finalizedAt?, finalizedBy?, finalizedByName? (Finalize, below), source?: 'sheet' (F26 only), ...audit }
                                                               -- OpsCore.isClosedTerm needs status 'closed' and a parseable closedAt;
                                                               -- OpsCore.closeDay gives the local close day for past views.
                                                               -- Pages show OpsCore.termLabel(rec, id), a name, never a code.
terms/{termId}/policy           { eventTypes, policy, savedAt }   -- the numbers the term was run with, written when the term
                                                               -- closes; OpsCore.termSettings lays it over current settings.
                                                               -- Since Phase 7 (live 2026-12-16) a non-admin can write it only once, in the update
                                                               -- that closes the term (Semester Start); only an admin can change it.
terms/{termId}/pnm              { <uid>: true }                  -- who was on pledge rules that term (pledges, and new
                                                               -- brothers who pledged in it). Written when Semester Setup
                                                               -- closes the term, and by User Management when it is said later that
                                                               -- somebody pledged in it; readable by members like the rest of `terms`.
                                                               -- Past views (Stats, member page) use it for "was a PNM in
                                                               -- that term"; a term closed before this existed has none, so they
                                                               -- fall back to the brother's current status.
terms/{termId}/pnmSaved         true                             -- written with `pnm` at close. Firebase drops empty maps, so
                                                               -- the marker means "the list was saved; nobody missing from
                                                               -- the map was a pledge". OpsCore.pnmInTerm reads both.
```
`settings/` is readable by every approved member and writable by admins and `perms/settings` holders, so the retired
`sheetPolicy` and `sheetAliases` nodes must never hold anything personal beyond a name.

`PortalOps.termSettings(settings, term, termRecord)` gives a term's numbers: its saved `terms/{term}/policy`, else
`settings/sheetPolicy` when that is for this term (F26), else the current settings. `PortalOps.loadSettings()` also
returns `.sheetPolicy`. It reads the seven groups in `SETTINGS_PARTS` (`js/ops-db.js`), not the whole node, because
`settings/history` is most of its size: **a new group under `settings/` that pages need must be added to that list**.
Chapter Settings changes re-compute the whole current term; closed terms keep their saved numbers.
Defaults come from the Fall 2026 bylaws, the Standards Board procedures and the tracker's Config tab. Notable: chapter meetings cost 2 unexcused with 2 free per term; voting chapters 5; rush events 2; initiation and philanthropy 7 (excused still 2); committee meetings 1. Warning at 7, bad standing at 10. Buy-out $50 at 10 demerits, +$25 per further 5, cap $125. Service: 12 hours for brothers, from S27 with 4 internal and 8 external among them, 12 with at least 4 internal for PNMs and for new brothers in the term they pledged (pledge rules; 8 of any kind before S27); 1 demerit per hour short, applied next term (never under pledge rules). No number of service events is asked for (owner's decision, December 2026); F26 asked for 3 until 2026-12-26, now 0, see Internal or external below. Dues $250, late one day after due date, $5 per week for two weeks then $10 per week.

## Attendance, excuses, demerits (per term)

```
events/{term}/{eventId}                 { title, date, time 'HH:MM', type, recorded, recordedAt, notes, cal, ...audit }
                                        -- cal { id, was }: only on events read in from the chapter calendar, see Events from the calendar
                                        -- ONLY events that can give or take demerits. Service events are not kept.
                                        -- every member can read it: never put anything private in `notes`
attendance/{term}/{eventId}/{uid}       { present }                             -- officers read. Who saved the roll is in `changeLog`; older marks also hold markedBy and markedAt, which nothing reads
myAttendance/{term}/{uid}/{eventId}     same record, mirrored                   -- the brother reads their own
excuses/{term}/{uid}/{id}               { eventId | (eventText + eventDate when not listed), kind: absent|late|leaveEarly, time,
                                          category, reason, photoIds[], submittedAt, lateSubmission, afterEvent,
                                          status: pending|approved|denied, reviewedBy, reviewedByName, reviewedAt, reviewNote }
                                        -- reasons/photos: the brother, Standards and admins (every exec position holds `standards` since Dec 2026)
excuseFlags/{term}/{eventId}/{uid}      'pending' | 'approved' | 'denied' (prefixed late_ / early_ for those kinds)
                                        -- reason-free mirror: Scribe badges, other officers' demerit math
proof/excuse/{term}/{uid}/{photoId}     { data: 'data:image/jpeg;base64,…', w, h, bytes, createdAt }   -- see Photos
adjustments/{term}/{uid}/{id}           { points, reason, enteredBy, date, ...audit }   -- negative = credit; append-only, and points (a number), createdBy (the writer) and createdAt required (rules since Phase 7, live 2026-12-16).
                                        -- A buy-out writes key `buyout_{n}` with `points: -total`. Lock In needs none (credited from roll).
rollover/{term}/{uid}                   { points, from, note, ...audit }   -- editable on the Demerits page (logged); a straggler
                                        -- service approval after the start is corrected there
standing/{term}/{uid}                   { override: good|warning|bad|null, reason, setBy, setAt }
```
`PortalOps.saveAttendance(term, eventId, marks)` writes both attendance shapes and flips `recorded`. The page does not call it for an event another officer removed meanwhile, because that would bring it back without a title or a type. **No mark on a recorded event means the person was not on roll call (pledge, co-op, abroad, alumni, joined later) and the event is skipped**; an explicit `present: false` is an absence, whatever the person's status, also for somebody added to the roll by hand.

Excuse flow: `excuse.html` → `PortalOps.submitExcuses` (one request per ticked event, shared photos) → Demerits queue → `PortalOps.decideExcuse` (writes the excuse and its flag; decisions can be changed) → when roll is taken an absent + approved `absent`-kind request is charged the type's `excused` rate. `late`/`leaveEarly` requests never excuse an absence; those people are marked present. `OpsCore.excuseTiming` applies the 24-hour rule (`policy.attendance.excuseHoursBefore`, event `time` or `defaultEventTime`).

`decideExcuse` reads the request first: one that was taken back, or whose status is not the one the page shows, is left as it is (it resolves false, the Demerits page says so and reads everything again). Several decisions are saved one by one, and only what was saved goes into the change log. `PortalOps.withdrawExcuse` deletes the request, its flag and its photos in one update, except a photo that another request of the same person still names.

**Computed by `OpsCore.computeDemerits(uid, facts, settings)`:**
- per event type: `max(0, unexcused − freePerTerm) × type.unexcused + excused × type.excused` (an approved excuse for that event makes the absence excused; excused chapter absences do not use up the free ones)
- attendance credit: for each PRESENT mark at an event whose type has `attended` (Lock In: -2), `attended` points are added. Absent or excused costs nothing for such a type. `computeDemerits` returns `attendanceCredit` (included in `total`) and `perType[type].attended` (count of present marks; counted only for types that have `attended`, otherwise 0) / `.credit` / `.noPenalty` (true for a credit-only type, so a missed one shows as "Missed ... No penalty" and not as an unexcused absence); `demeritTimeline` adds a `credit` line `Attended: <title>` per credited event. The default `lockin` type reaches every term through `withDefaults` and `termSettings` (a sheet or saved term policy only overlays the types it lists), so nothing is written to the database.
- payment demerits: unpaid charges past due + grace with `demeritsIfLate`, unless on a plan
- `total = rollover + attendance + payment + adjustments − extraServiceHours × extraHourErases + attendanceCredit`
- standing: `bad` at `badStandingThreshold`, `warning` at `warningThreshold`, override wins; buy-out from the ladder
- `OpsCore.demeritTimeline` returns the same total as dated lines (roll-over, each absence incl. "free absence 1 of 2", excused-at-cost, adjustments, late fees, extra-service credit) with a running total; `OpsCore.freeAbsences` gives `{ allowed, used, left }`
- `serviceShortfallNext` is shown but not added to the total (policy applies it next term at rollover). `shortfallNext` is that plus the PD shortfall, and is what the pages show and Start carries; the two are equal before `policy.pd.fromTerm`, for pledges, and when `policy.pd.perHourShort` is 0

### Events from the calendar

Semester Setup step 2 (`js/calendar-core.js`, pure; tests in `scripts/calendar-tests.js`). Google sends the calendar file only to servers, so
the regent@ script fetches it (`readCalendar`; attendance, standards or admin) and passes on nothing but titles, days, repeats and ids.
- **The officer decides.** `suggest(title)` gives the type and whether the title is clear (`sure`); only those are ticked, and every other one says why
  not. Nothing is written before Save. Titles that take no demerits (pledge meetings, social events, days without) are not suggested; birthdays are
  taken out while the file is read (`withoutBirthdays`), so no name is drawn or stored.
- **`cal`** ties an event to its entry: `id` is the entry's own id (with its date for one of a weekly series, `+2` for the second event of one entry), `was`
  the day, time and title it had when it was read in. That is how a second press knows it: the same = nothing to do; the entry moved = a move of
  the same event, which keeps its key and so its excuse requests (not ticked when its title now says something else, or "cancelled"). An entry deleted and made
  again is a move too, ticked only when its new title is clear. An event without `cal`, typed by hand, is matched by its title, a chapter by its day; another one of the same type is only asked about.
- **A tick**, on a new event or a move, needs all of this (`plan`): a clear title without one of the `DOUBT` words, a day in the semester, a time the site can
  read, no change by hand on the site, and no other event of that kind on that day, on the site or in the list. An event typed by hand is never
  ticked for another day. A vote on the evening of a chapter is part of the chapter. Whatever has no tick says why.
- Never changed: an event with the roll taken (`recorded`). Never undone: a day an officer changed by hand on the site (the calendar has to move
  too, to another day than the site has, and then it is asked, not ticked). Never removed: an event missing from the calendar is only named.
- Save asks `requireSameTerm`, then compares with the site once more: a roll taken, a day changed (`stamp`) or the same event added or
  moved to that day by somebody since the list was made is left alone, and it says so.
- A new event gets its key from `PortalOps.eventKey`: when requests are still filed under the key of a removed event of that name, it asks if it is the same one.
- A weekly chapter with a vote in it is a Chapter, not a Voting Chapter (February 2026 motion).

## Finances (per term)

```
ledger/{term}/{uid}/{entryId}   { type: charge|payment|waiver|plan|carried|reversal,
                                  item, amount, dueDate, date, method, accruesLate, demeritsIfLate,
                                  chargeId, planDueDate, carriedTo, carriedFrom, reverses, note, ...audit }
```
The dues charge for a term uses the fixed key `dues_{term}` so "Charge dues to all active" is idempotent. Charges copied from the Fall 2026 sheet, buy-outs and `balance_{old}` charges carry `accruesLate: false`. `OpsCore.ledgerSummary(entries, settings, {asOf})` returns each charge with `paid, waived, remaining, status (paid|waived|carried|plan|fee|late|unpaid), lateFee` and a `balance`; the totals are `totalCharged`, `totalPaid`, `totalWaived`, `totalCarried`, `lateFees` and `overpaid` (money only: payments beyond what the charge needed after waivers and carries, so a waiver bigger than the charge is not overpaid). Status `fee` means the principal is paid and only the late fee is left. `OpsCore.lateFeeFor` implements the ladder; accrual stops at settlement or waiver and pauses from a plan's date until its `planDueDate`.

- What the Treasurer charges by hand is a pick list (`feeKind` in `treasurer.js`): a trip with its own name, or dues (item `Dues`
  or `PNM dues`). For dues only those who pay that kind and have none yet this term can be picked (`feePeople`), and the charge
  gets the term's fixed key, which the rules let nobody write twice; after a reversal that key is used up, so it is
  `dues_{term}_2`, then `_3`. A trip's key is `fee_{name}_{time}`. A trip name may not hold "dues", "early alum", "initiation", "pinning", "national fee" or
  "shirt". `policy.pledge.pinningFee` and `initiationFee` are part of `policy.dues.pnmAmount`: for information, never charged.
- All three charge buttons save through `saveCharges` (`treasurer.js`): locked until the balances are read again, and a refusal is
  checked against the ledger (Firebase sends a write again when the connection drops before the answer, and the rules refuse
  the copy), so the page never says "nobody was charged" when they were.
- A charge is reversed with a `reversal` whose `reverses` is the charge key, only when `OpsCore.canReverseCharge`: nothing paid or carried on it, not already reversed, and the key is not `buyout_` or `balance_`. Every reversal needs a reason (`note`).
- `OpsCore.duesCharge` is the one "has a dues charge" rule (home tile, "Already charged" note, Charge dues). The charge under the fixed key (`dues_{term}`, `pnmdues_{term}`) comes first, so a fee whose free-text name holds "dues" ("National dues") is never taken for the chapter dues; with no such key, the first charge whose item reads as dues (the Fall 2026 sheet copy, a fee charged after a reversal). `OpsCore.termDuesCharge(summary, term)` is that term's `dues_{term}` charge only (the Early Alumnus reversal uses it). A reversed `dues_{term}` key can never be written again (`keyReversed`): charge them again with *Charge people you pick*.
- **Charge PNM dues** leaves out, by name, a pledge who is in `terms/{the term before}/pnm` (read when the page loads; when it cannot be read nobody
  is left out). Both buttons for everyone refuse a due date before today, and the box starts on `duesDueDate` only while that is still to come.
- An approved Early Alumnus pays his fee, never brother dues (`OpsCore.earlyAlumApproved`): the
  Treasurer page reads `earlyAlum/{term}` (a refused read, `finance` alone, is fine) and leaves out of "Already charged",
  the Dues paid tile and Charge dues anyone whose decision is approved or whose ledger holds an unreversed Early
  Alumnus fee; Charge dues' confirm counts them ("N approved Early Alumni pay the Early Alumnus fee instead. They are
  skipped.").
- A payment is at least $0.01, in whole cents (a typed 0 is refused). Its `date` is the day they paid (**Paid on**: from the semester's first day, or the charge's due date when that is earlier, to today); `createdAt` says when it was typed. A blank amount records what was owed on that day (`ledgerSummary` with `asOf` that day). `asOf` moves only the late fee: later payments and waivers are still taken off, so with one of those on the charge a blank amount is refused.
- A waiver is a part (`amount` in dollars, in whole cents) or everything owed (`amount: 0`, "the rest"). Any waiver stops late fees (`waivedAt`) and payment demerits on that charge.
- `terms/{term}/duesDueDate` is the brothers' day. Only Charge dues writes it, with `duesChargedAt`: Start charges no dues (owner's decision, December 2026), and Charge PNM dues leaves both alone.
- Balances lists who has a charge, and who is in bad standing with a buy-out amount and has none (left out of the Excel file).
- A buy-out is a `buyout_{n}` charge + a `buyout_{n}_pay` payment (method `buyout`) + the Standards adjustment, in one update. `{n}` counts the person's buy-outs of the term, so the rules refuse one from a second page that was open (`!data.exists()`). Older buy-outs have a time in place of the number. To undo one: reverse the payment, **Waive** the buy-out charge (it cannot be reversed), and add a Standards counter-adjustment.
- Overpaid advice on the Treasurer page: refund it, or reverse the payment and record it again on what they owe. A credit is never carried to the next term.

A `carried` entry (`chargeId`, `amount`, `date`, `carriedTo`) moves what a charge still owes to the next term. It settles the charge like a waiver (`carryEntries` writes the fixed amount owed on `date`, late fee included; amount 0 = the rest as of `date`; status `carried`). The old term keeps the charge's payment demerits, because the new balance charge has none. A payment plan still protects a carried charge from those demerits. A carry is not money collected: `ledgerSummary` returns it as `totalCarried`, never in `totalPaid`. Its key is `carry_{chargeKey}`, so carrying twice is idempotent; reverse it with a `reversal` to owe again. The new term gets one charge (`item` "{Term} balance", `accruesLate: false`) with `carriedFrom` set to the old term code. `OpsCore.carryEntries` builds both; the caller adds audit fields.

## Service (per term)

```
service/{term}/{uid}/{id}       { eventName (typed), hours, requestedHours, date, week (Sunday of that week), photoIds[], vouchedBy,
                                  description, countsAsEvent, kind: internal|external (absent: not marked, as on entries approved before 2026-12-23),
                                  status: pending|approved|denied, submittedAt,
                                  name (written by log-service and bulk credit), updatedBy/updatedAt (Member Record edits),
                                  reviewedBy, reviewedByName, reviewedAt, reviewNote }
proof/service/{term}/{uid}/{photoId}   same shape as excuse photos
serviceBoard/{term}             { hours, owing, met, tied, split, updatedAt, top/0-9 {uid, hours, internal, external, group},
                                  classes/0-99 {name, people, each} }   -- the finished leaderboard, OpsCore.serviceBoard
```
There is no list of service events on the site: the event name is typed (`log-service.html`, and the chair's bulk credit). The Service Chair may change the hours when approving. Brothers and PNMs may create, edit and take back their own entries only while `pending`. `OpsCore.serviceSummary` gives approved/pending hours, shortfall and the extra hours that erase demerits.

**Service events.** `policy.service.eventsRequired` is 0: no brother owes a number of events. Neither does a pledge: from Spring 2027 on (`pnmHoursFrom`, `kindsFrom`) a pledge owes the brothers' 12 hours (`pnmHours`), at least 4 of them internal (`pnmInternal`), and no number of external hours (the Marshal's decision, 2026-12-28; before that it was 8 hours at 3 events, never used). Whoever pledged before owed 8 of any kind (`pnmHoursBefore`). `pnmEvents` above 0 brings a number of events back for pledges, from `pnmEventsFrom` on: then the same event name counts once, whatever the day, and every approved entry counts. Fall 2026 asked brothers for 3, 2 demerits next term for each one short; the owner dropped that too on 2026-12-26, before the term was closed, so `eventsRequired` in its own numbers (`settings/sheetPolicy`, then `terms/F26/policy` once it is closed) is 0 as well. No F26 total changed: a service shortfall only counts in the next term. `OpsCore.withDefaults` ignores an `eventsRequired` stored in `settings/policy` (Chapter Settings saves every number at once, so an old 3 could sit there): only a term's own numbers count (`termSettings`). Only for a term whose own `eventsRequired` is above 0 do the pages show events, and does the Service Chair tick `countsAsEvent` (approving, bulk credit, Member Record); distinct events = approved entries with it, de-duplicated by name + date. Entries of any other term are saved without a new value for it.

- One entry is at most 24 hours (`OpsCore.MAX_SERVICE_HOURS`; the rules allow 200). Blank hours are refused and approving 0 approves 0 hours (`serviceHoursProblem`).
- Dates: a future date is refused, and a date before the term's `startDate` is refused when the term has one (F26 has none; `serviceDateProblem`). The check runs in log-service, bulk credit and approve, never in `serviceSummary`, so F26 totals do not change.
- Review service hours and Review PD hours: `js/review-card.js` (`PortalReview`) holds everything both do, `book` (reads the hours of the term and of the one before), the cards, `decide`, "Already decided", Progress and the names to tick for a bulk credit; `service.js` and `pd-hours.js` keep their own words, checks and bulk form. The review cards show a bar for each goal: the approved hours, and striped what the entry adds if it is approved as the card is filled in. `OpsCore.approvalPreview` works it out (what `serviceSummary` or `pdSummary` gives with the entry swapped for what Approve would save), `goalRows` says which goals there are, `approvalHtml` and `goalsHtml` draw them; Progress uses the same rows. Nothing is stored. Deny asks for a reason first and denies on the second press. `save` waits for an answer from the site and reads the entry again before it writes: one that was taken back, or that another officer decided meanwhile, is left as it is. What the chair changed on the other cards, and what a card said, is kept while the list is drawn again, and the card the cursor is in is not taken out of the page (`draw`). A late entry goes by its own term: its entries, saved numbers and pledge list. "Already decided" under the list (`PortalReview.showDecided`) has this term's approved and denied entries and the denied ones of the term before; not its approved ones (Start turned those hours into roll-over), not `sheet_` totals, and none without `reviewedAt`. **Review again** sets an entry back to `pending` and removes `reviewedBy`, `reviewedByName`, `reviewedAt` and `reviewNote`; hours, kind, `requestedHours` and photos stay (`scripts/hours-undo-tests.js`).
- **Internal or external** (`kind`, the Standards Board procedures: internal helps the fraternity, external helps the community). The brother picks one, the Service Chair has the last word when approving (filled in from the brother's pick, else from another approved entry with the same event name), bulk credit asks for it, Member Record can change it. From Spring 2027 (`policy.service.kindsFrom`) a brother needs 12 hours of which 4 internal and 8 external (`internalRequired`, `externalRequired`; owner's decision, December 2026, as the procedures say): each hour short of either kind is 1 demerit next term, hours of one kind never stand in for the other, and extra hours erase demerits only once both are done. An hour nobody marked counts where he is short. Pledges and new brothers on pledge rules owe 12 hours with at least 4 internal and no number of external ones (8 of any kind before S27), and Fall 2026 and earlier count the total only. Always give `serviceSummary`, `computeDemerits` and `demeritTimeline` the term (`opts.term`): without it the kinds are not asked for, and extra hours could erase demerits that Stats keeps (`scripts/service-board-tests.js` checks every page).
- **Leaderboard** (`service-board.html`, every approved member, pledges too): the ten people with the most approved hours, how many more are tied with the last one, the average of each pledge class (everyone in it who owes hours) and of the pledges, the total to the nearest ten, and how many of those who owe hours are done. Only that finished result is in `serviceBoard/{term}`. Nobody outside the ten is named, and a class shows only when all of it is named or when three or more are not and they have hours between them, so an average does not give one person's hours away. With fewer than ten people on it, everyone not named has none. Names are looked up in `directory`, never stored in it. The Internal and External columns show once at least half of the hours are marked.
- `PortalOps.updateBoard('service', …)` counts it again in the browser of whoever holds `service`: when Review service hours opens (the term before too, when it has no board), after every approval, bulk credit or Member Record edit, and for the closed term after a late entry. It saves only a different result, and never when the hours or the family tree (pledge classes) could not be read. A closed term keeps the classes, `owing` and `met` it was saved with, because the directory no longer says who was active or a pledge then; only the ten people, the ties and the total follow. For F26 everyone who pledged that term is left out of the averages and of `owing` and `met`: the pledges' hours came from the Service Chair's sheet as one approved entry each (`sheet_new_brother_total_f26`, a second one `_2` over 24 hours) that counts no events. Whoever has no account yet gets the same entry after signing up.
- The previous term's pending entries (stragglers) stay in the Review service hours queue, marked with their term. Approving one changes the closed term; Standards corrects the roll-over on the Demerits page.
- Bulk credit key `bulk_{nameKey}_{yyyymmdd}` replaces an earlier credit with the same event and date.

## PD hours (per term)

```
pdHours/{term}/{uid}/{id}       { kind (key of settings/pdKinds), kindLabel (as it read when sent), title, hours, requestedHours, date,
                                  photoIds[], vouchedBy, description, name, status: pending|approved|denied, submittedAt,
                                  reviewedBy, reviewedByName, reviewedAt, reviewNote, updatedBy/updatedAt (Member Record edits) }
proof/pd/{term}/{uid}/{photoId} same shape as excuse photos (an offer letter is private: pd holders, admins and the brother only)
settings/pdKinds/{key}          { label, order, hours (0: the brother types them), dated, off, hint }
policy.pd                       { fromTerm: 'S27', hoursRequired: 5, perHourShort: 1 }
pdBoard/{term}                  as serviceBoard, without split, internal and external   -- the finished leaderboard, OpsCore.pdBoard
```
Design and reasons: `specs/2026-12-22-pd-hours-design.md`. The chapter passed the requirement; the bylaws text is still to come, so every number is on Chapter Settings.

- `OpsCore.pdSummary(entries, settings, { pnm, term })` is the only place PD hours are added up. `applies` is false before `fromTerm` (`pdApplies`), so Fall 2026 shows and totals exactly what it did, and false on pledge rules (`pnm`), so every page leaves PD hours out for a pledge.
- `perHourShort` is 1 (owner's decision, December 2026): a brother carries `hoursShort × perHourShort` into the next term together with the service shortfall, in one `rollover` entry whose note names both (`shortfallNote`). 4 of 5 hours is 1 demerit next term.
- Pledges owe no PD hours (the Marshal gives them a PD project of their own), nor does a new brother in the term he pledged: `OpsCore.owesPd` is the list Progress and Credit an event use.
- Extra PD hours erase nothing. PD hours are not on the initiation checklist (`pledgeReadiness`) or on the Pledge dashboard.
- A closed term on Stats shows what Start really carried (`rollover/{next term}/{uid}`), not a new calculation, and says "short" only when that was above 0 or he was a pledge: his status back then is not known. Demerits and Member Record leave the "of 5" and the carry out for people who owe no hours (`owesHours`).
- `pdHours` is not in `PortalOps.DEMERIT_NODES`: it never changes a total. Semester Setup asks for it by name (`requireReadable(all, ['pdHours'])`) when `perHourShort` is above 0.
- **Leaderboard** (`pd-board.html`): the service one over PD hours, with the same rules about who is named (`OpsCore.serviceBoard` and `OpsCore.pdBoard` count them, `js/hours-board.js` shows both). It starts with `policy.pd.fromTerm`. Only brothers who owe PD hours (`owesPd`) are in the averages and in "have all their PD hours", so pledges have no average. `PortalOps.updateBoard('pd', …)` counts it in the browser of whoever holds `pd`: when Review PD hours opens, after every approval, credit or Member Record edit, and for the closed term after a late entry.
- Kinds with `dated: false` (an offer, a job, research, a leadership role) have no day of their own: they are filed on the day they are sent and approving them skips the date check. The others follow the service date rules.
- Bulk credit key: `bulk_{kind}_{nameKey}_{yyyymmdd}`. The same event credited again replaces the first credit. Credited under another kind, the page asks whether to replace the first one (a wrong kind put right) or keep both.
- Taking a pending entry back deletes its photos too (service hours and excuse requests as well).
- Who may send an excuse or service hours is one rule (Active, no status yet, or pledge); PD hours the same without pledges. `PortalAuth.canSubmit` and `canLogPd` say the same on the page: the menu, Home and Stats hide the three forms from everyone else, and a form opened directly says why.

## Pledges

```
pledgeClasses/{id}                          { label, termId, startDate, targetInitiation, time, place, note, overview, project, meetings: { m0 | init: { title, date, order, pay, where } },
                                              links: { l0: { label, url, order } }, ...audit }   -- init is the initiation; overview (the tasks of the semester) and project (the PD project) are plain text
pledges/{uid}                               { classId, startDate, nationalExam: { passed, date, enteredBy }, chapterExam, pinnedAt, initiatedAt, depledgedAt, notes, updatedBy, updatedAt }
pledgeAttendance/{classId}/{meetingId}/{uid} { present, late?, excused?, markedBy, markedAt }   (late only with present true, excused only with present false; neither on an absence: unexcused)
pledgeForms/{classId}/{monday}              { closed, events: { {yyyy-mm-dd}_{nameKey}: { title, date } }, updatedBy, updatedAt }   -- no record: the week is open
pledgeWeeks/{classId}/{uid}/{monday}        { chats: { uid: true | 'exec' }, alumni, events: { key: true }, other, note, diet, sentAt }
```
Design and reasons: `specs/2026-12-27-pledge-page-design.md`. `js/pledge-core.js` (`PledgeCore`) works out what both a pledge's Home and the Pledge
dashboard show; `js/pledge-db.js` reads it for a pledge.
- A weekly form belongs to a week, Monday to Sunday, from the week of `startDate` to the one before the initiation (`PledgeCore.weeks`). It opens by
  itself and stays open; `closed: true` is the only thing that shuts it, and the rules refuse an answer for such a week.
- Each brother and each alumnus counts once in the semester. A chat with somebody on exec is stored as `'exec'`, so it stays one after elections.
- `startDate` is the first of the dates and `targetInitiation` the day of the row `init` (`PledgeCore.classDays`). A new first day is written to the
  pledges of the class who had the old one. A date with a saved roll cannot be removed.
- **Let them in** (Set up) approves a waiting sign-up that asked for Pledge: `PortalOps.saveUser` with the class in the same update. The rules let a
  holder of `pledges` do only that, never for himself. Anything else about an account stays with admins.
- A pledge reads his own class, its forms, his own answers and marks. `pledges/{uid}/notes` is readable by him: no remark about a pledge goes there.
- Deleting an account deletes the weekly forms too, those of every class (`OpsCore.accountDeleteWrites(uid, classIds)`).
- `termId` is the semester of the first day (`PledgeCore.termOf`), whichever semester is running: a class can be made before Start. Every save writes it again.
- A weekly form is saved as a whole, so Send reads all the weeks of that pledge first and saves with a transaction. What was sent from another phone or tab since is
  shown together with what was changed here, and the next press sends both. The draft on the phone holds only the changes (`diff` and `put` in `js/pledge-week.js`). The food answer that was sent last counts.
- Saving a class reads it and its rolls first: it refuses when somebody else changed the class since the form was filled in, or when a date to be removed has a roll by now.

`OpsCore.pledgeReadiness` checks hours, internal hours (and different service events, where a number is asked for), weeks and exams against `policy.service` and `policy.pledge`. A pledge initiated after Start did his hours in the semester
before: the Pledge dashboard and Stats count last term's entries too, from the pledge's `startDate` on, and none dated after `initiatedAt` (`OpsCore.pledgeEntries`). A new class (`save` in `js/marshal-setup.js`) refuses a name whose key already exists.

## Brother updates (member records)

Each semester every brother (active, co-op, abroad) and every pledge sends an update: his status for the semester, an
Early Alumnus request and his info. The math is pure in `ops-core.js` (`mustSendUpdate`, `openUpdateTerm`,
`nextTerm`, `termStartDay`, `isUpdateExempt`, `portalPath`, `updateReturnPath`, `nextStatus`, `statusChanges`, `brotherListDiff`, `listText`, `formulaLike`, `listNameMatches`, `earlyAlumEntries`, `duesStatusFlag`, `termDuesCharge`, `gradTermFromText`,
`gradText`, `updateCounts`, `updateNotSent`, `earlyAlumRequests`, `statusesToApply`, `startStatusChanges`, `startCarryUids`, `windowState`, `accountDeleteWrites`, `earlyAlumApproved`, `adminsAfter`, `alumniBeforeGrad`, `earlyAlumDecision`, `sheetCell`, `httpsUrl`, `linkedinUrl`, `resumeBankRows`, `namesAgree`). `members` is the capability
("Member records").

```
memberRecords/{uid}       { gpa (number 0 to 4), phone, personalEmail, schoolEmail, birthday 'YYYY-MM-DD',
                            updatedAt, updatedBy (the writer's uid),
                            source ('update-S27', 'officer-update-S27', 'form-F26-import') }
                            -- PRIVATE: only the brother, members holders and admins read it
memberProfiles/{uid}      { major, minor, gradTerm 'S28', bio (<= 1000), linkedin 'https://www.linkedin.com/...',
                            societies (<= 1000), resumeUrl 'https://...' (<= 500, only while resumeBankOk is true),
                            resumeBankOk (boolean), updatedAt, updatedBy (the writer's uid),
                            source (as above, or 'resume' and 'officer-resume' from the resume card) }
                            -- every approved member reads it (Family Tree card, Resume bank); .indexOn resumeBankOk
memberPhotos/{uid}        { data: 'data:image/jpeg;base64,...' (<= 90000), w: 192, h: 192, bytes, createdAt, by (the writer's uid) }
                            -- the family tree photo's shape and limit, kept apart so listing profiles downloads no photo
updates/{term}/{uid}      { status: active|coop|abroad|alumnus, away: { where, org, leaveDate, returnDate, distance },
                            earlyAlum (true: he asks for Early Alumnus), submittedAt (required),
                            statusAt (when his status answer last changed: kept when he sends the same status again) }
updateMarks/{term}/{uid}  { enteredBy, enteredByName, enteredAt,                    -- an officer filled it in for him
                            appliedAt, appliedBy, appliedByName, appliedStatus,     -- his status was applied (Apply, or an admin's Start)
                            brotherList: { sentAt, sentBy, sentByName,              -- the last send
                                           fields: { major|minor|graduation|phone|schoolEmail|personalEmail: value sent } } }
                                           -- fields: every field written this term, the last value of each
updateWindows/{term}      { opensAt 'YYYY-MM-DD' (required), opensAtMs (number, required), closesAtMs (number),
                            createdBy, createdByName, createdAt }
earlyAlum/{term}/{uid}    { requestedAt, decision: approved|denied, meetingDate 'YYYY-MM-DD' (both required),
                            decidedBy (the writer's uid), decidedByName, decidedAt,
                            feeChargeKey ('earlyalum_{term}', or 'earlyalum_{term}_2' when that key is taken), duesReversalKey }
```
- Every node lists its fields; the rules refuse any other field. Short text is at most 200 characters. `updatedBy`,
  `by` and `decidedBy` must be the uid of whoever writes them.
- A blank field is removed (written as `null`). An empty string is also accepted for `birthday`, `gradTerm`,
  `linkedin`, `resumeUrl` and the away dates, so a blank form field never refuses a whole send. GPA has no blank: remove it.
- **The window.** The rules cannot read a date string, so `opensAtMs` is the opening moment in ms. A brother may write
  his own `updates/{term}/{uid}` only while `opensAtMs <= now` and (`closesAtMs` is missing or `now < closesAtMs`), by
  the server clock. That is the same test as `OpsCore.mustSendUpdate`, so a brother the takeover sends to the update
  page can always send it (`scripts/rules-check.js` checks that they agree). The takeover and the update page use the
  server's clock too (the phone's clock plus `.info/serverTimeOffset`), so a phone set a day ahead changes nothing.
  Opening the next term's window writes the previous one's `closesAtMs` in the same update, so a window stays open
  until the next one opens. A `members` holder or an admin can write an update at any time.
  Semester Setup's **Brother updates** card (admins and `settings` holders) opens the window for the term after the
  current one only (`OpsCore.nextTerm`; **Opens on** defaults to today in the month before the term's first day
  (`OpsCore.termStartDay`), else that first day, and is filled only while it holds the day the page put there; the
  button stays off until the windows are read; once the term has a window the card shows its stored `opensAt` and the
  button becomes **Change the opening day**, whose confirm warns when a later day would stop an open window; opening
  at once before the season while another window is open asks first, because that window closes for good), through
  `PortalMembers.openWindow`. Moving a window that has not opened yet also moves the closing time of the window it was
  set to close; a closing time already passed is never moved, so no window opens again. So a term's window must be opened before Start: once the term has started, no
  page opens it, and the Brother updates screen (newest window older than the current term) names the next term's
  window as the one to open. Its line names the newest window (`OpsCore.termName`) and its state
  (`OpsCore.windowState`: open now, not open yet, closed, or times that cannot be read, never "closed" for those)
  and how many have sent (`OpsCore.updateCounts`). A `settings` holder without `members` (or admin) cannot
  read `updates/{term}`, so the count says it cannot be read; members holders and admins see it. When
  `updateWindows` itself cannot be read (the read is refused, for example when the rules are missing), Open the window is off and the line says why.
- **The takeover** (`requireAuth` in `js/auth.js`): on every page that is not exempt (`OpsCore.isUpdateExempt`: the
  update page, sign-in, pending, the voting pages, Officer help, and the live-event pages, the Event timer and Attendance, whatever
  the query; checked before anything is fetched, so the voting pages never load `ops-core.js`; `auth.js`
  `UPDATE_EXEMPT_PAGES` holds the same list), for an account whose `users/{uid}` record holds a status (one with none
  is not asked, though `getUserProfile` calls it active), it reads `updateWindows` and the server clock, picks the
  newest open window (`OpsCore.openUpdateTerm`) and, for a brother it asks, his `updates/{term}/{uid}` (a pledge is asked by the button on his Home, never taken). When
  `OpsCore.mustSendUpdate` says so it calls `location.replace('/portal/update?return=' + encodeURIComponent(path))`.
  Any error, refused read, junk value or a wait over 4 s lets the page load. Pages without `ops-core.js` load it on demand
  with the page's own `?v=` (read from its `auth.js` tag). The update page follows `?return=` only to a portal page on
  this site (`OpsCore.updateReturnPath`: `OpsCore.portalPath`, never the update page itself; the sign-in page's
  `?redirect=` goes through `portalPath` too). If it cannot load, or the database refuses his send, it says so, offers
  "Go on to the portal" and sets `sessionStorage['updateSkip:' + uid]` to `{ term, at }` (`PortalAuth.letThroughUpdate`:
  the open term, or null when the page could not read the window, and the time): that tab is not sent back for that
  term (any term when it is null) for 12 hours; after that, for another term, or in a new tab, he is asked again. A field he typed wrong is named and does not let him through
  (`PortalMembers.send` marks it `err.field`). The page's own checks (no status, a blank away detail, a half-typed
  date) show the message right above that field, tied with `aria-describedby`, and bring it into view; photo messages
  show under the photo. `scripts/takeover-tests.js` and `scripts/update-page-tests.js` pin all of this.
- **Officer marks** live in `updateMarks`, not in the update, so a brother's own save of `updates/{term}/{uid}` can
  never wipe them. A brother reads his own marks and never writes them.
  `enteredBy`, `appliedBy` and `brotherList/sentBy` must be the writer's uid or keep the value already stored, and
  `brotherList/fields` must hold at least one field.
- **Who writes these nodes** (nothing else in the code does):
  - `PortalMembers.send` (`portal/js/members-db.js`, the update page): `memberRecords`, `memberProfiles`,
    `memberPhotos`, `updates/{term}/{uid}` and, when an officer sends, the `enteredBy` marks;
  - `PortalMembers.saveResume` (the resume card on the Resume bank and the update page): `resumeUrl` and `resumeBankOk` of
    `memberProfiles`, always both in one update;
  - `PortalMembers.openWindow` (Semester Setup): `updateWindows`;
  - Delete on User Management (`OpsCore.accountDeleteWrites`): removes `memberRecords`, `memberProfiles` and
    `memberPhotos`;
  - the Brother updates screen (below): `earlyAlum`, the `applied*` marks (Apply) and the `brotherList` marks;
  - an admin's Start on Semester Setup: the `applied*` marks (see Term rollover).
  `send` cleans every field and names a bad one before it writes anything (`err.field`), writes only what changed,
  writes the photo only when it changed, and adds the `enteredBy` marks only when an officer sends and an update of that term is sent or stored. A major, minor,
  phone or email that starts like a spreadsheet formula is refused (`OpsCore.formulaLike`: the first visible
  character is `=`, or it starts with `+`, `-` or `@` and then either a `(` comes first after the signs and spaces,
  or the value holds anywhere a character other than digits, spaces and ASCII punctuation, such as a letter or an en
  dash; `+1 (803) 555-0199`, `-5` and a lone `-` are fine), the same test the Brother List script makes. A GPA typed
  with a comma (`3,5`) is read as 3.5. LinkedIn is stored as `https://www.linkedin.com/...`: an `m.` or country host
  (such as `uk.`) becomes `www.`, because the rule takes only `linkedin.com` and `www.linkedin.com`; the card and the
  bank still show an older value on any `linkedin.com` subdomain (`OpsCore.linkedinUrl`). `send` also stamps
  `statusAt` on an update with a status: the stored `statusAt` (or the stored `submittedAt`) when the status is the
  same as the stored update's, else now, so re-sending only to fix a company name does not make an old answer new
  again.
- **The update page** (`update.html`, `js/update.js`) fills the form from `PortalMembers.load(uid, term, { strict:
  true })`: a refused or failed read shows that the page cannot load (and lets him go on), never a blank form that
  Send would then write over his stored values. It remembers every box as loaded and Send sends only the boxes that
  differ, so a value saved meanwhile by an officer, the import or another tab stays. His answer for the semester
  (status, away details, Early Alumnus request) goes whole, only when it changed or none is stored
  (`OpsCore.mustSendUpdate`). `send(uid, term, parts, me, loaded)` refuses the whole Send (`err.stale`, nothing
  written) when that answer is sent and the stored one's `submittedAt` is not the one the page loaded: "Your update
  was saved again since this page opened ... Reload the page to see it. Nothing was saved." A send with nothing
  changed writes nothing ("Nothing changed, so there was nothing to send."). So `submittedAt` and `statusAt` change
  only when his answer changes. An officer's correction of only the contact details, profile or photo leaves them as
  they are, but writes the `enteredBy` marks when an update is stored for that term.
  A **Go to voting** link sits at the top, outside the form. Alumni are not asked and have no menu entry; they reach
  the page only by its address. Reads that have not answered after 10 seconds (`LOAD_WAIT_MS`, a dropped connection)
  show the same cannot-load state and let him go on (for any term when the window was not read yet); a load that
  answers later still shows the form. The resume card on it (below) is no part of the form or of Send. With no update
  open the page shows its message and that card. While the card is saving, or after something went wrong in it, Send sends the
  update but does not leave the page.
- **The resume card** (`js/resume-card.js`, `ResumeCard.mount`): one member's resume, at the top of the Resume bank and on
  the update page (with `?uid=` the card of that person). It reads `memberProfiles/{uid}` and saves by itself, at once.
  Upload and Replace: the page checks the file (5 MB at most, and it starts with `%PDF-`; the type a phone gives is not
  asked), the regent@ script keeps it (`RegentMail.saveResume`; `apps-script/RegentResumes.gs`) and answers its link, and
  `PortalMembers.saveResume` writes the link with the OK. "Saved" is said only after both. When the database does not save,
  the card says that the file is uploaded and not in the bank yet; pressing again puts it into the same file. Remove goes
  the other way round: first `resumeUrl: null` and `resumeBankOk: false`, then the script ends the sharing and moves the
  file to the trash. When the script fails, the card says that the file may still be in the chapter Drive and keeps
  **Remove**, until the page is reloaded: nothing in the database remembers it, so leaving the page asks first. There is
  no tick: uploading is the OK, and the card says who can open it before a file is picked. A script without these actions:
  "Resume uploads are not set up yet." `scripts/resume-card-tests.js` pins all of this.
- **Resume bank.** A resume link is kept only while `resumeBankOk` is true. The test sits on the whole profile
  (`memberProfiles/{uid}` `.validate`), because a removed field runs no rule of its own: setting it to `false` or
  removing `resumeBankOk` (`null`) while a link is stored is refused, for officers too, so both go in one update.
  `PortalMembers.saveResume` refuses a resume link that `OpsCore.httpsUrl`, and the update a LinkedIn link
  that `OpsCore.linkedinUrl`, would not show (a port, a user name, a backslash, a host with an underscore, an accent
  or a trailing dot), so a saved link is a link the card and the bank show. A link pasted before uploads existed stays
  and opens as before; an older one that would now be refused can still be replaced or removed.
  The Resume bank page (`resume-bank.html`, `js/resume-bank.js`; every approved member, pledges included, never a
  pending sign-up: `PortalAuth.isMember`; it is in everyone's Chapter menu and on Home)
  has the resume card at the top, whatever the list below it does, and reads the list again when the card has changed the
  bank. It reads `memberProfiles` through the `resumeBankOk` index (`equalTo(true)`) and the directory, and lists
  `OpsCore.resumeBankRows`: only `resumeBankOk === true` with an https link (`OpsCore.httpsUrl`) and a name in the
  directory; name, major, graduation (`OpsCore.gradText`), LinkedIn (`OpsCore.linkedinUrl`: linkedin.com or a
  subdomain) and the resume link, opened in a new tab with `rel="noopener noreferrer"`. Never a phone, an email, a
  status or a bio. Every value goes in as text. `scripts/resume-bank-tests.js` pins it.
- **On the Family Tree card.** A tree member's card shows his profile over the tree's values
  (`FamilyTreeCore.cardView`, below under Family tree).
- **Early Alumnus.** His request is `updates/{term}/{uid}/earlyAlum: true`. `earlyAlum/{term}/{uid}` is written at
  the decision: a denial by `members` holders or admins, an approval only by admins or holders of both `members` and
  `finance`. Approving writes money, so a `members`-only approval is refused even when it is written without the
  ledger entries. After that only an admin may change or delete it. The approval's ledger entries also need `finance`
  (or admin): one refused path refuses the whole update. So the page offers Approve to admins and to holders of
  `members` and `finance`, and Deny to admins and `members` holders.
- **The Brother updates screen** (`brother-updates.html`, `js/brother-updates.js`; admins and `members` holders,
  "Brother updates" in Officer tools) works on the newest window's term. It reads that term through
  `PortalMembers.loadTerm`, whose `denied` list names every part it could not read: a refused read shows a plain
  "cannot be read yet" line, never a count or a list. Tabs: Status (the status changes, the Early Alumnus requests,
  everyone's status), Sent (the newest first), Not sent yet and Brother List; Refresh (`refresh`: everything read again, the tab, the search and typed meeting dates
  stay, the Brother List is worked out again; **Check the Brother List again** does the same); Export to Excel (every update with his info; `OpsCore.sheetCell` puts an
  apostrophe before text that starts with `= + - @`).
  - Status changes: before the term starts, exactly the changes Start applies (`startStatusChanges`, the Start
    preview's list: one already applied or older than a later change by hand is left out), nothing to do on the page.
    Both lists need `statusHistory`; a holder who cannot read it (`members` alone) is told they cannot be listed with
    his access. An update that makes him Alumni in or before the graduation term on his profile
    (`alumniBeforeGrad`) gets a warning chip and the same note as the Start preview.
    While it is the current term, `statusesToApply`: an update (the earlier of its `statusAt` and its `submittedAt`,
    so a `statusAt` typed into the database or set by a wrong clock never beats a later change by hand) or an Early
    Alumnus approval (its `decidedAt`) dated after his last `statusHistory` entry and after `updateMarks appliedAt`, so
    an old answer never undoes a change an admin made by hand; a passed graduation waits for Start. Apply is admin only:
    `PortalOps.saveUser(uid, { status }, me, extra)` with `extra` = `updateMarks/{term}/{uid}/appliedAt, appliedBy,
    appliedByName, appliedStatus`, all in saveUser's one update.
  - A tab can stay open for days. Before the confirm and again before the write, Apply reads his
    `users/{uid}/status`, `statusHistory/{uid}`, `updateMarks`, update and Early Alumnus decision again and recomputes
    the change; a decision reads `earlyAlum/{term}/{uid}` and his update again. Both also call `PortalOps.requireSameTerm`
    (a tab opened before Start and used after it would decide by the old phase), and a decision that writes money
    reads his `ledger/{term}/{uid}` again after the confirm (a payment recorded while the confirm was open would
    otherwise have his now paid dues reversed). When any of it differs from what the page showed, nothing is written:
    "His status changed since this page loaded. Reload the page." (or "His Early Alumnus request or decision changed
    ...", "His {term} charges or payments changed since this page read them. Reload the page."). After a good write a failed reload says it was saved.
  - Early Alumnus decision: `OpsCore.earlyAlumDecision` builds `earlyAlum/{term}/{uid}` and the ledger entries of that
    term only (the reversal of his unpaid chapter dues `dues_{term}`, never a fee named "... dues", which the confirm
    names as staying; the fee under `chargeKey`, none for a $0 fee, due 30 days after the later of the decision and
    the term's first day, Jan 1 or Aug 1, so a decision made before the term starts is not late when the Treasurer
    first sees it), each with
    `createdBy`, `createdByName` and `createdAt`, from his ledger read for sure (`loadTermFacts` +
    `requireReadable(all, ['ledger'])`). It throws on a bad input, a meeting date after today, a second approval or
    a second fee; the page shows the message and writes nothing. When an admin approves in the current term his status
    (Alumni) goes in the same update through `saveUser`'s `extra`; anyone else's approval leaves it to an admin's Apply,
    and before the term starts Start applies it. When his dues stay charged (`duesKept`: paid on or carried) nothing is
    reversed and the page says "Dues already paid: reverse the payment and the charge on the Treasurer page, then
    refund or record it." The confirm names what the reversal removes (what he owed, late fees included). An admin may
    change a decision: approved to denied reverses the unpaid fee in the same update (refused while anything is paid or
    carried on it); his dues stay reversed (read from the ledger) and his status is set on User Management. When he
    has no `dues_{term}` charge at all in the current term (`noDuesCharge`: approved before the dues were charged,
    and Charge dues leaves out an approved Early Alumnus), the confirm and the line after say to charge his dues on the Treasurer page.
  - Brother List ("Changes for the Brother List"), read when the tab is first opened, never automatic. The page asks
    the RosterGateway Apps Script (`portal/apps-script/RosterGateway.gs`, through `PortalRoster` in `js/roster.js`)
    for its version first: below 2 (or an "Unknown action" reply) it says "The Brother List script needs the new
    version (owner step)." and asks nothing more. Then `rowsFor` (in parts of at most 200) with the roll numbers of
    the brothers who sent an update, each as `OpsCore.rollKey` (its first number). Pledges are left out; a sender with
    no roll number, a roll the list cannot hold (over 6 digits), or a roll another portal account also has (sender or
    not) is listed as not matched and never sent. For each matched row `OpsCore.brotherListDiff(record, profile, row)`
    lists the cells that differ (his values as `OpsCore.listText`: one line, invisible characters dropped), each with
    a box ticked by default; when the row's name is not his (`OpsCore.listNameMatches`: neither last name is in the
    other name, as with a mistyped roll) the row is flagged and its boxes start unticked. A roll on 0 or 2+ rows of
    the list is listed as not matched. "Update Brother List (N selected)" confirms, then sends the ticked cells with
    `updateRows` (in parts of at most 200), each with `from` (what the page showed) and the row's `name`: the script
    writes a cell only when the row still has that name and the cell still shows `from`, so a cell changed since
    comes back `changed since` and a row whose name changed writes nothing. Each cell shows its result; besides
    `updated`, `same`, `changed since`, `no column` and `bad value` (empty, too long, more than one line, or
    `formulaLike`), a cell that holds a formula comes back `formula` ("A formula on the Brother List: not written":
    change it there by hand) and one the Sheet refuses (a validation rule, a protected range) comes back `refused`
    ("The Brother List refused it: not written"); neither stops the other cells. A part that fails keeps the
    script's message in the status line. Then the page reads the rows again (`rowsFor`) and counts a cell as written only
    when the Brother List shows the new value (`OpsCore.sameListCell`): a locked tab makes the script say `updated` for a
    cell that did not change. Then one update writes `updateMarks/{term}/{uid}/brotherList` sentAt,
    sentBy (the officer) and sentByName of this send and
    `fields/{field}` = the value written, field by field, for each brother with a cell written, so the fields of an
    earlier send stay. A brother with nothing left to change and a mark is listed as already sent ("Last sent ...");
    one who edits again later shows only the new differences. Sheet values are escaped.
    The script answers only admins and `members` holders (it reads the caller's own `users/{uid}` with his token) and
    returns contact details only for portal accounts' roll numbers; see `portal/apps-script/README.md`.
  - The Treasurer page flags brother dues charged to a status that no longer pays them (`duesStatusFlag`): a chip
    "Charged dues, now Co-op", a note on what to do, and the Balances filter "Dues to fix". It reads no new node.
- An approved member (not a pending sign-up) may write his own record and profile but never delete the whole node;
  he may remove his own photo. Delete on User Management (admin) removes `memberRecords/{uid}`, `memberProfiles/{uid}`
  and `memberPhotos/{uid}` with `users/{uid}` and `directory/{uid}` in one update (`OpsCore.accountDeleteWrites`); his
  ledger, attendance, status history and semester updates stay, and the confirm says so. For a member (not a
  pending sign-up) the page then asks the regent@ script to remove the resume file (`RegentMail.removeResume`), also when the
  profile holds no link: a file can be left in the Drive without one. The delete never waits for that, and the admin is told
  when it fails. Before the confirm it reads `ledger/{current term}/{uid}` (after `requireSameTerm`) and refuses while a balance is
  left there: every Start would carry it on (`closingWrites`), and the Treasurer page lists only people in `directory/`.
- **The Fall 2026 form import** ran once (2026-12-21: 67 brothers), and its page and code were removed after it; git
  history keeps them. The records and profiles it wrote still say `source: 'form-F26-import'`; no code reads that
  value. The resume links it stored are files in the old chapter Gmail's Drive, so that account must stay
  (`exec-handover.md` → Owner-only steps).
- **Live (published 2026-12-16).** These seven nodes went live together with Phase 7 (below), with one
  `scripts/publish-rules.sh` run that named every changed top-level node; the script reported that the live rules
  match the file:

  ```
  scripts/publish-rules.sh "users,settings,terms,imports,ledger,adjustments,proof,memberRecords,memberProfiles,memberPhotos,updates,updateMarks,updateWindows,earlyAlum"
  firebase database:get "/.settings/rules"
  ```

  A later change names only the nodes it touches, for example
  `scripts/publish-rules.sh "memberRecords,updates"`. The pages still treat a refused read as "nothing there" (never
  lock a brother out): brothers are not asked, the Brother updates screen says the updates cannot be read yet, the
  import says the member records cannot be read yet, Open the window is off, and Semester Setup holds Start.

## Bookkeeping

```
changeLog/{term}/{push, or a fixed key for emails}   { type, where, detail, by, byName, at }   -- F26 holds old `sheetSync` rows from the retired refresh
```

## Rules summary

| Node | Read | Write |
|---|---|---|
| users | admin; holders of finance, attendance, standards, service, pledges (not `pd`, `settings`, `tree` or `members` alone); self | self while pending/new; admin (validate: self cannot set positions/perms/status). Since Phase 7 (live 2026-12-16) a self-write may hold only `email` (his own sign-in email), `name`, `rollNumber`, `createdAt` (text, at most 200 characters each), `role` 'pending', `status` 'pending' and `requestedStatus` (active, pnm or alumnus); any other field is refused. `setAdmin` is never stored, admins included |
| directory, events, settings, terms, portalLinks | every non-pending member | attendance/settings/service/finance holders as noted. `settings/mode`, `sheetPolicy`, `sheetAliases`: nobody (`.write: false`, Phase 7, live 2026-12-16). `settings/positions`: admin and settings holders, and only an admin may change a position's `settings`, `standards`, `tree` or `members` capability, including by deleting it or replacing the position's `perms`. `terms`: one term at a time; admin, and settings and finance holders while it is not closed: they never delete one, and once it is closed only an admin changes anything in it (a term's `policy` is written once, by the update that closes it). `events/{term}`: admin, attendance, standards |
| attendance | admin; attendance, standards, settings, finance holders | attendance, standards |
| myAttendance, excuses, adjustments, rollover, standing, ledger, service | officers per domain; **self reads own subtree** | officers; self may create, change and take back pending excuses/service entries. `service`: not once the term has `finalizedAt`, then only `service` holders and admins |
| serviceBoard/{term} | every approved member, pledges too | admin, `service`. The finished leaderboard only: ten places, classes of three people or more, no other child |
| pdBoard/{term} | every approved member, pledges too | admin, `pd`. As serviceBoard, without the internal and external hours |
| pdHours | admin, `pd`, standards, settings; self reads own | admin, `pd`; self while pending (active only, no pledges) and until the term has `finalizedAt`. Hours 0 to 24 |
| minutes | every approved member but a pledge (status or old role `pnm`), and admins | admin, attendance, one meeting at a time; only an admin deletes. Addresses must be http(s) |
| minutesDrafts | admin, attendance | the same |
| excuses | **Standards + admin only** (every exec position holds standards); self reads own | self while pending (active or pnm), Standards |
| excuseFlags | attendance, standards, finance, settings; self | self may set/clear `pending`; Standards sets the ruling |
| proof/excuse, proof/service, proof/pd | Standards / Service+Marshal / `pd`; self (admin always) | self creates (≤ 400k chars, JPEG data URL; base64 characters only after the prefix) or deletes own; admin clears a term |
| statusHistory | officers; self | admin, append-only; pledges holders one line when they let a pledge in |
| changeLog | admin, finance, attendance, standards, pledges, settings (it names demerits, buy-outs and excuse rulings) | add-only for everybody, admins included: a new line, signed by its writer (`by`), from an admin or a holder of any capability but `tree`. Nothing is changed, deleted or cleared |
| portalLinks | every member | admin |
| familyTree/members, photos, meta | every approved member | admin or `perms/tree` (exec by default); members may not hold `status` or `note`; name ≤ 80, roll a number, LinkedIn URL only; photo ≤ 90k chars JPEG data URL |
| familyTree/private | the exec board: admin or `perms/tree` (chairs do not have it) | admin or `perms/tree`; `status` resigned or removed, `note` ≤ 1000, nothing else |
| familyTree/history | officers (same as private): before/after copies hold standing | admin or `perms/tree`, append-only |
| memberRecords (GPA, phone, emails, birthday) | **the brother, `members`, admin only**; no other brother | the brother (approved; never the whole node deleted), `members`, admin |
| memberProfiles, memberPhotos | every approved member | the brother (approved), `members`, admin; profile: never the whole node deleted by the brother, and a resume link only while `resumeBankOk` is true (checked on the whole profile) |
| updates/{term}/{uid} | the brother, `members`, admin | the brother while `updateWindows/{term}` is open by the server clock, `members`, admin |
| updateMarks/{term}/{uid} | the brother, `members`, admin | `members`, admin |
| updateWindows | every approved member | admin, `settings` |
| earlyAlum/{term}/{uid} | the brother, `members`, admin | a denial: `members`, admin; an approval: `members` and `finance`, or admin; once a decision is recorded, admin only |
| site/rush | **anyone, signed in or not** (the public rush page reads `/site/rush.json` over plain HTTPS, about 1 KB) | admin only (Admin → Website, `portal/site-admin.html`). Text only. Validated children: isOpen (required), nextSemester ≤ 60, rushTitle ≤ 80, subtitle/ctaLine ≤ 200, rushLinkUrl/interestFormUrl `https://` ≤ 500, heroAlt ≤ 200, updatedAt, events/0-9 {title (required) ≤ 80, detail ≤ 160, inviteOnly}. Never personal data: no names or emails. `RUSH_DATES.asOf` (`js/rush-config.js`) reads it: `nextSemester` may be empty, and a semester whose rush is over counts as empty, so the next one, worked out from the date, takes its place. |
| site/rushPictures | **anyone, signed in or not** (the rush page fetches `/site/rushPictures.json` only while rush is open) | admin only, written in the same update as site/rush. hero and events/0-9 (same index as site/rush/events), each a full JPEG data URL ≤ 100k chars. Closing rush needs no cleanup: a closed page never downloads them. |
| site/stats | **anyone, signed in or not** (the public pages read `/site/stats.json`, under 1 KB) | admin, `members`. Totals only, each a number in a sane range (activeMembers 20 to 1000, brothersAllTime 500 to 5000, serviceHoursSince2026, serviceHoursLatest, averageGpa 2 to 4), `serviceHoursLatestTerm` a term name, `updatedAt`; any other child is refused. |
| ledger entries | | never overwritten (`!data.exists()`), must carry createdBy = auth.uid. The whole-term `.write` (`ledger/$termId`) was removed in Phase 7 (live 2026-12-16), so an admin cannot delete a whole term |
| adjustments entries | | admin, standards, finance. Append-only like the ledger (Phase 7, live 2026-12-16), a new key only (`adjustments/$termId/$uid/$id` with `!data.exists()`); no overwrite or delete, admins included. Like a ledger entry, each must carry `points` (a number), `createdAt` and `createdBy` equal to the writer |
| pledges, pledgeClasses | pledges, standards, settings holders; self reads own pledge; a pledge reads the own class | pledges |
| pledgeAttendance | pledges, standards holders (not settings); self reads own marks | pledges |
| pledgeForms | admin, pledges, standards; a pledge of that class | admin, pledges |
| pledgeWeeks | admin, pledges, standards; self | self, for a week that is not closed, while he is a pledge of that class; an admin only deletes |
| users, directory, statusHistory: a waiting sign-up that asked for Pledge | as above | also pledges, only into `pnm`, never himself |
| ledger/{term}/{uid} of a pledge | also pledges, while his status is `pnm` | as above |
| sessionByCode/{code} | every approved member but a pledge, one code at a time | admin |
| sessions/{id} | what the voting page shows (`meta`, `currentPollIndex`, `pollOrder`, `roster`, the poll's own fields, `hasVoted`): every approved member but a pledge. Whole polls, `votes`, `progress`, `aggregation` and `connectedBrothers`: admin; self reads the own vote and the own place in the room | admin; the rows below. Pledges, waiting sign-ups and accounts without a record can neither find, read nor join a session |
| votes / hasVoted / progress | as above | self, only `status === 'active'` (or an old record without a status, never a pledge or a waiting sign-up), in a session that exists. A `.validate` refuses any value once the session's `meta/status` is `ended`, admins included (secret ballot: End session deletes them all) |
| votes/{uid}/vote | as above | one choice, or `{ name: choice }`: a text of 1 to 220 characters (with a name: name and choice together) without line breaks, tabs or other control characters, or a score from -2 to 2. The text becomes a database key when the poll closes, and Firebase takes 768 bytes for a whole path: 220 characters always fit, a longer one could stop the poll from closing. Session control takes choices of up to 150. The row holds `vote` and `votedAt`, nothing else; `hasVoted` only `true`. By name only where the poll has `candidates` (elsewhere it would hide the real counts on the result page). In a scored poll (`ranked`, `rush_prelim`) only scores under a name |
| connectedBrothers/{uid} | admin; self | admin; self, every approved member but a pledge, in a session that exists |
| sessionHistory | admin | admin |
| timers/active | anyone signed in | admin, role `rush_chair` |
| newsletters | **anyone, signed in or not** (the public newsletter page) | admin |
| meta | every approved member, pledges too | admin |

## Numbers on the public pages (site/stats)

The active members, brothers since 2011, service hours and average GPA on Home, Brotherhood, Service and Sponsors come
from the portal. `PortalOps.updateSiteNumbers` counts them with `OpsCore.siteNumbers` and saves the totals to `site/stats`.

- **When:** Home runs it for anyone with the `members` capability (every exec position) or admin, at most once in 20
  hours (`updatedAt`). Admin → Website → **Update now** runs it at once. If any read is refused or the counts look wrong
  (under 20 actives), nothing is saved.
- **Active members:** directory status `active`. New initiates count; pledges, co-op, abroad and alumni do not.
- **Brothers since 2011:** the highest roll number in the family tree and the directory. A jump of more than 50 is a typo and is ignored.
- **Service hours since January 2026:** approved hours of every term from F26 on, plus 911.5 for Spring 2026, which was
  before the portal (`SITE_HOURS_BEFORE`). It adds up, so a new term does not reset it. Service also shows the newest term
  with at least 250 approved hours by itself.
- **Average GPA:** actives with a GPA on file, one decimal, and only when there are at least 20 of them.
- **Public side:** `js/site-stats.js` shows its typed values first, then the saved ones (brothers rounded down to 10 and
  hours to 50, with a plus sign). The typed values stay as the fallback. The K-12 student count is typed only.

Tests: `portal/ops-tests.html`, `scripts/site-numbers-tests.js`, `scripts/rules-check.js` (section 11).

The roles `standards` and `regent` are in no rule: whoever holds one of those positions is an admin (`OpsCore.ADMIN_POSITIONS`), and the capabilities do
the rest. `roster`, `rosterByName` and `imports` have no rule either, so nobody reads or writes them. `scripts/publish-rules.sh` lets their live rules go
only once they are empty (`RETIRED` in the script). Tests: `scripts/rules-check.js` (sections 16 to 20), `scripts/vote-rules-tests.js` (a whole vote on the real
pages under these rules), `scripts/publish-rules-tests.js`. Written on 2026-12-30: the votes, sessions, terms, finalized and change log rows above hold
only once the file has been published.

## Locked nodes (Phase 7)

The rules hardening (Phase 7) is **live (published 2026-12-16)**. It changed the top-level nodes `users`, `settings`,
`terms`, `imports` (gone since), `ledger`, `adjustments` and `proof`, and went out in the same publish as the seven Brother updates
nodes (combined command in Brother updates → Live, above). The live rules matched the file afterwards.
`node scripts/rules-check.js` checks that every change below is in the file.

| Change | Why | Live |
|---|---|---|
| Sign-up self-writes (`users/$uid`): a user writing his own missing or pending record may write only `email` (equal to `auth.token.email`), `name`, `rollNumber`, `createdAt` (text, at most 200 characters), `role` 'pending', `status` 'pending' and `requestedStatus` (active, pnm or alumnus). Any other field is refused (`$other`); admin writes are as before | The rules let a new sign-up write his own record while it is pending. Without this he could store any field, a very long text or someone else's email there, and admins read that record on User Management. Approval already keeps only the sign-up fields (`OpsCore.pendingBase`); the rule now refuses the rest when it is written | live 2026-12-16 |
| `users/$uid/setAdmin` is never stored (`.validate: false`, admins included) | `setAdmin` is an instruction in an admin's save (Make admin, Remove admin), never data. `saveUser` drops it; a stored one would only confuse | live 2026-12-16 |
| Capability guard on `settings/positions/$pos/perms/{settings,standards,tree,members}`: only an admin may change them (`newData.val() === data.val()` otherwise; a `false` where nothing was stored also passes, so a settings holder can still add a position or save the table after a new capability is added). The same comparison sits on `settings/positions/$pos` itself, because `.validate` does not run on a node that ends up empty: deleting one of the four keys, deleting a position's whole `perms` or replacing it is refused too. Every other position field stays with settings holders | `settings` opens Chapter Settings and terms, `standards` opens excuse reasons and photos, `tree` opens family tree standing, and `members` is the member records capability (brother updates). The Treasurer and the Technology Chair hold `settings` without being admins, so without the rule they could give any position those capabilities, or take one away (and a deleted key brings back its default, such as the Scribe's `tree`). A non-admin can still delete a whole position (nothing is left to validate; a default position then comes back with its default capabilities). Accepted: a page save is logged in `settings/history` (a console write is not), and a position's capabilities reach a brother only when an admin saves him on User Management | live 2026-12-16 |
| `settings/mode`, `settings/sheetAliases` and `settings/sheetPolicy` become `.write: false` | All three are retired with the sheet. `sheetPolicy` keeps Fall 2026's own numbers (the 12 hour service change is already written): changing or deleting it changes F26 totals | live 2026-12-16 |
| No whole-term ledger write (the `ledger/$termId` `.write` is removed) | It let an admin delete a whole term of money records in one write. Entries stay append-only | live 2026-12-16 |
| `adjustments` append-only like the ledger: a new key only, no overwrite or delete (`adjustments/$termId/$uid/$id`); readers and writers as before (admin, standards, finance; the buy-out writes `buyout_{n}`) | Demerit changes are fixed with a counter-adjustment, never edited. On the live rules an officer could overwrite or delete one from the console | live 2026-12-16 |
| Each adjustment must carry `points` (a number; negative is a credit), `createdAt` and `createdBy` equal to the writer (`adjustments/$termId/$uid/$id/.validate`, the ledger's check) | Adjustments can no longer be removed, so one signed as another officer, or a bare number that Standards Board shows as "undefined", would stay for good | live 2026-12-16 |
| A term's saved policy (`terms/$termId/policy`): a non-admin may write it only where none is stored, and only in the update that closes the term (the new `status` is 'closed', the old one was not). Admins as before | `OpsCore.termSettings` uses `terms/{term}/policy` before `settings/sheetPolicy`, so a settings or finance holder could change F26's numbers through it even with `sheetPolicy` locked, and change any closed term's numbers after it closed. Semester Start (admin, or the Treasurer with finance and settings) writes it once in the closing update and still passes. The rest is covered by the `.write` on each term (see terms above): a non-admin cannot delete a term, or change or delete anything in a closed one. Still possible: closing a term and writing its policy in one console update | live 2026-12-16 |
| Photo `data` in `proof/excuse` and `proof/service` must match `/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/`, at most 400,000 characters; photo id keys as before | The pages already refuse to show anything else (`PortalPhotos.isPhotoData`, the same pattern); now the database refuses to store it | live 2026-12-16 |

## Chapter minutes

```
minutes/{term}/{id}        { title, date, type, eventId, place, start, end, present, active, slidesUrl, shareSlides, dates[]: { day, text },
                             links[]: { label, url, due }, business[]: { what, result: passed|failed|tabled|discussed, yes, no, abstain, note },
                             sections: { key: text }, publishedAt, publishedBy, publishedByName, correctedAt, correctedBy, correctedNote }
minutesDrafts/{term}/{id}  the same fields, unfinished, plus updatedAt, updatedBy, updatedByName
```
Design and reasons: `specs/2026-12-22-minutes-design.md` (who reads, saving) and `specs/2026-12-23-minutes-and-email-design.md` (from the slides, the layout, the email). Pure code: `js/minutes-core.js` (`MinutesCore`) and `js/minutes-import.js` (`MinutesImport`); tests `scripts/minutes-tests.js`, `scripts/minutes-import-tests.js` and, for the two pages, `scripts/minutes-edit-tests.js`. Pages: `minutes` (`js/minutes.js`) and `minutes-edit` (`js/minutes-edit.js`).

- `MinutesCore.SECTIONS` is the chapter slides' headings in their order. A key never changes: it is where the text is stored. An empty field, row or heading is not stored.
- One order for the page, the look before Publish and the email: Coming up (`dates`), Forms and links, Votes, then Reports. `MinutesCore.view` decides it; `pageHtml` and `email` only draw it. Minutes from before `dates` existed show the same way.
- `MinutesImport` turns a deck into minutes. A line with a date after the meeting day (up to 240 days ahead) goes to `dates`, with the line above it as its name when it says only a time or a place, and a time or place on the next line added; in a list of days what stands under a day is that day's; addresses and QR codes go to `links`, the slides under New business to `business`, the rest under its chair. A heading that is not on the known list is not filled in by itself: the page lists it with an Add button. Pasted text does not say what is a heading, so there an unknown one stays with the chair before it.
- **Closed chapter never gets in.** `MinutesImport.readDeck` drops the oath, ritual review, decoding, nominations, voting codes, and slides that name who has not done something: by heading, by text, and by the part of the deck they are in (`markClosed`). `closes` says how far one slide reaches. `'part'`: up to a divider in `OPENS` (CHAIR REPORTS, NEW BUSINESS, CHAIR OF THE WEEK), over slides named after an officer too, because ritual is reviewed officer by officer; that is ritual, "pledges please leave", a closed heading that stands alone or on a big slide, and nominations or elections happening now (no names, day, form or link on the slide). `'chair'`: up to the next chair; any other closed heading. `'self'`: only that slide; nominations with the names on it, ritual practice. An initiation or a pinning with its day, or as a flyer, is an event and stays. A calendar inside a closed part keeps only its lines with a date and does not end the part. The page says which slide numbers were left out, never the closed words. From an address this happens inside the regent@ script, so that text never leaves Google. Pasted text goes through the same code in the browser before anything is shown or saved. A new kind of closed slide: add its words to `RITUAL` or `OTHER` (headings) or `CLOSED_TEXT` and a test, and run it over a few real decks: too wide a rule drops whole reports.
- QR codes are read in the browser (`js/minutes-qr.js`, jsQR 1.4.0 from jsdelivr, loaded only when needed by `PortalAuth.loadTool`) from the slide pictures.
- The address of the slides opens closed chapter too. It stays in the draft; `minutes` gets `slidesUrl` only with `shareSlides`, a tick that starts off, and the email never links to it.
- The email: `js/regent-mail.js` asks the regent@ script (`apps-script/RegentGateway.gs`), which reads the published minutes and the addresses itself with the officer's sign-in. The page cannot send it text or addresses. Active, Co-op and Abroad (`MinutesCore.MAIL_TO`), never a pledge. The script remembers per version (`correctedAt` or `publishedAt`) who got it. While `REGENT_GATEWAY_URL` is empty the page has no Fill in from an address and no email, only pasting and Copy for email.
- `ops-core.js`, `minutes-core.js`, `minutes-import.js` and `message-core.js` are part of that script: after a change to one of them, paste the script again (`node scripts/regent-script.js --weekly | pbcopy`; without `--weekly` the paste takes the weekly emails out and their daily run fails).
- **Weekly emails: a test since 2026-12-25, not on.** `js/mail-core.js` (`MailCore.plan`, pure, loaded by no page) decides who hears what about his own record; `apps-script/RegentWeekly.gs` sends it. Only `node scripts/regent-script.js --weekly` prints them. In the mode `test` every email goes to regent@ alone. `settings/weeklyEmails` is the only thing they have in the database, covered by the rule for `settings` (admins and `settings` holders write, members read). They never write there: what each brother was told is in the script properties of regent@. They read as regent@, an Owner of the project, which the rules do not apply to, so what may be in an email is up to `mail-core.js`. Switching on and stopping: `apps-script/README.md`, "Weekly emails". Tests: `scripts/mail-core-tests.js`, `scripts/weekly-email-tests.js`.
- A draft saves itself two seconds after the last change, to `minutesDrafts`, which brothers cannot read. Publish writes `minutes`, then removes the draft.
- Nobody's save goes over someone else's: before a save, a publish or a delete, the page compares the draft's `updatedAt` and the published `correctedAt` or `publishedAt` with what it last read, and every write is a transaction. Never a plain `set` or `update` here: Firebase sends those again by itself after a dropped connection, over whatever is there by then. If they differ, the text stays on screen and the only ways on are to copy it or open the newer version. A draft of this page that arrived without an answer is recognised by its time (`sent`) and is not a conflict; a Publish without an answer looks whether the minutes went out before it says anything. A draft someone published or deleted meanwhile does not come back.
- What is not saved yet is also in this device's `localStorage` (`minutes:{uid}:{term}:{id}:{tab}`) until the database has it. The next visit marks it "Not saved yet" in the list; opening it saves it. No question is asked, because a browser may answer one by itself. The form is locked while minutes open, publish or are deleted.
- An address over 2,000 characters or a report over 8,000 stops Publish with a message. Nothing is cut.
- A later change is a new draft of the published one; publishing it needs a reason (kept as `correctedNote` in the draft, so a test email has it) and shows as "Corrected", in the email too. Only an admin can delete published minutes (no button: Firebase console).
- `present` and `active` are counts. They are filled from roll call (active brothers only) and never name anyone. Quorum comes from the term's own `policy.quorum`; 0.6667 there means two thirds (60 of 90), on Attendance too (`OpsCore.quorum`).
- `MinutesCore.warnings` points at phone numbers, emails, payment addresses, student IDs and ritual before publishing. It only warns.
- Minutes are not part of any total, the term backup or Start. Publish a term's last minutes before Start: Write minutes works on the current term only. Semester Setup lists drafts under what is open; someone who may not read them is told to ask the Scribe.

## Email the chapter

Nothing of it is in the database. `js/message-core.js` (`MessageCore`, pure) holds the groups, who is in one, the limits (subject
120, message 5,000 characters) and the email; the page (`js/email.js`) and the regent@ script run the same file. Tests:
`scripts/email-page-tests.js` and `scripts/regent-gateway-tests.js`.
- Who may send: `members` (exec) and admins, on the page and again in the script, which also needs to read `users` with that sign-in.
- The page sends the id of the email, the group, the subject and the text, never addresses or a name. The script reads the people itself and
  writes the sender's name and first position from the account.
- The script's properties hold the newest 15 emails (`mail:{id}`: group, subject, text, sender, time) and who got each (`mailed:{id}`:
  the first 12 characters of account ids). The id is made of the draft's random part and its words (`idOf` in `js/email.js`), so Send pressed
  again, also after a reload or in another tab, goes on where it was, and changed text is another email. The same words to the same
  group within 7 days under another id are refused.
- A draft stays in this device's `localStorage` (`tt-email:{uid}`) until it is sent or cleared. Emails whose sending nobody saw end are in
  `tt-email:{uid}:open` until the list under Sent says how far they got.
- `changeLog/{term}/email-{id}-{how many have it}`: one line each time an email got further, with the subject and the group. The key makes
  sure that no tab and no other officer writes it twice.
- Statuses: Active, Co-op, Abroad and Pledge only. Alumni and pending sign-ups are in no group.

## Photos (no Firebase Storage)

`js/ops-photos.js` (`PortalPhotos`) shrinks a picture in the browser (longest edge 1600 px, JPEG, ≤ ~210 KB) and stores it as a data URL under `proof/{excuse|service|pd}/{term}/{uid}/{photoId}`. `PortalPhotos.square(file, 192, 90000)` makes the square thumbnail of the family tree and the profile photo (`memberPhotos`), and refuses a picture it cannot get under the limit. Requests keep only `photoIds`, so lists stay small and a photo downloads only when opened. About 30–40 MB per semester against the free plan's 1 GB; Semester Setup zips and clears closed semesters. Images only (photograph or screenshot a document).

## Home

`portalLinks/sections/{id} = { title, order, links: { id: { label, url, icon, order, audience, hidden } } }`, `portalLinks/calendarUrl`. Edited at `portal-links.html` (admin), rendered by `js/portal-links-core.js`, which also holds the built-in default set and the icon list. They are the links that leave the portal: one to a page that is in `NAV` is not drawn, and Portal links does not save it (`PortalLinks.isPortalPage`). `url` must be `https://…`; audience is `all | active | pnm | officers | admin` (`officers` = admin, any position, or any capability, the same rule as `PortalAuth.isOfficer`).

Every page in a person's menu is on Home once, under the menu's name. `js/home-lists.js` draws both kinds from `NAV` in `js/auth.js`: the big buttons (an entry
with `button`, the id of its button in `index.html`) and the lists Officer tools, Chapter and Admin, with the menu's headings and order. The maroon card is the only
place that repeats a page. `scripts/home-tests.js` compares Home with the menu for every kind of person. Below 1024px the two columns are one list.

Home shows one "Your standing" card with four rows from the site, five once PD hours count (Demerits, Standing, Balance due, Service hours, PD hours;
`PortalOpsTracker.renderHomeStats`). Officers get the maroon card (`js/home-officer.js`). Someone who runs a part of the
site but not all of it gets the maroon card at the top, named after the positions that open a page
(`OpsCore.positionsWithPages`), with a big button for each page (`PortalAuth.chairPages`: his Officer tools, the
Event timer for a Recruitment Chair among them) and what waits there: service and PD entries (`OpsCore.pendingCount` over
this semester and the one before); no number when this semester cannot be read. An admin, anyone who holds `standards` and
anyone with more than four such pages (exec) gets the **Officer tools** list lower on the page instead.
Five exec positions also have the card at the top, with their own job on it (`PortalAuth.EXEC_PAGES`,
`execPages`): Regent, Vice-Regent and Standards Chair have Review excuses (`standards-board#excuses`, with the pending ones
of this semester) and Demerits; the Scribe has Take attendance (no number); the Treasurer has Payment dashboard (the Treasurer
page). So has a Service, PD or Recruitment Chair who is also an admin or on exec, with their page. That goes by position because every exec position holds every capability; it only picks the buttons, and each still needs
its page's capability. Other exec and other admins have the list alone. A chair or director whose
position opens no page has only Officer help in the list. Brothers have a **Coming up** card (`js/home-next.js`): the next six dates and four forms
still due, from the newest four minutes of the semester (`MinutesCore.comingUp`, `dueSoon`). It goes by `PortalAuth.canReadMinutes`, so pledges never have it,
and it stays hidden when there is nothing to come or the minutes cannot be read. The same file and the same read make the
**Weekly winners** card: `sections.botw` and `sections.cotw` of the newest minutes that name one, for at most 13 days
(`PortalHomeNext.newest` and `winners`). Two brothers can win (3 of 11 weeks in Fall 2026). The lines are shown as
they were written, in that order; the page never decides who won or why. A line that is nothing but full names from `directory`
gets `memberPhotos/{uid}` of each; no match, or two people with that name, no photo. "TBD" and "None" count as nobody. Nothing
new is stored. The calendar comes from `portalLinks/calendarUrl` (agenda view on phones), else it is
`CALENDAR` in `js/portal-links-core.js` (`PortalLinks.calendarUrl`). The buttons above it add the same calendar to a brother's own: `PortalLinks.calendarLinks` reads the id from that
address (the first calendar in it that is not a holiday list), and they stay hidden when it finds none. The calendar has to be public for them to work.

## Family tree

```
familyTree/members/{id}   { name, roll, major, pledgeClass, bigId, big2Id, linkedin, hasPhoto,
                            fullName, nickname, minor, grad, roles,            -- from the Drive "Brother List"
                            offices: { regent: 'past', marshal: 'current' },    -- official signs of office: X! XX! XXX! XXXX!
                            familyName, color }            -- familyName/color only on a family root (no bigId)
                                                           -- never status or note (the rules refuse them here)
familyTree/private/{id}   { status: 'resigned' | 'removed', note }   -- exec board only (admin or perms/tree; chairs excluded)
                                                           -- absent = brother; resigned/removed stay in the tree
familyTree/photos/{id}    { data: 'data:image/jpeg;base64,…', w: 192, h: 192, bytes, createdAt, by }   -- one square thumbnail per member
familyTree/meta           { classes: [ 'Alpha', …, 'Omega Beta', … ], title, importedAt, importedBy, source, updatedAt }
familyTree/history/{push} { action: add|edit|delete|import, memberId, name, before, after, by, byName, at }   -- officers only
```
Facts are only "who is whose big"; `js/family-tree-core.js` (pure, tested in `ops-tests.html`) turns them into families, rows per pledge class and a tidy layout, and refuses loops. `family-tree.html` draws it as pannable SVG (one finger pans, two pinch), exports the same drawing to PNG on a canvas (≤ 15 M pixels on iOS, so a phone exports one family at a time), and lets `tree` holders edit in a side panel / bottom sheet. Co-big (`big2Id`) draws a dashed line. `name` is the everyday name, `fullName` the Brother List's legal name; both are searchable, and every approved member can read both. Office signs follow the national list: Regent X, Vice Regent Y, Scribe V, Treasurer Z, Corresponding Secretary R, Marshal W, Inner Guard T, Outer Guard U; doubled = past, tripled = grand (`FamilyTreeCore.OFFICES`, `signs`). Photos: ~116 × 15 KB ≈ 1.7 MB in the database, loaded once after the pills draw. Deleting a member re-attaches their littles to the deleted member's big.

**Profiles on the card.** A person's card shows his own profile from his semester update over the tree's values
(`FamilyTreeCore.cardView`, pure): major, minor, graduation (a term code, in words), LinkedIn (linkedin.com or a
subdomain), plus his bio, technical societies and the resume link he shared (https, only while `resumeBankOk` is true).
Name, roll, class, family, offices, standing and notes always come from the tree, and a bad link is never shown. The
account is found by roll number (`FamilyTreeCore.profileUids`: the directory's `rollNumber` and the tree's `roll`,
both by `OpsCore.rollKey`, the first number), and only when the names agree (`FamilyTreeCore.namesAgree`, which is
`OpsCore.namesAgree` on the tree's name and full name: they share a last name, so "Sam Rivera" agrees with "Samuel J.
Rivera"). Pending and pledge accounts never match: a pledge has no
roll number yet, so his box holds what he typed or what the sign-up autofill guessed. A roll that two accounts or two
tree members share, no roll, or names that do not agree show the tree's values only, so a typo in a roll never puts
one man's profile on another man's card. The Me button finds you by the same rule (`FamilyTreeCore.memberByRoll`), then
by name. A card opened before the directory arrives asks for its profile when it does.
`memberProfiles/{uid}` and `memberPhotos/{uid}` are read only when that card opens, one brother at a time, and kept for
the visit; his photo is used only when it is a JPEG data URL (`PortalPhotos.isPhotoData`), else the tree photo.

**Standing is for officers only.** Officers (`FamilyTreeCore.isOfficer`, the same rule as the read rule) load `familyTree/private` and see the black pill, the standing chip and the note. Everyone else never asks for it, and resigned or removed brothers are drawn like everyone else. Save and remove write `members/{id}` and `private/{id}` separately. A picture export draws everyone alike unless an officer picks "Black pills (officers only)". A backup file keeps standing in a separate `private` map, and only when an officer whose private copy loaded downloads it.

**First fill.** The tree is filled once by an admin with **Restore from a backup file** while it is empty, using a private copy of the 2026 poster file (the Canva poster reconciled against the Drive Brother List) that is kept in an officers-only Drive folder and NEVER in this repository. `FamilyTreeCore.restorePlan` reads both file shapes (status/note inside each member, or a `private` map), lists anything the rules would refuse before writing, and the page writes members, the whole `private` node, meta and history in one update, then photos in chunks of 40. Until the familyTree rules are published, that update is refused as a whole and nothing is saved.

## Navigation

The header menus are built by `NAV` in `js/auth.js`: `me` (under his name), `chapter`, `ops` (Officer tools) and `admin` (role `admin` only). Every page ships
empty shells (`#dd-menu`, `#ops-dd-menu`, `#admin-dd-menu`) and `initNav` fills them and adds the Home link and the Chapter menu (`makeBar`). Add a page to the
site's menus and to Home by adding one line there. Item keys:
- `perm: [...]`: holders of any listed capability (admins always).
- `roles: [...]`: those legacy roles.
- `officer: true`: officers only (`PortalAuth.isOfficer`: admin, `users/{uid}/positions` exists, or any
  `users/{uid}/perms/*` is true).
- `button: 'id'`: the page's big button on Home. It is left out of the lists there.
- `home: 'Label'`: the page's name on the maroon card, when that says more than the menu's name (Take attendance; Payment dashboard).
  Everywhere else the menu, Home and the page heading use the same name (Session control's heading starts with "Standards:"; Leaderboards opens on
  Service leaderboard).
- `section: 'Label'`: a heading for the links after it. It shows only when the person can see one of them. Officer tools:
  Week to week, Voting (admins only), Pledges and members, Semester, Help. Admin: People, Site. The other two have none.
- `updateOpen: true`: only while a semester update window is open and he is asked (`profile.updateTerm`, set by the
  takeover; the Semester update link). Not shown on the exempt pages, which read nothing.
- `approved: true`: not for a pending sign-up (`PortalAuth.isMember`: role or status `pending`; pledges are members;
  admins always). The Resume bank, the Leaderboards and Brothers.
- `also: 'page'`: another page this link stands for, so it is marked as the current one there too (Leaderboards: `pd-board`).

On phones (768px and under) the same lists are one Menu sheet, where Officer tools and Admin are buttons that fold
their links open in place; the one holding the current page starts open. The page you are on is marked
(`aria-current="page"`). Escape closes any menu. `scripts/nav-tests.js` pins which links each kind of person sees and that a page's heading is its name in the menu; `scripts/home-tests.js` that Home has the same ones.

`PortalAuth.visibleNav(group, profile)` gives the entries one person sees (Home uses it too).
The Admin group is empty for everyone else.

## Pages

| Page | Who | What |
|---|---|---|
| index (Home) | everyone | see Home above: the maroon card for officers, "Your standing", the big buttons, Coming up, the lists of the menu, the links that leave the portal, Weekly winners, the calendar |
| tracker | everyone | Stats (`js/ops-tracker.js`, menu "Stats"): standing, demerit history, attendance, dues and fees, service, PD hours, pledge progress (PNMs), Past terms (`tracker?term=F26`, read-only) |
| tracker-preview | everyone | redirect to `tracker` (adds `from=preview` so a cached old page cannot loop) |
| excuse, log-service, log-pd | Active, Pledge, admins (log-pd: no pledges) | the three forms. Other statuses get no link, and the page says why if opened directly (`PortalAuth.canSubmit` and `canLogPd`, the same people the rules accept) |
| service-board, pd-board (menu: Leaderboards; two tabs) | every approved member | the ten people with the most hours, pledge class averages, his own hours; "Show on the big screen" fills the screen for chapter (from 900px wide), with a QR code to Log service hours or Log PD hours (`Images/portal/log-service-qr.svg`, `log-pd-qr.svg`) |
| attendance | attendance, standards | events, roll call with excuse badges. Re-opening a recorded event shows only the roster saved that day. Anybody else in the directory can be added by hand (present, saved with the rest; the draft on the phone keeps them under `_added`) and taken off again until it is saved. The quorum pill counts Active people only |
| standards-board (menu: Demerits) | standards, settings (settings holders read-only) | dashboard, excuse queue, adjustments, overrides, roll-over, term backup (`PortalOps.exportTermJson`: the term's nodes plus `people`, `termRecord` and `settings`; parts that could not be read are null and named in `notRead`), for the running semester and, once it is closed, for the one before; a complete download adds a `changeLog` line of type `backup`, `where` the term |
| treasurer / service / pd-hours | finance / service, standards / pd | their domains (the Treasurer and Demerits show the current term only) |
| marshal (menu: Pledge dashboard) | pledges; standards (read only) | tabs Class, Weekly form, Meetings, Set up (`js/marshal.js`, `js/marshal-setup.js`) |
| pledge-week (menu: Weekly form) | pledges in a class | the form of a week; `pledge-week?week=2027-02-08` opens one |
| join | anyone | the short address of the sign-up code: forwards to `login?join=pledge` |
| member?uid= | any officer capability | Member Record: one person's record, sections limited by rules, a term picker |
| brother-updates (menu: Brother updates) | members (admin always) | the newest window's updates: counts, status changes (Apply: admin), Early Alumnus approve (admin, or `finance`) and deny, everyone's status with Change it for an update that was sent (while the window is open), Not sent yet with Fill in for them, the Brother List sync, Export to Excel |
| semester | settings, attendance | Finalize the semester (settings: no more hours, opens the next update window), the update window card (settings: open the next term's window, how many sent), new term (Start needs settings; the carry needs finance; an admin when statuses change at Start, and nobody while they cannot be read; photos need admin), the current term's dates (admin, settings, finance), bulk event schedule (creating events needs attendance or standards) |
| help (menu: Officer help) | any officer (`PortalAuth.isOfficer`) | the steps for each job: `js/help-guides.js` is the text, `js/help.js` draws it. The reader's own guides first, a search, `help?for=<page>` (the Help link `auth.js` puts beside the title of every officer page with a `.page-head`, so not on the voting pages; it opens a new tab), `help#<guide>`. "Start a new semester" marks every step (`progress` in `help.js`: Done, or what is left) from what the database shows, open items with `OpsCore.openItems` as the Preview counts them, the backup and the cleared photos from the `changeLog` lines `backup` and `photos` of the running semester; rolls, excuses and money left open at Start say "Closed with ..." and leave the count, because nobody can do them any more; a step the reader may not read has no mark, and only the seven exec positions and admins see the count. The marks before Start begin when the update window opens. It only reads. `scripts/help-tests.js` fails when a button named in the text is not on that page |
| settings | settings | every bylaw number, event types, positions (only admins grant settings, standards, tree, members), statuses, history |
| admin, portal-links, newsletters-admin, site-admin | admin | people, links on Home, newsletters, public rush page settings |
| standards (menu: Session control), regent (menu: Regent display), history | admin | voting sessions, projector board, session history. The computer that started a vote keeps its session id in `localStorage` (`running_votes`, `js/running-vote.js`): until the vote ends, Home and Session control offer a button back into it. End session saves the totals and, in the same write, deletes the ballots and the slide deck (`sessions/{id}/roster`: photos, grades, test results) |
| timer | everyone views; `rush_chair` and admin control, and have it in the menu | synced countdown. Every page works out the phase and round from `timers/active` by itself (`timerAt` in `timer.js`), so it goes on with no chair's page open; a chair's page stores each change in a transaction, and tries again after 5 seconds when that fails. A timer that ran out is stored as stopped with the whole length of its last phase as `elapsed`; Stop stores 0 |
| voting | brothers; only `active` votes | enter the session code. A pledge who opens the address reads that voting is for brothers, and nothing of a session is read |
| update | brothers and pledges (own); admin and `members` with `?uid=` | the semester update: status (brothers), away details, Early Alumnus request, profile, private details, photo; the resume card, which saves by itself; strict load, sends only the boxes changed; Go to voting at the top; the takeover sends him here (`?return=`) |
| brothers | every approved member, pledges included | everyone in the chapter now (Active, Co-op, Abroad, pledges): photo, class, major, graduation, positions, big, LinkedIn and shared resume; search, four ways to sort, and **Practice names** (stores nothing). Reads only what every member already may: `directory`, `memberProfiles`, `memberPhotos`, `familyTree/members`, its classes and photos; a photo is read when it comes into sight. A tree entry is matched to an account by roll number, and only when the last names agree (`FamilyTreeCore.profileUids`) and the first names start with the same letter or nobody else in the tree has that last name |
| family-tree | every approved member (standing and notes: officers; edit: `tree`, exec by default) | big/little lineage: search, families, person cards (with his profile from the semester update), PNG export, editor, restore from a backup file (admin, empty tree) |
| minutes | every approved member but a pledge | Chapter minutes: what is coming up, forms due soon, all forms and links by week, one card per meeting, a semester picker (F26 on). `minutes?term=S27#m-{id}` opens one |
| minutes-edit (menu: Write minutes) | attendance | drafts and published minutes of the current term: filled in from the chapter slides, then a last look at the email before Publish; Copy for email |
| email (menu: Email the chapter) | members | writes an email, shows it as it arrives, a test to oneself, then the regent@ script sends it to one group; the list of what was sent |
| resume-bank | every approved member, pledges included | the card for one's own resume (upload a PDF, replace, remove), and the resumes members share: name, major, graduation, LinkedIn, resume link |

## Term rollover (Semester Setup page)

Start a new semester needs `settings`. **Start charges no dues** (owner's decision, December 2026): the Treasurer does, with
**Charge dues to all active**, once the national invoice is there. Carried balances write the ledger, so they also need `finance`:
without it that box is unticked and disabled, because one refused path fails the whole update. The hint then says
"Unpaid balances stay in {old} and are not carried. If anyone owes, ask an admin to start the semester."

**Only Start carries balances.** Nothing carries them later, and the Treasurer page shows only the current term, so a
balance left behind stays owed in the closed term (the brother still sees it under Past terms on Stats). When
the carry box is off (unticked, or no `finance`) and the preview found brothers who owe, Start's confirm says that they are not carried.

**Finalize** (owner's decision, December 2026) comes before Start and does not start anything: a semester ends when its hours are decided, the next one
starts with the new year or on August 1. The card on this page (admins and `settings` holders) works by `OpsCore.finalizeState(termRecord, service, pdHours, today)`:
from two weeks before the last day on, and only while no service or PD entry waits. One update (`PortalMembers.openWindow` with `more`) writes `finalizedAt`,
`finalizedBy` and `finalizedByName` on the term and opens the next term's update window today, unless it is open already. From then on a brother cannot send hours for the
term: Log service hours and Log PD hours show `OpsCore.hoursClosedText` in place of the form, and `PortalOps.requireHoursOpen` asks again right before a save; the rules
refuse a new, changed or removed entry of their own too. Officers can still add and correct hours. **Let brothers send hours again** takes the three marks off; the window stays open. Portal Home reminds the exec from the day after the last day
(`OpsCore.finalizeDue`), and Preview says so when the term is not finalized; Start does not need it.

**The next term is not typed.** It is `OpsCore.nextTerm(currentTerm)`, shown as "Spring 2027 (S27)", and its label is
`OpsCore.termName`. From its first day (`OpsCore.termDue(currentTerm, today)`: January 1 or August 1) until Start this page and portal
Home (for admins, and for `settings` holders who also hold `members`, since Start needs both) say "Spring 2027 has not been started yet." Starts is filled in with that first day, so that hours from the
break count, and Ends with a suggestion (`OpsCore.termDateDefaults(id)`). Preview and Start refuse with the sentence of `OpsCore.termDatesProblem({ id, start, end })`,
which names the day that is wrong: Starts in January to May or August to December of that term, Ends after it in the same half year. So the
service date checks (`OpsCore.serviceDateProblem`) always have a lower bound in the new term. **Change the dates** saves `terms/{current}/startDate`
and `endDate` with the same checks (admin, `settings` or `finance`) and a `term` line in the change log.

**Preview** (writes nothing) and **Start** read everything with one function (`readAll` in `semester.js`) and work it out with one other
(`figures`), so they cannot differ: a new number goes in there, never in one of the two. They load the closing term with `PortalOps.loadTermFacts` and compute with its settings
(`PortalOps.termSettings(settings, term, termRecord)`: the term's saved `terms/{term}/policy`, else
`settings/sheetPolicy` when it is for that term (Fall 2026), else the current settings). The preview shows:
- what is still open, from `OpsCore.openItems` as of today: events up to and including today without a saved roll (`noRoll`: after Start the roll can never be
  saved), excuses (counted from the requests by whoever may read them: one for an event that is not listed has no flag), service entries and PD entries waiting, brothers who owe or hold a credit, each linked to its page; drafts of the minutes; and an update window for the new
  term that was never opened, is not open yet or that nobody answered. Zero counts are left out;
- the people (`OpsCore.startPeople(directory, changes, users, old, updates)`, each group only when it has someone): "Start at 0: pledged {old}"
  (on pledge rules in the closing term, a brother now), "Still pledges", and further down "Still Co-op or Abroad: no update sent" (`away`; none when the
  updates cannot be read) and "Alumni who still have access" (they become Alumni at Start and
  hold a position, or admin given by hand; Start takes nothing away);
- "Carry demerits in", the roll-overs, from `OpsCore.startRollovers({ old, asOf, directory, changes, earlyAlum, factsOf, settings, history, start })`: those with hours still waiting
  first, each with a tick. Tick off: that person gets no roll-over, and the confirm and the change log count them. A brother who was not
  Active for part of the closing term is marked ("Co-op until Dec 20", `OpsCore.awaySpells`, from `statusHistory`; not when they were back within two
  weeks of the first day, which is a Start pressed late): they may not have owed the hours, and the officer decides. So is a sign-up approved in the last 30 days with
  no hours on record (`approved`): they could not send any here before. An admin's button "Pledged {old}: start at 0" saves `pledgedIn` at once. They are worked out for every brother whose status now (the closing term's) AND whose status in the NEW term both count
  as active (`OpsCore.startCarryUids`: the new status is the one Start gives him, else his status now, and never a
  brother whose Early Alumnus request for the new term is approved). So a brother Start makes Co-op, Abroad or Alumni
  carries none, as when his status was set by hand before Start, and neither does one Start brings back to Active
  from Co-op or Abroad: he owed no service in the closing term, though `computeDemerits`, which ignores status, would
  count him short. Each roll-over is `shortfallNext` from `OpsCore.computeDemerits` as of today with
  `pnm: OpsCore.pledgeRules(entry, closing term)`. A new brother in the term he pledged is on pledge rules, which
  carry nothing, so he is left out;
- the new term's status changes, `OpsCore.startStatusChanges` on `updates/{new}`, `memberProfiles`, `earlyAlum/{new}`,
  `updateMarks/{new}` and `statusHistory`: an update (his status answer) or an approved Early Alumnus, less one already
  applied (`appliedAt`) or older than a later `statusHistory` entry (a change by hand stays), and every passed
  graduation (`gradTerm` before the new term, no status sent). Each row: his name, the new status, his status now and
  why; an update that makes him Alumni in or before the graduation term on his profile (`alumniBeforeGrad`) gets a
  warning chip and a note to check with him: leaving before graduation is an Early Alumnus vote with its fee. With a
  graduation listed the line adds how to keep a graduate's status: fill in his update on Brother updates before Start (his own
  answer wins), after opening the new term's window on this page when it is not open. An admin's Start changes them. Anyone else cannot
  start while statuses change: "Only an admin can change statuses, so only an admin can start {term}. Ask the
  Regent, the Vice-Regent or the Standards Chair to start it.", and no Start button (the rules let only an admin write
  `users`; the graduations would be left out and listed nowhere afterwards). With no status change he starts as before. When any of those reads is refused or fails (the rules not
  published, a settings holder without `members`), Start is held for everyone, admin included: no Start button, and
  a Start pressed anyway writes nothing. A Start without them would apply no graduation (listed nowhere afterwards).
  The line says "The {term} status changes cannot be read, so Start is held: without them it cannot tell who graduates,
  goes on Co-op or comes back." and
  the cause: for a non-admin without `members`, "Your account does not have Member records access (only an admin can
  give it), or the database rules for brother updates are not published yet."; otherwise "The database rules for
  brother updates may not be published yet, or the read failed."; then "Press Preview again once that is fixed.";
- what happens to the balances owed, following the boxes.

**Only the very next term can be started, once.** `readAll` reads `terms` and `settings/currentTerm` and refuses
(`OpsCore.startConflict`) when the new term already exists, `currentTerm` is no longer the term the page loaded, the
old one is closed, or the new one is not `nextTerm` of the old. `OpsCore.closingWrites` throws when the new term does not come after the old. So a
page left open can never start a term twice, skip one or move `currentTerm` backwards.

**Start the semester** reads everything again after its question (a payment recorded after the preview is not carried; a status read that
fails stops it). When the status changes, the people or points of the roll-overs (when ticked) or the
chapter's numbers differ from the preview, it stops with nothing written: "What Start changes in {new} is different now from the preview, so
nothing was started. Press Preview again." So Start never writes a number the officer was not shown, and never an old one. Then it writes ONE multi-path update:
1. `terms/{old}/status = 'closed'`, `terms/{old}/closedAt = now` (ISO time).
2. From `OpsCore.closingWrites` (pure, tested in `ops-tests.html`), for the closing term:
   - `terms/{old}/policy = { eventTypes, policy, savedAt }`: the numbers the term was run with, so a later settings
     change does not change its totals;
   - `terms/{old}/pnm = { uid: true }` for every brother on pledge rules in the closing term at the close
     (`OpsCore.pledgeRules`: status `pnm`, or `pledgedIn === old`; null when none) and
     `terms/{old}/pnmSaved = true`;
   - when "Carry unpaid balances into the new semester" is ticked, for each brother who owes on the close day (`today`,
     the local day): `ledger/{old}/{uid}/carry_{chargeKey}` `carried` entries (the fixed amount each charge owes that
     day, late fee included; a key already in the ledger, a reversed carry, gets `_2`, `_3`, skipping any key the
     brother's other carried entries use) and one charge
     `ledger/{next}/{uid}/balance_{old}` (`item` "{old label} balance", `dueDate: null`, `accruesLate:
     false`, `demeritsIfLate: 0`, `carriedFrom: old`). Every entry carries `createdBy`, `createdByName`,
     `createdAt`. The old term then owes 0, Collected does not change, and its payment demerits stay.
   - A payment plan does not carry: the new balance charge has no plan, no late fee and no demerits, so the
     Treasurer re-enters a plan on it if needed.
   - A credit (a brother who paid more than was owed, `ledgerSummary(...).overpaid`) is NOT carried or netted. The
     preview lists it under "still open" (`OpsCore.openItems` returns `creditPeople` and `creditAmount`) and the
     Treasurer decides: refund it, or reverse the payment and record it again on what they owe, before the start.
3. `terms/{next}` (`label`, `startDate`, `endDate`, `status: 'active'`; no `duesDueDate` or `duesChargedAt`, which Charge dues writes) and
   `settings/currentTerm = next`.
4. `rollover/{next}/{uid} = { points, from, note }` for each roll-over in the preview (when the box and that person's tick are on). The note
   names the terms ("... events in Fall 2026").
5. An admin's Start only, for each `startStatusChanges` change (read again now): `PortalOps.userWrites` on his
   `users/{uid}` read now (`users/{uid}`, `directory/{uid}`, a `statusHistory/{uid}` row with `effective` the new
   term's start day) and `updateMarks/{next}/{uid}/appliedAt`, `appliedBy` (his uid), `appliedByName`, `appliedStatus`
   as leaf paths (an officer's `enteredBy` mark stays), so the Brother updates page does not offer it again. A changed
   brother with no `users` record stops Start ("The account of {name} cannot be found, so nothing was started.").
   Start reads all of `users` for this and stops when no admin would be left (`OpsCore.adminsAfter` on the records it
   would store: a Regent, Vice-Regent or Standards Chair made Alumni loses admin): "Start would leave the portal with
   no admin ({name} would no longer be one), so nothing was started. Make another brother an admin on User Management
   first." Anyone else's Start (only possible with no status change) writes none of these paths.

Then one line in the change log: "Started Spring 2027 from Fall 2026: 6 roll-overs, 1 left out, 1 balance carried, 4 statuses changed".

An `earlyalum_*` fee already in `ledger/{next}` (a decision made before Start) is left alone.

No path is inside another (`terms/{old}/…` children sit beside `status` and `closedAt`; the status writes are added through a check that throws, writing nothing, on a path that is
already there or sits above or below another). The ledger never overwrites, so `balance_{old}` and the `carry_` keys are new
keys.

**Pages left open over a Start.** A page keeps the term it was loaded with. `PortalOps.requireSameTerm(term)` reads
`settings/currentTerm` right before a save and rejects, with a sentence for the page, when another term has started ("Spring 2027 has
started. Reload this page, then send it again.", `err.started`), when the read is refused, or after 12 seconds without an answer. **Every save meant
for the current term calls it right before the write, with its button locked and what was typed left on the screen.** A save for a
record's own term (approving a late entry, ruling on an excuse, taking something back) does not, except **Review again** on Review service hours and Review PD hours, which always asks; after an approval both pages read the current term again, and
say that the roll-over does not follow when the entry's term is over. The hours forms do not say "send it again" when the date typed lies before the first day of the
term that started (`PortalOps.datedBefore`), since it is refused after a reload. Write minutes goes on saving under the term it was opened in.

## Decisions (owner, 2026)

Why the module looks the way it does. Change these only on purpose.

- Only events that can give or take demerits are entered on the site (chapters, voting chapters, rush, initiation,
  philanthropy, committee). **Service events are never listed**: brothers type the event name when logging hours, and
  nobody owes a number of them.
- Excused absences and service hours are built-in forms with photo upload. Standards Concern, Standards Report and
  the Suggestion Box stay external Google Forms (links editable by admins on Portal Links). The two Standards forms are
  two levels (owner, December 2026): a concern only lets Standards know and starts nothing, a report starts an
  investigation if one is needed. Their names on Home say so, the lighter one first, so more people reach out.
- Photos are compressed in the browser and stored in the Realtime Database under `proof/` (free plan, no Storage),
  cleared per semester from Semester Setup.
- Excuse reasons and photos are readable only by the brother, holders of `standards` and admins; everyone else uses
  `excuseFlags`. Since December 2026 every exec position holds every capability (owner's decision), so all of exec can
  read them; other officers see only who is excused.
- Statuses: active, co-op, abroad, alumni and pledge (plus pending approval) keep portal access; only active brothers are on roll
  call, pay dues and vote (editable in Chapter Settings). A new brother pays no brother dues in the term he pledged
  (pledge rules). No attendance mark on a recorded event = not on roll call.
- A late fee is money owed, not a demerit trigger: once the principal is paid the fee stops growing and is still owed;
  payment demerits follow the principal only.
- "Reset at the start of a semester" = Semester Setup: start the next semester, then bulk-schedule events.
- The budget stays in Google Sheets.
- Fall 2026 ran on the Tracker sheet, with a read-only copy on the site. In December 2026 the chapter switched to the
  site (one-way). The sheet code, the import page, Gateway.gs and the sync tests were removed (see git history before
  35b4a1c). F26 keeps the sheet's numbers through `settings/sheetPolicy`. No sync, switch or Google Form fallback
  comes back.
- Lock In (owner, December 2026): everyone marked present gets -2 demerits in the event's term; missing it costs
  nothing. Officers create the event with the Lock In type and take roll; no hand adjustment. Late and leaving-early
  count as present. A lock-in held before the new term is started counts in the old term.
- The page `standards-board` is called Demerits in the menu. "Standards Board" still means the chapter body.
- Elections are once a year in late November; the new exec takes over in December.
- Family tree standing (resigned or removed) and private notes are for officers only. The poster file with personal
  data stays out of the repository; the tree is filled once from a private copy.
- Service requirement default is 12 hours (editable), from S27 with at least 4 internal and 8 external hours. Fall 2026 uses 12 hours, stored with the rest of F26's numbers in `settings/sheetPolicy`.

## Stats and Past terms

`tracker.html` (`js/ops-tracker.js`) reads the brother's own records for the current term. The **Past terms** card
lists closed terms, newest first, and opens one as `tracker?term=F26`: read-only, loaded when opened from the brother's
own `$term/$uid` records, and stopped on the close day (`OpsCore.isClosedTerm`, `OpsCore.closeDay`, `OpsCore.pnmInTerm`,
`OpsCore.termOrder`). A carried charge reads "Carried to {term}". The card is hidden until the first term closes.
