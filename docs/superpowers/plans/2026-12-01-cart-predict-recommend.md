# Cart, Prediction & Prescriptive Recommendation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add first-visit ingredient onboarding, a frequency-based prediction card, an ingredient-based "new item" recommendation card, and a multi-item cart to the live ice cream site. Log both what users said and what they put in the cart.

**Architecture:** Same static ES-module site on GitHub Pages and the same Apps Script API.
- `recommend.js` holds the pure prediction and recommendation logic.
- A new `order.js` holds the pure cart and checkout rules.
- `Code.gs` writes to tabs selected by name (`orders`, `profiles`). Its row-building and history-parsing helpers are pure, so `node --test` can test them through `vm`.

**Tech Stack:** Vanilla JS (ES modules), `node --test` (Node 26, no npm deps), Google Apps Script, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-01-cart-predict-recommend-design.md`

## Global Constraints

- No build step and no npm dependencies.
- The UI is in Thai. Use these labels exactly:
  - "🔮 เมนูประจำของคุณ", "ใช่ ใส่ตะกร้า", "ไม่ใช่"
  - "✨ เมนูใหม่ที่คิดว่าคุณจะชอบ", "ชอบ ใส่ตะกร้า", "ไม่ชอบ"
  - "ยืนยันสั่ง", "ต่อไป", "ไม่ทาน / แพ้"
- Nicknames are normalized with `trim().toLowerCase()`. User strings are stored with a leading `'`. Booleans are stored as real `true`, `false`, or `""`, with no prefix.
- The `orders` columns are: `timestamp | nickname | predicted_menu | predicted_said | predicted_in_cart | recommended_menu | recommended_said | recommended_in_cart | cart_items`.
- The `profiles` columns are: `timestamp | nickname | liked | disliked`. Lists are joined with `", "`. The last profile row for a nickname wins.
- POST uses a `text/plain` JSON body. "สั่งแล้ว ✓" shows only after the save succeeds.
- Liked ingredients: 1–3, required. Disliked: optional. An ingredient can be in only one group.
- No menu name may contain `", "`.

## Review Focus

1. A profile where the user dislikes an ingredient of every unordered item must give no recommendation card, and must never recommend an item containing a disliked ingredient.
2. A "yes" answer followed by removing the item, or a "no" answer followed by adding it, must record the real cart state in `_in_cart`, not the answer.
3. "ยืนยันสั่ง" must stay disabled while any shown card is unanswered or the cart is empty, including after the user empties the cart.
4. Old carts that contain a menu name no longer in `MENU` must be ignored by both prediction and recommendation.
5. A user with every menu item already ordered gets a prediction card and no recommendation card. Checkout must still work.

---

## File Structure

| File | Change |
|------|--------|
| `recommend.js` | Replace `guessMenu` with `predictMenu`, `recommendMenu`, and `allIngredients`. Keep `normalizeName`. |
| `recommend.test.js` | Replace the `guessMenu` tests. Add a `MENU` check that names contain no `", "`. |
| `order.js` (new) | `toggleCart`, `canCheckout`, `buildOrder` |
| `order.test.js` (new) | Tests for `order.js` |
| `apps-script/Code.gs` | Use named tabs. Add `orderRow_`, `profileRow_`, `history_`. Route `doPost` by `type`. |
| `code-gs.test.js` | Replace the `row_` tests with tests of the new helpers. |
| `api.js` | `fetchHistory` returns `{carts, profile}`. Add `saveProfile`. `saveOrder` sends `type: "order"`. |
| `app.js`, `index.html`, `style.css` | Onboarding screen, suggestion cards, cart, and checkout |
| `README.md` | Redeploy steps, new tabs, four accuracy formulas |

---

### Task 1: Prediction and recommendation logic

**Files:** Modify `recommend.js` and `recommend.test.js`.

**Interfaces:**
- Produces:
  - `normalizeName(raw: string): string`, unchanged.
  - `allIngredients(menu): string[]` returns each ingredient once, in first-seen order.
  - `predictMenu(pastCarts: string[][], menu): MenuItem | null`
  - `recommendMenu(pastCarts: string[][], profile: {liked: string[], disliked: string[]} | null, menu): {item: MenuItem, reasons: string[]} | null`
  - `MenuItem = {name: string, ingredients: string[]}`
- Removes: `guessMenu`. Its only caller is `app.js`, which Task 3 rewrites.

- [ ] **Step 1: Replace the `guessMenu` tests in `recommend.test.js`.** Use this inline menu:

```js
const M = [
  { name: "A", ingredients: ["choc", "banana"] },
  { name: "B", ingredients: ["choc", "almond"] },
  { name: "C", ingredients: ["matcha", "redbean"] },
  { name: "D", ingredients: ["almond", "caramel"] },
];
```

Assertions:

```js
// allIngredients
assert.deepEqual(allIngredients(M), ["choc", "banana", "almond", "matcha", "redbean", "caramel"]);

// predictMenu: frequency, then most recent cart, then menu order
assert.equal(predictMenu([], M), null);
assert.equal(predictMenu([["A"], ["A", "B"]], M).name, "A");  // A ordered 2x
assert.equal(predictMenu([["A"], ["C"]], M).name, "C");       // tie, C more recent
assert.equal(predictMenu([["C", "A"]], M).name, "A");         // tie in same cart -> menu order
assert.equal(predictMenu([["Gone"]], M), null);               // Review Focus 4

// recommendMenu
assert.equal(recommendMenu([], null, M), null);                        // nothing known
const r1 = recommendMenu([], { liked: ["almond"], disliked: [] }, M);  // cold start
assert.equal(r1.item.name, "B");                                       // B, D tie at 1 -> menu order
assert.deepEqual(r1.reasons, ["almond"]);
const r2 = recommendMenu([["A"]], { liked: ["almond"], disliked: [] }, M);
assert.equal(r2.item.name, "B");                                       // choc 1 + almond 1 = 2, never ordered
assert.deepEqual(r2.reasons, ["choc", "almond"]);                      // equal weight -> item ingredient order
assert.equal(recommendMenu([["A"]], { liked: ["almond"], disliked: ["choc"] }, M).item.name, "D"); // Review Focus 1
assert.equal(recommendMenu([["A"]], { liked: [], disliked: ["almond"] }, M), null);  // C scores 0
assert.equal(recommendMenu([["A", "B", "C", "D"]], null, M), null);    // Review Focus 5
assert.equal(recommendMenu([["Gone"]], { liked: ["matcha"], disliked: [] }, M).item.name, "C");

// MENU: add to the existing MENU test
MENU.forEach((m) => assert.ok(!m.name.includes(", "), m.name));
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL. `predictMenu`, `recommendMenu`, and `allIngredients` are not exported yet.

- [ ] **Step 3: Implement the functions in `recommend.js` and delete `guessMenu`.**
  - Both functions first drop cart names that are not in `menu`.
  - Reasons: take the candidate's ingredients with weight > 0, sort them by weight (highest first) with a stable sort that keeps ingredient order on ties, and keep at most 3.

- [ ] **Step 4: Run `npm test`.** Expected: all tests in `recommend.test.js` pass.

- [ ] **Step 5: Commit** with message `feat: add frequency prediction and ingredient recommendation`.

---

### Task 2: Cart and checkout rules

**Files:** Create `order.js` and `order.test.js`.

**Interfaces:**
- Produces:
  - `toggleCart(cart: string[], name: string): string[]` returns a new array. It removes `name` if present, otherwise appends it.
  - `canCheckout({cart: string[], prediction: MenuItem|null, recommendation: {item}|null, answers: {predicted: boolean|null, recommended: boolean|null}}): boolean`
  - `buildOrder({nickname, cart, prediction, recommendation, answers}): object` returns the POST body for an order (below).

- [ ] **Step 1: Write `order.test.js`.**

```js
const P = { name: "A", ingredients: [] }, R = { item: { name: "B", ingredients: [] }, reasons: [] };
assert.deepEqual(toggleCart([], "A"), ["A"]);
assert.deepEqual(toggleCart(["A", "B"], "A"), ["B"]);
const none = { predicted: null, recommended: null };
assert.equal(canCheckout({ cart: [], prediction: null, recommendation: null, answers: none }), false);
assert.equal(canCheckout({ cart: ["C"], prediction: null, recommendation: null, answers: none }), true);
assert.equal(canCheckout({ cart: ["C"], prediction: P, recommendation: R, answers: { predicted: true, recommended: null } }), false);
assert.equal(canCheckout({ cart: ["C"], prediction: P, recommendation: R, answers: { predicted: false, recommended: false } }), true);
// said and in_cart are independent (Review Focus 2)
assert.deepEqual(
  buildOrder({ nickname: "mint", cart: ["B", "C"], prediction: P, recommendation: R, answers: { predicted: true, recommended: false } }),
  { type: "order", nickname: "mint",
    predicted_menu: "A", predicted_said: true, predicted_in_cart: false,
    recommended_menu: "B", recommended_said: false, recommended_in_cart: true,
    cart_items: ["B", "C"] });
// card not shown -> blanks
assert.deepEqual(
  buildOrder({ nickname: "new", cart: ["C"], prediction: null, recommendation: R, answers: { predicted: null, recommended: true } }),
  { type: "order", nickname: "new",
    predicted_menu: "", predicted_said: "", predicted_in_cart: "",
    recommended_menu: "B", recommended_said: true, recommended_in_cart: false,
    cart_items: ["C"] });
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, because `order.js` does not exist.

- [ ] **Step 3: Implement `order.js`.**

- [ ] **Step 4: Run `npm test`.** Expected: all tests pass.

- [ ] **Step 5: Commit** with message `feat: add cart and checkout rules`.

---

### Task 3: Apps Script API v2

**Files:** Modify `apps-script/Code.gs` and `code-gs.test.js`.

**Interfaces:**
- Consumes: the `buildOrder` body from Task 2, and `{type: "profile", nickname, liked: string[], disliked: string[]}`.
- Produces:
  - Pure helpers that tests call through `vm`:
    - `orderRow_(d, now): array | null` returns the 9 columns, or `null` if the nickname is empty or `cart_items` is empty.
    - `profileRow_(d, now): array | null` returns the 4 columns, or `null` if the nickname is empty or `liked` has fewer than 1 or more than 3 items.
    - `history_(orderRows, profileRows, name): {carts: string[][], profile: {liked, disliked} | null}`. Rows come without headers, as `getValues()` returns them, which is without the `'` prefix.
  - HTTP:
    - `GET ?name=` returns `{ok: true, carts, profile}`.
    - `POST` routes by `type` to `orders` or `profiles`. An unknown type, or a `null` row, returns `{ok: false, error}`.

- [ ] **Step 1: Replace the `row_` tests in `code-gs.test.js`.** Keep `Array.from` around values that come back from `vm`.

```js
const now = new Date(0);
// orderRow_: strings text-protected, booleans raw, list joined
assert.deepEqual(Array.from(ctx.orderRow_({ nickname: " Mint ", predicted_menu: "A", predicted_said: true,
  predicted_in_cart: false, recommended_menu: "", recommended_said: "", recommended_in_cart: "",
  cart_items: ["B", "=1+1"] }, now)),
  [now, "'mint", "'A", true, false, "", "", "", "'B, =1+1"]);
assert.equal(ctx.orderRow_({ nickname: "mint", cart_items: [] }, now), null);
assert.equal(ctx.orderRow_({ nickname: " ", cart_items: ["A"] }, now), null);
// guard: a non-boolean said becomes ""
assert.equal(ctx.orderRow_({ nickname: "m", cart_items: ["A"], predicted_said: "yes" }, now)[3], "");
// profileRow_
assert.deepEqual(Array.from(ctx.profileRow_({ nickname: "Mint", liked: ["choc", "almond"], disliked: [] }, now)),
  [now, "'mint", "'choc, almond", ""]);
assert.equal(ctx.profileRow_({ nickname: "m", liked: [], disliked: [] }, now), null);
assert.equal(ctx.profileRow_({ nickname: "m", liked: ["a", "b", "c", "d"], disliked: [] }, now), null);
// history_: filter by normalized name, split carts, last profile wins
const orders = [[now, "mint", "", "", "", "", "", "", "A, B"], [now, "other", "", "", "", "", "", "", "C"], [now, "Mint", "", "", "", "", "", "", "C"]];
const profiles = [[now, "mint", "choc", ""], [now, "mint", "almond, choc", "redbean"]];
const h = ctx.history_(orders, profiles, "mint");
assert.deepEqual(JSON.parse(JSON.stringify(h)), { carts: [["A", "B"], ["C"]], profile: { liked: ["almond", "choc"], disliked: ["redbean"] } });
assert.equal(ctx.history_([], [], "new").profile, null);
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL. `orderRow_`, `profileRow_`, and `history_` are undefined.

- [ ] **Step 3: Implement the helpers in `Code.gs`.**
  - `tab_(name, header)` uses `getSheetByName`, falling back to `insertSheet` and appending the header row.
  - `doGet` reads both tabs with `getDataRange().getValues().slice(1)` and returns `history_(…)`.
  - `doPost` keeps the existing lock and try/catch pattern.
  - Remove the old `sheet_` and `row_`.
  - Splitting: `""` becomes `[]`, otherwise split on `", "`.

- [ ] **Step 4: Run `npm test` and the syntax check.** Copy `Code.gs` to a `.cjs` file in the scratchpad and run `node --check` on it. Expected: all tests pass and the syntax check prints nothing.

- [ ] **Step 5: Commit** with message `feat: Apps Script orders and profiles tabs`.

---

### Task 4: UI — onboarding, cards, cart

**Files:** Modify `api.js`, `app.js`, `index.html`, and `style.css`.

**Interfaces:**
- Consumes: `normalizeName`, `allIngredients`, `predictMenu`, `recommendMenu` (Task 1); `toggleCart`, `canCheckout`, `buildOrder` (Task 2); the HTTP contract (Task 3).
- Produces in `api.js`:
  - `fetchHistory(nickname): Promise<{carts: string[][], profile}>`
  - `saveProfile({nickname, liked, disliked}): Promise<void>` sends `type: "profile"`.
  - `saveOrder(order): Promise<void>` sends the order unchanged, because `buildOrder` already sets `type`.

- [ ] **Step 1: Update `api.js`.** Keep the existing `call()` error handling.

- [ ] **Step 2: Rebuild the screens in `index.html` and `app.js`.** The screens are: name → loading → onboarding (only if `profile === null`) → order → done.
  - **Onboarding:** two chip groups built from `allIngredients(MENU)`, as toggle buttons with `aria-pressed`.
    - Picking a chip in one group removes it from the other.
    - Liked is capped at 3: further picks are ignored, with the hint "เลือกได้สูงสุด 3".
    - "ต่อไป" is disabled until 1–3 liked ingredients are chosen.
    - Pressing it disables its button, calls `saveProfile`, and on success continues with that profile. On failure it shows the error with "ลองใหม่".
  - **Order screen:**
    - The cards show the item name and its ingredients. The recommendation card also shows "มี {reasons.join(", ")} เหมือนที่คุณชอบ".
    - Answer buttons set `answers.predicted` or `answers.recommended` and highlight the chosen one (`aria-pressed`). A "yes" answer adds the item to the cart only if it is not there yet.
    - Menu cards toggle the item in the cart with `toggleCart`, and show the "in cart" state.
    - The cart panel lists the items, each with a remove button, and the "ยืนยันสั่ง" button. `canCheckout` sets whether that button is enabled, and it is re-checked after every change.
  - **Checkout:** keep the existing `saving` guard, the disabled buttons, and the error with "ลองใหม่". The done screen lists the cart.
  - Reset clears `cart`, `answers`, `prediction`, `recommendation`, and the profile.

- [ ] **Step 3: Style the new screens in `style.css`.** On a laptop, the cart is a sticky sidebar beside the menu. Below 720px it stacks under the menu. There must be no horizontal scroll at 375px.

- [ ] **Step 4: Check everything in the browser with a stubbed `fetch`.** Start the `site` preview, set `API_URL` to a stub value, and restore it to the real URL before committing. The GET stub returns:
  - for "new": `{carts: [], profile: null}`
  - for "mint": `{carts: [["Choco Banana"], ["Choco Banana", "Thai Tea"]], profile: {liked: ["อัลมอนด์"], disliked: ["นม"]}}`

  Check that:
  - "new" is shown onboarding. "ต่อไป" is disabled with 0 liked ingredients. A 4th liked pick is ignored. Picking a liked chip as disliked moves it. The profile POST body is correct.
  - "new" then gets only the recommendation card. It never recommends an item containing a disliked ingredient.
  - "mint" gets both cards. The prediction is Choco Banana. The recommendation contains no นม and was never ordered.
  - Checkout is disabled until both cards are answered. It becomes disabled again after emptying the cart.
  - "ใช่", then removing the item, then checkout posts `predicted_said: true, predicted_in_cart: false`.
  - A failed POST shows the error and no ✓. "ลองใหม่" succeeds. A double-click on "ยืนยันสั่ง" posts once.
  - At 375px there is no horizontal scroll.

- [ ] **Step 5: Run `npm test`, then commit** with message `feat: onboarding, prediction and recommendation cards, cart`.

---

### Task 5: README, live check, deploy

**Files:** Modify `README.md`.

- [ ] **Step 1: Update the README (Thai).**
  - The redeploy steps: paste the new `Code.gs`, then Manage deployments, then the pencil icon, then New version. The URL stays the same.
  - The `orders` and `profiles` tabs are created automatically, and the old tab is no longer read.
  - The new column tables.
  - The four formulas, placed on a separate tab:
    - `=COUNTIF(orders!D:D,TRUE)/(COUNTIF(orders!D:D,TRUE)+COUNTIF(orders!D:D,FALSE))`
    - The same formula with columns E, G, and H.
  - The prediction and recommendation methods, one short list each.

  Commit with message `docs: update README for cart and recommendations`.

- [ ] **Step 2: Ask the user to paste the new `Code.gs` and deploy a new version.** This needs their Google account, so pause until they confirm.

- [ ] **Step 3: Run a live check from localhost against the real URL.**
  - Onboard "test-v2", then order 2 items with the recommendation card answered.
  - Return as "Test-V2 ". Both cards should appear. Answer them and check out.
  - Confirm with a raw GET that `carts` has 2 entries and the profile matches.
  - Confirm the console shows no CORS errors.
  - Afterwards, ask the user to delete the `test-v2` rows from both tabs.

- [ ] **Step 4: Ask the user before merging into `main` and pushing.** Pushing redeploys GitHub Pages.
