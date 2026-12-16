import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeSlip, maskFits, checkSlip } from '../server/slipcheck.ts';

const order = { total: 4900, createdAt: Date.parse('2026-12-16T10:00:00+07:00') };
const now = Date.parse('2026-12-16T10:05:00+07:00');
const PP = '0812345678';

// Shaped like an EasySlip v2 success response.
function ok(over: { amount?: number; date?: string; proxy?: string; matched?: boolean; duplicate?: boolean } = {}) {
  return {
    success: true,
    data: {
      isDuplicate: over.duplicate ?? false,
      matchedAccount: over.matched ? { nameTh: 'ร้าน' } : null,
      rawSlip: {
        transRef: 'T123',
        date: over.date ?? '2026-12-16T10:03:00+07:00',
        amount: { amount: over.amount ?? 49 },
        sender: { account: { name: { th: 'นาย ก ข' } } },
        receiver: { account: { name: { th: 'Pang' }, proxy: { type: 'MSISDN', account: over.proxy ?? '081-xxx-x678' } } },
      },
    },
  };
}

test('a matching slip passes and keeps the bank ref and sender', () => {
  const r = judgeSlip(ok(), order, PP, now);
  assert.equal(r.result, 'ok');
  assert.equal(r.ref, 'T123');
  assert.equal(r.sender, 'นาย ก ข');
  assert.equal(r.amount, 4900);
});

test('wrong amount, used slip, old slip or another receiver are refused', () => {
  assert.equal(judgeSlip(ok({ amount: 48 }), order, PP, now).result, 'rejected');
  assert.equal(judgeSlip(ok({ duplicate: true }), order, PP, now).result, 'rejected');
  assert.equal(judgeSlip(ok({ date: '2026-12-15T10:00:00+07:00' }), order, PP, now).result, 'rejected');
  assert.equal(judgeSlip(ok({ proxy: '089-xxx-x111' }), order, PP, now).result, 'rejected');
});

test('a receiver EasySlip matched to the shop account passes without a PromptPay number', () => {
  assert.equal(judgeSlip(ok({ proxy: '', matched: true }), order, PP, now).result, 'ok');
  assert.equal(judgeSlip(ok({ proxy: '' }), order, PP, now).result, 'manual'); // can't tell: shop checks
});

test('slips the bank cannot find are refused; service trouble goes to the shop', () => {
  assert.equal(judgeSlip({ success: false, error: { code: 'SLIP_NOT_FOUND' } }, order, PP, now).result, 'rejected');
  assert.equal(judgeSlip({ success: false, error: { code: 'QUOTA_EXCEEDED' } }, order, PP, now).result, 'manual');
  assert.equal(judgeSlip(undefined, order, PP, now).result, 'manual');
});

test('masked PromptPay numbers', () => {
  assert.ok(maskFits('081-xxx-x678', '0812345678'));
  assert.ok(maskFits('xxx-xxx-5678', '0812345678'));
  assert.ok(maskFits('66812xxxx78', '0812345678'));
  assert.ok(!maskFits('089-xxx-x678', '0812345678'));
  assert.ok(!maskFits('xxxxxxxx78', '0812345678')); // too little shown to tell
});

test('without an API key the shop checks the slip itself', async () => {
  delete process.env.EASYSLIP_API_KEY;
  assert.equal((await checkSlip(new Uint8Array([1]), 'image/jpeg', order, PP)).result, 'manual');
});
