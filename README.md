# callmint-super-intelligence
CallMint Super Intelligence — an AI-first platform to help people turn ideas into applications, tools, and eventually games.

## Public site notes
- Static HTML, CSS and a little JavaScript. No build step: serve the folder (for example `python3 -m http.server`) and open `index.html`.
- The header and footer are repeated in each page, so a navigation change must be made in every `.html` file.
- Product status labels are used consistently: **Early prototype** (can be tried today) and **In development** (not available to the public). Do not describe a feature as available until it works.
- `js/app-config.js` keeps `accountsOpen: false`. Log in and Sign up stay placeholders until the app is live and tested.
- `sitemap.xml` is written by hand: add new indexable pages to it. Pages that are not ready for search engines carry `noindex` (login, signup, solutions, enterprise, privacy and terms drafts, 404).
- `privacy.html` and `terms.html` are drafts pending legal review.
