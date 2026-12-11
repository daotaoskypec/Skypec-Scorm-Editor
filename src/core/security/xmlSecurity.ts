export interface XmlSecurityCheckResult {
  safe: boolean;
  errors: string[];
  maxDepth: number;
}

const DEFAULT_MAX_XML_BYTES = 20 * 1024 * 1024; // 20 MB manifest limit
const DEFAULT_MAX_XML_DEPTH = 64;

/**
 * Guards XML input against XXE (External Entity Injection), Billion Laughs entity expansion,
 * excessive size, and excessive element nesting depth prior to parsing.
 */
export function validateXmlSafety(
  xmlContent: string,
  maxBytes: number = DEFAULT_MAX_XML_BYTES,
  maxDepth: number = DEFAULT_MAX_XML_DEPTH
): XmlSecurityCheckResult {
  const errors: string[] = [];

  if (new TextEncoder().encode(xmlContent).byteLength > maxBytes) {
    errors.push(`XML size exceeds safe maximum of ${maxBytes} bytes.`);
  }

  // Disallow DOCTYPE / ENTITY / SYSTEM / PUBLIC external declarations (XXE & Billion Laughs)
  if (/<!DOCTYPE\b/i.test(xmlContent)) {
    errors.push('XML DOCTYPE declarations are disallowed for XXE/entity-expansion protection.');
  }
  if (/<!ENTITY\b/i.test(xmlContent)) {
    errors.push('XML ENTITY declarations are disallowed for XXE/entity-expansion protection.');
  }

  // Approximate nesting depth check on opening/closing tags
  let depth = 0;
  let observedMaxDepth = 0;
  const tagRegex = /<(\/?)([a-zA-Z_][\w:.-]*)([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xmlContent)) !== null) {
    const isClosing = match[1] === '/';
    const isSelfClosing = match[4] === '/';
    if (!isClosing && !isSelfClosing) {
      depth += 1;
      if (depth > observedMaxDepth) {
        observedMaxDepth = depth;
      }
      if (depth > maxDepth) {
        errors.push(`XML element nesting depth (${depth}) exceeds safe limit (${maxDepth}).`);
        break;
      }
    } else if (isClosing) {
      depth = Math.max(0, depth - 1);
    }
  }

  return {
    safe: errors.length === 0,
    errors,
    maxDepth: observedMaxDepth,
  };
}
