import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  LearnerProfile,
  ProjectFileEntry,
  ProjectSummary,
  ProjectVersionSnapshot,
  RuntimeLogEntry,
  ValidationReport,
} from '../shared/types.ts';

export class StudioDatabase {
  public db: DatabaseSync;

  constructor(dbFilePath: string) {
    const dir = path.dirname(dbFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  public checkpoint(mode: 'PASSIVE' | 'TRUNCATE' = 'PASSIVE') {
    try {
      this.db.exec(`PRAGMA wal_checkpoint(${mode});`);
    } catch {
      // Ignore transient busy lock on checkpoint
    }
  }

  public close() {
    this.checkpoint('TRUNCATE');
    try {
      this.db.close();
    } catch {
      // Ignore close error if already closed
    }
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        course_title TEXT NOT NULL,
        description TEXT DEFAULT '',
        scorm_version TEXT NOT NULL,
        schema_version TEXT DEFAULT '',
        manifest_path TEXT DEFAULT 'imsmanifest.xml',
        nested_manifest_warning INTEGER DEFAULT 0,
        total_size_bytes INTEGER DEFAULT 0,
        file_count INTEGER DEFAULT 0,
        sco_count INTEGER DEFAULT 0,
        resource_count INTEGER DEFAULT 0,
        vendor_name TEXT DEFAULT 'Unknown',
        vendor_version TEXT DEFAULT '',
        vendor_confidence REAL DEFAULT 0,
        edit_capability TEXT DEFAULT 'Source',
        validation_status TEXT DEFAULT 'Unchecked',
        error_count INTEGER DEFAULT 0,
        warning_count INTEGER DEFAULT 0,
        source_type TEXT DEFAULT 'zip',
        workspace_path TEXT NOT NULL,
        backup_zip_path TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_files (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        rel_path TEXT NOT NULL,
        name TEXT NOT NULL,
        ext TEXT DEFAULT '',
        mime_type TEXT DEFAULT 'application/octet-stream',
        size_bytes INTEGER DEFAULT 0,
        sha256 TEXT DEFAULT '',
        is_directory INTEGER DEFAULT 0,
        is_minified INTEGER DEFAULT 0,
        edit_capability TEXT DEFAULT 'Source',
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_files_pid ON project_files(project_id);

      CREATE TABLE IF NOT EXISTS course_metadata (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        identifier TEXT DEFAULT '',
        schema_name TEXT DEFAULT '',
        schema_version TEXT DEFAULT '',
        title TEXT DEFAULT '',
        description TEXT DEFAULT '',
        language TEXT DEFAULT 'vi',
        version TEXT DEFAULT '1.0',
        raw_manifest_xml TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        identifier TEXT NOT NULL,
        title TEXT NOT NULL,
        is_default INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS scos (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        organization_id TEXT NOT NULL,
        identifier TEXT NOT NULL,
        title TEXT NOT NULL,
        identifierref TEXT DEFAULT '',
        launch_url TEXT DEFAULT '',
        scorm_type TEXT DEFAULT 'sco',
        mastery_score REAL,
        max_time_allowed TEXT
      );

      CREATE TABLE IF NOT EXISTS resources (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        identifier TEXT NOT NULL,
        type TEXT DEFAULT 'webcontent',
        scorm_type TEXT DEFAULT 'asset',
        href TEXT DEFAULT '',
        xml_base TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS resource_references (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        source_file TEXT NOT NULL,
        target_path TEXT NOT NULL,
        ref_type TEXT NOT NULL,
        is_external INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS vendor_detection (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        vendor TEXT NOT NULL,
        version TEXT DEFAULT '',
        confidence REAL DEFAULT 0,
        reasons_json TEXT DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS editing_capabilities (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        target TEXT NOT NULL,
        capability TEXT NOT NULL,
        reason TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS text_segments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        selector TEXT NOT NULL,
        node_type TEXT NOT NULL,
        original_text TEXT NOT NULL,
        current_text TEXT NOT NULL,
        language TEXT DEFAULT 'vi',
        status TEXT DEFAULT 'original'
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        media_type TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER DEFAULT 0,
        sha256 TEXT NOT NULL,
        referenced_by_json TEXT DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS quiz_items (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        question_type TEXT NOT NULL,
        prompt TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        editable INTEGER DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS project_versions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        note TEXT DEFAULT '',
        kind TEXT NOT NULL,
        file_count INTEGER DEFAULT 0,
        snapshot_dir TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS change_history (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_path TEXT NOT NULL,
        action TEXT NOT NULL,
        summary TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS learners (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        course_id TEXT DEFAULT 'SKYPEC-LMS-SIM',
        mode TEXT DEFAULT 'normal',
        credit TEXT DEFAULT 'credit'
      );

      CREATE TABLE IF NOT EXISTS learning_attempts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        learner_id TEXT NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
        attempt_number INTEGER DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runtime_sessions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        attempt_id TEXT NOT NULL,
        learner_id TEXT NOT NULL,
        sco_id TEXT NOT NULL,
        standard TEXT NOT NULL,
        started_at TEXT NOT NULL,
        ended_at TEXT
      );

      CREATE TABLE IF NOT EXISTS runtime_values (
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        learner_id TEXT NOT NULL,
        attempt_id TEXT NOT NULL,
        sco_id TEXT NOT NULL,
        element TEXT NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (project_id, learner_id, attempt_id, sco_id, element)
      );

      CREATE TABLE IF NOT EXISTS runtime_logs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        session_id TEXT NOT NULL,
        sco_id TEXT NOT NULL,
        standard TEXT NOT NULL,
        method TEXT NOT NULL,
        element TEXT DEFAULT '',
        value TEXT DEFAULT '',
        return_value TEXT DEFAULT '',
        error_code TEXT DEFAULT '0',
        error_string TEXT DEFAULT '',
        timestamp TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS validation_runs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        scorm_version TEXT NOT NULL,
        errors INTEGER DEFAULT 0,
        warnings INTEGER DEFAULT 0,
        info INTEGER DEFAULT 0,
        passed_checks INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS validation_results (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES validation_runs(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        severity TEXT NOT NULL,
        category TEXT NOT NULL,
        file_path TEXT NOT NULL,
        line INTEGER,
        message TEXT NOT NULL,
        cause TEXT DEFAULT '',
        how_to_fix TEXT DEFAULT '',
        auto_fixable INTEGER DEFAULT 0,
        status TEXT DEFAULT 'open'
      );

      CREATE TABLE IF NOT EXISTS export_history (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        export_type TEXT NOT NULL,
        file_name TEXT NOT NULL,
        size_bytes INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS application_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);

    // Seed default learner profile for simulator
    this.db
      .prepare(
        `INSERT OR IGNORE INTO learners (id, name, course_id, mode, credit)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run('skypec-learner-01', 'Nguyễn Văn An (Học viên thử)', 'SKYPEC-E2026', 'normal', 'credit');
  }

  public listProjects(): ProjectSummary[] {
    const rows = this.db
      .prepare(`SELECT * FROM projects ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      courseTitle: String(r.course_title),
      description: String(r.description ?? ''),
      scormVersion: String(r.scorm_version) as ProjectSummary['scormVersion'],
      schemaVersion: String(r.schema_version ?? ''),
      manifestPath: String(r.manifest_path ?? 'imsmanifest.xml'),
      nestedManifestWarning: Boolean(r.nested_manifest_warning),
      totalSizeBytes: Number(r.total_size_bytes ?? 0),
      fileCount: Number(r.file_count ?? 0),
      scoCount: Number(r.sco_count ?? 0),
      resourceCount: Number(r.resource_count ?? 0),
      vendorName: String(r.vendor_name ?? 'Unknown') as ProjectSummary['vendorName'],
      vendorVersion: String(r.vendor_version ?? ''),
      vendorConfidence: Number(r.vendor_confidence ?? 0),
      editCapability: String(r.edit_capability ?? 'Source') as ProjectSummary['editCapability'],
      validationStatus: String(r.validation_status ?? 'Unchecked') as ProjectSummary['validationStatus'],
      errorCount: Number(r.error_count ?? 0),
      warningCount: Number(r.warning_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      sourceType: String(r.source_type ?? 'zip') as ProjectSummary['sourceType'],
    }));
  }

  public getProjectRow(projectId: string): (ProjectSummary & { workspacePath: string; backupZipPath: string }) | null {
    const r = this.db.prepare(`SELECT * FROM projects WHERE id = ?`).get(projectId) as
      | Record<string, unknown>
      | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      name: String(r.name),
      courseTitle: String(r.course_title),
      description: String(r.description ?? ''),
      scormVersion: String(r.scorm_version) as ProjectSummary['scormVersion'],
      schemaVersion: String(r.schema_version ?? ''),
      manifestPath: String(r.manifest_path ?? 'imsmanifest.xml'),
      nestedManifestWarning: Boolean(r.nested_manifest_warning),
      totalSizeBytes: Number(r.total_size_bytes ?? 0),
      fileCount: Number(r.file_count ?? 0),
      scoCount: Number(r.sco_count ?? 0),
      resourceCount: Number(r.resource_count ?? 0),
      vendorName: String(r.vendor_name ?? 'Unknown') as ProjectSummary['vendorName'],
      vendorVersion: String(r.vendor_version ?? ''),
      vendorConfidence: Number(r.vendor_confidence ?? 0),
      editCapability: String(r.edit_capability ?? 'Source') as ProjectSummary['editCapability'],
      validationStatus: String(r.validation_status ?? 'Unchecked') as ProjectSummary['validationStatus'],
      errorCount: Number(r.error_count ?? 0),
      warningCount: Number(r.warning_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      sourceType: String(r.source_type ?? 'zip') as ProjectSummary['sourceType'],
      workspacePath: String(r.workspace_path),
      backupZipPath: String(r.backup_zip_path ?? ''),
    };
  }

  public listProjectFiles(projectId: string): ProjectFileEntry[] {
    const rows = this.db
      .prepare(`SELECT * FROM project_files WHERE project_id = ? ORDER BY is_directory DESC, rel_path ASC`)
      .all(projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      relPath: String(r.rel_path),
      name: String(r.name),
      ext: String(r.ext ?? ''),
      mimeType: String(r.mime_type ?? 'application/octet-stream'),
      sizeBytes: Number(r.size_bytes ?? 0),
      sha256: String(r.sha256 ?? ''),
      isDirectory: Boolean(r.is_directory),
      isMinified: Boolean(r.is_minified),
      editCapability: String(r.edit_capability ?? 'Source') as ProjectFileEntry['editCapability'],
      updatedAt: String(r.updated_at),
    }));
  }

  public saveValidationReport(report: ValidationReport) {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO validation_runs (id, project_id, scorm_version, errors, warnings, info, passed_checks, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          report.runId,
          report.projectId,
          report.scormVersion,
          report.summary.errors,
          report.summary.warnings,
          report.summary.info,
          report.summary.passedChecks,
          report.createdAt
        );

      const ins = this.db.prepare(
        `INSERT INTO validation_results (id, run_id, code, severity, category, file_path, line, message, cause, how_to_fix, auto_fixable, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of report.issues) {
        ins.run(
          `${report.runId}-${item.id}`,
          report.runId,
          item.code,
          item.severity,
          item.category,
          item.file,
          item.line ?? null,
          item.message,
          item.cause,
          item.howToFix,
          item.autoFixable ? 1 : 0,
          item.status
        );
      }

      const status =
        report.summary.errors > 0 ? 'Errors' : report.summary.warnings > 0 ? 'Warnings' : 'Valid';
      this.db
        .prepare(
          `UPDATE projects SET validation_status = ?, error_count = ?, warning_count = ?, updated_at = ? WHERE id = ?`
        )
        .run(status, report.summary.errors, report.summary.warnings, report.createdAt, report.projectId);

      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  public getRuntimeValues(
    projectId: string,
    learnerId: string,
    attemptId: string,
    scoId: string
  ): Record<string, string> {
    const rows = this.db
      .prepare(
        `SELECT element, value FROM runtime_values
         WHERE project_id = ? AND learner_id = ? AND attempt_id = ? AND sco_id = ?`
      )
      .all(projectId, learnerId, attemptId, scoId) as Array<{ element: string; value: string }>;
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.element] = r.value;
    }
    return map;
  }

  public saveRuntimeValues(
    projectId: string,
    learnerId: string,
    attemptId: string,
    scoId: string,
    values: Record<string, string>
  ) {
    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      const stmt = this.db.prepare(
        `INSERT INTO runtime_values (project_id, learner_id, attempt_id, sco_id, element, value, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, learner_id, attempt_id, sco_id, element)
         DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      );
      for (const [k, v] of Object.entries(values)) {
        stmt.run(projectId, learnerId, attemptId, scoId, k, String(v), now);
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  public clearRuntimeAttempt(projectId: string, learnerId: string, attemptId: string) {
    this.db
      .prepare(`DELETE FROM runtime_values WHERE project_id = ? AND learner_id = ? AND attempt_id = ?`)
      .run(projectId, learnerId, attemptId);
  }

  public appendRuntimeLogs(projectId: string, logs: RuntimeLogEntry[]) {
    if (logs.length === 0) return;
    this.db.exec('BEGIN');
    try {
      const stmt = this.db.prepare(
        `INSERT OR IGNORE INTO runtime_logs
         (id, project_id, session_id, sco_id, standard, method, element, value, return_value, error_code, error_string, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const l of logs) {
        stmt.run(
          l.id,
          projectId,
          l.sessionId,
          l.scoId,
          l.standard,
          l.method,
          l.element,
          l.value,
          l.returnValue,
          l.errorCode,
          l.errorString ?? '',
          l.timestamp
        );
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  public listRuntimeLogs(projectId: string, limit = 250): RuntimeLogEntry[] {
    const rows = this.db
      .prepare(`SELECT * FROM runtime_logs WHERE project_id = ? ORDER BY timestamp DESC LIMIT ?`)
      .all(projectId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      scoId: String(r.sco_id),
      standard: String(r.standard) as '1.2' | '2004',
      method: String(r.method),
      element: String(r.element ?? ''),
      value: String(r.value ?? ''),
      returnValue: String(r.return_value ?? ''),
      errorCode: String(r.error_code ?? '0'),
      errorString: String(r.error_string ?? ''),
      timestamp: String(r.timestamp),
    }));
  }

  public listVersions(projectId: string): (ProjectVersionSnapshot & { snapshotDir: string })[] {
    const rows = this.db
      .prepare(`SELECT * FROM project_versions WHERE project_id = ? ORDER BY created_at DESC`)
      .all(projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      label: String(r.label),
      note: String(r.note ?? ''),
      kind: String(r.kind) as ProjectVersionSnapshot['kind'],
      fileCount: Number(r.file_count ?? 0),
      snapshotDir: String(r.snapshot_dir),
      createdAt: String(r.created_at),
    }));
  }

  public listLearners(): LearnerProfile[] {
    const rows = this.db.prepare(`SELECT * FROM learners`).all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      courseId: String(r.course_id),
      mode: String(r.mode) as LearnerProfile['mode'],
      credit: String(r.credit) as LearnerProfile['credit'],
      simulateNetworkError: false,
      simulateCommitFailure: false,
    }));
  }

  public deleteProject(projectId: string) {
    this.db.prepare(`DELETE FROM projects WHERE id = ?`).run(projectId);
  }
}
