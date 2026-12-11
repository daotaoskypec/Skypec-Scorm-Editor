import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { normalizeExportManifest } from './normalizeManifest.ts';

/**
 * Exports the active workspace content directory as a clean SCORM ZIP archive
 * ensuring imsmanifest.xml sits at the root and excluding internal backups,
 * temporary files, and simulator state.
 */
export async function exportWorkspaceAsZip(params: {
  workspaceContentDir: string;
  manifestRelPath: string;
}): Promise<{ buffer: Buffer; fileCount: number }> {
  const { workspaceContentDir, manifestRelPath } = params;
  const zip = new JSZip();

  // If manifest was nested in a subfolder, strip that common prefix so imsmanifest.xml is at ZIP root
  const stripPrefix =
    manifestRelPath !== 'imsmanifest.xml' && manifestRelPath.includes('/')
      ? path.posix.dirname(manifestRelPath) + '/'
      : '';

  let fileCount = 0;

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      // Never include hidden OS artifacts or internal workspace metadata
      if (
        entry.name === '.DS_Store' ||
        entry.name === 'Thumbs.db' ||
        entry.name === '.git' ||
        entry.name.startsWith('__MACOSX')
      ) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(workspaceContentDir, fullPath).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (stripPrefix && !rel.startsWith(stripPrefix)) {
          throw new Error(
            `Manifest nằm trong thư mục con (${manifestRelPath}) nhưng có tệp nằm ngoài (${rel}). Hãy dùng "Đưa imsmanifest.xml về gốc" trước khi xuất.`
          );
        }
        let archivePath =
          stripPrefix && rel.startsWith(stripPrefix) ? rel.slice(stripPrefix.length) : rel;
        if (!archivePath) continue;
        if (archivePath.toLowerCase() === 'imsmanifest.xml') {
          archivePath = 'imsmanifest.xml';
        }
        if (zip.file(archivePath)) throw new Error(`Trùng đường dẫn ZIP: ${archivePath}`);
        zip.file(archivePath, fs.readFileSync(fullPath));
        fileCount += 1;
      }
    }
  };

  walk(workspaceContentDir);

  const manifest = zip.file('imsmanifest.xml');
  if (!manifest) throw new Error('Thiếu imsmanifest.xml tại thư mục gốc ZIP.');
  const files = new Set(Object.keys(zip.files).filter((n) => !zip.files[n].dir));
  const normalizedXml = normalizeExportManifest(await manifest.async('string'), files);
  zip.file('imsmanifest.xml', normalizedXml);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const verified = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const finalManifest = verified.file('imsmanifest.xml');
  if (!finalManifest) throw new Error('ZIP xuất thiếu Manifest.');
  const finalXml = await finalManifest.async('string');
  const verifiedFiles = new Set(Object.keys(verified.files).filter((n) => !verified.files[n].dir));
  if (normalizeExportManifest(finalXml, verifiedFiles) !== finalXml) {
    throw new Error('Manifest xuất chưa được chuẩn hóa.');
  }
  return { buffer, fileCount };
}
