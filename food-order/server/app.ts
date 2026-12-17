import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { streamSSE } from 'hono/streaming';
import { getSignedCookie, setSignedCookie, deleteCookie } from 'hono/cookie';
import { writeFile, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { db, getSetting, setSetting, newCode, buildings, UPLOAD_DIR, SLIP_DIR } from './db.ts';
import { subscribe } from './events.ts';
import {
  OrderError,
  createOrder,
  recordSlip,
  switchToCash,
  addMessage,
  getOrder,
  getOrderRow,
  kitchenOrders,
  readCustomer,
  setStatus,
  todaySummary,
  type OrderStatus,
} from './orders.ts';
import { normalizePromptPayId, promptPayPayload } from './promptpay.ts';
import { checkSlip, slipCheckReady } from './slipcheck.ts';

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

async function saveImage(c: Context, dir: string): Promise<{ name: string; buf: Uint8Array; ext: string }> {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) throw new OrderError('ไม่พบไฟล์รูป');
  if (file.size > MAX_UPLOAD) throw new OrderError('ไฟล์ใหญ่เกิน 5 MB');
  const buf = new Uint8Array(await file.arrayBuffer());
  const ext = imageExt(buf);
  if (!ext) throw new OrderError('รองรับเฉพาะไฟล์รูป JPG, PNG, WEBP');
  const name = `${Date.now()}-${newCode(6)}.${ext}`;
  await writeFile(join(dir, name), buf);
  return { name, buf, ext };
}

/** The bank QR image the owner uploaded (in uploads/), shown to customers instead of a generated one. */
const payQrFile = () => getSetting('pay_qr') || '';

/** Customers can pay by transfer when the shop has a PromptPay number or its own bank QR picture. */
const transferReady = () => !!normalizePromptPayId(getSetting('promptpay_id') ?? '') || !!payQrFile();

function shopInfo() {
  return {
    name: getSetting('shop_name') ?? '',
    promptPayReady: transferReady(),
    buildings: buildings(),
    pickupPlace: getSetting('pickup_place') ?? '',
  };
}

/** True when `code` is the secret in the current shop link. */
function rightShopCode(code: string): boolean {
  return sameSecret(code, getSetting('shop_code') ?? '');
}

const WRONG_LINK = 'ลิงก์นี้ใช้ไม่ได้แล้ว กรุณาขอลิงก์ใหม่จากร้าน';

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

api.get('/menu/:code', (c) => {
  if (!rightShopCode(c.req.param('code'))) return c.json({ error: WRONG_LINK }, 404);
  return c.json({ shop: shopInfo(), categories: categories(), items: menuItems() });
});

api.post('/orders', async (c) => {
  const body = await jsonBody(c);
  if (!rightShopCode(String(body.shop ?? ''))) return c.json({ error: WRONG_LINK }, 404);
  const customer = readCustomer(body.customer && typeof body.customer === 'object' ? body.customer : {});
  // PromptPay only when the shop has set its PromptPay number; otherwise everything is cash.
  const pay = body.pay === 'cash' || !transferReady() ? 'cash' : 'promptpay';
  const { id, token } = createOrder({ customer, items: body.items, note: body.note, pay });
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
  let payQr: string | null = null;
  const ppId = getSetting('promptpay_id') ?? '';
  if (order.status === 'pending_payment' && order.pay === 'promptpay') {
    // The owner's own bank QR wins; otherwise a PromptPay QR with the amount filled in.
    if (payQrFile()) payQr = `/uploads/${payQrFile()}`;
    else if (normalizePromptPayId(ppId)) promptPay = promptPayPayload(ppId, order.total);
  }
  return c.json({ order, promptPay, payQr, shop: shopInfo() });
});

api.get('/orders/:id/events', (c) => {
  const row = customerOrder(c);
  return sse(c, `order:${row.id}`, () => ({ event: 'order', data: getOrder(row.id) }));
});

api.post('/orders/:id/cash', (c) => c.json({ order: switchToCash(customerOrder(c).id) }));

api.post('/orders/:id/messages', async (c) => {
  const row = customerOrder(c);
  const { text } = await jsonBody(c);
  return c.json({ order: addMessage(row.id, 'customer', text) });
});

api.post('/orders/:id/slip', async (c) => {
  const row = customerOrder(c);
  if (row.status !== 'pending_payment') throw new OrderError('ออเดอร์นี้ชำระแล้ว');
  if (row.pay !== 'promptpay') throw new OrderError('ออเดอร์นี้จ่ายเงินสด ไม่ต้องแนบสลิป');
  const { name, buf, ext } = await saveImage(c, SLIP_DIR);
  const check = await checkSlip(buf, ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, { total: row.total, createdAt: row.created_at }, getSetting('promptpay_id') ?? '');
  return c.json({ order: recordSlip(row.id, name, check) });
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

api.post('/staff/orders/:id/messages', async (c) => {
  const { text } = await jsonBody(c);
  return c.json({ order: addMessage(idParam(c), 'shop', text) });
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
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) throw new OrderError('ราคาต้องมากกว่า 0 บาท');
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
  const old = db.prepare('SELECT image FROM menu_items WHERE id = ?').get(id) as { image: string | null } | undefined;
  const { name } = await saveImage(c, UPLOAD_DIR);
  db.prepare('UPDATE menu_items SET image = ? WHERE id = ?').run(name, id);
  await dropImage(old?.image ?? null);
  return c.json({ image: `/uploads/${name}` });
});

/** Removes a menu photo from disk unless another dish still uses it. */
async function dropImage(file: string | null) {
  if (!file) return;
  const used = db.prepare('SELECT COUNT(*) AS n FROM menu_items WHERE image = ?').get(file) as { n: number };
  if (used.n === 0) await unlink(join(UPLOAD_DIR, file)).catch(() => {});
}

api.delete('/staff/menu/:id/image', async (c) => {
  const id = idParam(c);
  const row = db.prepare('SELECT image FROM menu_items WHERE id = ?').get(id) as { image: string | null } | undefined;
  db.prepare('UPDATE menu_items SET image = NULL WHERE id = ?').run(id);
  await dropImage(row?.image ?? null);
  return c.json({ ok: true });
});

/** Deletes a dish for good. Past orders keep their own copy of its name and price. */
api.delete('/staff/menu/:id', async (c) => {
  const id = idParam(c);
  const row = db.prepare('SELECT image FROM menu_items WHERE id = ?').get(id) as { image: string | null } | undefined;
  if (!row) throw new OrderError('ไม่พบเมนูนี้');
  db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
  await dropImage(row.image);
  return c.json({ ok: true });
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

// Shop link
/** The shop's public address when start-shop.ps1 knows it (e.g. the Tailscale Funnel name), for links and QR codes. */
const publicUrl = () => (process.env.PUBLIC_URL ?? '').replace(/\/+$/, '') || null;

api.get('/staff/link', (c) => c.json({ code: getSetting('shop_code') ?? '', publicUrl: publicUrl() }));

/** A new secret link, e.g. when the old one reached people outside the condo. Old links stop working. */
api.post('/staff/link/new-code', (c) => {
  const code = newCode(9);
  setSetting('shop_code', code);
  return c.json({ code });
});

// Settings
api.get('/staff/settings', (c) =>
  c.json({
    shopName: getSetting('shop_name') ?? '',
    promptPayId: getSetting('promptpay_id') ?? '',
    buildings: buildings(),
    pickupPlace: getSetting('pickup_place') ?? '',
    slipCheckReady: slipCheckReady(),
    publicUrl: publicUrl(),
    payQr: payQrFile() ? `/uploads/${payQrFile()}` : null,
    // A ฿1 QR from the saved number, so the owner can scan it and see whose account it pays.
    testQr: normalizePromptPayId(getSetting('promptpay_id') ?? '') ? promptPayPayload(getSetting('promptpay_id')!, 100) : null,
  }),
);

api.post('/staff/settings/pay-qr', async (c) => {
  const old = payQrFile();
  const { name } = await saveImage(c, UPLOAD_DIR);
  setSetting('pay_qr', name);
  if (old) await unlink(join(UPLOAD_DIR, old)).catch(() => {});
  return c.json({ payQr: `/uploads/${name}` });
});

api.delete('/staff/settings/pay-qr', async (c) => {
  const old = payQrFile();
  setSetting('pay_qr', '');
  if (old) await unlink(join(UPLOAD_DIR, old)).catch(() => {});
  return c.json({ ok: true });
});

api.put('/staff/settings', async (c) => {
  const body = await jsonBody(c);
  const shopName = String(body.shopName ?? '').trim();
  const promptPayId = String(body.promptPayId ?? '').replace(/[^0-9]/g, '');
  if (!shopName) throw new OrderError('กรุณาใส่ชื่อร้าน');
  if (promptPayId && !normalizePromptPayId(promptPayId))
    throw new OrderError('PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/เลขผู้เสียภาษี 13 หลัก');
  const list = Array.isArray(body.buildings) ? body.buildings : [];
  const names = [...new Set(list.map((b: unknown) => String(b ?? '').trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
  setSetting('shop_name', shopName.slice(0, 80));
  setSetting('promptpay_id', promptPayId);
  setSetting('buildings', JSON.stringify(names));
  setSetting('pickup_place', String(body.pickupPlace ?? '').trim().slice(0, 120));
  return c.json({ ok: true });
});
