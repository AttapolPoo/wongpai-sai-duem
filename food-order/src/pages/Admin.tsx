import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, baht } from '../lib/api.ts';
import { Icon } from '../lib/icons.tsx';
import type { Category, MenuItem } from '../lib/types.ts';
import { StaffGate, StaffNav } from './Staff.tsx';

type Tab = 'menu' | 'tables' | 'settings';

export function AdminPage() {
  return (
    <StaffGate>
      <Admin />
    </StaffGate>
  );
}

function Admin() {
  const [tab, setTab] = useState<Tab>('menu');
  const [summary, setSummary] = useState({ orders: 0, revenue: 0 });
  useEffect(() => {
    document.title = 'จัดการร้าน';
    api('/staff/summary').then(setSummary).catch(() => {});
  }, []);
  return (
    <div className="staff">
      <StaffNav title="จัดการร้าน" />
      <main className="staff-main">
        <div className="stats no-print">
          <div className="card stat"><span className="small muted">ออเดอร์ที่จ่ายแล้ววันนี้</span><b>{summary.orders}</b></div>
          <div className="card stat"><span className="small muted">ยอดขายวันนี้</span><b>{baht(summary.revenue)}</b></div>
        </div>
        <div className="tabs no-print" role="tablist">
          {(
            [
              ['menu', 'เมนูอาหาร'],
              ['tables', 'โต๊ะ & QR'],
              ['settings', 'ตั้งค่าร้าน'],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`btn btn-sm ${tab === k ? 'btn-dark' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'menu' && <MenuAdmin />}
        {tab === 'tables' && <TablesAdmin />}
        {tab === 'settings' && <SettingsAdmin />}
      </main>
    </div>
  );
}

// ---------- menu ----------

const emptyForm = { id: 0, name: '', description: '', price: '', categoryId: '', sort: '0' };

function MenuAdmin() {
  const [cats, setCats] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [newCat, setNewCat] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [problem, setProblem] = useState('');

  const load = () =>
    api<{ categories: Category[]; items: MenuItem[] }>('/staff/menu').then((d) => {
      setCats(d.categories);
      setItems(d.items);
    });
  useEffect(() => void load(), []);

  const run = async (fn: () => Promise<unknown>) => {
    setProblem('');
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    }
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...form, price: Number(form.price), categoryId: form.categoryId || null };
    const ok = await run(() => (form.id ? api(`/staff/menu/${form.id}`, { method: 'PUT', body }) : api('/staff/menu', { body })));
    if (ok) setForm(emptyForm);
  }

  function edit(i: MenuItem) {
    setForm({ id: i.id, name: i.name, description: i.description, price: String(i.price / 100), categoryId: i.categoryId ? String(i.categoryId) : '', sort: String(i.sort) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function upload(id: number, file?: File) {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    void run(() => api(`/staff/menu/${id}/image`, { form }));
  }

  const visible = items.filter((i) => showArchived || !i.archived);

  return (
    <div className="stack" style={{ gap: 16 }}>
      <form className="card stack" style={{ padding: 16 }} onSubmit={save}>
        <h2 style={{ fontSize: 18 }}>{form.id ? 'แก้ไขเมนู' : 'เพิ่มเมนูใหม่'}</h2>
        <div className="form-grid">
          <label className="field"><span>ชื่อเมนู</span><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="field"><span>ราคา (บาท)</span><input className="input" required type="number" min="0" step="0.25" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
          <label className="field">
            <span>หมวดหมู่</span>
            <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">ไม่ระบุ</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span>ลำดับ</span><input className="input" type="number" value={form.sort} onChange={(e) => setForm({ ...form, sort: e.target.value })} /></label>
        </div>
        <label className="field"><span>คำอธิบายสั้นๆ</span><input className="input" placeholder="เช่น เผ็ดกลาง, ทาน 2 คน" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <div className="row">
          <button className="btn btn-primary">{form.id ? 'บันทึก' : 'เพิ่มเมนู'}</button>
          {form.id > 0 && <button type="button" className="btn btn-ghost" onClick={() => setForm(emptyForm)}>ยกเลิกแก้ไข</button>}
        </div>
      </form>
      {problem && <p className="error" role="alert">{problem}</p>}

      <section className="card stack" style={{ padding: 16 }}>
        <h2 style={{ fontSize: 18 }}>หมวดหมู่</h2>
        {cats.map((c) => (
          <CategoryRow key={c.id} cat={c} onSave={(name, sort) => run(() => api(`/staff/categories/${c.id}`, { method: 'PUT', body: { name, sort } }))} onDelete={() => confirm(`ลบหมวด "${c.name}"? เมนูในหมวดจะย้ายไป "อื่นๆ"`) && run(() => api(`/staff/categories/${c.id}`, { method: 'DELETE' }))} />
        ))}
        <form className="row" onSubmit={(e) => { e.preventDefault(); void run(() => api('/staff/categories', { body: { name: newCat, sort: cats.length + 1 } })).then((ok) => ok && setNewCat('')); }}>
          <label className="sr-only" htmlFor="newcat">ชื่อหมวดใหม่</label>
          <input id="newcat" className="input" placeholder="ชื่อหมวดใหม่" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
          <button className="btn" disabled={!newCat.trim()}>เพิ่มหมวด</button>
        </form>
      </section>

      <section className="stack" style={{ gap: 8 }}>
        <div className="spread">
          <h2 style={{ fontSize: 18 }}>เมนูทั้งหมด ({items.filter((i) => !i.archived).length})</h2>
          <label className="switch"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />แสดงเมนูที่ซ่อนไว้</label>
        </div>
        {visible.map((i) => (
          <div key={i.id} className="card menu-row" style={{ opacity: i.archived ? 0.55 : 1 }}>
            <label className="thumb" title="เปลี่ยนรูป">
              {i.image ? <img src={i.image} alt="" /> : <span className="center">{Icon.image(20)}<br />ใส่รูป</span>}
              <input type="file" accept="image/*" className="sr-only" aria-label={`รูปของ ${i.name}`} onChange={(e) => upload(i.id, e.target.files?.[0])} />
            </label>
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{i.name}</div>
              <div className="small muted">{cats.find((c) => c.id === i.categoryId)?.name ?? 'อื่นๆ'} · {baht(i.price)}{i.description ? ` · ${i.description}` : ''}</div>
            </div>
            <label className="switch">
              <input type="checkbox" checked={i.available} onChange={(e) => {
                const available = e.target.checked;
                setItems((all) => all.map((x) => (x.id === i.id ? { ...x, available } : x))); // flip right away
                void run(() => api(`/staff/menu/${i.id}/flags`, { body: { available } }));
              }} />
              {i.available ? 'มีขาย' : 'หมด'}
            </label>
            <button className="btn btn-sm" onClick={() => edit(i)}>แก้ไข</button>
            <button className="btn btn-sm btn-ghost" onClick={() => void run(() => api(`/staff/menu/${i.id}/flags`, { body: { archived: !i.archived } }))}>
              {i.archived ? 'แสดงอีกครั้ง' : 'ซ่อน'}
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}

function CategoryRow({ cat, onSave, onDelete }: { cat: Category; onSave: (name: string, sort: number) => void; onDelete: () => void }) {
  const [name, setName] = useState(cat.name);
  return (
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <label className="sr-only" htmlFor={`cat${cat.id}`}>ชื่อหมวด</label>
      <input id={`cat${cat.id}`} className="input" style={{ flex: '1 1 160px' }} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn btn-sm" disabled={name === cat.name || !name.trim()} onClick={() => onSave(name, cat.sort)}>บันทึก</button>
      <button className="btn btn-sm btn-ghost" onClick={onDelete}>ลบ</button>
    </div>
  );
}

// ---------- tables ----------

interface Table { id: number; label: string; code: string }

function TablesAdmin() {
  const [tables, setTables] = useState<Table[]>([]);
  const [label, setLabel] = useState('');
  const [shopName, setShopName] = useState('');
  const [problem, setProblem] = useState('');
  const load = () => api<{ tables: Table[] }>('/staff/tables').then((d) => setTables(d.tables));
  useEffect(() => {
    void load();
    api('/staff/settings').then((s) => setShopName(s.shopName));
  }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setProblem('');
    try {
      await fn();
      await load();
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card stack no-print" style={{ padding: 16 }}>
        <form className="row" style={{ flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); void run(() => api('/staff/tables', { body: { label } })).then(() => setLabel('')); }}>
          <label className="sr-only" htmlFor="tlabel">ชื่อโต๊ะ</label>
          <input id="tlabel" className="input" style={{ flex: '1 1 160px' }} placeholder="ชื่อ/เลขโต๊ะ เช่น 7 หรือ VIP" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className="btn" disabled={!label.trim()}>เพิ่มโต๊ะ</button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>พิมพ์ป้าย QR ทั้งหมด</button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>
          QR ชี้ไปที่ {location.origin} ถ้าจะให้ลูกค้าใช้จากเน็ตมือถือ ต้องเปิดหน้านี้จากโดเมนจริงของร้านก่อนพิมพ์
        </p>
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
      <div className="qr-grid">
        {tables.map((t) => (
          <TableSign key={t.id} table={t} shopName={shopName}
            onNewCode={() => confirm(`สร้าง QR ใหม่ให้โต๊ะ ${t.label}? ป้ายเดิมจะใช้ไม่ได้`) && run(() => api(`/staff/tables/${t.id}/new-code`, { method: 'POST' }))}
            onDelete={() => confirm(`ลบโต๊ะ ${t.label}?`) && run(() => api(`/staff/tables/${t.id}`, { method: 'DELETE' }))} />
        ))}
      </div>
    </div>
  );
}

function TableSign({ table, shopName, onNewCode, onDelete }: { table: Table; shopName: string; onNewCode: () => void; onDelete: () => void }) {
  const url = `${location.origin}/t/${table.code}`;
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [url]);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="qr-sign">
        <span className="small">{shopName}</span>
        <b style={{ fontFamily: 'var(--display)', fontSize: 22 }}>สแกนเพื่อสั่งอาหาร</b>
        <div className="qr-box">
          <div role="img" aria-label={`QR โต๊ะ ${table.label}`} dangerouslySetInnerHTML={{ __html: svg }} />
          <b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>โต๊ะ {table.label}</b>
        </div>
        <span className="small">สแกน · สั่ง · จ่าย PromptPay · รอแจ้งเตือน</span>
      </div>
      <div className="row no-print" style={{ flexWrap: 'wrap', gap: 6 }}>
        <a className="btn btn-sm" href={url} target="_blank" rel="noreferrer">เปิดลิงก์</a>
        <button className="btn btn-sm btn-ghost" onClick={onNewCode}>สร้าง QR ใหม่</button>
        <button className="btn btn-sm btn-ghost" onClick={onDelete}>ลบ</button>
      </div>
    </div>
  );
}

// ---------- settings ----------

function SettingsAdmin() {
  const [s, setS] = useState({ shopName: '', promptPayId: '' });
  const [msg, setMsg] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => void api('/staff/settings').then(setS), []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setProblem('');
    try {
      await api('/staff/settings', { method: 'PUT', body: s });
      setMsg('บันทึกแล้ว');
    } catch (err) {
      setProblem((err as Error).message);
    }
  }
  return (
    <form className="card stack" style={{ padding: 16, maxWidth: 560 }} onSubmit={save}>
      <label className="field"><span>ชื่อร้าน</span><input className="input" required value={s.shopName} onChange={(e) => setS({ ...s, shopName: e.target.value })} /></label>
      <label className="field">
        <span>PromptPay (เบอร์มือถือ หรือเลขบัตร/เลขผู้เสียภาษี)</span>
        <input className="input" inputMode="numeric" placeholder="0812345678" value={s.promptPayId} onChange={(e) => setS({ ...s, promptPayId: e.target.value })} />
      </label>
      <p className="small muted" style={{ margin: 0 }}>เงินจะเข้าบัญชีที่ผูกกับ PromptPay นี้ ทดลองสแกนจ่ายเองก่อนเปิดใช้จริง ถ้าเว้นว่าง ลูกค้าจะเห็น "ชำระที่เคาน์เตอร์"</p>
      {problem && <p className="error" role="alert">{problem}</p>}
      {msg && <p className="pill pill-green" role="status" style={{ alignSelf: 'start' }}>{msg}</p>}
      <button className="btn btn-primary" style={{ alignSelf: 'start' }}>บันทึก</button>
    </form>
  );
}
