import test from "node:test";
import assert from "node:assert/strict";
import { NEW_MENU } from "../menu.js";
import { simulate, mulberry32 } from "./simulate.js";

test("mulberry32 is deterministic and in [0, 1)", () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 100; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test("simulate(42) builds 60 users with valid, unbiased-pick data", () => {
  const a = simulate(42), b = simulate(42);
  assert.deepEqual(a, b); // deterministic
  assert.equal(a.profiles.length, 60);
  assert.deepEqual(
    a.profiles.map((p) => p.nickname),
    Array.from({ length: 60 }, (_, i) => `sim_${String(i + 1).padStart(2, "0")}`),
  );
  assert.ok(a.orders.length >= 240 && a.orders.length <= 600);
  assert.ok([...a.profiles, ...a.orders].every((x) => x.source === "sim"));
  for (const p of a.profiles) {
    const mine = a.orders.filter((o) => o.nickname === p.nickname);
    assert.ok(mine.length >= 4 && mine.length <= 10);
    const recs = mine.map((o) => o.recommended_menu).filter(Boolean);
    assert.equal(new Set(recs).size, recs.length); // each new item at most once
    for (const r of recs) {
      const item = NEW_MENU.find((n) => n.name === r);
      assert.ok(item && !item.ingredients.some((i) => p.disliked.includes(i)));
    }
    assert.ok(p.liked.length >= 2 && p.liked.length <= 3);
  }
  // signal exists: someone likes, someone doesn't
  const said = a.orders.map((o) => o.recommended_said).filter((x) => x !== "");
  assert.ok(said.includes(true) && said.includes(false));
});
