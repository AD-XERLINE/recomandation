import test from "node:test";
import assert from "node:assert/strict";
import { MENU, NEW_MENU, ALL_ITEMS } from "../menu.js";
import { buildModel } from "../recommend.js";
import { features, probability, vocabulary, lastProfiles } from "../model.js";
import { simulate, mulberry32, SIM_START, SIM_WEEKS } from "./simulate.js";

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
  assert.ok(a.orders.length >= 180 && a.orders.length <= 960);
  assert.ok([...a.profiles, ...a.orders].every((x) => x.source === "sim"));
  for (const p of a.profiles) {
    const mine = a.orders.filter((o) => o.nickname === p.nickname);
    assert.ok(mine.length >= 3 && mine.length <= 16);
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

const sim = simulate(42);
const byName = new Map(ALL_ITEMS.map((i) => [i.name, i]));

test("simulate: dated visits inside the window, in order, on weekly habits", () => {
  const end = SIM_START + SIM_WEEKS * 7 * 86400000;
  let habitual = 0;
  for (const p of sim.profiles) {
    const mine = sim.orders.filter((o) => o.nickname === p.nickname);
    const t = mine.map((o) => Date.parse(o.timestamp));
    assert.ok(t.every((x) => x >= SIM_START && x < end), p.nickname);
    assert.deepEqual(t, [...t].sort((x, y) => x - y));
    assert.ok(Date.parse(p.timestamp) < t[0]);
    const byDay = new Map();
    for (const x of t) {
      const d = new Date(x + 7 * 3600000).getUTCDay();
      byDay.set(d, (byDay.get(d) || 0) + 1);
    }
    const top2 = [...byDay.values()].sort((x, y) => y - x).slice(0, 2).reduce((x, y) => x + y, 0);
    if (top2 / t.length >= 0.7) habitual++;
  }
  assert.ok(habitual / sim.profiles.length >= 0.8, `habitual ${habitual}`);
});

test("simulate: nobody orders an item with an ingredient they dislike", () => {
  for (const p of sim.profiles) {
    for (const o of sim.orders.filter((x) => x.nickname === p.nickname)) {
      for (const n of o.cart_items) assert.ok(!byName.get(n).ingredients.some((i) => p.disliked.includes(i)), `${p.nickname} ${n}`);
    }
  }
});

// Train on 4/5 of the users, score the held-out users' answered suggestions from their earlier rows.
function accuracy5Fold({ orders, profiles }) {
  const users = profiles.map((p) => p.nickname);
  const vocab = vocabulary(ALL_ITEMS);
  const last = lastProfiles(profiles);
  let right = 0, n = 0, yes = 0;
  for (let f = 0; f < 5; f++) {
    const test = new Set(users.filter((_, i) => i % 5 === f));
    const train = { orders: orders.filter((o) => !test.has(o.nickname)), profiles: profiles.filter((p) => !test.has(p.nickname)) };
    const { w } = buildModel(train);
    for (const u of test) {
      const mine = orders.filter((o) => o.nickname === u);
      mine.forEach((r, k) => {
        if (typeof r.recommended_said !== "boolean") return;
        const s = features(u, last.get(u), mine.slice(0, k), byName.get(r.recommended_menu), train, byName, vocab);
        right += (probability(w, s) >= 0.5) === r.recommended_said ? 1 : 0;
        yes += r.recommended_said ? 1 : 0;
        n++;
      });
    }
  }
  return { acc: right / n, base: Math.max(yes, n - yes) / n };
}

test("simulate: tastes are consistent enough to learn (5-fold accuracy 68-90%)", () => {
  const { acc, base } = accuracy5Fold(sim);
  assert.ok(acc >= 0.68 && acc <= 0.9, `accuracy ${acc.toFixed(3)}`);
  assert.ok(acc > base, `accuracy ${acc.toFixed(3)} vs baseline ${base.toFixed(3)}`);
});
