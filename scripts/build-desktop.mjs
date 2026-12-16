import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const outDir = path.join(root, 'dist-desktop');
const outFile = path.join(outDir, 'server.mjs');

console.log('1/2 Building frontend bundle (dist/)...');
execFileSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', 'build'],
  { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }
);

console.log('2/2 Bundling desktop Node server (dist-desktop/server.mjs)...');
fs.mkdirSync(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: outFile,
  packages: 'external',
  sourcemap: false,
  logLevel: 'info',
});

console.log('Desktop bundle ready:', outFile);
