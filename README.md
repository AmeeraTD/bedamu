# බෙදමු

Split trip and event expenses in rupees (LKR). No account, no limits, no server.
Events are saved in the organizer's browser. Friends open a read-only link that contains the event itself.

## Put it online with GitHub Pages

1. Create a public repository on GitHub.
2. Upload every file in this folder to it.
3. Open **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or two the site is at `https://YOUR-NAME.github.io/YOUR-REPO/`.

Never upload a backup file to the repository. It contains your events.

## Run it on your computer

Needs Node.js. Run `node dev-server.js`, then open http://localhost:5173.
Opening `index.html` by double-clicking does not work, because browsers block modules on `file://`.

Run the tests with `node --test`.

## Files

- `core.js`: money, splitting, balances and share links
- `store.js`: saving in the browser
- `app.js`, `style.css`: screens
- `preview.png`: the picture chat apps show for a link. If the site moves, update its address in `index.html`.
- `.github/workflows/test.yml`: runs the tests on GitHub after every push
- `sw.js`: offline support. If you add or rename a file, update its list and raise the cache version.

## Good to know

- Anyone with a share link can see that event. A sent link cannot be cancelled.
- A link shows the event as it was when shared. Send a new one after changes.
- Events stay after a refresh or restart. Clearing browser data deletes them, so use **Download backup**.
- **PDF** opens the browser's print screen. Choose **Save as PDF** there.
- Don't enter card, bank account or PIN numbers. The app blocks text with 10 or more digits in a row, but that won't catch everything.
- Avoid moving the site to a new address: saved events belong to the old address, so back up first.
- Sites under the same `YOUR-NAME.github.io` share browser storage, so only host code you trust there.
