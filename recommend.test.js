import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeName, allIngredients, predictMenu, recommendMenu } from "./recommend.js";
import { MENU } from "./menu.js";

const M = [
  { name: "A", ingredients: ["choc", "banana"] },
  { name: "B", ingredients: ["choc", "almond"] },
  { name: "C", ingredients: ["matcha", "redbean"] },
  { name: "D", ingredients: ["almond", "caramel"] },
];

test("normalizeName trims and lowercases, keeps Thai", () => {
  assert.equal(normalizeName("  Mint "), "mint");
  assert.equal(normalizeName(" มิ้นท์ "), "มิ้นท์");
});

test("allIngredients lists each ingredient once in first-seen order", () => {
  assert.deepEqual(allIngredients(M), ["choc", "banana", "almond", "matcha", "redbean", "caramel"]);
});

test("predictMenu returns null with no history", () => {
  assert.equal(predictMenu([], M), null);
});

test("predictMenu picks the most-ordered item", () => {
  assert.equal(predictMenu([["A"], ["A", "B"]], M).name, "A");
});

test("predictMenu breaks a count tie by most recent cart", () => {
  assert.equal(predictMenu([["A"], ["C"]], M).name, "C");
});

test("predictMenu breaks a tie inside the same cart by menu order", () => {
  assert.equal(predictMenu([["C", "A"]], M).name, "A");
});

test("predictMenu ignores names not on the menu", () => {
  assert.equal(predictMenu([["Gone"]], M), null);
});

test("recommendMenu returns null when nothing is known", () => {
  assert.equal(recommendMenu([], null, M), null);
});

test("recommendMenu works from liked ingredients alone (cold start)", () => {
  const r = recommendMenu([], { liked: ["almond"], disliked: [] }, M);
  assert.equal(r.item.name, "B");
  assert.deepEqual(r.reasons, ["almond"]);
});

test("recommendMenu adds history weight and skips ordered items", () => {
  const r = recommendMenu([["A"]], { liked: ["almond"], disliked: [] }, M);
  assert.equal(r.item.name, "B");
  assert.deepEqual(r.reasons, ["choc", "almond"]);
});

test("recommendMenu never recommends an item with a disliked ingredient", () => {
  assert.equal(recommendMenu([["A"]], { liked: ["almond"], disliked: ["choc"] }, M).item.name, "D");
});

test("recommendMenu returns null when the best score is 0", () => {
  assert.equal(recommendMenu([["A"]], { liked: [], disliked: ["almond"] }, M), null);
});

test("recommendMenu returns null when every item was ordered", () => {
  assert.equal(recommendMenu([["A", "B", "C", "D"]], null, M), null);
});

test("recommendMenu ignores names not on the menu", () => {
  assert.equal(recommendMenu([["Gone"]], { liked: ["matcha"], disliked: [] }, M).item.name, "C");
});

test("MENU has 8-10 uniquely named items with 2+ ingredients and no ', ' in names", () => {
  assert.ok(MENU.length >= 8 && MENU.length <= 10);
  assert.equal(new Set(MENU.map((m) => m.name)).size, MENU.length);
  MENU.forEach((m) => {
    assert.ok(m.ingredients.length >= 2, m.name);
    assert.ok(!m.name.includes(", "), m.name);
  });
});
