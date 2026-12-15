import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, baht } from '../lib/api.ts';
import { useCart, rememberOrder } from '../lib/cart.ts';
import { unlockAudio } from '../lib/alert.ts';
import { Icon } from '../lib/icons.tsx';
import { Loading, Problem, Stepper, useTableMenu } from './Menu.tsx';

export function CartPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { data, error } = useTableMenu(code);
  const { cart, change, clear } = useCart(code);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');

  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;

  const lines = data.items.filter((i) => cart[i.id] && i.available).map((i) => ({ ...i, qty: cart[i.id] }));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * l.price, 0);

  async function submit() {
    unlockAudio(); // lets the order page ring later
    setSending(true);
    setProblem('');
    try {
      const { id, token } = await api<{ id: number; token: string }>('/orders', {
        body: { table: code, items: lines.map((l) => ({ id: l.id, qty: l.qty })), note },
      });
      rememberOrder({ id, token, table: code, at: Date.now() });
      clear();
      navigate(`/o/${id}?token=${token}`, { replace: true });
    } catch (e) {
      setProblem((e as Error).message);
      setSending(false);
    }
  }

  return (
    <div className="phone">
      <header className="row" style={{ padding: '16px 16px 8px' }}>
        <Link to={`/t/${code}`} className="btn icon-btn" aria-label="กลับไปเมนู">{Icon.back()}</Link>
        <h1 style={{ fontSize: 22, flex: 1 }}>ตะกร้าของฉัน</h1>
        <span className="pill pill-dark" style={{ fontSize: 13 }}>โต๊ะ {data.table}</span>
      </header>

      <main className="stack" style={{ padding: '8px 16px 24px', gap: 16 }}>
        {lines.length === 0 ? (
          <div className="card empty stack" style={{ alignItems: 'center' }}>
            <span>ตะกร้ายังว่างอยู่</span>
            <Link className="btn" to={`/t/${code}`}>เลือกเมนู</Link>
          </div>
        ) : (
          <section className="card" style={{ padding: '4px 16px' }} aria-label="รายการที่เลือก">
            {lines.map((l) => (
              <div key={l.id} className="line" style={{ alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{l.name}</div>
                  <div className="small muted">{baht(l.price)} × {l.qty} = {baht(l.price * l.qty)}</div>
                </div>
                <Stepper qty={l.qty} onChange={(d) => change(l.id, d)} name={l.name} />
              </div>
            ))}
          </section>
        )}

        <label className="field">
          <span>หมายเหตุถึงครัว</span>
          <textarea className="input" rows={2} maxLength={300} placeholder="เช่น เผ็ดน้อย, ไม่ใส่ผักชี, แยกน้ำแข็ง" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        <section className="stack" style={{ gap: 8 }}>
          <h2 style={{ fontSize: 14, fontFamily: 'var(--font)' }}>วิธีชำระเงิน</h2>
          <div className="pay-option">
            <span className="pp-logo">{Icon.qr()}</span>
            <span style={{ flex: 1 }}>
              <b>{data.shop.promptPayReady ? 'PromptPay QR' : 'ชำระที่เคาน์เตอร์'}</b>
              <br />
              <span className="small muted">
                {data.shop.promptPayReady ? 'สแกนจ่ายผ่านแอปธนาคารใดก็ได้' : 'ร้านยังไม่ได้ตั้งค่า PromptPay'}
              </span>
            </span>
          </div>
        </section>
        {problem && <p className="error" role="alert">{problem}</p>}
      </main>

      <div className="bottom-bar stack" style={{ gap: 8, background: '#fff', borderRadius: '24px 24px 0 0' }}>
        <div className="spread small muted"><span>ค่าอาหาร ({count} รายการ)</span><span>{baht(total)}</span></div>
        <div className="spread">
          <b>ยอดรวม</b>
          <span className="price" style={{ fontSize: 26 }}>{baht(total)}</span>
        </div>
        <button className="btn btn-primary btn-block" disabled={lines.length === 0 || sending} onClick={submit}>
          {sending ? 'กำลังส่งออเดอร์…' : 'ยืนยันสั่ง และชำระเงิน'}
        </button>
      </div>
    </div>
  );
}
