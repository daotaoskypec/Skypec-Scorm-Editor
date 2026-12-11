import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import {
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

/**
 * Updates editable fields on an existing imsmanifest.xml while preserving unknown XML tags,
 * custom namespaces, and extension attributes.
 */
export function serializeUpdatedManifest(updated: ParsedManifest): string {
  const parser = new XMLParser(parserOptions);
  const parsed = updated.rawXml
    ? (parser.parse(updated.rawXml) as Record<string, unknown>)
    : ({ manifest: {} } as Record<string, unknown>);

  const manifestKey =
    Object.keys(parsed).find((k) => k === 'manifest' || k.endsWith(':manifest')) ?? 'manifest';
  const manifestNode = ((parsed[manifestKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;

  manifestNode['@_identifier'] = updated.identifier;
  if (updated.version) manifestNode['@_version'] = updated.version;
  if (updated.xmlBase) manifestNode['@_xml:base'] = updated.xmlBase;

  const is2004 = updated.scormVersion.startsWith('2004');

  // Ensure standard metadata
  const metaKey = Object.keys(manifestNode).find((k) => k === 'metadata' || k.endsWith(':metadata')) ?? 'metadata';
  const metaNode = ((manifestNode[metaKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  metaNode['schema'] = updated.metadata.schema || 'ADL SCORM';
  metaNode['schemaversion'] = updated.metadata.schemaversion || (is2004 ? '2004 3rd Edition' : '1.2');
  manifestNode[metaKey] = metaNode;

  // Update organizations
  const orgsKey =
    Object.keys(manifestNode).find((k) => k === 'organizations' || k.endsWith(':organizations')) ?? 'organizations';
  const orgsNode = ((manifestNode[orgsKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  orgsNode['@_default'] = updated.defaultOrganization;

  const mapItemToXml = (item: ManifestItem): Record<string, unknown> => {
    const out: Record<string, unknown> = {
      '@_identifier': item.identifier,
      '@_isvisible': item.isvisible ? 'true' : 'false',
      title: item.title,
    };
    if (item.identifierref) out['@_identifierref'] = item.identifierref;
    if (item.parameters) out['@_parameters'] = item.parameters;
    if (!is2004 && item.masteryScore !== undefined && !Number.isNaN(item.masteryScore)) {
      out['adlcp:masteryscore'] = String(item.masteryScore);
    }
    if (!is2004 && item.maxTimeAllowed) {
      out['adlcp:maxtimeallowed'] = item.maxTimeAllowed;
    }
    if (item.children.length > 0) {
      out['item'] = item.children.map(mapItemToXml);
    }
    return out;
  };

  orgsNode['organization'] = updated.organizations.map((org) => ({
    '@_identifier': org.identifier,
    ...(org.structure ? { '@_structure': org.structure } : {}),
    title: org.title,
    item: org.items.map(mapItemToXml),
  }));
  manifestNode[orgsKey] = orgsNode;

  // Update resources
  const resKey =
    Object.keys(manifestNode).find((k) => k === 'resources' || k.endsWith(':resources')) ?? 'resources';
  const resNode = ((manifestNode[resKey] as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  resNode['resource'] = updated.resources.map((r) => {
    const out: Record<string, unknown> = {
      '@_identifier': r.identifier,
      '@_type': r.type || 'webcontent',
    };
    if (is2004) {
      out['@_adlcp:scormType'] = r.scormType === 'sco' ? 'sco' : 'asset';
    } else {
      out['@_adlcp:scormtype'] = r.scormType === 'sco' ? 'sco' : 'asset';
    }
    if (r.href) out['@_href'] = r.href;
    if (r.xmlBase) out['@_xml:base'] = r.xmlBase;
    if (r.files.length > 0) {
      out['file'] = r.files.map((f) => ({ '@_href': f }));
    }
    if (r.dependencies.length > 0) {
      out['dependency'] = r.dependencies.map((d) => ({ '@_identifierref': d }));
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
  const resources = new Map(manifest.resources.map(r => [r.identifier, r]));
  const root = 'https://scorm.invalid/';
  const base = new URL(manifestPath.split('/').map(encodeURIComponent).join('/'), root);
  const safe = (value: string, parent: URL): URL => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/|\\)/i.test(value) || value.includes('\\')) throw new Error('External or absolute launch path');
    const u = new URL(value, parent);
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
      if (!available.has(rel) || !/\.html?$/i.test(rel)) throw new Error('Launch HTML not found: ' + rel);
      item.launchUrl = rel;
    } catch (e) { manifest.parseWarnings.push(`${item.identifier}: ${String(e)}`); }
  }
  return manifest;
}
