// Checks a transfer slip with the bank through EasySlip (https://document.easyslip.com, API v2),
// so the shop can tell at a glance whether a slip is real before it confirms the money in its bank app.
// Without EASYSLIP_API_KEY every slip is left for the shop to check by hand.

export type SlipResult = 'ok' | 'rejected' | 'manual';

export interface SlipCheck {
  result: SlipResult; // ok = slip is real and fits the order; rejected = not valid for this order; manual = couldn't tell
  reason: string; // shown to the customer and the kitchen
  ref?: string; // bank transaction reference, used to refuse the same slip twice
  sender?: string;
  amount?: number; // satang
  at: number;
}

export interface SlipOrder {
  total: number; // satang
  createdAt: number;
}

const ENDPOINT = 'https://api.easyslip.com/v2/verify/bank';
// A slip must be for a transfer made after the order, give or take clock differences.
const EARLY_MS = 10 * 60_000;

export const slipCheckReady = () => !!process.env.EASYSLIP_API_KEY;

/** Sends the slip image to EasySlip and decides whether it pays for the order. */
export async function checkSlip(image: Uint8Array, mime: string, order: SlipOrder, promptPayId: string): Promise<SlipCheck> {
  const key = process.env.EASYSLIP_API_KEY;
  if (!key) return manual('ร้านจะตรวจยอดเงินเข้าเองสักครู่');
  if (image.byteLength > 4 * 1024 * 1024) return manual('รูปใหญ่เกินกว่าจะตรวจอัตโนมัติ ร้านจะตรวจยอดเองสักครู่');

  const form = new FormData();
  form.append('image', new Blob([image as BlobPart], { type: mime }), `slip.${mime.split('/')[1] ?? 'jpg'}`);
  form.append('matchAmount', (order.total / 100).toFixed(2));
  form.append('matchAccount', 'true');
  form.append('checkDuplicate', 'true');

  let body: unknown;
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    body = await res.json();
  } catch {
    return manual('ระบบตรวจสลิปไม่ตอบ ร้านจะตรวจยอดเองสักครู่');
  }
  return judgeSlip(body, order, promptPayId);
}

/** Turns an EasySlip v2 response into a decision for this order. Kept separate so it can be tested. */
export function judgeSlip(body: any, order: SlipOrder, promptPayId: string, now = Date.now()): SlipCheck {
  if (!body || body.success !== true) {
    const code = String(body?.error?.code ?? '');
    if (code === 'SLIP_NOT_FOUND') return rejected('ไม่พบรายการโอนจากสลิปนี้ ตรวจว่าเป็นรูปสลิปจริงและเห็น QR ที่มุมสลิปชัดๆ');
    if (code === 'SLIP_PENDING') return rejected('ธนาคารยังไม่ส่งข้อมูลรายการนี้ รอสัก 5 นาทีแล้วแนบใหม่');
    if (code === 'IMAGE_SIZE_TOO_LARGE' || code === 'INVALID_IMAGE_FORMAT' || code === 'VALIDATION_ERROR')
      return rejected('อ่านรูปสลิปไม่ได้ ลองแนบรูปสลิปใหม่');
    // Quota, key, rate limit or EasySlip down: not the customer's fault.
    return manual('ตรวจสลิปอัตโนมัติไม่ได้ตอนนี้ ร้านจะตรวจยอดเองสักครู่');
  }

  const data = body.data ?? {};
  const slip = data.rawSlip ?? {};
  const ref = slip.transRef ? String(slip.transRef) : undefined;
  const sender = slip.sender?.account?.name?.th || slip.sender?.account?.name?.en || undefined;
  const baht = Number(slip.amount?.amount);
  const amount = Number.isFinite(baht) ? Math.round(baht * 100) : undefined;
  const base = { ref, sender, amount };

  if (data.isDuplicate) return { ...rejected('สลิปนี้เคยใช้แล้ว'), ...base };
  if (amount !== order.total)
    return { ...rejected(`ยอดในสลิป (${amount === undefined ? '?' : (amount / 100).toFixed(2)} บาท) ไม่ตรงกับยอดที่ต้องจ่าย`), ...base };
  const when = Date.parse(slip.date);
  if (Number.isFinite(when) && when < order.createdAt - EARLY_MS) return { ...rejected('สลิปนี้โอนก่อนสั่งออเดอร์ ใช้กับออเดอร์นี้ไม่ได้'), ...base };
  if (Number.isFinite(when) && when > now + EARLY_MS) return { ...rejected('วันเวลาในสลิปไม่ถูกต้อง'), ...base };

  // Receiver: EasySlip matched one of the shop's registered accounts, or the masked PromptPay number fits ours.
  const proxy = slip.receiver?.account?.proxy?.account ?? slip.receiver?.proxy?.account;
  const receiverOk = !!data.matchedAccount || (typeof proxy === 'string' && maskFits(proxy, promptPayId));
  if (!receiverOk) {
    if (typeof proxy === 'string' && /\d/.test(proxy)) return { ...rejected('สลิปนี้ไม่ได้โอนเข้าบัญชีของร้าน'), ...base };
    return { ...manual('ยอดถูกต้อง ร้านจะเช็คบัญชีผู้รับอีกนิด'), ...base };
  }
  return { result: 'ok', reason: 'สลิปถูกต้อง ยอดตรง เข้าบัญชีร้าน', at: Date.now(), ...base };
}

/** "08xxxxxx89" fits 0812345689: the shown digits at the start and end must match. */
export function maskFits(mask: string, promptPayId: string): boolean {
  const m = mask.toLowerCase().replace(/[^0-9x*]/g, '').replace(/\*/g, 'x');
  const id = promptPayId.replace(/\D/g, '');
  if (!m || !id) return false;
  // A phone number may be written 0812345678 or 66812345678 / 0066812345678.
  const forms = [id];
  if (/^0\d{9}$/.test(id)) forms.push('66' + id.slice(1), '0066' + id.slice(1));
  const prefix = m.match(/^\d*/)![0];
  const suffix = m.match(/\d*$/)![0];
  if (!m.includes('x')) return forms.includes(m);
  if (prefix.length + suffix.length < 3) return false;
  return forms.some((f) => f.length >= prefix.length + suffix.length && f.startsWith(prefix) && f.endsWith(suffix));
}

const manual = (reason: string): SlipCheck => ({ result: 'manual', reason, at: Date.now() });
const rejected = (reason: string): SlipCheck => ({ result: 'rejected', reason, at: Date.now() });
