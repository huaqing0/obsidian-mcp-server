/**
 * @fileoverview obsidian_add_elements — idempotently add semantic Excalidraw elements.
 * @module mcp-server/tools/definitions/obsidian-add-elements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import {
  DrawingElementSchema,
  DrawingPathSchema,
  findDuplicateSemanticId,
} from './_shared/excalidraw-schemas.js';

export const obsidianAddElements = tool('obsidian_add_elements', {
  title: 'Add Excalidraw Elements',
  description:
    'Add semantic nodes, relations, or frames to an existing native Excalidraw drawing. Existing semantic IDs are idempotently skipped; duplicate IDs inside the input batch are rejected before mutation.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    elements: z
      .array(DrawingElementSchema)
      .min(1)
      .max(200)
      .describe('Elements to add as one batch.'),
  }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    requestedElementCount: z.number().describe('Number of requested semantic specifications.'),
    addedElementCount: z.number().describe('Number of semantic elements newly added.'),
    sceneElementCount: z.number().describe('Active native scene element count after the mutation.'),
    addedSemanticIds: z.array(z.string()).describe('Semantic IDs newly added.'),
    skippedSemanticIds: z.array(z.string()).describe('Existing semantic IDs skipped idempotently.'),
  }),
  auth: ['tool:obsidian_add_elements:write'],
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
      recovery: 'Create the drawing first or verify its exact path.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The file is not a parseable native Excalidraw drawing.',
      recovery: 'Open or repair it in Excalidraw, then retry.',
    },
    {
      reason: 'duplicate_semantic_id',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The input batch contains a repeated semantic ID.',
      recovery: 'Give every input element a unique semanticId.',
    },
    {
      reason: 'missing_reference',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A relation endpoint or frame member cannot be found in the existing scene or input batch.',
      recovery: 'Add the referenced element first or correct the semantic ID.',
    },
    {
      reason: 'relation_create_failed',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Excalidraw could not create a requested bound relation.',
      recovery: 'Verify relation endpoints and retry.',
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
      when: 'The Excalidraw Automation API failed during the mutation.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const duplicate = findDuplicateSemanticId(input.elements);
    if (duplicate) {
      throw ctx.fail('duplicate_semantic_id', `Duplicate semantic ID '${duplicate}'.`, {
        semanticId: duplicate,
      });
    }
    return await getObsidianService().addDrawingElements(ctx, input.path, input.elements);
  },

  format: (result) => [
    {
      type: 'text',
      text: [
        `**Updated Excalidraw drawing: ${result.path}**`,
        `- Excalidraw plugin: ${result.pluginVersion}`,
        `- added: ${result.addedElementCount}/${result.requestedElementCount}`,
        `- added semantic IDs: ${result.addedSemanticIds.join(', ') || '(none)'}`,
        `- skipped existing: ${result.skippedSemanticIds.join(', ') || '(none)'}`,
        `- active scene elements: ${result.sceneElementCount}`,
      ].join('\n'),
    },
  ],
});
