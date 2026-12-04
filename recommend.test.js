import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeName, allIngredients, predictMenu, recommendMenu, buildModel } from "./recommend.js";
import { MENU, NEW_MENU, ALL_ITEMS } from "./menu.js";

const M = [
  { name: "A", ingredients: ["choc", "banana"] },
  { name: "B", ingredients: ["choc", "almond"] },
  { name: "C", ingredients: ["matcha", "redbean"] },
  { name: "D", ingredients: ["almond", "caramel"] },
];
const N = [
  { name: "N1", ingredients: ["choc", "mint"] },
  { name: "N2", ingredients: ["matcha", "ginger"] },
  { name: "N3", ingredients: ["durian", "sesame"] },
];
const MN = [...M, ...N];

test("normalizeName trims and lowercases, keeps Thai", () => {
  assert.equal(normalizeName("  Mint "), "mint");
  assert.equal(normalizeName(" มิ้นท์ "), "มิ้นท์");
});

test("allIngredients lists each ingredient once in first-seen order", () => {
  assert.deepEqual(allIngredients(M), ["choc", "banana", "almond", "matcha", "redbean", "caramel"]);
});

test("predictMenu returns null with no history or only unknown names", () => {
  assert.equal(predictMenu([], M), null);
  assert.equal(predictMenu([["Gone"]], M), null);
});

test("predictMenu weights each order by 0.8^age", () => {
  const p = predictMenu([["A"], ["B"]], M); // A .8, B 1
  assert.equal(p.item.name, "B");
  assert.ok(Math.abs(p.p - 1 / 1.8) < 1e-9);
  assert.equal(predictMenu([["A"], ["A"], ["B"]], M).item.name, "A"); // .64 + .8 = 1.44 > 1
});

test("predictMenu breaks ties by item order and returns the top list", () => {
  const p = predictMenu([["B", "A"]], M);
  assert.equal(p.item.name, "A");
  assert.equal(p.p, 0.5);
  assert.deepEqual(p.top.map((t) => t.item.name), ["A", "B"]);
});

test("predictMenu counts a new-menu item that was ordered", () => {
  assert.equal(predictMenu([["N1"]], MN).item.name, "N1");
});

const ctx = (rows, profile = { liked: ["choc"], disliked: [] }) => ({
  nickname: "me", profile, rows,
  dataset: { orders: rows, profiles: [] },
  model: { w: [-1, 3, 1, 1], fallback: true },
});

test("recommendMenu picks a new item with a probability and three scores", () => {
  const r = recommendMenu(ctx([]), N, MN);
  assert.equal(r.item.name, "N1"); // shares choc with the liked profile
  assert.ok(r.p > 0.5 && r.p < 1);
  assert.equal(r.s.length, 3);
  assert.deepEqual(r.reasons, ["choc"]);
  assert.equal(r.because, null);
});

test("recommendMenu skips items already ordered or already recommended", () => {
  const seen = [{ nickname: "me", cart_items: ["N2"], recommended_menu: "N1", recommended_said: false, source: "real" }];
  assert.equal(recommendMenu(ctx(seen), N, MN).item.name, "N3");
});

test("recommendMenu returns null when every remaining item has a disliked ingredient", () => {
  const seen = [{ nickname: "me", cart_items: ["N2"], recommended_menu: "N1", recommended_said: false, source: "real" }];
  assert.equal(recommendMenu(ctx(seen, { liked: [], disliked: ["durian"] }), N, MN), null);
});

test("recommendMenu names the liked item behind the collaborative score", () => {
  const others = [
    { nickname: "u1", cart_items: ["A"], recommended_menu: "N3", recommended_said: true, source: "sim" },
    { nickname: "u2", cart_items: ["A"], recommended_menu: "N3", recommended_said: true, source: "sim" },
  ];
  const mine = [{ nickname: "me", cart_items: ["A"], recommended_menu: "", recommended_said: "", source: "real" }];
  const c = { ...ctx(mine), dataset: { orders: [...others, ...mine], profiles: [] } };
  const r = recommendMenu(c, [N[2]], MN);
  assert.equal(r.because, "A");
  assert.ok(r.s[1] > 0);
});

test("buildModel falls back with no data and counts sources", () => {
  const m = buildModel({ orders: [], profiles: [] }, MN);
  assert.equal(m.fallback, true);
  assert.deepEqual([m.sim, m.real], [0, 0]);
});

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

test("allIngredients() offers every ingredient of MENU and NEW_MENU, so NEW_MENU-only ones can be disliked", () => {
  const chips = allIngredients();
  for (const item of ALL_ITEMS) for (const ing of item.ingredients) assert.ok(chips.includes(ing), ing);
  assert.ok(chips.includes("ทุเรียน"));
});
