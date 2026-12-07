# Visit Forecast and Back-Office Prep Plan: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Do four things:
- Forecast customer visits by weekday.
- Forecast item demand, turn it into a prep plan, and rank new items for launch, all on a back-office screen.
- Re-seed with dated sim data whose tastes match.

**Architecture:**
- Apps Script v4 returns each order's timestamp and accepts timestamps on sim rows.
- It serves `?all=1` for the back office.
- New pure module `forecast.js` holds the math and is unit-tested.
- `app.js` gets one new screen, `#screen-admin`, opened from a header button.
- `scripts/simulate.js` gains weekly habits and sharper taste rules.

**Tech Stack:** Vanilla ES modules, no build step, `node --test`, Google Apps Script.

**Spec:** `docs/superpowers/specs/2026-12-07-forecast-backoffice-design.md`

## Global Constraints

- The project is static vanilla JS with no build step and no new dependencies. Tests run with `npm test`.
- Apps Script `VERSION` = 4. Accept `d.timestamp` only when `d.source === "sim"` and it parses as a valid date.
- Sim window: Mon 2026-10-12 to Sun 2026-12-06. Times are 11:00–20:00 at `+07:00`. `simulate(42)` stays deterministic.
- Sim constants:
  - affinity noise ±0.1
  - cart `softmax(5·itemAff)`
  - answer `sigmoid(6·itemAff)`
  - habit-day visit probability 0.65
  - extra-visit chance 0.08 per week
  - weekend habit days twice as likely as weekdays
- Accuracy target: 5-fold-by-user accuracy is at least 0.68 and at most 0.90, and above the majority baseline.
- Visit chance formula: `P_u(d) = (Σ visits on d of 0.9^ageWeeks + 0.1) / (Σ weeks since first visit of 0.9^ageWeeks + 1)`, capped at 1.
- Prep defaults:
  - K = 12 flavours
  - S = 30 servings per tub
  - B = 20% buffer
  - tubs = `max(1, ceil(E·(1+B)/S))` for put-out items
- The back office shows totals only, never nicknames. Thai UI copy, current palette and fonts.
- Never commit or push without the owner's explicit go-ahead. The plan's commit steps mean "stage, then ask".

## Review Focus

1. **A real row sends a `timestamp` field.** It must be ignored, so a client can't backdate real orders.
2. **Rows with a blank or unparsable timestamp** (old real rows) are skipped by the visit model, not crashed on, and not counted as visits in 1970.
3. **A user with orders only on one weekday.** Their P for other days must be small but nonzero (0.1 smoothing), and never above 1.
4. **K is larger than the number of items, or 0.** Every item is put out, or none is, with no error. S of 0 or blank falls back to the default.
5. **A new item that contains a user's disliked ingredient** contributes 0 fans from that user.

---

### Task 1: Apps Script v4 (timestamps + `?all=1`)

**Files:**
- Modify: `apps-script/Code.gs`
- Test: `code-gs.test.js`

**Interfaces:**
- Produces `orderRow_(d, now)` and `profileRow_(d, now)`. Column A is `when_(d, now)`.
- `when_(d, now)` returns `new Date(d.timestamp)` when the row is sim and the date is valid, otherwise `now`.
- `all_().orders[i].timestamp` is an ISO string, or `""` if the cell is not a Date.
- `doGet` handles `?all=1` with no name and returns `{ok, version: 4, all}`.

- [ ] Step 1: Add the failing tests to `code-gs.test.js`:
  - a sim order with `timestamp: "2026-10-14T13:00:00+07:00"` puts that Date in column A
  - a real order with the same timestamp puts `now` in column A
  - a sim order with `timestamp: "nope"` puts `now` in column A
  - a profile row follows the same rules
  - `all_([[new Date("2026-10-14T06:00:00Z"), "a", "", "", "", "", "", "", "X", "sim"]], []).orders[0].timestamp === "2026-10-14T06:00:00.000Z"`
  - a blank column A gives `""`
  - `ctx.VERSION === 4`
- [ ] Step 2: Run `npm test`. Expected: the new tests FAIL.
- [ ] Step 3: Implement `when_` and use it in both row builders. Add `timestamp` to `all_`. Add the `?all=1` branch in `doGet`, before the name check. Set `VERSION = 4`.
- [ ] Step 4: Run `npm test`. Expected: all PASS.
- [ ] Step 5: Stage `apps-script/Code.gs code-gs.test.js`, then ask before committing.

### Task 2: Dated, taste-consistent simulation

**Files:**
- Modify: `scripts/simulate.js`, `scripts/simulate.test.js`, `scripts/seed.mjs`

**Interfaces:**
- Consumes `buildModel`, `recommendMenu`/`probability` and `features` from `recommend.js` and `model.js`, for the accuracy check.
- Produces from `simulate(seed)`:
  - `{profiles, orders, stats}`
  - every profile and order has a `timestamp` (ISO string with `+07:00`)
  - each user's orders are in date order
  - each profile's timestamp is 1 hour before that user's first visit
- `seed.mjs` requires `state.version === 4` and posts the objects unchanged, timestamps included.

- [ ] Step 1: Add the failing tests to `scripts/simulate.test.js`. Keep the existing tests, but relax the visit-count bound to 3–16.
  - every timestamp falls inside the window, and each user's orders are ascending
  - for at least 80% of users, at least 70% of visits fall on that user's two most common weekdays
  - no cart item contains any of the user's `disliked` ingredients
  - `accuracy5Fold(simulate(42))` is in [0.68, 0.90] and above the majority-class rate
  - Put `accuracy5Fold(sim)` in the test file:
    - split users into 5 folds by index
    - train with `buildModel` on the other folds' orders and profiles
    - predict `probability(w, features(...)) >= 0.5` on the held-out users' answered rows, using their earlier rows
- [ ] Step 2: Run `npm test`. Expected: the new tests FAIL (no timestamps; accuracy is about 0.59).
- [ ] Step 3: Implement the changes in `simulate.js`:
  - pick habit days (weekends weighted ×2)
  - build the 8-week visit schedule with the Global Constraints numbers
  - attach timestamps
  - add the disliked filter on the cart pool
  - sharpen the constants
  - draw random numbers in a fixed order so the output stays deterministic
  - If accuracy misses the band, tune only the softmax and sigmoid multipliers within 4–8, and record the change in the ledger.
- [ ] Step 4: Run `npm test`. Expected: all PASS. Run `node scripts/seed.mjs --dry-run` once the version check is updated. Expected: it prints counts, or it exits with a v4 message while the old deploy is live. Either is fine; do not post.
- [ ] Step 5: Stage the files, then ask before committing.

### Task 3: `forecast.js` math

**Files:**
- Create: `forecast.js`, `forecast.test.js`
- Modify: `recommend.js` (expose the full share distribution)

**Interfaces:**
- **`menuShares(pastCarts, items = MENU)`**
  - returns `Map<name, share>`
  - uses the same 0.8 recency weights as `predictMenu`
  - `predictMenu` is refactored to use it, with no behaviour change; the existing tests must stay green
- **`visitChance(timestamps: string[], weekday: 0–6, today: Date)`**
  - returns a number in [0, 1]
  - skips invalid or blank timestamps and dates after `today`
  - uses local time at `+07:00`
- **`expectedVisitors(ordersByUser: Map<nick, Row[]>, date: Date)`**
  - returns `{total, week: number[7]}`, where `week` runs Mon..Sun for the week of `date`
- **`itemDemand(ordersByUser, date)`**
  - returns `[{item, expected, share}]` sorted by expected, descending
  - covers MENU items only
  - shares sum to 1, or all are 0 when there is no demand
- **`prepPlan(demand, {k = 12, perTub = 30, buffer = 0.2})`**
  - returns `[{item, expected, share, tubs, putOut}]`
  - the top k are `putOut: true`, with `tubs = max(1, ceil(expected·(1+buffer)/perTub))`
  - the rest are `putOut: false` with `tubs: 0`
  - a bad `perTub` (≤ 0 or NaN) falls back to 30
- **`launchRanking(dataset, w)`**
  - returns `[{item, fans, share}]` over NEW_MENU, sorted by fans, descending
  - fans = Σ over users with at least one order of `probability(w, features(...))`
  - uses each user's full history and the last profile
  - a user who dislikes an ingredient in the item counts as 0

- [ ] Step 1: Write `forecast.test.js` with hand-made histories that cover the five Review Focus lines plus:
  - visit chance where a user came on Wednesdays for 4 recent weeks: P(Wed) > 0.5 and P(Mon) < 0.1
  - `expectedVisitors.total` equals the sum of the users' P values
  - shares sum to 1
  - tubs rounding: expected 31, buffer 0.2, perTub 30 gives 2 tubs; expected 0.4 gives 1 tub
  - `launchRanking` puts the item matching the taste first
- [ ] Step 2: Run `npm test`. Expected: FAIL (the module is missing).
- [ ] Step 3: Implement `forecast.js`. Refactor `recommend.js` so `predictMenu` calls `menuShares`.
- [ ] Step 4: Run `npm test`. Expected: all PASS, including the existing `recommend.test.js`.
- [ ] Step 5: Stage the files, then ask before committing.

### Task 4: Back-office screen

**Files:**
- Modify: `index.html`, `style.css`, `app.js`, `api.js`

**Interfaces:**
- Consumes everything Task 3 produces, plus `buildModel`.
- Produces `fetchAll()` in `api.js`:
  - calls `GET API_URL?all=1`
  - returns `{orders, profiles}`
  - throws with a Thai message if `version < 4`

- [ ] Step 1: In the header, add `<button id="admin-open" class="ghost">หลังบ้าน</button>`. It shows only on `screen-name`.
- [ ] Step 2: Add `<section id="screen-admin" hidden>`. Add it to `SCREENS` in `app.js`. It contains:
  - a date input (default today), and expected customers with the Mon–Sun CSS bar row
  - a prep form with K, S and B, each with a default
  - a prep table with thumbnail, name, %, expected servings, tubs, and put-out/not-today
  - a new-item ranking with the top row marked "แนะนำเปิดตัว"
  - a "วิธีคำนวณ" `<details>`
  - a "กลับ" button that returns to `screen-name`
- [ ] Step 3: Wire `app.js`:
  - opening the screen shows loading, then calls `fetchAll()`
  - errors go through `showError` with retry
  - group the orders by nickname
  - recompute on any input change; there is no refetch
- [ ] Step 4: Verify in the browser. The preview server is `site`.
  - Before the v4 deploy, expect the Thai "deploy v4 first" error to show cleanly.
  - With a stub, check the layout: in the console, override `fetchAll` by serving a local JSON built from `simulate(42)` through a temporary query flag. Remove the flag before staging.
  - Take an 800px screenshot.
- [ ] Step 5: Run `npm test`. Expected: all PASS. Stage the files, then ask before committing.

### Task 5: Docs + owner hand-off

**Files:**
- Modify: `README.md` (columns, the `?all=1` endpoint, the back-office formulas in Thai)

- [ ] Step 1: Update the README sections that cover the timestamp, the back office and how it is calculated. Write out the re-seed order:
  1. deploy v4
  2. delete the `sim_` rows
  3. run `node scripts/seed.mjs`
- [ ] Step 2: Run `npm test`. Expected: all PASS. Stage the files, then ask before committing.
