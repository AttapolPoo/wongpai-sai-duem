import { db, newCode } from './db.ts';
import { publish } from './events.ts';

export type OrderStatus = 'pending_payment' | 'paid' | 'cooking' | 'ready' | 'served' | 'cancelled';

export interface OrderItem {
  name: string;
  price: number;
  qty: number;
}

export interface Order {
  id: number;
  number: string;
  table: string;
  status: OrderStatus;
  note: string;
  total: number;
  hasSlip: boolean;
  items: OrderItem[];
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
  table_label: string;
  status: OrderStatus;
  note: string;
  total: number;
  slip: string | null;
  created_at: number;
  paid_at: number | null;
  cooking_at: number | null;
  ready_at: number | null;
  served_at: number | null;
}

const SELECT_ORDER = `
  SELECT o.*, t.label AS table_label FROM orders o JOIN tables t ON t.id = o.table_id`;

function toOrder(row: OrderRow): Order {
  const items = db
    .prepare('SELECT name, price, qty FROM order_items WHERE order_id = ? ORDER BY id')
    .all(row.id) as unknown as OrderItem[];
  return {
    id: row.id,
    number: row.number,
    table: row.table_label,
    status: row.status,
    note: row.note,
    total: row.total,
    hasSlip: !!row.slip,
    items,
    createdAt: row.created_at,
    paidAt: row.paid_at,
    cookingAt: row.cooking_at,
    readyAt: row.ready_at,
    servedAt: row.served_at,
  };
}

export function getOrderRow(id: number): OrderRow | undefined {
  return db.prepare(`${SELECT_ORDER} WHERE o.id = ?`).get(id) as OrderRow | undefined;
}

export function getOrder(id: number): Order | undefined {
  const row = getOrderRow(id);
  return row && toOrder(row);
}

/** Orders the kitchen still has to deal with, plus the ones served in the last hour. */
export function kitchenOrders(): Order[] {
  const since = Date.now() - 60 * 60 * 1000;
  const rows = db
    .prepare(
      `${SELECT_ORDER} WHERE o.status IN ('pending_payment','paid','cooking','ready')
         OR (o.status = 'served' AND o.served_at > ?)
       ORDER BY o.created_at`,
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

export function createOrder(input: {
  tableCode: string;
  items: { id: number; qty: number }[];
  note: string;
}): { id: number; token: string } {
  const table = db.prepare('SELECT id FROM tables WHERE code = ? AND archived = 0').get(input.tableCode) as
    | { id: number }
    | undefined;
  if (!table) throw new OrderError('ไม่พบโต๊ะนี้ กรุณาสแกน QR ใหม่');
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

  db.exec('BEGIN');
  try {
    const id = Number(
      db
        .prepare(
          'INSERT INTO orders (number, token, table_id, status, note, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(number, token, table.id, 'pending_payment', String(input.note ?? '').slice(0, 300), total, now)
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

export function setStatus(id: number, status: OrderStatus): Order {
  const row = getOrderRow(id);
  if (!row) throw new OrderError('ไม่พบออเดอร์');
  if (!NEXT[row.status].includes(status)) throw new OrderError(`เปลี่ยนจาก ${row.status} เป็น ${status} ไม่ได้`);
  const col = TIME_COLUMN[status];
  db.prepare(`UPDATE orders SET status = ?${col ? `, ${col} = ?` : ''} WHERE id = ?`).run(
    ...(col ? [status, Date.now(), id] : [status, id]),
  );
  return announce(id)!;
}

export function attachSlip(id: number, fileName: string): void {
  db.prepare('UPDATE orders SET slip = ? WHERE id = ?').run(fileName, id);
  announce(id);
}

/** Tells the kitchen screens and the customer's page that an order changed. */
function announce(id: number): Order | undefined {
  const order = getOrder(id);
  if (!order) return;
  publish('kitchen', 'order', order);
  publish(`order:${id}`, 'order', order);
  return order;
}
