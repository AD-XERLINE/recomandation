import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Load the Apps Script file into a sandbox to test its pure helpers.
const ctx = {};
vm.runInNewContext(readFileSync(new URL("./apps-script/Code.gs", import.meta.url), "utf8"), ctx);
const now = new Date(0);
const plain = (x) => JSON.parse(JSON.stringify(x));

test("orderRow_ text-protects strings, keeps booleans raw, joins the cart", () => {
  const row = ctx.orderRow_(
    {
      nickname: " Mint ", predicted_menu: "A", predicted_said: true, predicted_in_cart: false,
      recommended_menu: "", recommended_said: "", recommended_in_cart: "", cart_items: ["B", "=1+1"],
    },
    now,
  );
  assert.deepEqual(Array.from(row), [now, "'mint", "'A", true, false, "", "", "", "'B, =1+1"]);
});

test("orderRow_ rejects an empty cart or blank nickname", () => {
  assert.equal(ctx.orderRow_({ nickname: "mint", cart_items: [] }, now), null);
  assert.equal(ctx.orderRow_({ nickname: " ", cart_items: ["A"] }, now), null);
});

test("orderRow_ stores a non-boolean answer as blank", () => {
  assert.equal(ctx.orderRow_({ nickname: "m", cart_items: ["A"], predicted_said: "yes" }, now)[3], "");
});

test("profileRow_ builds the row and enforces 1-3 liked", () => {
  assert.deepEqual(
    Array.from(ctx.profileRow_({ nickname: "Mint", liked: ["choc", "almond"], disliked: [] }, now)),
    [now, "'mint", "'choc, almond", ""],
  );
  assert.equal(ctx.profileRow_({ nickname: "m", liked: [], disliked: [] }, now), null);
  assert.equal(ctx.profileRow_({ nickname: "m", liked: ["a", "b", "c", "d"], disliked: [] }, now), null);
});

test("history_ filters by normalized name, splits carts, last profile wins", () => {
  const orders = [
    [now, "mint", "", "", "", "", "", "", "A, B"],
    [now, "other", "", "", "", "", "", "", "C"],
    [now, "Mint", "", "", "", "", "", "", "C"],
  ];
  const profiles = [[now, "mint", "choc", ""], [now, "mint", "almond, choc", "redbean"]];
  assert.deepEqual(plain(ctx.history_(orders, profiles, "mint")), {
    carts: [["A", "B"], ["C"]],
    profile: { liked: ["almond", "choc"], disliked: ["redbean"] },
  });
  assert.equal(ctx.history_([], [], "new").profile, null);
});
