/**
 * @fileoverview obsidian_delete_elements — remove managed Excalidraw elements by semantic ID.
 * @module mcp-server/tools/definitions/obsidian-delete-elements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema } from './_shared/excalidraw-schemas.js';

export const obsidianDeleteElements = tool('obsidian_delete_elements', {
  title: 'Delete Excalidraw Elements',
  description:
    'Delete selected managed Excalidraw elements by semantic ID while preserving the drawing file and unrelated elements. By default, relations attached to deleted nodes are removed too.',
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  input: z.object({
    path: DrawingPathSchema,
    semanticIds: z
      .array(z.string().min(1).max(128))
      .min(1)
      .max(200)
      .describe('Unique semantic IDs to remove from the drawing.'),
    cascadeRelations: z
      .boolean()
      .default(true)
      .describe('Also remove managed relations attached to deleted semantic elements.'),
  }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    deletedElementCount: z.number().describe('Number of native scene elements deleted.'),
    deletedSemanticIds: z.array(z.string()).describe('Managed semantic IDs deleted.'),
    cascadedRelationCount: z.number().describe('Related semantic relations deleted automatically.'),
    sceneElementCount: z.number().describe('Active native scene element count after deletion.'),
  }),
  auth: ['tool:obsidian_delete_elements:write'],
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
      recovery: 'Verify the exact path before deleting elements.',
    },
    {
      reason: 'semantic_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'One or more requested semantic IDs are absent.',
      recovery: 'Call obsidian_get_scene and retry with existing semantic IDs.',
    },
    {
      reason: 'duplicate_semantic_id',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The deletion batch contains a repeated semantic ID.',
      recovery: 'Send each semantic ID once.',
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
      when: 'The Excalidraw Automation API failed during deletion.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const duplicate = findDuplicate(input.semanticIds);
    if (duplicate) {
      throw ctx.fail(
        'duplicate_semantic_id',
        `Semantic ID '${duplicate}' was requested more than once.`,
        {
          semanticId: duplicate,
        },
      );
    }
    return await getObsidianService().deleteDrawingElements(
      ctx,
      input.path,
      input.semanticIds,
      input.cascadeRelations,
    );
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Deleted ${result.deletedElementCount} Excalidraw scene elements from ${result.path}**\n- Excalidraw plugin: ${result.pluginVersion}\n- semantic IDs: ${result.deletedSemanticIds.join(', ')}\n- cascaded relations: ${result.cascadedRelationCount}\n- remaining active scene elements: ${result.sceneElementCount}`,
    },
  ],
});

function findDuplicate(values: readonly string[]): string | undefined {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return;
}
