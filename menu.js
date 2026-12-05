// Edit these lists to change the menu. Each item: a unique name and 2-4 ingredients.
// Names must not contain ", " (carts are stored joined with ", ").

// Regular menu: shown in the full menu list. Keep the first 10 unchanged (order history uses them).
export const MENU = [
  { name: "Choco Banana", ingredients: ["ช็อกโกแลต", "กล้วย", "อัลมอนด์"] },
  { name: "Double Chocolate", ingredients: ["ช็อกโกแลต", "บราวนี่", "ซอสช็อกโกแลต"] },
  { name: "Strawberry Cheesecake", ingredients: ["สตรอว์เบอร์รี", "ครีมชีส", "บิสกิต"] },
  { name: "Mixed Berry Yogurt", ingredients: ["สตรอว์เบอร์รี", "บลูเบอร์รี", "โยเกิร์ต"] },
  { name: "Matcha Red Bean", ingredients: ["ชาเขียว", "ถั่วแดง", "นม"] },
  { name: "Thai Tea", ingredients: ["ชาไทย", "นม", "ไข่มุก"] },
  { name: "Coconut Mango", ingredients: ["กะทิ", "มะม่วง", "ข้าวเหนียว"] },
  { name: "Cookies & Cream", ingredients: ["วานิลลา", "คุกกี้ช็อกโกแลต", "นม"] },
  { name: "Salted Caramel Almond", ingredients: ["คาราเมล", "เกลือทะเล", "อัลมอนด์"] },
  { name: "Vanilla Honey", ingredients: ["วานิลลา", "น้ำผึ้ง", "บิสกิต"] },
  { name: "Mint Chocolate Chip", ingredients: ["มินต์", "ช็อกโกแลตชิป", "นม"] },
  { name: "Rocky Road", ingredients: ["ช็อกโกแลต", "มาร์ชเมลโลว์", "อัลมอนด์"] },
  { name: "Mango Passion Sorbet", ingredients: ["มะม่วง", "เสาวรส"] },
  { name: "Lemon Yuzu Sorbet", ingredients: ["เลมอน", "ส้มยูซุ"] },
  { name: "Hojicha Milk", ingredients: ["โฮจิฉะ", "นม", "น้ำผึ้ง"] },
  { name: "Earl Grey Lavender", ingredients: ["เอิร์ลเกรย์", "ลาเวนเดอร์", "นม"] },
  { name: "Pandan Coconut", ingredients: ["ใบเตย", "กะทิ", "ข้าวเหนียว"] },
  { name: "Peanut Butter Caramel", ingredients: ["เนยถั่ว", "คาราเมล", "เกลือทะเล"] },
  { name: "Pistachio Cream", ingredients: ["พิสตาชิโอ", "นม", "วานิลลา"] },
  { name: "Tiramisu", ingredients: ["กาแฟ", "มาสคาร์โปเน", "โกโก้"] },
];

// New-item menu: never listed; only offered by the recommendation card (once per person).
export const NEW_MENU = [
  { name: "Dark Choco Sea Salt", ingredients: ["ช็อกโกแลต", "เกลือทะเล", "โกโก้"] },
  { name: "Choco Durian", ingredients: ["ช็อกโกแลต", "ทุเรียน", "นม"] },
  { name: "Passion Berry Swirl", ingredients: ["เสาวรส", "บลูเบอร์รี", "โยเกิร์ต"] },
  { name: "Strawberry Basil", ingredients: ["สตรอว์เบอร์รี", "ใบโหระพา", "เลมอน"] },
  { name: "Matcha Black Sesame", ingredients: ["ชาเขียว", "งาดำ", "นม"] },
  { name: "Thai Tea Boba Crunch", ingredients: ["ชาไทย", "ไข่มุก", "คาราเมล"] },
  { name: "Taro Coconut", ingredients: ["เผือก", "กะทิ", "ข้าวเหนียว"] },
  { name: "Mango Sticky Rice Swirl", ingredients: ["มะม่วง", "ข้าวเหนียว", "กะทิ", "ถั่วทอง"] },
  { name: "Honey Ginger Cheese", ingredients: ["น้ำผึ้ง", "ขิง", "ชีส"] },
  { name: "Caramel Macadamia", ingredients: ["คาราเมล", "แมคคาเดเมีย", "วานิลลา"] },
];

// Photos live in img/ named exactly like the menu item, e.g. img/Thai Tea.jpg.
// NEW_MENU has no photos yet, so those items show the drawn cup instead.
for (const item of MENU) item.img = "img/" + encodeURIComponent(item.name) + ".jpg";

export const ALL_ITEMS = [...MENU, ...NEW_MENU];
