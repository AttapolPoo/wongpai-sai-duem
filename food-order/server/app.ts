import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { streamSSE } from 'hono/streaming';
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { db, getSetting, setSetting, newCode, UPLOAD_DIR, SLIP_DIR } from './db.ts';
import { subscribe } from './events.ts';
import {
  OrderError,
  attachSlip,
  createOrder,
  getOrder,
  getOrderRow,
  kitchenOrders,
  setStatus,
  todaySummary,
  type OrderStatus,
} from './orders.ts';
import { normalizePromptPayId, promptPayPayload } from './promptpay.ts';

export const api = new Hono();

const MAX_UPLOAD = 5 * 1024 * 1024;

api.onError((err, c) => {
  if (err instanceof OrderError) return c.json({ error: err.message }, 400);
  console.error(err);
  return c.json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }, 500);
});

// ---------- helpers ----------

function idParam(c: Context): number {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id < 1) throw new OrderError('ไม่พบข้อมูล');
  return id;
}

/** The request's JSON body, or {} when it is missing or not JSON. Fields are checked where used. */
async function jsonBody(c: Context): Promise<Record<string, any>> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === 'object' ? (b as Record<string, any>) : {};
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Checks the first bytes of an upload so only real pictures are kept. */
function imageExt(buf: Uint8Array): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45)
    return 'webp';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'gif';
  return null;
}

async function saveImage(c: Context, dir: string): Promise<string> {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) throw new OrderError('ไม่พบไฟล์รูป');
  if (file.size > MAX_UPLOAD) throw new OrderError('ไฟล์ใหญ่เกิน 5 MB');
  const buf = new Uint8Array(await file.arrayBuffer());
  const ext = imageExt(buf);
  if (!ext) throw new OrderError('รองรับเฉพาะไฟล์รูป JPG, PNG, WEBP');
  const name = `${Date.now()}-${newCode(6)}.${ext}`;
  await writeFile(join(dir, name), buf);
  return name;
}

function shopInfo() {
  return { name: getSetting('shop_name') ?? '', promptPayReady: !!normalizePromptPayId(getSetting('promptpay_id') ?? '') };
}

function menuItems(includeArchived = false) {
  return db
    .prepare(
      `SELECT id, category_id AS categoryId, name, description, price, image, available, archived, sort
       FROM menu_items ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY sort, id`,
    )
    .all()
    .map((r: any) => ({ ...r, available: !!r.available, archived: !!r.archived, image: r.image ? `/uploads/${r.image}` : null }));
}

function categories() {
  return db.prepare('SELECT id, name, sort FROM categories ORDER BY sort, id').all();
}

/** One Server-Sent Events stream; `initial` is sent first so a reconnecting page catches up. */
function sse(c: Context, channel: string, initial: () => { event: string; data: unknown }) {
  return streamSSE(c, async (stream) => {
    const first = initial();
    await stream.writeSSE({ event: first.event, data: JSON.stringify(first.data) });
    const unsubscribe = subscribe(channel, (event, data) => {
      stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => {});
    });
    const ping = setInterval(() => stream.writeSSE({ event: 'ping', data: '' }).catch(() => {}), 25_000);
    await new Promise<void>((resolve) => stream.onAbort(resolve));
    clearInterval(ping);
    unsubscribe();
  });
}

// ---------- customer ----------

api.get('/shop', (c) => c.json(shopInfo()));

api.get('/tables/:code', (c) => {
  const t = db.prepare('SELECT label FROM tables WHERE code = ? AND archived = 0').get(c.req.param('code')) as
    | { label: string }
    | undefined;
  if (!t) return c.json({ error: 'ไม่พบโต๊ะนี้ กรุณาสแกน QR ใหม่' }, 404);
  return c.json({ table: t.label, shop: shopInfo(), categories: categories(), items: menuItems() });
});

api.post('/orders', async (c) => {
  const body = await jsonBody(c);
  const { id, token } = createOrder({ tableCode: String(body.table ?? ''), items: body.items, note: body.note });
  return c.json({ id, token }, 201);
});

/** Customer access: the order id plus the secret token from their link. */
function customerOrder(c: Context) {
  const id = idParam(c);
  const row = getOrderRow(id);
  if (!row || !sameSecret(row.token, c.req.query('token') ?? '')) throw new OrderError('ไม่พบออเดอร์');
  return row;
}

api.get('/orders/:id', (c) => {
  const row = customerOrder(c);
  const order = getOrder(row.id)!;
  let promptPay: string | null = null;
  const ppId = getSetting('promptpay_id') ?? '';
  if (order.status === 'pending_payment' && normalizePromptPayId(ppId)) promptPay = promptPayPayload(ppId, order.total);
  return c.json({ order, promptPay, shop: shopInfo() });
});

api.get('/orders/:id/events', (c) => {
  const row = customerOrder(c);
  return sse(c, `order:${row.id}`, () => ({ event: 'order', data: getOrder(row.id) }));
});

api.post('/orders/:id/slip', async (c) => {
  const row = customerOrder(c);
  if (row.status !== 'pending_payment') throw new OrderError('ออเดอร์นี้ชำระแล้ว');
  attachSlip(row.id, await saveImage(c, SLIP_DIR));
  return c.json({ ok: true });
});

// ---------- staff (kitchen + admin) ----------

const COOKIE = 'staff';
const secret = () => getSetting('session_secret')!;

api.post('/staff/login', async (c) => {
  const { pin } = await jsonBody(c);
  const expected = process.env.STAFF_PIN ?? '1234';
  // Slow down guessing a little.
  await new Promise((r) => setTimeout(r, 400));
  if (!sameSecret(String(pin ?? ''), expected)) return c.json({ error: 'PIN ไม่ถูกต้อง' }, 401);
  await setSignedCookie(c, COOKIE, 'ok', secret(), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: c.req.url.startsWith('https:'),
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return c.json({ ok: true });
});

api.post('/staff/logout', (c) => {
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({ ok: true });
});

const staffOnly: MiddlewareHandler = async (c, next) => {
  const v = await getSignedCookie(c, secret(), COOKIE);
  if (v !== 'ok') return c.json({ error: 'กรุณาใส่ PIN' }, 401);
  await next();
};

api.use('/staff/*', async (c, next) => {
  if (c.req.path.endsWith('/staff/login') || c.req.path.endsWith('/staff/logout')) return next();
  return staffOnly(c, next);
});

api.get('/staff/me', (c) => c.json({ ok: true, shop: shopInfo() }));

api.get('/staff/orders', (c) => c.json({ orders: kitchenOrders(), summary: todaySummary() }));

api.get('/staff/events', (c) => sse(c, 'kitchen', () => ({ event: 'hello', data: { at: Date.now() } })));

api.post('/staff/orders/:id/status', async (c) => {
  const { status } = await jsonBody(c);
  const allowed: OrderStatus[] = ['paid', 'cooking', 'ready', 'served', 'cancelled'];
  if (!allowed.includes(status)) throw new OrderError('สถานะไม่ถูกต้อง');
  return c.json({ order: setStatus(idParam(c), status) });
});

api.get('/staff/orders/:id/slip', async (c) => {
  const row = getOrderRow(idParam(c));
  if (!row?.slip) return c.json({ error: 'ยังไม่มีสลิป' }, 404);
  const buf = await readFile(join(SLIP_DIR, row.slip));
  const ext = row.slip.split('.').pop();
  return c.body(buf, 200, { 'Content-Type': ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, 'Cache-Control': 'private' });
});

api.get('/staff/summary', (c) => c.json(todaySummary()));

// Menu
api.get('/staff/menu', (c) => c.json({ categories: categories(), items: menuItems(true) }));

function readItem(body: any) {
  const name = String(body.name ?? '').trim();
  const price = Math.round(Number(body.price) * 100);
  if (!name) throw new OrderError('กรุณาใส่ชื่อเมนู');
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw new OrderError('ราคาไม่ถูกต้อง');
  const categoryId = body.categoryId ? Number(body.categoryId) : null;
  return {
    name: name.slice(0, 120),
    description: String(body.description ?? '').trim().slice(0, 200),
    price,
    categoryId,
    sort: Number(body.sort) || 0,
  };
}

api.post('/staff/menu', async (c) => {
  const it = readItem(await jsonBody(c));
  const r = db
    .prepare('INSERT INTO menu_items (category_id, name, description, price, sort) VALUES (?, ?, ?, ?, ?)')
    .run(it.categoryId, it.name, it.description, it.price, it.sort);
  return c.json({ id: Number(r.lastInsertRowid) }, 201);
});

api.put('/staff/menu/:id', async (c) => {
  const it = readItem(await jsonBody(c));
  db.prepare('UPDATE menu_items SET category_id = ?, name = ?, description = ?, price = ?, sort = ? WHERE id = ?').run(
    it.categoryId,
    it.name,
    it.description,
    it.price,
    it.sort,
    idParam(c),
  );
  return c.json({ ok: true });
});

api.post('/staff/menu/:id/flags', async (c) => {
  const body = await jsonBody(c);
  const id = idParam(c);
  if (typeof body.available === 'boolean')
    db.prepare('UPDATE menu_items SET available = ? WHERE id = ?').run(body.available ? 1 : 0, id);
  if (typeof body.archived === 'boolean')
    db.prepare('UPDATE menu_items SET archived = ? WHERE id = ?').run(body.archived ? 1 : 0, id);
  return c.json({ ok: true });
});

api.post('/staff/menu/:id/image', async (c) => {
  const id = idParam(c);
  const name = await saveImage(c, UPLOAD_DIR);
  db.prepare('UPDATE menu_items SET image = ? WHERE id = ?').run(name, id);
  return c.json({ image: `/uploads/${name}` });
});

api.post('/staff/categories', async (c) => {
  const body = await jsonBody(c);
  const name = String(body.name ?? '').trim();
  if (!name) throw new OrderError('กรุณาใส่ชื่อหมวด');
  const r = db.prepare('INSERT INTO categories (name, sort) VALUES (?, ?)').run(name.slice(0, 60), Number(body.sort) || 0);
  return c.json({ id: Number(r.lastInsertRowid) }, 201);
});

api.put('/staff/categories/:id', async (c) => {
  const body = await jsonBody(c);
  const name = String(body.name ?? '').trim();
  if (!name) throw new OrderError('กรุณาใส่ชื่อหมวด');
  db.prepare('UPDATE categories SET name = ?, sort = ? WHERE id = ?').run(name.slice(0, 60), Number(body.sort) || 0, idParam(c));
  return c.json({ ok: true });
});

api.delete('/staff/categories/:id', (c) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(idParam(c));
  return c.json({ ok: true });
});

// Tables
api.get('/staff/tables', (c) =>
  c.json({ tables: db.prepare('SELECT id, label, code FROM tables WHERE archived = 0 ORDER BY id').all() }),
);

api.post('/staff/tables', async (c) => {
  const body = await jsonBody(c);
  const label = String(body.label ?? '').trim();
  if (!label) throw new OrderError('กรุณาใส่ชื่อโต๊ะ');
  const r = db.prepare('INSERT INTO tables (label, code) VALUES (?, ?)').run(label.slice(0, 20), newCode());
  return c.json({ id: Number(r.lastInsertRowid) }, 201);
});

api.delete('/staff/tables/:id', (c) => {
  db.prepare('UPDATE tables SET archived = 1 WHERE id = ?').run(idParam(c));
  return c.json({ ok: true });
});

/** New QR code for a table, e.g. when a photo of the old one was shared. */
api.post('/staff/tables/:id/new-code', (c) => {
  db.prepare('UPDATE tables SET code = ? WHERE id = ?').run(newCode(), idParam(c));
  return c.json({ ok: true });
});

// Settings
api.get('/staff/settings', (c) =>
  c.json({ shopName: getSetting('shop_name') ?? '', promptPayId: getSetting('promptpay_id') ?? '' }),
);

api.put('/staff/settings', async (c) => {
  const body = await jsonBody(c);
  const shopName = String(body.shopName ?? '').trim();
  const promptPayId = String(body.promptPayId ?? '').replace(/[^0-9]/g, '');
  if (!shopName) throw new OrderError('กรุณาใส่ชื่อร้าน');
  if (promptPayId && !normalizePromptPayId(promptPayId))
    throw new OrderError('PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/เลขผู้เสียภาษี 13 หลัก');
  setSetting('shop_name', shopName.slice(0, 80));
  setSetting('promptpay_id', promptPayId);
  return c.json({ ok: true });
});
