# Resume uploads (design, 2026-12-25)

Owner's request: a member picks a PDF on the site instead of pasting a Drive link. It is kept in the chapter Drive of
regent@thetatauzd.org and shows in the Resume bank. A new upload replaces the old one. Taking it off the bank removes the file.

## What a member sees

One card, **Your resume**, in two places: at the top of the Resume bank page, and on the semester update in place of the
"Resume link" box and its tick. It saves at once, by itself: it is not part of Send, and it works when no update is open.

- Nothing stored: "Not in the resume bank." and the button **Upload a PDF**.
- Stored: "In the resume bank.", **Open**, **Replace** and **Remove**.
- Always, before a file is picked: "PDF, 5 MB at most. Every member, pledges included, can open it, and so can anyone who has the link."
  Uploading is the OK for the resume bank, so there is no separate tick.
- An officer who fills in an update for someone (`update?uid=`) uses the same card for that person.
- A link pasted before this change stays, opens as before, and can be replaced or removed.

## How it works

1. The page checks the file (starts with `%PDF-`, 5 MB at most) and sends it to the regent@ script with the member's sign-in.
2. The script checks the sign-in with Google, reads the caller's own `users/{uid}` with that sign-in, and saves the file:
   the first time as a new file in the folder "Resume bank", after that as new content of the same file, so the link stays.
   It shares that one file with "anyone with the link can view" and answers `{ ok: true, url }`.
3. The page writes `memberProfiles/{uid}`: `resumeUrl` and `resumeBankOk: true` in one update. The script never writes to the database.

Remove: the page first clears `resumeUrl` and sets `resumeBankOk: false` (so it is off the bank whatever happens next), then asks
the script to stop sharing the file and move it to the trash (Google deletes it after 30 days). If the script fails, the card says that
the file may still be in the chapter Drive and keeps **Remove** there to try again.

Deleting an account on User Management asks the script to remove that person's file too.

## The script

`portal/apps-script/RegentResumes.gs`, part of the regent@ script (version 4). Two actions:

| Action | Body | Answer |
| --- | --- | --- |
| `saveResume` | `{ idToken, data: base64, uid? }` | `{ ok: true, url }` |
| `removeResume` | `{ idToken, uid? }` | `{ ok: true, removed: number of files }` |

- Who: any approved member for their own resume (not a pending sign-up, the same test as the `memberProfiles` rule). With another person's `uid`:
  admins and the `members` capability only.
- Permission: `drive.file`, which lets the script see and change **only files it made itself**. It cannot see anything else in
  regent@'s Drive. Never ask for the full Drive permission.
- One file for each person, found by a private mark on the file (`appProperties.uid`), so nothing is kept in the script's properties
  but the folder's id. If there is ever more than one, the newest is kept and the others go to the trash.
- The file is named after the person, never after the uploaded file: the name comes from `users/{uid}` for one's own resume and from
  `directory/{uid}` for someone else's, because the `members` capability alone may not read `users`.
- It does not wait for emails that are being sent: it uses a lock of its own.
- Other actions keep their small body limit.

## Not in this

- No database rules change: `resumeUrl` (https, 500 characters) and `resumeBankOk` stay as they are.
- The 29 resumes in the old chapter Gmail's Drive stay there until their owners upload a new one, or until they are moved in a
  separate step. That account must stay until then.
- No Word files, no pictures, no preview, no second resume.

## Before it goes live

1. Paste the script and its manifest as regent@, run `setup`, allow the Drive permission, deploy a new version. The script goes first:
   without it the card can only say that uploads are not set up yet.
2. Upload, replace and remove with a small test PDF and with one just under 5 MB (`portal/apps-script/README.md`, step 10 of the setup),
   then merge the site.
