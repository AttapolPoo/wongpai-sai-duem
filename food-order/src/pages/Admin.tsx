import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, baht } from '../lib/api.ts';
import { Icon } from '../lib/icons.tsx';
import type { Category, MenuItem } from '../lib/types.ts';
import { StaffGate, StaffNav } from './Staff.tsx';

type Tab = 'menu' | 'link' | 'settings';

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
              ['link', 'ลิงก์ร้าน & QR'],
              ['settings', 'ตั้งค่าร้าน'],
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`btn btn-sm ${tab === k ? 'btn-dark' : ''}`} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'menu' && <MenuAdmin />}
        {tab === 'link' && <LinkAdmin />}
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
  const [formErrors, setFormErrors] = useState<{ name?: string; price?: string }>({});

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
    const errs: { name?: string; price?: string } = {};
    if (!form.name.trim()) errs.name = 'กรุณาใส่ชื่อเมนู';
    const price = Number(form.price);
    if (!form.price.trim()) errs.price = 'กรุณาใส่ราคา';
    else if (!Number.isFinite(price) || price <= 0) errs.price = 'ราคาต้องมากกว่า 0 บาท';
    setFormErrors(errs);
    if (errs.name || errs.price) {
      document.getElementById(errs.name ? 'm-name' : 'm-price')?.focus();
      return;
    }
    const body = { ...form, price: Number(form.price), categoryId: form.categoryId || null };
    const ok = await run(() => (form.id ? api(`/staff/menu/${form.id}`, { method: 'PUT', body }) : api('/staff/menu', { body })));
    if (ok) setForm(emptyForm);
  }

  function remove(i: MenuItem) {
    if (!confirm(`ลบเมนู "${i.name}" ถาวร? ลบแล้วกู้คืนไม่ได้ (ถ้าแค่ไม่อยากให้ลูกค้าเห็น ใช้ปุ่ม "ซ่อน" แทน)`)) return;
    if (form.id === i.id) setForm(emptyForm);
    void run(() => api(`/staff/menu/${i.id}`, { method: 'DELETE' }));
  }

  function edit(i: MenuItem) {
    setFormErrors({});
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
      <form className="card stack" style={{ padding: 16 }} onSubmit={save} noValidate>
        <h2 style={{ fontSize: 18 }}>{form.id ? 'แก้ไขเมนู' : 'เพิ่มเมนูใหม่'}</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="m-name">ชื่อเมนู *</label>
            <input id="m-name" className="input" maxLength={120} aria-invalid={formErrors.name ? true : undefined} aria-describedby={formErrors.name ? 'm-name-err' : undefined} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {formErrors.name && <span id="m-name-err" className="field-error" role="alert">{formErrors.name}</span>}
          </div>
          <div className="field">
            <label htmlFor="m-price">ราคา (บาท) *</label>
            <input id="m-price" className="input" type="number" min="0" step="0.25" inputMode="decimal" aria-invalid={formErrors.price ? true : undefined} aria-describedby={formErrors.price ? 'm-price-err' : undefined} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
            {formErrors.price && <span id="m-price-err" className="field-error" role="alert">{formErrors.price}</span>}
          </div>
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
          {form.id > 0 && <button type="button" className="btn btn-ghost" onClick={() => { setForm(emptyForm); setFormErrors({}); }}>ยกเลิกแก้ไข</button>}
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
            {i.image && (
              <button className="btn btn-sm btn-ghost" onClick={() => confirm(`ลบรูปของ "${i.name}"?`) && void run(() => api(`/staff/menu/${i.id}/image`, { method: 'DELETE' }))}>
                ลบรูป
              </button>
            )}
            <button className="btn btn-sm btn-ghost danger" onClick={() => remove(i)}>ลบเมนู</button>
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

// ---------- shop link ----------

function LinkAdmin() {
  const [code, setCode] = useState('');
  const [shopName, setShopName] = useState('');
  const [svg, setSvg] = useState('');
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState('');
  const [base, setBase] = useState(location.origin);
  const url = code ? `${base}/s/${code}` : '';
  useEffect(() => {
    api<{ code: string; publicUrl: string | null }>('/staff/link').then((d) => {
      setCode(d.code);
      if (d.publicUrl) setBase(d.publicUrl);
    });
    api('/staff/settings').then((s) => setShopName(s.shopName));
  }, []);
  useEffect(() => {
    if (url) QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [url]);

  async function copy() {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function renew() {
    if (!confirm('สร้างลิงก์ใหม่? ลิงก์เดิมและ QR เดิมจะใช้ไม่ได้ทันที ต้องส่งลิงก์ใหม่ให้ลูกค้าอีกครั้ง')) return;
    setProblem('');
    try {
      setCode((await api<{ code: string }>('/staff/link/new-code', { method: 'POST' })).code);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  return (
    <div className="stack" style={{ gap: 16, maxWidth: 560 }}>
      <div className="card stack no-print" style={{ padding: 16 }}>
        <h2 style={{ fontSize: 18 }}>ลิงก์ลับของร้าน</h2>
        <p className="small muted" style={{ margin: 0 }}>
          คนที่มีลิงก์นี้เท่านั้นที่เห็นเมนูและสั่งได้ ส่งในกลุ่ม LINE ของคอนโด หรือให้สแกน QR ด้านล่าง
          ถ้าลิงก์หลุดออกไปนอกคอนโด กด "สร้างลิงก์ใหม่" ลิงก์เดิมจะใช้ไม่ได้ทันที
        </p>
        <label className="sr-only" htmlFor="shoplink">ลิงก์ร้าน</label>
        <input id="shoplink" className="input" readOnly value={url} onFocus={(e) => e.target.select()} />
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={copy} disabled={!url}>{copied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</button>
          <a className="btn" href={url} target="_blank" rel="noreferrer">เปิดลิงก์</a>
          <button type="button" className="btn" onClick={() => window.print()}>พิมพ์ป้าย QR</button>
          <button type="button" className="btn btn-ghost" onClick={renew}>สร้างลิงก์ใหม่</button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          ลิงก์ชี้ไปที่ {base} ถ้าจะให้ลูกค้าใช้จากเน็ตมือถือ ต้องเป็นโดเมนจริงของร้าน (เปิดร้านด้วย start-shop.ps1 จะตั้งให้เอง)
        </p>
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
      <div className="qr-sign" style={{ maxWidth: 320 }}>
        <img className="logo" src="/logo.svg" alt="" />
        <b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{shopName}</b>
        <b style={{ fontFamily: 'var(--display)', fontSize: 22 }}>สแกนเพื่อสั่งอาหาร</b>
        <div className="qr-box">
          <div role="img" aria-label="QR ลิงก์ร้าน" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
        <span className="small">ปังเย็นผลไม้ · ส่งถึงห้อง หรือมารับเอง</span>
      </div>
    </div>
  );
}

// ---------- settings ----------

function SettingsAdmin() {
  const [s, setS] = useState({ shopName: '', promptPayId: '', buildings: [] as string[], pickupPlace: '' });
  const [buildingText, setBuildingText] = useState('');
  const [msg, setMsg] = useState('');
  const [problem, setProblem] = useState('');
  const [testQr, setTestQr] = useState<string | null>(null);
  const [base, setBase] = useState(location.origin);
  const [slipCheck, setSlipCheck] = useState(false);
  const [payQr, setPayQr] = useState<string | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const load = () =>
    api<typeof s & { testQr: string | null; slipCheckReady: boolean; payQr: string | null; publicUrl: string | null }>('/staff/settings').then(
      ({ testQr, slipCheckReady, payQr, publicUrl, ...d }) => {
        if (publicUrl) setBase(publicUrl);
        setS(d);
        setBuildingText(d.buildings.join(', '));
        setSlipCheck(slipCheckReady);
        setTestQr(testQr);
        setPayQr(payQr);
      },
    );
  async function uploadQr(file: File | undefined) {
    if (!file) return;
    setQrBusy(true);
    setProblem('');
    const form = new FormData();
    form.append('file', file);
    try {
      await api('/staff/settings/pay-qr', { form });
      await load();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setQrBusy(false);
    }
  }
  async function removeQr() {
    if (!confirm('ลบรูป QR รับเงินของร้าน?')) return;
    await api('/staff/settings/pay-qr', { method: 'DELETE' });
    await load();
  }
  useEffect(() => {
    load();
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setProblem('');
    try {
      const list = buildingText.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
      await api('/staff/settings', { method: 'PUT', body: { ...s, buildings: list } });
      await load();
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
      <p className="small muted" style={{ margin: 0 }}>เงินจะเข้าบัญชีที่ผูกกับ PromptPay นี้ ระบบจะสร้าง QR ที่ใส่ยอดให้ลูกค้าอัตโนมัติ ถ้าเว้นว่างและไม่มีรูป QR ด้านล่าง ลูกค้าจะจ่ายได้แค่เงินสด</p>

      <div className="field">
        <span>รูป QR รับเงินของร้าน (จากแอปธนาคาร)</span>
        {payQr ? (
          <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
            <img src={payQr} alt="QR รับเงินของร้าน" style={{ width: 140, borderRadius: 12, border: '1px solid var(--line)', background: '#fff' }} />
            <div className="stack" style={{ gap: 8 }}>
              <label className={`btn btn-sm${qrBusy ? ' disabled' : ''}`}>
                {Icon.image()} เปลี่ยนรูป
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { uploadQr(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <button type="button" className="btn btn-sm danger" onClick={removeQr}>ลบรูป</button>
            </div>
          </div>
        ) : (
          <label className={`btn${qrBusy ? ' disabled' : ''}`} style={{ alignSelf: 'start' }}>
            {Icon.image()} {qrBusy ? 'กำลังอัปโหลด…' : 'อัปโหลดรูป QR'}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { uploadQr(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        )}
        <span className="small muted">
          เปิดแอปธนาคาร → "รับเงิน" / "QR รับเงิน" แล้วบันทึกรูป QR มาอัปโหลดที่นี่ ถ้ามีรูปนี้ ลูกค้าจะเห็นรูปนี้แทน QR ที่ระบบสร้าง
          และต้องพิมพ์ยอดเงินเองในแอปธนาคาร (หน้าจ่ายเงินจะบอกยอดตัวใหญ่ให้)
        </span>
      </div>
      <label className="field">
        <span>ตึกในคอนโด (คั่นด้วยจุลภาค)</span>
        <input className="input" placeholder="เช่น A, B, C" value={buildingText} onChange={(e) => setBuildingText(e.target.value)} />
      </label>
      <p className="small muted" style={{ margin: 0 }}>ลูกค้าที่เลือก "ส่งถึงห้อง" ต้องเลือกตึกจากรายการนี้ ถ้าเว้นว่าง ลูกค้าจะใส่แค่ชั้นกับเลขห้อง</p>
      <label className="field">
        <span>จุดรับอาหาร (สำหรับลูกค้าที่มารับเอง)</span>
        <input className="input" maxLength={120} placeholder="เช่น ล็อบบี้ตึก A ข้างตู้จดหมาย" value={s.pickupPlace} onChange={(e) => setS({ ...s, pickupPlace: e.target.value })} />
      </label>
      {problem && <p className="error" role="alert">{problem}</p>}
      {msg && <p className="pill pill-green" role="status" style={{ alignSelf: 'start' }}>{msg}</p>}
      <button className="btn btn-primary" style={{ alignSelf: 'start' }}>บันทึก</button>

      <section className="stack" style={{ gap: 12, borderTop: '1px solid var(--line)', paddingTop: 16 }} aria-label="QR สำหรับร้าน">
        <h2 style={{ fontSize: 16, fontFamily: 'var(--font)' }}>QR สำหรับร้าน</h2>
        <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
          <QrBox payload={`${base}/admin`} title="เปิดหน้าจัดการร้านบนมือถือ" how="สแกนด้วยกล้องมือถือ" />
          <QrBox payload={`${base}/kitchen`} title="เปิดจอครัวบนมือถือ" how="สแกนด้วยกล้องมือถือ" />
          {!payQr && testQr && <QrBox payload={testQr} title="ตรวจบัญชี PromptPay (฿1)" how="สแกนด้วยแอปธนาคาร" />}
        </div>
        {/^https?:\/\/(localhost|127\.)/.test(base) && (
          <p className="error" style={{ margin: 0 }}>หน้านี้เปิดจาก localhost มือถือจะเปิด QR สองอันแรกไม่ได้ ให้เปิดร้านด้วย start-shop.ps1 หรือเปิดหน้านี้จากลิงก์ของร้าน</p>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          ตรวจบัญชี PromptPay: เปิดแอปธนาคาร → สแกน จะขึ้นหน้ายืนยันโอน ฿1 ดูว่า<b>ชื่อผู้รับเป็นบัญชีของร้าน</b> แล้วกดยกเลิกได้
          (ถ้าสแกนด้วยกล้องมือถือจะไม่ขึ้นอะไร เพราะเป็น QR สำหรับแอปธนาคาร)
          {payQr && ' · ตอนนี้ใช้รูป QR ที่อัปโหลดไว้ ลองสแกนรูปนั้นด้วยแอปธนาคารแทน'}
          {!payQr && !testQr && ' · ยังไม่ได้ใส่เลข PromptPay ลูกค้าจะจ่ายได้แค่เงินสด'}
        </p>
        <p className="small" style={{ margin: 0 }}>
          ตรวจสลิปอัตโนมัติ: {slipCheck ? <b style={{ color: 'var(--green-ink)' }}>เปิดอยู่ (EasySlip)</b> : <b>ปิดอยู่</b>}
          {!slipCheck && <span className="muted"> · ร้านดูสลิปและเช็คเงินเข้าในแอปธนาคารเอง (ใส่ EASYSLIP_API_KEY ใน .env เพื่อเปิด)</span>}
        </p>
      </section>
    </form>
  );
}

/** A QR code with a title and how to scan it, for the shop's own phones. */
function QrBox({ payload, title, how }: { payload: string; title: string; how: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    QRCode.toString(payload, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [payload]);
  return (
    <figure className="stack" style={{ gap: 4, margin: 0, width: 170, alignItems: 'center', textAlign: 'center' }}>
      <div className="pp-qr" style={{ width: 160 }} role="img" aria-label={`QR ${title}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption className="small"><b>{title}</b><br /><span className="muted">{how}</span></figcaption>
    </figure>
  );
}
