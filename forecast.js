// Back-office forecasts. Pure functions; README "หลังบ้าน" documents every formula.
// Rows are dataset.orders rows with a `timestamp` (ISO string, "" when unknown), grouped by nickname.
import { MENU, NEW_MENU, ALL_ITEMS } from "./menu.js";
import { features, probability, vocabulary, lastProfiles } from "./model.js";
import { menuShares } from "./recommend.js";

const DAY = 86400000;
const THAI = 7 * 3600000; // the shop runs on Bangkok time
const WEEK_DECAY = 0.9;
const SMOOTH = 0.1;

// Whole days since the epoch in Thai time, so "same day" means the same calendar day in Bangkok.
const thaiDay = (ms) => Math.floor((ms + THAI) / DAY);
// Mon = 0 .. Sun = 6 (1970-01-01 was a Thursday = 3).
const dayOfWeek = (day) => (day + 3) % 7;

export function weekday(date) {
  return dayOfWeek(thaiDay(date.getTime()));
}

// P(visit on weekday d) = (Σ visits on d of 0.9^weeksAgo + 0.1) / (Σ weeks since first visit of 0.9^weeksAgo + 1)
export function visitChance(timestamps, d, today) {
  const now = thaiDay(today.getTime());
  const days = timestamps.map((t) => Date.parse(t)).filter((ms) => Number.isFinite(ms)).map(thaiDay).filter((x) => x <= now);
  if (days.length === 0) return 0;
  const weeksAgo = (day) => Math.floor((now - day) / 7);
  let hits = SMOOTH;
  for (const day of days) if (dayOfWeek(day) === d) hits += WEEK_DECAY ** weeksAgo(day);
  let weeks = 1;
  for (let a = 0; a <= weeksAgo(Math.min(...days)); a++) weeks += WEEK_DECAY ** a;
  return Math.min(1, hits / weeks);
}

const num = (x, fallback, ok) => (Number.isFinite(x) && ok(x) ? x : fallback);
const stamps = (rows) => rows.map((r) => r.timestamp || "");

export function expectedVisitors(ordersByUser, date) {
  const week = [0, 0, 0, 0, 0, 0, 0];
  for (const rows of ordersByUser.values()) {
    const ts = stamps(rows);
    for (let d = 0; d < 7; d++) week[d] += visitChance(ts, d, date);
  }
  return { total: week[weekday(date)], week };
}

// E[item] = Σ users Σ days P(visit) × recency share of the item × that user's average regular items per cart.
// `days` covers date and the days after it; history is read as of `date`.
export function itemDemand(ordersByUser, date, days = 1) {
  days = Math.floor(num(days, 1, (x) => x >= 1));
  const regular = new Set(MENU.map((m) => m.name));
  const expected = new Map(MENU.map((m) => [m.name, 0]));
  const first = weekday(date);
  for (const rows of ordersByUser.values()) {
    const ts = stamps(rows);
    let p = 0;
    for (let i = 0; i < days; i++) p += visitChance(ts, (first + i) % 7, date);
    if (p === 0) continue;
    const carts = rows.map((r) => r.cart_items.filter((n) => regular.has(n))).filter((c) => c.length);
    if (carts.length === 0) continue;
    const avgCart = carts.reduce((s, c) => s + c.length, 0) / carts.length;
    for (const [name, share] of menuShares(carts, MENU)) expected.set(name, expected.get(name) + p * share * avgCart);
  }
  const total = [...expected.values()].reduce((a, b) => a + b, 0);
  return MENU.map((item) => ({ item, expected: expected.get(item.name), share: total ? expected.get(item.name) / total : 0 }))
    .sort((a, b) => b.expected - a.expected);
}

// Put out the top k items by expected servings; tubs = ceil(expected × (1 + buffer) / perTub), at least 1.
export function prepPlan(demand, { k = 12, perTub = 10, buffer = 0.2 } = {}) {
  k = Math.floor(num(k, 12, (x) => x >= 0));
  perTub = num(perTub, 10, (x) => x > 0);
  buffer = num(buffer, 0.2, (x) => x >= 0);
  return demand.map((x, i) => {
    const putOut = i < k;
    return { ...x, putOut, tubs: putOut ? Math.max(1, Math.ceil((x.expected * (1 + buffer)) / perTub)) : 0 };
  });
}

// fans = Σ customers (anyone with an order) of the recommender's P(like); 0 if they dislike an ingredient.
export function launchRanking(dataset, w) {
  const byName = new Map(ALL_ITEMS.map((i) => [i.name, i]));
  const vocab = vocabulary(ALL_ITEMS);
  const profiles = lastProfiles(dataset.profiles);
  const byUser = new Map();
  for (const r of dataset.orders) {
    if (!byUser.has(r.nickname)) byUser.set(r.nickname, []);
    byUser.get(r.nickname).push(r);
  }
  const ranked = NEW_MENU.map((item) => {
    let fans = 0;
    for (const [nick, rows] of byUser) {
      const profile = profiles.get(nick) || null;
      if (profile && item.ingredients.some((i) => profile.disliked.includes(i))) continue;
      fans += probability(w, features(nick, profile, rows, item, dataset, byName, vocab));
    }
    return { item, fans, share: byUser.size ? fans / byUser.size : 0 };
  });
  return ranked.sort((a, b) => b.fans - a.fans);
}
