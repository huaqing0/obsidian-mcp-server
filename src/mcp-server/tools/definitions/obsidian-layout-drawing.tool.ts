/**
 * @fileoverview obsidian_layout_drawing — deterministic semantic graph layout.
 * @module mcp-server/tools/definitions/obsidian-layout-drawing.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema } from './_shared/excalidraw-schemas.js';

export const obsidianLayoutDrawing = tool('obsidian_layout_drawing', {
  title: 'Layout Excalidraw Drawing',
  description:
    'Reposition MCP-managed Excalidraw nodes into deterministic relation layers. Preserves semantic content and unrelated native elements; intended for cognition-map cleanup after structural edits.',
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    direction: z
      .enum(['left-to-right', 'top-to-bottom'])
      .default('left-to-right')
      .describe('Direction in which relation depth advances.'),
    horizontalGap: z
      .number()
      .int()
      .min(100)
      .max(2_000)
      .default(360)
      .describe('Minimum edge-to-edge horizontal clearance between nodes or relation layers.'),
    verticalGap: z
      .number()
      .int()
      .min(100)
      .max(2_000)
      .default(220)
      .describe('Minimum edge-to-edge vertical clearance between nodes or relation layers.'),
    framePadding: z
      .number()
      .int()
      .min(20)
      .max(500)
      .default(80)
      .describe('Uniform inner padding applied when managed frames resize around their nodes.'),
  }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    direction: z.enum(['left-to-right', 'top-to-bottom']).describe('Applied layout direction.'),
    movedNodeCount: z.number().describe('Number of managed nodes repositioned.'),
    resizedFrameCount: z.number().describe('Number of managed frames resized around their nodes.'),
    layerCount: z.number().describe('Number of computed relation-depth layers.'),
    sceneElementCount: z.number().describe('Active native scene element count after layout.'),
  }),
  auth: ['tool:obsidian_layout_drawing:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The drawing is outside the configured write scope or read-only mode is active.',
      recovery: 'Use a path inside OBSIDIAN_WRITE_PATHS.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'No drawing exists at the requested path.',
      recovery: 'Verify the exact path or create the drawing first.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The file is not a parseable native Excalidraw drawing.',
      recovery: 'Open or repair it in Excalidraw, then retry.',
    },
    {
      reason: 'excalidraw_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw plugin or drawing view is unavailable.',
      recovery: 'Open Obsidian, enable Excalidraw, and retry.',
    },
    {
      reason: 'excalidraw_runtime_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw Automation API failed during layout.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    return await getObsidianService().layoutDrawing(ctx, input.path, {
      direction: input.direction,
      framePadding: input.framePadding,
      horizontalGap: input.horizontalGap,
      verticalGap: input.verticalGap,
    });
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Laid out ${result.movedNodeCount} Excalidraw nodes in ${result.path}**\n- Excalidraw plugin: ${result.pluginVersion}\n- direction: ${result.direction}\n- layers: ${result.layerCount}\n- resized frames: ${result.resizedFrameCount}\n- active scene elements: ${result.sceneElementCount}`,
    },
  ],
});
