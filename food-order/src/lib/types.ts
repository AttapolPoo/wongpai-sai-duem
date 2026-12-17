export type OrderStatus = 'pending_payment' | 'paid' | 'cooking' | 'ready' | 'served' | 'cancelled';
export type Method = 'delivery' | 'pickup';
export type Pay = 'promptpay' | 'cash';

export interface Category { id: number; name: string; sort: number }
export interface MenuItem {
  id: number;
  categoryId: number | null;
  name: string;
  description: string;
  price: number; // satang
  image: string | null;
  available: boolean;
  archived: boolean;
  sort: number;
}
export interface Shop { name: string; promptPayReady: boolean; buildings: string[]; pickupPlace: string }
export interface Message { from: 'shop' | 'customer'; text: string; at: number }
export interface Order {
  id: number;
  number: string;
  method: Method;
  building: string;
  floor: string;
  room: string;
  phone: string;
  name: string;
  // ready = out for delivery / ready to pick up; served = delivered / picked up
  status: OrderStatus;
  note: string;
  total: number;
  hasSlip: boolean;
  pay: Pay; // cash orders skip pending_payment and are paid on delivery / pickup
  // Automatic slip check: ok = paid; rejected = slip not valid for this order; manual = shop checks by hand
  slipCheck: { result: 'ok' | 'rejected' | 'manual'; reason: string; sender?: string; amount?: number; at: number } | null;
  items: { name: string; price: number; qty: number }[];
  messages: Message[]; // chat between the shop and the customer
  createdAt: number;
  paidAt: number | null;
  cookingAt: number | null;
  readyAt: number | null;
  servedAt: number | null;
}

/** "ตึก A · ชั้น 12 · ห้อง 1205" for delivery, or "มารับเอง · คุณบี" for pickup. */
export function where(o: Pick<Order, 'method' | 'building' | 'floor' | 'room' | 'name'>): string {
  const room = o.room && (/^\d/.test(o.room) ? `ห้อง ${o.room}` : o.room);
  if (o.method === 'pickup') return ['มารับเอง', o.name && `คุณ${o.name}`, room].filter(Boolean).join(' · ');
  return [o.building && `ตึก ${o.building}`, o.floor && `ชั้น ${o.floor}`, room].filter(Boolean).join(' · ');
}
