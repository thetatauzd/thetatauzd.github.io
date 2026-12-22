# Meeting minutes: design and first version

2026-12-22. The owner asked to start figuring minutes out. This is the proposal, with a working first version on the
branch `minutes`. Nothing here is live until he says so. The points only he can settle are at the end.

## How it works today

The Scribe keeps the minutes (bylaws Art. III Sec. 6). Each week the Scribe copies the chapter slides into an email and
sends it the day after chapter. There is no place to look one up later, the dates are often wrong, forms get lost in
old emails, and the count present, motions and votes are not written down. The incoming exec asked for every form link
in one list, by week, on the portal.

## What it does

**Chapter minutes** (every brother, in the name menu)
- **Due soon**: every form or link with a due date still ahead, soonest first.
- **All links and forms**: every link of the semester, by week.
- One row per meeting, newest open: date, place, times, count present and quorum, links and forms, new business with
  the result, then a section per chair and officer. Slides are linked.
- Past terms with a term picker.

**Write minutes** (Chapter Ops menu, `attendance` capability: the Scribe and exec)
- Pick the chapter from the events list: the title, date, start and count present fill in from roll call.
- The headings are the ones the slides already use, in the same order. An empty heading is left out.
- New business has its own rows: what was moved, the result and the count.
- Links have a label, an address and a due date.
- The draft saves itself. Brothers see nothing until **Publish**. A change after that shows "Corrected" and the reason.
- **Copy for email** gives the whole text ready to paste into the email the Scribe sends now.
- A check before publishing points at anything that looks like a phone number, a private email, a payment address or a
  student ID, and at words that suggest ritual. It warns; the Scribe decides.

## Choices made here

1. **Pledges cannot read them.** Chapter talks about pledges and bids. This is the safe start and one line to change.
2. **Count present, never names.** Who was absent stays on roll call, which only officers read.
3. **No new capability.** Whoever takes roll writes the minutes, so nobody needs new permissions.
4. **Drafts live in their own node.** A rule that lets brothers read a term would let them read its drafts too.
5. **Exec meeting notes stay in Google Docs.** They name people with concerns, and the exec folder already keeps them
   private.
6. **The site does not send the email yet.** GitHub Pages cannot. The regent@ script that sends newsletters could, as
   a later step.
7. **A save never goes over someone else's**, and unsaved text is kept on the device until the database has it.
8. **Old minutes are not imported.** They exist only in inboxes. Start clean in Spring 2027.

## Data

```
minutes/{term}/{id}        { title, date, type, eventId, place, start, end, present, active, slidesUrl,
                             links[]: { label, url, due }, business[]: { what, result, yes, no, abstain, note },
                             sections: { key: text }, publishedAt, publishedBy, publishedByName, correctedAt, correctedNote }
minutesDrafts/{term}/{id}  the same fields, unfinished, plus updatedAt, updatedBy, updatedByName
```

Rules: `minutes/{term}` is readable by every approved member who is not a pledge; `minutesDrafts/{term}` by admins and
`attendance` holders; both are written by admins and `attendance` holders,
one meeting at a time, and only an admin can delete published minutes. An address must start with http(s). Pure code and its tests:
`js/minutes-core.js`, `scripts/minutes-tests.js`.

## For the owner to settle

1. May pledges read the minutes, or a version without new business?
2. Does the chapter approve last week's minutes at the next meeting? If so, an "Approved" mark is one more button.
3. Should the site email them from regent@ (full text, or a short note with a link)?
4. May alumni read them? They can for now, like every approved member who is not a pledge.
5. Should bylaw changes have their own row type with the date first proposed in writing, as the bylaws require?
