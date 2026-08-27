/**
 * @fileoverview obsidian_inspect_workspace — read the current Obsidian layout.
 * @module mcp-server/tools/definitions/obsidian-inspect-workspace.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { formatWorkspaceState, WorkspaceStateShape } from './_shared/workspace-schemas.js';

export const obsidianInspectWorkspace = tool('obsidian_inspect_workspace', {
  title: 'Inspect Obsidian Workspace',
  description:
    'Inspect Obsidian tabs, panes, sidebars, active file, and Markdown editor modes. Only file-backed workspace items allowed by the configured vault access policy are returned.',
  annotations: { readOnlyHint: true, idempotentHint: true },
  input: z.object({}),
  output: z.object(WorkspaceStateShape),
  auth: ['tool:obsidian_inspect_workspace:read'],

  async handler(_input, ctx) {
    return await getObsidianService().inspectWorkspace(ctx);
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Obsidian workspace**\n${formatWorkspaceState(result)}`,
    },
  ],
});
