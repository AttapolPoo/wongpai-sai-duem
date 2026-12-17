export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'เชื่อมต่อไม่ได้ กรุณาลองใหม่', res.status);
  return data as T;
}

/** Satang -> "฿1,234" (or "฿12.50" when there are satang). */
export function baht(satang: number): string {
  const v = satang / 100;
  return '฿' + v.toLocaleString('th-TH', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

export function clock(ms: number | null): string {
  return ms ? new Date(ms).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '';
}

/**
 * Subscribes to a Server-Sent Events stream and keeps it alive. EventSource only retries by itself
 * after a dropped connection; it gives up for good on an error reply (e.g. 502 while the shop
 * restarts), and phones cut it while the customer is in their bank app. So: reconnect after an
 * error, and whenever the page comes back to the screen or online. Each stream starts with the
 * current state, so a fresh connection catches up on whatever was missed.
 */
export function listen(path: string, handlers: Record<string, (data: any) => void>): () => void {
  let es: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = 1000;
  let stopped = false;

  function open() {
    clearTimeout(retry);
    es?.close();
    if (stopped) return;
    const src = (es = new EventSource('/api' + path));
    for (const [event, fn] of Object.entries(handlers)) {
      src.addEventListener(event, (e) => {
        wait = 1000;
        fn((e as MessageEvent).data ? JSON.parse((e as MessageEvent).data) : null);
      });
    }
    src.onerror = () => {
      if (src.readyState !== EventSource.CLOSED) return; // the browser is already retrying
      retry = setTimeout(open, wait);
      wait = Math.min(wait * 2, 15_000);
    };
  }

  const back = () => {
    if (document.visibilityState === 'visible') open();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
  window.addEventListener('online', back);
  open();

  return () => {
    stopped = true;
    clearTimeout(retry);
    es?.close();
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('pageshow', back);
    window.removeEventListener('online', back);
  };
}
