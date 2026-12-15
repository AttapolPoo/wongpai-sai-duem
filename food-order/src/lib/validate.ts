import type { Delivery } from './cart.ts';

export type Errors = Partial<Record<'building' | 'floor' | 'room' | 'phone' | 'name', string>>;

/** Phone digits only: "081-234 5678" -> "0812345678". */
export const phoneDigits = (s: string) => s.replace(/[^0-9]/g, '');

/** The same rules the server checks, so customers see what's missing before they send. */
export function checkDelivery(d: Delivery, buildings: string[]): Errors {
  const e: Errors = {};
  if (d.method === 'delivery') {
    if (buildings.length > 0 && !buildings.includes(d.building)) e.building = 'กรุณาเลือกตึก';
    if (d.floor.trim() && !/^[0-9A-Za-z-]{1,10}$/.test(d.floor.trim())) e.floor = 'ใส่เป็นตัวเลข เช่น 12';
    if (!d.room.trim()) e.room = 'กรุณาใส่เลขห้อง';
  } else if (!d.name.trim() && !d.room.trim()) {
    e.name = 'ใส่ชื่อเล่นหรือเลขห้อง อย่างใดอย่างหนึ่ง';
  }
  const phone = phoneDigits(d.phone);
  if (!phone) e.phone = 'กรุณาใส่เบอร์โทร';
  else if (!/^0\d{8,9}$/.test(phone)) e.phone = 'เบอร์โทรต้องขึ้นต้นด้วย 0 และมี 9–10 หลัก';
  return e;
}
