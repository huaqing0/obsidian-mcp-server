/**
 * @fileoverview obsidian_create_drawing — create a native semantic Excalidraw drawing.
 * @module mcp-server/tools/definitions/obsidian-create-drawing.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import {
  DrawingElementSchema,
  DrawingPathSchema,
  findDuplicateSemanticId,
} from './_shared/excalidraw-schemas.js';

export const obsidianCreateDrawing = tool('obsidian_create_drawing', {
  title: 'Create Excalidraw Drawing',
  description:
    'Create a native .excalidraw.md drawing through the loaded Obsidian Excalidraw Automation API. Accepts semantic nodes, bound relations, and frames in one transaction. Stable semantic IDs make later updates idempotent. Existing files are never overwritten.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  input: z.object({
    path: DrawingPathSchema,
    elements: z
      .array(DrawingElementSchema)
      .min(1)
      .max(200)
      .describe('One transactional batch of semantic nodes, relations, and frames.'),
    theme: z.enum(['light', 'dark']).default('light').describe('Initial Excalidraw theme.'),
    backgroundColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default('#ffffff')
      .describe('Six-digit canvas background color.'),
  }),
  output: z.object({
    path: z.string().describe('Created vault-relative Excalidraw path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    created: z.boolean().describe('True when the new drawing was created.'),
    requestedElementCount: z.number().describe('Number of requested semantic specifications.'),
    sceneElementCount: z
      .number()
      .describe('Native scene element count, including generated bound text elements.'),
    semanticIds: z.array(z.string()).describe('Semantic IDs written into the drawing.'),
  }),
  auth: ['tool:obsidian_create_drawing:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The drawing path is outside the configured write scope or read-only mode is active.',
      recovery: 'Choose a .excalidraw.md path inside OBSIDIAN_WRITE_PATHS.',
    },
    {
      reason: 'drawing_exists',
      code: JsonRpcErrorCode.Conflict,
      when: 'A vault entry already exists at the requested drawing path.',
      recovery: 'Choose a new path or use the element update tools on the existing drawing.',
    },
    {
      reason: 'duplicate_semantic_id',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The input batch contains the same semantic ID more than once.',
      recovery: 'Give every managed node, relation, and frame a unique stable semanticId.',
    },
    {
      reason: 'missing_reference',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A relation endpoint or frame member does not exist in the batch.',
      recovery:
        'Create the referenced node or frame in the same batch, or correct the semantic ID.',
    },
    {
      reason: 'relation_create_failed',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Excalidraw could not create a bound relation between the requested elements.',
      recovery: 'Verify both endpoint kinds and semantic IDs, then retry.',
    },
    {
      reason: 'excalidraw_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw plugin is not loaded or a drawing view cannot be opened.',
      recovery: 'Open Obsidian, enable Excalidraw, and retry.',
    },
    {
      reason: 'excalidraw_runtime_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The native Excalidraw Automation API failed while creating the drawing.',
      recovery:
        'Keep Obsidian open, validate the plugin version, and retry after inspecting the error detail.',
    },
  ],

  async handler(input, ctx) {
    const duplicate = findDuplicateSemanticId(input.elements);
    if (duplicate) {
      throw ctx.fail('duplicate_semantic_id', `Duplicate semantic ID '${duplicate}'.`, {
        semanticId: duplicate,
      });
    }
    return await getObsidianService().createDrawing(ctx, input.path, input.elements, {
      theme: input.theme,
      backgroundColor: input.backgroundColor,
    });
  },

  format: (result) => [
    {
      type: 'text',
      text: [
        `**Created Excalidraw drawing: ${result.path}**`,
        `- Excalidraw plugin: ${result.pluginVersion}`,
        `- ${result.requestedElementCount} requested elements → ${result.sceneElementCount} native scene elements`,
        `- semantic IDs: ${result.semanticIds.join(', ')}`,
      ].join('\n'),
    },
  ],
});
