import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const files = JSON.parse(fs.readFileSync(new URL('./source-files.json', import.meta.url), 'utf8'));
const missing = [...files, 'server.ts', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json'].filter(f => !fs.existsSync(path.join(root,f)) || !fs.statSync(path.join(root,f)).isFile());
if (missing.length) {
  console.error('SKYPEC: Missing source files. Upload the complete extracted repository, including src/, public/, tests/, scripts/.\n'+missing.join('\n'));
  process.exit(1);
}
console.log(`SKYPEC: ${files.length+5} required source files present.`);
