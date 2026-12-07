export function toggleCart(cart, name) {
  return cart.includes(name) ? cart.filter((n) => n !== name) : [...cart, name];
}

// A card's answer decides whether its item is in the cart: yes adds it, no takes it out.
export function answerCart(cart, name, yes) {
  if (!yes) return cart.filter((n) => n !== name);
  return cart.includes(name) ? cart : [...cart, name];
}

// Checkout needs a non-empty cart and an answer on every card that is shown.
export function canCheckout({ cart, prediction, recommendation, answers }) {
  if (cart.length === 0) return false;
  if (prediction && answers.predicted === null) return false;
  if (recommendation && answers.recommended === null) return false;
  return true;
}

// "said" is the button the user pressed; "in_cart" is what they actually ordered.
export function buildOrder({ nickname, cart, prediction, recommendation, answers }) {
  const p = prediction ? prediction.name : null;
  const r = recommendation ? recommendation.item.name : null;
  return {
    type: "order",
    nickname,
    predicted_menu: p || "",
    predicted_said: p ? answers.predicted : "",
    predicted_in_cart: p ? cart.includes(p) : "",
    recommended_menu: r || "",
    recommended_said: r ? answers.recommended : "",
    recommended_in_cart: r ? cart.includes(r) : "",
    cart_items: cart,
  };
}
