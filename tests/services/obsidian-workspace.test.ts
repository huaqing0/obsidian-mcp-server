/**
 * @fileoverview Service tests for typed Obsidian workspace inspection,
 * control, and window capture.
 * @module tests/services/obsidian-workspace.test
 */

import { access, writeFile } from 'node:fs/promises';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it, vi } from 'vitest';
import { type ObsidianCliRunner, ObsidianService } from '@/services/obsidian/obsidian-service.js';
import type { WorkspaceState } from '@/services/obsidian/types.js';
import { buildWorkspaceControlExpression } from '@/services/obsidian/workspace-runtime.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';

const workspaceState: WorkspaceState = {
  activeLeafId: 'public-leaf',
  activeFilePath: 'Public/Note.md',
  leftSidebarVisible: true,
  rightSidebarVisible: false,
  leafCount: 2,
  leaves: [
    {
      id: 'public-leaf',
      groupId: 'main-tabs',
      area: 'main',
      viewType: 'markdown',
      title: 'Note',
      filePath: 'Public/Note.md',
      editorMode: 'live_preview',
      active: true,
      visible: true,
      pinned: false,
    },
    {
      id: 'explorer-leaf',
      groupId: 'left-tabs',
      area: 'left',
      viewType: 'file-explorer',
      title: 'Files',
      active: false,
      visible: true,
      pinned: false,
    },
  ],
};

function queuedRunner(...results: unknown[]): ObsidianCliRunner {
  const queue = [...results];
  return vi.fn(async () => ({
    stdout: `=> ${marker}${JSON.stringify(queue.shift())}\n`,
    stderr: '',
  }));
}

describe('workspace runtime expression safety', () => {
  it('serializes search text as data rather than executable source', () => {
    const hostileQuery = "'); globalThis.workspacePwned = true; ('";
    const expression = buildWorkspaceControlExpression({
      action: 'open_search',
      query: hostileQuery,
    });
    const payloadLiteral = /const payload = JSON\.parse\((.+)\);/.exec(expression)?.[1];
    expect(payloadLiteral).toBeDefined();
    const decoded = JSON.parse(JSON.parse(payloadLiteral!)) as { query: string };
    expect(decoded.query).toBe(hostileQuery);
  });
});

describe('ObsidianService workspace operations', () => {
  it('filters file-backed leaves outside OBSIDIAN_READ_PATHS', async () => {
    const raw: WorkspaceState = {
      ...workspaceState,
      activeLeafId: 'secret-leaf',
      activeFilePath: 'Secret/Hidden.md',
      leafCount: 3,
      leaves: [
        ...workspaceState.leaves,
        {
          id: 'secret-leaf',
          groupId: 'main-tabs',
          area: 'main',
          viewType: 'markdown',
          title: 'Hidden',
          filePath: 'Secret/Hidden.md',
          editorMode: 'source',
          active: true,
          visible: true,
          pinned: false,
        },
      ],
    };
    const service = new ObsidianService(
      makeTestConfig({ readPaths: ['public'], writePaths: ['public'] }),
      undefined,
      queuedRunner(raw),
    );

    const result = await service.inspectWorkspace(createMockContext());

    expect(result.leaves.map((leaf) => leaf.id)).toEqual(['public-leaf', 'explorer-leaf']);
    expect(result.leafCount).toBe(2);
    expect(result.activeLeafId).toBe('public-leaf');
    expect(result.activeFilePath).toBe('Public/Note.md');
  });

  it('returns the post-action workspace snapshot', async () => {
    const runner = queuedRunner({
      status: 'ok',
      action: 'set_sidebar',
      changed: true,
      workspace: { ...workspaceState, leftSidebarVisible: false },
    });
    const service = new ObsidianService(makeTestConfig(), undefined, runner);

    const result = await service.controlWorkspace(createMockContext(), {
      action: 'set_sidebar',
      sidebar: 'left',
      visible: false,
    });

    expect(result.action).toBe('set_sidebar');
    expect(result.changed).toBe(true);
    expect(result.workspace.leftSidebarVisible).toBe(false);
  });

  it('does not allow a guessed leaf ID to bypass the read-path policy', async () => {
    const raw: WorkspaceState = {
      ...workspaceState,
      activeLeafId: 'secret-leaf',
      activeFilePath: 'Secret/Hidden.md',
      leafCount: 1,
      leaves: [
        {
          id: 'secret-leaf',
          area: 'main',
          viewType: 'markdown',
          title: 'Hidden',
          filePath: 'Secret/Hidden.md',
          editorMode: 'source',
          active: true,
          visible: true,
          pinned: false,
        },
      ],
    };
    const runner = queuedRunner(raw);
    const service = new ObsidianService(
      makeTestConfig({ readPaths: ['public'], writePaths: ['public'] }),
      undefined,
      runner,
    );

    await expect(
      service.controlWorkspace(createMockContext(), {
        action: 'focus_leaf',
        leafId: 'secret-leaf',
      }),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'workspace_leaf_missing' },
    });
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it('captures a PNG through the shell-free CLI and removes the temporary file', async () => {
    let screenshotPath = '';
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2G8sAAAAASUVORK5CYII=',
      'base64',
    );
    const runner: ObsidianCliRunner = vi.fn(async (_command: string, args: readonly string[]) => {
      screenshotPath = args.find((arg) => arg.startsWith('path='))?.slice(5) ?? '';
      await writeFile(screenshotPath, png);
      return { stdout: `${screenshotPath}\n`, stderr: '' };
    });
    const service = new ObsidianService(makeTestConfig(), undefined, runner);

    const result = await service.captureWorkspace(createMockContext(), {
      maxInlineBytes: 1_000_000,
    });

    expect(result).toMatchObject({
      mimeType: 'image/png',
      widthInPixels: 1,
      heightInPixels: 1,
      sizeInBytes: png.length,
      imageIncluded: true,
      imageBase64: png.toString('base64'),
    });
    expect(runner).toHaveBeenCalledWith(
      'obsidian',
      expect.arrayContaining(['dev:screenshot', expect.stringMatching(/^path=/)]),
      expect.anything(),
    );
    await expect(access(screenshotPath)).rejects.toThrow();
  });

  it('blocks whole-window capture when the read scope is restricted', async () => {
    const runner = queuedRunner();
    const service = new ObsidianService(
      makeTestConfig({ readPaths: ['public'] }),
      undefined,
      runner,
    );

    await expect(
      service.captureWorkspace(createMockContext(), { maxInlineBytes: 1_000_000 }),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.Forbidden,
      data: { reason: 'ui_capture_forbidden' },
    });
    expect(runner).not.toHaveBeenCalled();
  });
});
