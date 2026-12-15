import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR ?? './data';
export const UPLOAD_DIR = join(DATA_DIR, 'uploads'); // menu photos (public)
export const SLIP_DIR = join(DATA_DIR, 'slips'); // payment slips (staff only)
mkdirSync(UPLOAD_DIR, { recursive: true });
mkdirSync(SLIP_DIR, { recursive: true });

export const db = new DatabaseSync(process.env.DB_FILE ?? join(DATA_DIR, 'shop.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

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
CREATE TABLE IF NOT EXISTS tables (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,         -- random code printed in the table's QR
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL,              -- short number shown to people, e.g. A012
  token TEXT NOT NULL,               -- secret in the customer's order link
  table_id INTEGER NOT NULL REFERENCES tables(id),
  status TEXT NOT NULL,              -- pending_payment | paid | cooking | ready | served | cancelled
  note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL,            -- satang
  slip TEXT,                         -- file name in slips/
  created_at INTEGER NOT NULL,
  paid_at INTEGER,
  cooking_at INTEGER,
  ready_at INTEGER,
  served_at INTEGER,
  cancelled_at INTEGER
);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL
);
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

// Secret for signing the staff login cookie: generated once and kept in the database.
if (!getSetting('session_secret')) setSetting('session_secret', randomBytes(32).toString('hex'));
if (!getSetting('shop_name')) setSetting('shop_name', process.env.SHOP_NAME ?? 'ร้านของฉัน');
if (!getSetting('promptpay_id')) setSetting('promptpay_id', process.env.PROMPTPAY_ID ?? '');

// First run: a few sample categories, dishes and tables so the app works right away.
const hasCategories = db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number };
if (hasCategories.n === 0) {
  const addCat = db.prepare('INSERT INTO categories (name, sort) VALUES (?, ?)');
  const addItem = db.prepare('INSERT INTO menu_items (category_id, name, description, price, sort) VALUES (?, ?, ?, ?, ?)');
  const single = Number(addCat.run('จานเดียว', 1).lastInsertRowid);
  const soup = Number(addCat.run('ต้ม / แกง', 2).lastInsertRowid);
  const drink = Number(addCat.run('เครื่องดื่ม', 3).lastInsertRowid);
  addItem.run(single, 'กะเพราหมูสับ ไข่ดาว', 'เผ็ดกลาง', 6000, 1);
  addItem.run(single, 'ข้าวผัดกุ้ง', 'ไม่เผ็ด', 7000, 2);
  addItem.run(single, 'ผัดซีอิ๊วหมู', '', 6000, 3);
  addItem.run(soup, 'ต้มยำกุ้งน้ำข้น', 'หม้อเล็ก ทาน 2 คน', 12000, 1);
  addItem.run(drink, 'ชาไทยเย็น', '', 3500, 1);
  addItem.run(drink, 'น้ำเปล่า', '', 1000, 2);
  const addTable = db.prepare('INSERT INTO tables (label, code) VALUES (?, ?)');
  for (let i = 1; i <= 6; i++) addTable.run(String(i), newCode());
}
