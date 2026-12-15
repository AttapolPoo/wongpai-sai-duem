import { useEffect, useState } from 'react';

// The cart lives in localStorage per table, so a refresh doesn't lose it.
export type Cart = Record<number, number>; // menu item id -> qty

const key = (table: string) => `cart:${table}`;

export function useCart(table: string) {
  const [cart, setCart] = useState<Cart>(() => {
    try {
      return JSON.parse(localStorage.getItem(key(table)) ?? '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    localStorage.setItem(key(table), JSON.stringify(cart));
  }, [table, cart]);
  const change = (id: number, delta: number) =>
    setCart((c) => {
      const next = { ...c, [id]: Math.max(0, Math.min(99, (c[id] ?? 0) + delta)) };
      if (!next[id]) delete next[id];
      return next;
    });
  return { cart, change, clear: () => setCart({}) };
}

// Orders this phone has placed, so the menu page can link back to them.
export interface MyOrder { id: number; token: string; table: string; at: number }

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
