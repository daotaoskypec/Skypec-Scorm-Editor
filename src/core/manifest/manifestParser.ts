import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import type {
  ManifestItem,
  ManifestMetadata,
  ManifestOrganization,
  ManifestResource,
  ManifestSequencing,
  ParsedManifest,
  ScormVersion,
} from '../../shared/types.ts';
import { validateXmlSafety } from '../security/xmlSecurity.ts';

const parserOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  removeNSPrefix: false,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  processEntities: false, // Security: disable entity expansion
};

function ensureArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function findTagByLocalName(obj: Record<string, unknown>, localName: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  if (localName in obj) return obj[localName];
  for (const key of Object.keys(obj)) {
    if (!key.startsWith('@_') && key.endsWith(`:${localName}`)) {
      return obj[key];
    }
  }
  return undefined;
}

function extractTextValue(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return extractTextValue(node[0]);
  if (node && typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (typeof rec['#text'] === 'string') return rec['#text'];
    const langstring = findTagByLocalName(rec, 'langstring') ?? findTagByLocalName(rec, 'string');
    if (langstring) return extractTextValue(langstring);
  }
  return '';
}

export function detectScormVersionFromManifest(
  schema: string,
  schemaversion: string,
  namespaces: Record<string, string>,
  rawXml: string
): ScormVersion {
  const sv = schemaversion.trim().toLowerCase();
  const nsValues = Object.values(namespaces).join(' ').toLowerCase();
  const has2004Ns =
    nsValues.includes('adlcp_v1p3') ||
    nsValues.includes('imsss') ||
    nsValues.includes('adlseq') ||
    nsValues.includes('adlnav');

  if (sv.includes('4th')) return '2004 4th Edition';
  if (sv.includes('3rd') || sv === '2004 3rd edition') return '2004 3rd Edition';
  if (sv.includes('2nd')) return '2004 2nd Edition';
  if (sv.includes('1st') || sv === 'cam 1.3') return '2004 1st Edition';
  if (sv.includes('2004')) return '2004 3rd Edition';
  if (sv === '1.2' || nsValues.includes('adlcp_rootv1p2')) return '1.2';
  if (sv === '1.1' || nsValues.includes('adlcp_rootv1p1')) return '1.1';
  if (sv === '1.0') return '1.0';
  if (has2004Ns || rawXml.includes('API_1484_11')) return '2004 3rd Edition';
  if (schema.toLowerCase().includes('adl scorm')) return '1.2';
  return 'Unknown';
}

function parseSequencingNode(seqNode: unknown): ManifestSequencing | undefined {
  if (!seqNode || typeof seqNode !== 'object') return undefined;
  const rec = seqNode as Record<string, unknown>;
  const cm = (findTagByLocalName(rec, 'controlMode') as Record<string, unknown>) || {};
  const lp = (findTagByLocalName(rec, 'limitConditions') as Record<string, unknown>) || {};
  const objectivesNode = findTagByLocalName(rec, 'objectives') as Record<string, unknown> | undefined;
  const primaryObj = objectivesNode
    ? (findTagByLocalName(objectivesNode, 'primaryObjective') as Record<string, unknown> | undefined)
    : undefined;

  const seqRules = findTagByLocalName(rec, 'sequencingRules');
  const rollupRules = findTagByLocalName(rec, 'rollupRules');
  const randomControls = findTagByLocalName(rec, 'randomizationControls');
  const deliveryControls = findTagByLocalName(rec, 'deliveryControls');

  const unsupportedRules: string[] = [];
  if (randomControls) unsupportedRules.push('imsss:randomizationControls');
  if (deliveryControls) unsupportedRules.push('imsss:deliveryControls');

  let rawXmlRulesCount = 0;
  if (seqRules && typeof seqRules === 'object') {
    rawXmlRulesCount += Object.keys(seqRules).length;
  }
  if (rollupRules && typeof rollupRules === 'object') {
    rawXmlRulesCount += Object.keys(rollupRules).length;
  }

  return {
    controlMode: {
      choice: cm['@_choice'] !== 'false',
      choiceExit: cm['@_choiceExit'] !== 'false',
      flow: cm['@_flow'] === 'true',
      forwardOnly: cm['@_forwardOnly'] === 'true',
    },
    attemptLimit: lp['@_attemptLimit'] ? Number(lp['@_attemptLimit']) : undefined,
    attemptAbsoluteDurationLimit: lp['@_attemptAbsoluteDurationLimit']
      ? String(lp['@_attemptAbsoluteDurationLimit'])
      : undefined,
    satisfiedByMeasure: primaryObj?.['@_satisfiedByMeasure'] === 'true',
    minNormalizedMeasure: primaryObj
      ? Number(extractTextValue(findTagByLocalName(primaryObj, 'minNormalizedMeasure')) || NaN) || undefined
      : undefined,
    rawXmlRulesCount,
    unsupportedRules,
  };
}

function parseItemNode(
  node: Record<string, unknown>,
  resourceMap: Map<string, ManifestResource>
): ManifestItem {
  const identifier = String(node['@_identifier'] ?? '');
  const identifierref = node['@_identifierref'] ? String(node['@_identifierref']) : undefined;
  const title = extractTextValue(findTagByLocalName(node, 'title')) || identifier;
  const isvisible = node['@_isvisible'] !== 'false';
  const parameters = node['@_parameters'] ? String(node['@_parameters']) : undefined;

  const masteryRaw = extractTextValue(findTagByLocalName(node, 'masteryscore'));
  const maxTimeRaw = extractTextValue(findTagByLocalName(node, 'maxtimeallowed'));
  const timeLimitAction = extractTextValue(findTagByLocalName(node, 'timelimitaction')) || undefined;
  const dataFromLMS = extractTextValue(findTagByLocalName(node, 'datafromlms')) || undefined;
  const completionThresholdRaw = extractTextValue(findTagByLocalName(node, 'completionThreshold'));

  const seqNode = findTagByLocalName(node, 'sequencing');
  const sequencing = parseSequencingNode(seqNode);

  const childItems = ensureArray(findTagByLocalName(node, 'item') as Record<string, unknown>[]).map((child) =>
    parseItemNode(child, resourceMap)
  );

  const linkedRes = identifierref ? resourceMap.get(identifierref) : undefined;
  let launchUrl = linkedRes?.href;
  if (launchUrl && linkedRes?.xmlBase) {
    const base = linkedRes.xmlBase.endsWith('/') ? linkedRes.xmlBase : `${linkedRes.xmlBase}/`;
    launchUrl = `${base}${launchUrl}`;
  }

  return {
    identifier,
    title,
    identifierref,
    isvisible,
    parameters,
    masteryScore: masteryRaw ? Number(masteryRaw) : undefined,
    maxTimeAllowed: maxTimeRaw || undefined,
    timeLimitAction,
    dataFromLMS,
    completionThreshold: completionThresholdRaw ? Number(completionThresholdRaw) : undefined,
    sequencing,
    children: childItems,
    launchUrl,
    scormType: linkedRes?.scormType,
  };
}

export function parseImsManifest(rawXml: string): ParsedManifest {
  const sec = validateXmlSafety(rawXml);
  if (!sec.safe) {
    throw new Error(`Unsafe XML rejected: ${sec.errors.join(' ')}`);
  }

  const syntax = XMLValidator.validate(rawXml);
  if (syntax !== true) throw new Error(`XML không hợp lệ: ${syntax.err.msg}`);
  const parser = new XMLParser(parserOptions);
  const parsed = parser.parse(rawXml) as Record<string, unknown>;
  const manifestNode = (findTagByLocalName(parsed, 'manifest') ?? parsed.manifest) as Record<string, unknown>;

  if (!manifestNode || typeof manifestNode !== 'object') {
    throw new Error('Root <manifest> element not found in imsmanifest.xml');
  }

  const namespaces: Record<string, string> = {};
  for (const [k, v] of Object.entries(manifestNode)) {
    if (k.startsWith('@_xmlns')) {
      namespaces[k.replace('@_', '')] = String(v);
    }
  }

  const identifier = String(manifestNode['@_identifier'] ?? 'MANIFEST_01');
  const version = String(manifestNode['@_version'] ?? '1.0');
  const xmlBase = manifestNode['@_xml:base'] ? String(manifestNode['@_xml:base']) : undefined;

  const metadataNode = (findTagByLocalName(manifestNode, 'metadata') as Record<string, unknown>) || {};
  const schema = extractTextValue(findTagByLocalName(metadataNode, 'schema')) || 'ADL SCORM';
  const schemaversion = extractTextValue(findTagByLocalName(metadataNode, 'schemaversion')) || '';

  // Extract LOM title & description if present
  const lomNode = (findTagByLocalName(metadataNode, 'lom') as Record<string, unknown>) || {};
  const generalNode = (findTagByLocalName(lomNode, 'general') as Record<string, unknown>) || {};
  const lomTitle = extractTextValue(findTagByLocalName(generalNode, 'title'));
  const lomDesc = extractTextValue(findTagByLocalName(generalNode, 'description'));
  const lomLang = extractTextValue(findTagByLocalName(generalNode, 'language')) || 'vi';

  const scormVersion = detectScormVersionFromManifest(schema, schemaversion, namespaces, rawXml);

  // Resources first so items can resolve launch URLs
  const resourcesWrapper = (findTagByLocalName(manifestNode, 'resources') as Record<string, unknown>) || {};
  const resourceNodes = ensureArray(findTagByLocalName(resourcesWrapper, 'resource') as Record<string, unknown>[]);

  const resources: ManifestResource[] = resourceNodes.map((r) => {
    const resId = String(r['@_identifier'] ?? '');
    const resType = String(r['@_type'] ?? 'webcontent');
    const scormTypeAttr = String(
      r['@_adlcp:scormtype'] ?? r['@_adlcp:scormType'] ?? r['@_scormType'] ?? r['@_scormtype'] ?? Object.entries(r).find(([k]) => /^@_[^:]+:scormtype$/i.test(k))?.[1] ?? 'unknown'
    ).toLowerCase();

    const scormType: 'sco' | 'asset' | 'unknown' =
      scormTypeAttr === 'sco' ? 'sco' : scormTypeAttr === 'asset' ? 'asset' : 'unknown';

    const files = ensureArray(findTagByLocalName(r, 'file') as Record<string, unknown>[])
      .map((f) => String(f['@_href'] ?? ''))
      .filter(Boolean);
    const dependencies = ensureArray(findTagByLocalName(r, 'dependency') as Record<string, unknown>[])
      .map((d) => String(d['@_identifierref'] ?? ''))
      .filter(Boolean);

    return {
      identifier: resId,
      type: resType,
      scormType,
      href: r['@_href'] ? String(r['@_href']) : undefined,
      xmlBase: r['@_xml:base'] ? String(r['@_xml:base']) : undefined,
      files,
      dependencies,
    };
  });

  const resourceMap = new Map<string, ManifestResource>(resources.map((r) => [r.identifier, r]));

  const orgsWrapper = (findTagByLocalName(manifestNode, 'organizations') as Record<string, unknown>) || {};
  const defaultOrganization = String(orgsWrapper['@_default'] ?? '');
  const orgNodes = ensureArray(findTagByLocalName(orgsWrapper, 'organization') as Record<string, unknown>[]);

  const organizations: ManifestOrganization[] = orgNodes.map((org) => {
    const orgId = String(org['@_identifier'] ?? 'ORG_DEFAULT');
    const orgTitle = extractTextValue(findTagByLocalName(org, 'title')) || orgId;
    const structure = org['@_structure'] ? String(org['@_structure']) : undefined;
    const items = ensureArray(findTagByLocalName(org, 'item') as Record<string, unknown>[]).map((it) =>
      parseItemNode(it, resourceMap)
    );
    return {
      identifier: orgId,
      title: orgTitle,
      structure,
      items,
    };
  });

  const knownManifestKeys = new Set([
    'metadata',
    'organizations',
    'resources',
    '@_identifier',
    '@_version',
    '@_xml:base',
  ]);
  const unknownTagsPreserved = Object.keys(manifestNode).filter(
    (k) => !k.startsWith('@_xmlns') && !knownManifestKeys.has(k) && !k.startsWith('@_xsi:')
  );

  const primaryTitle = lomTitle || organizations[0]?.title || identifier;
  const metadata: ManifestMetadata = {
    schema,
    schemaversion: schemaversion || (scormVersion.startsWith('2004') ? '2004 3rd Edition' : '1.2'),
    title: primaryTitle,
    description: lomDesc || '',
    language: lomLang,
    keywords: [],
    author: '',
    version,
  };

  const parseWarnings: string[] = [];
  if (organizations.length === 0) {
    parseWarnings.push('No <organization> elements found inside <organizations>.');
  }
  if (resources.length === 0) {
    parseWarnings.push('No <resource> elements found inside <resources>.');
  }

  return {
    identifier,
    version,
    xmlBase,
    scormVersion,
    namespaces,
    metadata,
    defaultOrganization: defaultOrganization || organizations[0]?.identifier || '',
    organizations,
    resources,
    rawXml,
    unknownTagsPreserved,
    parseWarnings,
  };
}

function normalizeRelPath(p: string): string {
  return p
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '');
}

export function isoDurationToScorm12Time(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{2,4}:\d{2}:\d{2}(?:\.\d{1,2})?$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return trimmed;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0) + days * 24;
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const hStr = String(hours).padStart(4, '0');
  const mStr = String(mins).padStart(2, '0');
  const sStr = secs.toFixed(2).padStart(5, '0');
  return `${hStr}:${mStr}:${sStr}`;
}

/**
 * Updates editable fields on an existing imsmanifest.xml while preserving unknown XML tags,
 * custom namespaces, SCORM 2004 sequencing/completionThreshold nodes, and extension attributes.
 */
export function serializeUpdatedManifest(updated: ParsedManifest): string {
  const parser = new XMLParser(parserOptions);
  const parsed = updated.rawXml
    ? (parser.parse(updated.rawXml) as Record<string, unknown>)
    : ({ manifest: {} } as Record<string, unknown>);

  const manifestKey =
    Object.keys(parsed).find((k) => k === 'manifest' || k.endsWith(':manifest')) ?? 'manifest';
  const manifestNode = ((parsed[manifestKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;

  manifestNode['@_identifier'] = updated.identifier || 'MANIFEST_01';
  if (updated.version) manifestNode['@_version'] = updated.version;
  if (updated.xmlBase) manifestNode['@_xml:base'] = updated.xmlBase;
  else delete manifestNode['@_xml:base'];

  const is2004 = updated.scormVersion.startsWith('2004');

  if (!is2004) {
    if (!manifestNode['@_xmlns']) {
      manifestNode['@_xmlns'] = 'http://www.imsproject.org/xsd/imscp_rootv1p1p2';
    }
    manifestNode['@_xmlns:adlcp'] = 'http://www.adlnet.org/xsd/adlcp_rootv1p2';
    delete manifestNode['@_xmlns:adlseq'];
    delete manifestNode['@_xmlns:adlnav'];
    delete manifestNode['@_xmlns:imsss'];
  } else {
    if (!manifestNode['@_xmlns']) {
      manifestNode['@_xmlns'] = 'http://www.imsglobal.org/xsd/imscp_v1p1';
    }
    if (!manifestNode['@_xmlns:adlcp']) {
      manifestNode['@_xmlns:adlcp'] = 'http://www.adlnet.org/xsd/adlcp_v1p3';
    }
  }

  // Ensure standard metadata while keeping existing LOM/children
  const metaKey = Object.keys(manifestNode).find((k) => k === 'metadata' || k.endsWith(':metadata')) ?? 'metadata';
  const metaNode = ((manifestNode[metaKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const schemaTag = Object.keys(metaNode).find((k) => k === 'schema' || k.endsWith(':schema')) ?? 'schema';
  const schemaVerTag =
    Object.keys(metaNode).find((k) => k === 'schemaversion' || k.endsWith(':schemaversion')) ?? 'schemaversion';
  metaNode[schemaTag] = updated.metadata.schema || 'ADL SCORM';
  metaNode[schemaVerTag] = updated.metadata.schemaversion || (is2004 ? '2004 3rd Edition' : '1.2');
  manifestNode[metaKey] = metaNode;

  // Build lookup maps of existing raw XML nodes so sequencing, objectives, and custom attributes survive edits
  const orgsKey =
    Object.keys(manifestNode).find((k) => k === 'organizations' || k.endsWith(':organizations')) ?? 'organizations';
  const orgsNode = ((manifestNode[orgsKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;

  const existingOrgMap = new Map<string, Record<string, unknown>>();
  const existingItemMap = new Map<string, Record<string, unknown>>();
  const collectExistingItems = (node: Record<string, unknown>) => {
    const id = String(node['@_identifier'] ?? '');
    if (id) existingItemMap.set(id, node);
    for (const child of ensureArray(findTagByLocalName(node, 'item') as Record<string, unknown>[])) {
      if (child && typeof child === 'object') collectExistingItems(child);
    }
  };
  for (const orgRaw of ensureArray(findTagByLocalName(orgsNode, 'organization') as Record<string, unknown>[])) {
    if (!orgRaw || typeof orgRaw !== 'object') continue;
    const oid = String(orgRaw['@_identifier'] ?? '');
    if (oid) existingOrgMap.set(oid, orgRaw);
    for (const child of ensureArray(findTagByLocalName(orgRaw, 'item') as Record<string, unknown>[])) {
      if (child && typeof child === 'object') collectExistingItems(child);
    }
  }

  const validDefaultOrg =
    updated.defaultOrganization && updated.organizations.some((o) => o.identifier === updated.defaultOrganization)
      ? updated.defaultOrganization
      : updated.organizations[0]?.identifier || '';
  if (validDefaultOrg) {
    orgsNode['@_default'] = validDefaultOrg;
  }

  const mapItemToXml = (item: ManifestItem): Record<string, unknown> => {
    const prev = existingItemMap.get(item.identifier);
    const out: Record<string, unknown> = prev ? { ...prev } : {};
    delete out['item'];
    for (const k of Object.keys(out)) {
      if (k.endsWith(':item')) delete out[k];
    }

    out['@_identifier'] = item.identifier;
    out['@_isvisible'] = item.isvisible !== false ? 'true' : 'false';

    const titleKey = Object.keys(out).find((k) => k === 'title' || k.endsWith(':title')) ?? 'title';
    out[titleKey] = item.title;

    if (item.identifierref) out['@_identifierref'] = item.identifierref;
    else delete out['@_identifierref'];

    if (item.parameters) out['@_parameters'] = item.parameters;
    else delete out['@_parameters'];

    if (!is2004) {
      if (item.masteryScore !== undefined && !Number.isNaN(item.masteryScore)) {
        out['adlcp:masteryscore'] = String(item.masteryScore);
      } else {
        delete out['adlcp:masteryscore'];
      }
      if (item.maxTimeAllowed) {
        out['adlcp:maxtimeallowed'] = isoDurationToScorm12Time(item.maxTimeAllowed);
      } else {
        delete out['adlcp:maxtimeallowed'];
      }
      if (item.timeLimitAction) {
        out['adlcp:timelimitaction'] = item.timeLimitAction;
      } else {
        delete out['adlcp:timelimitaction'];
      }
      if (item.dataFromLMS) {
        out['adlcp:datafromlms'] = item.dataFromLMS;
      } else {
        delete out['adlcp:datafromlms'];
      }
      delete out['adlcp:completionThreshold'];
      delete out['imsss:sequencing'];
    } else {
      if (item.completionThreshold !== undefined && !Number.isNaN(item.completionThreshold)) {
        out['adlcp:completionThreshold'] = String(item.completionThreshold);
      }
      if (item.maxTimeAllowed && item.sequencing && !out['imsss:sequencing']) {
        // Keep existing imsss:sequencing intact when present
      }
      // Remove SCORM 1.2-only elements if converted/serialized as 2004
      delete out['adlcp:masteryscore'];
      delete out['adlcp:maxtimeallowed'];
      delete out['adlcp:timelimitaction'];
      delete out['adlcp:datafromlms'];
    }

    if (item.children.length > 0) {
      out['item'] = item.children.map(mapItemToXml);
    }
    return out;
  };

  orgsNode['organization'] = updated.organizations.map((org) => {
    const prevOrg = existingOrgMap.get(org.identifier);
    const orgOut: Record<string, unknown> = prevOrg ? { ...prevOrg } : {};
    delete orgOut['item'];
    for (const k of Object.keys(orgOut)) {
      if (k.endsWith(':item')) delete orgOut[k];
    }
    orgOut['@_identifier'] = org.identifier;
    if (org.structure) orgOut['@_structure'] = org.structure;
    else delete orgOut['@_structure'];
    const orgTitleKey = Object.keys(orgOut).find((k) => k === 'title' || k.endsWith(':title')) ?? 'title';
    orgOut[orgTitleKey] = org.title;
    if (org.items.length > 0) {
      orgOut['item'] = org.items.map(mapItemToXml);
    }
    return orgOut;
  });
  manifestNode[orgsKey] = orgsNode;

  // Update resources while preserving extra attributes/metadata
  const resKey =
    Object.keys(manifestNode).find((k) => k === 'resources' || k.endsWith(':resources')) ?? 'resources';
  const resNode = ((manifestNode[resKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const existingResMap = new Map<string, Record<string, unknown>>();
  for (const rRaw of ensureArray(findTagByLocalName(resNode, 'resource') as Record<string, unknown>[])) {
    if (!rRaw || typeof rRaw !== 'object') continue;
    const rid = String(rRaw['@_identifier'] ?? '');
    if (rid) existingResMap.set(rid, rRaw);
  }

  resNode['resource'] = updated.resources.map((r) => {
    const prevRes = existingResMap.get(r.identifier);
    const out: Record<string, unknown> = prevRes ? { ...prevRes } : {};
    delete out['file'];
    delete out['dependency'];
    delete out['@_adlcp:scormtype'];
    delete out['@_adlcp:scormType'];
    delete out['@_scormType'];
    delete out['@_scormtype'];

    out['@_identifier'] = r.identifier;
    out['@_type'] = r.type || 'webcontent';
    if (is2004) {
      out['@_adlcp:scormType'] = r.scormType === 'sco' ? 'sco' : 'asset';
    } else {
      out['@_adlcp:scormtype'] = r.scormType === 'sco' ? 'sco' : 'asset';
    }
    if (r.href) out['@_href'] = r.href;
    else delete out['@_href'];
    if (r.xmlBase) out['@_xml:base'] = r.xmlBase;
    else delete out['@_xml:base'];
    if (r.files.length > 0) {
      out['file'] = Array.from(new Set(r.files)).map((f) => ({ '@_href': f }));
    }
    if (r.dependencies.length > 0) {
      out['dependency'] = Array.from(new Set(r.dependencies)).map((d) => ({ '@_identifierref': d }));
    }
    return out;
  });
  manifestNode[resKey] = resNode;

  parsed[manifestKey] = manifestNode;

  const builder = new XMLBuilder({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    format: true,
    indentBy: '  ',
    suppressEmptyNode: true,
    suppressBooleanAttributes: false,
  });

  const body = builder.build(parsed);
  return body.startsWith('<?xml') ? body : `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
}

export function flattenScos(organizations: ManifestOrganization[]): ManifestItem[] {
  const result: ManifestItem[] = [];
  const walk = (items: ManifestItem[]) => {
    for (const item of items) {
      if (item.identifierref) {
        result.push(item);
      }
      if (item.children.length > 0) {
        walk(item.children);
      }
    }
  };
  for (const org of organizations) {
    walk(org.items);
  }
  return result;
}

/** Resolve launch paths against the package file index, without rewriting manifest XML. */
export function resolveWorkspaceLaunches(manifest: ParsedManifest, manifestPath: string, files: string[]): ParsedManifest {
  const available = new Set(files);
  const lowerMap = new Map<string, string>();
  for (const f of files) {
    lowerMap.set(f.normalize('NFC').toLowerCase(), f);
  }
  const resources = new Map(manifest.resources.map((r) => [r.identifier, r]));
  const root = 'https://scorm.invalid/';
  const base = new URL(manifestPath.split('/').map(encodeURIComponent).join('/'), root);
  const safe = (value: string, parent: URL): URL => {
    const clean = value.replace(/\\/g, '/');
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(clean)) throw new Error('External or absolute launch path');
    const u = new URL(clean, parent);
    if (u.origin !== new URL(root).origin) throw new Error('External launch path');
    return u;
  };
  for (const item of flattenScos(manifest.organizations)) {
    const r = resources.get(item.identifierref ?? '');
    item.launchUrl = undefined;
    if (!r?.href) continue;
    try {
      let parent = base;
      if (manifest.xmlBase) parent = safe(manifest.xmlBase, parent);
      if (r.xmlBase) parent = safe(r.xmlBase, parent);
      const u = safe(r.href, parent);
      const rel = decodeURIComponent(u.pathname.slice(1));
      const matched = available.has(rel) ? rel : lowerMap.get(rel.normalize('NFC').toLowerCase());
      if (!matched || !/\.html?$/i.test(matched)) throw new Error('Launch HTML not found: ' + rel);
      item.launchUrl = matched;
    } catch (e) {
      manifest.parseWarnings.push(`${item.identifier}: ${String(e)}`);
    }
  }
  return manifest;
}

/**
 * Updates <file href="..."/> and <resource href="..."/> entries inside raw manifest XML
 * when workspace files are deleted or renamed/moved.
 */
export function updateManifestPathsAfterFileChange(
  rawXml: string,
  manifestRelPath: string,
  ops: {
    deletedPaths?: string[];
    deletedPrefixes?: string[];
    renamedFrom?: string;
    renamedTo?: string;
    isDirectory?: boolean;
  }
): string {
  if (!rawXml.trim()) return rawXml;
  try {
    const parsed = parseImsManifest(rawXml);
    const manifestDir = manifestRelPath.includes('/') ? manifestRelPath.slice(0, manifestRelPath.lastIndexOf('/')) : '';

    const toManifestSpace = (workspaceRel: string): string => {
      const clean = normalizeRelPath(workspaceRel);
      if (manifestDir && clean.startsWith(`${manifestDir}/`)) {
        return clean.slice(manifestDir.length + 1);
      }
      return clean;
    };

    const deletedSet = new Set((ops.deletedPaths ?? []).map(toManifestSpace));
    const deletedPrefixes = (ops.deletedPrefixes ?? []).map((p) => {
      const s = toManifestSpace(p).replace(/\/+$/, '');
      return s ? `${s}/` : '';
    }).filter(Boolean);

    const isDeleted = (href: string): boolean => {
      const norm = normalizeRelPath(href).split('?')[0].split('#')[0];
      if (deletedSet.has(norm)) return true;
      return deletedPrefixes.some((pref) => norm.startsWith(pref));
    };

    const renamedFromSpace = ops.renamedFrom ? toManifestSpace(ops.renamedFrom).replace(/\/+$/, '') : '';
    const renamedToSpace = ops.renamedTo ? toManifestSpace(ops.renamedTo).replace(/\/+$/, '') : '';

    const remapPath = (href: string): string => {
      if (!renamedFromSpace || !renamedToSpace) return href;
      const [basePart, suffix = ''] = href.split(/([?#].*)/, 2);
      const norm = normalizeRelPath(basePart);
      if (norm === renamedFromSpace) return renamedToSpace + suffix;
      if (ops.isDirectory && norm.startsWith(`${renamedFromSpace}/`)) {
        return `${renamedToSpace}${norm.slice(renamedFromSpace.length)}${suffix}`;
      }
      return href;
    };

    let changed = false;
    for (const r of parsed.resources) {
      const base = r.xmlBase ? `${r.xmlBase.replace(/\/+$/, '')}/` : '';
      const fullPath = (rel: string) => normalizeRelPath(`${base}${rel}`);

      if (r.href) {
        const nextHref = remapPath(r.href);
        if (nextHref !== r.href) {
          r.href = nextHref;
          changed = true;
        }
      }

      const nextFiles: string[] = [];
      for (const f of r.files) {
        if (isDeleted(fullPath(f))) {
          changed = true;
          continue;
        }
        const remapped = remapPath(f);
        if (remapped !== f) changed = true;
        if (!nextFiles.includes(remapped)) nextFiles.push(remapped);
      }
      if (nextFiles.length !== r.files.length) changed = true;
      r.files = nextFiles;
    }

    if (!changed) return rawXml;
    return serializeUpdatedManifest(parsed);
  } catch {
    return rawXml;
  }
}

/**
 * Synchronizes <resource><file href="..."/></resource> entries in imsmanifest.xml with
 * actual files present in the workspace (removes missing files and adds missing assets).
 */
export function syncManifestFilesWithWorkspace(
  rawXml: string,
  manifestRelPath: string,
  workspaceFiles: string[]
): string {
  const parsed = parseImsManifest(rawXml);
  const manifestDir = manifestRelPath.includes('/') ? manifestRelPath.slice(0, manifestRelPath.lastIndexOf('/')) : '';
  const relToManifest = workspaceFiles
    .map((p) => normalizeRelPath(p))
    .filter((p) => p.toLowerCase() !== normalizeRelPath(manifestRelPath).toLowerCase())
    .map((p) => (manifestDir && p.startsWith(`${manifestDir}/`) ? p.slice(manifestDir.length + 1) : p));

  const fileSet = new Set(relToManifest);
  const lowerMap = new Map<string, string>();
  for (const f of relToManifest) {
    lowerMap.set(f.normalize('NFC').toLowerCase(), f);
  }

  const allReferencedFiles = new Set<string>();
  for (const r of parsed.resources) {
    const base = r.xmlBase ? `${normalizeRelPath(r.xmlBase).replace(/\/+$/, '')}/` : '';
    if (r.href) {
      const cleanHref = normalizeRelPath(`${base}${r.href}`).split('?')[0].split('#')[0];
      const matchedHref = fileSet.has(cleanHref) ? cleanHref : lowerMap.get(cleanHref.normalize('NFC').toLowerCase());
      if (matchedHref && !r.xmlBase) {
        r.href = matchedHref;
      }
    }

    const nextFiles: string[] = [];
    for (const f of r.files) {
      const cleanF = normalizeRelPath(`${base}${f}`).split('?')[0].split('#')[0];
      const matched = fileSet.has(cleanF) ? cleanF : lowerMap.get(cleanF.normalize('NFC').toLowerCase());
      if (matched) {
        const stored = base && matched.startsWith(base) ? matched.slice(base.length) : matched;
        if (!nextFiles.includes(stored)) nextFiles.push(stored);
        allReferencedFiles.add(matched);
      }
    }
    r.files = nextFiles;
  }

  const primaryResource = parsed.resources.find((r) => r.scormType === 'sco') ?? parsed.resources[0];
  if (primaryResource) {
    for (const f of relToManifest) {
      if (f === 'imsmanifest.xml') continue;
      if (!allReferencedFiles.has(f)) {
        const base = primaryResource.xmlBase ? `${normalizeRelPath(primaryResource.xmlBase).replace(/\/+$/, '')}/` : '';
        const stored = base && f.startsWith(base) ? f.slice(base.length) : f;
        if (!primaryResource.files.includes(stored)) {
          primaryResource.files.push(stored);
        }
      }
    }
  }

  return serializeUpdatedManifest(parsed);
}

