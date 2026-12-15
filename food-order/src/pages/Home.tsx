import { Link } from 'react-router';
import { Icon } from '../lib/icons.tsx';
import { myOrders } from '../lib/cart.ts';

/** Shown when someone opens the site without a table QR. */
export function Home() {
  const last = myOrders()[0];
  return (
    <main className="phone phone-pad stack" style={{ justifyContent: 'center', paddingBottom: 40 }}>
      <div className="center stack" style={{ alignItems: 'center' }}>
        <span className="pp-logo" style={{ background: 'var(--accent)', width: 64, height: 64, borderRadius: 18 }}>{Icon.qr(32)}</span>
        <h1 style={{ fontSize: 26 }}>สแกน QR ที่โต๊ะเพื่อสั่งอาหาร</h1>
        <p className="muted" style={{ margin: 0 }}>QR อยู่บนป้ายที่โต๊ะของคุณ</p>
      </div>
      {last && (
        <Link className="my-order" to={`/o/${last.id}?token=${last.token}`}>
          <span>ดูออเดอร์ล่าสุดของคุณ</span>
          <span aria-hidden="true">→</span>
        </Link>
      )}
      <p className="center small muted" style={{ marginTop: 32 }}>
        พนักงาน: <Link to="/kitchen">จอครัว</Link> · <Link to="/admin">จัดการร้าน</Link>
      </p>
    </main>
  );
}
