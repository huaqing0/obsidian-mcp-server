/**
 * @fileoverview obsidian_control_workspace — typed Obsidian UI workspace control.
 * @module mcp-server/tools/definitions/obsidian-control-workspace.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import type { WorkspaceControlInput } from '@/services/obsidian/types.js';
import { formatWorkspaceState, WorkspaceStateSchema } from './_shared/workspace-schemas.js';

const WorkspaceActionSchema = z
  .object({
    action: z
      .enum([
        'set_sidebar',
        'focus_leaf',
        'close_leaf',
        'split_active',
        'new_tab',
        'set_editor_mode',
        'open_search',
      ])
      .describe('Typed workspace action to perform.'),
    sidebar: z.enum(['left', 'right']).optional().describe('Sidebar for set_sidebar.'),
    visible: z.boolean().optional().describe('Desired expanded state for set_sidebar.'),
    leafId: z
      .string()
      .min(1)
      .optional()
      .describe('Leaf ID for focus_leaf, close_leaf, or set_editor_mode.'),
    direction: z
      .enum(['horizontal', 'vertical'])
      .optional()
      .describe('Split direction for split_active.'),
    editorMode: z
      .enum(['reading', 'live_preview', 'source'])
      .optional()
      .describe('Reading view, Live Preview, or source mode for set_editor_mode.'),
    query: z.string().optional().describe('Optional initial query for open_search.'),
  })
  .superRefine((input, refinement) => {
    if (input.action === 'set_sidebar') {
      if (!input.sidebar) {
        refinement.addIssue({ code: 'custom', path: ['sidebar'], message: 'sidebar is required' });
      }
      if (typeof input.visible !== 'boolean') {
        refinement.addIssue({ code: 'custom', path: ['visible'], message: 'visible is required' });
      }
    }
    if (
      (input.action === 'focus_leaf' ||
        input.action === 'close_leaf' ||
        input.action === 'set_editor_mode') &&
      !input.leafId
    ) {
      refinement.addIssue({ code: 'custom', path: ['leafId'], message: 'leafId is required' });
    }
    if (input.action === 'split_active' && !input.direction) {
      refinement.addIssue({
        code: 'custom',
        path: ['direction'],
        message: 'direction is required',
      });
    }
    if (input.action === 'set_editor_mode' && !input.editorMode) {
      refinement.addIssue({
        code: 'custom',
        path: ['editorMode'],
        message: 'editorMode is required',
      });
    }
  });

export const obsidianControlWorkspace = tool('obsidian_control_workspace', {
  title: 'Control Obsidian Workspace',
  description:
    'Control the Obsidian workspace with typed actions: expand or collapse sidebars, focus or close a known leaf, split the active pane, open a tab, switch Markdown editor mode, or open vault search. Returns the complete post-action workspace state.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  input: WorkspaceActionSchema,
  output: z.object({
    action: z
      .enum([
        'set_sidebar',
        'focus_leaf',
        'close_leaf',
        'split_active',
        'new_tab',
        'set_editor_mode',
        'open_search',
      ])
      .describe('Workspace action that ran.'),
    changed: z.boolean().describe('True when Obsidian reported a UI state change.'),
    workspace: WorkspaceStateSchema.describe('Complete post-action workspace state.'),
  }),
  auth: ['tool:obsidian_control_workspace:write'],
  errors: [
    {
      reason: 'workspace_leaf_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The requested leaf ID is absent or not visible inside the configured read scope.',
      recovery: 'Call obsidian_inspect_workspace and retry with a returned leaf ID.',
    },
    {
      reason: 'workspace_leaf_not_markdown',
      code: JsonRpcErrorCode.ValidationError,
      when: 'set_editor_mode targets a leaf whose view is not Markdown.',
      recovery: 'Choose a Markdown leaf from obsidian_inspect_workspace or use another action.',
    },
    {
      reason: 'workspace_action_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'Obsidian could not complete the requested UI action.',
      retryable: true,
      recovery: 'Keep Obsidian open, inspect the workspace again, and retry the action.',
    },
  ],

  async handler(input, ctx) {
    return await getObsidianService().controlWorkspace(ctx, input as WorkspaceControlInput);
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Workspace action: ${result.action}**\n- changed: ${result.changed}\n${formatWorkspaceState(result.workspace)}`,
    },
  ],
});
