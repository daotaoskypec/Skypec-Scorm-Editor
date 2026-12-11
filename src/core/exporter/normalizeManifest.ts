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
    // Remove only the exact known dangling optional schema hint. Preserve other hints.
    if (!files.has('imscp_rootv1p1p2.xsd') && !files.has('adlcp_rootv1p2.xsd')) {
      xml = xml.replace(/\s+xsi:schemaLocation=(['"])http:\/\/www\.imsproject\.org\/xsd\/imscp_rootv1p1p2\s+imscp_rootv1p1p2\.xsd\s+http:\/\/www\.adlnet\.org\/xsd\/adlcp_rootv1p2\s+adlcp_rootv1p2\.xsd\1/, '');
    }
  }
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
  return xml;
}
