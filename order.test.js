import { test } from "node:test";
import assert from "node:assert/strict";
import { toggleCart, answerCart, canCheckout, buildOrder } from "./order.js";

const P = { name: "A", ingredients: [] };
const R = { item: { name: "B", ingredients: [] }, reasons: [] };
const none = { predicted: null, recommended: null };

test("toggleCart adds a missing item and removes a present one", () => {
  assert.deepEqual(toggleCart([], "A"), ["A"]);
  assert.deepEqual(toggleCart(["A", "B"], "A"), ["B"]);
});

test("canCheckout needs at least one cart item", () => {
  assert.equal(canCheckout({ cart: [], prediction: null, recommendation: null, answers: none }), false);
  assert.equal(canCheckout({ cart: ["C"], prediction: null, recommendation: null, answers: none }), true);
});

test("canCheckout needs every shown card answered", () => {
  assert.equal(canCheckout({ cart: ["C"], prediction: P, recommendation: R, answers: { predicted: true, recommended: null } }), false);
  assert.equal(canCheckout({ cart: ["C"], prediction: P, recommendation: R, answers: { predicted: false, recommended: false } }), true);
});

test("buildOrder records said and in_cart independently", () => {
  assert.deepEqual(
    buildOrder({ nickname: "mint", cart: ["B", "C"], prediction: P, recommendation: R, answers: { predicted: true, recommended: false } }),
    {
      type: "order", nickname: "mint",
      predicted_menu: "A", predicted_said: true, predicted_in_cart: false,
      recommended_menu: "B", recommended_said: false, recommended_in_cart: true,
      cart_items: ["B", "C"],
    },
  );
});

test("buildOrder leaves a hidden card's columns blank", () => {
  assert.deepEqual(
    buildOrder({ nickname: "new", cart: ["C"], prediction: null, recommendation: R, answers: { predicted: null, recommended: true } }),
    {
      type: "order", nickname: "new",
      predicted_menu: "", predicted_said: "", predicted_in_cart: "",
      recommended_menu: "B", recommended_said: true, recommended_in_cart: false,
      cart_items: ["C"],
    },
  );
});

test("answerCart: yes puts the card's item in the cart once; no takes it out", () => {
  assert.deepEqual(answerCart(["C"], "B", true), ["C", "B"]);
  assert.deepEqual(answerCart(["C", "B"], "B", true), ["C", "B"]);
  assert.deepEqual(answerCart(["C", "B"], "B", false), ["C"]); // liked, then changed mind
  assert.deepEqual(answerCart(["C"], "B", false), ["C"]);
});
