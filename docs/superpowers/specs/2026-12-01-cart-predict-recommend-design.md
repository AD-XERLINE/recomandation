# Cart, Prediction and Prescriptive Recommendation — Design

Date: 2026-12-01
Builds on: `2026-12-01-icecream-recommend-design.md` (live on GitHub Pages)

## Intent

A class project that demonstrates two kinds of analytics on an ice cream ordering site, and measures
how well each one works:

- **Prediction:** guess the user's regular menu item from what they have ordered before.
- **Prescriptive:** recommend a menu item the user has never ordered, chosen from the ingredients
  they like, and ask whether they would like it.

Orders move from one item per order to a **cart** (several items, one checkout). A first-time user
is asked which ingredients they like and which they don't eat. This means the prescriptive
recommender works from the very first visit (it solves the cold start problem).

For both suggestions, the site records **what the user said** (button press) **and what they did**
(whether the item was in the cart at checkout). The report can then compare stated and actual
behaviour.

## Goals

- **First visit:** onboarding asks for 1–3 liked ingredients (required) and any number of
  ingredients the user doesn't eat or is allergic to (optional). This is saved to a `profiles` tab.
- **Prediction card** ("🔮 เมนูประจำของคุณ"), shown only when the user has order history. It has
  the buttons "ใช่ ใส่ตะกร้า" and "ไม่ใช่".
- **Recommendation card** ("✨ เมนูใหม่ที่คิดว่าคุณจะชอบ"), with a reason line such as
  "มี อัลมอนด์, ช็อกโกแลต เหมือนที่คุณชอบ". It has the buttons "ชอบ ใส่ตะกร้า" and "ไม่ชอบ".
- **Cart:** clicking a menu card toggles that item in or out of the cart. Each item can be in the
  cart only once, with no quantities. One checkout writes one row.
- **One row per checkout** in an `orders` tab, with both "said" and "in cart" columns for both
  suggestions.

## Non-goals

- Item quantities, prices, payment.
- Demographics: no age, gender, phone or email. The teacher does not need them, and the Apps
  Script URL is public.
- Editing a profile after the first visit.
- A dashboard inside the site. Accuracy is calculated in the Sheet.

## Anti-goals

- Recommending an item that contains an ingredient the user said they don't eat.
- Showing the menu or cart in a way that lets the user check out without answering a suggestion
  card. That would leave rows with no answer.
- The prediction and recommendation using the same logic. They must stay visibly different
  methods (behaviour frequency versus ingredient match).
- Losing a checkout silently. The existing rule stays: never show "สั่งแล้ว ✓" before the save
  succeeds.

## Approaches

The only sensible approach is to **extend the existing site**: the same vanilla ES-module files,
GitHub Pages, and the Apps Script API, with a new `Code.gs` and a redeployed new version.
Rewriting the site, or adding a framework or a database, would add work without helping the class
goal. The user agreed.

## Design

### Flow

1. **Nickname** (unchanged). Then GET the history and the profile.
   The history and the profile arrive in one GET. If it fails, show the existing error with
   "ลองใหม่", exactly as today. The site never continues with a profile it failed to load.
2. **No profile** (the first visit for this nickname, or a nickname that has orders but no
   profile row): show onboarding.
   - The ingredient chips are all unique ingredients in `MENU`, in first-seen order.
   - The "ชอบ" group needs 1–3 picks. The "ไม่ทาน / แพ้" group is optional.
   - Each ingredient can be in only one group: choosing it in one group removes it from the other.
   - Pressing "ต่อไป" saves the profile (a POST). If the save fails, show an error and "ลองใหม่".
3. **Order screen:** the suggestion cards on top, then the full menu, with the cart always visible.
   Each card shows only when it has an item: no history means no prediction card, and no eligible
   item means no recommendation card.
   - "ใช่" or "ชอบ" sets said = TRUE and adds the item to the cart if it is not there yet.
   - "ไม่ใช่" or "ไม่ชอบ" sets said = FALSE and leaves the cart unchanged.
   - The user can change an answer until checkout. The chosen button stays highlighted.
   - The cart and the answers are never synced after a "yes" adds an item. If the user says "yes"
     and then removes the item, the row records said = TRUE and in_cart = FALSE. If the user says
     "no" and then adds the item from the menu, it records said = FALSE and in_cart = TRUE. These
     gaps between what users say and what they do are the data the report compares.
4. **"ยืนยันสั่ง"** is enabled only when every shown card has an answer and the cart has at least
   one item. Pressing it POSTs one order row.
5. **Done screen:** lists the cart items, then resets for the next person after 3 s or when "คนถัดไป"
   is pressed (unchanged).

### Prediction: `predictMenu(pastCarts, menu)`

- Count how often each item was ordered across all past carts. Only count names that are still in
  `MENU`.
- Return the most-ordered item. On a tie, return the item ordered most recently (the latest cart).
  If that cart also contains several tied items, use menu order.
- Return `null` when there is no history.

### Recommendation: `recommendMenu(pastCarts, profile, menu)` → `{item, reasons} | null`

- Candidates are the menu items never ordered and with no ingredient in `profile.disliked`.
- Each ingredient's weight is the number of times it appears in past ordered items, plus 1 if it is
  in `profile.liked`.
- An item's score is the sum of its ingredients' weights. Pick the highest score, with ties going
  to menu order. Return `null` if there are no candidates or the best score is 0.
- `reasons` lists the candidate's ingredients that have weight > 0, highest weight first, at most 3.
- Ingredient matching is an exact string match against `MENU`. `MENU` is the only source of
  ingredient strings, so no normalization is needed.

### Data (Google Sheet)

Apps Script uses tabs **by name** and creates them, with a header row, if they are missing. The old
first tab is left alone and is **not read**: it holds only test rows from the first version, so
everyone starts fresh. No new spreadsheet is needed. (Builder's call.)

The four `_said` and `_in_cart` columns hold real Sheet booleans `TRUE`/`FALSE`, with no `'` text
prefix, or are blank. This lets `COUNTIF(…,TRUE)` work.

`MENU` may still be edited. A renamed or removed item drops out of history, as the README already
warns. (Builder's call: no migration for menu edits.)

`orders`:

| A timestamp | B nickname | C predicted_menu | D predicted_said | E predicted_in_cart | F recommended_menu | G recommended_said | H recommended_in_cart | I cart_items |
|---|---|---|---|---|---|---|---|---|

- When a card was not shown, its three columns are blank.
- `cart_items` holds the item names joined with `", "`. Menu names must not contain `", "`. The
  `MENU` test enforces this.

`profiles`:

| A timestamp | B nickname | C liked | D disliked |
|---|---|---|---|

- The lists are joined with `", "`. If a nickname has more than one profile row, the last row wins.
- All user strings keep the existing leading-`'` text protection, and nicknames are normalized as
  before.

### API

- `GET ?name=` returns `{ok, carts: string[][], profile: {liked: string[], disliked: string[]} | null}`.
- `POST {type: "profile", nickname, liked, disliked}` appends a row to `profiles`.
- `POST {type: "order", nickname, predicted_menu, predicted_said, predicted_in_cart, recommended_menu, recommended_said, recommended_in_cart, cart_items}` appends a row to `orders`.
- The server checks that an order has a nickname and a non-empty `cart_items`, and that a profile
  has a nickname and 1–3 liked ingredients. Booleans are stored only as `true`, `false` or `""`.

### README

- Update the setup steps: paste the new `Code.gs`, then go to Manage deployments, edit the
  existing deployment, and choose **New version**. This keeps the same URL, so `config.js` does not
  change. The tabs are created automatically.
- Add four accuracy formulas, to be placed on another tab:
  - Prediction, stated: column D
  - Prediction, actual: column E
  - Recommendation, stated: column G
  - Recommendation, actual: column H

  Each formula is `=COUNTIF(orders!D:D,TRUE)/(COUNTIF(orders!D:D,TRUE)+COUNTIF(orders!D:D,FALSE))`,
  with the column letter changed.

## Left to the builder

- The visual layout of the chips, the cards and the cart (the sidebar on a laptop stacks on mobile).
- The exact Thai copy apart from the labels named above.
- How the menu cards show their "in cart" state.
