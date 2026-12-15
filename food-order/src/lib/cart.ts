import { useEffect, useState } from 'react';
import type { Method } from './types.ts';

// The cart lives in localStorage, so a refresh doesn't lose it.
export type Cart = Record<number, number>; // menu item id -> qty

const CART_KEY = 'cart';

export function useCart() {
  const [cart, setCart] = useState<Cart>(() => {
    try {
      return JSON.parse(localStorage.getItem(CART_KEY) ?? '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart]);
  const change = (id: number, delta: number) =>
    setCart((c) => {
      const next = { ...c, [id]: Math.max(0, Math.min(99, (c[id] ?? 0) + delta)) };
      if (!next[id]) delete next[id];
      return next;
    });
  return { cart, change, clear: () => setCart({}) };
}

// Where to send the food, remembered on this phone for next time.
export interface Delivery { method: Method; building: string; floor: string; room: string; phone: string; name: string }

export function savedDelivery(): Delivery {
  const blank: Delivery = { method: 'delivery', building: '', floor: '', room: '', phone: '', name: '' };
  try {
    return { ...blank, ...JSON.parse(localStorage.getItem('delivery') ?? '{}') };
  } catch {
    return blank;
  }
}

export function saveDelivery(d: Delivery) {
  localStorage.setItem('delivery', JSON.stringify(d));
}

// Orders this phone has placed, so the menu page can link back to them.
export interface MyOrder { id: number; token: string; shop: string; at: number }

export function myOrders(): MyOrder[] {
  try {
    const all: MyOrder[] = JSON.parse(localStorage.getItem('myOrders') ?? '[]');
    return all.filter((o) => Date.now() - o.at < 12 * 60 * 60 * 1000);
  } catch {
    return [];
  }
}

export function rememberOrder(o: MyOrder) {
  localStorage.setItem('myOrders', JSON.stringify([o, ...myOrders()].slice(0, 10)));
}
