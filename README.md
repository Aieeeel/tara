# Tara
Records runs, rides and walks in a phone browser. Plain HTML, CSS and JavaScript, no build step, no server.

- `app/` is the whole site. `core.js` is the maths, `app.js` the screens, `sw.js` offline use.
- Preview: `./serve.sh`, then http://localhost:8731. GPS needs https or localhost.
- Tests: `node --test tests/core.test.js` and `node tests/offline.mjs` (opens, records and saves without a connection)
- Online: https://aieeeel.github.io/tara/, served from the `gh-pages` branch. To update: commit, then `git subtree push --prefix app origin gh-pages`.
- After a change, raise the number in `sw.js` (`tara-1`), so phones take the new version.
- Activities stay in the browser (IndexedDB). There are no accounts.
- Map: OpenStreetMap tiles. Keep the credit on the map and never download tiles in bulk.
