import { db, newCode, buildings } from './db.ts';
import { publish } from './events.ts';
import type { SlipCheck } from './slipcheck.ts';

export type OrderStatus = 'pending_payment' | 'paid' | 'cooking' | 'ready' | 'served' | 'cancelled';
export type Method = 'delivery' | 'pickup';
export type Pay = 'promptpay' | 'cash';

export interface OrderItem {
  name: string;
  price: number;
  qty: number;
}

export type Sender = 'shop' | 'customer';

export interface Message {
  from: Sender;
  text: string;
  at: number;
}

export interface Order {
  id: number;
  number: string;
  method: Method;
  building: string;
  floor: string;
  room: string;
  phone: string;
  name: string;
  status: OrderStatus;
  note: string;
  total: number;
  hasSlip: boolean;
  pay: Pay;
  slipCheck: SlipCheck | null;
  items: OrderItem[];
  messages: Message[];
  createdAt: number;
  paidAt: number | null;
  cookingAt: number | null;
  readyAt: number | null;
  servedAt: number | null;
}

interface OrderRow {
  id: number;
  number: string;
  token: string;
  method: Method;
  building: string;
  floor: string;
  room: string;
  phone: string;
  customer_name: string;
  status: OrderStatus;
  note: string;
  total: number;
  slip: string | null;
  slip_ref: string | null;
  slip_check: string | null;
  pay: Pay;
  created_at: number;
  paid_at: number | null;
  cooking_at: number | null;
  ready_at: number | null;
  served_at: number | null;
}

function toOrder(row: OrderRow): Order {
  const items = db
    .prepare('SELECT name, price, qty FROM order_items WHERE order_id = ? ORDER BY id')
    .all(row.id) as unknown as OrderItem[];
  return {
    id: row.id,
    number: row.number,
    method: row.method,
    building: row.building,
    floor: row.floor,
    room: row.room,
    phone: row.phone,
    name: row.customer_name,
    status: row.status,
    note: row.note,
    total: row.total,
    hasSlip: !!row.slip,
    pay: row.pay,
    slipCheck: row.slip_check ? (JSON.parse(row.slip_check) as SlipCheck) : null,
    items,
    messages: db
      .prepare('SELECT sender AS "from", text, at FROM order_messages WHERE order_id = ? ORDER BY id')
      .all(row.id) as unknown as Message[],
    createdAt: row.created_at,
    paidAt: row.paid_at,
    cookingAt: row.cooking_at,
    readyAt: row.ready_at,
    servedAt: row.served_at,
  };
}

export function getOrderRow(id: number): OrderRow | undefined {
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as OrderRow | undefined;
}

export function getOrder(id: number): Order | undefined {
  const row = getOrderRow(id);
  return row && toOrder(row);
}

/** Orders the kitchen still has to deal with, plus the ones finished in the last hour. */
export function kitchenOrders(): Order[] {
  const since = Date.now() - 60 * 60 * 1000;
  const rows = db
    .prepare(
      `SELECT * FROM orders WHERE status IN ('pending_payment','paid','cooking','ready')
         OR (status = 'served' AND served_at > ?)
       ORDER BY created_at`,
    )
    .all(since) as unknown as OrderRow[];
  return rows.map(toOrder);
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function todaySummary() {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue FROM orders
       WHERE created_at >= ? AND status IN ('paid','cooking','ready','served')`,
    )
    .get(startOfToday()) as { orders: number; revenue: number };
  return row;
}

export class OrderError extends Error {}

export interface Customer {
  method: Method;
  building: string;
  floor: string;
  room: string;
  phone: string;
  name: string;
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** Checks who the order is for and where it goes; throws a message the customer can act on. */
export function readCustomer(input: Record<string, unknown>): Customer {
  const method: Method = input.method === 'pickup' ? 'pickup' : 'delivery';
  const phone = String(input.phone ?? '').replace(/[^0-9]/g, '');
  const c: Customer = {
    method,
    building: text(input.building, 40),
    floor: text(input.floor, 10),
    room: text(input.room, 20),
    phone,
    name: text(input.name, 40),
  };
  if (!/^0\d{8,9}$/.test(phone)) throw new OrderError('กรุณาใส่เบอร์โทรให้ถูกต้อง');
  if (method === 'delivery') {
    const list = buildings();
    if (list.length > 0 && !list.includes(c.building)) throw new OrderError('กรุณาเลือกตึก');
    if (list.length === 0) c.building = '';
    if (!c.room) throw new OrderError('กรุณาใส่เลขห้อง');
  } else {
    c.building = c.floor = '';
    if (!c.name && !c.room) throw new OrderError('กรุณาใส่ชื่อหรือเลขห้อง เพื่อให้ร้านรู้ว่าเป็นออเดอร์ของใคร');
  }
  return c;
}

export function createOrder(input: {
  customer: Customer;
  items: { id: number; qty: number }[];
  note: string;
  pay: Pay;
}): { id: number; token: string } {
  if (!Array.isArray(input.items) || input.items.length === 0) throw new OrderError('ยังไม่ได้เลือกเมนู');
  if (input.items.length > 50) throw new OrderError('รายการเยอะเกินไป');

  const findItem = db.prepare('SELECT id, name, price, available FROM menu_items WHERE id = ? AND archived = 0');
  const merged = new Map<number, number>();
  for (const it of input.items) {
    const qty = Math.floor(Number(it.qty));
    if (!Number.isInteger(it.id) || qty < 1 || qty > 99) throw new OrderError('จำนวนไม่ถูกต้อง');
    merged.set(it.id, (merged.get(it.id) ?? 0) + qty);
  }
  let total = 0;
  const resolved: { menuId: number; name: string; price: number; qty: number }[] = [];
  for (const [id, qty] of merged) {
    const m = findItem.get(id) as { id: number; name: string; price: number; available: number } | undefined;
    if (!m) throw new OrderError('มีเมนูที่ไม่มีแล้ว กรุณาเลือกใหม่');
    if (!m.available) throw new OrderError(`"${m.name}" หมดแล้ว`);
    total += m.price * qty;
    resolved.push({ menuId: m.id, name: m.name, price: m.price, qty });
  }

  // Order number: a letter that changes each day + a running number, e.g. C007.
  const today = startOfToday();
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE created_at >= ?').get(today) as { n: number };
  const letter = String.fromCharCode(65 + (Math.floor(today / 86_400_000) % 26));
  const number = letter + String(n + 1).padStart(3, '0');
  const token = newCode(16);
  const now = Date.now();
  const c = input.customer;
  // Cash orders go straight to the kitchen queue; PromptPay ones wait for the shop to see the money arrive.
  const status: OrderStatus = input.pay === 'cash' ? 'paid' : 'pending_payment';

  db.exec('BEGIN');
  try {
    const id = Number(
      db
        .prepare(
          `INSERT INTO orders (number, token, method, building, floor, room, phone, customer_name, status, pay, note, total, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(number, token, c.method, c.building, c.floor, c.room, c.phone, c.name, status, input.pay, String(input.note ?? '').slice(0, 300), total, now)
        .lastInsertRowid,
    );
    const addLine = db.prepare('INSERT INTO order_items (order_id, menu_item_id, name, price, qty) VALUES (?, ?, ?, ?, ?)');
    for (const r of resolved) addLine.run(id, r.menuId, r.name, r.price, r.qty);
    db.exec('COMMIT');
    announce(id);
    return { id, token };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['cooking', 'cancelled'],
  cooking: ['ready', 'cancelled'],
  ready: ['served', 'cooking'],
  served: ['ready'],
  cancelled: [],
};

const TIME_COLUMN: Partial<Record<OrderStatus, string>> = {
  paid: 'paid_at',
  cooking: 'cooking_at',
  ready: 'ready_at',
  served: 'served_at',
  cancelled: 'cancelled_at',
};

const STATUS_TH: Record<OrderStatus, string> = {
  pending_payment: 'รอชำระเงิน',
  paid: 'ชำระเงิน',
  cooking: 'กำลังทำ',
  ready: 'ทำเสร็จ',
  served: 'ส่งถึง/รับไป',
  cancelled: 'ถูกยกเลิก',
};

export function setStatus(id: number, status: OrderStatus): Order {
  const row = getOrderRow(id);
  if (!row) throw new OrderError('ไม่พบออเดอร์');
  if (row.status === status) return getOrder(id)!; // pressed twice, or on two screens: already done
  if (!NEXT[row.status].includes(status))
    throw new OrderError(`ออเดอร์นี้${STATUS_TH[row.status]}แล้ว เปลี่ยนเป็น "${STATUS_TH[status]}" ไม่ได้`);
  const col = TIME_COLUMN[status];
  db.prepare(`UPDATE orders SET status = ?${col ? `, ${col} = ?` : ''} WHERE id = ?`).run(
    ...(col ? [status, Date.now(), id] : [status, id]),
  );
  return announce(id)!;
}

/**
 * Saves a slip and what the automatic check said. The order still waits for the shop to see the money
 * in its bank app and confirm; a slip that checks out just tells the shop it looks right.
 * The same bank transaction can never be used for a second order.
 */
export function recordSlip(id: number, fileName: string, check: SlipCheck): Order {
  const row = getOrderRow(id);
  if (!row) throw new OrderError('ไม่พบออเดอร์');
  if (row.status !== 'pending_payment') throw new OrderError('ออเดอร์นี้ชำระแล้ว');
  let result = check;
  if (result.result === 'ok' && result.ref) {
    const used = db.prepare('SELECT number FROM orders WHERE slip_ref = ? AND id != ?').get(result.ref, id) as { number: string } | undefined;
    if (used) result = { ...result, result: 'rejected', reason: 'สลิปนี้เคยใช้จ่ายออเดอร์อื่นแล้ว' };
  }
  const good = result.result === 'ok';
  db.prepare('UPDATE orders SET slip = ?, slip_check = ?, slip_ref = COALESCE(?, slip_ref) WHERE id = ?').run(
    fileName,
    JSON.stringify(result),
    good ? (result.ref ?? null) : null,
    id,
  );
  return announce(id)!;
}

/** Switches an unpaid PromptPay order to cash on delivery / pickup, which sends it to the kitchen. */
export function switchToCash(id: number): Order {
  const row = getOrderRow(id);
  if (!row) throw new OrderError('ไม่พบออเดอร์');
  if (row.status !== 'pending_payment') throw new OrderError('ออเดอร์นี้เปลี่ยนวิธีจ่ายไม่ได้แล้ว');
  db.prepare("UPDATE orders SET pay = 'cash', status = 'paid' WHERE id = ?").run(id);
  return announce(id)!;
}

const MAX_MESSAGE = 500;
const MAX_CUSTOMER_MESSAGES = 30;
const CHAT_OPEN: OrderStatus[] = ['pending_payment', 'paid', 'cooking', 'ready'];

/** Adds a chat message to an order; the customer can only write while the order is still open. */
export function addMessage(id: number, from: Sender, input: unknown): Order {
  const row = getOrderRow(id);
  if (!row) throw new OrderError('ไม่พบออเดอร์');
  const msg = text(input, MAX_MESSAGE);
  if (!msg) throw new OrderError('กรุณาพิมพ์ข้อความ');
  if (from === 'customer') {
    if (!CHAT_OPEN.includes(row.status)) throw new OrderError('ออเดอร์นี้ปิดแล้ว ส่งข้อความไม่ได้');
    const sent = db.prepare("SELECT COUNT(*) AS n FROM order_messages WHERE order_id = ? AND sender = 'customer'").get(id) as { n: number };
    if (sent.n >= MAX_CUSTOMER_MESSAGES) throw new OrderError('ส่งข้อความครบจำนวนแล้ว กรุณาโทรหาร้าน');
  }
  db.prepare('INSERT INTO order_messages (order_id, sender, text, at) VALUES (?, ?, ?, ?)').run(id, from, msg, Date.now());
  return announce(id)!;
}

/** Tells the kitchen screens and the customer's page that an order changed. */
function announce(id: number): Order | undefined {
  const order = getOrder(id);
  if (!order) return;
  publish('kitchen', 'order', order);
  publish(`order:${id}`, 'order', order);
  return order;
}
