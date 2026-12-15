import { Link } from 'react-router';
import { Icon } from '../lib/icons.tsx';
import { myOrders } from '../lib/cart.ts';

/** Shown when someone opens the site without the shop link. Says nothing about the shop on purpose. */
export function Home() {
  const last = myOrders()[0];
  return (
    <main className="phone phone-pad stack" style={{ justifyContent: 'center', paddingBottom: 40 }}>
      <div className="center stack" style={{ alignItems: 'center' }}>
        <span className="pp-logo" style={{ background: 'var(--accent)', width: 64, height: 64, borderRadius: 18 }}>{Icon.bag(32)}</span>
        <h1 style={{ fontSize: 26 }}>เปิดจากลิงก์ที่ได้รับ</h1>
        <p className="muted" style={{ margin: 0 }}>หน้าสั่งอาหารเปิดได้เฉพาะจากลิงก์ที่ร้านส่งให้</p>
      </div>
      {last && (
        <>
          <Link className="my-order" to={`/o/${last.id}?token=${last.token}`}>
            <span>ดูออเดอร์ล่าสุดของคุณ</span>
            <span aria-hidden="true">→</span>
          </Link>
          <Link className="btn btn-block" to={`/s/${last.shop}`}>สั่งอีกครั้ง</Link>
        </>
      )}
    </main>
  );
}
