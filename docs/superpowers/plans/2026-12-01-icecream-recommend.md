# Ice Cream Order & Recommendation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a static ice cream ordering site that guesses a returning user's next order from the ingredients they liked, asks "did we guess right?", and logs every order to Google Sheets.

**Architecture:** Plain HTML/CSS/ES-module JS served by GitHub Pages. The recommender is a pure module (`recommend.js`) tested with `node --test`. A Google Apps Script web app bound to the Sheet acts as the API: `doGet` returns a nickname's past orders, `doPost` appends one row.

**Tech Stack:** HTML, CSS, vanilla JS (ES modules), Node 26 built-in test runner (`node --test`, no npm installs), Google Apps Script, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-01-icecream-recommend-design.md`

## Global Constraints

- No build step and no npm dependencies. `package.json` exists only to set `"type": "module"` and the `test` script.
- The UI text is in Thai.
- Nicknames are matched with `trim().toLowerCase()`.
- Sheet columns, in this order: `timestamp | nickname | guessed_menu | guess_correct | ordered_menu`.
- For a first-time user, `guessed_menu` and `guess_correct` are blank.
- The site POSTs a `text/plain` body containing JSON, never `application/json`, to avoid a CORS preflight.
- Never show "สั่งแล้ว ✓" until the save succeeds.
- The guess is shown before the menu. The menu is never shown first to a user who has history.
- Layout targets laptop screens and stays usable at 375px width.

## Review Focus

1. A blank or whitespace-only nickname must not start a session; the start button does nothing and shows a hint.
2. A history containing a menu name that is no longer in `menu.js` must be ignored, not crash the guess.
3. Double-clicking "สั่ง" or "ใช่ สั่งเลย" must write only one row. Disable buttons while saving.
4. Thai nicknames, spaces, and mixed case must round-trip: the GET URL encodes the name, and both sides normalize it.
5. If `config.js` has no URL, or Apps Script is unreachable, show an error with "ลองใหม่"; never show "สั่งแล้ว ✓".

---

## File Structure

| File | Responsibility |
|------|----------------|
| `package.json` | `"type": "module"`, `"scripts": {"test": "node --test"}` |
| `menu.js` | `export const MENU` — the menu data the user edits |
| `recommend.js` | Pure functions `normalizeName` and `guessMenu` |
| `recommend.test.js` | Unit tests for `recommend.js` and the shape of `MENU` |
| `config.js` | `export const API_URL = ""` — Apps Script web app URL |
| `api.js` | `fetchHistory`, `saveOrder` — the only code that talks to Apps Script |
| `app.js` | Screens and flow; uses `api.js`, `recommend.js`, `menu.js` |
| `index.html`, `style.css` | Markup and styling |
| `apps-script/Code.gs` | `doGet`, `doPost` to paste into the Sheet's Apps Script editor |
| `README.md` | Setup steps for Sheets, Apps Script, and GitHub Pages; accuracy formula |

---

### Task 1: Menu data and recommender

**Files:**
- Create: `package.json`, `menu.js`, `recommend.js`
- Test: `recommend.test.js`

**Interfaces:**
- Produces:
  - `MENU: Array<{ name: string, ingredients: string[] }>` from `menu.js`. It has 8–10 items with unique names. Ingredients are Thai strings, 2–4 per item, and items share ingredients so the scoring can tell them apart.
  - `normalizeName(raw: string): string` returns `raw.trim().toLowerCase()`.
  - `guessMenu(orderedNames: string[], menu: MENU): {name, ingredients} | null`

- [ ] **Step 1: Write `package.json`** with `{"type": "module", "scripts": {"test": "node --test"}}`.

- [ ] **Step 2: Write the failing tests in `recommend.test.js`** using `node:test` and `node:assert/strict`. Use a small inline test menu, not `MENU`, so the tests do not change when the user edits the menu:

```js
const M = [
  { name: "A", ingredients: ["choc", "banana"] },
  { name: "B", ingredients: ["choc", "almond"] },
  { name: "C", ingredients: ["matcha", "redbean"] },
];
// normalizeName
assert.equal(normalizeName("  Mint "), "mint");
assert.equal(normalizeName(" มิ้นท์ "), "มิ้นท์");
// no history -> null
assert.equal(guessMenu([], M), null);
// ingredient scoring: ordered A twice -> choc:2, banana:2 -> A=4, B=2, C=0
assert.equal(guessMenu(["A", "A"], M).name, "A");
// shared ingredient lifts an unordered item: ordered A, B -> choc:2 banana:1 almond:1 -> A=3, B=3, tie
// tie -> most-ordered item; A and B ordered once each -> menu order -> A
assert.equal(guessMenu(["A", "B"], M).name, "A");
// tie broken by order count: A, B, B -> choc:3 banana:1 almond:2 -> A=4, B=5 -> B
assert.equal(guessMenu(["A", "B", "B"], M).name, "B");
// unknown names ignored (Review Focus 2)
assert.equal(guessMenu(["Gone"], M), null);
assert.equal(guessMenu(["Gone", "C"], M).name, "C");
// MENU shape
assert.ok(MENU.length >= 8 && MENU.length <= 10);
assert.equal(new Set(MENU.map(m => m.name)).size, MENU.length);
MENU.forEach(m => assert.ok(m.ingredients.length >= 2));
```

- [ ] **Step 3: Run `npm test`.** Expected: FAIL, because the modules do not exist yet.

- [ ] **Step 4: Implement `menu.js` and `recommend.js`.** `guessMenu` works like this:
  1. Drop names that are not in `menu`.
  2. If none remain, return `null`.
  3. Count each ingredient across the remaining orders.
  4. Score each item as the sum of its ingredients' counts.
  5. Pick the highest score. Break ties by how often the user ordered the item, then by index in `menu`.

- [ ] **Step 5: Run `npm test`.** Expected: all tests pass.

- [ ] **Step 6: Commit.**

```bash
git add package.json menu.js recommend.js recommend.test.js
git commit -m "feat: add menu data and ingredient-based recommender"
```

---

### Task 2: Apps Script API

**Files:**
- Create: `apps-script/Code.gs`

**Interfaces:**
- Produces (the HTTP contract that `api.js` relies on):
  - `GET <API_URL>?name=<encoded nickname>` returns `{"orders": ["<ordered_menu>", ...]}` in sheet order. It includes only rows whose normalized nickname matches.
  - `POST <API_URL>` with a `text/plain` body `{"nickname","guessed_menu","guess_correct","ordered_menu"}` appends `[new Date(), nickname, guessed_menu, guess_correct, ordered_menu]` and returns `{"ok": true}`.
  - `guess_correct` is `true`, `false`, or `""`. `guessed_menu` is `""` when there was no guess.

- [ ] **Step 1: Write `Code.gs`.**
  - Use `SpreadsheetApp.getActiveSpreadsheet().getSheets()[0]`.
  - If the sheet is empty, write the header row first.
  - Normalize the nickname with `String(x).trim().toLowerCase()` on both write and read.
  - Return JSON with `ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)`.
  - In `doPost`, wrap the append in `LockService.getScriptLock()` so two shared-laptop clicks cannot interleave.
  - Wrap both handlers in try/catch and return `{"ok": false, "error": message}` on failure.

- [ ] **Step 2: Check the syntax locally.** Run `node --check apps-script/Code.gs`. Expected: no output, exit 0. Apps Script itself is verified in Task 4.

- [ ] **Step 3: Commit.**

```bash
git add apps-script/Code.gs
git commit -m "feat: add Apps Script endpoints for history and orders"
```

---

### Task 3: Site UI and flow

**Files:**
- Create: `config.js`, `api.js`, `app.js`, `index.html`, `style.css`

**Interfaces:**
- Consumes: `MENU`, `normalizeName`, `guessMenu` from Task 1, and the HTTP contract from Task 2.
- Produces:
  - `config.js`: `export const API_URL = ""`
  - `api.js`: `fetchHistory(nickname: string): Promise<string[]>` and `saveOrder({nickname, guessed_menu, guess_correct, ordered_menu}): Promise<void>`. Both throw `Error` on a network failure, a non-OK response, `ok:false`, or an empty `API_URL`.

- [ ] **Step 1: Implement `api.js`.**
  - Use `fetch(API_URL + "?name=" + encodeURIComponent(nickname))`.
  - POST with `headers: {"Content-Type": "text/plain;charset=utf-8"}` and `body: JSON.stringify(order)`.
  - If `API_URL` is empty, throw `Error("ยังไม่ได้ตั้งค่า API_URL ใน config.js")`.

- [ ] **Step 2: Implement the screens in `index.html` and `app.js`.** Each screen is a `<section>`, and only one is shown at a time:
  1. **ชื่อเล่น:** an input and a "เริ่ม" button. Enter also submits. A blank name shows "กรุณากรอกชื่อเล่น" (Review Focus 1).
  2. **กำลังโหลด:** shown during `fetchHistory`. On error, show the message with "ลองใหม่" and "กลับ".
  3. **เดา:** shown only if `guessMenu` returns an item. It shows "เราเดาว่าคุณจะสั่ง…" with the name and ingredients.
     - "ใช่ สั่งเลย" saves with `guess_correct: true` and `ordered_menu: guess.name`.
     - "ไม่ใช่ ขอดูเมนู" opens the menu, and that later order saves with `guess_correct: false`.
  4. **เมนู:** one card per `MENU` item showing the name, the ingredients joined with ", ", and a "สั่ง" button. With no guess, save `guessed_menu: ""` and `guess_correct: ""`.
  5. **สั่งแล้ว ✓:** shows the ordered item. After 3 seconds, or on clicking "คนถัดไป", reset to screen 1 with a cleared input.

  While `saveOrder` runs, disable every order button (Review Focus 3). On failure, re-enable the buttons, keep the same screen, and show the error with a "ลองใหม่" button that retries the same order (Review Focus 5).

- [ ] **Step 3: Style `style.css`.**
  - Center the content column with `max-width: 960px`.
  - Lay the menu out as a CSS grid with `repeat(auto-fill, minmax(220px, 1fr))`.
  - Give buttons a visible `:focus-visible` style and a `disabled` style.
  - Avoid horizontal scrolling at 375px.

- [ ] **Step 4: Verify in the browser with a stubbed `fetch`.**
  - Run `python -m http.server 8000` in the background and open `http://localhost:8000`.
  - In the page, replace `window.fetch` with a stub whose GET returns `{"orders":[]}` for "new" and `{"orders":["<MENU[0].name>"]}` for "mint", and whose POST records bodies and returns `{"ok":true}`.
  - Check these cases:
    - "  " shows the hint.
    - "new" goes straight to the menu, and an order posts blank `guessed_menu` and `guess_correct`.
    - "Mint" shows the guess. "ใช่" posts `guess_correct:true`.
    - "mint", then "ไม่ใช่", then ordering another item posts `guess_correct:false` with both names.
    - A POST stub that rejects shows the error and no ✓, and "ลองใหม่" then succeeds.
    - A double-click on "สั่ง" posts once.
    - The layout has no horizontal scroll at 375px.
  - Note: `API_URL` must be non-empty for the stub test. Set it temporarily in the console or in `config.js`, and restore `""` before committing.

- [ ] **Step 5: Commit.**

```bash
git add config.js api.js app.js index.html style.css
git commit -m "feat: add ordering UI with guess-first flow"
```

---

### Task 4: Setup guide, live check, deploy

**Files:**
- Create: `README.md` (replaces the empty `readme`, which is deleted with `git rm readme`)
- Modify: `config.js` (real `API_URL`, once the user provides it)

- [ ] **Step 1: Write `README.md` in Thai.** Number every step:
  1. Create a Google Sheet.
  2. Open Extensions, then Apps Script, and paste `apps-script/Code.gs`.
  3. Choose Deploy, then New deployment, then Web app. Set "Execute as: Me" and "Who has access: Anyone". Authorize, then copy the URL.
  4. Paste the URL into `config.js`, then commit and push.
  5. On GitHub, open Settings, then Pages. Choose "Deploy from a branch", `main`, and `/ (root)`.
  6. Open `https://ad-xerline.github.io/recomandation/`.

  Also include:
  - The accuracy formula: `=COUNTIF(D:D,TRUE)/(COUNTIF(D:D,TRUE)+COUNTIF(D:D,FALSE))`
  - How to edit `menu.js`.
  - A warning that the URL is public, so store nicknames only.
  - A note that editing `Code.gs` needs "Manage deployments", then a new version, or the old code keeps running.

- [ ] **Step 2: Commit the README.**

- [ ] **Step 3: User does README steps 1–4.** This step needs their Google account, so pause and ask them for the web app URL.

- [ ] **Step 4: Run a live check against the real URL from localhost.**
  - Order once as "test-new".
  - Order again as "Test-New ". The guess should appear.
  - Answer "ใช่", then another round answering "ไม่ใช่".
  - The Sheet should have 3 rows with the expected columns. Nickname normalization must hold, and no CORS errors may appear in the console.
  - Ask the user to delete the test rows afterwards.

- [ ] **Step 5: Commit `config.js` and push.** Pushing to `origin main` is outward-facing, so confirm with the user first.

- [ ] **Step 6: User enables GitHub Pages** (README step 5), because `gh` is not installed. Then open the Pages URL and repeat one order to confirm it works when deployed.
