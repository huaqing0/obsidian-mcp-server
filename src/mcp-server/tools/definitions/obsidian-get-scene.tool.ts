/**
 * @fileoverview obsidian_get_scene — read semantic Excalidraw scene summaries.
 * @module mcp-server/tools/definitions/obsidian-get-scene.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingElementSummarySchema, DrawingPathSchema } from './_shared/excalidraw-schemas.js';

export const obsidianGetScene = tool('obsidian_get_scene', {
  title: 'Get Excalidraw Scene',
  description:
    'Read a native Excalidraw drawing and return compact summaries for MCP-managed semantic elements instead of the full raw scene JSON.',
  annotations: { readOnlyHint: true, idempotentHint: true },
  input: z.object({ path: DrawingPathSchema }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    elementCount: z.number().describe('Total active native scene element count.'),
    managedElementCount: z.number().describe('Number of MCP-managed semantic elements.'),
    elements: z.array(DrawingElementSummarySchema).describe('Managed semantic element summaries.'),
  }),
  auth: ['tool:obsidian_get_scene:read'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The drawing is outside the configured read scope.',
      recovery: 'Use a path inside OBSIDIAN_READ_PATHS or OBSIDIAN_WRITE_PATHS.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'No drawing exists at the requested path.',
      recovery: 'Verify the exact path with obsidian_list_notes.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The file exists but is not a parseable native Excalidraw drawing.',
      recovery: 'Open or repair the file in Excalidraw, then retry.',
    },
    {
      reason: 'excalidraw_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw plugin is not loaded.',
      recovery: 'Open Obsidian, enable Excalidraw, and retry.',
    },
    {
      reason: 'excalidraw_runtime_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw Automation API failed to read the scene.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    return await getObsidianService().getDrawingScene(ctx, input.path);
  },

  format: (result) => [
    {
      type: 'text',
      text: [
        `**Excalidraw scene: ${result.path}**`,
        `- ${result.managedElementCount} managed / ${result.elementCount} active native elements`,
        `- plugin: ${result.pluginVersion}`,
        ...result.elements.map((element) =>
          [
            `- ${element.semanticId} [${element.kind}/${element.type}] role=${element.role}`,
            `  - native ID: ${element.id}`,
            `  - geometry: (${element.x}, ${element.y}) ${element.width}×${element.height}`,
            `  - text: ${element.text ?? '(none)'}`,
            `  - link: ${element.link ?? '(none)'}`,
            `  - relation: ${element.startSemanticId ?? '(none)'} → ${element.endSemanticId ?? '(none)'}`,
          ].join('\n'),
        ),
      ].join('\n'),
    },
  ],
});
