import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEffectPatchFromConfig,
  buildEffectsCssText,
  DEFAULT_ELEMENT_EFFECT_CONFIG,
  htmlUsesStudioEffects,
  injectEffectsStyleIntoHtml,
  parseEffectConfigFromElement,
  STUDIO_EFFECT_HOVER_ATTR,
  STUDIO_EFFECTS_STYLE_ID,
} from '../../src/core/editor/elementEffects.ts';
import { applyVisualPatchToHtml } from '../../src/core/editor/contentExtractor.ts';
import { buildStudioOverridesRuntimeJs, upsertSlideTransform, parseSlideOverrides } from '../../src/core/editor/slideOverrides.ts';

describe('elementEffects pure module', () => {
  it('builds keyframes and hover attribute CSS cleanly', () => {
    const css = buildEffectsCssText();
    assert.ok(css.includes('@keyframes studioFxFadeIn'));
    assert.ok(css.includes('@keyframes studioFxFloat'));
    assert.ok(css.includes('@keyframes studioFxSpinSlow'));
    assert.ok(css.includes('@keyframes studioFxFlipInX'));
    assert.ok(css.includes('@keyframes studioFxHeartbeat'));
    assert.ok(css.includes('@keyframes studioFxZoomOut'));
    assert.ok(css.includes(`[${STUDIO_EFFECT_HOVER_ATTR}="lift"]:hover`));
    assert.ok(css.includes(`[${STUDIO_EFFECT_HOVER_ATTR}="shineBorder"]:hover`));
  });

  it('builds valid style and attribute patches and round-trips through parser', () => {
    const cfg = {
      ...DEFAULT_ELEMENT_EFFECT_CONFIG,
      preset: 'slideUp' as const,
      loop: true,
      durationSec: 1.25,
      delaySec: 0.3,
      hover: 'glow' as const,
      rotateDeg: -12,
      scalePct: 120,
      blurPx: 1.5,
      brightnessPct: 115,
      contrastPct: 110,
      saturatePct: 130,
      grayscalePct: 20,
      sepiaPct: 15,
    };
    const patch = buildEffectPatchFromConfig(cfg);
    assert.ok(patch.styles.animation.includes('studioFxSlideUp'));
    assert.ok(patch.styles.animation.includes('1.25s'));
    assert.ok(patch.styles.animation.includes('0.3s'));
    assert.ok(patch.styles.animation.includes('infinite'));
    assert.equal(patch.styles.transform, 'rotate(-12deg) scale(1.2)');
    assert.equal(
      patch.styles.filter,
      'blur(1.5px) brightness(115%) contrast(110%) saturate(130%) grayscale(20%) sepia(15%)'
    );
    assert.equal(patch.attributes[STUDIO_EFFECT_HOVER_ATTR], 'glow');

    const parsed = parseEffectConfigFromElement(patch.styles, patch.attributes);
    assert.deepEqual(parsed, cfg);
  });

  it('parses computed matrix transform back into rotateDeg and scalePct', () => {
    // 90 deg rotation matrix: (0, 1, -1, 0, 0, 0)
    const parsed = parseEffectConfigFromElement({
      animation: 'none 0s ease 0s 1 normal none running none',
      transform: 'matrix(0, 1, -1, 0, 0, 0)',
      filter: 'none',
    });
    assert.equal(parsed.preset, 'none');
    assert.equal(parsed.rotateDeg, 90);
    assert.equal(parsed.scalePct, 100);
    assert.equal(parsed.blurPx, 0);
    assert.equal(parsed.brightnessPct, 100);
    assert.equal(parsed.contrastPct, 100);
  });

  it('idempotently injects effects style tag only when effects exist or forced', () => {
    const plain = '<html><head><title>A</title></head><body><p>Hello</p></body></html>';
    assert.equal(htmlUsesStudioEffects(plain), false);
    assert.equal(injectEffectsStyleIntoHtml(plain, false), plain);

    const animated = '<html><head><title>A</title></head><body><p style="animation: studioFxFadeIn 0.7s ease-out 0s 1 normal both">Hello</p></body></html>';
    assert.equal(htmlUsesStudioEffects(animated), true);
    const once = injectEffectsStyleIntoHtml(animated);
    assert.ok(once.includes(`id="${STUDIO_EFFECTS_STYLE_ID}"`));
    const twice = injectEffectsStyleIntoHtml(once);
    assert.equal(twice.match(new RegExp(STUDIO_EFFECTS_STYLE_ID, 'g'))?.length, 1);
  });

  it('persists and clears effects in applyVisualPatchToHtml and runtime overrides JS', () => {
    const html = '<html><head><title>Test</title></head><body><h1 id="title">Xin chào</h1></body></html>';
    const effectPatch = buildEffectPatchFromConfig({
      ...DEFAULT_ELEMENT_EFFECT_CONFIG,
      preset: 'float',
      loop: true,
      hover: 'lift',
      rotateDeg: 8,
    });

    const applied = applyVisualPatchToHtml(html, {
      selector: '#title',
      action: 'update',
      styles: effectPatch.styles,
      attributes: effectPatch.attributes,
    });
    assert.equal(applied.applied, true);
    assert.ok(applied.updatedHtml.includes(`id="${STUDIO_EFFECTS_STYLE_ID}"`));
    assert.ok(applied.updatedHtml.includes('studioFxFloat'));
    assert.ok(applied.updatedHtml.includes(`${STUDIO_EFFECT_HOVER_ATTR}="lift"`));

    const resetPatch = buildEffectPatchFromConfig(DEFAULT_ELEMENT_EFFECT_CONFIG);
    const cleared = applyVisualPatchToHtml(applied.updatedHtml, {
      selector: '#title',
      action: 'update',
      styles: resetPatch.styles,
      attributes: resetPatch.attributes,
    });
    assert.equal(cleared.applied, true);
    assert.ok(!/<h1\b[^>]*data-studio-fx-hover/.test(cleared.updatedHtml));
    assert.ok(cleared.updatedHtml.includes('animation: none'));

    const store = parseSlideOverrides(undefined);
    upsertSlideTransform(store, 'slide:s1', '#title', {
      styles: effectPatch.styles,
      attributes: effectPatch.attributes,
    });
    assert.equal(store.slides['slide:s1'].transforms['#title'].attributes?.[STUDIO_EFFECT_HOVER_ATTR], 'lift');
    const js = buildStudioOverridesRuntimeJs(store);
    assert.ok(js.includes(STUDIO_EFFECTS_STYLE_ID));
    assert.ok(js.includes('studioFxFadeIn'));
    assert.ok(js.includes('applyAttributesToEl'));
  });
});
