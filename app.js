import { MENU, ALL_ITEMS } from "./menu.js";
import { normalizeName, allIngredients, predictMenu, recommendMenu, buildModel } from "./recommend.js";
import { toggleCart, answerCart, canCheckout, buildOrder } from "./order.js";
import { fetchHistory, fetchAll, saveProfile, saveOrder } from "./api.js";
import { weekday, expectedVisitors, itemDemand, prepPlan, launchRanking } from "./forecast.js";

const $ = (id) => document.getElementById(id);
const SCREENS = ["screen-name", "screen-loading", "screen-onboard", "screen-order", "screen-done", "screen-admin"];
const INGREDIENTS = allIngredients(); // MENU and NEW_MENU, so NEW_MENU-only ingredients can be disliked

// Scoop colour of the placeholder cup, by the item's first ingredient.
const FLAVOR = {
  "ช็อกโกแลต": "#8B5134", "สตรอว์เบอร์รี": "#FF8FAB", "ชาเขียว": "#9CCB6B", "ชาไทย": "#F29B4B",
  "กะทิ": "#F3E3C8", "วานิลลา": "#FBE3A6", "คาราเมล": "#D99A4E", "มินต์": "#9FE3CF",
  "มะม่วง": "#FFC94A", "เลมอน": "#FFE873", "โฮจิฉะ": "#B9825A", "เอิร์ลเกรย์": "#B7A6D8",
  "ใบเตย": "#7DCB86", "เนยถั่ว": "#D7A16A", "พิสตาชิโอ": "#B9D58C", "กาแฟ": "#8A5A3C",
  "เสาวรส": "#FFB627", "เผือก": "#B79BD8", "น้ำผึ้ง": "#F7C04A",
};

// Flavor picture: a photo if menu.js gives the item an `img`, else the cup drawing in its colour.
function art(item, box = document.createElement("div")) {
  box.className = "art";
  box.replaceChildren();
  const c = FLAVOR[item.ingredients[0]] || "#FF8FAB";
  box.style.setProperty("--c", c);
  if (item.img) {
    const img = document.createElement("img");
    img.src = item.img;
    img.alt = item.name;
    img.loading = "lazy";
    box.append(img);
  } else {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.style.color = c;
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", "#cup");
    svg.append(use);
    box.append(svg);
  }
  return box;
}

const byName = (name) => ALL_ITEMS.find((x) => x.name === name);

let s; // session state, rebuilt by reset()
let busy = false;
let doneTimer = null;

function show(id) {
  SCREENS.forEach((x) => ($(x).hidden = x !== id));
  // "change person" only while someone is signed in; reset() starts the next person
  $("who").hidden = id !== "screen-onboard" && id !== "screen-order";
  $("admin-open").hidden = id !== "screen-name";
  $("who-name").textContent = s.nickname;
}

function showError(message, retry) {
  $("error-msg").textContent = message;
  $("error-retry").onclick = () => {
    hideError();
    retry();
  };
  $("error").hidden = false;
}

function hideError() {
  $("error").hidden = true;
}

function reset() {
  clearTimeout(doneTimer);
  hideError();
  s = {
    nickname: "", carts: [], profile: null,
    all: { orders: [], profiles: [] }, model: null, rows: [],
    prediction: null, predictionInfo: null, recommendation: null,
    answers: { predicted: null, recommended: null },
    cart: [], liked: [], disliked: [],
  };
  $("nickname").value = "";
  $("name-hint").hidden = true;
  show("screen-name");
  $("nickname").focus();
}

async function loadHistory() {
  show("screen-loading");
  try {
    const { carts, profile, all } = await fetchHistory(s.nickname);
    s.carts = carts;
    s.all = all;
    s.model = buildModel(all);
    if (profile) startOrder(profile);
    else startOnboard();
  } catch (err) {
    showError(err.message, loadHistory);
  }
}

// ---------- onboarding ----------

function startOnboard() {
  $("onboard-name").textContent = s.nickname;
  renderChips();
  show("screen-onboard");
}

function renderChips() {
  for (const [group, list, other] of [["liked", s.liked, s.disliked], ["disliked", s.disliked, s.liked]]) {
    const box = $("chips-" + group);
    box.replaceChildren(
      ...INGREDIENTS.map((ing) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.textContent = ing;
        b.setAttribute("aria-pressed", String(list.includes(ing)));
        // an ingredient is either liked or disliked: picked in one group, it is locked in the other
        b.disabled = other.includes(ing);
        if (b.disabled) b.title = group === "liked" ? "เลือกไว้ว่าไม่ทานแล้ว" : "เลือกไว้ว่าชอบแล้ว";
        b.onclick = () => pickChip(group, ing);
        return b;
      }),
    );
  }
  $("logout").disabled = busy;
  $("onboard-next").disabled = busy || s.liked.length < 1 || s.liked.length > 3;
}

function pickChip(group, ing) {
  if (s[group].includes(ing)) {
    s[group] = s[group].filter((x) => x !== ing);
  } else if (group === "liked" && s.liked.length >= 3) {
    $("liked-hint").hidden = false;
    return;
  } else {
    s[group] = [...s[group], ing];
  }
  $("liked-hint").hidden = true;
  renderChips();
}

async function submitProfile() {
  if (busy) return;
  busy = true;
  hideError();
  renderChips();
  const mine = s; // reset() may start a new person's session while this save is in flight
  const profile = { liked: s.liked, disliked: s.disliked };
  let saved = false;
  try {
    await saveProfile({ nickname: s.nickname, ...profile });
    saved = true;
  } catch (err) {
    if (s === mine) showError(err.message, submitProfile);
  } finally {
    busy = false;
    if (s === mine) renderChips();
  }
  // render the order screen only after busy is cleared, or its buttons start disabled
  if (saved && s === mine) startOrder(profile);
}

// ---------- order ----------

const pct = (p) => Math.round(p * 100) + "%";

function startOrder(profile) {
  s.profile = profile;
  // the person's own rows, oldest first; an old Apps Script without "all" gives carts only
  s.rows = s.all.orders.length
    ? s.all.orders.filter((r) => r.nickname === s.nickname)
    : s.carts.map((c) => ({ nickname: s.nickname, cart_items: c, recommended_menu: "", recommended_said: "", source: "real" }));
  s.predictionInfo = predictMenu(s.carts);
  s.prediction = s.predictionInfo ? s.predictionInfo.item : null;
  s.recommendation = recommendMenu({
    nickname: s.nickname, profile, rows: s.rows, dataset: s.all, model: s.model,
  });

  $("card-predict").hidden = !s.prediction;
  if (s.prediction) {
    art(s.prediction, $("predict-art"));
    $("predict-name").textContent = s.prediction.name;
    $("predict-p").textContent = `เดาว่าใช่ ${pct(s.predictionInfo.p)}`;
    $("predict-ingredients").textContent = s.prediction.ingredients.join(", ");
  }
  const r = s.recommendation;
  $("card-recommend").hidden = !r;
  if (r) {
    art(r.item, $("recommend-art"));
    $("recommend-name").textContent = r.item.name;
    $("recommend-p").textContent = `น่าจะชอบ ${pct(r.p)}`;
    $("recommend-ingredients").textContent = r.item.ingredients.join(", ");
    $("recommend-reason").textContent = r.reasons.length ? `มี ${r.reasons.join(", ")} เหมือนที่คุณชอบ` : "";
  }
  renderHow();
  renderOrder();
  show("screen-order");
}

function renderHow() {
  const m = s.model;
  const f = (x) => x.toFixed(2);
  const lines = [
    `P(ชอบ) = σ(w0 + w1·s1 + w2·s2 + w3·s3)`,
    `w0 = ${f(m.w[0])}, w1 = ${f(m.w[1])}, w2 = ${f(m.w[2])}, w3 = ${f(m.w[3])}${m.fallback ? " (ค่าเริ่มต้น)" : ""}`,
    `เรียนรู้จาก ${m.sim + m.real} คำตอบ (จำลอง ${m.sim} / จริง ${m.real})`,
  ];
  const r = s.recommendation;
  if (r) {
    lines.push(
      `${r.item.name}: s1 ความชอบส่วนตัว = ${f(r.s[0])}, s2 คนที่ชอบเหมือนกัน = ${f(r.s[1])}, s3 ความนิยม = ${f(r.s[2])} → P = ${pct(r.p)}`,
    );
  }
  if (s.predictionInfo) {
    lines.push(`เมนูประจำ (น้ำหนัก 0.8^อายุ): ${s.predictionInfo.top.map((t) => `${t.item.name} ${pct(t.p)}`).join(", ")}`);
  }
  $("how-body").replaceChildren(
    ...lines.map((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      return li;
    }),
  );
}

function answer(which, value) {
  s.answers[which] = value;
  const item = which === "predicted" ? s.prediction : s.recommendation.item;
  s.cart = answerCart(s.cart, item.name, value);
  renderOrder();
}

function renderOrder() {
  document.querySelectorAll("[data-answer]").forEach((b) => {
    b.setAttribute("aria-pressed", String(String(s.answers[b.dataset.answer]) === b.dataset.value));
    b.disabled = busy;
  });

  $("menu").replaceChildren(
    ...MENU.map((item) => {
      const inCart = s.cart.includes(item.name);
      const card = document.createElement("div");
      card.className = "card" + (inCart ? " in-cart" : "");
      const h = document.createElement("h3");
      h.textContent = item.name;
      const p = document.createElement("p");
      p.className = "ingredients";
      p.textContent = item.ingredients.join(", ");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = inCart ? "✓ ในตะกร้า (เอาออก)" : "ใส่ตะกร้า";
      if (inCart) b.className = "secondary";
      b.setAttribute("aria-pressed", String(inCart));
      b.disabled = busy;
      b.onclick = () => {
        s.cart = toggleCart(s.cart, item.name);
        renderOrder();
      };
      card.append(art(item), h, p, b);
      return card;
    }),
  );

  $("cart-count").textContent = s.cart.length;
  $("cart-empty").hidden = s.cart.length > 0;
  $("cart-list").replaceChildren(
    ...s.cart.map((name) => {
      const li = document.createElement("li");
      const span = document.createElement("span");
      span.textContent = name;
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "link";
      rm.textContent = "ลบ";
      rm.setAttribute("aria-label", "ลบ " + name);
      rm.disabled = busy;
      rm.onclick = () => {
        s.cart = toggleCart(s.cart, name);
        renderOrder();
      };
      li.append(...(byName(name) ? [art(byName(name))] : []), span, rm);
      return li;
    }),
  );

  const ready = canCheckout(s);
  const unanswered =
    (s.prediction && s.answers.predicted === null) || (s.recommendation && s.answers.recommended === null);
  $("checkout-hint").hidden = !unanswered;
  $("checkout").disabled = busy || !ready;
  $("logout").disabled = busy;
}

async function checkout() {
  if (busy || !canCheckout(s)) return;
  busy = true;
  renderOrder();
  hideError();
  const order = buildOrder(s);
  try {
    await saveOrder(order);
    $("done-list").replaceChildren(
      ...order.cart_items.map((name) => {
        const li = document.createElement("li");
        li.textContent = name;
        return li;
      }),
    );
    show("screen-done");
    doneTimer = setTimeout(reset, 3000);
  } catch (err) {
    showError(err.message, checkout);
  } finally {
    busy = false;
    renderOrder();
  }
}

// ---------- back office ----------

const DAYS = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];
let admin = null; // {byUser, launch}, loaded once per visit to the screen

function todayInput() {
  const d = new Date(Date.now() + 7 * 3600000); // Bangkok date
  return d.toISOString().slice(0, 10);
}

async function openAdmin() {
  show("screen-loading");
  try {
    const all = await fetchAll();
    const byUser = new Map();
    for (const r of all.orders) {
      if (!byUser.has(r.nickname)) byUser.set(r.nickname, []);
      byUser.get(r.nickname).push(r);
    }
    admin = { byUser, launch: launchRanking(all, buildModel(all).w) };
    if (!$("admin-date").value) $("admin-date").value = todayInput();
    renderAdmin();
    show("screen-admin");
  } catch (err) {
    showError(err.message, openAdmin);
  }
}

function cell(text, className) {
  const td = document.createElement("td");
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

function renderAdmin() {
  if (!admin) return;
  const value = $("admin-date").value || todayInput();
  const date = new Date(value + "T12:00:00+07:00");
  const { total, week } = expectedVisitors(admin.byUser, date);
  $("admin-visitors").textContent = total.toFixed(1);
  const max = Math.max(...week, 0.0001);
  const today = weekday(date);
  $("admin-week").replaceChildren(
    ...week.map((v, d) => {
      const bar = document.createElement("div");
      bar.className = "week-day" + (d === today ? " today" : "");
      bar.innerHTML = `<span class="week-n"></span><span class="week-bar"></span><span class="week-label"></span>`;
      bar.querySelector(".week-n").textContent = v.toFixed(1);
      bar.querySelector(".week-bar").style.height = `${Math.round((v / max) * 100)}%`;
      bar.querySelector(".week-label").textContent = DAYS[d];
      return bar;
    }),
  );

  // an emptied box is NaN, so prepPlan falls back to its default instead of reading 0
  const field = (id) => ($(id).value === "" ? NaN : Number($(id).value));
  const plan = prepPlan(itemDemand(admin.byUser, date, field("admin-days")), {
    k: field("admin-k"),
    perTub: field("admin-per-tub"),
    buffer: field("admin-buffer") / 100,
  });
  $("admin-plan").replaceChildren(
    ...plan.map((p) => {
      const tr = document.createElement("tr");
      if (!p.putOut) tr.className = "off";
      const pic = document.createElement("td");
      pic.append(art(p.item));
      tr.append(
        pic,
        cell(p.item.name, "name"),
        cell(`${(p.share * 100).toFixed(1)}%`, "num"),
        cell(p.expected.toFixed(1), "num"),
        cell(p.putOut ? String(p.tubs) : "–", "num"),
        cell(p.putOut ? "✅ วาง" : "ไม่ต้องวาง", "status"),
      );
      return tr;
    }),
  );
  const out = plan.filter((p) => p.putOut);
  const covered = out.reduce((s, p) => s + p.share, 0);
  $("admin-coverage").textContent =
    `รสที่วาง ${out.length} รส ครอบคลุม ${(covered * 100).toFixed(0)}% ของยอดที่คาดว่าจะขาย` +
    (covered < 1 ? ` · รสที่ไม่ได้วางอาจทำให้เสียยอดราว ${(plan.reduce((s, p) => s + (p.putOut ? 0 : p.expected), 0)).toFixed(1)} ที่` : "");

  $("admin-launch").replaceChildren(
    ...admin.launch.map((x, i) => {
      const li = document.createElement("li");
      if (i === 0) li.className = "best";
      li.append(art(x.item));
      const text = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = x.item.name + (i === 0 ? " · แนะนำเปิดตัว" : "");
      const meta = document.createElement("span");
      meta.className = "muted";
      meta.textContent = `ลูกค้าที่น่าจะชอบ ${x.fans.toFixed(1)} คน (${Math.round(x.share * 100)}% ของลูกค้า) · ${x.item.ingredients.join(", ")}`;
      text.append(name, meta);
      li.append(text);
      return li;
    }),
  );
}

// ---------- wiring ----------

$("name-form").onsubmit = (e) => {
  e.preventDefault();
  const name = normalizeName($("nickname").value);
  if (!name) {
    $("name-hint").hidden = false;
    return;
  }
  s.nickname = name;
  loadHistory();
};
$("onboard-next").onclick = submitProfile;
document.querySelectorAll("[data-answer]").forEach((b) => {
  b.onclick = () => answer(b.dataset.answer, b.dataset.value === "true");
});
$("checkout").onclick = checkout;
$("next").onclick = reset;
$("error-back").onclick = reset;
$("logout").onclick = reset;
$("admin-open").onclick = openAdmin;
$("admin-back").onclick = reset;
["admin-date", "admin-days", "admin-k", "admin-per-tub", "admin-buffer"].forEach((id) => ($(id).oninput = renderAdmin));

reset();
