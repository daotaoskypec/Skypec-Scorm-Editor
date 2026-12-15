import * as cheerio from 'cheerio';
import path from 'node:path';
import type { ButtonActionConfig, TextSegment, VisualElementSelection } from '../../shared/types.ts';
import { sanitizeButtonAction } from './slideOverrides.ts';
import { injectEffectsStyleIntoHtml } from './elementEffects.ts';

const PLACEHOLDER_REGEX = /(\{\{[^}]+\}\}|\$\{[^}]+\}|%[sd]|\[[A-Z0-9_]+\])/g;

export function extractPlaceholders(text: string): string[] {
  const matches = text.match(PLACEHOLDER_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
}

const LEAF_TEXT_TAGS = 'h1, h2, h3, h4, h5, h6, p, li, button, label, a, span, td, th, figcaption';
type CheerioAnyNode = ReturnType<cheerio.CheerioAPI>[number];
type CheerioTagNode = Extract<CheerioAnyNode, { tagName: string }>;

function isTagNode(node: unknown): node is CheerioTagNode {
  return Boolean(node && typeof node === 'object' && 'type' in node && (node as { type?: string }).type === 'tag' && 'tagName' in node);
}

function buildDeterministicSelector($: cheerio.CheerioAPI, el: CheerioTagNode): string {
  const $el = $(el);
  const insertId = $el.attr('data-studio-insert-id');
  if (insertId) return `[data-studio-insert-id="${insertId}"]`;
  const dataId = $el.attr('data-edit-id');
  if (dataId && $(`[data-edit-id="${dataId}"]`).length === 1) {
    return `[data-edit-id="${dataId}"]`;
  }
  const idAttr = $el.attr('id');
  if (idAttr && /^[A-Za-z][A-Za-z0-9_-]*$/.test(idAttr) && $(`#${idAttr}`).length === 1) {
    return `#${idAttr}`;
  }

  const parts: string[] = [];
  let cur: CheerioTagNode | null = el;
  while (cur) {
    const tag = cur.tagName.toLowerCase();
    const $cur = $(cur);
    const curId = $cur.attr('id');
    if (curId && /^[A-Za-z][A-Za-z0-9_-]*$/.test(curId) && $(`#${curId}`).length === 1 && cur !== el) {
      parts.unshift(`#${curId}`);
      break;
    }
    if (tag === 'html') break;
    if (tag === 'body') {
      parts.unshift('body');
      break;
    }
    const parent: unknown = cur.parent;
    if (isTagNode(parent)) {
      const sameTagSiblings = $(parent).children(tag);
      if (sameTagSiblings.length > 1) {
        const index = sameTagSiblings.index(cur) + 1;
        parts.unshift(`${tag}:nth-of-type(${index})`);
      } else {
        parts.unshift(tag);
      }
      cur = parent;
    } else {
      parts.unshift(tag);
      break;
    }
  }
  return parts.join(' > ');
}

export function findCheerioTarget($: cheerio.CheerioAPI, selector: string): ReturnType<cheerio.CheerioAPI> {
  if (!selector) return $([]);
  try {
    const direct = $(selector).first();
    if (direct.length > 0) return direct;
  } catch {
    // Try fallbacks below
  }
  if (selector.includes('tbody')) {
    const withoutTbody = selector
      .replace(/\s*>\s*tbody(?::nth-(?:of-type|child)\(\d+\))?/gi, '')
      .replace(/\btbody\s*>\s*/gi, '');
    if (withoutTbody && withoutTbody !== selector) {
      try {
        const fallback = $(withoutTbody).first();
        if (fallback.length > 0) return fallback;
      } catch {
        // Ignore invalid fallback
      }
    }
  }
  return $([]);
}

export function extractTextSegmentsFromHtml(
  projectId: string,
  filePath: string,
  htmlContent: string,
  language = 'vi'
): TextSegment[] {
  const $ = cheerio.load(htmlContent, { xml: false });
  const segments: TextSegment[] = [];

  $(LEAF_TEXT_TAGS).each((idx, el) => {
    const $el = $(el);
    // Skip elements that wrap block children to avoid duplicate parent/child extraction
    if ($el.children('h1,h2,h3,h4,h5,h6,p,li,div,table,ul,ol,button').length > 0) {
      return;
    }
    const rawText = $el.text().replace(/\s+/g, ' ').trim();
    if (!rawText || rawText.length < 2) return;

    const tagName = el.tagName?.toLowerCase() ?? 'node';
    const selector = buildDeterministicSelector($, el);

    segments.push({
      id: `${projectId}::${filePath}::${selector}::${idx}`,
      projectId,
      filePath,
      selector,
      nodeType: tagName,
      originalText: rawText,
      currentText: rawText,
      language,
      status: 'original',
      placeholders: extractPlaceholders(rawText),
    });
  });

  // Also extract <title>
  const docTitle = $('head > title').text().trim();
  if (docTitle) {
    segments.unshift({
      id: `${projectId}::${filePath}::head>title::doc`,
      projectId,
      filePath,
      selector: 'head > title',
      nodeType: 'title',
      originalText: docTitle,
      currentText: docTitle,
      language,
      status: 'original',
      placeholders: extractPlaceholders(docTitle),
    });
  }

  return segments;
}

export function applyTextEditsToHtml(
  htmlContent: string,
  edits: Array<{ selector: string; originalText: string; newText: string }>
): { updatedHtml: string; appliedCount: number; warnings: string[] } {
  const $ = cheerio.load(htmlContent, { xml: false });
  let appliedCount = 0;
  const warnings: string[] = [];

  for (const edit of edits) {
    const expectedPlaceholders = extractPlaceholders(edit.originalText);
    for (const ph of expectedPlaceholders) {
      if (!edit.newText.includes(ph)) {
        warnings.push(`Placeholder '${ph}' missing in edited text for ${edit.selector}`);
      }
    }

    if (edit.selector === 'head > title') {
      $('head > title').text(edit.newText);
      appliedCount += 1;
      continue;
    }

    const normOriginal = edit.originalText.replace(/\s+/g, ' ').trim();
    const eqMatch = edit.selector.match(/^([a-zA-Z0-9_-]+):eq\((\d+)\)$/);
    let $target: ReturnType<cheerio.CheerioAPI> = $([]);

    if (eqMatch) {
      const candidate = $(LEAF_TEXT_TAGS).eq(Number(eqMatch[2]));
      const candText = candidate.text().replace(/\s+/g, ' ').trim();
      if (candidate.length > 0 && (!normOriginal || candText === normOriginal)) {
        $target = candidate;
      }
    } else {
      $target = findCheerioTarget($, edit.selector);
    }

    if ($target.length === 0) {
      // Fallback: find exact text match on leaf text elements
      $(LEAF_TEXT_TAGS).each((_, el) => {
        const $el = $(el);
        if ($el.children('h1,h2,h3,h4,h5,h6,p,li,div,table,ul,ol,button').length > 0) return;
        if ($el.text().replace(/\s+/g, ' ').trim() === normOriginal) {
          $target = $el;
          return false;
        }
      });
    }

    if ($target.length > 0) {
      const children = $target.children();
      const nonEmptyTextNodes = $target
        .contents()
        .filter((_, node) => node.type === 'text' && $(node).text().trim() !== '');
      const singleChildTag = children.length === 1 ? children[0].tagName?.toLowerCase() : '';
      const isSingleInlineChild =
        children.length === 1 &&
        nonEmptyTextNodes.length === 0 &&
        ['strong', 'em', 'b', 'i', 'u', 'span', 'small', 'mark', 'code'].includes(singleChildTag || '');

      if (isSingleInlineChild) {
        children.first().text(edit.newText);
      } else {
        $target.text(edit.newText);
      }
      appliedCount += 1;
    } else {
      warnings.push(`Selector not found in HTML: ${edit.selector}`);
    }
  }

  return { updatedHtml: $.html(), appliedCount, warnings };
}

const BLOCK_CHILD_SELECTOR =
  'h1,h2,h3,h4,h5,h6,p,div,section,article,aside,header,footer,main,nav,ul,ol,li,table,thead,tbody,tr,td,th,blockquote,pre,form,figure,figcaption,video,audio,iframe,button,select,textarea,input';

const SKIP_DATA_TEXT_FILES = new Set([
  'studio-overrides.json',
  'audio-manifest.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'gt083-runtime-profile.json',
  'manifest.json',
]);

const SKIP_DATA_KEYS = new Set([
  'id',
  'course_id',
  'section_id',
  'quiz_slide_id',
  'source_slide_id',
  'source_question_id',
  'source_ref',
  'scorm_version',
  'brand',
  'src',
  'alt',
  'role',
  'kind',
  'type',
  'mime',
  'mimetype',
  'image_map',
  'correct_order',
  'questions',
  'quiz_slides',
]);

function parseRelaxedJsLiteral(src: string): { ok: true; value: unknown } | { ok: false } {
  let pos = 0;
  const len = src.length;

  const skipWsAndComments = () => {
    while (pos < len) {
      const ch = src[pos];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        pos += 1;
        continue;
      }
      if (ch === '/' && src[pos + 1] === '/') {
        pos += 2;
        while (pos < len && src[pos] !== '\n' && src[pos] !== '\r') pos += 1;
        continue;
      }
      if (ch === '/' && src[pos + 1] === '*') {
        pos += 2;
        while (pos < len && !(src[pos] === '*' && src[pos + 1] === '/')) pos += 1;
        if (pos >= len) throw new Error('Unterminated block comment');
        pos += 2;
        continue;
      }
      break;
    }
  };

  const parseString = (quote: string): string => {
    pos += 1;
    let out = '';
    while (pos < len) {
      const ch = src[pos];
      if (ch === quote) {
        pos += 1;
        return out;
      }
      if (quote === '`' && ch === '$' && src[pos + 1] === '{') {
        throw new Error('Template interpolation not supported');
      }
      if (ch === '\\') {
        pos += 1;
        if (pos >= len) throw new Error('Unterminated escape');
        const esc = src[pos++];
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc === 'b') out += '\b';
        else if (esc === 'f') out += '\f';
        else if (esc === '\\' || esc === '\'' || esc === '"' || esc === '`') out += esc;
        else if (esc === 'u') {
          const hex = src.slice(pos, pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('Invalid unicode escape');
          out += String.fromCharCode(parseInt(hex, 16));
          pos += 4;
        } else if (esc === 'x') {
          const hex = src.slice(pos, pos + 2);
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('Invalid hex escape');
          out += String.fromCharCode(parseInt(hex, 16));
          pos += 2;
        } else if (esc === '\n') {
          // line continuation
        } else if (esc === '\r') {
          if (src[pos] === '\n') pos += 1;
        } else {
          out += esc;
        }
        continue;
      }
      out += ch;
      pos += 1;
    }
    throw new Error('Unterminated string');
  };

  const parseIdentifier = (): string => {
    const start = pos;
    const first = src[pos];
    if (!/[A-Za-z_$]/.test(first)) throw new Error('Invalid identifier');
    pos += 1;
    while (pos < len && /[A-Za-z0-9_$]/.test(src[pos])) pos += 1;
    return src.slice(start, pos);
  };

  const parseNumber = (): number => {
    const rest = src.slice(pos);
    const numMatch = rest.match(/^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/);
    if (!numMatch) throw new Error('Invalid number');
    pos += numMatch[0].length;
    const n = Number(numMatch[0]);
    if (!Number.isFinite(n)) throw new Error('Non-finite number');
    return n;
  };

  const parseValue = (): unknown => {
    skipWsAndComments();
    if (pos >= len) throw new Error('Unexpected EOF');
    const ch = src[pos];
    if (ch === '{') return parseObject();
    if (ch === '[') return parseArray();
    if (ch === '"' || ch === '\'' || ch === '`') return parseString(ch);
    if (ch === '-' || ch === '+' || ch === '.' || (ch >= '0' && ch <= '9')) return parseNumber();
    if (/[A-Za-z_$]/.test(ch)) {
      const ident = parseIdentifier();
      if (ident === 'true') return true;
      if (ident === 'false') return false;
      if (ident === 'null' || ident === 'undefined') return null;
      throw new Error(`Unsupported identifier: ${ident}`);
    }
    throw new Error(`Unexpected char: ${ch}`);
  };

  const parseArray = (): unknown[] => {
    pos += 1; // '['
    const arr: unknown[] = [];
    while (true) {
      skipWsAndComments();
      if (pos >= len) throw new Error('Unterminated array');
      if (src[pos] === ']') {
        pos += 1;
        return arr;
      }
      arr.push(parseValue());
      skipWsAndComments();
      if (src[pos] === ',') {
        pos += 1;
        continue;
      }
      if (src[pos] === ']') {
        pos += 1;
        return arr;
      }
      throw new Error('Expected comma or ]');
    }
  };

  const parseObject = (): Record<string, unknown> => {
    pos += 1; // '{'
    const obj: Record<string, unknown> = {};
    while (true) {
      skipWsAndComments();
      if (pos >= len) throw new Error('Unterminated object');
      if (src[pos] === '}') {
        pos += 1;
        return obj;
      }
      let key: string;
      const ch = src[pos];
      if (ch === '"' || ch === '\'' || ch === '`') {
        key = parseString(ch);
      } else if (/[A-Za-z_$]/.test(ch)) {
        key = parseIdentifier();
      } else if (ch >= '0' && ch <= '9') {
        key = String(parseNumber());
      } else {
        throw new Error('Invalid object key');
      }
      skipWsAndComments();
      if (src[pos] !== ':') throw new Error('Expected : after key');
      pos += 1;
      const val = parseValue();
      if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
        obj[key] = val;
      }
      skipWsAndComments();
      if (src[pos] === ',') {
        pos += 1;
        continue;
      }
      if (src[pos] === '}') {
        pos += 1;
        return obj;
      }
      throw new Error('Expected comma or }');
    }
  };

  try {
    const value = parseValue();
    skipWsAndComments();
    if (pos !== len) return { ok: false };
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

export function parseJsDataAssignment(
  content: string
): { prefix: string; parsed: unknown; suffix: string } | null {
  const match = content.match(
    /^((?:\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\r\n]*)\s*)*\s*(?:(?:window|globalThis|self)(?:\.[A-Za-z0-9_$]+|\[['"][^'"]+['"]\])|(?:var|let|const)\s+[A-Za-z0-9_$]+|export\s+default|(?:module\.)?exports(?:\.[A-Za-z0-9_$]+)?)\s*(?:=\s*|\s+))([\s\S]+?)(\s*;?\s*)$/
  );
  if (!match) return null;
  const [, prefix, rawBody, suffix] = match;
  let trimmedBody = rawBody.trim();

  // Handle JSON.parse("...") wrapper safely
  const jsonParseCall = trimmedBody.match(/^JSON\.parse\(\s*([\s\S]+?)\s*\)$/);
  if (jsonParseCall) {
    const innerLit = parseRelaxedJsLiteral(jsonParseCall[1]);
    if (innerLit.ok && typeof innerLit.value === 'string') {
      try {
        const parsed = JSON.parse(innerLit.value);
        return { prefix, parsed, suffix };
      } catch {
        return null;
      }
    }
    return null;
  }

  try {
    const parsed = JSON.parse(trimmedBody);
    return { prefix, parsed, suffix };
  } catch {
    const relaxed = parseRelaxedJsLiteral(trimmedBody);
    if (relaxed.ok && relaxed.value && typeof relaxed.value === 'object') {
      return { prefix, parsed: relaxed.value, suffix };
    }
    return null;
  }
}

function isEditableDataString(keyName: string, val: string): boolean {
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 2) return false;
  const lowerKey = keyName.toLowerCase();
  if (SKIP_DATA_KEYS.has(lowerKey)) return false;
  if (/^[A-Z0-9_-]{2,24}$/.test(trimmed)) return false;
  if (/^(https?:|mailto:|data:|blob:|\/)/i.test(trimmed)) return false;
  if (/\.(mp3|wav|ogg|m4a|mp4|webm|png|jpe?g|gif|webp|svg|html?|js|css|json|xml|pdf)$/i.test(trimmed)) {
    return false;
  }
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return false;
  if (/^(completed|passed|failed|incomplete|choice|reveal|sequence|matching|classification|single_choice|multiple_choice|true_false)$/i.test(trimmed)) {
    return false;
  }
  return true;
}

export function extractTextSegmentsFromDataFile(
  projectId: string,
  filePath: string,
  content: string,
  ext: string,
  language = 'vi'
): TextSegment[] {
  const baseName = path.posix.basename(filePath).toLowerCase();
  if (SKIP_DATA_TEXT_FILES.has(baseName)) return [];

  let root: unknown = null;
  const lowerExt = ext.toLowerCase();
  if (lowerExt === '.json') {
    try {
      root = JSON.parse(content);
    } catch {
      return [];
    }
  } else if (lowerExt === '.js') {
    const jsParsed = parseJsDataAssignment(content);
    if (!jsParsed) return [];
    root = jsParsed.parsed;
  } else {
    return [];
  }

  if (!root || typeof root !== 'object') return [];
  const rootObj = root as Record<string, unknown>;
  const hasModulesWithTheory =
    Array.isArray(rootObj.modules) &&
    rootObj.modules.some((m) => m && typeof m === 'object' && Array.isArray((m as Record<string, unknown>).theory));

  const segments: TextSegment[] = [];
  let segIdx = 0;

  const visit = (node: unknown, jsonPath: string, keyName: string) => {
    if (typeof node === 'string') {
      if (!isEditableDataString(keyName, node)) return;
      const cleanText = node.replace(/\s+/g, ' ').trim();
      const selector = `data:${jsonPath}`;
      segments.push({
        id: `${projectId}::${filePath}::${selector}::${segIdx++}`,
        projectId,
        filePath,
        selector,
        nodeType: keyName || 'text',
        originalText: cleanText,
        currentText: cleanText,
        language,
        status: 'original',
        placeholders: extractPlaceholders(cleanText),
      });
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        visit(node[i], `${jsonPath}[${i}]`, keyName);
      }
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (SKIP_DATA_KEYS.has(k.toLowerCase())) continue;
        // Avoid extracting duplicate root `theory` array when `modules[*].theory` covers the same slides
        if (jsonPath === '$' && k === 'theory' && hasModulesWithTheory) continue;
        visit(v, `${jsonPath}.${k}`, k);
      }
    }
  };

  visit(root, '$', 'root');
  return segments;
}

function setValueAtDataPath(root: unknown, selectorPath: string, newText: string): boolean {
  if (!selectorPath.startsWith('data:$.')) return false;
  const expr = selectorPath.slice('data:$'.length);
  const tokens: Array<string | number> = [];
  const tokenRe = /\.([A-Za-z0-9_$]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  let lastIndex = 0;
  while ((m = tokenRe.exec(expr)) !== null) {
    if (m.index !== lastIndex) return false;
    lastIndex = tokenRe.lastIndex;
    if (m[1] !== undefined) tokens.push(m[1]);
    else if (m[2] !== undefined) tokens.push(Number(m[2]));
  }
  if (lastIndex !== expr.length || tokens.length === 0) return false;

  let cur: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const tok = tokens[i];
    if (cur == null || typeof cur !== 'object') return false;
    cur = (cur as Record<string | number, unknown>)[tok];
  }
  const finalTok = tokens[tokens.length - 1];
  if (cur == null || typeof cur !== 'object') return false;
  const container = cur as Record<string | number, unknown>;
  if (typeof container[finalTok] !== 'string') return false;
  container[finalTok] = newText;
  return true;
}

export function applyTextEditsToDataFile(
  content: string,
  ext: string,
  edits: Array<{ selector: string; originalText: string; newText: string }>
): { updatedContent: string; appliedCount: number; warnings: string[] } {
  const lowerExt = ext.toLowerCase();
  let root: unknown = null;
  let jsWrap: { prefix: string; suffix: string } | null = null;

  if (lowerExt === '.json') {
    try {
      root = JSON.parse(content);
    } catch {
      return { updatedContent: content, appliedCount: 0, warnings: ['Không thể phân tích JSON nguồn.'] };
    }
  } else if (lowerExt === '.js') {
    const parsed = parseJsDataAssignment(content);
    if (!parsed) {
      return { updatedContent: content, appliedCount: 0, warnings: ['Tệp JS không phải dữ liệu JSON chuẩn.'] };
    }
    root = parsed.parsed;
    jsWrap = { prefix: parsed.prefix, suffix: parsed.suffix };
  } else {
    return { updatedContent: content, appliedCount: 0, warnings: [`Định dạng không hỗ trợ: ${ext}`] };
  }

  let appliedCount = 0;
  const warnings: string[] = [];

  for (const edit of edits) {
    const expectedPlaceholders = extractPlaceholders(edit.originalText);
    for (const ph of expectedPlaceholders) {
      if (!edit.newText.includes(ph)) {
        warnings.push(`Placeholder '${ph}' missing in edited text for ${edit.selector}`);
      }
    }

    let hit = false;
    if (edit.selector.startsWith('data:$.')) {
      hit = setValueAtDataPath(root, edit.selector, edit.newText);
    }
    // Sync duplicate string occurrences (e.g. root.theory alongside modules[].theory) or fallback by originalText
    const normOrig = edit.originalText.replace(/\s+/g, ' ').trim();
    if (normOrig.length >= 2 && normOrig !== edit.newText.replace(/\s+/g, ' ').trim()) {
      const mirrored = replaceMatchingJsonStrings(root, normOrig, edit.newText);
      if (mirrored.changed) {
        root = mirrored.next;
        hit = true;
      }
    }
    if (hit) {
      appliedCount += 1;
    } else {
      warnings.push(`Không tìm thấy mục văn bản trong dữ liệu: ${edit.selector}`);
    }
  }

  if (appliedCount === 0) {
    return { updatedContent: content, appliedCount: 0, warnings };
  }

  const updatedContent = jsWrap
    ? `${jsWrap.prefix}${JSON.stringify(root)}${jsWrap.suffix || ';'}`
    : JSON.stringify(root, null, 2);
  return { updatedContent, appliedCount, warnings };
}

export function applyVisualPatchToHtml(
  htmlContent: string,
  patch: {
    selector: string;
    textContent?: string;
    buttonAction?: ButtonActionConfig;
    styles?: Partial<VisualElementSelection['styles']>;
    attributes?: Record<string, string>;
    action?: 'update' | 'duplicate' | 'delete' | 'moveUp' | 'moveDown' | 'insert';
    insertSpec?: {
      id?: string;
      kind: 'text' | 'heading' | 'callout' | 'button' | 'rectangle' | 'ellipse' | 'line' | 'image' | 'audio' | 'video';
      textContent?: string;
      src?: string;
      label?: string;
      afterSelector?: string;
      buttonAction?: ButtonActionConfig;
      styles?: Record<string, string>;
    };
  }
): { updatedHtml: string; applied: boolean; movedSelector?: string } {
  const $ = cheerio.load(htmlContent, { xml: false });

  const findMovableSibling = (
    $el: ReturnType<cheerio.CheerioAPI>,
    dir: 'up' | 'down'
  ): ReturnType<cheerio.CheerioAPI> => {
    const skipTags = new Set(['script', 'style', 'link', 'meta', 'noscript']);
    let $sib = dir === 'up' ? $el.prev() : $el.next();
    while ($sib.length > 0) {
      const node = $sib[0];
      const tag = isTagNode(node) ? node.tagName.toLowerCase() : '';
      if (tag && !skipTags.has(tag)) {
        return $sib;
      }
      $sib = dir === 'up' ? $sib.prev() : $sib.next();
    }
    return $([]);
  };

  if (patch.action === 'insert' && patch.insertSpec) {
    let $container = $(patch.selector).first();
    if ($container.length === 0) {
      $container = $('main').first();
    }
    if ($container.length === 0) {
      $container = $('body').first();
    }
    if ($container.length === 0) {
      return { updatedHtml: htmlContent, applied: false };
    }
    const spec = patch.insertSpec;
    const styleStr = Object.entries(spec.styles || {})
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}: ${v}`)
      .join('; ');
    const idAttr = spec.id ? ` data-studio-insert-id="${spec.id}"` : '';
    const styleAttr = styleStr ? ` style="${styleStr}"` : '';
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const safeAction = spec.buttonAction ? sanitizeButtonAction(spec.buttonAction) : undefined;
    const actionAttr =
      safeAction && safeAction.type !== 'none'
        ? ` data-studio-action="${esc(JSON.stringify(safeAction))}"`
        : '';

    let snippet = '';
    if (['rectangle','ellipse','line'].includes(spec.kind)) {
      snippet = `<div${idAttr}${styleAttr}>${esc(spec.textContent || '')}</div>`;
    } else if (spec.kind === 'heading') {
      snippet = `<h2${idAttr}${styleAttr}>${esc(spec.textContent || 'Tiêu đề mới')}</h2>`;
    } else if (spec.kind === 'callout') {
      snippet = `<div${idAttr}${styleAttr}>${esc(spec.textContent || 'Ghi nhớ quan trọng')}</div>`;
    } else if (spec.kind === 'button') {
      snippet = `<button type="button"${idAttr}${actionAttr}${styleAttr}>${esc(spec.textContent || 'Nút tương tác')}</button>`;
    } else if (spec.kind === 'image') {
      snippet = `<img src="${esc(spec.src || '')}" alt="${esc(spec.label || 'Hình ảnh')}"${idAttr}${styleAttr} />`;
    } else if (spec.kind === 'audio') {
      snippet = `<div class="studio-audio-block"${idAttr}${styleAttr}><p style="margin:0 0 6px 0;font-weight:600;font-size:13px">${esc(spec.label || 'Thuyết minh bổ sung')}</p><audio controls src="${esc(spec.src || '')}" style="width:100%"></audio></div>`;
    } else if (spec.kind === 'video') {
      snippet = `<video controls src="${esc(spec.src || '')}"${idAttr}${styleAttr}></video>`;
    } else {
      snippet = `<p${idAttr}${styleAttr}>${esc(spec.textContent || 'Đoạn văn bản mới')}</p>`;
    }

    let insertedAfter = false;
    if (spec.afterSelector) {
      try {
        let $anchor = $(spec.afterSelector).first();
        while ($anchor.length > 0 && $anchor.parent().length > 0 && $anchor.parent()[0] !== $container[0]) {
          $anchor = $anchor.parent();
        }
        if ($anchor.length > 0 && $anchor.parent()[0] === $container[0] && $anchor[0] !== $container[0]) {
          $anchor.after(snippet);
          insertedAfter = true;
        }
      } catch {
        insertedAfter = false;
      }
    }
    if (!insertedAfter) {
      $container.append(snippet);
    }
    return { updatedHtml: $.html(), applied: true };
  }

  const $target = findCheerioTarget($, patch.selector);
  if ($target.length === 0) {
    return { updatedHtml: htmlContent, applied: false };
  }

  if (patch.action === 'delete') {
    $target.remove();
    return { updatedHtml: $.html(), applied: true };
  }

  if (patch.action === 'duplicate') {
    const clone = $target.clone();
    clone.removeAttr('id');
    clone.find('[id]').removeAttr('id');
    if (patch.insertSpec?.id) {
      clone.attr('data-studio-insert-id', patch.insertSpec.id);
    }
    $target.after(clone);
    return { updatedHtml: $.html(), applied: true };
  }

  if (patch.action === 'moveUp') {
    const $prev = findMovableSibling($target, 'up');
    if ($prev.length === 0) {
      return { updatedHtml: htmlContent, applied: false };
    }
    $prev.before($target);
    const movedSelector = isTagNode($target[0]) ? buildDeterministicSelector($, $target[0]) : undefined;
    return { updatedHtml: $.html(), applied: true, movedSelector };
  }

  if (patch.action === 'moveDown') {
    const $next = findMovableSibling($target, 'down');
    if ($next.length === 0) {
      return { updatedHtml: htmlContent, applied: false };
    }
    $next.after($target);
    const movedSelector = isTagNode($target[0]) ? buildDeterministicSelector($, $target[0]) : undefined;
    return { updatedHtml: $.html(), applied: true, movedSelector };
  }

  let mutated = false;
  if (patch.textContent !== undefined && $target.children(BLOCK_CHILD_SELECTOR).length === 0) {
    $target.text(patch.textContent);
    mutated = true;
  }

  if (patch.styles) {
    const existingStyle = $target.attr('style') ?? '';
    const styleMap = new Map<string, string>();
    for (const part of existingStyle.split(';')) {
      const [k, ...v] = part.split(':');
      if (k && v.length) {
        styleMap.set(k.trim().toLowerCase(), v.join(':').trim());
      }
    }
    for (const [prop, val] of Object.entries(patch.styles as Record<string, string | undefined>)) {
      if (val === undefined || val === '') continue;
      if (/expression\s*\(|javascript:/i.test(val)) continue;
      const cssName = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`).toLowerCase();
      if (!/^[a-z-]+$/.test(cssName)) continue;
      styleMap.set(cssName, val);
      mutated = true;
    }
    const merged = Array.from(styleMap.entries())
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    if (merged) {
      $target.attr('style', merged);
    }
  }

  if (patch.attributes) {
    for (const [k, v] of Object.entries(patch.attributes)) {
      if (/^on/i.test(k)) continue;
      if (k === 'href' || k === 'src') {
        const lower = v.trim().toLowerCase();
        if (lower.startsWith('javascript:') || lower.startsWith('data:text/html')) {
          continue; // Security block unsafe URI scheme
        }
      }
      if (v === '') {
        $target.removeAttr(k);
      } else {
        $target.attr(k, v);
      }
      mutated = true;
    }
  }

  if (patch.buttonAction) {
    const safeAction = sanitizeButtonAction(patch.buttonAction);
    if (!safeAction || safeAction.type === 'none') {
      $target.removeAttr('data-studio-action');
    } else {
      $target.attr('data-studio-action', JSON.stringify(safeAction));
    }
    mutated = true;
  }

  if (!mutated) {
    return { updatedHtml: htmlContent, applied: false };
  }

  return { updatedHtml: injectEffectsStyleIntoHtml($.html(), false), applied: true };
}

function replaceMatchingJsonStrings(
  node: unknown,
  normalizedOriginal: string,
  newText: string
): { next: unknown; changed: boolean } {
  if (typeof node === 'string') {
    if (node.replace(/\s+/g, ' ').trim() === normalizedOriginal) {
      return { next: newText, changed: true };
    }
    return { next: node, changed: false };
  }
  if (Array.isArray(node)) {
    let anyChanged = false;
    const out = node.map((item) => {
      const res = replaceMatchingJsonStrings(item, normalizedOriginal, newText);
      if (res.changed) anyChanged = true;
      return res.next;
    });
    return { next: anyChanged ? out : node, changed: anyChanged };
  }
  if (node && typeof node === 'object') {
    let anyChanged = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const res = replaceMatchingJsonStrings(v, normalizedOriginal, newText);
      if (res.changed) anyChanged = true;
      out[k] = res.next;
    }
    return { next: anyChanged ? out : node, changed: anyChanged };
  }
  return { next: node, changed: false };
}

export function applyDynamicTextPatchToContent(
  content: string,
  ext: string,
  originalText: string,
  newText: string
): { updatedContent: string; applied: boolean } {
  const normalizedOriginal = originalText.replace(/\s+/g, ' ').trim();
  if (normalizedOriginal.length < 2 || normalizedOriginal === newText.replace(/\s+/g, ' ').trim()) {
    return { updatedContent: content, applied: false };
  }

  const lowerExt = ext.toLowerCase();
  if (lowerExt === '.json') {
    try {
      const parsed = JSON.parse(content);
      const res = replaceMatchingJsonStrings(parsed, normalizedOriginal, newText);
      if (!res.changed) return { updatedContent: content, applied: false };
      return { updatedContent: JSON.stringify(res.next, null, 2), applied: true };
    } catch {
      return { updatedContent: content, applied: false };
    }
  }

  if (lowerExt === '.js') {
    const parsedJs = parseJsDataAssignment(content);
    if (!parsedJs) return { updatedContent: content, applied: false };
    const res = replaceMatchingJsonStrings(parsedJs.parsed, normalizedOriginal, newText);
    if (!res.changed) return { updatedContent: content, applied: false };
    return {
      updatedContent: `${parsedJs.prefix}${JSON.stringify(res.next)}${parsedJs.suffix || ';'}`,
      applied: true,
    };
  }

  return { updatedContent: content, applied: false };
}

export interface FileReferenceScan {
  targetPath: string;
  referenceType: 'html_attr' | 'css_url' | 'js_literal';
  isExternal: boolean;
  isDynamic: boolean;
}

export function scanFileReferences(relFilePath: string, content: string, ext: string): FileReferenceScan[] {
  const refs: FileReferenceScan[] = [];
  const baseDir = path.posix.dirname(relFilePath);
  const addRef = (rawRef: string, referenceType: FileReferenceScan['referenceType']) => {
    const cleaned = rawRef.split('#')[0].split('?')[0].trim();
    if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('mailto:') || cleaned.startsWith('javascript:')) {
      return;
    }
    const isExternal = /^https?:\/\//i.test(cleaned) || cleaned.startsWith('//');
    const resolved = isExternal
      ? cleaned
      : path.posix.normalize(path.posix.join(baseDir === '.' ? '' : baseDir, cleaned)).replace(/^\/+/, '');
    refs.push({
      targetPath: resolved,
      referenceType,
      isExternal,
      isDynamic: cleaned.includes('${') || cleaned.includes('+'),
    });
  };

  if (ext === '.html' || ext === '.htm') {
    const $ = cheerio.load(content);
    $('script[src], img[src], audio[src], video[src], source[src], track[src], iframe[src], embed[src]').each((_, el) => {
      const src = $(el).attr('src');
      if (src) addRef(src, 'html_attr');
    });
    $('link[href], a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (href && !href.startsWith('#')) addRef(href, 'html_attr');
    });
  } else if (ext === '.css') {
    const urlMatches = content.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi);
    for (const m of urlMatches) {
      if (m[1]) addRef(m[1], 'css_url');
    }
  }

  return refs;
}
