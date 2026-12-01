export function normalizeName(raw) {
  return raw.trim().toLowerCase();
}

export function allIngredients(menu) {
  return [...new Set(menu.flatMap((item) => item.ingredients))];
}

// Past carts flattened, oldest first, keeping only names still on the menu.
function pastOrders(pastCarts, byName) {
  return pastCarts.flatMap((cart, i) => cart.filter((n) => byName.has(n)).map((name) => ({ name, cart: i })));
}

// Prediction: the item ordered most often; ties go to the latest cart, then menu order.
export function predictMenu(pastCarts, menu) {
  const byName = new Map(menu.map((item) => [item.name, item]));
  const count = new Map();
  const lastCart = new Map();
  for (const { name, cart } of pastOrders(pastCarts, byName)) {
    count.set(name, (count.get(name) || 0) + 1);
    lastCart.set(name, cart);
  }
  let best = null;
  for (const item of menu) {
    if (!count.has(item.name)) continue;
    if (
      !best ||
      count.get(item.name) > count.get(best.name) ||
      (count.get(item.name) === count.get(best.name) && lastCart.get(item.name) > lastCart.get(best.name))
    ) {
      best = item;
    }
  }
  return best;
}

// Prescriptive: a never-ordered item scored by ingredient weights (history count + 1 if liked).
export function recommendMenu(pastCarts, profile, menu) {
  const byName = new Map(menu.map((item) => [item.name, item]));
  const liked = profile ? profile.liked : [];
  const disliked = new Set(profile ? profile.disliked : []);
  const ordered = new Set();
  const weight = new Map();
  for (const { name } of pastOrders(pastCarts, byName)) {
    ordered.add(name);
    for (const ing of byName.get(name).ingredients) weight.set(ing, (weight.get(ing) || 0) + 1);
  }
  for (const ing of liked) weight.set(ing, (weight.get(ing) || 0) + 1);

  let best = null;
  let bestScore = 0;
  for (const item of menu) {
    if (ordered.has(item.name) || item.ingredients.some((ing) => disliked.has(ing))) continue;
    const score = item.ingredients.reduce((s, ing) => s + (weight.get(ing) || 0), 0);
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  if (!best) return null;
  const reasons = best.ingredients
    .filter((ing) => weight.get(ing) > 0)
    .sort((a, b) => weight.get(b) - weight.get(a)) // stable: ties keep ingredient order
    .slice(0, 3);
  return { item: best, reasons };
}
