// Tests for file storage utilities
import {
  chmodSync,
  existsSync,
  mkdirSync,
  rmSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Mock the module to use temp directory
const TEST_DIR = join(tmpdir(), 'claude-adapter-test-' + Date.now());

// We need to mock the module before importing
jest.mock('../src/utils/fileStorage', () => {
  const actual = jest.requireActual('../src/utils/fileStorage');
  return {
    ...actual,
    getBaseDir: () => TEST_DIR,
  };
});

import {
  appendJsonLine,
  ensureDirExists,
  getBaseDir,
  getTodayDateString,
  hardenPrivateFile,
  repairPrivateStoragePermissions,
  writePrivateJsonFile,
} from '../src/utils/fileStorage';

describe('File Storage Utilities', () => {
  beforeAll(() => {
    // Ensure test directory exists
    if (!existsSync(TEST_DIR)) {
      mkdirSync(TEST_DIR, { recursive: true });
    }
  });

  afterAll(() => {
    // Clean up test directory
    try {
      rmSync(TEST_DIR, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('getTodayDateString', () => {
    it('should return date in YYYY-MM-DD format', () => {
      const result = getTodayDateString();
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it("should match today's date", () => {
      const result = getTodayDateString();
      const expected = new Date().toISOString().split('T')[0];
      expect(result).toBe(expected);
    });
  });

  describe('ensureDirExists', () => {
    it('should create directory if it does not exist', () => {
      const testPath = join(TEST_DIR, 'new-dir-' + Date.now());
      expect(existsSync(testPath)).toBe(false);

      ensureDirExists(testPath);

      expect(existsSync(testPath)).toBe(true);
    });

    it('should not throw if directory already exists', () => {
      const testPath = join(TEST_DIR, 'existing-dir');
      mkdirSync(testPath, { recursive: true });

      expect(() => ensureDirExists(testPath)).not.toThrow();
    });
  });

  describe('appendJsonLine', () => {
    it('should append JSON record to file', () => {
      const testFile = join(TEST_DIR, 'test-append.jsonl');
      const record = { name: 'test', value: 123 };

      appendJsonLine(testFile, record);

      const content = readFileSync(testFile, 'utf-8');
      expect(content).toContain(JSON.stringify(record));
      expect(content.endsWith('\n')).toBe(true);
    });

    it('should append multiple records on separate lines', () => {
      const testFile = join(TEST_DIR, 'test-multi.jsonl');
      const record1 = { id: 1 };
      const record2 = { id: 2 };

      appendJsonLine(testFile, record1);
      appendJsonLine(testFile, record2);

      const content = readFileSync(testFile, 'utf-8');
      const lines = content.trim().split('\n');
      expect(lines.length).toBe(2);
      expect(JSON.parse(lines[0])).toEqual(record1);
      expect(JSON.parse(lines[1])).toEqual(record2);
    });

    it('should create private files on POSIX', () => {
      const testFile = join(TEST_DIR, 'private-log.jsonl');
      appendJsonLine(testFile, { ok: true });

      if (process.platform !== 'win32') {
        expect(statSync(testFile).mode & 0o777).toBe(0o600);
      }
    });
  });

  describe('writePrivateJsonFile', () => {
    it('should atomically replace JSON without leaving temporary files', () => {
      const testFile = join(TEST_DIR, 'private.json');
      writePrivateJsonFile(testFile, { version: 1 });
      writePrivateJsonFile(testFile, { version: 2 });

      expect(JSON.parse(readFileSync(testFile, 'utf-8'))).toEqual({ version: 2 });
      expect(readdirSync(TEST_DIR).filter((name) => name.startsWith('private.json.'))).toEqual([]);
      if (process.platform !== 'win32') {
        expect(statSync(testFile).mode & 0o777).toBe(0o600);
        expect(statSync(TEST_DIR).mode & 0o777).toBe(0o700);
      }
    });

    it('should repair existing file permissions on POSIX', () => {
      if (process.platform === 'win32') return;

      const testFile = join(TEST_DIR, 'repair.json');
      writeFileSync(testFile, '{}');
      chmodSync(testFile, 0o644);
      hardenPrivateFile(testFile);

      expect(statSync(testFile).mode & 0o777).toBe(0o600);
    });

    it('should create an unprotected missing parent when explicitly requested', () => {
      const testFile = join(TEST_DIR, 'public-parent', 'settings.json');

      writePrivateJsonFile(testFile, { ok: true }, false);

      expect(JSON.parse(readFileSync(testFile, 'utf-8'))).toEqual({ ok: true });
    });

    it('should close and remove its private temporary file after a write failure', () => {
      const testFile = join(TEST_DIR, 'failed-write.json');
      const unserializable = {
        toJSON(): never {
          throw new Error('serialization failed');
        },
      };

      expect(() => writePrivateJsonFile(testFile, unserializable)).toThrow('serialization failed');

      expect(readdirSync(TEST_DIR).filter((name) => name.startsWith('failed-write.json.'))).toEqual(
        []
      );
      expect(existsSync(testFile)).toBe(false);
    });
  });

  describe('repairPrivateStoragePermissions', () => {
    it('repairs the complete existing adapter-owned tree on POSIX', () => {
      if (process.platform === 'win32') return;

      const nestedDir = join(TEST_DIR, 'legacy', 'error_logs');
      const nestedFile = join(nestedDir, 'legacy.jsonl');
      mkdirSync(nestedDir, { recursive: true });
      writeFileSync(nestedFile, '{}');
      chmodSync(TEST_DIR, 0o755);
      chmodSync(join(TEST_DIR, 'legacy'), 0o755);
      chmodSync(nestedDir, 0o755);
      chmodSync(nestedFile, 0o644);

      repairPrivateStoragePermissions(TEST_DIR);

      expect(statSync(TEST_DIR).mode & 0o777).toBe(0o700);
      expect(statSync(join(TEST_DIR, 'legacy')).mode & 0o777).toBe(0o700);
      expect(statSync(nestedDir).mode & 0o777).toBe(0o700);
      expect(statSync(nestedFile).mode & 0o777).toBe(0o600);
    });
  });

  describe('getBaseDir', () => {
    it('should return the base directory path', () => {
      const result = getBaseDir();
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });
  });
});
