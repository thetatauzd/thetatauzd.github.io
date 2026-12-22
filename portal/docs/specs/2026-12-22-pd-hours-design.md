# PD hours: design

2026-12-22. The owner asked for it "similar to service hour tracking" and confirmed the chapter vote passed; the
bylaws text is still to come. He left the open choices to the builder, so each one is listed below with its reason.
Every number can be changed on Chapter Settings.

## What it does

From Spring 2027 each brother and pledge logs professional development hours on the site, the PD chairs approve
them, and Stats shows how many are left. Fall 2026 is not touched.

## The rule, from the chapter slides (09/27 and 10/04/2026)

5 hours a semester for every brother and PNM.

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

1. **No demerits for falling short, for now.** No slide or note gives a penalty. `perHourShort` starts at 0. When the
   bylaws set one, type it on Chapter Settings: it then joins the service shortfall in the roll-over at Start.
2. **Extra PD hours erase nothing.** Nothing written says they do.
3. **Pledges owe 5 too** (the proposal says so), but PD hours are not on the initiation checklist: the Marshal's
   2027 guide does not list them for pledges. The Marshal page shows the number so nobody is surprised.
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
settings/policy/pd        { fromTerm: 'S27', hoursRequired: 5, pnmHours: 5, perHourShort: 0 }
settings/pdKinds/{kind}   { label, order, hours (0 = typed), dated, hint, off }
pdHours/{term}/{uid}/{id} { kind, kindLabel, title, hours, requestedHours, date, photoIds[], vouchedBy, description, name,
                            status: pending|approved|denied, submittedAt, reviewedBy, reviewedByName, reviewedAt, reviewNote }
proof/pd/{term}/{uid}/{photoId}
```

Math is in `OpsCore.pdSummary`. Before `fromTerm` it says `applies: false` and every page leaves PD hours out.

## Pages

- `log-pd`: the form and the brother's own entries.
- `pd-hours`: the queue, progress, and crediting everyone who came to an event at once.
- Home, Stats, Member Record, Demerits, Marshal, Semester Setup and Chapter Settings each show their part.

## Who can send

Active brothers and pledges, the same as excuses and service hours. Co-op, Abroad and Alumni members owe no hours, so
their menu, Home and Stats leave the forms out, and opening one says why.

## Order to go live

1. Publish the rules (new nodes only, nothing live reads them yet).
2. Merge.
3. An admin presses Recompute on User Management so the PD chairs and exec get the capability.
