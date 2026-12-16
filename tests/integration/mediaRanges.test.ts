import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { buildScorm12FixtureZip } from '../../src/fixtures/fixtureGenerator.ts';

test('SCORM sandbox serves seekable media and rejects out-of-bounds ranges', { timeout: 20000 }, async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ranges-'));
  const server = fileURLToPath(new URL('../../server.ts', import.meta.url));
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), server], {
    cwd,
    env: { ...process.env, NODE_ENV: 'production', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  let base = '';
  for await (const line of createInterface({ input: child.stdout })) {
    const match = line.match(/server running on http:\/\/localhost:(\d+)/);
    if (match) {
      base = 'http://127.0.0.1:' + match[1];
      break;
    }
  }
  assert.ok(base, 'Studio server did not start');
  const zip = await JSZip.loadAsync(await buildScorm12FixtureZip());
  const files = ['clip.webm', 'clip.mp4', 'voice.mp3'];
  for (const file of files) zip.file(file, '0123456789');
  const body = new FormData();
  body.set('file', await zip.generateAsync({ type: 'blob' }), 'ranges.zip');
  const imported = await fetch(base + '/api/projects/import-zip', { method: 'POST', body });
  assert.equal(imported.status, 200);
  const { project } = await imported.json();
  for (const file of files) {
    const url = base + '/scorm-sandbox/' + project.id + '/' + file;
    const part = await fetch(url, { headers: { Range: 'bytes=2-5' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('accept-ranges'), 'bytes');
    assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(part.headers.get('content-length'), '4');
    assert.match(part.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(await part.text(), '2345');
    const invalid = await fetch(url, { headers: { Range: 'bytes=10-' } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */10');
    assert.equal(await invalid.text(), '');
  }
});
