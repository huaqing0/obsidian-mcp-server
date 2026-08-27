/**
 * @fileoverview obsidian_update_elements — update managed Excalidraw elements by semantic ID.
 * @module mcp-server/tools/definitions/obsidian-update-elements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import {
  DrawingElementPatchSchema,
  DrawingPathSchema,
  findDuplicateSemanticId,
} from './_shared/excalidraw-schemas.js';

export const obsidianUpdateElements = tool('obsidian_update_elements', {
  title: 'Update Excalidraw Elements',
  description:
    'Update managed Excalidraw elements by stable semantic ID through the plugin editing API. Changes may include text, position, size, semantic role, and visual style. Unmentioned elements are preserved.',
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    patches: z
      .array(DrawingElementPatchSchema)
      .min(1)
      .max(200)
      .describe('Unique semantic element patches applied as one operation.'),
  }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    updatedElementCount: z.number().describe('Number of managed elements updated.'),
    updatedSemanticIds: z.array(z.string()).describe('Semantic IDs updated.'),
    sceneElementCount: z.number().describe('Active native scene element count after the update.'),
  }),
  auth: ['tool:obsidian_update_elements:write'],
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
      reason: 'semantic_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'One or more requested semantic IDs are absent from the drawing.',
      recovery: 'Call obsidian_get_scene and retry with existing semantic IDs.',
    },
    {
      reason: 'duplicate_semantic_id',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The patch batch contains a repeated semantic ID.',
      recovery: 'Merge repeated changes into one patch per semanticId.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The file is not a parseable native Excalidraw drawing.',
      recovery: 'Open or repair it in Excalidraw, then retry.',
    },
    {
      reason: 'unsupported_patch',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A requested visual field is not supported by the target element kind.',
      recovery:
        'Remove the field listed in unsupportedFields, or update visible text together with its font size.',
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
      when: 'The Excalidraw Automation API failed during the update.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const duplicate = findDuplicateSemanticId(input.patches);
    if (duplicate) {
      throw ctx.fail('duplicate_semantic_id', `Duplicate semantic ID '${duplicate}'.`, {
        semanticId: duplicate,
      });
    }
    return await getObsidianService().updateDrawingElements(ctx, input.path, input.patches);
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Updated ${result.updatedElementCount} Excalidraw elements in ${result.path}**\n- Excalidraw plugin: ${result.pluginVersion}\n- semantic IDs: ${result.updatedSemanticIds.join(', ')}\n- active scene elements: ${result.sceneElementCount}`,
    },
  ],
});
