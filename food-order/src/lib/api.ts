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

/** Subscribes to a Server-Sent Events stream; EventSource reconnects by itself. */
export function listen(path: string, handlers: Record<string, (data: any) => void>): () => void {
  const es = new EventSource('/api' + path);
  for (const [event, fn] of Object.entries(handlers)) {
    es.addEventListener(event, (e) => fn((e as MessageEvent).data ? JSON.parse((e as MessageEvent).data) : null));
  }
  return () => es.close();
}
