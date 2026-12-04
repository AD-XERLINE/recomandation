// Load the synthetic users into the Google Sheet through the web app URL.
// Usage: node scripts/seed.mjs [--dry-run] [--from-user K]
import { API_URL } from "../config.js";
import { simulate } from "./simulate.js";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const fromIdx = args.indexOf("--from-user");
const fromUser = fromIdx >= 0 ? Number(args[fromIdx + 1]) : null;
if (fromIdx >= 0 && !(Number.isInteger(fromUser) && fromUser >= 1 && fromUser <= 60)) {
  console.error("--from-user needs a user number from 1 to 60");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const state = await getJson(API_URL + "?name=sim_01");
if (state.version !== 3) {
  console.error("deploy Code.gs v3 first (Manage deployments > edit > New version)");
  process.exit(1);
}
const isSim = (x) => x.nickname.startsWith("sim_");
if (fromUser === null && (state.all.orders.some(isSim) || state.all.profiles.some(isSim))) {
  console.error("sim_ rows already exist in the Sheet: delete them first, or resume with --from-user K");
  process.exit(1);
}

const { profiles, orders, stats } = simulate(42);
console.log(`${profiles.length} profiles, ${orders.length} orders`);
for (const [persona, s] of Object.entries(stats)) {
  console.log(`  ${persona}: liked ${s.liked}/${s.shown} = ${Math.round((100 * s.liked) / s.shown)}%`);
}
if (dryRun) process.exit(0);

async function post(body) {
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await getJson(API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(body),
      });
      if (!data.ok) throw new Error(data.error || "not ok");
      return;
    } catch (err) {
      if (attempt > 3) throw err;
      await sleep(2000);
    }
  }
}

// One user at a time (profile, then that user's orders in visit order), so a resume is exact.
const start = fromUser || 1;
for (let k = start; k <= profiles.length; k++) {
  const p = profiles[k - 1];
  const mine = orders.filter((o) => o.nickname === p.nickname);
  // on resume, user K may be half-sent: skip what the Sheet already has
  const hasProfile = k === fromUser && state.all.profiles.some((x) => x.nickname === p.nickname);
  const sentOrders = k === fromUser ? state.all.orders.filter((x) => x.nickname === p.nickname).length : 0;
  try {
    if (!hasProfile) await post(p);
    for (const o of mine.slice(sentOrders)) await post(o);
  } catch (err) {
    console.error(`\n${err.message}\nstopped at user ${k}; resume with --from-user ${k}`);
    process.exit(1);
  }
  process.stdout.write(`\ruser ${k}/${profiles.length}`);
}
console.log("\ndone");
