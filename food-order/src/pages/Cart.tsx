import { cloneElement, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, baht } from '../lib/api.ts';
import { useCart, rememberOrder, savedDelivery, saveDelivery, type Delivery } from '../lib/cart.ts';
import { unlockAudio } from '../lib/alert.ts';
import { Icon } from '../lib/icons.tsx';
import { checkDelivery, type Errors } from '../lib/validate.ts';
import { Loading, Problem, Stepper, useShopMenu } from './Menu.tsx';

/** A form field with its error message under it, linked for screen readers. */
function Field({ id, label, error, hint, children, style }: {
  id: string; label: string; error?: string; hint?: string; children: React.ReactElement<any>; style?: React.CSSProperties;
}) {
  const describedBy = [error && `${id}-err`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  const control = cloneElement(children, { id, 'aria-invalid': error ? true : children.props['aria-invalid'], 'aria-describedby': describedBy });
  return (
    <div className="field" style={style}>
      <label htmlFor={id}>{label}</label>
      {control}
      {hint && <span id={`${id}-hint`} className="small muted">{hint}</span>}
      {error && <span id={`${id}-err`} className="field-error" role="alert">{error}</span>}
    </div>
  );
}

export function CartPage() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const { data, error } = useShopMenu(code);
  const { cart, change, clear } = useCart();
  const [d, setD] = useState<Delivery>(savedDelivery);
  const [note, setNote] = useState('');
  const [pay, setPay] = useState<'promptpay' | 'cash' | null>(null); // null = not chosen yet: PromptPay when the shop has it
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [tried, setTried] = useState(false); // show field errors only after the first "ยืนยันสั่ง"

  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;

  const lines = data.items.filter((i) => cart[i.id] && i.available).map((i) => ({ ...i, qty: cart[i.id] }));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.qty * l.price, 0);
  const buildings = data.shop.buildings;
  const set = (patch: Partial<Delivery>) => setD((x) => ({ ...x, ...patch }));
  const errors: Errors = tried ? checkDelivery(d, buildings) : {};
  const payment = data.shop.promptPayReady ? (pay ?? 'promptpay') : 'cash';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    const found = checkDelivery(d, buildings);
    const first = (['building', 'floor', 'room', 'name', 'phone'] as const).find((k) => found[k]);
    if (first) {
      setProblem('กรอกข้อมูลที่มีกรอบสีแดงให้ครบก่อนนะครับ');
      document.getElementById(`f-${first}`)?.focus();
      return;
    }
    unlockAudio(); // lets the order page ring later
    setSending(true);
    setProblem('');
    try {
      const { id, token } = await api<{ id: number; token: string }>('/orders', {
        body: { shop: code, customer: d, items: lines.map((l) => ({ id: l.id, qty: l.qty })), note, pay: payment },
      });
      saveDelivery(d);
      rememberOrder({ id, token, shop: code, at: Date.now() });
      clear();
      navigate(`/o/${id}?token=${token}`, { replace: true });
    } catch (err) {
      setProblem((err as Error).message);
      setSending(false);
    }
  }

  return (
    <form className="phone" onSubmit={submit} noValidate>
      <header className="row" style={{ padding: '16px 16px 8px' }}>
        <Link to={`/s/${code}`} className="btn icon-btn" aria-label="กลับไปเมนู">{Icon.back()}</Link>
        <h1 style={{ fontSize: 22, flex: 1 }}>ตะกร้าของฉัน</h1>
      </header>

      <main className="stack" style={{ padding: '8px 16px 24px', gap: 16 }}>
        {lines.length === 0 ? (
          <div className="card empty stack" style={{ alignItems: 'center' }}>
            <span>ตะกร้ายังว่างอยู่</span>
            <Link className="btn" to={`/s/${code}`}>เลือกเมนู</Link>
          </div>
        ) : (
          <section className="card" style={{ padding: '4px 16px' }} aria-label="รายการที่เลือก">
            {lines.map((l) => (
              <div key={l.id} className="line" style={{ alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{l.name}</div>
                  <div className="small muted">{baht(l.price)} × {l.qty} = {baht(l.price * l.qty)}</div>
                </div>
                <Stepper qty={l.qty} onChange={(n) => change(l.id, n)} name={l.name} />
              </div>
            ))}
          </section>
        )}

        <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>รับอาหารยังไง</legend>
          <div className="row" role="radiogroup">
            {([['delivery', 'ส่งถึงห้อง'], ['pickup', 'มารับเอง']] as const).map(([m, label]) => (
              <label key={m} className={`btn ${d.method === m ? 'btn-dark' : ''}`} style={{ flex: 1 }}>
                <input type="radio" name="method" className="sr-only" checked={d.method === m} onChange={() => set({ method: m })} />
                {m === 'delivery' ? Icon.scooter(20) : Icon.bag(20)} {label}
              </label>
            ))}
          </div>
          {d.method === 'pickup' && (
            <p className="small muted" style={{ margin: 0 }}>
              {data.shop.pickupPlace ? `จุดรับ: ${data.shop.pickupPlace}` : 'ร้านจะบอกจุดรับเมื่ออาหารพร้อม'} · จะมีเสียงเตือนเมื่ออาหารพร้อมให้มารับ
            </p>
          )}
        </fieldset>

        <section className="card stack" style={{ padding: 16, gap: 12 }} aria-label={d.method === 'delivery' ? 'ที่อยู่สำหรับส่ง' : 'ข้อมูลผู้รับ'}>
          {d.method === 'delivery' ? (
            <div className="row" style={{ alignItems: 'flex-start' }}>
              {buildings.length > 0 && (
                <Field id="f-building" label="ตึก *" error={errors.building} style={{ flex: 1 }}>
                  <select className="input" value={d.building} onChange={(e) => set({ building: e.target.value })}>
                    <option value="">เลือก</option>
                    {buildings.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </Field>
              )}
              <Field id="f-floor" label="ชั้น" error={errors.floor} style={{ flex: 1 }}>
                <input className="input" inputMode="numeric" maxLength={10} value={d.floor} onChange={(e) => set({ floor: e.target.value })} />
              </Field>
              <Field id="f-room" label="เลขห้อง *" error={errors.room} style={{ flex: 1.3 }}>
                <input className="input" maxLength={20} value={d.room} onChange={(e) => set({ room: e.target.value })} />
              </Field>
            </div>
          ) : (
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Field id="f-name" label="ชื่อเล่น" error={errors.name} style={{ flex: 1.4 }}>
                <input className="input" maxLength={40} autoComplete="nickname" value={d.name} onChange={(e) => set({ name: e.target.value })} />
              </Field>
              <Field id="f-room" label="เลขห้อง" style={{ flex: 1 }}>
                <input className="input" maxLength={20} aria-invalid={errors.name ? true : undefined} value={d.room} onChange={(e) => set({ room: e.target.value })} />
              </Field>
            </div>
          )}
          <Field id="f-phone" label="เบอร์โทร *" error={errors.phone}>
            <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="08x-xxx-xxxx" maxLength={14} value={d.phone} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
          <span className="small muted">ร้านจะโทรหาเฉพาะตอนไปส่งหรือมีปัญหากับออเดอร์ ข้อมูลนี้จำไว้ในเครื่องนี้สำหรับครั้งหน้า</span>
        </section>

        <label className="field">
          <span>หมายเหตุ</span>
          <textarea className="input" rows={2} maxLength={300}
            placeholder={d.method === 'delivery' ? 'เช่น เผ็ดน้อย, ไม่ใส่ผักชี, วางไว้หน้าห้อง' : 'เช่น เผ็ดน้อย, ไม่ใส่ผักชี'}
            value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>วิธีชำระเงิน</legend>
          {([
            ['promptpay', 'โอนผ่านแอปธนาคาร', 'PromptPay QR ทุกธนาคาร ไม่ต้องแนบสลิป'],
            ['cash', 'เงินสด', d.method === 'delivery' ? 'จ่ายตอนไปส่งถึงห้อง' : 'จ่ายตอนมารับ'],
          ] as const)
            .filter(([p]) => p === 'cash' || data.shop.promptPayReady)
            .map(([p, label, hint]) => (
              <label key={p} className={`pay-option${payment === p ? ' chosen' : ''}`}>
                <input type="radio" name="pay" className="sr-only" checked={payment === p} onChange={() => setPay(p)} />
                <span className="pp-logo">{p === 'promptpay' ? Icon.qr() : Icon.cash()}</span>
                <span style={{ flex: 1 }}>
                  <b>{label}</b>
                  <br />
                  <span className="small muted">{hint}</span>
                </span>
                <span className={`dot${payment === p ? ' done' : ''}`} aria-hidden="true">{payment === p && Icon.check()}</span>
              </label>
            ))}
        </fieldset>
        {problem && <p className="error" role="alert">{problem}</p>}
        <p className="small muted" style={{ margin: 0 }}>* ต้องกรอก</p>
      </main>

      <div className="bottom-bar stack" style={{ gap: 8, background: '#fff', borderRadius: '24px 24px 0 0' }}>
        <div className="spread small muted"><span>ค่าอาหาร ({count} รายการ)</span><span>{baht(total)}</span></div>
        {d.method === 'delivery' && <div className="spread small muted"><span>ค่าส่ง</span><span>ฟรี</span></div>}
        <div className="spread">
          <b>ยอดรวม</b>
          <span className="price" style={{ fontSize: 26 }}>{baht(total)}</span>
        </div>
        <button className="btn btn-primary btn-block" disabled={lines.length === 0 || sending}>
          {sending ? 'กำลังส่งออเดอร์…' : payment === 'promptpay' ? 'ยืนยันสั่ง และชำระเงิน' : 'ยืนยันสั่ง · จ่ายเงินสด'}
        </button>
      </div>
    </form>
  );
}
