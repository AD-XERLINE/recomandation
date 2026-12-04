// Deterministic synthetic users for training the recommender (rows are tagged source = "sim").
import { MENU, NEW_MENU } from "../menu.js";
import { predictMenu, allIngredients } from "../recommend.js";

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hidden tastes: affinity in [-1, 1]; ingredients not listed are 0.
const PERSONAS = {
  chocolate: {
    "ช็อกโกแลต": 1, "บราวนี่": 0.9, "ซอสช็อกโกแลต": 0.9, "คุกกี้ช็อกโกแลต": 0.8, "ช็อกโกแลตชิป": 0.8,
    "โกโก้": 0.8, "มาร์ชเมลโลว์": 0.4, "อัลมอนด์": 0.3, "นม": 0.2,
    "เลมอน": -0.6, "ส้มยูซุ": -0.5, "เสาวรส": -0.4, "ใบโหระพา": -0.5,
  },
  fruit: {
    "สตรอว์เบอร์รี": 1, "บลูเบอร์รี": 0.9, "เสาวรส": 0.8, "มะม่วง": 0.7, "เลมอน": 0.7, "ส้มยูซุ": 0.7,
    "โยเกิร์ต": 0.6, "ครีมชีส": 0.3, "ใบโหระพา": 0.2,
    "ช็อกโกแลต": -0.3, "กาแฟ": -0.5, "ทุเรียน": -0.7, "เนยถั่ว": -0.4,
  },
  tea: {
    "ชาไทย": 1, "ชาเขียว": 1, "โฮจิฉะ": 0.8, "ไข่มุก": 0.7, "เอิร์ลเกรย์": 0.7, "นม": 0.5,
    "ถั่วแดง": 0.5, "งาดำ": 0.4, "ลาเวนเดอร์": 0.3,
    "ทุเรียน": -0.5, "เสาวรส": -0.3, "ชีส": -0.4,
  },
  thai: {
    "กะทิ": 1, "มะม่วง": 0.9, "ข้าวเหนียว": 0.9, "ใบเตย": 0.8, "เผือก": 0.7, "ถั่วทอง": 0.7,
    "ทุเรียน": 0.6, "ถั่วแดง": 0.4,
    "มินต์": -0.6, "ลาเวนเดอร์": -0.6, "กาแฟ": -0.4, "ชีส": -0.4,
  },
  nutty: {
    "คาราเมล": 1, "อัลมอนด์": 0.9, "เนยถั่ว": 0.9, "แมคคาเดเมีย": 0.9, "พิสตาชิโอ": 0.8,
    "เกลือทะเล": 0.7, "งาดำ": 0.4, "ช็อกโกแลต": 0.3,
    "เลมอน": -0.5, "ส้มยูซุ": -0.5, "ลาเวนเดอร์": -0.4,
  },
  creamy: {
    "วานิลลา": 1, "นม": 0.9, "น้ำผึ้ง": 0.8, "บิสกิต": 0.7, "ครีมชีส": 0.7, "มาสคาร์โปเน": 0.7,
    "ชีส": 0.5, "พิสตาชิโอ": 0.4, "ขิง": 0.2,
    "ทุเรียน": -0.6, "มินต์": -0.4, "ใบโหระพา": -0.5,
  },
};

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const clamp = (x) => Math.max(-1, Math.min(1, x));

export function simulate(seed = 42) {
  const rand = mulberry32(seed);
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const vocab = allIngredients([...MENU, ...NEW_MENU]);
  const names = Object.keys(PERSONAS);
  const profiles = [];
  const orders = [];
  const stats = Object.fromEntries(names.map((n) => [n, { shown: 0, liked: 0 }]));

  for (let u = 0; u < 60; u++) {
    const nickname = `sim_${String(u + 1).padStart(2, "0")}`;
    const persona = names[u % names.length];
    const aff = {};
    for (const ing of vocab) aff[ing] = clamp((PERSONAS[persona][ing] || 0) + (rand() * 0.4 - 0.2));
    const itemAff = (item) => item.ingredients.reduce((t, i) => t + aff[i], 0) / item.ingredients.length;

    const ranked = [...vocab].sort((a, b) => aff[b] - aff[a]);
    const liked = ranked.slice(0, int(2, 3));
    const disliked = rand() < 0.3 ? [ranked[ranked.length - 1]] : [];
    profiles.push({ type: "profile", nickname, liked, disliked, source: "sim" });

    const carts = [];
    const seen = new Set();
    const visits = int(4, 10);
    for (let v = 0; v < visits; v++) {
      const predicted = predictMenu(carts);
      const pred = predicted ? predicted.item.name : "";

      // a random eligible new item, not the model's pick, so the training data is unbiased
      const eligible = NEW_MENU.filter((n) => !seen.has(n.name) && !n.ingredients.some((i) => disliked.includes(i)));
      const rec = eligible.length ? eligible[Math.floor(rand() * eligible.length)] : null;
      const said = rec ? rand() < sigmoid(4 * itemAff(rec)) : "";
      if (rec) {
        stats[persona].shown++;
        if (said) stats[persona].liked++;
      }

      // 1-3 regular items, softmax(3 * affinity), without replacement
      const cart = [];
      let pool = [...MENU];
      for (let k = int(1, 3); k > 0; k--) {
        const w = pool.map((it) => Math.exp(3 * itemAff(it)));
        let r = rand() * w.reduce((a, b) => a + b, 0);
        let i = 0;
        while (i < pool.length - 1 && (r -= w[i]) > 0) i++;
        cart.push(pool[i].name);
        pool = pool.filter((_, j) => j !== i);
      }
      if (rec && rand() < (said ? 0.85 : 0.05)) cart.push(rec.name);

      const predInCart = pred ? cart.includes(pred) : "";
      orders.push({
        type: "order",
        nickname,
        predicted_menu: pred,
        predicted_said: pred ? (rand() < 0.1 ? !predInCart : predInCart) : "",
        predicted_in_cart: predInCart,
        recommended_menu: rec ? rec.name : "",
        recommended_said: said,
        recommended_in_cart: rec ? cart.includes(rec.name) : "",
        cart_items: cart,
        source: "sim",
      });
      carts.push(cart);
      if (rec) seen.add(rec.name);
      for (const n of cart) seen.add(n);
    }
  }
  return { profiles, orders, stats };
}
