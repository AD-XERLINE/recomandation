// Hybrid recommender math. Pure functions only; README "วิธีคิด" documents every formula.
//
// Row     = {nickname, recommended_menu, recommended_said: true|false|"", cart_items: string[], source}
// Dataset = {orders: Row[], profiles: {nickname, liked, disliked, source}[]}   (sheet order)

export const FALLBACK_W = [-1, 3, 1, 1];
const LEARNING_RATE = 0.5;
const ITERATIONS = 500;
const L2 = 0.01;
const MIN_EXAMPLES = 20;

export function vocabulary(items) {
  return [...new Set(items.flatMap((item) => item.ingredients))];
}

export function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

function itemVector(item, vocab) {
  return vocab.map((ing) => (item.ingredients.includes(ing) ? 1 : 0));
}

// u: +1 liked ingredient, +1 per ingredient of each ordered item, ±1 per ingredient of an answered recommendation.
export function tasteVector(profile, rows, byName, vocab) {
  const u = new Map(vocab.map((ing) => [ing, 0]));
  const add = (ing, d) => u.has(ing) && u.set(ing, u.get(ing) + d);
  for (const ing of profile ? profile.liked : []) add(ing, 1);
  for (const r of rows) {
    for (const name of r.cart_items) {
      const item = byName.get(name);
      if (item) item.ingredients.forEach((ing) => add(ing, 1));
    }
    const rec = byName.get(r.recommended_menu);
    if (rec && typeof r.recommended_said === "boolean") {
      rec.ingredients.forEach((ing) => add(ing, r.recommended_said ? 1 : -1));
    }
  }
  return vocab.map((ing) => u.get(ing));
}

export function likedSet(rows) {
  const liked = new Set();
  for (const r of rows) {
    r.cart_items.forEach((n) => liked.add(n));
    if (r.recommended_menu && r.recommended_said === true) liked.add(r.recommended_menu);
  }
  return liked;
}

// L_i: other users whose liked set contains item i.
function likersByItem(nickname, orders) {
  const byUser = new Map();
  for (const r of orders) {
    if (r.nickname === nickname) continue;
    if (!byUser.has(r.nickname)) byUser.set(r.nickname, []);
    byUser.get(r.nickname).push(r);
  }
  const likers = new Map();
  for (const [user, rows] of byUser) {
    for (const item of likedSet(rows)) {
      if (!likers.has(item)) likers.set(item, new Set());
      likers.get(item).add(user);
    }
  }
  return likers;
}

// s2: mean over the person's liked items i of sim(i, candidate) = |L_i ∩ L_c| / sqrt(|L_i|·|L_c|).
export function collabScore(nickname, liked, candidate, orders) {
  if (liked.size === 0) return { score: 0, from: null };
  const likers = likersByItem(nickname, orders);
  const lc = likers.get(candidate) || new Set();
  let sum = 0;
  let best = -1;
  let from = null;
  for (const i of liked) {
    const li = likers.get(i) || new Set();
    let both = 0;
    for (const u of li) if (lc.has(u)) both++;
    const sim = li.size && lc.size ? both / Math.sqrt(li.size * lc.size) : 0;
    sum += sim;
    if (sim > best) {
      best = sim;
      from = i;
    }
  }
  const score = sum / liked.size;
  return score > 0 ? { score, from } : { score: 0, from: null };
}

// s3: (likes + 1) / (shown + 2) over other users' rows where the item was recommended.
export function popularity(nickname, candidate, orders) {
  let likes = 0;
  let shown = 0;
  for (const r of orders) {
    if (r.nickname === nickname || r.recommended_menu !== candidate) continue;
    if (typeof r.recommended_said !== "boolean") continue;
    shown++;
    if (r.recommended_said) likes++;
  }
  return (likes + 1) / (shown + 2);
}

export function features(nickname, profile, rows, candidate, dataset, byName, vocab) {
  const s1 = cosine(tasteVector(profile, rows, byName, vocab), itemVector(candidate, vocab));
  const s2 = collabScore(nickname, likedSet(rows), candidate.name, dataset.orders).score;
  const s3 = popularity(nickname, candidate.name, dataset.orders);
  return [s1, s2, s3];
}

export function lastProfiles(profiles) {
  const last = new Map();
  for (const p of profiles) last.set(p.nickname, p);
  return last;
}

// One example per answered recommendation; s1/s2 see only that user's EARLIER rows (no leakage).
export function trainingSet(dataset, byName, vocab) {
  const profiles = lastProfiles(dataset.profiles);
  const earlier = new Map();
  const x = [];
  const y = [];
  let sim = 0;
  let real = 0;
  for (const r of dataset.orders) {
    const before = earlier.get(r.nickname) || [];
    const candidate = byName.get(r.recommended_menu);
    if (candidate && typeof r.recommended_said === "boolean") {
      x.push(features(r.nickname, profiles.get(r.nickname) || null, before, candidate, dataset, byName, vocab));
      y.push(r.recommended_said ? 1 : 0);
      if (r.source === "sim") sim++;
      else real++;
    }
    earlier.set(r.nickname, [...before, r]);
  }
  return { x, y, sim, real };
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export function probability(w, s) {
  return sigmoid(w[0] + w[1] * s[0] + w[2] * s[1] + w[3] * s[2]);
}

// Batch gradient descent on log-loss with L2 (bias not penalised), from zero weights.
export function trainLR(x, y) {
  if (x.length < MIN_EXAMPLES || new Set(y).size < 2) return { w: [...FALLBACK_W], fallback: true };
  const w = [0, 0, 0, 0];
  const n = x.length;
  for (let it = 0; it < ITERATIONS; it++) {
    const grad = [0, 0, 0, 0];
    for (let k = 0; k < n; k++) {
      const err = probability(w, x[k]) - y[k];
      grad[0] += err;
      for (let j = 0; j < 3; j++) grad[j + 1] += err * x[k][j];
    }
    for (let j = 0; j < 4; j++) {
      w[j] -= LEARNING_RATE * (grad[j] / n + (j === 0 ? 0 : L2 * w[j]));
    }
  }
  return { w, fallback: false };
}
