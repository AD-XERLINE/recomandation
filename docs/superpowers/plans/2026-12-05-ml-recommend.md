# Bigger Menu + Learned Hybrid Recommender Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grow the menu to 20 regular items plus 10 recommend-only items. Predict the regular item with recency-weighted frequency. Recommend new items with a logistic regression over three scores (content, collaborative, popularity) trained in the browser. Load about 60 labelled synthetic users into the Sheet.

**Architecture:**
- The math lives in a new pure module, `model.js`. `recommend.js` uses it to pick the prediction and the recommendation, and `app.js` only wires them to the screen.
- Apps Script v3 adds `source` columns and returns everyone's rows (`all`) along with `version: 3`.
- A pure simulator (`scripts/simulate.js`) generates the synthetic rows deterministically. A thin CLI (`scripts/seed.mjs`) POSTs them.

**Tech Stack:** Vanilla ES modules, `node --test` (Node 26, no npm deps), Google Apps Script, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-05-ml-recommend-design.md`

## Global Constraints

- **Dependencies:** none. No build step and no npm packages.
- **Language:** the UI and the README are in Thai.
- **Menus:** `MENU` has 20 items and its first 10 are unchanged. `NEW_MENU` has 10 items.
  - Names are unique across both lists and contain no `", "`.
  - Each item has 2–4 ingredients.
  - `ALL_ITEMS = [...MENU, ...NEW_MENU]`.
- **Prediction:** `λ = 0.8`. `age` is the number of carts since the order, and the latest cart has age 0.
- **Logistic regression:** learning rate 0.5, 500 iterations, L2 strength 0.01 with `w0` not penalised, starting from zero weights.
  - Fall back to `w = [-1, 3, 1, 1]` when there are fewer than 20 examples or only one label class.
- **Popularity:** `s3 = (likes + 1) / (shown + 2)`, counted over **other** users' rows.
- **Collaborative similarity:** `sim(i, j) = |L_i ∩ L_j| / √(|L_i|·|L_j|)`, where `L_i` is the set of **other** users whose liked set contains `i`.
- **Liked set:** the items a user put in a cart, plus the recommended items they answered TRUE.
- **Taste vector `u`:**
  - +1 for each liked ingredient in the profile.
  - +1 for each ingredient of each ordered item, counting repeats.
  - +1 for each ingredient of a recommended item answered TRUE.
  - −1 for each ingredient of a recommended item answered FALSE.
- **Recommendation candidates:** `NEW_MENU` items that the person has never ordered, has never been recommended, and that contain no disliked ingredient.
- **The `source` field:** its values are `"real"` or `"sim"`. The site always sends `"real"`. The server stores `"sim"` only on an exact match, and a blank source counts as real.
- **Synthetic users:** seed 42 with mulberry32. 60 users named `sim_01`…`sim_60` across 6 personas, each with 4–10 visits.

## Review Focus

1. A person who has already been shown all 10 new items, or who dislikes an ingredient in every one of them, gets no recommendation card. Checkout still works.
2. A GET that returns no `all` field (the old script) must not crash. The site uses the fallback weights, `s2 = 0` and `s3 = 0.5`.
3. A training row's s1 may use only that user's **earlier** rows. A row's own answer must never leak into its own features.
4. The seed must refuse to send anything when the deployed GET lacks `version: 3`, or when `sim_` rows already exist and `--from-user` was not given.
5. A `NEW_MENU` item that is in the cart must count in prediction history on later visits.

---

## File Structure

| File | Change |
|------|--------|
| `menu.js` | 20 items in `MENU`, plus `NEW_MENU` and `ALL_ITEMS` |
| `model.js` (new) | Vectors, cosine, collaborative score, popularity, features, training set, LR |
| `model.test.js` (new) | Tests for `model.js` |
| `recommend.js` | Rewrite `predictMenu` with decay and probabilities. Rewrite `recommendMenu` on top of the model. Keep `normalizeName` and `allIngredients`. |
| `recommend.test.js` | Update for the new return shapes and the `MENU`/`NEW_MENU` checks |
| `apps-script/Code.gs` | Add `source` columns, the header-append fix, `all_()`, and `version: 3` |
| `code-gs.test.js` | Tests for `source` and `all_` |
| `api.js`, `app.js`, `index.html`, `style.css` | Show percentages and reasons, add the "วิธีคำนวณ" panel, send `source: "real"`, and use `all` |
| `scripts/simulate.js` (new), `scripts/simulate.test.js` (new) | Pure, deterministic generator for the synthetic data |
| `scripts/seed.mjs` (new) | CLI: deploy check, `--dry-run`, `--from-user K`, POST with retry |
| `README.md` | Formulas with a worked example, `COUNTIFS` on `real`, how to remove sim rows |

---

### Task 1: Menus

**Files:** Modify `menu.js` and `recommend.test.js` (the `MENU` test).

**Interfaces:**
- Produces: `MENU`, `NEW_MENU` and `ALL_ITEMS`. Each is an array of `{name: string, ingredients: string[]}`.

- [ ] **Step 1: Replace the `MENU` test** with this one:

```js
test("menus: 20 regular + 10 new, unique names, 2-4 ingredients, no ', '", () => {
  assert.equal(MENU.length, 20);
  assert.equal(NEW_MENU.length, 10);
  assert.deepEqual(MENU.slice(0, 10).map((m) => m.name), [
    "Choco Banana", "Double Chocolate", "Strawberry Cheesecake", "Mixed Berry Yogurt", "Matcha Red Bean",
    "Thai Tea", "Coconut Mango", "Cookies & Cream", "Salted Caramel Almond", "Vanilla Honey"]);
  const all = [...MENU, ...NEW_MENU];
  assert.deepEqual(ALL_ITEMS, all);
  assert.equal(new Set(all.map((m) => m.name)).size, 30);
  for (const m of all) {
    assert.ok(m.ingredients.length >= 2 && m.ingredients.length <= 4, m.name);
    assert.ok(!m.name.includes(", ") && !m.ingredients.some((i) => i.includes(", ")), m.name);
  }
  // NEW_MENU must be reachable by content similarity: each shares an ingredient with MENU
  const regular = new Set(MENU.flatMap((m) => m.ingredients));
  for (const m of NEW_MENU) assert.ok(m.ingredients.some((i) => regular.has(i)), m.name);
});
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL. `NEW_MENU` and `ALL_ITEMS` are not exported yet.

- [ ] **Step 3: Add the items to `menu.js`.**
  - Add 10 regular items after the existing 10, and leave the existing 10 unchanged.
  - Add 10 `NEW_MENU` items and `export const ALL_ITEMS = [...MENU, ...NEW_MENU]`.
  - Cover all six persona themes: chocolate, fruit, tea, Thai dessert (กะทิ, มะม่วง, ข้าวเหนียว), nut and caramel, creamy and vanilla.
  - Give `NEW_MENU` some new ingredients too, for example ทุเรียน, เผือก, ขิง, เกลือทะเล, ชีส.

- [ ] **Step 4: Run `npm test`.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: grow menu to 20 and add 10 recommend-only items`.

---

### Task 2: Model math

**Files:** Create `model.js` and `model.test.js`.

**Interfaces:**
- **Types:**
  - `Row = {nickname, recommended_menu, recommended_said: true|false|"", cart_items: string[], source}`
  - `Dataset = {orders: Row[], profiles: {nickname, liked, disliked, source}[]}`, in sheet order.
- **Produces:**
  - `vocabulary(items): string[]`
  - `cosine(a: number[], b: number[]): number`. Returns 0 when either vector is all zeros.
  - `tasteVector(profile|null, rows: Row[], byName: Map, vocab): number[]`
  - `likedSet(rows: Row[]): Set<string>`
  - `collabScore(nickname, liked: Set<string>, candidate: string, orders: Row[]): {score: number, from: string|null}`
  - `popularity(nickname, candidate: string, orders: Row[]): number`
  - `features(nickname, profile, rows: Row[], candidate: Item, dataset, byName, vocab): [s1, s2, s3]`
  - `trainingSet(dataset, byName, vocab): {x: number[][], y: number[], sim: number, real: number}`
    - It builds one example for each row that has a `recommended_menu` and a boolean `recommended_said`.
    - The features for that example use only that user's earlier rows (Review Focus 3).
    - The profile for that user is the last profile row for their nickname.
  - `trainLR(x, y): {w: number[4], fallback: boolean}`
  - `probability(w, s): number`, which computes `σ(w0 + w1·s1 + w2·s2 + w3·s3)`.

- [ ] **Step 1: Write `model.test.js`.**

```js
const I = [{ name: "P", ingredients: ["x", "y"] }, { name: "Q", ingredients: ["z"] }];
const by = new Map(I.map((i) => [i.name, i]));
const row = (nickname, cart, rec = "", said = "") =>
  ({ nickname, cart_items: cart, recommended_menu: rec, recommended_said: said, source: "sim" });

test("vocabulary and cosine", () => {
  assert.deepEqual(vocabulary(I), ["x", "y", "z"]);
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([0, 0], [1, 0]), 0);
  assert.ok(Math.abs(cosine([1, 1], [1, 0]) - Math.SQRT1_2) < 1e-9);
});

test("tasteVector: liked +1, ordered ingredients +1, rec said TRUE +1 / FALSE -1", () => {
  assert.deepEqual(tasteVector({ liked: ["x"], disliked: [] }, [row("me", ["P"], "Q", false)], by, ["x", "y", "z"]), [2, 1, -1]);
  assert.deepEqual(tasteVector(null, [], by, ["x", "y", "z"]), [0, 0, 0]);
});

test("likedSet = cart items + recommended answered TRUE", () => {
  assert.deepEqual([...likedSet([row("me", ["A"], "B", true), row("me", ["C"], "D", false)])].sort(), ["A", "B", "C"]);
});

test("collabScore: item-item cosine over other users, skips self", () => {
  const orders = [row("u1", ["A", "B"]), row("u2", ["A", "B"]), row("u3", ["A", "C"]), row("me", ["A", "B"])];
  const r = collabScore("me", new Set(["A"]), "B", orders);
  assert.ok(Math.abs(r.score - 2 / Math.sqrt(6)) < 1e-9); // L_A={u1,u2,u3}, L_B={u1,u2}
  assert.equal(r.from, "A");
  assert.deepEqual(collabScore("me", new Set(), "B", orders), { score: 0, from: null });
});

test("popularity: Laplace-smoothed like rate over other users", () => {
  const orders = [row("u1", ["A"], "B", true), row("u2", ["A"], "B", false), row("me", ["A"], "B", true)];
  assert.equal(popularity("me", "B", orders), 0.5);
  assert.equal(popularity("me", "Z", orders), 0.5);
  assert.equal(popularity("x", "B", [row("u1", [], "B", true), row("u2", [], "B", true), row("u3", [], "B", true)]), 0.8);
});

test("trainingSet uses only earlier rows of the same user (no leakage)", () => {
  const ds = { orders: [row("me", ["P"], "Q", false), row("me", ["P"], "Q", true)], profiles: [] };
  const t = trainingSet(ds, by, ["x", "y", "z"]);
  assert.deepEqual(t.y, [0, 1]);
  assert.equal(t.x[0][0], 0); // first row: no earlier data -> s1 = 0
  assert.ok(t.x[1][0] < 0);   // second row sees the earlier "Q" FALSE -> z = -1 -> negative cosine
  assert.equal(t.sim, 2); assert.equal(t.real, 0);
});

test("trainLR falls back with <20 examples or one class, learns a positive s1 weight otherwise", () => {
  assert.deepEqual(trainLR([[1, 0, 0.5]], [1]), { w: [-1, 3, 1, 1], fallback: true });
  const one = Array.from({ length: 30 }, () => [0.5, 0, 0.5]);
  assert.equal(trainLR(one, one.map(() => 1)).fallback, true);
  const x = Array.from({ length: 40 }, (_, k) => [k % 2 ? 0.9 : -0.5, 0, 0.5]);
  const y = x.map((f) => (f[0] > 0 ? 1 : 0));
  const a = trainLR(x, y), b = trainLR(x, y);
  assert.equal(a.fallback, false);
  assert.ok(a.w[1] > 0);
  assert.deepEqual(a, b); // deterministic
  assert.ok(probability(a.w, [0.9, 0, 0.5]) > probability(a.w, [-0.5, 0, 0.5]));
});
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL, because `model.js` does not exist.

- [ ] **Step 3: Implement `model.js`.**
  - Unknown item names are skipped everywhere.
  - In `collabScore`, `from` is the liked item with the highest `sim`. Ties go to the first one in the liked set.

- [ ] **Step 4: Run `npm test`.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: add hybrid recommender math (cosine, item-item CF, popularity, logistic regression)`.

---

### Task 3: Prediction and recommendation on the model

**Files:** Modify `recommend.js` and `recommend.test.js`.

**Interfaces:**
- Consumes: Task 2 exports, and `MENU`, `NEW_MENU`, `ALL_ITEMS`.
- Produces:
  - `predictMenu(pastCarts: string[][], items = ALL_ITEMS): {item, p, top: {item, p}[]} | null`
    - `top` holds at most 3 entries, sorted by P descending.
  - `recommendMenu({nickname, profile, rows, dataset, model}, newItems = NEW_MENU, items = ALL_ITEMS): {item, p, s: [s1, s2, s3], reasons: string[], because: string|null} | null`
    - `model` is the `{w, fallback}` that `trainLR` returns.
    - `because` is the `from` item of `collabScore` when `s2 > 0`.
  - `buildModel(dataset, items = ALL_ITEMS): {w, fallback, sim, real}`
- Unchanged: `normalizeName` and `allIngredients`. The `recommendation.item.name` shape that `order.js` uses is kept.

- [ ] **Step 1: Replace the `predictMenu` and `recommendMenu` tests.** Use the inline items `A` to `D` for the regular menu and `N1` to `N3` for the new menu.

```js
// predictMenu: decay 0.8 by cart age
assert.equal(predictMenu([], M), null);
const p1 = predictMenu([["A"], ["B"]], M);          // A .8, B 1
assert.equal(p1.item.name, "B"); assert.ok(Math.abs(p1.p - 1 / 1.8) < 1e-9);
assert.equal(predictMenu([["A"], ["A"], ["B"]], M).item.name, "A"); // .64+.8=1.44 > 1
const p3 = predictMenu([["B", "A"]], M);             // tie -> items order
assert.equal(p3.item.name, "A"); assert.equal(p3.p, 0.5); assert.equal(p3.top.length, 2);
assert.equal(predictMenu([["Gone"]], M), null);
assert.equal(predictMenu([["N1"]], [...M, ...N]).item.name, "N1"); // Review Focus 5

// recommendMenu: candidate rules (Review Focus 1)
const ctx = (rows, profile = { liked: ["choc"], disliked: [] }) =>
  ({ nickname: "me", profile, rows, dataset: { orders: rows, profiles: [] }, model: { w: [-1, 3, 1, 1], fallback: true } });
const r0 = recommendMenu(ctx([]), N, [...M, ...N]);
assert.ok(r0 && N.some((n) => n.name === r0.item.name));
assert.ok(r0.p > 0 && r0.p < 1); assert.equal(r0.s.length, 3);
// already recommended or ordered -> excluded
const seen = [{ nickname: "me", cart_items: ["N2"], recommended_menu: "N1", recommended_said: false, source: "real" }];
assert.equal(recommendMenu(ctx(seen), N, [...M, ...N]).item.name, "N3");
// disliked ingredient in every remaining item -> null
assert.equal(recommendMenu(ctx(seen, { liked: [], disliked: [N[2].ingredients[0]] }), N, [...M, ...N]), null);
```

Define `N` so that `N1` shares `choc` with `M`, and `N3` contains an ingredient that no other item has.

- [ ] **Step 2: Run `npm test`.** Expected: FAIL. The return shapes are different and `buildModel` is missing.

- [ ] **Step 3: Implement the functions.**
  - `reasons` lists the candidate's ingredients with positive `u` weight, highest first, at most 3.
  - `buildModel` returns `trainLR(trainingSet(...))` plus the `sim` and `real` counts.
  - Delete the old ingredient-count `recommendMenu`.

- [ ] **Step 4: Run `npm test`.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: decay-weighted prediction and model-based recommendation`.

---

### Task 4: Apps Script v3

**Files:** Modify `apps-script/Code.gs` and `code-gs.test.js`.

**Interfaces:**
- Produces:
  - `orderRow_` and `profileRow_` now append a final `source` cell, with `source_(d.source)` returning `"sim"` or `"real"`.
  - `all_(orderRows, profileRows): {orders: Row[], profiles: {nickname, liked, disliked, source}[]}`
    - A blank source reads as `"real"`.
    - Each `Row` has `recommended_said` as a boolean or `""`, and `cart_items` split on `", "`.
  - `GET ?name=` returns `{ok, version: 3, carts, profile, all}`.
  - `tab_` appends any header cells that are missing.
- Ruling: `all.orders` and `all.profiles` also carry `source`, which the panel needs for the sim/real counts.

- [ ] **Step 1: Add the tests.**

```js
test("rows carry source; only exact 'sim' is sim", () => {
  const o = { nickname: "a", cart_items: ["A"] };
  assert.equal(Array.from(ctx.orderRow_({ ...o, source: "sim" }, now)).at(-1), "sim");
  assert.equal(Array.from(ctx.orderRow_({ ...o, source: "SIM" }, now)).at(-1), "real");
  assert.equal(Array.from(ctx.orderRow_(o, now)).at(-1), "real");
  assert.equal(Array.from(ctx.profileRow_({ nickname: "a", liked: ["x"], source: "sim" }, now)).at(-1), "sim");
});
test("all_ maps rows to objects, blank source = real", () => {
  const a = plain(ctx.all_(
    [[now, "u1", "", "", "", "N1", true, false, "A, B", ""], [now, "u2", "", "", "", "", "", "", "C", "sim"]],
    [[now, "u1", "x, y", "", "sim"]]));
  assert.deepEqual(a.orders, [
    { nickname: "u1", recommended_menu: "N1", recommended_said: true, cart_items: ["A", "B"], source: "real" },
    { nickname: "u2", recommended_menu: "", recommended_said: "", cart_items: ["C"], source: "sim" }]);
  assert.deepEqual(a.profiles, [{ nickname: "u1", liked: ["x", "y"], disliked: [], source: "sim" }]);
});
```

Update the existing `orderRow_` and `profileRow_` expectations so each row ends with `"real"`.

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.

- [ ] **Step 3: Implement the changes**, then run `node --check` on a `.cjs` copy of the file in the scratchpad.

- [ ] **Step 4: Run `npm test`.** Expected: PASS, and the syntax check prints nothing.

- [ ] **Step 5: Commit** with message `feat: Apps Script v3 with source column and full dataset`.

---

### Task 5: UI

**Files:** Modify `api.js`, `app.js`, `index.html`, and `style.css`.

**Interfaces:**
- Consumes: `predictMenu`, `recommendMenu`, `buildModel` (Task 3); `MENU`, `NEW_MENU`, `ALL_ITEMS` (Task 1); the GET shape from Task 4.
- Produces:
  - `fetchHistory` returns `{carts, profile, all}`, where `all` is `{orders: [], profiles: []}` when the field is missing (Review Focus 2).
  - `saveOrder` and `saveProfile` add `source: "real"`.

- [ ] **Step 1: Wire the model into `app.js`.** After the GET:
  - Build `rows` from the person's own entries in `all.orders`. When `all` is empty, build them from `carts`.
  - Call `model = buildModel(all)`, then `predictMenu(carts)` and `recommendMenu({...})`.
  - The menu grid stays `MENU` only. A recommended `NEW_MENU` item can be added through its card and shows in the cart.
  - When `all` is missing: `buildModel` sees no examples and falls back, `collabScore` returns 0, and `popularity` returns 0.5.

- [ ] **Step 2: Update the cards.**
  - Prediction card: "{name} · NN%".
  - Recommendation card: "น่าจะชอบ NN%", the reasons line, and "คนที่ชอบ {because} ก็ชอบเมนูนี้" when `because` is set.

- [ ] **Step 3: Add the panel.** Add `<details id="how"><summary>วิธีคำนวณ</summary>…</details>` under the cards. It lists:
  - w0–w3, rounded to 2 decimals, plus "(ค่าเริ่มต้น)" when the fallback is in use.
  - "เรียนรู้จาก N คำตอบ (จำลอง S / จริง R)".
  - The shown recommendation's s1, s2, s3 and P.
  - The prediction's top three items with their P.

- [ ] **Step 4: Check in the browser with a stubbed `fetch`.** Use 40 or more synthetic answer rows that favour chocolate, and confirm:
  - The weights are not the fallback.
  - A chocolate-liking newcomer gets a chocolate `NEW_MENU` item with P above 50%.
  - The panel shows numbers.
  - A GET without `all` still renders, and the panel shows "(ค่าเริ่มต้น)".
  - A person who has seen all 10 new items gets no recommendation card, and checkout still works.
  - The POST bodies include `source: "real"`.
  - At 375px there is no horizontal scroll.

  Restore `config.js` afterwards.

- [ ] **Step 5: Run `npm test`, then commit** with message `feat: show probabilities, reasons and model panel`.

---

### Task 6: Synthetic data

**Files:** Create `scripts/simulate.js`, `scripts/simulate.test.js`, and `scripts/seed.mjs`.

**Interfaces:**
- Consumes: `MENU`, `NEW_MENU`, `ALL_ITEMS`, and `predictMenu` from `recommend.js`.
- Produces:
  - `mulberry32(seed): () => number`
  - `simulate(seed = 42): {profiles: object[], orders: object[], stats: {[persona]: {shown, liked}}}`
    - The bodies match what POST accepts. Every body has `source: "sim"`, and orders follow profiles.
  - `scripts/seed.mjs [--dry-run] [--from-user K]`

- [ ] **Step 1: Write `scripts/simulate.test.js`.**

```js
const a = simulate(42), b = simulate(42);
assert.deepEqual(a, b);                                   // deterministic
assert.equal(a.profiles.length, 60);
assert.deepEqual(a.profiles.map((p) => p.nickname), Array.from({ length: 60 }, (_, i) => `sim_${String(i + 1).padStart(2, "0")}`));
assert.ok(a.orders.length >= 240 && a.orders.length <= 600);
assert.ok([...a.profiles, ...a.orders].every((x) => x.source === "sim"));
for (const p of a.profiles) {
  const mine = a.orders.filter((o) => o.nickname === p.nickname);
  assert.ok(mine.length >= 4 && mine.length <= 10);
  const recs = mine.map((o) => o.recommended_menu).filter(Boolean);
  assert.equal(new Set(recs).size, recs.length);          // each new item at most once
  for (const r of recs) {
    const item = NEW_MENU.find((n) => n.name === r);
    assert.ok(item && !item.ingredients.some((i) => p.disliked.includes(i)));
  }
  assert.ok(p.liked.length >= 2 && p.liked.length <= 3);
}
// signal exists: someone likes, someone doesn't
const said = a.orders.map((o) => o.recommended_said).filter((x) => x !== "");
assert.ok(said.includes(true) && said.includes(false));
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.

- [ ] **Step 3: Implement `simulate.js`** following the spec's "Synthetic data" section.
  - Personas are affinity maps over the vocabulary, and unlisted ingredients are 0.
  - Per-user noise is ±0.2 on each affinity.
  - The cart is 1–3 regular items, sampled by `softmax(3·affinity)` without replacement.

- [ ] **Step 4: Run `npm test`.** Expected: PASS.

- [ ] **Step 5: Implement `scripts/seed.mjs`.** The checks run in this order:
  1. Read `API_URL` by importing `../config.js`.
  2. GET `?name=sim_01`.
  3. Refuse unless the response has `version === 3`. The message is "deploy Code.gs v3 first".
  4. Refuse if `all` already has a `sim_` nickname, unless `--from-user` was given.
  5. With `--dry-run`, print the counts and the like-rate per persona, then exit.
  6. POST each body in sequence. Retry up to 3 times with a 2 s gap. On final failure, print "stopped at user K; resume with --from-user K" and exit with code 1.
  7. With `--from-user K`, skip users before K, and skip user K's profile if `all.profiles` already has it.

- [ ] **Step 6: Run `node scripts/seed.mjs --dry-run`** against the deployed URL. Before the v3 deploy, it must print the refusal.

- [ ] **Step 7: Commit** with message `feat: deterministic synthetic data generator and seeder`.

---

### Task 7: README, deploy, seed, live check

**Files:** Modify `README.md`.

- [ ] **Step 1: Rewrite the README "วิธีคิด" section in Thai.**
  - Cover the taste vector, cosine, item-item CF, Laplace popularity, the logistic regression (with its formula and how gradient descent learns w), and the decay prediction.
  - Give one worked numeric example.
  - Replace the accuracy formulas with `COUNTIFS` versions that keep only `source = "real"`, for all four metrics.
  - Add a section on the synthetic data: how it was generated, the `node scripts/seed.mjs` usage, and how to remove sim rows (filter column J or E for `sim`).
  - Commit with message `docs: explain the hybrid model and synthetic data`.

- [ ] **Step 2: Ask the user to paste `Code.gs` and deploy a New version.** Wait for them to confirm.

- [ ] **Step 3: Run `node scripts/seed.mjs --dry-run`, then run it for real in the background.** Confirm that the GET for `sim_30` returns its rows.

- [ ] **Step 4: Run a live check from localhost.**
  - A new real user sees a recommendation card with P and the panel showing learned (non-fallback) weights.
  - Their POST has `source: "real"`.
  - Afterwards, ask the user to delete that test row.

- [ ] **Step 5: Ask the user before merging into `main` and pushing.**
