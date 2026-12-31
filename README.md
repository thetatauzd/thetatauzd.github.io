# Theta Tau Zeta Delta at the University of South Carolina

Official website for the Zeta Delta chapter of Theta Tau Professional Engineering Fraternity at USC. Hosted on GitHub Pages at [www.thetatauzd.org](https://www.thetatauzd.org).

---

## Running Locally

No build tools needed. `dev-server.py` serves the repo root the way GitHub Pages does (extensionless
paths such as `/rush` work):

```bash
python3 dev-server.py 8080
# then open http://localhost:8080
```

---

## Project Structure

```
/
├── index.html               # Homepage
├── brotherhood.html         # Brotherhood page
├── profession.html          # Professional development
├── service.html             # Community service
├── rush.html                # Rush information (dynamic open/closed)
├── sponsors.html            # Current sponsors, sponsorship levels, donations
├── newsletter.html          # Newsletter archive (read from Firebase)
├── 404.html                 # Not-found page
│
├── css/
│   └── design.css           # The only public stylesheet: colors, type, header, footer, every section
│
├── js/
│   ├── hero-video.js        # The 5 second drone shot on the home page
│   ├── nav.js               # Closes the phone menu on Escape or an outside tap (it opens without JavaScript)
│   ├── rush-config.js       # Rush open/closed fallback, GroupMe and interest-form links
│   ├── rush-strip.js        # "Next rush" line on the home page (same setting as the Rush page)
│   ├── site-stats.js        # Chapter numbers on the home, brotherhood, service and sponsors pages (live totals from site/stats)
│   ├── awards.js            # National awards list on the home page
│   ├── newsletter-config.js # NEWSLETTER_GATEWAY_URL (the sign-up web app)
│   └── newsletter-signup.js # "Get the next issue by email" box
│
├── Images/
│   ├── photos/              # Responsive photo sets made by scripts/make-images.sh (<slug>-<width>.webp/.jpg)
│   ├── brand/               # Palmetto logo, Coat of Arms, app icons
│   ├── logos/               # Company logos on the profession page
│   ├── video/               # Short silent highlight reels and their posters
│   ├── email/               # Newsletter email pictures (never rename or delete them: sent emails link to them)
│   └── rush/                # Rush poster and event cards (fallback for the Website page)
│
├── scripts/
│   ├── site-parts/          # What pages share: head, header, footer and rush facts of the public pages; head, header and cache number of the portal
│   ├── site-parts.js        # Copies those parts into every page; --check says if a page is out of step
│   ├── make-images.sh       # Photo -> responsive WebP/JPEG sets (macOS: sips + cwebp; run in a normal Terminal)
│   ├── brand-tool.swift     # Lifts/trims logos for Images/brand
│   ├── publish-rules.sh     # Safe Firebase rules publish (needs a Firebase project Owner)
│   ├── *-tests.js           # Node test suites: run each with node (ops-tests.js first)
│   ├── ids-check.js         # Every id a portal script looks up must exist in its page
│   ├── layout-check.js      # In a signed-in tab: layout report at 375 and 1366 px
│   └── totals-check.js      # In a signed-in tab: Fall 2026 totals unchanged
│
├── portal/                  # Brother Portal (Firebase-backed)
│   └── (see portal/README.md)
│
├── dev-server.py                  # Local server: python3 dev-server.py 8080
├── firebase-database.rules.json   # Firebase Realtime Database security rules (only security)
├── firebase.json                  # Needed by scripts/publish-rules.sh
├── _config.yml                    # What GitHub Pages does not serve
├── CNAME, sitemap.xml, robots.txt # Domain, search engines
└── CLAUDE.md, AGENTS.md           # Rules for anyone (or any AI tool) changing the code
```

---

## What to Update Each Semester

| What | Where |
|---|---|
| **Rush open/closed, title, GroupMe link, interest form, poster and event cards** | Portal → Admin → **Website** (no code). Saved under `site/rush` in Firebase and read by `rush.html`. If nothing has been saved there, the page falls back to `js/rush-config.js` and the pictures in `Images/rush/`. |
| **Photos anywhere on the site** | Put the original in a folder, run `sh scripts/make-images.sh <folder>` and paste the printed `<picture>` markup. Never reuse a published filename: give a new photo a new name. |
| **Rush schedule graphics (fallback only)** | `rush.html`: the `FALL 2026 RUSH GRAPHICS` block, used only when nothing is saved on the Website page. |
| **Officers and contact emails** (footer of every public page) | `scripts/site-parts/footer.html`, then run `node scripts/site-parts.js` |
| **Dues, trip costs, who can join, hours a week** (home and rush pages) | `scripts/site-parts/rush-facts.html`, then run `node scripts/site-parts.js` |
| **Menu of the public pages** | `scripts/site-parts/header.html`, then run `node scripts/site-parts.js` |
| **Sponsors and sponsorship levels** | `sponsors.html`; the home page also thanks the current sponsor |
| **Company logos and the summer internship list** | `profession.html`, with the logos in `Images/logos/` |
| **Brotherhood / service / profession photos** | `Images/photos/`, made with `scripts/make-images.sh` (see "Photos anywhere on the site") |

### Rush Page Status (`js/rush-config.js`)

This file is the fallback only: whatever an admin saves on Portal → Admin → **Website** wins over it, except a semester whose rush is
over. Nobody types the next semester: `RUSH_DATES` in this file works it out from the date (spring until the end of January, fall until the
end of September, then spring). Tests: `node scripts/rush-dates-tests.js`.

```js
window.RUSH_CONFIG = {
  isOpen: false,                       // true shows the schedule, signup and GroupMe; false shows the "Rush has closed" banner
  nextSemester: RUSH_DATES.next(),     // closed banner: "Next rush: ..."
  rushTitle: RUSH_DATES.next() + " Rush",
  ctaLine: "Join the Rush GroupMe to keep up with every event.",
  rushLinkUrl: "",               // the current GroupMe invite; "" hides the button
  interestFormUrl: "",           // interest-list Google Form, shown all year; "" hides it
  staticCardsSemester: "Fall 2026"  // semester of the poster and cards in Images/rush/f26/
};
```

The comments at the top of `js/rush-config.js` say what to change to open rush from this file when the Website page cannot be used.

---

## Brand Colors

| Color | Hex | Usage |
|---|---|---|
| Dark Red | `#8B0000` | Primary headings, buttons |
| Gold | `#FFCC33` | Accents, active states, highlights |
| Cream | `#F7F5F0` | Page background |

The Brother Portal uses its own Collegiate heritage palette (cream page, paper cards, maroon header with a gold line), defined at the top of `portal/css/portal.css`.

From the 2018 Theta Tau style guide. Dark red and gold are the `--maroon` and `--gold` tokens at the top of `css/design.css`, the one stylesheet every public page loads.

---

## Deployment

Hosted on **GitHub Pages**: every push to `main` deploys automatically. The `CNAME` file sets the custom domain `thetatauzd.org`.

No build step required. All files are static HTML/CSS/JS.

---

## Brother Portal

A private, Firebase-backed member portal lives at `/portal/`. It requires a USC Google or personal Gmail account and admin approval to access. Full setup and technical documentation in **`portal/README.md`**.

Features: Google Sign-In, role-based access, live voting system (rush bids, motions, PNM votes), session history, Excel export, synchronized event timer, embedded chapter calendar, the family tree and newsletters. **Chapter Ops** is the chapter's record: Stats (demerits, dues, service, standing, past terms), the excuse and service-hours forms, and the officer pages (Attendance, Demerits, Treasurer, Review service hours, Review PD hours, Marshal, Semester setup, Chapter settings). A new exec starts with **`portal/docs/exec-handover.md`**.

---

## Contact

The current officers are listed in the footer of every public page (see "Officers and contact emails" above). Update them
after each election.
