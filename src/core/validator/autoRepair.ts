import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { XMLValidator } from 'fast-xml-parser';
import { validateXmlSafety } from '../security/xmlSecurity.ts';
import { resolveConfinedPath } from '../security/zipSecurity.ts';
import { parseImsManifest, serializeUpdatedManifest } from '../manifest/manifestParser.ts';

const profile = JSON.parse(
  fs.readFileSync(new URL('./gt083-runtime-profile.json', import.meta.url), 'utf8')
) as Record<string, { sha256: string; replacement: string }>;

function collectWorkspaceFiles(workspace: string): string[] {
  const result: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db' || entry.name.startsWith('__MACOSX')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) result.push(path.relative(workspace, full).replace(/\\/g, '/'));
    }
  };
  walk(workspace);
  return result;
}

export function planScorm12Repair(workspace: string, manifestPath: string) {
  const changes = new Map<string, string>();
  const warnings: string[] = [];
  const target = resolveConfinedPath(workspace, manifestPath);
  if (!fs.existsSync(target)) {
    throw new Error(`Không tìm thấy tệp manifest: ${manifestPath}`);
  }

  const original = fs.readFileSync(target, 'utf8');
  if (!validateXmlSafety(original).safe) throw new Error('XML không an toàn.');

  // 1. Repair bare isvisible boolean attributes
  let xml = original.replace(/<item\b[^<>]*>/g, (tag) =>
    tag.replace(/\sisvisible(?=\s+[\w:.-]+\s*=|\s*\/?>)/g, ' isvisible="true"')
  );

  if (XMLValidator.validate(xml) !== true) {
    throw new Error('XML còn lỗi cú pháp chưa thể tự sửa; hãy kiểm tra tab Mã XML trong Manifest Editor.');
  }

  // 2. Parse and repair structural/reference issues against workspace files
  const allFiles = collectWorkspaceFiles(workspace);
  const manifestDir = manifestPath.includes('/') ? path.posix.dirname(manifestPath) : '';
  const manifestRelFiles = allFiles.map((f) =>
    manifestDir && f.startsWith(`${manifestDir}/`) ? f.slice(manifestDir.length + 1) : f
  );
  const fileSet = new Set(manifestRelFiles);
  const lowerMap = new Map<string, string>();
  for (const f of manifestRelFiles) {
    lowerMap.set(f.normalize('NFC').toLowerCase(), f);
  }

  const parsed = parseImsManifest(xml);
  let manifestModified = xml !== original;

  if (!parsed.identifier || !parsed.identifier.trim()) {
    parsed.identifier = 'MANIFEST_01';
    manifestModified = true;
  }
  if (
    parsed.organizations.length > 0 &&
    (!parsed.defaultOrganization || !parsed.organizations.some((o) => o.identifier === parsed.defaultOrganization))
  ) {
    parsed.defaultOrganization = parsed.organizations[0].identifier;
    manifestModified = true;
  }

  if (
    parsed.scormVersion === '1.2' &&
    !Object.values(parsed.namespaces).includes('http://www.adlnet.org/xsd/adlcp_rootv1p2')
  ) {
    manifestModified = true;
  }

  for (const r of parsed.resources) {
    const base = r.xmlBase ? `${r.xmlBase.replace(/\\/g, '/').replace(/\/+$/, '')}/` : '';
    if (r.href) {
      const cleanHref = `${base}${r.href}`.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').split('?')[0].split('#')[0];
      if (!fileSet.has(cleanHref)) {
        const caseMatch = lowerMap.get(cleanHref.normalize('NFC').toLowerCase());
        if (caseMatch && !r.xmlBase) {
          r.href = caseMatch;
          manifestModified = true;
        }
      }
    }

    const validFiles: string[] = [];
    for (const f of r.files) {
      const cleanF = `${base}${f}`.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').split('?')[0].split('#')[0];
      const matched = fileSet.has(cleanF) ? cleanF : lowerMap.get(cleanF.normalize('NFC').toLowerCase());
      if (matched) {
        const stored = base && matched.startsWith(base) ? matched.slice(base.length) : matched;
        if (stored !== f) manifestModified = true;
        if (!validFiles.includes(stored)) validFiles.push(stored);
      } else {
        // Remove orphaned missing <file> entry so export succeeds cleanly
        manifestModified = true;
      }
    }
    if (validFiles.length !== r.files.length) {
      manifestModified = true;
    }
    r.files = validFiles;
  }

  if (manifestModified) {
    const nextXml = serializeUpdatedManifest({ ...parsed, rawXml: xml });
    if (nextXml !== original) {
      changes.set(manifestPath, nextXml);
    }
  }

  // 3. Optional GT083 runtime upgrade (only apply silently when hashes match GT083 profile)
  const base = path.posix.dirname(manifestPath);
  const entries = Object.entries(profile);
  const matchesGt083 = entries.every(([name, p]) => {
    const rel = base === '.' ? name : path.posix.join(base, name);
    const file = resolveConfinedPath(workspace, rel);
    return fs.existsSync(file) && crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === p.sha256;
  });
  if (matchesGt083) {
    for (const [name, p] of entries) {
      const rel = base === '.' ? name : path.posix.join(base, name);
      changes.set(rel, p.replacement);
    }
  }

  if (changes.size === 0) {
    warnings.push('Không phát hiện lỗi nào có thể tự sửa thêm.');
  }

  return { changes, warnings };
}

