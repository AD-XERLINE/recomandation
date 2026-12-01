export function normalizeName(raw) {
  return raw.trim().toLowerCase();
}

// Content-based guess: score each item by how often its ingredients appear in past orders.
export function guessMenu(orderedNames, menu) {
  const byName = new Map(menu.map((item) => [item.name, item]));
  const past = orderedNames.filter((n) => byName.has(n));
  if (past.length === 0) return null;

  const ingredientCount = new Map();
  const orderCount = new Map();
  for (const name of past) {
    orderCount.set(name, (orderCount.get(name) || 0) + 1);
    for (const ing of byName.get(name).ingredients) {
      ingredientCount.set(ing, (ingredientCount.get(ing) || 0) + 1);
    }
  }

  let best = null;
  let bestKey = null;
  for (const item of menu) {
    const score = item.ingredients.reduce((s, ing) => s + (ingredientCount.get(ing) || 0), 0);
    const key = [score, orderCount.get(item.name) || 0];
    // strict > keeps the earlier menu item on a full tie
    if (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1])) {
      best = item;
      bestKey = key;
    }
  }
  return best;
}
