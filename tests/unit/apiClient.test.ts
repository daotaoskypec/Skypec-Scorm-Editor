import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNKED_UPLOAD_CHUNK_BYTES, parseJsonText } from '../../src/shared/apiClient.ts';

test('parseJsonText returns parsed JSON for valid payloads', () => {
  const parsed = parseJsonText<{ ok: boolean; count: number }>('{"ok":true,"count":3}', 200);
  assert.deepEqual(parsed, { ok: true, count: 3 });
});

test('parseJsonText handles empty body cleanly for 2xx and throws on non-2xx', () => {
  assert.deepEqual(parseJsonText('   ', 204), {});
  assert.throws(() => parseJsonText('   ', 500), /HTTP 500/);
});

test('parseJsonText maps HTML/<!doctype responses cleanly instead of Unexpected token <', () => {
  const html413 = '<!doctype html><html><head><title>413 Request Entity Too Large</title></head></html>';
  assert.throws(() => parseJsonText(html413, 413), /HTTP 413/);

  const html401 = '<!DOCTYPE html><html><body>Unauthorized</body></html>';
  assert.throws(() => parseJsonText(html401, 401), /HTTP 401/);

  const html404 = '<!doctype html><html><body>Not Found</body></html>';
  assert.throws(() => parseJsonText(html404, 404), /HTTP 404/);

  const html502 = '<html><body>Bad Gateway</body></html>';
  assert.throws(() => parseJsonText(html502, 502), /HTTP 502/);

  const spaHtml200 = '<!doctype html><html lang="vi"><head><title>SKYPEC</title></head></html>';
  assert.throws(() => parseJsonText(spaHtml200, 200), /HTML thay vì dữ liệu JSON \(HTTP 200\)/);
});

test('parseJsonText throws descriptive error on malformed non-HTML text', () => {
  assert.throws(() => parseJsonText('not json at all', 500), /không phải JSON hợp lệ \(HTTP 500\)/);
});

test('chunk size fits safely under 32 MB proxy request ceiling', () => {
  assert.equal(CHUNKED_UPLOAD_CHUNK_BYTES, 8 * 1024 * 1024);
  assert.ok(CHUNKED_UPLOAD_CHUNK_BYTES < 32 * 1024 * 1024);
});
