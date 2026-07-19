// Shared file storage utilities for daily JSON files
import {
  appendFileSync,
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'fs';
import { randomBytes } from 'crypto';
import { homedir } from 'os';
import { dirname, join } from 'path';

// Base directory for all claude-adapter data
const BASE_DIR = join(homedir(), '.claude-adapter');

/**
 * Get today's date as YYYY-MM-DD
 */
export function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

/**
 * Ensure a directory exists, creating it if necessary
 */
export function ensureDirExists(dirPath: string): void {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }

  // Windows relies on the current user's profile ACL. POSIX modes protect
  // configuration, metadata, usage, and error logs from other local users.
  if (process.platform !== 'win32') {
    chmodSync(dirPath, 0o700);
  }
}

/**
 * Get the base storage directory
 */
export function getBaseDir(): string {
  return BASE_DIR;
}

/** Repair all existing adapter-owned storage permissions during startup. */
export function repairPrivateStoragePermissions(baseDir: string = BASE_DIR): void {
  if (process.platform === 'win32') {
    return;
  }

  ensureDirExists(baseDir);
  for (const entry of readdirSync(baseDir, { withFileTypes: true })) {
    const entryPath = join(baseDir, entry.name);
    const stats = lstatSync(entryPath);

    // Never follow symlinks from the private storage tree.
    if (stats.isSymbolicLink()) {
      continue;
    }
    if (stats.isDirectory()) {
      repairPrivateStoragePermissions(entryPath);
    } else if (stats.isFile()) {
      chmodSync(entryPath, 0o600);
    }
  }
}

/** Repair permissions on an existing private file. */
export function hardenPrivateFile(filePath: string): void {
  if (process.platform !== 'win32' && existsSync(filePath)) {
    chmodSync(filePath, 0o600);
  }
}

/**
 * Append a JSON record to a file (one JSON object per line)
 * This is atomic on most filesystems and avoids race conditions
 */
export function appendJsonLine(filePath: string, record: object): void {
  ensureDirExists(dirname(filePath));
  const line = JSON.stringify(record) + '\n';
  appendFileSync(filePath, line, { encoding: 'utf-8', mode: 0o600 });
  hardenPrivateFile(filePath);
}

/**
 * Atomically replace a JSON file with a private file in the same directory.
 * Keeping the temporary file adjacent to the destination makes rename atomic
 * on the filesystems supported by this CLI.
 */
export function writePrivateJsonFile(
  filePath: string,
  data: unknown,
  secureParentDirectory: boolean = true
): void {
  const parentDirectory = dirname(filePath);
  if (secureParentDirectory) {
    ensureDirExists(parentDirectory);
  } else if (!existsSync(parentDirectory)) {
    mkdirSync(parentDirectory, { recursive: true });
  }

  const tempPath = `${filePath}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(tempPath, 'w', 0o600);
    writeFileSync(descriptor, JSON.stringify(data, null, 2), 'utf-8');
    closeSync(descriptor);
    descriptor = undefined;

    if (process.platform !== 'win32') {
      chmodSync(tempPath, 0o600);
    }
    renameSync(tempPath, filePath);
    hardenPrivateFile(filePath);
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
    }
    if (existsSync(tempPath)) {
      unlinkSync(tempPath);
    }
  }
}
