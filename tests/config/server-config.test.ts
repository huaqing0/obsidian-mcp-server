/**
 * @fileoverview Unit tests for the server-config schema. Covers env-var
 * resolution, boolean coercion, defaults, and required-field validation.
 * @module tests/config/server-config.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getServerConfig, resetServerConfig } from '@/config/server-config.js';

const ENV_KEYS = [
  'OBSIDIAN_API_KEY',
  'OBSIDIAN_BASE_URL',
  'OBSIDIAN_VERIFY_SSL',
  'OBSIDIAN_REQUEST_TIMEOUT_MS',
  'OBSIDIAN_CLI_PATH',
  'OBSIDIAN_VAULT_NAME',
  'OBSIDIAN_ENABLE_COMMANDS',
  'OBSIDIAN_ENABLE_DELETE',
  'OBSIDIAN_READ_PATHS',
  'OBSIDIAN_WRITE_PATHS',
  'OBSIDIAN_READ_ONLY',
  'OBSIDIAN_OMNISEARCH_URL',
] as const;

beforeEach(() => {
  resetServerConfig();
  // Clear any inherited values so each test starts from a clean env.
  for (const k of ENV_KEYS) vi.stubEnv(k, undefined as unknown as string);
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetServerConfig();
});

describe('getServerConfig', () => {
  it('returns defaults with only OBSIDIAN_API_KEY set', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    const config = getServerConfig();
    expect(config).toMatchObject({
      apiKey: 'k',
      baseUrl: 'http://127.0.0.1:27123',
      verifySsl: false,
      requestTimeoutMs: 30_000,
      cliPath: 'obsidian',
      vaultName: undefined,
      enableCommands: false,
      enableDelete: false,
      readPaths: undefined,
      writePaths: undefined,
      readOnly: false,
    });
  });

  it('coerces "true"/"1" to boolean true', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_VERIFY_SSL', '1');
    vi.stubEnv('OBSIDIAN_ENABLE_COMMANDS', 'true');
    vi.stubEnv('OBSIDIAN_ENABLE_DELETE', '1');
    const config = getServerConfig();
    expect(config.verifySsl).toBe(true);
    expect(config.enableCommands).toBe(true);
    expect(config.enableDelete).toBe(true);
  });

  it('parses recognized falsy strings (no, off, 0, false) to false', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_VERIFY_SSL', 'no');
    vi.stubEnv('OBSIDIAN_ENABLE_COMMANDS', 'off');
    vi.stubEnv('OBSIDIAN_ENABLE_DELETE', 'no');
    const config = getServerConfig();
    expect(config.verifySsl).toBe(false);
    expect(config.enableCommands).toBe(false);
    expect(config.enableDelete).toBe(false);
  });

  it('rejects unrecognized boolean strings at startup', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_ENABLE_COMMANDS', 'maybe');
    expect(() => getServerConfig()).toThrow(/OBSIDIAN_ENABLE_COMMANDS/);
  });

  it('coerces OBSIDIAN_REQUEST_TIMEOUT_MS to a number', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_REQUEST_TIMEOUT_MS', '12345');
    expect(getServerConfig().requestTimeoutMs).toBe(12345);
  });

  it('honors a custom OBSIDIAN_BASE_URL', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_BASE_URL', 'https://127.0.0.1:27124');
    expect(getServerConfig().baseUrl).toBe('https://127.0.0.1:27124');
  });

  it('honors Obsidian CLI path and exact vault name', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_CLI_PATH', '/usr/local/bin/obsidian');
    vi.stubEnv('OBSIDIAN_VAULT_NAME', 'My Vault');
    const config = getServerConfig();
    expect(config.cliPath).toBe('/usr/local/bin/obsidian');
    expect(config.vaultName).toBe('My Vault');
  });

  it('treats empty OBSIDIAN_CLI_PATH and OBSIDIAN_VAULT_NAME as unset', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_CLI_PATH', '');
    vi.stubEnv('OBSIDIAN_VAULT_NAME', '');
    const config = getServerConfig();
    expect(config.cliPath).toBe('obsidian');
    expect(config.vaultName).toBeUndefined();
  });

  it('throws a configuration error mentioning OBSIDIAN_API_KEY when missing', () => {
    expect(() => getServerConfig()).toThrow(/OBSIDIAN_API_KEY/);
  });

  it('caches the result so repeated calls return the same object', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    const a = getServerConfig();
    const b = getServerConfig();
    expect(a).toBe(b);
  });
});

describe('OBSIDIAN_READ_PATHS / OBSIDIAN_WRITE_PATHS parsing', () => {
  it('parses comma-separated paths and normalizes case + trailing slashes', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', 'Public/,Notes/sub/');
    expect(getServerConfig().readPaths).toEqual(['public', 'notes/sub']);
  });

  it('drops empty entries between separators', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_WRITE_PATHS', 'projects/,,scratch/');
    expect(getServerConfig().writePaths).toEqual(['projects', 'scratch']);
  });

  it('trims surrounding whitespace per entry', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', '  public  ,   notes  ');
    expect(getServerConfig().readPaths).toEqual(['public', 'notes']);
  });

  it('deduplicates after normalization', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', 'Public/,public,PUBLIC/');
    expect(getServerConfig().readPaths).toEqual(['public']);
  });

  it('treats empty string as unset (full vault)', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', '');
    vi.stubEnv('OBSIDIAN_WRITE_PATHS', '');
    const config = getServerConfig();
    expect(config.readPaths).toBeUndefined();
    expect(config.writePaths).toBeUndefined();
  });

  it('treats whitespace-only as unset', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', '   ');
    expect(getServerConfig().readPaths).toBeUndefined();
  });

  it('throws when input is separators only', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', ',,,');
    expect(() => getServerConfig()).toThrow(/OBSIDIAN_READ_PATHS/);
  });

  it('throws on absolute paths', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_WRITE_PATHS', '/etc/passwd');
    expect(() => getServerConfig()).toThrow(/OBSIDIAN_WRITE_PATHS/);
  });

  it('throws on `..` traversal', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', 'projects/../secret');
    expect(() => getServerConfig()).toThrow(/OBSIDIAN_READ_PATHS/);
  });
});

describe('OBSIDIAN_READ_PATHS / OBSIDIAN_WRITE_PATHS — separator parity with PathPolicy', () => {
  /**
   * Regression: PathPolicy.normalize() collapses `\` → `/` on candidate paths,
   * but the parser here only strips trailing separators — it doesn't normalize
   * mid-string backslashes. An operator who configures
   * `OBSIDIAN_READ_PATHS=Foo\Bar` ends up with a stored prefix of `foo\bar`
   * that the policy can never match (candidate normalizes to `foo/bar/...`).
   *
   * Both layers must agree on the canonical separator. Fix is to normalize
   * `\` → `/` in the parser too, alongside the existing case + trailing-slash
   * normalization.
   */
  it('normalizes mid-string backslashes in prefixes to forward slashes', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', 'Foo\\Bar');
    expect(getServerConfig().readPaths).toEqual(['foo/bar']);
  });

  it('normalizes mixed separators in prefixes', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_WRITE_PATHS', 'projects\\sub/dir');
    expect(getServerConfig().writePaths).toEqual(['projects/sub/dir']);
  });

  it('dedupes prefixes that differ only in separator after normalization', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_PATHS', 'foo/bar,foo\\bar,FOO\\BAR');
    expect(getServerConfig().readPaths).toEqual(['foo/bar']);
  });
});

describe('OBSIDIAN_BASE_URL and OBSIDIAN_OMNISEARCH_URL — empty-string handling', () => {
  it('treats empty OBSIDIAN_BASE_URL as unset and falls back to the default', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_BASE_URL', '');
    expect(getServerConfig().baseUrl).toBe('http://127.0.0.1:27123');
  });

  it('treats whitespace-only OBSIDIAN_BASE_URL as unset and falls back to the default', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_BASE_URL', '   ');
    expect(getServerConfig().baseUrl).toBe('http://127.0.0.1:27123');
  });

  it('treats empty OBSIDIAN_OMNISEARCH_URL as unset', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_OMNISEARCH_URL', '');
    expect(getServerConfig().omnisearchUrl).toBeUndefined();
  });

  it('accepts a valid URL for OBSIDIAN_OMNISEARCH_URL', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_OMNISEARCH_URL', 'http://127.0.0.1:51361');
    expect(getServerConfig().omnisearchUrl).toBe('http://127.0.0.1:51361');
  });
});

describe('OBSIDIAN_READ_ONLY', () => {
  it('coerces "true"/"1" to true', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    vi.stubEnv('OBSIDIAN_READ_ONLY', 'true');
    expect(getServerConfig().readOnly).toBe(true);
    resetServerConfig();
    vi.stubEnv('OBSIDIAN_READ_ONLY', '1');
    expect(getServerConfig().readOnly).toBe(true);
  });

  it('defaults to false', () => {
    vi.stubEnv('OBSIDIAN_API_KEY', 'k');
    expect(getServerConfig().readOnly).toBe(false);
  });
});
