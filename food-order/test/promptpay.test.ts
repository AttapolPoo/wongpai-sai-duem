import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc16, normalizePromptPayId, promptPayPayload } from '../server/promptpay.ts';

test('crc16 matches the CRC-16/CCITT-FALSE check value', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('mobile numbers become 0066 + 9 digits', () => {
  assert.deepEqual(normalizePromptPayId('081-234-5678'), { tag: '01', value: '0066812345678' });
  assert.equal(normalizePromptPayId('12345'), null);
});

test('matches promptpay-qr output for a known case', () => {
  assert.equal(promptPayPayload('0812345678', 15500), '00020101021229370016A000000677010111011300668123456785802TH53037645406155.00630484F8');
});

test('payload with amount has the expected fields and a valid checksum', () => {
  const p = promptPayPayload('0812345678', 15500);
  assert.ok(p.startsWith('000201010212'));
  assert.ok(p.includes('29370016A000000677010111011300668123456785802TH5303764'));
  assert.ok(p.includes('5406155.00'));
  const body = p.slice(0, -4);
  assert.ok(body.endsWith('6304'));
  assert.equal(p.slice(-4), crc16(body));
});

test('national ID uses tag 02 and no amount gives a static QR', () => {
  const p = promptPayPayload('1234567890123');
  assert.ok(p.startsWith('000201010211'));
  assert.ok(p.includes('02131234567890123'));
  assert.ok(p.endsWith('5802TH53037646304' + p.slice(-4)), 'no amount field');
});
