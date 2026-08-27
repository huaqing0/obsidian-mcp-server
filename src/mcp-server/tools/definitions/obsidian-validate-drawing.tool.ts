/**
 * @fileoverview obsidian_validate_drawing — validate semantic Excalidraw scene integrity.
 * @module mcp-server/tools/definitions/obsidian-validate-drawing.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema, DrawingValidationIssueSchema } from './_shared/excalidraw-schemas.js';

export const obsidianValidateDrawing = tool('obsidian_validate_drawing', {
  title: 'Validate Excalidraw Drawing',
  description:
    'Validate a native Excalidraw file plus MCP semantic IDs, geometry, and relation references. Parse or integrity failures are returned as data so callers can inspect all issues.',
  annotations: { readOnlyHint: true, idempotentHint: true },
  input: z.object({ path: DrawingPathSchema }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    valid: z
      .boolean()
      .describe('True when the drawing parsed and no semantic integrity issues exist.'),
    elementCount: z.number().describe('Total active native scene element count.'),
    managedElementCount: z.number().describe('Number of MCP-managed semantic elements.'),
    issues: z.array(DrawingValidationIssueSchema).describe('All detected validation issues.'),
  }),
  auth: ['tool:obsidian_validate_drawing:read'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The drawing is outside the configured read scope.',
      recovery: 'Use a path inside OBSIDIAN_READ_PATHS or OBSIDIAN_WRITE_PATHS.',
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
      when: 'The Excalidraw Automation API failed before validation completed.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    return await getObsidianService().validateDrawing(ctx, input.path);
  },

  format: (result) => [
    {
      type: 'text',
      text: [
        `**Excalidraw validation: ${result.valid ? 'valid' : 'invalid'} — ${result.path}**`,
        `- plugin: ${result.pluginVersion}`,
        `- ${result.managedElementCount} managed / ${result.elementCount} active native elements`,
        `- issues: ${result.issues.length}`,
        ...result.issues.map(
          (issue) =>
            `  - [${issue.code}] ${issue.message} (semantic ID: ${issue.semanticId ?? '(none)'})`,
        ),
      ].join('\n'),
    },
  ],
});
