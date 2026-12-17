import { useEffect, useRef, useState } from 'react';
import { api, baht, clock, listen } from '../lib/api.ts';
import { audioReady, chime, unlockAudio } from '../lib/alert.ts';
import { Icon } from '../lib/icons.tsx';
import { ChatBox, unread } from '../lib/chat.tsx';
import { where, type Order, type OrderStatus } from '../lib/types.ts';
import { StaffGate, StaffNav } from './Staff.tsx';

const LATE_MINUTES = 15;

export function KitchenPage() {
  return (
    <StaffGate>
      <Kitchen />
    </StaffGate>
  );
}

function Kitchen() {
  const [orders, setOrders] = useState<Map<number, Order>>(new Map());
  const [summary, setSummary] = useState({ orders: 0, revenue: 0 });
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [sound, setSound] = useState(audioReady());
  const [, tick] = useState(0);
  const [slipFor, setSlipFor] = useState<Order | null>(null);
  const [problem, setProblem] = useState('');
  const known = useRef<Map<number, Order>>(new Map());
  const soundRef = useRef(sound);
  soundRef.current = sound;

  useEffect(() => {
    document.title = 'จอครัว';
    const load = () =>
      api<{ orders: Order[]; summary: typeof summary }>('/staff/orders').then((d) => {
        const m = new Map(d.orders.map((o) => [o.id, o]));
        known.current = m;
        setOrders(m);
        setSummary(d.summary);
      });
    const stop = listen('/staff/events', {
      hello: () => void load(), // first connect and every reconnect: catch up
      order: (o: Order) => {
        const before = known.current.get(o.id);
        // Ring for a new order, when a slip arrives or passes its check, and for a customer's message.
        const newMessage = !!before && o.messages.length > before.messages.length && o.messages.at(-1)?.from === 'customer';
        if (!before || newMessage || (before.slipCheck?.at !== o.slipCheck?.at && o.slipCheck?.result !== 'rejected') || (!before.hasSlip && o.hasSlip)) {
          if (soundRef.current) chime(2);
          setFresh((f) => new Set(f).add(o.id));
          setTimeout(() => setFresh((f) => { const n = new Set(f); n.delete(o.id); return n; }), 4000);
        }
        known.current = new Map(known.current).set(o.id, o);
        setOrders(known.current);
        if (before?.status !== o.status) api('/staff/summary').then(setSummary).catch(() => {});
      },
    });
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);

  async function move(o: Order, status: OrderStatus) {
    setProblem('');
    try {
      const { order } = await api<{ order: Order }>(`/staff/orders/${o.id}/status`, { body: { status } });
      known.current = new Map(known.current).set(order.id, order);
      setOrders(known.current);
      setSlipFor(null);
    } catch (e) {
      setProblem((e as Error).message);
      // This screen was behind (e.g. another phone already changed it): show what is true now.
      api<{ orders: Order[] }>('/staff/orders').then((d) => {
        known.current = new Map(d.orders.map((x) => [x.id, x]));
        setOrders(known.current);
        setSlipFor(null);
      }).catch(() => {});
    }
  }

  function toggleSound() {
    if (!sound) {
      unlockAudio();
      chime(1);
    }
    setSound(!sound);
  }

  const all = [...orders.values()];
  const lanes: { key: string; title: string; color: string; statuses: OrderStatus[] }[] = [
    { key: 'new', title: 'ออเดอร์ใหม่', color: 'var(--accent)', statuses: ['pending_payment', 'paid'] },
    { key: 'cooking', title: 'กำลังทำ', color: 'var(--amber)', statuses: ['cooking'] },
    { key: 'ready', title: 'กำลังไปส่ง / รอมารับ', color: 'var(--green)', statuses: ['ready'] },
  ];

  return (
    <div className="staff">
      <StaffNav title="ครัว">
        <span className="small muted">วันนี้ {summary.orders} ออเดอร์ · {baht(summary.revenue)}</span>
        <button className={`btn btn-sm ${sound ? '' : 'btn-primary'}`} onClick={toggleSound} aria-pressed={sound}>
          {sound ? Icon.sound() : Icon.mute()} {sound ? 'เสียงเตือน: เปิด' : 'แตะเพื่อเปิดเสียงเตือน'}
        </button>
      </StaffNav>
      <main className="staff-main">
        {problem && <p className="error" role="alert" style={{ marginBottom: 12 }}>{problem}</p>}
        <div className="board">
          {lanes.map((lane) => {
            const list = all.filter((o) => lane.statuses.includes(o.status));
            return (
              <section key={lane.key} className="lane" aria-label={lane.title}>
                <h2>
                  <span className="lane-dot" style={{ background: lane.color }} />
                  {lane.title}
                  <span className="count">{list.length}</span>
                </h2>
                {list.length === 0 && <p className="empty">ไม่มีออเดอร์</p>}
                {list.map((o) => (
                  <Ticket key={o.id} order={o} fresh={fresh.has(o.id)} onMove={move} onSlip={() => setSlipFor(o)} />
                ))}
              </section>
            );
          })}
        </div>
      </main>
      {slipFor && <SlipModal order={orders.get(slipFor.id) ?? slipFor} onClose={() => setSlipFor(null)} onMove={move} />}
    </div>
  );
}

function Ticket({ order: o, fresh, onMove, onSlip }: { order: Order; fresh: boolean; onMove: (o: Order, s: OrderStatus) => void; onSlip: () => void }) {
  const started = o.paidAt ?? o.createdAt;
  const minutes = Math.floor((Date.now() - started) / 60000);
  const late = minutes >= LATE_MINUTES && (o.status === 'paid' || o.status === 'cooking');
  const cls = `ticket ${o.status === 'cooking' ? 'cooking' : o.status === 'ready' ? 'ready' : ''}${fresh ? ' fresh' : ''}`;
  return (
    <article className={cls} aria-label={`ออเดอร์ ${o.number} ${where(o)}`}>
      <div className="row" style={{ gap: 12 }}>
        <span className="ticket-table">
          <small>{o.method === 'pickup' ? 'มารับ' : o.building ? `ตึก ${o.building}` : 'ห้อง'}</small>
          <b>{o.room || (o.method === 'pickup' ? Icon.bag(22) : '?')}</b>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>#{o.number} · {o.method === 'pickup' ? 'มารับเอง' : 'ส่งถึงห้อง'}</div>
          <div className="small">{where(o)}</div>
          <a className="small row" style={{ gap: 4 }} href={`tel:${o.phone}`}>{Icon.phone(14)} {o.phone}</a>
          <div className={`small ${late ? 'late' : 'muted'}`}>
            {o.status === 'ready' ? `แจ้งลูกค้าแล้ว ${clock(o.readyAt)}` : `${minutes < 1 ? 'เมื่อสักครู่' : `${minutes} นาทีที่แล้ว`}${late ? ' · ช้า' : ''}`}
          </div>
        </div>
        {o.status === 'pending_payment' ? (
          <span className="pill pill-amber">{o.slipCheck?.result === 'rejected' ? 'สลิปไม่ผ่าน' : o.slipCheck?.result === 'ok' ? 'สลิปผ่าน · รอยืนยันเงินเข้า' : o.hasSlip ? 'มีสลิป รอร้านตรวจ' : 'รอโอน'}</span>
        ) : o.pay === 'cash' ? (
          <span className="pill pill-amber">{o.status === 'served' ? 'เก็บเงินสดแล้ว' : `เก็บเงินสด ${baht(o.total)}`}</span>
        ) : (
          <span className="pill pill-green">โอนแล้ว</span>
        )}
      </div>
      <ul>
        {o.items.map((it, i) => (
          <li key={i}><b>{it.qty}×</b><span>{it.name}</span></li>
        ))}
      </ul>
      {o.note && <p className="note">หมายเหตุ: {o.note}</p>}
      {o.messages.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          {Icon.chat(14)} {o.messages.at(-1)!.from === 'customer' ? 'ลูกค้า' : 'ร้าน'}: {o.messages.at(-1)!.text}
        </p>
      )}
      {o.status === 'pending_payment' && <button className="btn btn-amber" onClick={onSlip}>{o.hasSlip ? 'ดูสลิป / ยืนยันรับเงิน' : 'เช็คยอด / ยืนยันรับเงิน'}</button>}
      <button className="btn btn-sm btn-ghost" onClick={onSlip}>
        {Icon.chat()} แชทกับลูกค้า{unread(o, 'shop') > 0 && <span className="badge" aria-label="ข้อความใหม่">{unread(o, 'shop')}</span>}
      </button>
      {o.status === 'paid' && <button className="btn btn-dark" onClick={() => onMove(o, 'cooking')}>เริ่มทำ</button>}
      {o.status === 'cooking' && (
        <button className="btn btn-green" onClick={() => onMove(o, 'ready')}>
          {o.method === 'pickup' ? 'ทำเสร็จ · แจ้งให้มารับ' : 'ทำเสร็จ · ออกไปส่ง'}
        </button>
      )}
      {o.status === 'ready' && (
        <button className="btn btn-soft-green" onClick={() => onMove(o, 'served')}>
          {o.method === 'pickup' ? 'ลูกค้ารับแล้ว' : 'ส่งถึงแล้ว'}{o.pay === 'cash' ? ` · เก็บเงิน ${baht(o.total)} แล้ว` : ''}
        </button>
      )}
    </article>
  );
}

function SlipModal({ order, onClose, onMove }: { order: Order; onClose: () => void; onMove: (o: Order, s: OrderStatus) => void }) {
  const [opened] = useState(() => Date.now()); // cache-buster, fixed while the dialog is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`ออเดอร์ ${order.number}`} onClick={(e) => e.stopPropagation()}>
        <div className="spread">
          <h2 style={{ fontSize: 20 }}>#{order.number} · {where(order)}</h2>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>ปิด</button>
        </div>
        <div className="spread"><span className="muted">ยอดที่ต้องได้รับ</span><span className="amount" style={{ fontSize: 28 }}>{baht(order.total)}</span></div>
        {order.status === 'pending_payment' && <>
        {order.hasSlip ? (
          <img src={`/api/staff/orders/${order.id}/slip?v=${opened}`} alt="สลิปโอนเงินจากลูกค้า" />
        ) : (
          <p className="empty card">
            ลูกค้ายังไม่ได้แนบสลิป
            <br />เปิดแอปธนาคารของร้าน ดูว่ามีเงินเข้า {baht(order.total)} หรือยัง
          </p>
        )}
        {order.slipCheck && (
          <p className={order.slipCheck.result === 'rejected' ? 'error' : 'small'} style={{ margin: 0 }}>
            ผลตรวจอัตโนมัติ: {order.slipCheck.reason}
            {order.slipCheck.sender && <><br />โอนจาก: {order.slipCheck.sender}</>}
          </p>
        )}
        <p className="small muted" style={{ margin: 0 }}>ตรวจยอดเงินเข้าในแอปธนาคารของร้านก่อนยืนยัน</p>
        <button className="btn btn-green btn-block" onClick={() => onMove(order, 'paid')}>ได้รับเงินแล้ว · ส่งเข้าครัว</button>
        </>}
        <section className="stack" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <h3 className="row" style={{ fontSize: 16, gap: 6 }}>{Icon.chat()} แชทกับลูกค้า</h3>
          <ChatBox order={order} me="shop" onSend={(text) => send(order, text)} quick={quickReplies(order)} />
        </section>
        {order.status === 'pending_payment' && <button className="btn btn-ghost" onClick={() => confirm('ยกเลิกออเดอร์นี้?') && onMove(order, 'cancelled')}>ยกเลิกออเดอร์</button>}
      </div>
    </div>
  );
}

async function send(order: Order, text: string) {
  await api(`/staff/orders/${order.id}/messages`, { body: { text } });
}

/** One-tap replies for the usual problems: a short button label, and the message it sends. */
function quickReplies(o: Order): { label: string; text: string }[] {
  if (o.status === 'pending_payment')
    return [
      { label: 'ยอดไม่ตรง', text: `ยอดในสลิปไม่ตรงครับ ยอดที่ต้องโอนคือ ${baht(o.total)} รบกวนโอนส่วนที่ขาดแล้วแนบสลิปใหม่ครับ` },
      { label: 'ยังไม่เห็นเงินเข้า', text: 'ยังไม่เห็นเงินเข้าบัญชีร้านครับ รบกวนเช็คอีกครั้ง' },
      { label: 'สลิปไม่ชัด', text: 'สลิปไม่ชัด รบกวนแนบสลิปใหม่ครับ' },
    ];
  const cooking = { label: 'กำลังทำ', text: 'กำลังทำให้นะครับ' };
  return o.method === 'pickup'
    ? [cooking, { label: 'มารับได้แล้ว', text: 'พร้อมแล้ว มารับได้เลยครับ' }]
    : [cooking, { label: 'กำลังไปส่ง', text: 'กำลังไปส่งครับ' }, { label: 'ถึงหน้าห้องแล้ว', text: 'ถึงหน้าห้องแล้วครับ' }];
}
