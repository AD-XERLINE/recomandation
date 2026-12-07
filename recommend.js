import { ALL_ITEMS, NEW_MENU } from "./menu.js";
import {
  vocabulary, tasteVector, likedSet, collabScore, features, trainingSet, trainLR, probability,
} from "./model.js";

const DECAY = 0.8;

export function normalizeName(raw) {
  return raw.trim().toLowerCase();
}

export function allIngredients(menu = ALL_ITEMS) {
  return vocabulary(menu);
}

// Prediction: each order weighs 0.8^age (age 0 = latest cart); P(item) = its weight / total weight.
// Recency-weighted share of each item over past carts: weight 0.8^age (age 0 = latest cart), shares sum to 1.
export function menuShares(pastCarts, items = ALL_ITEMS) {
  const known = new Set(items.map((i) => i.name));
  const weight = new Map();
  const n = pastCarts.length;
  pastCarts.forEach((cart, k) => {
    for (const name of cart) {
      if (known.has(name)) weight.set(name, (weight.get(name) || 0) + DECAY ** (n - 1 - k));
    }
  });
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  for (const [name, w] of weight) weight.set(name, w / total);
  return weight;
}

export function predictMenu(pastCarts, items = ALL_ITEMS) {
  const share = menuShares(pastCarts, items);
  if (share.size === 0) return null;
  const lastCart = new Map();
  pastCarts.forEach((cart, k) => cart.forEach((name) => lastCart.set(name, k)));
  const ranked = items
    .filter((i) => share.has(i.name))
    .map((item, order) => ({ item, p: share.get(item.name), last: lastCart.get(item.name), order }))
    .sort((a, b) => b.p - a.p || b.last - a.last || a.order - b.order);
  const top = ranked.slice(0, 3).map(({ item, p }) => ({ item, p }));
  return { item: top[0].item, p: top[0].p, top };
}

export function buildModel(dataset, items = ALL_ITEMS) {
  const byName = new Map(items.map((i) => [i.name, i]));
  const t = trainingSet(dataset, byName, vocabulary(items));
  return { ...trainLR(t.x, t.y), sim: t.sim, real: t.real };
}

// Recommendation: a never-ordered, never-recommended NEW_MENU item without disliked ingredients,
// ranked by P(ชอบ) = σ(w0 + w1·s1 + w2·s2 + w3·s3).
export function recommendMenu({ nickname, profile, rows, dataset, model }, newItems = NEW_MENU, items = ALL_ITEMS) {
  const byName = new Map(items.map((i) => [i.name, i]));
  const vocab = vocabulary(items);
  const seen = new Set();
  for (const r of rows) {
    r.cart_items.forEach((n) => seen.add(n));
    if (r.recommended_menu) seen.add(r.recommended_menu);
  }
  const disliked = new Set(profile ? profile.disliked : []);

  let best = null;
  for (const item of newItems) {
    if (seen.has(item.name) || item.ingredients.some((i) => disliked.has(i))) continue;
    const s = features(nickname, profile, rows, item, dataset, byName, vocab);
    const p = probability(model.w, s);
    if (!best || p > best.p) best = { item, p, s };
  }
  if (!best) return null;

  const u = tasteVector(profile, rows, byName, vocab);
  const weightOf = (ing) => u[vocab.indexOf(ing)];
  const reasons = best.item.ingredients
    .filter((ing) => weightOf(ing) > 0)
    .sort((a, b) => weightOf(b) - weightOf(a))
    .slice(0, 3);
  const because = best.s[1] > 0 ? collabScore(nickname, likedSet(rows), best.item.name, dataset.orders).from : null;
  return { ...best, reasons, because };
}
