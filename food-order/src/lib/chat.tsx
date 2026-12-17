import { useEffect, useRef, useState } from 'react';
import { clock } from './api.ts';
import { Icon } from './icons.tsx';
import type { Message, Order } from './types.ts';

type Side = Message['from'];

// How many of the other side's messages this phone has already seen, per order.
const KEY = 'chat-seen';
function seenMap(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Messages from the other side that this device has not looked at yet. */
export function unread(o: Order, me: Side): number {
  const theirs = o.messages.filter((m) => m.from !== me).length;
  return Math.max(0, theirs - (seenMap()[`${me}:${o.id}`] ?? 0));
}

export function markSeen(o: Order, me: Side): void {
  const map = seenMap();
  map[`${me}:${o.id}`] = o.messages.filter((m) => m.from !== me).length;
  localStorage.setItem(KEY, JSON.stringify(map));
}

/** The conversation about one order, with a box to write; `quick` are one-tap replies. */
export function ChatBox({ order, me, onSend, quick = [], disabled }: {
  order: Order;
  me: Side;
  onSend: (text: string) => Promise<void>;
  quick?: { label: string; text: string }[];
  disabled?: string; // why writing is not possible
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const them = me === 'shop' ? 'ลูกค้า' : 'ร้าน';

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
    markSeen(order, me);
  }, [order, me]);

  async function send(msg: string) {
    if (!msg.trim() || busy) return;
    setBusy(true);
    setProblem('');
    try {
      await onSend(msg.trim());
      setText('');
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-list" ref={list} aria-live="polite" aria-label={`ข้อความกับ${them}`}>
        {order.messages.length === 0 && <p className="small muted center" style={{ margin: 8 }}>ยังไม่มีข้อความ</p>}
        {order.messages.map((m, i) => (
          <div key={i} className={`bubble ${m.from === me ? 'mine' : 'theirs'}`}>
            <span className="sr-only">{m.from === me ? 'คุณ' : them}: </span>
            {m.text}
            <small>{m.from === me ? '' : `${them} · `}{clock(m.at)}</small>
          </div>
        ))}
      </div>
      {disabled ? (
        <p className="small muted center" style={{ margin: 0 }}>{disabled}</p>
      ) : (
        <>
          {quick.length > 0 && (
            <div className="chat-quick">
              {quick.map((q) => (
                <button key={q.label} type="button" className="btn btn-sm" title={q.text} disabled={busy} onClick={() => send(q.text)}>{q.label}</button>
              ))}
            </div>
          )}
          <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <label className="sr-only" htmlFor={`chat-${order.id}`}>พิมพ์ข้อความถึง{them}</label>
            <input id={`chat-${order.id}`} className="input" value={text} maxLength={500} placeholder={`พิมพ์ข้อความถึง${them}…`}
              onChange={(e) => setText(e.target.value)} enterKeyHint="send" autoComplete="off" />
            <button className="btn btn-primary" disabled={busy || !text.trim()} aria-label="ส่ง">{Icon.send()}</button>
          </form>
        </>
      )}
      {problem && <p className="error" role="alert" style={{ margin: 0 }}>{problem}</p>}
    </div>
  );
}
