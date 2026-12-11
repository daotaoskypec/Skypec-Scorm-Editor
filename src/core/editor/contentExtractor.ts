import * as cheerio from 'cheerio';
import path from 'node:path';
import { ButtonActionConfig, TextSegment, VisualElementSelection } from '../../shared/types.ts';
import { sanitizeButtonAction } from './slideOverrides.ts';

const PLACEHOLDER_REGEX = /(\{\{[^}]+\}\}|\$\{[^}]+\}|%[sd]|\[[A-Z0-9_]+\])/g;

export function extractPlaceholders(text: string): string[] {
  const matches = text.match(PLACEHOLDER_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
}

export function extractTextSegmentsFromHtml(
  projectId: string,
  filePath: string,
  htmlContent: string,
  language = 'vi'
): TextSegment[] {
  const $ = cheerio.load(htmlContent, { xml: false });
  const segments: TextSegment[] = [];
  const targetTags = 'h1, h2, h3, h4, h5, h6, p, li, button, label, a, span, td, th, figcaption';

  $(targetTags).each((idx, el) => {
    const $el = $(el);
    // Skip elements that wrap block children to avoid duplicate parent/child extraction
    if ($el.children('h1,h2,h3,h4,h5,h6,p,li,div,table,ul,ol,button').length > 0) {
      return;
    }
    const rawText = $el.text().replace(/\s+/g, ' ').trim();
    if (!rawText || rawText.length < 2) return;

    const tagName = el.tagName?.toLowerCase() ?? 'node';
    const idAttr = $el.attr('id');
    const dataId = $el.attr('data-edit-id');
    const selector = dataId
      ? `[data-edit-id="${dataId}"]`
      : idAttr
      ? `#${idAttr}`
      : `${tagName}:eq(${idx})`;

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

    // Handle :eq(idx) selector or standard CSS selector
    const eqMatch = edit.selector.match(/^([a-zA-Z0-9_-]+):eq\((\d+)\)$/);
    let $target = eqMatch
      ? $('h1, h2, h3, h4, h5, h6, p, li, button, label, a, span, td, th, figcaption').eq(Number(eqMatch[2]))
      : $(edit.selector).first();

    if ($target.length === 0) {
      // Fallback: find exact text match on leaf text elements
      $('h1, h2, h3, h4, h5, h6, p, li, button, label, a, span, td, th, figcaption').each((_, el) => {
        const $el = $(el);
        if ($el.text().replace(/\s+/g, ' ').trim() === edit.originalText) {
          $target = $el;
          return false;
        }
      });
    }

    if ($target.length > 0) {
      // Preserve inner inline formatting if there is only one child span/strong, else replace text safely
      if ($target.children().length === 0) {
        $target.text(edit.newText);
      } else {
        // Replace first text node or full text when safe
        $target.text(edit.newText);
      }
      appliedCount += 1;
    } else {
      warnings.push(`Selector not found in HTML: ${edit.selector}`);
    }
  }

  return { updatedHtml: $.html(), appliedCount, warnings };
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
): { updatedHtml: string; applied: boolean } {
  const $ = cheerio.load(htmlContent, { xml: false });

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

  const $target = $(patch.selector).first();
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
    $target.after(clone);
    return { updatedHtml: $.html(), applied: true };
  }

  if (patch.action === 'moveUp') {
    const $prev = $target.prev();
    if ($prev.length > 0) {
      $prev.before($target);
    }
    return { updatedHtml: $.html(), applied: true };
  }

  if (patch.action === 'moveDown') {
    const $next = $target.next();
    if ($next.length > 0) {
      $next.after($target);
    }
    return { updatedHtml: $.html(), applied: true };
  }

  if (patch.textContent !== undefined && $target.children().length === 0) {
    $target.text(patch.textContent);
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
    const keyMap: Record<string, string> = {
      color: 'color',
      backgroundColor: 'background-color',
      fontSize: 'font-size',
      fontFamily: 'font-family',
      opacity: 'opacity',
      letterSpacing: 'letter-spacing',
      lineHeight: 'line-height',
      borderColor: 'border-color',
      borderWidth: 'border-width',
      borderStyle: 'border-style',
      boxShadow: 'box-shadow',

      textAlign: 'text-align',
      padding: 'padding',
      borderRadius: 'border-radius',
      fontWeight: 'font-weight',
      fontStyle: 'font-style',
      textDecoration: 'text-decoration',
      left: 'left',
      top: 'top',
      width: 'width',
      height: 'height',
      position: 'position',
      zIndex: 'z-index',
      display: 'display',
    };
    for (const [prop, cssName] of Object.entries(keyMap)) {
      const val = (patch.styles as Record<string, string | undefined>)[prop];
      if (val !== undefined && val !== '') {
        styleMap.set(cssName, val);
      }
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
      if (k === 'href' || k === 'src') {
        const lower = v.trim().toLowerCase();
        if (lower.startsWith('javascript:') || lower.startsWith('data:text/html')) {
          continue; // Security block unsafe URI scheme
        }
      }
      $target.attr(k, v);
    }
  }

  if (patch.buttonAction) {
    const safeAction = sanitizeButtonAction(patch.buttonAction);
    if (!safeAction || safeAction.type === 'none') {
      $target.removeAttr('data-studio-action');
    } else {
      $target.attr('data-studio-action', JSON.stringify(safeAction));
    }
  }

  return { updatedHtml: $.html(), applied: true };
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
    const match = content.match(
      /^(\s*(?:(?:window|globalThis|self)\.[A-Za-z0-9_$]+|(?:var|let|const)\s+[A-Za-z0-9_$]+)\s*=\s*)([\s\S]+?)(\s*;?\s*)$/
    );
    if (!match) return { updatedContent: content, applied: false };
    const [, prefix, jsonBody, suffix] = match;
    try {
      const parsed = JSON.parse(jsonBody);
      const res = replaceMatchingJsonStrings(parsed, normalizedOriginal, newText);
      if (!res.changed) return { updatedContent: content, applied: false };
      return {
        updatedContent: `${prefix}${JSON.stringify(res.next)}${suffix || ';'}`,
        applied: true,
      };
    } catch {
      return { updatedContent: content, applied: false };
    }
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
