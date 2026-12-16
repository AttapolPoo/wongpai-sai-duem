// Prints the shop's secret link for a public address and saves its QR code as shop-qr.png.
// Usage: node scripts/shop-link.mjs https://example.trycloudflare.com
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import QRCode from 'qrcode';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) {
  console.error('Give the public address, e.g. https://example.trycloudflare.com');
  process.exit(1);
}
const db = new DatabaseSync(join(process.env.DATA_DIR ?? './data', 'shop.db'), { readOnly: true });
const row = db.prepare("SELECT value FROM settings WHERE key = 'shop_code'").get();
if (!row) {
  console.error('No shop link yet: start the server once first.');
  process.exit(1);
}
const link = `${base}/s/${row.value}`;
await QRCode.toFile('shop-qr.png', link, { width: 600, margin: 2, color: { dark: '#7A1230' } });
console.log(`\n  ลิงก์ร้าน (ส่งให้ลูกค้า): ${link}`);
console.log(`  จอครัว:                ${base}/kitchen`);
console.log(`  จัดการร้าน:            ${base}/admin`);
console.log(`  QR ของลิงก์ร้าน:       ${join(process.cwd(), 'shop-qr.png')}\n`);
