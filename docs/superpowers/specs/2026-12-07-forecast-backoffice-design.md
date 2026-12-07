# Visit forecast and back-office prep plan: design

Date: 2026-12-07

## Intent

The web app already predicts per person: their regular item and a new item they may like.
The owner wants more predictive and prescriptive analytics for the class presentation (NIDA OM):

- **Predictive:** which days each customer usually comes, so we know how many customers to expect on a given day.
- **Prescriptive:** a back-office screen that tells the shop what to prepare that day, and in what share (%).

The simulated data must make sense:

- Visit dates follow weekly habits.
- Liked ingredients, ordered items and answers to new-item suggestions agree with each other.
- The model can then learn "people who like ingredient X also like item Y / new item Z". This should raise accuracy.

## Goals

1. **Visit forecast.** For each customer, estimate the chance of a visit on each weekday. Sum these into the number of customers expected on a chosen date.
2. **Item demand forecast.** Estimate how many of each regular item will sell on that date, as a count and as a share (%).
3. **Prep plan (prescriptive).** The shop enters:
   - how many flavours fit in the display freezer
   - how many servings one tub holds
   - a safety buffer (%)

   The screen says which flavours to put out and how many tubs of each to prepare.
4. **New-item launch ranking.** For each new item, estimate how many current customers are likely to like it. Recommend which one to launch.
5. **Realistic simulated data, with real dates.**
   - Each sim user has weekday habits over 8 weeks.
   - Orders and new-item answers follow the user's ingredient tastes more sharply than today.
   - A user never orders an item containing an ingredient they marked as disliked.

## Non-goals

- A churn or "customer gone quiet" alert. The owner dropped this idea.
- A separate site or a login for the back office.
- Forecasting by time of day.
- Weather, holidays and price effects.

## Anti-goals

- Simulated data so clean that accuracy looks fake (above about 90%). Aim for clearly better than today (59%), around 70–80%.
- Showing individual customers' nicknames on the back-office screen. It shows totals only.

## Constraints

These carry over from the project:

- Static vanilla JS with no build step. Tests run with `npm test` (`node --test`).
- Apps Script is deployed by the owner. Changes to `apps-script/Code.gs` need a new deployment version.
- Store only nicknames and ingredients. The Apps Script URL is public.
- Ask before every commit and push.

## Approaches considered (for dated sim data)

- **A. Apps Script accepts a timestamp on `source: "sim"` rows, then re-seed. Picked by the owner.**
  - The Sheet holds the real dates, so the Sheet and the app tell the same story in the presentation.
  - The owner deletes the old sim rows, redeploys, and re-runs the seed.
- **B. The browser makes up dates for sim rows at compute time.**
  - No redeploy is needed.
  - The Sheet and the app would disagree. Rejected.

## Design

### 1. Data: Apps Script (`apps-script/Code.gs`, VERSION 3 → 4)

- **Accepting a timestamp.** `orderRow_` and `profileRow_` use `d.timestamp` only when `d.source === "sim"` and the value parses to a valid date. Every other row keeps the server time.
- **Returning the timestamp.** `all_()` adds `timestamp` (ISO string) to each order. Older rows whose cell is blank get `""`.
- **Back-office fetch.** `doGet` with `?all=1` and no name returns `{ok, version, all}`. The back office needs everyone's rows, not one person's.
- **Seed check.** `seed.mjs` checks for `version === 4`.

### 2. Simulated data (`scripts/simulate.js`)

The seed stays deterministic (`simulate(42)`). There are 60 users with 6 personas, as today.

**Dates.** The window is the 8 weeks from Mon 2026-10-12 to Sun 2026-12-06.

- Each user gets 1–2 habit weekdays. Weekends are picked twice as often as weekdays.
- In each week, the user visits on each habit day with probability 0.65.
- In each week, there is a 0.08 chance of one extra visit on a random other day.
- The visit time is between 11:00 and 20:00, local Thai time (+07:00).
- Visits are sorted by date. The visit count then falls out naturally (about 4–14).
- Orders are posted in date order per user.

**Taste coherence** (my call on the numbers, tuned during the build to hit the accuracy target):

- Noise on each ingredient's affinity drops from ±0.2 to ±0.1.
- Cart choice becomes `softmax(5 · itemAff)` instead of 3.
- New-item answer becomes `sigmoid(6 · itemAff)` instead of 4.
- Items containing a disliked ingredient are removed from the cart pool. This already applies to new items.

**Accuracy target.** A test asserts that the recommender's 5-fold-by-user accuracy on `simulate(42)` is at least 0.68, and that it is above the majority baseline.

### 3. Forecast math (new `forecast.js`, pure functions)

**Visit chance.** For user `u` and weekday `d`, with the reference date `T`:

```
age(w) = whole weeks between visit/week w and T
P_u(d) = (Σ over u's visits on weekday d of 0.9^age  + 0.1)
       / (Σ over weeks from u's first visit to T of 0.9^age + 1)
```

The result is capped at 1. Recent weeks count more, the same idea as the 0.8 decay in the regular-item prediction.

**Expected customers** on date `D` = Σ_u P_u(weekday(D)). The screen also shows Mon–Sun for the week of D.

**Item demand.**

```
E[item] = Σ_u P_u(d) × share_u(item) × avgCart_u
```

- `share_u` is the full recency-weighted distribution that `predictMenu` already computes. Refactor it to expose all items, not only the top 3.
- `avgCart_u` is the mean number of regular items per cart for that user.
- Share % = E[item] / Σ E.

**Prep plan.** The inputs and their defaults:

- flavours in freezer K = 12
- servings per tub S = 30
- buffer B = 20%

Put out the top K items by E. For each of them, tubs = ceil(E × (1 + B) / S), with a minimum of 1. Items outside the top K are listed as "not today", showing their expected servings.

**New-item launch.** For each NEW_MENU item `c`:

```
fans_c = Σ over users with ≥ 1 order of P_LR(u, c)
```

- `P_LR` is the existing recommender probability, using the trained weights and the user's full history.
- It is 0 if the user dislikes an ingredient in `c`.
- The screen shows the expected fans and the share of customers. The top item is marked as the recommended launch.

### 4. Screen (inside the existing app)

- **Entry point.** The header gets a "หลังบ้าน" button, visible on the name screen. It opens `#screen-admin` in the same page. The "กลับ" button returns to the name screen. There is no login; this matches how the app already exposes data.
- **Header section.** A date picker (default today) and the expected customers for that day, with a small Mon–Sun bar row.
- **Prep plan section.**
  - The three inputs: K, S and B.
  - A table with one row per item: photo thumbnail, name, share %, expected servings, tubs, and put-out or not-today.
- **New-item section.** The ranking with expected fans and the recommended launch.
- **Explanation.** A "วิธีคำนวณ" `<details>` explains each formula in Thai, like the order screen's.
- **Style.** Matches the current design: cards, Chonburi headings, and the berry and mint palette.

### 5. Tests

Node tests cover:

- `simulate`: deterministic; dates inside the window; each user's visits fall mostly on habit days; no cart contains a disliked ingredient; the accuracy target.
- `forecast.js`:
  - visit chance on a hand-made history
  - expected customers
  - shares that sum to 100%
  - tubs with rounding and the minimum
  - top-K selection
  - launch ranking that excludes dislikes
- `Code.gs`:
  - sim timestamp accepted
  - a real row's timestamp ignored
  - an invalid date falls back to now
  - `all_` returns the timestamp
  - `?all=1`

### 6. Owner's steps after the build

These must be done in this order:

1. Deploy the new `Code.gs` as a new version.
2. Delete the old `sim_` rows in both tabs.
3. Run `node scripts/seed.mjs`.

## Left to the builder

- Exact Thai wording and layout details within the current style.
- The chart for the Mon–Sun row (plain CSS bars, no library).
- Tuning the sim constants within the stated ranges to hit the accuracy target without going above 90%.
