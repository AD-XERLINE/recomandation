import { test } from "node:test";
import assert from "node:assert/strict";
import {
  vocabulary, cosine, tasteVector, likedSet, collabScore, popularity, trainingSet, trainLR, probability,
} from "./model.js";

const I = [{ name: "P", ingredients: ["x", "y"] }, { name: "Q", ingredients: ["z"] }];
const by = new Map(I.map((i) => [i.name, i]));
const row = (nickname, cart, rec = "", said = "") =>
  ({ nickname, cart_items: cart, recommended_menu: rec, recommended_said: said, source: "sim" });

test("vocabulary and cosine", () => {
  assert.deepEqual(vocabulary(I), ["x", "y", "z"]);
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([0, 0], [1, 0]), 0);
  assert.ok(Math.abs(cosine([1, 1], [1, 0]) - Math.SQRT1_2) < 1e-9);
});

test("tasteVector: liked +1, ordered ingredients +1, rec said TRUE +1 / FALSE -1", () => {
  assert.deepEqual(tasteVector({ liked: ["x"], disliked: [] }, [row("me", ["P"], "Q", false)], by, ["x", "y", "z"]), [2, 1, -1]);
  assert.deepEqual(tasteVector(null, [], by, ["x", "y", "z"]), [0, 0, 0]);
});

test("likedSet = cart items + recommended answered TRUE", () => {
  assert.deepEqual([...likedSet([row("me", ["A"], "B", true), row("me", ["C"], "D", false)])].sort(), ["A", "B", "C"]);
});

test("collabScore: item-item cosine over other users, skips self", () => {
  const orders = [row("u1", ["A", "B"]), row("u2", ["A", "B"]), row("u3", ["A", "C"]), row("me", ["A", "B"])];
  const r = collabScore("me", new Set(["A"]), "B", orders);
  assert.ok(Math.abs(r.score - 2 / Math.sqrt(6)) < 1e-9); // L_A={u1,u2,u3}, L_B={u1,u2}
  assert.equal(r.from, "A");
  assert.deepEqual(collabScore("me", new Set(), "B", orders), { score: 0, from: null });
});

test("popularity: Laplace-smoothed like rate over other users", () => {
  const orders = [row("u1", ["A"], "B", true), row("u2", ["A"], "B", false), row("me", ["A"], "B", true)];
  assert.equal(popularity("me", "B", orders), 0.5);
  assert.equal(popularity("me", "Z", orders), 0.5);
  assert.equal(popularity("x", "B", [row("u1", [], "B", true), row("u2", [], "B", true), row("u3", [], "B", true)]), 0.8);
});

test("trainingSet uses only earlier rows of the same user (no leakage)", () => {
  const ds = { orders: [row("me", ["P"], "Q", false), row("me", ["P"], "Q", true)], profiles: [] };
  const t = trainingSet(ds, by, ["x", "y", "z"]);
  assert.deepEqual(t.y, [0, 1]);
  assert.equal(t.x[0][0], 0); // first row: no earlier data -> s1 = 0
  assert.ok(t.x[1][0] < 0); // second row sees the earlier "Q" FALSE -> z = -1 -> negative cosine
  assert.equal(t.sim, 2);
  assert.equal(t.real, 0);
});

test("trainLR falls back with <20 examples or one class, learns a positive s1 weight otherwise", () => {
  assert.deepEqual(trainLR([[1, 0, 0.5]], [1]), { w: [-1, 3, 1, 1], fallback: true });
  const one = Array.from({ length: 30 }, () => [0.5, 0, 0.5]);
  assert.equal(trainLR(one, one.map(() => 1)).fallback, true);
  const x = Array.from({ length: 40 }, (_, k) => [k % 2 ? 0.9 : -0.5, 0, 0.5]);
  const y = x.map((f) => (f[0] > 0 ? 1 : 0));
  const a = trainLR(x, y);
  const b = trainLR(x, y);
  assert.equal(a.fallback, false);
  assert.ok(a.w[1] > 0);
  assert.deepEqual(a, b); // deterministic
  assert.ok(probability(a.w, [0.9, 0, 0.5]) > probability(a.w, [-0.5, 0, 0.5]));
});
