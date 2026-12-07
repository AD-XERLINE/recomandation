import test from "node:test";
import assert from "node:assert/strict";
import { MENU, NEW_MENU } from "./menu.js";
import { FALLBACK_W } from "./model.js";
import { weekday, visitChance, expectedVisitors, itemDemand, prepPlan, launchRanking } from "./forecast.js";

const today = new Date("2026-12-07T12:00:00+07:00"); // a Monday
const at = (d, h = "14") => `2026-${d}T${h}:00:00+07:00`;
const WED = ["11-11", "11-18", "11-25", "12-02"].map((d) => at(d));
const row = (nickname, timestamp, cart, extra = {}) => ({ nickname, timestamp, cart_items: cart, recommended_menu: "", recommended_said: "", source: "sim", ...extra });
const A = MENU[0].name;
const B = MENU[1].name;

test("weekday is Mon=0..Sun=6 in Thai time", () => {
  assert.equal(weekday(today), 0);
  assert.equal(weekday(new Date("2026-12-06T23:30:00+07:00")), 6); // still Sunday in Bangkok
});

test("visitChance: a Wednesday regular is likely on Wednesday, unlikely on Monday", () => {
  const wed = visitChance(WED, 2, today);
  const mon = visitChance(WED, 0, today);
  assert.ok(wed > 0.5 && wed <= 1, `wed ${wed}`);
  assert.ok(mon > 0 && mon < 0.1, `mon ${mon}`);
});

test("visitChance ignores blank, invalid and future timestamps, and never exceeds 1", () => {
  assert.equal(visitChance(["", "nope", at("12-20")], 2, today), 0);
  assert.equal(visitChance([...WED, "", "x"], 2, today), visitChance(WED, 2, today));
  const twiceADay = WED.flatMap((t) => [t, t.replace("T14", "T18")]);
  assert.ok(visitChance(twiceADay, 2, today) <= 1);
});

test("expectedVisitors sums each user's chance, Mon..Sun of the week", () => {
  const byUser = new Map([
    ["a", WED.map((t) => row("a", t, [A]))],
    ["b", WED.map((t) => row("b", t.replace(/11-11|11-18|11-25|12-02/, (d) => ({ "11-11": "11-14", "11-18": "11-21", "11-25": "11-28", "12-02": "12-05" })[d]), [B]))],
  ]);
  const e = expectedVisitors(byUser, today);
  assert.equal(e.week.length, 7);
  const wa = visitChance(WED, 2, today);
  assert.ok(Math.abs(e.week[2] - (wa + visitChance(byUser.get("b").map((r) => r.timestamp), 2, today))) < 1e-9);
  assert.equal(e.total, e.week[0]);
  assert.ok(e.week[5] > e.week[0]); // b comes on Saturdays
});

test("itemDemand covers every regular item and its shares sum to 1", () => {
  const byUser = new Map([["a", WED.map((t, i) => row("a", t, i % 2 ? [A, B] : [A]))]]);
  const wedDate = new Date("2026-12-09T12:00:00+07:00");
  const d = itemDemand(byUser, wedDate);
  assert.equal(d.length, MENU.length);
  assert.equal(d[0].item.name, A);
  assert.ok(Math.abs(d.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.ok(d.every((x, i) => i === 0 || d[i - 1].expected >= x.expected));
  assert.ok(itemDemand(new Map(), today).every((x) => x.share === 0 && x.expected === 0));
});

test("prepPlan: top k are put out, tubs round up with buffer, min 1", () => {
  const demand = [31, 0.4, 0.1].map((expected, i) => ({ item: MENU[i], expected, share: 0 }));
  const plan = prepPlan(demand, { k: 2, perTub: 30, buffer: 0.2 });
  assert.deepEqual(plan.map((p) => [p.putOut, p.tubs]), [[true, 2], [true, 1], [false, 0]]);
  assert.ok(prepPlan(demand, { k: 99 }).every((p) => p.putOut));
  assert.ok(prepPlan(demand, { k: 0 }).every((p) => !p.putOut));
  assert.equal(prepPlan(demand, { k: 1, perTub: 0, buffer: 0.2 })[0].tubs, 4); // bad perTub falls back to 10: ceil(31 × 1.2 / 10)
  assert.equal(prepPlan(demand, { k: 1, perTub: NaN })[0].tubs, 4);
  // an emptied form box arrives as "" and falls back to the default, not 0
  assert.ok(prepPlan(demand, { k: "", perTub: "", buffer: "" }).every((p) => p.putOut));
  assert.equal(prepPlan(demand, { k: "", buffer: "" })[0].tubs, 4);
});

test("launchRanking: the new item matching the users' taste leads; a dislike counts 0", () => {
  const target = NEW_MENU[0];
  const regular = MENU.find((m) => m.ingredients.some((i) => target.ingredients.includes(i))) || MENU[0];
  const orders = [row("a", WED[0], [regular.name]), row("a", WED[1], [regular.name])];
  const like = { nickname: "a", liked: target.ingredients.slice(0, 2), disliked: [], source: "sim" };
  const ranked = launchRanking({ orders, profiles: [like] }, FALLBACK_W);
  assert.equal(ranked.length, NEW_MENU.length);
  assert.equal(ranked[0].item.name, target.name);
  assert.ok(ranked[0].share > 0 && ranked[0].share <= 1);
  const hate = { ...like, disliked: [target.ingredients[0]] };
  const r2 = launchRanking({ orders, profiles: [hate] }, FALLBACK_W);
  assert.equal(r2.find((x) => x.item.name === target.name).fans, 0);
});

test("itemDemand over several days sums each day's chance; bad days fall back to 1", () => {
  const byUser = new Map([["a", WED.map((t) => row("a", t, [A]))]]);
  const wedDate = new Date("2026-12-09T12:00:00+07:00");
  const sum = (d) => d.reduce((s, x) => s + x.expected, 0);
  let chances = 0;
  for (let d = 0; d < 7; d++) chances += visitChance(WED, d, wedDate);
  assert.ok(Math.abs(sum(itemDemand(byUser, wedDate, 7)) - chances) < 1e-9); // one item per cart
  assert.ok(Math.abs(itemDemand(byUser, wedDate, 7).reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(sum(itemDemand(byUser, wedDate, 0)), sum(itemDemand(byUser, wedDate)));
  assert.equal(sum(itemDemand(byUser, wedDate, NaN)), sum(itemDemand(byUser, wedDate)));
});
