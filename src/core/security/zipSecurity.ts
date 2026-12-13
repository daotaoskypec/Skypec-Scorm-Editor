import path from 'node:path';

export interface ZipEntryMeta {
  name: string;
  isDirectory: boolean;
  compressedSize: number;
  uncompressedSize: number;
  unixPermissions?: number;
  dosPermissions?: number;
}

export interface ZipSecurityPolicy {
  maxFiles: number;
  maxTotalUncompressedBytes: number;
  maxSingleFileBytes: number;
  maxCompressionRatio: number;
  blockExecutables: boolean;
}

export const DEFAULT_ZIP_SECURITY_POLICY: ZipSecurityPolicy = {
  maxFiles: 25000,
  maxTotalUncompressedBytes: 2 * 1024 * 1024 * 1024, // 2 GB
  maxSingleFileBytes: 2 * 1024 * 1024 * 1024, // 2 GB
  maxCompressionRatio: 100,
  blockExecutables: true,
};

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

const EXECUTABLE_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.msi',
  '.scr',
  '.com',
  '.pif',
  '.vbs',
  '.vbe',
  '.ps1',
  '.sh',
  '.app',
  '.dmg',
  '.jar',
]);

export interface ZipSecurityIssue {
  entryName: string;
  code: string;
  message: string;
  severity: 'Error' | 'Warning';
}

export interface ZipSecurityScanResult {
  safe: boolean;
  issues: ZipSecurityIssue[];
  totalUncompressedBytes: number;
  totalFiles: number;
}

/**
 * Normalizes and confines a relative path strictly inside baseDir.
 * Throws if traversal, null bytes, or escape is attempted.
 */
export function resolveConfinedPath(baseDir: string, unsafeRelPath: string): string {
  if (!unsafeRelPath || unsafeRelPath.includes('\0')) {
    throw new Error('Invalid empty or null-byte path');
  }
  const normalizedInput = unsafeRelPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalizedInput.startsWith('../') || normalizedInput === '..') {
    throw new Error(`Path traversal rejected: ${unsafeRelPath}`);
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalizedInput);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error(`Path escapes workspace boundary: ${unsafeRelPath}`);
  }
  return resolvedTarget;
}

export function isWindowsReservedSegment(segment: string): boolean {
  const baseName = segment.split('.')[0]?.toUpperCase() ?? '';
  return WINDOWS_RESERVED_NAMES.has(baseName);
}

export function isSymlinkUnixPermissions(unixPermissions?: number): boolean {
  if (typeof unixPermissions !== 'number') return false;
  // POSIX S_IFMT = 0170000, S_IFLNK = 0120000
  const fileType = unixPermissions & 0o170000;
  return fileType === 0o120000;
}

export function validateZipEntries(
  entries: ZipEntryMeta[],
  policy: ZipSecurityPolicy = DEFAULT_ZIP_SECURITY_POLICY
): ZipSecurityScanResult {
  const issues: ZipSecurityIssue[] = [];
  let totalUncompressedBytes = 0;
  let totalFiles = 0;

  if (entries.length > policy.maxFiles) {
    issues.push({
      entryName: '<archive>',
      code: 'SEC_ZIP_TOO_MANY_FILES',
      message: `ZIP contains ${entries.length} entries, exceeding maximum allowed (${policy.maxFiles}).`,
      severity: 'Error',
    });
  }

  for (const entry of entries) {
    const rawName = entry.name;

    if (rawName.includes('\0')) {
      issues.push({
        entryName: rawName,
        code: 'SEC_NULL_BYTE',
        message: 'Null byte detected in archive entry name.',
        severity: 'Error',
      });
      continue;
    }

    // Reject absolute paths (POSIX / or Windows C:\ or \\UNC)
    if (
      rawName.startsWith('/') ||
      rawName.startsWith('\\') ||
      /^[a-zA-Z]:/.test(rawName)
    ) {
      issues.push({
        entryName: rawName,
        code: 'SEC_ABSOLUTE_PATH',
        message: `Absolute path rejected: ${rawName}`,
        severity: 'Error',
      });
      continue;
    }

    const normalized = rawName.replace(/\\/g, '/');
    const segments = normalized.split('/').filter(Boolean);

    if (segments.some((seg) => seg === '..')) {
      issues.push({
        entryName: rawName,
        code: 'SEC_ZIP_SLIP',
        message: `Path traversal segment '..' detected: ${rawName}`,
        severity: 'Error',
      });
      continue;
    }

    for (const seg of segments) {
      if (isWindowsReservedSegment(seg)) {
        issues.push({
          entryName: rawName,
          code: 'SEC_WINDOWS_RESERVED_NAME',
          message: `Windows reserved filename '${seg}' detected in '${rawName}'.`,
          severity: 'Error',
        });
      }
    }

    if (isSymlinkUnixPermissions(entry.unixPermissions)) {
      issues.push({
        entryName: rawName,
        code: 'SEC_SYMLINK_REJECTED',
        message: `Symbolic link rejected for security: ${rawName}`,
        severity: 'Error',
      });
    }

    if (!entry.isDirectory) {
      totalFiles += 1;
      totalUncompressedBytes += entry.uncompressedSize;

      const ext = path.posix.extname(normalized).toLowerCase();
      if (policy.blockExecutables && EXECUTABLE_EXTENSIONS.has(ext)) {
        issues.push({
          entryName: rawName,
          code: 'SEC_EXECUTABLE_REJECTED',
          message: `Executable file '${rawName}' is blocked inside SCORM packages.`,
          severity: 'Error',
        });
      }

      if (entry.uncompressedSize > policy.maxSingleFileBytes) {
        issues.push({
          entryName: rawName,
          code: 'SEC_FILE_TOO_LARGE',
          message: `Entry '${rawName}' uncompressed size (${entry.uncompressedSize} bytes) exceeds limit.`,
          severity: 'Error',
        });
      }

      if (
        entry.compressedSize > 0 &&
        entry.uncompressedSize > 1024 * 1024 &&
        entry.uncompressedSize / entry.compressedSize > policy.maxCompressionRatio
      ) {
        issues.push({
          entryName: rawName,
          code: 'SEC_ZIP_BOMB_RATIO',
          message: `Suspicious compression ratio (${Math.round(entry.uncompressedSize / entry.compressedSize)}:1) in '${rawName}'.`,
          severity: 'Error',
        });
      }
    }
  }

  if (totalUncompressedBytes > policy.maxTotalUncompressedBytes) {
    issues.push({
      entryName: '<archive>',
      code: 'SEC_ZIP_BOMB_TOTAL_SIZE',
      message: `Total uncompressed archive size (${totalUncompressedBytes} bytes) exceeds maximum limit.`,
      severity: 'Error',
    });
  }

  return {
    safe: !issues.some((i) => i.severity === 'Error'),
    issues,
    totalUncompressedBytes,
    totalFiles,
  };
}
