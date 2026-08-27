/**
 * @fileoverview Handler and format tests for Obsidian vault structure tools.
 * @module tests/tools/obsidian-vault-structure.test
 */

import { createMockContext, expectInputRequired } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { obsidianCreateFolder } from '@/mcp-server/tools/definitions/obsidian-create-folder.tool.js';
import { obsidianDeleteFolder } from '@/mcp-server/tools/definitions/obsidian-delete-folder.tool.js';
import { obsidianMovePath } from '@/mcp-server/tools/definitions/obsidian-move-path.tool.js';
import {
  type ObsidianCliRunner,
  ObsidianService,
  setObsidianService,
} from '@/services/obsidian/obsidian-service.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';
let queue: unknown[];

beforeEach(() => {
  queue = [];
  const runner: ObsidianCliRunner = vi.fn(async () => {
    const result = queue.shift();
    return { stdout: `=> ${marker}${JSON.stringify(result)}\n`, stderr: '' };
  });
  setObsidianService(new ObsidianService(makeTestConfig(), undefined, runner));
});

afterEach(() => {
  setObsidianService(undefined);
});

describe('obsidian_move_path', () => {
  it('moves a folder and exposes link-update state', async () => {
    queue.push({
      status: 'ok',
      oldPath: 'Old',
      newPath: 'New',
      type: 'folder',
      moved: true,
      overwritten: false,
      createdParentFolders: 0,
    });
    const output = await obsidianMovePath.handler(
      obsidianMovePath.input.parse({ source: 'Old', destination: 'New' }),
      createMockContext({ errors: obsidianMovePath.errors }),
    );
    expect(output).toEqual({
      oldPath: 'Old',
      newPath: 'New',
      type: 'folder',
      moved: true,
      overwritten: false,
      createdParentFolders: 0,
      linkUpdateRequested: true,
    });
    expect(obsidianMovePath.format!(output)[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('Old → New'),
    });
  });
});

describe('obsidian_create_folder', () => {
  it('creates a nested folder idempotently', async () => {
    queue.push({
      status: 'ok',
      path: 'A/B',
      created: true,
      createdFolderCount: 2,
    });
    const output = await obsidianCreateFolder.handler(
      obsidianCreateFolder.input.parse({ path: 'A/B' }),
      createMockContext({ errors: obsidianCreateFolder.errors }),
    );
    expect(output).toMatchObject({ path: 'A/B', created: true, createdFolderCount: 2 });
    expect(obsidianCreateFolder.format!(output)[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('created folder levels: 2'),
    });
  });
});

describe('obsidian_delete_folder', () => {
  it('asks for confirmation with the deletion blast radius and does not mutate on round one', async () => {
    queue.push({
      exists: true,
      path: 'Old',
      type: 'folder',
      fileCount: 4,
      folderCount: 2,
    });

    const asked = await expectInputRequired(() =>
      obsidianDeleteFolder.handler(
        obsidianDeleteFolder.input.parse({ path: 'Old' }),
        createMockContext({ errors: obsidianDeleteFolder.errors }),
      ),
    );

    expect(asked.inputRequests?.confirm).toMatchObject({
      method: 'elicitation/create',
      params: { message: expect.stringContaining('4 files and 2 descendant folders') },
    });
    expect(queue).toHaveLength(0);
  });

  it('reports the deletion blast radius and actual trash mode after confirmation', async () => {
    queue.push(
      {
        exists: true,
        path: 'Old',
        type: 'folder',
        fileCount: 4,
        folderCount: 2,
      },
      {
        status: 'ok',
        path: 'Old',
        deletionMode: 'system-trash',
        fileCount: 4,
        folderCount: 2,
      },
    );
    const output = await obsidianDeleteFolder.handler(
      obsidianDeleteFolder.input.parse({ path: 'Old' }),
      createMockContext({
        errors: obsidianDeleteFolder.errors,
        inputResponses: { confirm: { action: 'accept', content: { confirm: true } } },
      }),
    );
    expect(output).toEqual({
      path: 'Old',
      deleted: true,
      deletionMode: 'system-trash',
      fileCount: 4,
      folderCount: 2,
    });
  });

  it('does not mutate when interactive confirmation is declined', async () => {
    queue.push({
      exists: true,
      path: 'Old',
      type: 'folder',
      fileCount: 1,
      folderCount: 0,
    });
    await expect(
      obsidianDeleteFolder.handler(
        obsidianDeleteFolder.input.parse({ path: 'Old' }),
        createMockContext({
          errors: obsidianDeleteFolder.errors,
          inputResponses: { confirm: { action: 'decline' } },
        }),
      ),
    ).rejects.toMatchObject({ data: { reason: 'cancelled' } });
    expect(queue).toHaveLength(0);
  });
});
