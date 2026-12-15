// Builds a Thai PromptPay QR payload (EMVCo merchant-presented format).
// Any Thai banking app can scan the resulting string once it is drawn as a QR code.

const AID_MERCHANT = 'A000000677010111';

function field(id: string, value: string): string {
  return id + String(value.length).padStart(2, '0') + value;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), as required by the EMVCo spec. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Accepts a mobile number (10 digits, starts with 0), a national ID / tax ID
 * (13 digits) or an e-wallet ID (15 digits). Returns null when the ID is not valid.
 */
export function normalizePromptPayId(raw: string): { tag: '01' | '02' | '03'; value: string } | null {
  const id = raw.replace(/[^0-9]/g, '');
  if (id.length === 10 && id.startsWith('0')) {
    // 0812345678 -> 0066812345678
    return { tag: '01', value: ('0066' + id.slice(1)).padStart(13, '0') };
  }
  if (id.length === 13) return { tag: '02', value: id };
  if (id.length === 15) return { tag: '03', value: id };
  return null;
}

/** @param amountSatang amount in satang (1 baht = 100 satang); omit for a reusable QR with no amount */
export function promptPayPayload(promptPayId: string, amountSatang?: number): string {
  const target = normalizePromptPayId(promptPayId);
  if (!target) throw new Error('Invalid PromptPay ID');
  const hasAmount = typeof amountSatang === 'number' && amountSatang > 0;
  let data =
    field('00', '01') +
    field('01', hasAmount ? '12' : '11') +
    field('29', field('00', AID_MERCHANT) + field(target.tag, target.value)) +
    field('58', 'TH') +
    field('53', '764') +
    (hasAmount ? field('54', (amountSatang / 100).toFixed(2)) : '');
  data += '6304';
  return data + crc16(data);
}
