import { MENU } from "./menu.js";
import { normalizeName, guessMenu } from "./recommend.js";
import { fetchHistory, saveOrder } from "./api.js";

const $ = (id) => document.getElementById(id);
const SCREENS = ["screen-name", "screen-loading", "screen-guess", "screen-menu", "screen-done"];

let nickname = "";
let guess = null;
let saving = false;
let doneTimer = null;

function show(id) {
  SCREENS.forEach((s) => ($(s).hidden = s !== id));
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

function setOrderButtons(disabled) {
  document.querySelectorAll("[data-order]").forEach((b) => (b.disabled = disabled));
}

function reset() {
  clearTimeout(doneTimer);
  hideError();
  nickname = "";
  guess = null;
  $("nickname").value = "";
  $("name-hint").hidden = true;
  show("screen-name");
  $("nickname").focus();
}

async function loadHistory() {
  show("screen-loading");
  try {
    const orders = await fetchHistory(nickname);
    guess = guessMenu(orders, MENU);
    if (guess) {
      $("guess-name").textContent = guess.name;
      $("guess-ingredients").textContent = guess.ingredients.join(", ");
      show("screen-guess");
    } else {
      show("screen-menu");
    }
  } catch (err) {
    showError(err.message, loadHistory);
  }
}

async function placeOrder(orderedName, guessCorrect) {
  if (saving) return;
  saving = true;
  setOrderButtons(true);
  hideError();
  const order = {
    nickname,
    guessed_menu: guess ? guess.name : "",
    guess_correct: guess ? guessCorrect : "",
    ordered_menu: orderedName,
  };
  try {
    await saveOrder(order);
    $("done-name").textContent = orderedName;
    show("screen-done");
    doneTimer = setTimeout(reset, 3000);
  } catch (err) {
    showError(err.message, () => placeOrder(orderedName, guessCorrect));
  } finally {
    saving = false;
    setOrderButtons(false);
  }
}

function renderMenu() {
  for (const item of MENU) {
    const card = document.createElement("div");
    card.className = "card";
    const h = document.createElement("h3");
    h.textContent = item.name;
    const p = document.createElement("p");
    p.className = "ingredients";
    p.textContent = item.ingredients.join(", ");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "สั่ง";
    b.dataset.order = "";
    b.onclick = () => placeOrder(item.name, false);
    card.append(h, p, b);
    $("menu").append(card);
  }
}

$("name-form").onsubmit = (e) => {
  e.preventDefault();
  const name = normalizeName($("nickname").value);
  if (!name) {
    $("name-hint").hidden = false;
    return;
  }
  nickname = name;
  loadHistory();
};
$("guess-yes").onclick = () => placeOrder(guess.name, true);
$("guess-no").onclick = () => show("screen-menu");
$("next").onclick = reset;
$("error-back").onclick = reset;

renderMenu();
reset();
