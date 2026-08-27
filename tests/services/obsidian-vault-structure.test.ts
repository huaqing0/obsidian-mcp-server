/**
 * @fileoverview Tests for native Obsidian vault structure operations and
 * shell-free CLI invocation.
 * @module tests/services/obsidian-vault-structure.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  normalizeVaultRelativePath,
  type ObsidianCliRunner,
  ObsidianService,
} from '@/services/obsidian/obsidian-service.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';

function runnerFor(result: unknown): ObsidianCliRunner {
  return vi.fn(async () => ({ stdout: `=> ${marker}${JSON.stringify(result)}\n`, stderr: '' }));
}

describe('normalizeVaultRelativePath', () => {
  it('normalizes separators and repeated slashes', () => {
    expect(normalizeVaultRelativePath(' Projects\\Active//Note.md/ ')).toBe(
      'Projects/Active/Note.md',
    );
  });

  it.each(['/absolute/path', '../escape', 'a/../../escape', 'C:\\Users\\escape', ''])(
    'rejects unsafe path %s',
    (path) => {
      expect(() => normalizeVaultRelativePath(path)).toThrow();
    },
  );
});

describe('ObsidianService vault structure operations', () => {
  it('invokes the configured CLI directly and returns a move result', async () => {
    const runner = runnerFor({
      status: 'ok',
      oldPath: 'Inbox/Old',
      newPath: 'Archive/New',
      type: 'folder',
      moved: true,
      overwritten: false,
      createdParentFolders: 1,
    });
    const service = new ObsidianService(
      makeTestConfig({ cliPath: '/usr/local/bin/obsidian', vaultName: 'Test Vault' }),
      undefined,
      runner,
    );

    const result = await service.movePath(createMockContext(), 'Inbox/Old', 'Archive/New', false);

    expect(result.type).toBe('folder');
    expect(result.newPath).toBe('Archive/New');
    expect(runner).toHaveBeenCalledTimes(1);
    const [command, args] = vi.mocked(runner).mock.calls[0] ?? [];
    expect(command).toBe('/usr/local/bin/obsidian');
    expect(args).toContain('vault=Test Vault');
    expect(args).toContain('eval');
    expect(args?.some((arg) => arg.startsWith('code='))).toBe(true);
  });

  it('preserves the source basename when destination ends with a slash', async () => {
    const runner = runnerFor({
      status: 'ok',
      oldPath: 'Inbox/Note.md',
      newPath: 'Archive/Note.md',
      type: 'file',
      moved: true,
      overwritten: false,
      createdParentFolders: 0,
    });
    const service = new ObsidianService(makeTestConfig(), undefined, runner);

    const result = await service.movePath(createMockContext(), 'Inbox/Note.md', 'Archive/');

    expect(result.newPath).toBe('Archive/Note.md');
    const codeArg = vi.mocked(runner).mock.calls[0]?.[1].find((arg) => arg.startsWith('code='));
    expect(codeArg).toContain('Archive/Note.md');
  });

  it('maps a missing source to the declared reason', async () => {
    const service = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({ status: 'source_missing', path: 'Missing' }),
    );
    await expect(
      service.movePath(createMockContext(), 'Missing', 'Elsewhere'),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'source_missing' },
    });
  });

  it('creates nested folders and reports how many levels were created', async () => {
    const service = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({
        status: 'ok',
        path: 'One/Two',
        created: true,
        createdFolderCount: 2,
      }),
    );
    await expect(service.createFolder(createMockContext(), 'One/Two')).resolves.toEqual({
      path: 'One/Two',
      created: true,
      createdFolderCount: 2,
    });
  });

  it('returns exact folder deletion counts and mode', async () => {
    const service = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({
        status: 'ok',
        path: 'Old',
        deletionMode: 'local-trash',
        fileCount: 3,
        folderCount: 1,
      }),
    );
    await expect(service.deleteFolder(createMockContext(), 'Old')).resolves.toEqual({
      path: 'Old',
      deleted: true,
      deletionMode: 'local-trash',
      fileCount: 3,
      folderCount: 1,
    });
  });

  it('rejects CLI output without the structured marker', async () => {
    const service = new ObsidianService(
      makeTestConfig(),
      undefined,
      vi.fn(async () => ({ stdout: 'unstructured output', stderr: '' })),
    );
    await expect(service.createFolder(createMockContext(), 'Folder')).rejects.toMatchObject({
      code: JsonRpcErrorCode.SerializationError,
    });
  });
});
