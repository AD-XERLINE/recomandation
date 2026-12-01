import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeName, guessMenu } from "./recommend.js";
import { MENU } from "./menu.js";

const M = [
  { name: "A", ingredients: ["choc", "banana"] },
  { name: "B", ingredients: ["choc", "almond"] },
  { name: "C", ingredients: ["matcha", "redbean"] },
];

test("normalizeName trims and lowercases, keeps Thai", () => {
  assert.equal(normalizeName("  Mint "), "mint");
  assert.equal(normalizeName(" มิ้นท์ "), "มิ้นท์");
});

test("guessMenu returns null with no history", () => {
  assert.equal(guessMenu([], M), null);
});

test("guessMenu picks the item with the highest ingredient score", () => {
  assert.equal(guessMenu(["A", "A"], M).name, "A");
});

test("guessMenu breaks equal scores by menu order when order counts tie", () => {
  assert.equal(guessMenu(["A", "B"], M).name, "A");
});

test("guessMenu lets a shared ingredient lift the more-ordered item", () => {
  assert.equal(guessMenu(["A", "B", "B"], M).name, "B");
});

test("guessMenu ignores names not on the menu", () => {
  assert.equal(guessMenu(["Gone"], M), null);
  assert.equal(guessMenu(["Gone", "C"], M).name, "C");
});

test("MENU has 8-10 uniquely named items with 2+ ingredients", () => {
  assert.ok(MENU.length >= 8 && MENU.length <= 10);
  assert.equal(new Set(MENU.map((m) => m.name)).size, MENU.length);
  MENU.forEach((m) => assert.ok(m.ingredients.length >= 2, m.name));
});
