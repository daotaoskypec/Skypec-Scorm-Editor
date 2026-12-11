import { XMLValidator } from 'fast-xml-parser';
import { validateXmlSafety } from '../security/xmlSecurity.ts';
import { parseImsManifest } from '../manifest/manifestParser.ts';

// Only repair the known bare boolean attribute, not arbitrary invalid XML.
export function normalizeExportManifest(raw: string, files: Set<string>): string {
  if (!validateXmlSafety(raw).safe) throw new Error('Manifest XML không an toàn.');
  let xml = raw;
  if (raw.includes('http://www.adlnet.org/xsd/adlcp_rootv1p2')) {
    xml = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<item\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/g, tag => {
      if (!tag.startsWith('<item')) return tag;
      return tag.replace(/"[^"]*"|'[^']*'|\sisvisible(?=\s+[\w:.-]+\s*=|\s*\/?>)/g, token => token.trim() === 'isvisible' ? ' isvisible="true"' : token);
    });

  }
  // Optional schema hints may reference absent local XSDs. Preserve existing and remote hints.
  xml = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[\w.-]+:)?manifest\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/g, tag => {
    if (!/^<(?:[\w.-]+:)?manifest\b/.test(tag)) return tag;
    return tag.replace(/\s+xsi:schemaLocation=(['"])(.*?)\1/gs, (whole, quote, value: string) => {
      const parts = value.trim().split(/\s+/);
      if (parts.length % 2) return whole;
      const keep: string[] = [];
      for (let i = 0; i < parts.length; i += 2) {
        const location = parts[i+1];
        if (/^[a-z][a-z0-9+.-]*:/i.test(location) || files.has(location.replace(/^\.\//, ''))) keep.push(parts[i], location);
      }
      return keep.length ? ` xsi:schemaLocation=${quote}${keep.join(' ')}${quote}` : '';
    });
  });
  const syntax = XMLValidator.validate(xml);
  if (syntax !== true) throw new Error(`Manifest XML lỗi dòng ${syntax.err.line}: ${syntax.err.msg}`);
  const m = parseImsManifest(xml);
  if (!m.organizations.length || !m.resources.length) throw new Error('Manifest thiếu Organization hoặc Resource.');
  if (m.defaultOrganization && !m.organizations.some(o => o.identifier === m.defaultOrganization)) throw new Error('Default Organization không tồn tại.');
  const ids = new Set(m.resources.map(r => r.identifier));
  if (ids.size !== m.resources.length || ids.has('')) throw new Error('Resource identifier thiếu hoặc trùng.');
  const root = new URL('https://scorm.invalid/');
  const base = new URL(m.xmlBase || '', root);
  for (const r of m.resources) {
    const rb = new URL(r.xmlBase || '', base);
    if (r.scormType === 'sco' && !r.href) throw new Error(`SCO thiếu href: ${r.identifier}`);
    for (const href of [...r.files, ...(r.href ? [r.href] : [])]) {
      const u = new URL(href, rb);
      if (u.origin !== root.origin) continue; // external resources are not packaged
      const name = decodeURIComponent(u.pathname.slice(1));
      if (!files.has(name)) throw new Error(`Thiếu tài nguyên: ${name}`);
    }
    for (const d of r.dependencies) if (!ids.has(d)) throw new Error(`Dependency không tồn tại: ${d}`);
  }
  const checkItems = (items: typeof m.organizations[number]['items']) => {
    for (const i of items) {
      if (i.identifierref && !ids.has(i.identifierref)) throw new Error(`Item tham chiếu Resource không tồn tại: ${i.identifierref}`);
      checkItems(i.children);
    }
  };
  for (const o of m.organizations) checkItems(o.items);
  const linkedLaunch = (items: typeof m.organizations[number]['items']): boolean => items.some(i => {
    const r = m.resources.find(r => r.identifier === i.identifierref);
    return (r?.scormType === 'sco' && !!r.href) || linkedLaunch(i.children);
  });
  if (!m.organizations.some(o => linkedLaunch(o.items))) throw new Error('Manifest không có SCO khởi chạy được liên kết với Organization.');
  return xml;
}
