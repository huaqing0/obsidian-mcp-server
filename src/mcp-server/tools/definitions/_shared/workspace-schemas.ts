/** @fileoverview Shared output schemas for Obsidian workspace tools. */

import { z } from '@cyanheads/mcp-ts-core';

export const WorkspaceLeafSchema = z
  .object({
    id: z.string().describe('Stable workspace leaf ID for follow-up UI actions.'),
    groupId: z.string().optional().describe('Parent tab-group ID when available.'),
    area: z
      .enum(['main', 'left', 'right', 'floating'])
      .describe('Workspace area containing the leaf.'),
    viewType: z.string().describe('Obsidian view type, such as markdown or file-explorer.'),
    title: z.string().describe('Current display title of the leaf.'),
    filePath: z
      .string()
      .optional()
      .describe('Vault-relative file path when the view is file-backed.'),
    editorMode: z
      .enum(['reading', 'live_preview', 'source'])
      .optional()
      .describe('Markdown editor mode when this is a Markdown leaf.'),
    active: z.boolean().describe('True when this is the active leaf.'),
    visible: z.boolean().describe('True when the leaf is currently visible.'),
    pinned: z.boolean().describe('True when the leaf is pinned.'),
  })
  .describe('One visible or background Obsidian workspace leaf.');

export const WorkspaceStateShape = {
  activeLeafId: z.string().optional().describe('Active leaf ID when its view is readable.'),
  activeFilePath: z
    .string()
    .optional()
    .describe('Vault-relative path of the active readable file, when present.'),
  leftSidebarVisible: z.boolean().describe('True when the left sidebar is expanded.'),
  rightSidebarVisible: z.boolean().describe('True when the right sidebar is expanded.'),
  leafCount: z
    .number()
    .int()
    .nonnegative()
    .describe('Number of returned readable workspace leaves.'),
  leaves: z
    .array(WorkspaceLeafSchema)
    .describe('Readable workspace leaves in layout traversal order.'),
};

export const WorkspaceStateSchema = z
  .object(WorkspaceStateShape)
  .describe('Current Obsidian workspace state.');

export function formatWorkspaceState(state: {
  activeLeafId?: string | undefined;
  activeFilePath?: string | undefined;
  leftSidebarVisible: boolean;
  rightSidebarVisible: boolean;
  leafCount: number;
  leaves: Array<{
    id: string;
    groupId?: string | undefined;
    area: string;
    viewType: string;
    title: string;
    filePath?: string | undefined;
    editorMode?: string | undefined;
    active: boolean;
    visible: boolean;
    pinned: boolean;
  }>;
}): string {
  const lines = [
    `- active leaf: ${state.activeLeafId ?? 'none'}`,
    `- active file: ${state.activeFilePath ?? 'none'}`,
    `- left sidebar visible: ${state.leftSidebarVisible}`,
    `- right sidebar visible: ${state.rightSidebarVisible}`,
    `- leaf count: ${state.leafCount}`,
  ];
  for (const leaf of state.leaves) {
    lines.push(
      `- [${leaf.id}] area=${leaf.area}; group=${leaf.groupId ?? 'none'}; type=${leaf.viewType}; title=${leaf.title}; file=${leaf.filePath ?? 'none'}; editorMode=${leaf.editorMode ?? 'none'}; active=${leaf.active}; visible=${leaf.visible}; pinned=${leaf.pinned}`,
    );
  }
  return lines.join('\n');
}
