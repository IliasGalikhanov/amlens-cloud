import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUploadReceipt, checkReceiptFile, formatBytes } from './receiptFile.ts';

test('accepts jpeg, png and pdf by type or by extension', () => {
  assert.deepEqual(checkReceiptFile({ name: 'чек.JPG', type: '', size: 1000 }), { ok: true, contentType: 'image/jpeg' });
  assert.deepEqual(checkReceiptFile({ name: 'scan', type: 'application/pdf', size: 1000 }), { ok: true, contentType: 'application/pdf' });
  assert.deepEqual(checkReceiptFile({ name: 'photo.png', type: 'image/png', size: 1000 }), { ok: true, contentType: 'image/png' });
});

test('rejects other formats, empty and oversized files', () => {
  assert.equal(checkReceiptFile({ name: 'photo.heic', type: 'image/heic', size: 1000 }).ok, false);
  assert.equal(checkReceiptFile({ name: 'a.png', type: 'image/png', size: 0 }).ok, false);
  assert.equal(checkReceiptFile({ name: 'a.png', type: 'image/png', size: 11 * 1024 * 1024 }).ok, false);
});

test('a new file is allowed only while the receipt is not checked', () => {
  assert.equal(canUploadReceipt(null), true);
  assert.equal(canUploadReceipt({ status: 'awaiting_upload' }), true);
  assert.equal(canUploadReceipt({ status: 'unreadable' }), true);
  assert.equal(canUploadReceipt({ status: 'verified' }), false);
  assert.equal(canUploadReceipt({ status: 'mismatch' }), false);
});

test('sizes read naturally', () => {
  assert.equal(formatBytes(512), '512 Б');
  assert.equal(formatBytes(2048), '2 КБ');
  assert.equal(formatBytes(3.5 * 1024 * 1024), '3,5 МБ');
});
