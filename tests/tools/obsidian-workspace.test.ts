/**
 * @fileoverview Handler tests for Obsidian workspace inspection, control,
 * and full-window visual capture.
 * @module tests/tools/obsidian-workspace.test
 */

import { createMockContext, getContentBlocks } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { obsidianCaptureWorkspace } from '@/mcp-server/tools/definitions/obsidian-capture-workspace.tool.js';
import { obsidianControlWorkspace } from '@/mcp-server/tools/definitions/obsidian-control-workspace.tool.js';
import { obsidianInspectWorkspace } from '@/mcp-server/tools/definitions/obsidian-inspect-workspace.tool.js';
import {
  type ObsidianCliRunner,
  ObsidianService,
  setObsidianService,
} from '@/services/obsidian/obsidian-service.js';
import type { WorkspaceState } from '@/services/obsidian/types.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';
let queue: unknown[];
let service: ObsidianService;

const workspaceState: WorkspaceState = {
  activeLeafId: 'leaf-1',
  activeFilePath: 'Note.md',
  leftSidebarVisible: true,
  rightSidebarVisible: false,
  leafCount: 1,
  leaves: [
    {
      id: 'leaf-1',
      groupId: 'tabs-1',
      area: 'main',
      viewType: 'markdown',
      title: 'Note',
      filePath: 'Note.md',
      editorMode: 'live_preview',
      active: true,
      visible: true,
      pinned: false,
    },
  ],
};

beforeEach(() => {
  queue = [];
  const runner: ObsidianCliRunner = vi.fn(async () => ({
    stdout: `=> ${marker}${JSON.stringify(queue.shift())}\n`,
    stderr: '',
  }));
  service = new ObsidianService(makeTestConfig(), undefined, runner);
  setObsidianService(service);
});

afterEach(() => {
  setObsidianService(undefined);
});

describe('obsidian_inspect_workspace', () => {
  it('returns typed workspace state', async () => {
    queue.push(workspaceState);

    const output = await obsidianInspectWorkspace.handler(
      obsidianInspectWorkspace.input.parse({}),
      createMockContext(),
    );

    expect(output).toEqual(workspaceState);
    expect(obsidianInspectWorkspace.format!(output)[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('leaf-1'),
    });
  });
});

describe('obsidian_control_workspace', () => {
  it('performs a typed UI action and returns post-action state', async () => {
    queue.push({
      status: 'ok',
      action: 'set_sidebar',
      changed: true,
      workspace: { ...workspaceState, leftSidebarVisible: false },
    });

    const output = await obsidianControlWorkspace.handler(
      obsidianControlWorkspace.input.parse({
        action: 'set_sidebar',
        sidebar: 'left',
        visible: false,
      }),
      createMockContext({ errors: obsidianControlWorkspace.errors }),
    );

    expect(output).toMatchObject({
      action: 'set_sidebar',
      changed: true,
      workspace: { leftSidebarVisible: false },
    });
  });

  it('requires a leaf ID for leaf-targeting actions', () => {
    expect(obsidianControlWorkspace.input.safeParse({ action: 'focus_leaf' }).success).toBe(false);
  });
});

describe('obsidian_capture_workspace', () => {
  it('emits the screenshot as an MCP image block without returning base64', async () => {
    vi.spyOn(service, 'captureWorkspace').mockResolvedValue({
      mimeType: 'image/png',
      widthInPixels: 2048,
      heightInPixels: 1600,
      sizeInBytes: 5,
      imageIncluded: true,
      imageBase64: 'aGVsbG8=',
    });
    const ctx = createMockContext({ errors: obsidianCaptureWorkspace.errors });

    const output = await obsidianCaptureWorkspace.handler(
      obsidianCaptureWorkspace.input.parse({}),
      ctx,
    );

    expect(output).not.toHaveProperty('imageBase64');
    expect(output).toMatchObject({
      mimeType: 'image/png',
      widthInPixels: 2048,
      heightInPixels: 1600,
      sizeInBytes: 5,
      imageIncluded: true,
    });
    expect(getContentBlocks(ctx)).toEqual([
      { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
    ]);
  });
});

describe('workspace tool annotations', () => {
  it('marks inspection and capture read-only, and control as a UI mutation', () => {
    expect(obsidianInspectWorkspace.annotations?.readOnlyHint).toBe(true);
    expect(obsidianCaptureWorkspace.annotations?.readOnlyHint).toBe(true);
    expect(obsidianControlWorkspace.annotations?.readOnlyHint).toBe(false);
    expect(obsidianControlWorkspace.annotations?.destructiveHint).toBe(false);
  });
});
