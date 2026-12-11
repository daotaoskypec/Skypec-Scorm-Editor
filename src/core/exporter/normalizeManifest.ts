import { XMLValidator } from 'fast-xml-parser';
import { validateXmlSafety } from '../security/xmlSecurity.ts';
import { parseImsManifest, serializeUpdatedManifest } from '../manifest/manifestParser.ts';

function stripAbsentSchemaLocations(xml: string, files: Set<string>): string {
  return xml.replace(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[\w.-]+:)?manifest\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/g,
    (tag) => {
      if (!/^<(?:[\w.-]+:)?manifest\b/.test(tag)) return tag;
      return tag.replace(/\s+xsi:schemaLocation=(['"])(.*?)\1/gs, (whole, quote, value: string) => {
        const parts = value.trim().split(/\s+/);
        if (parts.length % 2) return whole;
        const keep: string[] = [];
        for (let i = 0; i < parts.length; i += 2) {
          const location = parts[i + 1];
          if (/^[a-z][a-z0-9+.-]*:/i.test(location) || files.has(location.replace(/^\.\//, ''))) {
            keep.push(parts[i], location);
          }
        }
        return keep.length ? ` xsi:schemaLocation=${quote}${keep.join(' ')}${quote}` : '';
      });
    }
  );
}

/**
 * Normalizes and validates imsmanifest.xml for SCORM 1.2 / 2004 ZIP export.
 * Repairs bare `isvisible`, case/NFC path mismatches, absent local XSD schemaLocation hints,
 * invalid defaultOrganization, and orphaned <file href="..."/> references cleanly and idempotently.
 */
export function normalizeExportManifest(raw: string, files: Set<string>): string {
  if (!validateXmlSafety(raw).safe) throw new Error('Manifest XML không an toàn.');

  // 1. Always repair bare `isvisible` attribute on <item ...> tags before XML syntax validation
  let xml = raw.replace(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<item\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/g,
    (tag) => {
      if (!tag.startsWith('<item')) return tag;
      return tag.replace(/"[^"]*"|'[^']*'|\sisvisible(?=\s+[\w:.-]+\s*=|\s*\/?>)/g, (token) =>
        token.trim() === 'isvisible' ? ' isvisible="true"' : token
      );
    }
  );

  // 2. Preserve remote and existing local XSD hints; strip absent local XSD hints
  xml = stripAbsentSchemaLocations(xml, files);

  const syntax = XMLValidator.validate(xml);
  if (syntax !== true) throw new Error(`Manifest XML lỗi dòng ${syntax.err.line}: ${syntax.err.msg}`);

  const m = parseImsManifest(xml);
  if (!m.organizations.length || !m.resources.length) {
    throw new Error('Manifest thiếu Organization hoặc Resource.');
  }

  let needsRewrite = false;

  if (!m.identifier || m.identifier.trim() === '') {
    m.identifier = 'MANIFEST_01';
    needsRewrite = true;
  }

  if (!m.defaultOrganization || !m.organizations.some((o) => o.identifier === m.defaultOrganization)) {
    m.defaultOrganization = m.organizations[0].identifier;
    needsRewrite = true;
  }

  // Ensure SCORM 1.2 metadata & adlcp namespace consistency
  if (m.scormVersion === '1.2' && !Object.values(m.namespaces).includes('http://www.adlnet.org/xsd/adlcp_rootv1p2')) {
    needsRewrite = true;
  }

  const ids = new Set(m.resources.map((r) => r.identifier));
  if (ids.size !== m.resources.length || ids.has('')) {
    throw new Error('Resource identifier thiếu hoặc trùng.');
  }

  // Build lookup maps (exact, NFC, case-insensitive) for resilient path resolution
  const nfcMap = new Map<string, string>();
  const lowerMap = new Map<string, string>();
  for (const f of files) {
    nfcMap.set(f.normalize('NFC'), f);
    lowerMap.set(f.normalize('NFC').toLowerCase(), f);
  }

  const matchFileInZip = (relPath: string): string | null => {
    const clean = relPath.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
    if (files.has(clean)) return clean;
    const nfc = nfcMap.get(clean.normalize('NFC'));
    if (nfc) return nfc;
    const lower = lowerMap.get(clean.normalize('NFC').toLowerCase());
    if (lower) return lower;
    return null;
  };

  const withTrailingSlash = (p: string | undefined): string => {
    const clean = (p || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean) return '';
    return clean.endsWith('/') ? clean : `${clean}/`;
  };

  const root = new URL('https://scorm.invalid/');
  const base = new URL(withTrailingSlash(m.xmlBase), root);

  const resolveInPackage = (rawHref: string, rb: URL): { external: boolean; relPath: string } => {
    const cleanHref = rawHref.replace(/\\/g, '/').trim();
    const u = new URL(cleanHref, rb);
    if (u.origin !== root.origin) {
      return { external: true, relPath: cleanHref };
    }
    return { external: false, relPath: decodeURIComponent(u.pathname.slice(1)) };
  };

  for (const r of m.resources) {
    const rb = new URL(withTrailingSlash(r.xmlBase), base);
    if (r.scormType === 'sco' && !r.href) {
      throw new Error(`SCO thiếu href: ${r.identifier}`);
    }

    if (r.href) {
      const resolved = resolveInPackage(r.href, rb);
      if (!resolved.external) {
        const matched = matchFileInZip(resolved.relPath);
        if (!matched) {
          throw new Error(`Thiếu tài nguyên khởi chạy (${r.identifier}): ${resolved.relPath}`);
        }
        const prefix = [m.xmlBase, r.xmlBase]
          .filter(Boolean)
          .map((b) => b!.replace(/\\/g, '/').replace(/\/+$/, ''))
          .join('/');
        const expectedStored =
          prefix && matched.startsWith(`${prefix}/`) ? matched.slice(prefix.length + 1) : matched;
        const [rawBase, rawSuffix = ''] = r.href.split(/([?#].*)/, 2);
        if (rawBase !== expectedStored) {
          r.href = `${expectedStored}${rawSuffix}`;
          needsRewrite = true;
        }
      }
    }

    const nextFiles: string[] = [];
    for (const f of r.files) {
      const resolved = resolveInPackage(f, rb);
      if (resolved.external) {
        if (!nextFiles.includes(f)) nextFiles.push(f);
        continue;
      }
      const matched = matchFileInZip(resolved.relPath);
      if (!matched) {
        // Prune orphaned <file> entries (e.g. deleted assets) rather than failing export
        needsRewrite = true;
        continue;
      }
      const prefix = [m.xmlBase, r.xmlBase]
        .filter(Boolean)
        .map((b) => b!.replace(/\\/g, '/').replace(/\/+$/, ''))
        .join('/');
      const expectedStored =
        prefix && matched.startsWith(`${prefix}/`) ? matched.slice(prefix.length + 1) : matched;
      if (f !== expectedStored) {
        needsRewrite = true;
      }
      if (!nextFiles.includes(expectedStored)) {
        nextFiles.push(expectedStored);
      }
    }
    if (nextFiles.length !== r.files.length) {
      needsRewrite = true;
    }
    r.files = nextFiles;

    for (const d of r.dependencies) {
      if (!ids.has(d)) throw new Error(`Dependency không tồn tại: ${d}`);
    }
  }

  const checkItems = (items: typeof m.organizations[number]['items']) => {
    for (const i of items) {
      if (i.identifierref && !ids.has(i.identifierref)) {
        throw new Error(`Item tham chiếu Resource không tồn tại: ${i.identifierref}`);
      }
      checkItems(i.children);
    }
  };
  for (const o of m.organizations) checkItems(o.items);

  const linkedLaunch = (items: typeof m.organizations[number]['items']): boolean =>
    items.some((i) => {
      const r = m.resources.find((res) => res.identifier === i.identifierref);
      return (r?.scormType === 'sco' && !!r.href) || linkedLaunch(i.children);
    });
  if (!m.organizations.some((o) => linkedLaunch(o.items))) {
    throw new Error('Manifest không có SCO khởi chạy được liên kết với Organization.');
  }

  if (needsRewrite) {
    xml = stripAbsentSchemaLocations(serializeUpdatedManifest(m), files);
  }

  return xml;
}

