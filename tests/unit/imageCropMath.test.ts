import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCropDrag,
  createInitialCropRect,
  fitCropToAspectRatio,
  getRotatedDimensions,
  isCroppableRasterImagePath,
  resolveCropOutputFormat,
  resolveWorkspaceImagePath,
  rotateCropRect90,
} from '../../src/core/media/imageCropMath.ts';

test('isCroppableRasterImagePath and resolveCropOutputFormat classify raster vs SVG/external paths', () => {
  assert.equal(isCroppableRasterImagePath('assets/hero.png'), true);
  assert.equal(isCroppableRasterImagePath('img/photo.JPEG?v=1'), true);
  assert.equal(isCroppableRasterImagePath('img/banner.webp'), true);
  assert.equal(isCroppableRasterImagePath('assets/logo.svg'), false);
  assert.equal(isCroppableRasterImagePath('https://example.com/a.png'), false);
  assert.equal(isCroppableRasterImagePath('data:image/png;base64,AAA'), false);

  assert.deepEqual(resolveCropOutputFormat('img/photo.jpg'), { mime: 'image/jpeg', quality: 0.92 });
  assert.deepEqual(resolveCropOutputFormat('img/banner.webp'), { mime: 'image/webp', quality: 0.92 });
  assert.deepEqual(resolveCropOutputFormat('img/icon.png'), { mime: 'image/png' });
});

test('resolveWorkspaceImagePath resolves relative, sandbox, and parent paths safely', () => {
  assert.equal(
    resolveWorkspaceImagePath('../assets/slide1.png?t=123', 'lessons/module1/index.html'),
    'lessons/assets/slide1.png'
  );
  assert.equal(
    resolveWorkspaceImagePath('/scorm-sandbox/proj-1/media/pic.jpg?v=9', 'index.html', 'proj-1'),
    'media/pic.jpg'
  );
  assert.equal(resolveWorkspaceImagePath('https://cdn.example.com/a.png', 'index.html'), null);
});

test('crop rect initialization, drag bounds clamping, aspect lock, and 90-deg rotation work accurately', () => {
  const initSquare = createInitialCropRect(800, 400, 1);
  assert.deepEqual(initSquare, { x: 200, y: 0, width: 400, height: 400 });

  const moved = applyCropDrag(initSquare, 500, 100, 800, 400, 'move', 1);
  assert.equal(moved.x, 400);
  assert.equal(moved.y, 0);
  assert.equal(moved.width, 400);

  const resizedFree = applyCropDrag({ x: 100, y: 100, width: 200, height: 150 }, 900, 500, 800, 400, 'se', null);
  assert.equal(resizedFree.x, 100);
  assert.equal(resizedFree.y, 100);
  assert.equal(resizedFree.width, 700);
  assert.equal(resizedFree.height, 300);

  const resized16by9 = applyCropDrag({ x: 100, y: 50, width: 320, height: 180 }, 160, 0, 800, 400, 'se', 16 / 9);
  assert.equal(resized16by9.width, 480);
  assert.equal(resized16by9.height, 270);

  const fitted = fitCropToAspectRatio({ x: 0, y: 0, width: 800, height: 400 }, 800, 400, 1);
  assert.deepEqual(fitted, { x: 200, y: 0, width: 400, height: 400 });

  assert.deepEqual(getRotatedDimensions(800, 400, 90), { width: 400, height: 800 });
  const rotCw = rotateCropRect90({ x: 100, y: 50, width: 200, height: 100 }, 800, 400, 'cw');
  assert.deepEqual(rotCw, { x: 250, y: 100, width: 100, height: 200 });
});
