import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { api, ApiError } from '../lib/api.ts';

/** Shows its children only after the staff PIN has been entered on this device. */
export function StaffGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('/staff/me')
      .then(() => setState('in'))
      .catch((e) => setState(e instanceof ApiError && e.status === 401 ? 'out' : 'in'));
  }, []);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api('/staff/login', { body: { pin } });
      setState('in');
    } catch (err) {
      setError((err as Error).message);
      setPin('');
    }
  }

  if (state === 'checking') return null;
  if (state === 'in') return <>{children}</>;
  return (
    <main className="phone phone-pad stack" style={{ justifyContent: 'center', maxWidth: 380 }}>
      <form className="card stack" style={{ padding: 24 }} onSubmit={login}>
        <h1 style={{ fontSize: 22 }}>สำหรับพนักงาน</h1>
        <label className="field">
          <span>PIN</span>
          <input className="input" type="password" inputMode="numeric" autoComplete="current-password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={!pin}>เข้าสู่ระบบ</button>
      </form>
    </main>
  );
}

export function StaffNav({ title, children }: { title: string; children?: ReactNode }) {
  const { pathname } = useLocation();
  async function logout() {
    await api('/staff/logout', { method: 'POST' });
    location.reload();
  }
  return (
    <nav className="staff-nav no-print" aria-label="เมนูพนักงาน">
      <img className="logo" src="/logo.svg" alt="" />
      <h1>{title}</h1>
      {children}
      <Link to="/kitchen" aria-current={pathname === '/kitchen' ? 'page' : undefined}>จอครัว</Link>
      <Link to="/admin" aria-current={pathname === '/admin' ? 'page' : undefined}>จัดการร้าน</Link>
      <button className="btn btn-ghost btn-sm" onClick={logout}>ออกจากระบบ</button>
    </nav>
  );
}
