import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, baht } from '../lib/api.ts';
import { useCart, myOrders } from '../lib/cart.ts';
import { Icon } from '../lib/icons.tsx';
import type { Category, MenuItem, Shop } from '../lib/types.ts';

export interface TableMenu {
  table: string;
  shop: Shop;
  categories: Category[];
  items: MenuItem[];
}

export function useTableMenu(code: string) {
  const [data, setData] = useState<TableMenu | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<TableMenu>(`/tables/${encodeURIComponent(code)}`)
      .then((d) => {
        setData(d);
        document.title = `${d.shop.name} · โต๊ะ ${d.table}`;
      })
      .catch((e) => setError(e.message));
  }, [code]);
  return { data, error };
}

export function Stepper({ qty, onChange, name }: { qty: number; onChange: (d: number) => void; name: string }) {
  if (qty === 0)
    return (
      <button className="add" onClick={() => onChange(1)} aria-label={`เพิ่ม ${name} ลงตะกร้า`}>
        +
      </button>
    );
  return (
    <div className="stepper">
      <button onClick={() => onChange(-1)} aria-label={`ลด ${name}`}>−</button>
      <output aria-live="polite">{qty}</output>
      <button className="plus" onClick={() => onChange(1)} aria-label={`เพิ่ม ${name}`}>+</button>
    </div>
  );
}

export function MenuPage() {
  const { code = '' } = useParams();
  const { data, error } = useTableMenu(code);
  const { cart, change } = useCart(code);
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState<number | null>(null);
  const activeOrder = myOrders().find((o) => o.table === code);

  const groups = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const items = data.items.filter((i) => !q || i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q));
    const cats: { id: number | null; name: string }[] = [...data.categories, { id: null, name: 'อื่นๆ' }];
    return cats
      .map((c) => ({ ...c, items: items.filter((i) => i.categoryId === c.id || (c.id === null && !data.categories.some((k) => k.id === i.categoryId))) }))
      .filter((g) => g.items.length > 0);
  }, [data, query]);

  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;

  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const total = data.items.reduce((sum, i) => sum + (cart[i.id] ?? 0) * i.price, 0);

  const jump = (id: number | null) => {
    setActiveCat(id);
    document.getElementById(`cat-${id ?? 'other'}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="phone">
      <header className="phone-pad stack" style={{ gap: 14 }}>
        <div className="shop-head">
          <div>
            <span className="small muted">ยินดีต้อนรับสู่</span>
            <h1 style={{ fontSize: 26 }}>{data.shop.name}</h1>
          </div>
          <div className="table-badge" aria-label={`โต๊ะ ${data.table}`}>
            <small>โต๊ะ</small>
            <b>{data.table}</b>
          </div>
        </div>
        {activeOrder && (
          <Link className="my-order" to={`/o/${activeOrder.id}?token=${activeOrder.token}`}>
            <span>ดูสถานะออเดอร์ของคุณ</span>
            <span aria-hidden="true">→</span>
          </Link>
        )}
        <label className="search">
          {Icon.search()}
          <span className="sr-only">ค้นหาเมนู</span>
          <input type="search" placeholder="ค้นหาเมนู" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {!query && groups.length > 1 && (
          <nav className="chips noscroll" aria-label="หมวดหมู่">
            {groups.map((g) => (
              <button key={g.id ?? 'other'} className="chip" aria-pressed={activeCat === g.id} onClick={() => jump(g.id)}>
                {g.name}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="phone-pad stack" style={{ paddingBottom: 24 }}>
        {groups.length === 0 && <p className="empty">ไม่พบเมนูที่ค้นหา</p>}
        {groups.map((g) => (
          <section key={g.id ?? 'other'} className="stack" aria-labelledby={`cat-${g.id ?? 'other'}`}>
            <h2 className="cat-title" id={`cat-${g.id ?? 'other'}`}>{g.name}</h2>
            {g.items.map((item) => (
              <article key={item.id} className={`card item${item.available ? '' : ' soldout'}`}>
                {item.image ? (
                  <img className="thumb" src={item.image} alt="" loading="lazy" />
                ) : (
                  <div className="thumb">{Icon.dish()}</div>
                )}
                <div className="item-body">
                  <h3 className="item-name" style={{ fontFamily: 'var(--font)' }}>{item.name}</h3>
                  {item.description && <p className="small muted" style={{ margin: 0 }}>{item.description}</p>}
                  <div className="spread" style={{ marginTop: 'auto' }}>
                    <span className="price">{baht(item.price)}</span>
                    {item.available ? (
                      <Stepper qty={cart[item.id] ?? 0} onChange={(d) => change(item.id, d)} name={item.name} />
                    ) : (
                      <span className="pill pill-muted">หมด</span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </section>
        ))}
      </main>

      {count > 0 && (
        <div className="bottom-bar">
          <Link className="cart-btn" to={`/t/${code}/cart`}>
            <span className="row">
              <span className="cart-count">{count}</span>
              ดูตะกร้า
            </span>
            <span className="price" style={{ fontSize: 18 }}>{baht(total)}</span>
          </Link>
        </div>
      )}
    </div>
  );
}

export function Loading() {
  return <p className="empty" style={{ paddingTop: 80 }}>กำลังโหลด…</p>;
}

export function Problem({ text }: { text: string }) {
  return (
    <main className="phone phone-pad stack" style={{ justifyContent: 'center' }}>
      <p className="error center">{text}</p>
    </main>
  );
}
