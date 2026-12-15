export type OrderStatus = 'pending_payment' | 'paid' | 'cooking' | 'ready' | 'served' | 'cancelled';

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
export interface Shop { name: string; promptPayReady: boolean }
export interface Order {
  id: number;
  number: string;
  table: string;
  status: OrderStatus;
  note: string;
  total: number;
  hasSlip: boolean;
  items: { name: string; price: number; qty: number }[];
  createdAt: number;
  paidAt: number | null;
  cookingAt: number | null;
  readyAt: number | null;
  servedAt: number | null;
}
