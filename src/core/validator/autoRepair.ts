import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { XMLValidator } from 'fast-xml-parser';
import { validateXmlSafety } from '../security/xmlSecurity.ts';
import { resolveConfinedPath } from '../security/zipSecurity.ts';
import profile from './gt083-runtime-profile.json';

export function planScorm12Repair(workspace: string, manifestPath: string) {
  const changes = new Map<string,string>();
  const warnings: string[] = [];
  const target = resolveConfinedPath(workspace, manifestPath);
  const original = fs.readFileSync(target,'utf8');
  if (!validateXmlSafety(original).safe) throw new Error('XML không an toàn.');
  if (!/<schemaversion>\s*1\.2\s*<\/schemaversion>/i.test(original) || !original.includes('http://www.adlnet.org/xsd/adlcp_rootv1p2')) throw new Error('Chỉ tự sửa gói SCORM 1.2 đã nhận diện.');
  const xml = original.replace(/<item\b[^<>]*>/g, tag => tag.replace(/\sisvisible(?=\s+[\w:.-]+\s*=|\s*\/?>)/g,' isvisible="true"'));
  if (XMLValidator.validate(xml) !== true) throw new Error('XML còn lỗi chưa nhận diện; cần sửa thủ công.');
  if (xml !== original) changes.set(manifestPath,xml);
  const base = path.posix.dirname(manifestPath);
  const entries = Object.entries(profile);
  const matches = entries.every(([name,p]) => {
    const file = resolveConfinedPath(workspace,path.posix.join(base,name));
    return fs.existsSync(file) && crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === p.sha256;
  });
  if (matches) for (const [name,p] of entries) changes.set(path.posix.join(base,name),p.replacement);
  else warnings.push('Runtime không khớp mẫu GT083 gốc; không tự thay mã nguồn.');
  warnings.push('Cần kiểm tra XSD, tài nguyên và giao tiếp trên LMS thực tế.');
  return {changes,warnings};
}
