# Pledge page, weekly form and pledge dashboard

Decided by the owner on 2026-12-27: the short version first. A pledge signs up at the first meeting, sees dates, links, hours and what they
owe, and fills in one short form a week. The Marshal, the Pledge Aunt and the Pledge Uncle share one dashboard. Live before the first
meeting (February 4, 2027). The longer version (handbook, self-ticked checklist, editor with preview) is not part of this.

It replaces the Google Form of each week and the spreadsheet the answers were typed into.

## Rules for the design
- If nobody touches the dashboard for two weeks, everything a pledge needs still works.
- A pledge never types what the site knows: their name, their service hours, how many.
- A pledge never sees anything that is only for brothers: no chapter calendar, no Voting, nothing about the vote on pledges.
- Nothing here changes a demerit, a charge or a date of the semester.

## What a pledge sees
**Home** (`index.html`, `js/home-pledge.js`), instead of the brother cards: the **Weekly form** card (this week first, then every open week that was
not sent), **Next** (day, time, place, what to bring, what to pay), their numbers (coffee chats with brothers, exec and alumni, events, service
hours with how many are internal, meetings with late and excused, paid), the semester overview and the PD project in the Marshal's words, all dates, the links of the class, then the pages of their menu. Not in a class yet: one
line says who puts them in it.

**Weekly form** (`pledge-week.html`, `js/pledge-week.js`): one week at a time, Monday to Sunday. Tick the brothers they had a coffee chat with
(exec first, those met before last), alumni one per line, tick the events, anything not on the list, a note, dietary restrictions (filled in
with the last answer). Send, and send again as often as they like while the week is open. What is not sent stays on the phone until it is sent
or they sign out. Service hours are not typed here.

**Sign-up**: `thetatauzd.org/portal/join`, also a QR picture on the dashboard, opens the sign-in page as **Pledge sign-up**: Google, name, Sign
up. No roll number and no question who they are. Then the waiting page, which moves on by itself.

## When a week is open (the owner was not sure; this is the default)
A week opens by itself on its Monday and stays open. Nobody has to press anything. One button on the dashboard closes a week and opens it
again. A closed week is refused by the rules, not only hidden. Why not open and close by hand at each meeting: the week somebody forgets it,
nobody can send, and whoever was ill is locked out.

## The dashboard (`marshal.html`, menu name **Pledge dashboard**)
For holders of `pledges`; `standards` holders see the same and change nothing.
- **Class**: one row per pledge. **Open** shows each week (who, what, when sent), the exam ticks, **Initiated** and **De-pledge**.
- **Weekly form**: who has sent it, what they wrote, **Close** / **Open again**, the events of the week, and **Get events from the calendar**.
- **Meetings**: the roll, Present, Late, Excused or Unexcused. Late counts as there. Two people can take it on two phones: only what was tapped on a phone is written from it.
- **Set up**: who waits to be let in, the sign-up code, and the class: name, time, place, note, dates with what to pay, the semester overview, the PD project, links. **New class** starts
  with the rows of the class before, without their days. Everything can be changed later, except that a date with a saved roll stays.

## Data
| Path | Holds | Read | Write |
|---|---|---|---|
| `pledgeClasses/{id}` | plus `time`, `place`, `note`, `overview`, `project`, `links/{key}: { label, url, order }`; a meeting gains `pay`, `where`, `order`; `init` is the initiation | plus a pledge of that class | as before |
| `pledgeForms/{classId}/{monday}` | `closed`, `events/{key}: { title, date }`, `updatedBy`, `updatedAt`. No record: the week is open and has no list | `pledges`, `standards`, admin; a pledge of that class | `pledges`, admin |
| `pledgeWeeks/{classId}/{uid}/{monday}` | `chats/{uid}: true or 'exec'`, `alumni`, `events/{key}: true`, `other`, `note`, `diet`, `sentAt` | `pledges`, `standards`, admin; self | self while a pledge of that class and the week is not closed; an admin deletes them with the account |
| `pledgeAttendance/{classId}/{m}/{uid}` | plus `late` (with `present: true`) and `excused` (with `present: false`) | plus self | as before |
| `ledger/{term}/{uid}` | as before | plus `pledges` holders, while that person's status is `pnm` | as before |
| `users/{uid}`, `directory/{uid}`, `statusHistory/{uid}/{id}` | as before | as before | plus `pledges` holders: only a waiting sign-up that asked for Pledge, only into `pnm`, same name and email, no positions, no capabilities, never themselves |

"A pledge of that class": status `pnm`, `pledges/{uid}/classId` is that class, and there is no `depledgedAt`.

## Numbers
- `js/pledge-core.js` (`PledgeCore`, pure) works out everything both sides show, so a pledge and the Marshal always see the same number.
- Each brother and each alumnus counts once in the semester. `'exec'` is stored with the chat, so it still counts as one after elections.
- Goals: `policy.pledge.chats` 40 and `alumniChats` 3 (the numbers of the Fall 2026 sheet); exec is everybody who holds one of the seven positions.
- **Ready** stays the bylaws' list: hours (12, at least 4 internal: `policy.service.pnmHours`, `pnmInternal`, from S27), weeks, exams. Coffee chats are not in it.
- The next payment is the first date by which the sums to pay add up to more than what was paid or waived.

## Calendar list
`CalendarCore.between` for the weeks of the class. Never offered: chapter, voting, initiation, committee and lock-in entries, birthdays, "No ...",
and titles with exec, officer, standards, ritual, bid, vote, PNM or pledge in them. Entries without a time are offered unticked. The regent@
script lets a holder of `pledges` read the calendar (until it is pasted again, only exec can press the button; events can always be typed).

## Change these together
`scripts/pledge-core-tests.js` (numbers), `scripts/pledge-pages-tests.js` (the pages, on the real rules through `scripts/lib/rules.js`), section 15 of
`scripts/rules-check.js` (who may do what), `scripts/login-tests.js` (sign-up), `scripts/help-tests.js` (the Marshal's guide).

## Also in this change
- Pledges are no longer sent to the update page before anything else; the button stays on their Home. Officer help opens during an update window.
- A payment plan counts through its whole last day.
