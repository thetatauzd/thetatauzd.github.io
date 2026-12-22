Read CLAUDE.md in this folder; it applies to every AI coding tool.

Its rules that matter most are repeated here:
- This repository is public and GitHub Pages serves it. Never commit personal data (brothers' names next to demerits,
  standing, money or notes, phone numbers, private emails, student IDs, or any export of the database, the retired
  Tracker sheet or the family tree poster file). Test fixtures use invented names.
- The site is the record since December 2026 (the Tracker sheet is retired). Fall 2026 keeps its own numbers in
  `settings/sheetPolicy`: never delete it. No sheet sync, switch back or Google Form fallback comes back.
- Plain ES5 in IIFEs, no build step, no frameworks, Firebase Spark plan only. Ship code through GitHub pull requests.
- Rules check capabilities (finance, attendance, standards, service, pd, pledges, settings, tree, members); only an admin
  grants settings, standards, tree or members. Negative demerit totals are allowed. GPA, phone, emails and birthday are
  readable only by the brother, exec (members) and admins.
