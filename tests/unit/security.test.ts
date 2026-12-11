import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveConfinedPath, validateZipEntries } from '../../src/core/security/zipSecurity.ts';
import { validateXmlSafety } from '../../src/core/security/xmlSecurity.ts';

test('rejects Zip Slip traversal, absolute paths, symlinks, executables, and Windows reserved names', () => {
  const res = validateZipEntries([
    { name: '../../etc/passwd', isDirectory: false, compressedSize: 10, uncompressedSize: 20 },
    { name: '/abs/path.html', isDirectory: false, compressedSize: 10, uncompressedSize: 20 },
    { name: 'C:\\win\\file.html', isDirectory: false, compressedSize: 10, uncompressedSize: 20 },
    { name: 'folder/CON.txt', isDirectory: false, compressedSize: 10, uncompressedSize: 20 },
    { name: 'payload.exe', isDirectory: false, compressedSize: 100, uncompressedSize: 200 },
    { name: 'link', isDirectory: false, compressedSize: 10, uncompressedSize: 20, unixPermissions: 0o120777 },
  ]);

  assert.equal(res.safe, false);
  const codes = res.issues.map((i) => i.code);
  assert.ok(codes.includes('SEC_ZIP_SLIP'));
  assert.ok(codes.includes('SEC_ABSOLUTE_PATH'));
  assert.ok(codes.includes('SEC_WINDOWS_RESERVED_NAME'));
  assert.ok(codes.includes('SEC_EXECUTABLE_REJECTED'));
  assert.ok(codes.includes('SEC_SYMLINK_REJECTED'));
});

test('rejects Zip Bomb high compression ratio', () => {
  const res = validateZipEntries([
    {
      name: 'bomb.txt',
      isDirectory: false,
      compressedSize: 1024,
      uncompressedSize: 500 * 1024 * 1024,
    },
  ]);
  assert.equal(res.safe, false);
  assert.ok(res.issues.some((i) => i.code === 'SEC_ZIP_BOMB_RATIO'));
});

test('resolveConfinedPath blocks boundary escapes', () => {
  const base = '/tmp/scorm_ws_test';
  const ok = resolveConfinedPath(base, 'sco1/index.html');
  assert.equal(ok, path.resolve(base, 'sco1/index.html'));
  assert.throws(() => resolveConfinedPath(base, '../secret.txt'));
  assert.throws(() => resolveConfinedPath(base, 'sco1/../../etc/hosts'));
});

test('validateXmlSafety blocks XXE DOCTYPE/ENTITY and deep nesting', () => {
  const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><manifest>&xxe;</manifest>`;
  const r1 = validateXmlSafety(xxe);
  assert.equal(r1.safe, false);
  assert.ok(r1.errors.length >= 2);

  const deep = '<a >'.repeat(80) + '</a>'.repeat(80);
  const r2 = validateXmlSafety(deep, 1024 * 1024, 32);
  assert.equal(r2.safe, false);
});
