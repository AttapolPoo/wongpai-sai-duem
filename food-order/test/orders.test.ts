import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// A throwaway database that starts in the old table-based layout, to check the upgrade too.
const dir = mkdtempSync(join(tmpdir(), 'food-order-'));
process.env.DATA_DIR = dir;
const old = new DatabaseSync(join(dir, 'shop.db'));
old.exec(`
  CREATE TABLE tables (id INTEGER PRIMARY KEY, label TEXT NOT NULL, code TEXT NOT NULL UNIQUE, archived INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE orders (id INTEGER PRIMARY KEY, number TEXT NOT NULL, token TEXT NOT NULL, table_id INTEGER NOT NULL REFERENCES tables(id),
    status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL, slip TEXT, created_at INTEGER NOT NULL,
    paid_at INTEGER, cooking_at INTEGER, ready_at INTEGER, served_at INTEGER, cancelled_at INTEGER);
  CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id INTEGER, name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL);
  INSERT INTO tables (id, label, code) VALUES (1, '5', 'abc');
  INSERT INTO orders (number, token, table_id, status, total, created_at) VALUES ('A001', 't', 1, 'served', 6000, 1);
  INSERT INTO order_items (order_id, name, price, qty) VALUES (1, 'ข้าวผัด', 6000, 1);
`);
old.close();

const { db, setSetting } = await import('../server/db.ts');
const { readCustomer, createOrder, getOrder, recordSlip, switchToCash, setStatus, OrderError } = await import('../server/orders.ts');

test('old table orders are kept as pickup orders and the tables table is gone', () => {
  const o = getOrder(1)!;
  assert.equal(o.method, 'pickup');
  assert.equal(o.room, 'โต๊ะ 5');
  assert.equal(o.total, 6000);
  assert.deepEqual(o.items.map((i) => i.name), ['ข้าวผัด']);
  const fk = db.prepare("SELECT \"table\" AS t FROM pragma_foreign_key_list('order_items')").get() as { t: string };
  assert.equal(fk.t, 'orders');
  const t = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'tables'").get() as { n: number };
  assert.equal(t.n, 0);
});

test('delivery needs a building from the list, a room and a phone', () => {
  setSetting('buildings', JSON.stringify(['A', 'B']));
  const ok = readCustomer({ method: 'delivery', building: 'A', floor: '12', room: '1205', phone: '081-234-5678' });
  assert.deepEqual(ok, { method: 'delivery', building: 'A', floor: '12', room: '1205', phone: '0812345678', name: '' });
  assert.throws(() => readCustomer({ method: 'delivery', building: 'Z', room: '1', phone: '0812345678' }), OrderError);
  assert.throws(() => readCustomer({ method: 'delivery', building: 'A', room: '', phone: '0812345678' }), OrderError);
  assert.throws(() => readCustomer({ method: 'delivery', building: 'A', room: '1', phone: '123' }), OrderError);
});

test('pickup needs a name or room, and drops building and floor', () => {
  const c = readCustomer({ method: 'pickup', building: 'A', floor: '3', name: 'บี', phone: '0812345678' });
  assert.equal(c.building, '');
  assert.equal(c.floor, '');
  assert.throws(() => readCustomer({ method: 'pickup', phone: '0812345678' }), OrderError);
});

test('a new order keeps where it goes', () => {
  const customer = readCustomer({ method: 'delivery', building: 'B', room: '808', phone: '0899999999' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 2 }], note: '', pay: 'promptpay' });
  const o = getOrder(id)!;
  assert.equal(o.building, 'B');
  assert.equal(o.room, '808');
  assert.equal(o.status, 'pending_payment');
  const { price } = db.prepare('SELECT price FROM menu_items WHERE id = 1').get() as { price: number };
  assert.equal(o.total, price * 2);
});

test('old orders count as PromptPay', () => {
  assert.equal(getOrder(1)!.pay, 'promptpay');
});

const okCheck = (ref: string) => ({ result: 'ok' as const, reason: 'ok', ref, sender: 'นาย ก', amount: 0, at: Date.now() });

test('a slip that checks out still waits for the shop to confirm the money', () => {
  const customer = readCustomer({ method: 'pickup', name: 'บี', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'promptpay' });
  const o = recordSlip(id, 'a.jpg', okCheck('REF1'));
  assert.equal(o.status, 'pending_payment');
  assert.equal(o.slipCheck?.result, 'ok');
  assert.equal(setStatus(id, 'paid').status, 'paid'); // shop saw the money
  assert.throws(() => recordSlip(id, 'b.jpg', okCheck('REF2')), OrderError); // already paid
});

test('the same bank transaction cannot pay a second order', () => {
  const customer = readCustomer({ method: 'pickup', name: 'ดี', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'promptpay' });
  const o = recordSlip(id, 'c.jpg', okCheck('REF1'));
  assert.equal(o.status, 'pending_payment');
  assert.equal(o.slipCheck?.result, 'rejected');
  assert.equal(o.hasSlip, true);
});

test('a slip left for the shop keeps the order waiting', () => {
  const customer = readCustomer({ method: 'pickup', name: 'อี', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'promptpay' });
  const o = recordSlip(id, 'd.jpg', { result: 'manual', reason: 'ร้านตรวจเอง', at: Date.now() });
  assert.equal(o.status, 'pending_payment');
  assert.equal(setStatus(id, 'paid').status, 'paid'); // shop confirms by hand
});

test('cash orders go straight to the kitchen queue', () => {
  const customer = readCustomer({ method: 'delivery', building: 'A', room: '1', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'cash' });
  const o = getOrder(id)!;
  assert.equal(o.pay, 'cash');
  assert.equal(o.status, 'paid');
  assert.throws(() => recordSlip(id, 'e.jpg', okCheck('REF9')), OrderError);
});

test('an unpaid PromptPay order can switch to cash', () => {
  const customer = readCustomer({ method: 'pickup', name: 'ซี', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'promptpay' });
  const o = switchToCash(id);
  assert.equal(o.pay, 'cash');
  assert.equal(o.status, 'paid');
});

test('the first run fills in the Pang Fruitzy menu with pictures', () => {
  const rows = db.prepare('SELECT name, image FROM menu_items').all() as { name: string; image: string | null }[];
  assert.ok(rows.length >= 10);
  assert.ok(rows.every((r) => r.image && existsSync(join(dir, 'uploads', r.image))));
});

test('shop and customer can chat about an order; customer only while it is open', async () => {
  const { addMessage } = await import('../server/orders.ts');
  const customer = readCustomer({ method: 'pickup', name: 'บี', phone: '0812345678' });
  const { id } = createOrder({ customer, items: [{ id: 1, qty: 1 }], note: '', pay: 'promptpay' });
  addMessage(id, 'shop', '  ยอดในสลิปไม่ตรงครับ  ');
  const o = addMessage(id, 'customer', 'โอนเพิ่มแล้วครับ');
  assert.deepEqual(o.messages.map((m) => [m.from, m.text]), [['shop', 'ยอดในสลิปไม่ตรงครับ'], ['customer', 'โอนเพิ่มแล้วครับ']]);
  assert.throws(() => addMessage(id, 'customer', '   '), OrderError);
  assert.equal(addMessage(id, 'customer', 'x'.repeat(900)).messages.at(-1)!.text.length, 500);
  setStatus(id, 'cancelled');
  assert.throws(() => addMessage(id, 'customer', 'ยังอยู่ไหม'), OrderError);
  assert.equal(addMessage(id, 'shop', 'ขอโทษครับ').messages.length, 4);
});
