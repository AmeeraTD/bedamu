# බෙදමු

Split trip and event expenses in rupees (LKR). No account, no limits, no server.
Events are saved in the organizer's browser. Friends open a read-only link that contains the event itself.

## Changing the app

`main` is what people use, so changes never go straight to it.

1. Start a branch: `git switch -c my-change`
2. Try it: `node dev-server.js`, then open http://localhost:5173
3. Test it: `node --test` for the calculations, `npm run test:screens` for the screens
4. Commit, push, and open a pull request on GitHub.
5. When **Calculations** and **Screens** are green, merge. The website updates by itself a few minutes later.

If a test fails, nothing is published and the old version stays up.
To undo a change that is already live, open its pull request on GitHub, choose **Revert**, and merge that.

Never upload a backup file to the repository. It contains your events.

## Run it on your computer

Needs Node.js. The app itself has no packages to install. Only the screen tests do: run `npm install` once.
On Windows they use the Edge that is already installed.
Opening `index.html` by double-clicking does not work, because browsers block modules on `file://`.

## Files

- `core.js`: money, splitting, balances and share links
- `store.js`: saving in the browser
- `app.js`, `style.css`: screens
- `preview.png`: the picture chat apps show for a link. If the site moves, update its address in `index.html`.
- `core.test.js`, `screens/`: the tests
- `.github/workflows/site.yml`: tests every change and publishes the website
- `sw.js`: offline support. If you add or rename a file, update its list and raise the cache version.

## Good to know

- Anyone with a share link can see that event. A sent link cannot be cancelled.
- A link shows the event as it was when shared. Send a new one after changes.
- Events stay after a refresh or restart. Clearing browser data deletes them, so use **Download backup**.
- **PDF** opens the browser's print screen. Choose **Save as PDF** there.
- Don't enter card, bank account or PIN numbers. The app blocks text with 10 or more digits in a row, but that won't catch everything.
- Avoid moving the site to a new address: saved events belong to the old address, so back up first.
- Sites under the same `YOUR-NAME.github.io` share browser storage, so only host code you trust there.
