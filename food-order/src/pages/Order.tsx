import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import QRCode from 'qrcode';
import { api, baht, clock, listen } from '../lib/api.ts';
import { audioReady, askNotificationPermission, chime, flashTitle, notify, unlockAudio, vibrate } from '../lib/alert.ts';
import { myOrders } from '../lib/cart.ts';
import { Icon } from '../lib/icons.tsx';
import { ChatBox } from '../lib/chat.tsx';
import { where, type Order, type Shop } from '../lib/types.ts';
import { Loading, Problem } from './Menu.tsx';

export function OrderPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [order, setOrder] = useState<Order | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [promptPay, setPromptPay] = useState<string | null>(null);
  const [payQr, setPayQr] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [alertsOn, setAlertsOn] = useState(audioReady());
  const lastStatus = useRef<string | null>(null);
  const shopSaid = useRef(0); // messages from the shop already on screen
  const [chatOpen, setChatOpen] = useState(false);
  const chatRef = useRef<HTMLElement>(null);
  const q = `token=${encodeURIComponent(token)}`;

  useEffect(() => {
    api<{ order: Order; promptPay: string | null; payQr: string | null; shop: Shop }>(`/orders/${id}?${q}`)
      .then((d) => {
        setOrder(d.order);
        setShop(d.shop);
        setPromptPay(d.promptPay);
        setPayQr(d.payQr);
        lastStatus.current = d.order.status;
        shopSaid.current = d.order.messages.filter((m) => m.from === 'shop').length;
      })
      .catch((e) => setError(e.message));
    // Live updates from the kitchen.
    return listen(`/orders/${id}/events?${q}`, {
      order: (o: Order) => {
        const before = lastStatus.current;
        lastStatus.current = o.status;
        setOrder(o);
        const fromShop = o.messages.filter((m) => m.from === 'shop').length;
        if (fromShop > shopSaid.current) {
          // The shop wrote (e.g. the slip shows the wrong amount): make sure they see it.
          chime(2);
          vibrate([200, 100, 200]);
          notify('ข้อความจากร้าน', o.messages.at(-1)!.text);
          flashTitle('💬 ข้อความจากร้าน');
          setChatOpen(true);
          setTimeout(() => chatRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
        }
        shopSaid.current = fromShop;
        if (o.status === 'ready' && before && before !== 'ready') {
          chime(3);
          vibrate();
          const title = o.method === 'pickup' ? 'อาหารพร้อมให้มารับแล้ว!' : 'อาหารกำลังไปส่ง!';
          notify(title, `ออเดอร์ #${o.number} · ${where(o)}`);
          flashTitle(`🔔 ${title}`);
        }
      },
    });
  }, [id, q]);

  if (error) return <Problem text={error} />;
  if (!order || !shop) return <Loading />;

  const shopCode = myOrders().find((o) => o.id === order.id)?.shop;
  const pickup = order.method === 'pickup';

  async function enableAlerts() {
    unlockAudio();
    await askNotificationPermission();
    chime(1);
    setAlertsOn(true);
  }

  return (
    <div className="phone">
      <header className="spread" style={{ padding: '20px 20px 8px' }}>
        <div>
          <span className="small muted">ออเดอร์ #{order.number} · {where(order)}</span>
          <h1 style={{ fontSize: 22 }}>{order.status === 'pending_payment' ? 'ชำระเงิน' : 'สถานะอาหารของคุณ'}</h1>
        </div>
        {order.status !== 'pending_payment' && order.status !== 'cancelled' && (
          order.pay === 'cash' && order.status !== 'served'
            ? <span className="pill pill-amber">จ่ายเงินสด {baht(order.total)}</span>
            : <span className="pill pill-green">ชำระแล้ว</span>
        )}
      </header>

      <main className="stack" style={{ padding: '8px 20px 24px', gap: 16 }}>
        {order.status === 'pending_payment' && (
          <PaySection order={order} promptPay={promptPay} payQr={payQr} token={token} onChange={setOrder} />
        )}

        {order.status === 'ready' && (
          <section className="ready-banner" role="alert">
            <span className="bell">{pickup ? Icon.bell() : Icon.scooter()}</span>
            <h2 style={{ fontSize: 26 }}>{pickup ? 'อาหารพร้อมให้มารับแล้ว!' : 'อาหารกำลังไปส่ง!'}</h2>
            <p style={{ margin: 0 }}>
              {pickup ? (shop.pickupPlace ? `มารับได้ที่ ${shop.pickupPlace}` : 'มารับได้เลย') : `กำลังนำไปส่งที่ ${where(order)} รอรับหน้าห้องได้เลย`}
            </p>
          </section>
        )}
        {(order.status === 'paid' || order.status === 'cooking') && (
          <section className="card wait-card" aria-live="polite">
            <span className="small muted">{order.status === 'paid' ? 'ร้านได้รับออเดอร์แล้ว' : 'ครัวกำลังทำอาหารของคุณ'}</span>
            <span className="wait-big">{order.status === 'paid' ? 'รอคิวทำอาหาร' : 'กำลังทำ…'}</span>
          </section>
        )}
        {order.pay === 'cash' && ['paid', 'cooking', 'ready'].includes(order.status) && (
          <p className="row small" style={{ margin: 0, justifyContent: 'center' }}>
            {Icon.cash(18)} เตรียมเงินสด {baht(order.total)} ไว้{pickup ? 'ตอนมารับ' : 'ตอนไปส่งถึงห้อง'}
          </p>
        )}
        {order.status === 'served' && (
          <section className="card wait-card">
            <span className="wait-big" style={{ color: 'var(--green)' }}>ทานให้อร่อยนะครับ</span>
            <span className="small muted">{pickup ? 'รับแล้ว' : 'ส่งถึงแล้ว'}เมื่อ {clock(order.servedAt)}</span>
          </section>
        )}
        {order.status === 'cancelled' && <p className="error">ออเดอร์นี้ถูกยกเลิก กรุณาติดต่อร้าน</p>}

        {(chatOpen || order.messages.length > 0) ? (
          <section ref={chatRef} className="card stack" style={{ padding: 14, gap: 8 }} aria-label="ข้อความกับร้าน">
            <h2 className="row" style={{ fontSize: 16, gap: 6 }}>{Icon.chat()} ข้อความกับร้าน</h2>
            <ChatBox order={order} me="customer"
              disabled={['served', 'cancelled'].includes(order.status) ? 'ออเดอร์นี้ปิดแล้ว ถ้ามีปัญหาโทรหาร้านได้เลย' : undefined}
              onSend={async (text) => setOrder((await api<{ order: Order }>(`/orders/${order.id}/messages?${q}`, { body: { text } })).order)} />
          </section>
        ) : !['served', 'cancelled'].includes(order.status) && (
          <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'center' }} onClick={() => setChatOpen(true)}>{Icon.chat()} ส่งข้อความถึงร้าน</button>
        )}

        {order.status !== 'cancelled' && <Steps order={order} />}

        <section className="stack" style={{ gap: 6, fontSize: 14, padding: '0 4px' }} aria-label="รายการอาหาร">
          {order.items.map((it, i) => (
            <div key={i} className="spread"><span>{it.qty}× {it.name}</span><span>{baht(it.price * it.qty)}</span></div>
          ))}
          {order.note && <div className="muted">หมายเหตุ: {order.note}</div>}
          <div className="spread" style={{ fontWeight: 600, paddingTop: 4 }}><span>รวม</span><span>{baht(order.total)}</span></div>
        </section>
      </main>

      <div className="bottom-bar stack" style={{ gap: 10 }}>
        {order.status !== 'served' && order.status !== 'cancelled' && (
          alertsOn ? (
            <p className="row small muted" style={{ margin: 0, justifyContent: 'center' }}>
              {Icon.sound(16)} เปิดหน้านี้ไว้ จะมีเสียงและสั่นเตือนเมื่อ{pickup ? 'อาหารพร้อมให้มารับ' : 'อาหารออกไปส่ง'}
            </p>
          ) : (
            <button className="btn btn-dark btn-block" onClick={enableAlerts}>{Icon.bell(20)} {pickup ? 'เปิดเสียงเตือนเมื่ออาหารพร้อม' : 'เปิดเสียงเตือนเมื่ออาหารออกไปส่ง'}</button>
          )
        )}
        {shopCode && <Link className="btn btn-block" to={`/s/${shopCode}`}>สั่งเพิ่ม</Link>}
      </div>
    </div>
  );
}

function Steps({ order }: { order: Order }) {
  const s = order.status;
  const rank = { pending_payment: 0, paid: 1, cooking: 2, ready: 3, served: 4, cancelled: -1 }[s];
  const steps = [
    order.pay === 'cash'
      ? { label: 'ร้านได้รับออเดอร์ (จ่ายเงินสด)', at: order.createdAt, done: rank >= 1 }
      : { label: 'ชำระเงินแล้ว', at: order.paidAt, done: rank >= 1 },
    { label: 'ครัวกำลังทำ', at: order.cookingAt, done: rank >= 2 },
    { label: order.method === 'pickup' ? 'พร้อมให้มารับ' : 'กำลังไปส่ง', at: order.readyAt, done: rank >= 3 },
    { label: order.method === 'pickup' ? 'รับแล้ว' : 'ส่งถึงแล้ว', at: order.servedAt, done: rank >= 4 },
  ];
  const current = steps.findIndex((x) => !x.done);
  return (
    <ol className="card steps" aria-label="ขั้นตอน">
      {steps.map((st, i) => (
        <li key={st.label} aria-current={i === current ? 'step' : undefined}>
          <span className={`dot${st.done ? ' done' : i === current ? ' now' : ''}`}>{st.done && Icon.check()}</span>
          <span style={{ flex: 1, fontWeight: i === current ? 600 : 400 }}>{st.label}</span>
          <span className="small muted">{st.done ? clock(st.at) : i === current ? 'รอ…' : ''}</span>
        </li>
      ))}
    </ol>
  );
}

function PaySection({ order, promptPay, payQr, token, onChange }: {
  order: Order; promptPay: string | null; payQr: string | null; token: string; onChange: (o: Order) => void;
}) {
  const [svg, setSvg] = useState('');
  const [busy, setBusy] = useState<'' | 'slip' | 'cash'>('');
  const [problem, setProblem] = useState('');
  const check = order.slipCheck;

  useEffect(() => {
    // A real picture (not SVG) so a long press offers "Save to Photos".
    if (promptPay) QRCode.toDataURL(promptPay, { margin: 1, width: 600, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [promptPay]);

  /**
   * Opens the phone's share sheet with the QR picture: "Save Image" puts it straight into Photos /
   * Gallery, and bank apps that take pictures show up there too. Falls back to a download.
   */
  async function saveQr() {
    const url = payQr ?? (promptPay ? await QRCode.toDataURL(promptPay, { margin: 2, width: 600 }) : null);
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1] || 'png';
      const file = new File([blob], `qr-${order.number}.${ext}`, { type: blob.type || 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `QR จ่ายเงิน ${baht(order.total)}` });
        return;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // they closed the share sheet
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr-${order.number}.png`;
    a.click();
  }

  const q = `token=${encodeURIComponent(token)}`;

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy('slip');
    setProblem('');
    const form = new FormData();
    form.append('file', file);
    try {
      const { order: o } = await api<{ order: Order }>(`/orders/${order.id}/slip?${q}`, { form });
      onChange(o);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function payCash() {
    const when = order.method === 'pickup' ? 'ตอนมารับ' : 'ตอนไปส่ง';
    if (!confirm(`เปลี่ยนเป็นจ่ายเงินสด ${baht(order.total)} ${when}?`)) return;
    setBusy('cash');
    setProblem('');
    try {
      const { order: o } = await api<{ order: Order }>(`/orders/${order.id}/cash?${q}`, { body: {} });
      onChange(o);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  // PromptPay was switched off after this order was placed: nothing to scan.
  if (!promptPay && !payQr)
    return (
      <section className="card wait-card">
        <span className="wait-big">{baht(order.total)}</span>
        <span className="muted">ร้านยังไม่ได้ตั้ง PromptPay</span>
        <button className="btn btn-primary" disabled={!!busy} onClick={payCash}>{Icon.cash(20)} จ่ายเงินสดแทน</button>
        {problem && <p className="error" role="alert">{problem}</p>}
      </section>
    );

  return (
    <>
      <section className="card pp-card">
        <header>PromptPay</header>
        {payQr ? (
          <img className="pp-qr" src={payQr} alt="QR รับเงินของร้าน" style={{ objectFit: 'contain' }} />
        ) : (
          svg && <img className="pp-qr" src={svg} alt="QR code PromptPay สำหรับชำระเงิน" />
        )}
        <span className="small muted">{payQr ? 'พิมพ์ยอดนี้ในแอปธนาคาร' : 'ยอดที่ต้องชำระ'}</span>
        <span className="amount">{baht(order.total)}</span>
        <ol className="small muted pay-howto">
          <li>กด "บันทึก QR" แล้วเลือก "บันทึกรูปภาพ" (หรือกดค้างที่รูป QR)</li>
          <li>เปิดแอปธนาคารไหนก็ได้ → "สแกน" → เลือกรูปจากอัลบั้ม{payQr && ` แล้วใส่ยอด ${baht(order.total)}`}</li>
          <li>โอนเสร็จ กด "แนบสลิป" แล้วเลือกรูปสลิปที่แอปธนาคารบันทึกไว้</li>
          <li>ระบบตรวจสลิปกับธนาคาร แล้วร้านยืนยันยอดเงินเข้า ครัวจะเริ่มทำทันที</li>
        </ol>
      </section>
      <div className="row">
        <button className="btn" style={{ flex: 1 }} onClick={saveQr}>{Icon.download()} บันทึก QR</button>
        <label className={`btn btn-primary${busy ? ' disabled' : ''}`} style={{ flex: 1 }}>
          {Icon.image()} {busy === 'slip' ? 'กำลังตรวจสลิป…' : check ? 'แนบสลิปใหม่' : 'แนบสลิป'}
          <input type="file" accept="image/*" className="sr-only" disabled={!!busy}
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
      {check && (
        <p className={check.result === 'rejected' ? 'error' : 'center small'} role={check.result === 'rejected' ? 'alert' : undefined}
          style={check.result === 'rejected' ? undefined : { margin: 0, color: 'var(--green-ink)' }} aria-live="polite">
          {check.result === 'rejected'
            ? `สลิปไม่ผ่าน: ${check.reason}`
            : check.result === 'ok'
              ? 'สลิปผ่านการตรวจแล้ว รอร้านยืนยันยอดเงินเข้าสักครู่ หน้านี้จะเปลี่ยนเองเมื่อยืนยันแล้ว'
              : `ได้รับสลิปแล้ว ${check.reason} หน้านี้จะเปลี่ยนเองเมื่อยืนยันแล้ว`}
        </p>
      )}
      <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={payCash} style={{ alignSelf: 'center' }}>
        {Icon.cash(18)} เปลี่ยนเป็นจ่ายเงินสด
      </button>
    </>
  );
}
