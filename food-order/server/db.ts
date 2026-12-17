import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR ?? './data';
export const UPLOAD_DIR = join(DATA_DIR, 'uploads'); // menu photos (public)
export const SLIP_DIR = join(DATA_DIR, 'slips'); // payment slips (staff only)
mkdirSync(UPLOAD_DIR, { recursive: true });
mkdirSync(SLIP_DIR, { recursive: true });

export const db = new DatabaseSync(process.env.DB_FILE ?? join(DATA_DIR, 'shop.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const ORDER_COLUMNS = `
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL,              -- short number shown to people, e.g. A012
  token TEXT NOT NULL,               -- secret in the customer's order link
  method TEXT NOT NULL DEFAULT 'delivery', -- delivery (to their room) | pickup (they collect it)
  building TEXT NOT NULL DEFAULT '',
  floor TEXT NOT NULL DEFAULT '',
  room TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  -- pending_payment | paid | cooking | ready | served | cancelled
  -- ready = out for delivery / ready to pick up; served = delivered / picked up
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL,            -- satang
  slip TEXT,                         -- file name in slips/
  slip_ref TEXT,                     -- bank transaction ref from a checked slip; one slip pays one order
  slip_check TEXT,                   -- JSON result of the automatic slip check (see slipcheck.ts)
  pay TEXT NOT NULL DEFAULT 'promptpay', -- promptpay | cash (paid on delivery / pickup)
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  cooking_at INTEGER,
  ready_at INTEGER,
  served_at INTEGER,
  cancelled_at INTEGER`;

const ORDER_ITEM_COLUMNS = `
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL`;

// Older databases kept a table number on each order: rebuild those orders without it.
// The new table is built beside the old one and renamed into place, so order_items keeps pointing at "orders".
const oldOrders = db.prepare("SELECT name FROM pragma_table_info('orders')").all() as { name: string }[];
if (oldOrders.some((c) => c.name === 'table_id')) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(`
    BEGIN;
    CREATE TABLE orders_new (${ORDER_COLUMNS});
    INSERT INTO orders_new (id, number, token, method, room, status, note, total, slip,
                            created_at, paid_at, cooking_at, ready_at, served_at, cancelled_at)
      SELECT o.id, o.number, o.token, 'pickup', 'โต๊ะ ' || COALESCE(t.label, '?'), o.status, o.note, o.total, o.slip,
             o.created_at, o.paid_at, o.cooking_at, o.ready_at, o.served_at, o.cancelled_at
      FROM orders o LEFT JOIN tables t ON t.id = o.table_id;
    DROP TABLE orders;
    ALTER TABLE orders_new RENAME TO orders;
    DROP TABLE IF EXISTS tables;
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON');
}

// A first version of the upgrade above left order_items pointing at a table called orders_old. Point it back.
const items = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'order_items'").get() as { sql: string } | undefined;
if (items?.sql.includes('orders_old')) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(`
    BEGIN;
    CREATE TABLE order_items_new (${ORDER_ITEM_COLUMNS});
    INSERT INTO order_items_new SELECT id, order_id, menu_item_id, name, price, qty FROM order_items;
    DROP TABLE order_items;
    ALTER TABLE order_items_new RENAME TO order_items;
    COMMIT;
  `);
  db.exec('PRAGMA foreign_keys = ON');
}

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS menu_items (
  id INTEGER PRIMARY KEY,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,            -- satang
  image TEXT,                        -- file name in uploads/
  available INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (${ORDER_COLUMNS});
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS order_items (${ORDER_ITEM_COLUMNS});
`);

// Payment choice, added after the first release.
const orderCols = (db.prepare('PRAGMA table_info(orders)').all() as { name: string }[]).map((r) => r.name);
if (!orderCols.includes('pay')) db.exec("ALTER TABLE orders ADD COLUMN pay TEXT NOT NULL DEFAULT 'promptpay'");
if (!orderCols.includes('slip_ref')) db.exec('ALTER TABLE orders ADD COLUMN slip_ref TEXT');
if (!orderCols.includes('slip_check')) db.exec('ALTER TABLE orders ADD COLUMN slip_check TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS orders_slip_ref ON orders(slip_ref) WHERE slip_ref IS NOT NULL');

// Chat between the shop and the customer about one order (e.g. the slip shows the wrong amount).
db.exec(`
CREATE TABLE IF NOT EXISTS order_messages (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('shop', 'customer')),
  text TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_messages_order ON order_messages(order_id);
`);

export function getSetting(key: string): string | undefined {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function newCode(bytes = 6): string {
  return randomBytes(bytes).toString('base64url');
}

/** Buildings customers pick from. An empty list means they just type their room. */
export function buildings(): string[] {
  try {
    const list = JSON.parse(getSetting('buildings') ?? '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

// Secret for signing the staff login cookie: generated once and kept in the database.
if (!getSetting('session_secret')) setSetting('session_secret', randomBytes(32).toString('hex'));
if (!getSetting('shop_name')) setSetting('shop_name', process.env.SHOP_NAME ?? 'Pang Fruitzy');
if (!getSetting('promptpay_id')) setSetting('promptpay_id', process.env.PROMPTPAY_ID ?? '');
// The secret part of the shop link: only people who have the link can see the menu and order.
if (!getSetting('shop_code')) setSetting('shop_code', newCode(9));
if (getSetting('buildings') === undefined) setSetting('buildings', '[]');
// Where customers collect pickup orders, e.g. "ล็อบบี้ตึก A".
if (getSetting('pickup_place') === undefined) setSetting('pickup_place', '');

// First run: the Pang Fruitzy menu with pictures, so the shop works right away.
// Edit, hide or delete any of it on the admin page.
const hasCategories = db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number };
if (hasCategories.n === 0) {
  const seedDir = fileURLToPath(new URL('./seed-images/', import.meta.url));
  const addCat = db.prepare('INSERT INTO categories (name, sort) VALUES (?, ?)');
  const addItem = db.prepare('INSERT INTO menu_items (category_id, name, description, price, image, sort) VALUES (?, ?, ?, ?, ?, ?)');
  const picture = (name: string) => {
    const src = join(seedDir, `${name}.png`);
    if (!existsSync(src)) return null;
    const file = `menu-${name}.png`;
    copyFileSync(src, join(UPLOAD_DIR, file));
    return file;
  };
  const menu: [string, [string, string, number, string][]][] = [
    ['ปังเย็นผลไม้', [
      ['ปังเย็นสตรอว์เบอร์รีชีสครีม', 'สตรอว์เบอร์รีสด ซอสสตรอว์เบอร์รี ชีสครีม', 129, 'strawberry-cheese'],
      ['ปังเย็นมะม่วงนมสด', 'มะม่วงน้ำดอกไม้ นมสด ซอสมะม่วง', 119, 'mango-milk'],
      ['ปังเย็นมิกซ์เบอร์รี', 'สตรอว์เบอร์รี บลูเบอร์รี ราสป์เบอร์รี ซอสเบอร์รี', 139, 'mixed-berry'],
      ['ปังเย็นกล้วยช็อกโกแลต', 'กล้วยหอม ช็อกโกแลตชิป ซอสช็อกโกแลต', 109, 'banana-choco'],
      ['ปังเย็นเมล่อน', 'เมล่อนญี่ปุ่นตักลูก ซอสเมล่อน', 149, 'melon'],
      ['ปังเย็นกีวีสตรอว์เบอร์รี', 'กีวีสด สตรอว์เบอร์รี ซอสแอปเปิลเขียว', 129, 'kiwi'],
    ]],
    ['ปังเย็นคลาสสิก', [
      ['ปังเย็นชาไทย', 'น้ำแข็งไสชาไทย ราดนมข้น วิปครีม', 99, 'thai-tea'],
      ['ปังเย็นโกโก้', 'น้ำแข็งไสโกโก้เข้มข้น ช็อกโกแลตชิป', 99, 'cocoa'],
      ['ปังเย็นนมสดฮอกไกโด', 'น้ำแข็งไสนมสด ราดคาราเมลนม', 89, 'hokkaido-milk'],
    ]],
    ['ท็อปปิ้งเพิ่ม', [
      ['ไอศกรีมวานิลลา 1 สกู๊ป', '', 25, 'topping-vanilla'],
      ['ชีสครีม', '', 20, 'topping-cheese'],
      ['วิปครีม', '', 15, 'topping-whip'],
    ]],
    ['เครื่องดื่ม', [
      ['ชาไทยเย็น', 'หวานน้อยบอกได้', 55, 'drink-thai-tea'],
      ['สตรอว์เบอร์รีโซดา', '', 49, 'drink-strawberry-soda'],
      ['น้ำเปล่า', '', 10, 'drink-water'],
    ]],
  ];
  menu.forEach(([cat, items], c) => {
    const catId = Number(addCat.run(cat, c + 1).lastInsertRowid);
    items.forEach(([name, desc, baht, pic], i) => addItem.run(catId, name, desc, baht * 100, picture(pic), i + 1));
  });
}
