# Ice Cream Order & Recommendation — Design

Date: 2026-12-01

## Intent

Class project. A simple ice cream ordering website that collects what each person orders, then
tests a recommender: before showing the menu, the site guesses what the returning user will order
and asks "did we guess right?". The answers measure how accurate the recommender is.

## Goals

- Enter a nickname, order from a menu. Every menu item shows its ingredients.
- Returning users see one guessed menu item first, with "Yes, order it" / "No, show me the menu".
- Every order is saved as one row in Google Sheets, including the guess and whether it was right.
- Deployed on GitHub Pages; designed for laptop screens (still usable on mobile).
- Several people share one laptop: after an order, the site returns to the nickname screen.

## Non-goals

- Login/passwords, payments, prices, stock, an admin dashboard inside the site.
  Accuracy is calculated in the Sheet itself.
- Collaborative filtering ("people like you ordered…").

## Anti-goals

- Showing the menu before the guess. The user would already have chosen, making "did we guess
  right?" meaningless.
- Losing an order silently when saving to Sheets fails.

## Approaches considered

1. **Plain HTML/CSS/JS on GitHub Pages + Google Apps Script web app as the Sheets API.** — chosen.
   No build step, no install; push and it runs.
2. React/Vite + GitHub Actions deploy — same result, extra tooling for a few-screen site.
3. Host the whole site in Apps Script — rejected: requirement is to deploy via GitHub.

## Design

### Flow

1. **Nickname screen.** User types a nickname. Matching uses `trim().toLowerCase()`.
2. Site fetches that nickname's past orders from Apps Script.
3. **No history:** go straight to the menu. **Has history:** show the guessed item with its
   ingredients and two buttons.
   - "Yes, order it" → saves the order with `guess_correct = TRUE`.
   - "No, show me the menu" → menu; the chosen item is saved with `guess_correct = FALSE`.
4. **Menu screen.** 8–10 items. Each card shows the name and its ingredients, plus an "Order" button.
5. **Done screen.** Shows "Ordered ✓", then returns to the nickname screen for the next person.

### Recommender (content-based, by ingredient)

- Count how often each ingredient appears across the user's past orders.
- Score each menu item as the sum of those counts over its ingredients.
- Pick the highest score. Ties go first to the item the user ordered most, then to menu order.
- This works from the second visit onward, because the first order creates the history.

### Data: one Google Sheet row per order

| timestamp | nickname | guessed_menu | guess_correct | ordered_menu |
|-----------|----------|--------------|---------------|--------------|

For a first-time user, `guessed_menu` and `guess_correct` are blank.
Accuracy formula: `=COUNTIF(D:D,TRUE)/(COUNTIF(D:D,TRUE)+COUNTIF(D:D,FALSE))`.

### Apps Script (`apps-script/Code.gs`)

- `doGet(?name=…)` returns that nickname's past rows as JSON.
- `doPost` appends a row. The site sends a `text/plain` body containing JSON, which avoids
  the CORS preflight that Apps Script cannot answer.
- The web app is deployed with "Execute as: me" and "Who has access: Anyone".

### Files

- `index.html`, `style.css`, `app.js` contain the site.
- `menu.js` contains the menu data (name and ingredients). The user can edit it.
- `config.js` contains the Apps Script web app URL.
- `apps-script/Code.gs` is the code to paste into the Sheet's Apps Script editor.
- `README.md` gives step-by-step setup: create the Sheet, paste the code, deploy, put the URL in
  `config.js`, and turn on GitHub Pages.

### Errors

If loading the history fails, show a message and let the user retry. If saving fails, keep the
user on the screen with the order still selected and offer "Try again". Never show "Ordered ✓"
until the save succeeds.

### Known risk

The Apps Script URL is public in the repo, so anyone with it can write rows. This is acceptable
for a class project. Store nicknames only, no personal data.

## Left to the builder

The menu items and their ingredients, the visual style, the wording of the Thai UI, and the
exact timing for returning to the nickname screen.
