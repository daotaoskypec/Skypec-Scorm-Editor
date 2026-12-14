import type { SupportLevel, VendorDetectionResult, VendorName } from '../../shared/types.ts';

export interface FileSignatureInput {
  relPath: string;
  sampleContent?: string;
}

export function detectAuthoringVendor(
  files: FileSignatureInput[],
  rawManifestXml: string
): VendorDetectionResult {
  const pathsLower = files.map((f) => f.relPath.toLowerCase());
  const allText = files
    .map((f) => f.sampleContent ?? '')
    .join('\n')
    .slice(0, 120_000);

  const has = (pattern: string) => pathsLower.some((p) => p.includes(pattern));

  // 1. Articulate Storyline
  if (
    has('story_content/') ||
    has('story.html') ||
    has('html5/data/js/paths.js') ||
    allText.includes('DS.appState') ||
    allText.includes('Articulate Storyline')
  ) {
    const versionMatch = allText.match(/Articulate Storyline\s*([0-9.]+)/i);
    return {
      vendor: 'Articulate Storyline',
      version: versionMatch?.[1] ?? '360 / 3',
      confidence: 0.94,
      editCapability: 'Partial',
      reasons: ['Detected story_content/ or story.html / DS runtime structures'],
      objectCapabilities: [
        { target: 'Manifest & Metadata', capability: 'Full', reason: 'Standard imsmanifest.xml editing supported' },
        { target: 'Media Assets (story_content)', capability: 'Asset', reason: 'Images/audio/video replaceable while preserving filenames' },
        { target: 'Compiled Slide JS (data.js / paths.js)', capability: 'Preview Only', reason: 'Proprietary Storyline slide JSON/SVG runtime requires adapter' },
      ],
    };
  }

  // 2. Articulate Rise 360
  if (
    has('scormcontent/') ||
    allText.includes('__riseData') ||
    allText.includes('Articulate Rise')
  ) {
    return {
      vendor: 'Articulate Rise 360',
      version: '360',
      confidence: 0.93,
      editCapability: 'Partial',
      reasons: ['Detected scormcontent/ bundle and Rise course payload'],
      objectCapabilities: [
        { target: 'Manifest & Metadata', capability: 'Full', reason: 'Standard imsmanifest.xml editing supported' },
        { target: 'Text & Quiz Blocks', capability: 'Partial', reason: 'Structured JSON/base64 payload editable when decoded cleanly' },
        { target: 'Rise Runtime Shell', capability: 'Source', reason: 'Bundled JS/CSS editable in Code Editor' },
      ],
    };
  }

  // 3. Adobe Captivate
  if (has('assets/js/cpm.js') || has('wr/') || allText.includes('cp.D') || allText.includes('Adobe Captivate')) {
    return {
      vendor: 'Adobe Captivate',
      version: 'HTML5',
      confidence: 0.9,
      editCapability: 'Partial',
      reasons: ['Detected CPM.js / Captivate player markers'],
      objectCapabilities: [
        { target: 'Manifest & Media', capability: 'Asset', reason: 'Media files and manifest editable safely' },
        { target: 'CPM.js Slide State', capability: 'Preview Only', reason: 'Minified Captivate runtime object graph' },
      ],
    };
  }

  // 4. iSpring Suite
  if (has('res/data/presentation.xml') || allText.includes('ispring') || has('data/player.js')) {
    return {
      vendor: 'iSpring Suite',
      version: 'HTML5',
      confidence: 0.9,
      editCapability: 'Partial',
      reasons: ['Detected iSpring presentation data / player scripts'],
      objectCapabilities: [
        { target: 'Manifest & Media', capability: 'Asset', reason: 'Audio/video/image replacement supported' },
        { target: 'Slide Vector Canvas', capability: 'Preview Only', reason: 'Proprietary slide renderer' },
      ],
    };
  }

  // 5. ActivePresenter
  if (has('rlprez.js') || allText.includes('Atomi ActivePresenter') || allText.includes('AP.Presentation')) {
    return {
      vendor: 'ActivePresenter',
      version: 'HTML5',
      confidence: 0.91,
      editCapability: 'Partial',
      reasons: ['Detected rlprez.js / Atomi ActivePresenter signatures'],
      objectCapabilities: [
        { target: 'Manifest & Assets', capability: 'Asset', reason: 'Assets and manifest editable' },
        { target: 'rlprez Runtime', capability: 'Source', reason: 'Editable via Code Editor with caution' },
      ],
    };
  }

  // 6. Lectora
  if (has('trivantis.js') || allText.includes('Trivantis') || allText.includes('Lectora')) {
    return {
      vendor: 'Lectora',
      version: 'HTML5',
      confidence: 0.9,
      editCapability: 'Full',
      reasons: ['Detected trivantis.js / Lectora HTML pages'],
      objectCapabilities: [
        { target: 'HTML Pages & Text', capability: 'Full', reason: 'Each page is standard HTML/CSS/JS' },
        { target: 'Media & Quiz', capability: 'Full', reason: 'Direct DOM & JS editing supported' },
      ],
    };
  }

  // 7. Standard / Custom HTML5 SCORM
  const hasHtml = pathsLower.some((p) => p.endsWith('.html') || p.endsWith('.htm'));
  const hasCanvasOnly = allText.includes('<canvas') && !allText.includes('<p');

  const vendor: VendorName = hasHtml ? 'Custom HTML5' : 'Unknown';
  const editCapability: SupportLevel = hasCanvasOnly ? 'Source' : hasHtml ? 'Full' : 'Unsupported';

  return {
    vendor,
    version: rawManifestXml.includes('2004') ? 'SCORM 2004 HTML5' : 'SCORM 1.2 HTML5',
    confidence: hasHtml ? 0.96 : 0.4,
    editCapability,
    reasons: [
      hasHtml
        ? 'Standard semantic HTML5/CSS/JS package — full visual, text, quiz & code editing available'
        : 'No recognizable HTML entry files detected',
    ],
    objectCapabilities: [
      { target: 'HTML/DOM Content', capability: editCapability, reason: 'Direct DOM-to-source mapping supported' },
      { target: 'Media & Assets', capability: 'Full', reason: 'Direct asset replacement & reference updates' },
      { target: 'Manifest & Quiz', capability: 'Full', reason: 'Manifest XML & structured quiz editing supported' },
    ],
  };
}
