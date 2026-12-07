import { API_URL } from "./config.js";

async function call(url, options) {
  if (!API_URL) throw new Error("ยังไม่ได้ตั้งค่า API_URL ใน config.js");
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error("เชื่อมต่อ Google Sheets ไม่ได้ ตรวจสอบอินเทอร์เน็ต");
  }
  if (!res.ok) throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (${res.status})`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || "บันทึกข้อมูลไม่สำเร็จ");
  return data;
}

function post(body) {
  // text/plain avoids a CORS preflight, which Apps Script cannot answer
  return call(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
  });
}

export async function fetchHistory(nickname) {
  const data = await call(API_URL + "?name=" + encodeURIComponent(nickname));
  // an older Apps Script has no "all": the model then falls back to default weights
  const all = data.all || { orders: [], profiles: [] };
  return { carts: data.carts || [], profile: data.profile || null, all };
}

// Back office: everyone's rows. Needs Apps Script v4 (it returns timestamps and answers ?all=1).
export async function fetchAll() {
  const old = "ต้อง deploy Apps Script เวอร์ชัน 4 ก่อนใช้หน้าหลังบ้าน";
  let data;
  try {
    data = await call(API_URL + "?all=1");
  } catch (err) {
    throw new Error(err.message === "missing name" ? old : err.message);
  }
  if (!(data.version >= 4) || !data.all) throw new Error(old);
  return data.all;
}

export async function saveProfile({ nickname, liked, disliked }) {
  await post({ type: "profile", nickname, liked, disliked, source: "real" });
}

export async function saveOrder(order) {
  await post({ ...order, source: "real" });
}
