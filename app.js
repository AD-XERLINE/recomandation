import { MENU } from "./menu.js";
import { normalizeName, allIngredients, predictMenu, recommendMenu } from "./recommend.js";
import { toggleCart, canCheckout, buildOrder } from "./order.js";
import { fetchHistory, saveProfile, saveOrder } from "./api.js";

const $ = (id) => document.getElementById(id);
const SCREENS = ["screen-name", "screen-loading", "screen-onboard", "screen-order", "screen-done"];
const INGREDIENTS = allIngredients(MENU);

let s; // session state, rebuilt by reset()
let busy = false;
let doneTimer = null;

function show(id) {
  SCREENS.forEach((x) => ($(x).hidden = x !== id));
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
    prediction: null, recommendation: null,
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
    const { carts, profile } = await fetchHistory(s.nickname);
    s.carts = carts;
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
  for (const [group, list] of [["liked", s.liked], ["disliked", s.disliked]]) {
    const box = $("chips-" + group);
    box.replaceChildren(
      ...INGREDIENTS.map((ing) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.textContent = ing;
        b.setAttribute("aria-pressed", String(list.includes(ing)));
        b.onclick = () => pickChip(group, ing);
        return b;
      }),
    );
  }
  $("onboard-next").disabled = busy || s.liked.length < 1 || s.liked.length > 3;
}

function pickChip(group, ing) {
  const other = group === "liked" ? "disliked" : "liked";
  if (s[group].includes(ing)) {
    s[group] = s[group].filter((x) => x !== ing);
  } else if (group === "liked" && s.liked.length >= 3) {
    $("liked-hint").hidden = false;
    return;
  } else {
    s[group] = [...s[group], ing];
    s[other] = s[other].filter((x) => x !== ing);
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

function startOrder(profile) {
  s.profile = profile;
  s.prediction = predictMenu(s.carts, MENU);
  s.recommendation = recommendMenu(s.carts, profile, MENU);

  $("card-predict").hidden = !s.prediction;
  if (s.prediction) {
    $("predict-name").textContent = s.prediction.name;
    $("predict-ingredients").textContent = s.prediction.ingredients.join(", ");
  }
  $("card-recommend").hidden = !s.recommendation;
  if (s.recommendation) {
    $("recommend-name").textContent = s.recommendation.item.name;
    $("recommend-ingredients").textContent = s.recommendation.item.ingredients.join(", ");
    $("recommend-reason").textContent = `มี ${s.recommendation.reasons.join(", ")} เหมือนที่คุณชอบ`;
  }
  renderOrder();
  show("screen-order");
}

function answer(which, value) {
  s.answers[which] = value;
  const item = which === "predicted" ? s.prediction : s.recommendation.item;
  if (value && !s.cart.includes(item.name)) s.cart = [...s.cart, item.name];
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
      card.append(h, p, b);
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
      li.append(span, rm);
      return li;
    }),
  );

  const ready = canCheckout(s);
  const unanswered =
    (s.prediction && s.answers.predicted === null) || (s.recommendation && s.answers.recommended === null);
  $("checkout-hint").hidden = !unanswered;
  $("checkout").disabled = busy || !ready;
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

reset();
