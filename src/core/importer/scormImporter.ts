import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type {
  MediaAsset,
  ParsedManifest,
  ProjectFileEntry,
  ProjectSummary,
  QuizItem,
  TextSegment,
  VendorDetectionResult,
} from '../../shared/types.ts';
import { StudioDatabase } from '../../database/db.ts';
import {
  extractTextSegmentsFromDataFile,
  extractTextSegmentsFromHtml,
  scanFileReferences,
} from '../editor/contentExtractor.ts';
import { flattenScos, parseImsManifest, resolveWorkspaceLaunches } from '../manifest/manifestParser.ts';
import { extractQuizItemsFromFile } from '../quiz/quizEngine.ts';
import { resolveConfinedPath, validateZipEntries, type ZipEntryMeta } from '../security/zipSecurity.ts';
import { runScormValidation } from '../validator/scormValidator.ts';
import { detectAuthoringVendor } from './vendorDetector.ts';

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.xsd': 'application/xml; charset=utf-8',
  '.dtd': 'application/xml-dtd',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

export function guessMimeType(ext: string): string {
  return MIME_MAP[ext.toLowerCase()] ?? 'application/octet-stream';
}

export function isMinifiedCode(content: string, ext: string): boolean {
  if (ext !== '.js' && ext !== '.css') return false;
  const lines = content.split('\n');
  if (lines.length <= 3 && content.length > 500) return true;
  const avgLen = content.length / Math.max(1, lines.length);
  return avgLen > 240;
}

export function classifyMediaType(ext: string): MediaAsset['mediaType'] | null {
  const e = ext.toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(e)) return 'image';
  if (['.mp3', '.wav', '.ogg', '.m4a'].includes(e)) return 'audio';
  if (['.mp4', '.webm'].includes(e)) return 'video';
  if (['.vtt', '.srt'].includes(e)) return 'subtitle';
  if (['.woff', '.woff2', '.ttf', '.otf'].includes(e)) return 'font';
  if (['.pdf'].includes(e)) return 'document';
  return null;
}

export async function importScormZipBuffer(params: {
  db: StudioDatabase;
  workspacesRoot: string;
  zipBuffer: Buffer;
  originalFileName: string;
  sourceType?: 'zip' | 'fixture';
  preferredProjectId?: string;
}): Promise<{ project: ProjectSummary; manifest: ParsedManifest | null; vendor: VendorDetectionResult }> {
  const { db, workspacesRoot, zipBuffer, originalFileName, sourceType = 'zip', preferredProjectId } = params;

  const zip = await JSZip.loadAsync(zipBuffer);
  const entryMetas: ZipEntryMeta[] = [];

  zip.forEach((relativePath, file) => {
    const internal = file as unknown as {
      _data?: { compressedSize?: number; uncompressedSize?: number };
      unixPermissions?: number;
      dosPermissions?: number;
    };
    entryMetas.push({
      name: relativePath,
      isDirectory: file.dir,
      compressedSize: internal._data?.compressedSize ?? 0,
      uncompressedSize: internal._data?.uncompressedSize ?? 0,
      unixPermissions: internal.unixPermissions,
      dosPermissions: internal.dosPermissions,
    });
  });

  const secResult = validateZipEntries(entryMetas);
  if (!secResult.safe) {
    const msg = secResult.issues.map((i) => `[${i.code}] ${i.message}`).join('; ');
    throw new Error(`Security rejection during ZIP scan: ${msg}`);
  }

  const sanitizedPreferred =
    preferredProjectId && /^prj-[a-f0-9]{8}$/i.test(preferredProjectId.trim())
      ? preferredProjectId.trim().toLowerCase()
      : null;
  const projectId =
    sanitizedPreferred &&
    !db.getProjectRow(sanitizedPreferred) &&
    !fs.existsSync(path.resolve(workspacesRoot, sanitizedPreferred))
      ? sanitizedPreferred
      : `prj-${crypto.randomUUID().slice(0, 8)}`;
  const projectRoot = path.resolve(workspacesRoot, projectId);
  const contentDir = path.join(projectRoot, 'content');
  const backupDir = path.join(projectRoot, 'backups');
  const snapshotsDir = path.join(projectRoot, 'snapshots');

  try {
    fs.mkdirSync(contentDir, { recursive: true });
    fs.mkdirSync(backupDir, { recursive: true });
    fs.mkdirSync(snapshotsDir, { recursive: true });

    // Preserve original untouched archive
    const backupZipPath = path.join(backupDir, 'original_backup.zip');
    fs.writeFileSync(backupZipPath, zipBuffer);

    // Extract confined files to workspace/content (skipping OS metadata junk)
    for (const [entryName, entryObj] of Object.entries(zip.files)) {
      const normalizedEntry = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
      const segments = normalizedEntry.split('/').filter(Boolean);
      const leafName = segments[segments.length - 1] ?? '';
      if (
        segments.some((seg) => seg === '__MACOSX' || seg === '.git') ||
        leafName === '.DS_Store' ||
        leafName === 'Thumbs.db'
      ) {
        continue;
      }
      if (entryObj.dir) {
        const dirDest = resolveConfinedPath(contentDir, entryName);
        fs.mkdirSync(dirDest, { recursive: true });
        continue;
      }
      const fileDest = resolveConfinedPath(contentDir, entryName);
      fs.mkdirSync(path.dirname(fileDest), { recursive: true });
      const data = await entryObj.async('nodebuffer');
      fs.writeFileSync(fileDest, data);
    }

    const indexed = indexWorkspaceToDb({
      db,
      projectId,
      name: originalFileName.replace(/\.zip$/i, ''),
      workspacePath: contentDir,
      backupZipPath,
      sourceType,
    });

    // Create initial backup snapshot directory
    const initSnapId = `snap-${crypto.randomUUID()}`;
    const initSnapDir = path.join(snapshotsDir, initSnapId);
    fs.cpSync(contentDir, initSnapDir, { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
    db.db
      .prepare(
        `INSERT INTO project_versions (id, project_id, label, note, kind, file_count, snapshot_dir, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        initSnapId,
        projectId,
        'Bản sao lưu gốc ban đầu',
        'Tạo tự động ngay khi giải nén gói SCORM',
        'initial_backup',
        indexed.project.fileCount,
        initSnapDir,
        new Date().toISOString()
      );

    return indexed;
  } catch (err) {
    // Roll back partial workspace directory if import fails
    try {
      db.deleteProject(projectId);
    } catch {
      // Ignore cleanup errors
    }
    if (fs.existsSync(projectRoot)) {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
    throw err;
  }
}

export function indexWorkspaceToDb(params: {
  db: StudioDatabase;
  projectId: string;
  name: string;
  workspacePath: string;
  backupZipPath: string;
  sourceType: 'zip' | 'folder' | 'fixture';
}): { project: ProjectSummary; manifest: ParsedManifest | null; vendor: VendorDetectionResult } {
  const { db, projectId, name, workspacePath, backupZipPath, sourceType } = params;
  const now = new Date().toISOString();

  const fileEntries: ProjectFileEntry[] = [];
  const textContents = new Map<string, string>();
  let totalSizeBytes = 0;

  const walk = (dir: string) => {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const full = path.join(dir, item.name);
      const rel = path.relative(workspacePath, full).replace(/\\/g, '/');
      if (item.isDirectory()) {
        fileEntries.push({
          id: `${projectId}::${rel}`,
          projectId,
          relPath: rel,
          name: item.name,
          ext: '',
          mimeType: 'inode/directory',
          sizeBytes: 0,
          sha256: '',
          isDirectory: true,
          isMinified: false,
          editCapability: 'Full',
          updatedAt: now,
        });
        walk(full);
      } else if (item.isFile()) {
        const stat = fs.statSync(full);
        const buf = fs.readFileSync(full);
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const ext = path.extname(item.name).toLowerCase();
        const mimeType = guessMimeType(ext);
        totalSizeBytes += stat.size;

        let minified = false;
        if (['.html', '.htm', '.xml', '.js', '.css', '.json', '.txt', '.vtt', '.srt', '.svg'].includes(ext)) {
          if (stat.size < 25 * 1024 * 1024) {
            const txt = buf.toString('utf8');
            textContents.set(rel, txt);
            minified = isMinifiedCode(txt, ext);
          }
        }

        const editCap = ['.html', '.htm', '.xml', '.json', '.css', '.txt', '.vtt', '.srt'].includes(ext)
          ? 'Full'
          : ext === '.js'
          ? minified
            ? 'Source'
            : 'Full'
          : classifyMediaType(ext)
          ? 'Asset'
          : 'Preview Only';

        fileEntries.push({
          id: `${projectId}::${rel}`,
          projectId,
          relPath: rel,
          name: item.name,
          ext,
          mimeType,
          sizeBytes: stat.size,
          sha256,
          isDirectory: false,
          isMinified: minified,
          editCapability: editCap,
          updatedAt: now,
        });
      }
    }
  };

  walk(workspacePath);

  // Locate imsmanifest.xml (prefer root, then shallowest depth, then shortest path)
  const manifestCandidates = fileEntries
    .filter((f) => !f.isDirectory && f.name.toLowerCase() === 'imsmanifest.xml')
    .sort((a, b) => {
      const depthDiff = a.relPath.split('/').length - b.relPath.split('/').length;
      return depthDiff !== 0 ? depthDiff : a.relPath.length - b.relPath.length;
    });
  const manifestRelPath = manifestCandidates[0]?.relPath ?? 'imsmanifest.xml';
  const nestedManifestWarning = Boolean(
    manifestCandidates[0] && manifestRelPath.toLowerCase() !== 'imsmanifest.xml'
  );
  const rawManifestXml = textContents.get(manifestRelPath) ?? null;

  let parsedManifest: ParsedManifest | null = null;
  if (rawManifestXml !== null) {
    try {
      parsedManifest = resolveWorkspaceLaunches(parseImsManifest(rawManifestXml), manifestRelPath, fileEntries.filter(f => !f.isDirectory).map(f => f.relPath));
    } catch (error) {
      console.error(`Manifest parse failed (${manifestRelPath}):`, error);
      parsedManifest = null;
    }
  }

  const vendor = detectAuthoringVendor(
    fileEntries
      .filter((f) => !f.isDirectory)
      .map((f) => ({ relPath: f.relPath, sampleContent: textContents.get(f.relPath)?.slice(0, 6000) })),
    rawManifestXml ?? ''
  );

  const scos = parsedManifest ? flattenScos(parsedManifest.organizations) : [];
  const scormVersion = parsedManifest?.scormVersion ?? (manifestCandidates.length ? 'Unknown' : fileEntries.some((f) => ['.html', '.htm'].includes(f.ext)) ? 'HTML5' : 'Unknown');
  const courseTitle = parsedManifest?.metadata.title || name.trim() || projectId;
  const effectiveName = name.trim() || courseTitle;

  const project: ProjectSummary = {
    id: projectId,
    name: effectiveName,
    courseTitle,
    description: parsedManifest?.metadata.description ?? '',
    scormVersion,
    schemaVersion: parsedManifest?.metadata.schemaversion ?? '',
    manifestPath: manifestRelPath,
    nestedManifestWarning,
    totalSizeBytes,
    fileCount: fileEntries.filter((f) => !f.isDirectory).length,
    scoCount: scos.length,
    resourceCount: parsedManifest?.resources.length ?? 0,
    vendorName: vendor.vendor,
    vendorVersion: vendor.version,
    vendorConfidence: vendor.confidence,
    editCapability: vendor.editCapability,
    validationStatus: 'Unchecked',
    errorCount: 0,
    warningCount: 0,
    createdAt: now,
    updatedAt: now,
    sourceType,
  };

  // Extract text segments, media references, and quizzes
  const allTextSegments: TextSegment[] = [];
  const allQuizItems: QuizItem[] = [];
  const refLookup = new Map<string, Set<string>>();

  for (const f of fileEntries) {
    if (f.isDirectory) continue;
    const txt = textContents.get(f.relPath);
    if (!txt) continue;

    if (f.ext === '.html' || f.ext === '.htm') {
      allTextSegments.push(...extractTextSegmentsFromHtml(projectId, f.relPath, txt, parsedManifest?.metadata.language || 'vi'));
    } else if (f.ext === '.json' || f.ext === '.js') {
      allTextSegments.push(...extractTextSegmentsFromDataFile(projectId, f.relPath, txt, f.ext, parsedManifest?.metadata.language || 'vi'));
    }
    if (f.ext === '.html' || f.ext === '.htm' || f.ext === '.json' || f.ext === '.js') {
      allQuizItems.push(...extractQuizItemsFromFile(projectId, f.relPath, txt, f.ext));
    }
    if (f.ext === '.html' || f.ext === '.htm' || f.ext === '.css') {
      const refs = scanFileReferences(f.relPath, txt, f.ext);
      for (const r of refs) {
        if (!r.isExternal) {
          if (!refLookup.has(r.targetPath)) refLookup.set(r.targetPath, new Set());
          refLookup.get(r.targetPath)!.add(f.relPath);
        }
      }
    }
  }

  // Persist everything inside a SQLite transaction
  const sql = db.db;
  sql.exec('BEGIN');
  try {
    // REPLACE deletes the parent row and cascades to snapshots, history and LMS sessions.
    sql
      .prepare(
        `INSERT INTO projects
         (id, name, course_title, description, scorm_version, schema_version, manifest_path, nested_manifest_warning,
          total_size_bytes, file_count, sco_count, resource_count, vendor_name, vendor_version, vendor_confidence,
          edit_capability, validation_status, error_count, warning_count, source_type, workspace_path, backup_zip_path, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, course_title=excluded.course_title, description=excluded.description,
           scorm_version=excluded.scorm_version, schema_version=excluded.schema_version,
           manifest_path=excluded.manifest_path, nested_manifest_warning=excluded.nested_manifest_warning,
           total_size_bytes=excluded.total_size_bytes, file_count=excluded.file_count,
           sco_count=excluded.sco_count, resource_count=excluded.resource_count,
           vendor_name=excluded.vendor_name, vendor_version=excluded.vendor_version,
           vendor_confidence=excluded.vendor_confidence, edit_capability=excluded.edit_capability,
           validation_status=excluded.validation_status, error_count=excluded.error_count,
           warning_count=excluded.warning_count, source_type=excluded.source_type,
           workspace_path=excluded.workspace_path, backup_zip_path=excluded.backup_zip_path,
           updated_at=excluded.updated_at`
      )
      .run(
        project.id,
        project.name,
        project.courseTitle,
        project.description,
        project.scormVersion,
        project.schemaVersion,
        project.manifestPath,
        project.nestedManifestWarning ? 1 : 0,
        project.totalSizeBytes,
        project.fileCount,
        project.scoCount,
        project.resourceCount,
        project.vendorName,
        project.vendorVersion,
        project.vendorConfidence,
        project.editCapability,
        project.validationStatus,
        project.errorCount,
        project.warningCount,
        project.sourceType,
        workspacePath,
        backupZipPath,
        project.createdAt,
        project.updatedAt
      );

    sql.prepare(`DELETE FROM project_files WHERE project_id = ?`).run(projectId);
    const insFile = sql.prepare(
      `INSERT INTO project_files (id, project_id, rel_path, name, ext, mime_type, size_bytes, sha256, is_directory, is_minified, edit_capability, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const f of fileEntries) {
      insFile.run(
        f.id,
        f.projectId,
        f.relPath,
        f.name,
        f.ext,
        f.mimeType,
        f.sizeBytes,
        f.sha256,
        f.isDirectory ? 1 : 0,
        f.isMinified ? 1 : 0,
        f.editCapability,
        f.updatedAt
      );
    }

    for (const table of ['scos', 'organizations', 'resources', 'course_metadata']) {
      sql.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(projectId);
    }
    if (!parsedManifest && rawManifestXml !== null) {
      sql.prepare(`INSERT INTO course_metadata (project_id, raw_manifest_xml) VALUES (?, ?)`).run(projectId, rawManifestXml);
    }
    if (parsedManifest) {
      sql
        .prepare(
          `INSERT OR REPLACE INTO course_metadata (project_id, identifier, schema_name, schema_version, title, description, language, version, raw_manifest_xml)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          projectId,
          parsedManifest.identifier,
          parsedManifest.metadata.schema,
          parsedManifest.metadata.schemaversion,
          parsedManifest.metadata.title,
          parsedManifest.metadata.description,
          parsedManifest.metadata.language,
          parsedManifest.version,
          rawManifestXml ?? ''
        );

      sql.prepare(`DELETE FROM organizations WHERE project_id = ?`).run(projectId);
      sql.prepare(`DELETE FROM scos WHERE project_id = ?`).run(projectId);
      sql.prepare(`DELETE FROM resources WHERE project_id = ?`).run(projectId);

      const insOrg = sql.prepare(
        `INSERT OR REPLACE INTO organizations (id, project_id, identifier, title, is_default) VALUES (?, ?, ?, ?, ?)`
      );
      const insSco = sql.prepare(
        `INSERT OR REPLACE INTO scos (id, project_id, organization_id, identifier, title, identifierref, launch_url, scorm_type, mastery_score, max_time_allowed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const [orgIdx, org] of parsedManifest.organizations.entries()) {
        insOrg.run(
          `${projectId}::org::${orgIdx}::${org.identifier}`,
          projectId,
          org.identifier,
          org.title,
          org.identifier === parsedManifest.defaultOrganization ? 1 : 0
        );
        for (const [scoIdx, item] of flattenScos([org]).entries()) {
          insSco.run(
            `${projectId}::sco::${orgIdx}::${scoIdx}::${item.identifier}`,
            projectId,
            org.identifier,
            item.identifier,
            item.title,
            item.identifierref ?? '',
            item.launchUrl ?? '',
            item.scormType ?? 'sco',
            item.masteryScore ?? null,
            item.maxTimeAllowed ?? null
          );
        }
      }

      const insRes = sql.prepare(
        `INSERT OR REPLACE INTO resources (id, project_id, identifier, type, scorm_type, href, xml_base) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const [resIdx, r] of parsedManifest.resources.entries()) {
        insRes.run(
          `${projectId}::res::${resIdx}::${r.identifier}`,
          projectId,
          r.identifier,
          r.type,
          r.scormType,
          r.href ?? '',
          r.xmlBase ?? ''
        );
      }
    }

    sql.prepare(`DELETE FROM text_segments WHERE project_id = ?`).run(projectId);
    const insSeg = sql.prepare(
      `INSERT OR REPLACE INTO text_segments (id, project_id, file_path, selector, node_type, original_text, current_text, language, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const seg of allTextSegments.slice(0, 5000)) {
      insSeg.run(
        seg.id,
        seg.projectId,
        seg.filePath,
        seg.selector,
        seg.nodeType,
        seg.originalText,
        seg.currentText,
        seg.language,
        seg.status
      );
    }

    sql.prepare(`DELETE FROM media_assets WHERE project_id = ?`).run(projectId);
    const insMedia = sql.prepare(
      `INSERT OR REPLACE INTO media_assets (id, project_id, file_path, media_type, mime_type, size_bytes, sha256, referenced_by_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const f of fileEntries) {
      if (f.isDirectory) continue;
      const mt = classifyMediaType(f.ext);
      if (mt) {
        const refs = Array.from(refLookup.get(f.relPath) ?? []);
        insMedia.run(
          `${projectId}::media::${f.relPath}`,
          projectId,
          f.relPath,
          mt,
          f.mimeType,
          f.sizeBytes,
          f.sha256,
          JSON.stringify(refs)
        );
      }
    }

    sql.prepare(`DELETE FROM quiz_items WHERE project_id = ?`).run(projectId);
    const insQuiz = sql.prepare(
      `INSERT OR REPLACE INTO quiz_items (id, project_id, file_path, question_type, prompt, payload_json, editable)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const [qIdx, q] of allQuizItems.entries()) {
      insQuiz.run(
        `${projectId}::quiz::${qIdx}::${q.id}`,
        projectId,
        q.filePath,
        q.questionType,
        q.prompt,
        JSON.stringify(q),
        q.editable ? 1 : 0
      );
    }

    sql.prepare(`INSERT OR REPLACE INTO vendor_detection (project_id, vendor, version, confidence, reasons_json) VALUES (?, ?, ?, ?, ?)`)
      .run(projectId, vendor.vendor, vendor.version, vendor.confidence, JSON.stringify(vendor.reasons));

    sql.prepare(`DELETE FROM editing_capabilities WHERE project_id = ?`).run(projectId);
    const insCap = sql.prepare(
      `INSERT OR REPLACE INTO editing_capabilities (id, project_id, target, capability, reason) VALUES (?, ?, ?, ?, ?)`
    );
    for (const [capIdx, cap] of vendor.objectCapabilities.entries()) {
      insCap.run(`${projectId}::cap::${capIdx}::${cap.target}`, projectId, cap.target, cap.capability, cap.reason);
    }

    sql.exec('COMMIT');
  } catch (e) {
    sql.exec('ROLLBACK');
    throw e;
  }

  // Run initial validation so Dashboard shows real status immediately
  const validationReport = runScormValidation({
    projectId,
    manifestPath: manifestRelPath,
    nestedManifestWarning,
    manifest: parsedManifest,
    rawManifestXml,
    files: fileEntries,
    fileContents: textContents,
  });
  db.saveValidationReport(validationReport);
  db.checkpoint('PASSIVE');

  return {
    project: db.getProjectRow(projectId) ?? project,
    manifest: parsedManifest,
    vendor,
  };
}
