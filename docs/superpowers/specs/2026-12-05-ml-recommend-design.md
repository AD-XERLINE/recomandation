# Bigger Menu, New-Item Menu, and a Learned Hybrid Recommender — Design

Date: 2026-12-05
Builds on: `2026-12-01-cart-predict-recommend-design.md` (this version is live)

## Intent

This is a class project. The student wants the prediction and the recommendation to come from
real, explainable math or simple machine learning instead of plain counting. The system should
learn from **everyone's** data while staying centred on **the person in front of it**, the way
online stores work: "people who liked X also liked Y". The student must be able to explain what
is computed, so every formula is documented and the learned weights are shown in the site.

There is not enough real class data to train on, so the project ships a **synthetic dataset**
loaded into the same Sheet. Every row is labelled `source = sim` or `real`. Synthetic rows train
the model, but accuracy is measured on real rows only.

## Goals

- The regular menu (`MENU`) grows to **20 items**. The 10 current names and ingredients stay
  unchanged so existing history keeps working.
- A separate **new-item menu (`NEW_MENU`) of 10 items** is used **only** by the recommendation
  card. It does not appear in the full menu list. "ชอบ ใส่ตะกร้า" adds the item to the cart, so it
  can really be ordered. Its ingredients partly overlap the regular menu, which makes taste
  similarity computable, and it adds a few new ingredients.
- **Prediction (🔮):** recency-weighted frequency over the person's own orders, shown as a
  probability ("Choco Banana · 64%").
- **Recommendation (✨):** a hybrid score. Three features feed one logistic regression trained on
  all users' "ชอบ/ไม่ชอบ" answers, and the result is shown as a probability ("น่าจะชอบ 82%").
- **"วิธีคำนวณ" panel:** a collapsible panel on the order screen shows the learned weights, how
  many answers the model learned from, and, for the shown recommendation, its s1, s2 and s3 values.
- **Synthetic data:** about 60 simulated users are POSTed through the existing web app URL by a
  local script, with every row `source = sim`.
- The README explains every formula in Thai, and its accuracy formulas count only
  `source = real`.

## Non-goals

- Matrix factorisation, neural networks, or a server-side training job.
- Retraining after every click. The model trains once each time a person's data loads (step 2 of
  the flow).
- Recommending regular-menu items. The recommendation draws only from `NEW_MENU`.
- Hiding other users' data from the page. Training needs all rows, so the GET returns them. They
  contain only nicknames, menu names and ingredients.

## Anti-goals

- Counting synthetic rows in the reported accuracy.
- Recommending an item that contains an ingredient the person said they don't eat.
- Weights or scores the student cannot explain. Every number on screen must trace to a formula in
  the README.
- Training on information from the future. A training row's features may use only that user's
  earlier rows (see Training).

## Approaches (decided)

**Where the model trains:**
- **In the browser** — chosen. The pure JS can be tested with `npm test` and needs no redeploy
  to change. The cost is that the GET returns all rows.
- In Apps Script — rejected. It is hard to test, slows every visit, and needs a redeploy for each
  change.

**How synthetic data gets in:**
- **A local Node script POSTs through the existing URL** — chosen. The user does nothing, and a
  fixed seed makes the data reproducible.
- CSV files for the user to import — rejected. It means manual steps and a risk of pasting into
  the wrong tab.

**Model:** a hybrid of content-based similarity, item-item collaborative filtering and
popularity, combined by logistic regression. The user chose learning from everyone (option B)
with a personal focus.

## Design

### Menus (`menu.js`)

- `export const MENU` holds 20 regular items. The first 10 are the current ones, unchanged.
- `export const NEW_MENU` holds 10 recommend-only items.
- Names are unique across both lists and contain no `", "`. Every item has 2–4 ingredients.
- `ALL_ITEMS = [...MENU, ...NEW_MENU]` is used wherever a name must be resolved, for history,
  carts and prediction.

### Vectors

- **Vocabulary:** every distinct ingredient in `ALL_ITEMS`, in first-seen order.
- **Item vector:** 1 for each ingredient the item has, otherwise 0.
- **Person's taste vector `u`**, built from that person's own data:
  - +1 for each liked ingredient in the profile.
  - +1 for each ingredient of each item they ordered, counting repeats.
  - +1 for each ingredient of a recommended item they said "ชอบ" to.
  - −1 for each ingredient of a recommended item they said "ไม่ชอบ" to.

### Features for a (person, candidate item) pair

- **s1, personal content match:** `cos(u, item)`, in [−1, 1]. It is 0 if `u` is all zeros.
- **s2, "people who liked X also liked Y":** item-item collaborative filtering.
  - A user's **liked set** is the items they ordered plus the recommended items they said "ชอบ" to.
  - For two items i and j, `sim(i, j) = |L_i ∩ L_j| / √(|L_i|·|L_j|)`, where `L_i` is the set of
    **other** users whose liked set contains i.
  - `s2` = the mean of `sim(i, candidate)` over the items i in the person's liked set. It is 0 if
    that set is empty.
- **s3, popularity:** `(likes + 1) / (shown + 2)` over other users' rows where this item was
  recommended. "Likes" means `recommended_said = TRUE`. This is Laplace smoothing, so an item
  that has never been shown scores 0.5.

### Model: logistic regression

```
P(ชอบ) = σ(w0 + w1·s1 + w2·s2 + w3·s3),   σ(z) = 1 / (1 + e^(−z))
```

- **Training examples:** every `orders` row, of any source, that has a `recommended_menu` and a
  boolean `recommended_said`. The label is `recommended_said`.
- **Features with no future data:** compute s1 from that user's profile and that user's **earlier**
  rows only. Compute s2 and s3 from all **other** users' rows.
- **Fit:** batch gradient descent with learning rate 0.5, 500 iterations, L2 strength 0.01 (w0
  is not penalised), starting from zero weights. The fit must be deterministic.
- **Fallback:** with fewer than 20 examples, or only one label class, use fixed weights
  `w = [−1, 3, 1, 1]`. The panel then says it is using default weights.
- The model trains once per person-load, after the GET.

### Recommendation

- **Candidates:** `NEW_MENU` items the person has never ordered, **never been recommended**
  (whatever they answered), and that contain none of their disliked ingredients. The user
  decided this: each new item is recommended to each person at most once. With 10 new items, a
  person sees at most 10 recommendation cards. The seed's "eligible" uses the same rule.
- Pick the candidate with the highest P. Ties go to `NEW_MENU` order. No candidates means no card.
- **Card text:** "น่าจะชอบ NN%". The reason line combines two parts:
  - Shared ingredients with positive `u` weight, at most 3: "มี ช็อกโกแลต, อัลมอนด์ เหมือนที่คุณชอบ".
  - When `s2 > 0`, a collaborative line: "คนที่ชอบ {X} ก็ชอบเมนูนี้", where X is the person's
    liked item with the highest `sim(X, candidate)`.

### Prediction (regular menu item)

- Consider only items the person ordered. Each order of an item gets weight `λ^age`, where
  `λ = 0.8` and `age` is the number of carts since that order (0 for the latest cart).
- `P(item) = its total weight / the total weight of all orders`.
- Show the item with the highest P and its percentage. Ties go to the latest cart, then
  `ALL_ITEMS` order. No history means no card.

### Data and API changes

- `orders` gains a column **J `source`**. `profiles` gains a column **E `source`**. The values are
  `real` or `sim`.
  - The server stores `"sim"` only when it is sent exactly. Anything else becomes `"real"`.
  - Old rows with a blank source count as `real`.
  - Apps Script appends the new header cell if a tab exists without it.
- `GET ?name=` returns
  `{ok, carts, profile, all: {orders: [{nickname, recommended_menu, recommended_said, cart_items}], profiles: [{nickname, liked, disliked}]}}`.
  - It also returns `version: 3`.
  - Rows are in sheet order, so earlier rows come first.
  - The site sends `source: "real"` on every POST.
- **Duplicate profiles (builder's call):** `all.profiles` returns every row. The client keeps the
  last row per nickname, matching `history_`. A training row's s1 uses the person's current
  profile, because profiles cannot be edited after onboarding.
- **Old GET (builder's call):** if the response has no `all`, the site still works. It uses the
  fallback weights and s2 = 0, and s3 = 0.5 for every item.
- **Profile cap (builder's call):** liked ingredients stay at 1–3, unchanged in the server, the
  UI and the seed.
- **Learning from answers:** `predicted_said` is stored for the report. The model does not learn
  from it. Only `recommended_said` trains the logistic regression.
- **Unknown names:** cart names that are not in `ALL_ITEMS` are dropped silently, as today.

### Synthetic data (`scripts/seed.mjs`)

- **Usage:** `node scripts/seed.mjs [--dry-run]`.
- It uses a seeded PRNG (mulberry32, seed 42), so the same run produces the same data.
- **Personas, 6 hidden tastes:** chocolate lover, fruit lover, tea lover (ชาไทย/ชาเขียว), Thai
  dessert lover (กะทิ, มะม่วง, ข้าวเหนียว), nutty and caramel, and creamy and vanilla. Each persona
  has an affinity in [−1, 1] for every ingredient, with a little per-user noise.
- **Users:** 60 users, `sim_01` to `sim_60`, about 10 per persona.
  - **Profile:** the 2–3 ingredients with the highest affinity are liked. A disliked ingredient is
    added with probability 0.3.
  - **Visits:** 4–10 per user.
- **Each visit:**
  - **Prediction:** `predictMenu` over that user's simulated history so far.
  - **Recommendation:** a **random** eligible `NEW_MENU` item. A random pick, rather than the
    model's pick, gives unbiased training data.
  - **Recommendation answer:** "ชอบ" with probability `σ(4·affinity(item))`, where `affinity(item)`
    is the mean ingredient affinity.
  - **Cart:** 1–3 regular items, sampled by softmax of affinity. Add the recommended item when the
    user said "ชอบ" (probability 0.85), or when they said "ไม่ชอบ" (probability 0.05).
  - **Prediction answer:** "ใช่" exactly when the predicted item is in the cart, flipped with
    probability 0.1.
- It POSTs profiles first, then orders, one at a time and in order, with `source: "sim"`. The
  expected total is about 60 profile rows and 400–500 order rows.
- It retries a failed POST 3 times, then stops and prints how far it got, so a re-run can resume
  from that point.
- `--dry-run` prints the counts and the like-rate per persona, and sends nothing.
- The script reads `API_URL` from `config.js`.
- **Deploy check (builder's call).** Before sending anything, the script GETs `?name=sim_01`.
  - It refuses to run unless the response has `version: 3`. The new `Code.gs` returns that field,
    which proves it is deployed. Otherwise the sim rows would land without a `source` and count
    as real.
  - It also refuses if `all.orders` or `all.profiles` already contains any `sim_` nickname, and
    tells the user to delete those rows first.
- **Resume (builder's call).** After a failed POST, the script prints the user number it stopped
  at. `--from-user K` skips users before K and skips the profile of user K if `all.profiles`
  already has it. With `--from-user`, the "sim rows already exist" refusal is off.

### UI changes

- The prediction and recommendation cards show percentages and the reason lines above.
- A recommended `NEW_MENU` item in the cart is shown like any cart item. The menu grid shows only
  `MENU`.
- **"วิธีคำนวณ" panel:** a `<details>` element under the cards, collapsed by default. It shows:
  - the learned w0–w3
  - how many answers the model learned from, split into sim and real
  - s1, s2, s3 and P for the shown recommendation
  - the prediction's top three items with their P

### README (Thai)

- Every formula above, explained in plain language with one worked example.
- The accuracy formulas use `COUNTIFS` to keep only rows with `source = "real"`, for example
  `=COUNTIFS(orders!G:G,TRUE,orders!J:J,"real")/(COUNTIFS(orders!G:G,TRUE,orders!J:J,"real")+COUNTIFS(orders!G:G,FALSE,orders!J:J,"real"))`.
- A note that synthetic data trains the model, and that the numbers in the report come from real
  users only.
- How to re-run or remove the synthetic data: delete the rows whose source is `sim`.

## Left to the builder

- The 10 new regular items and the 10 `NEW_MENU` items: their Thai/English names and ingredients,
  within the rules above.
- The exact persona affinity tables.
- The styling of percentages and of the panel.
- How the code is split into files. The math must stay pure and testable.
