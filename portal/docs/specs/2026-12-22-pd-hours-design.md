# PD hours: design

2026-12-22. The owner asked for it "similar to service hour tracking" and confirmed the chapter vote passed; the
bylaws text is still to come. He left the open choices to the builder, so each one is listed below with its reason.
Every number can be changed on Chapter Settings.

## What it does

From Spring 2027 each brother logs professional development hours on the site, the PD chairs approve
them, and Stats shows how many are left. Fall 2026 is not touched.

## The rule, from the chapter slides (09/27 and 10/04/2026)

5 hours a semester for every brother. The slides said pledges too; the chapter dropped that (choice 3).

| Kind | Hours | Asks for a date |
|---|---|---|
| Job offer (seniors) | 5 | no |
| Grad school acceptance or other post-grad plan (seniors) | 5 | no |
| Internship or part-time internship | 3 | no |
| Active research | 2 | no |
| Interview for a job or internship | 1 | yes |
| Exec or leadership role in another professional organization | 1 | no |
| Tong talk | 0.5 | yes |
| Company dinner | 2 | yes |
| Workshop | 1 | yes |
| Other | typed by the brother | yes |

## Choices made here

1. **Each hour short is 1 demerit next semester, like service** (owner's decision, 2026-12-22; no slide gave a number).
   It joins the service shortfall in the roll-over at Start. The number is on Chapter Settings.
2. **Extra PD hours erase nothing.** Nothing written says they do.
3. **Pledges owe none** (owner's decision, 2026-12-22): the Marshal gives them an individual PD project instead. A new
   brother in the semester he pledged owes none either. No page shows PD hours for them and the rules take none from them.
4. **An offer, internship, research or leadership role has no date to type.** An offer signed in the fall counts in the
   spring, and the date check would refuse it. The entry is filed on the day it is sent.
5. **A photo or a name, as for service.** The form tells brothers to cover the pay on an offer. Photos are readable by
   the brother, `pd` holders and admins only.
6. **The PD chair decides repeats.** No cap is written, so the review card shows what the brother already has.
7. **New capability `pd`** (PD hours), held by the PD chair and every exec position. It is not `service`: the two chairs
   are different people.
8. **Separate pages, not one page for both kinds of hours.** Service has events, a week board and extra-hour credit
   that PD does not. The live service pages stay as they are.

## Data

```
settings/policy/pd        { fromTerm: 'S27', hoursRequired: 5, perHourShort: 1 }
settings/pdKinds/{kind}   { label, order, hours (0 = typed), dated, hint, off }
pdHours/{term}/{uid}/{id} { kind, kindLabel, title, hours, requestedHours, date, photoIds[], vouchedBy, description, name,
                            status: pending|approved|denied, submittedAt, reviewedBy, reviewedByName, reviewedAt, reviewNote }
proof/pd/{term}/{uid}/{photoId}
```

Math is in `OpsCore.pdSummary`. Before `fromTerm`, and for pledges, it says `applies: false` and every page leaves PD hours out.

## Pages

- `log-pd`: the form and the brother's own entries.
- `pd-hours`: the queue, progress, and crediting everyone who came to an event at once.
- Home, Stats, Member Record, Demerits, Semester Setup and Chapter Settings each show their part.

## Who can send

Active brothers: the people who send excuses and service hours, without the pledges. Co-op, Abroad and Alumni members owe no hours, so
their menu, Home and Stats leave the forms out, and opening one says why.

## Order to go live

1. Publish the rules (new nodes only, nothing live reads them yet).
2. Merge.
3. An admin presses Recompute on User Management so the PD chairs and exec get the capability.
