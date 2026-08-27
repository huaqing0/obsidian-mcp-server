/**
 * @fileoverview obsidian_export_preview — render a native Excalidraw drawing to PNG.
 * @module mcp-server/tools/definitions/obsidian-export-preview.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema, DrawingPreviewPathSchema } from './_shared/excalidraw-schemas.js';

export const obsidianExportPreview = tool('obsidian_export_preview', {
  title: 'Export Excalidraw Preview',
  description:
    'Render a native Excalidraw drawing to a PNG in the vault through the plugin export API. Optionally emits a bounded inline image block for visual verification without duplicating base64 in structured output.',
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    outputPath: DrawingPreviewPathSchema,
    scale: z.number().min(0.25).max(4).default(1).describe('PNG render scale multiplier.'),
    padding: z.number().int().min(0).max(200).default(20).describe('PNG padding in pixels.'),
    theme: z
      .enum(['light', 'dark'])
      .default('light')
      .describe('Theme used for the rendered preview.'),
    overwrite: z.boolean().default(false).describe('Replace an existing PNG at outputPath.'),
    includeImage: z
      .boolean()
      .default(true)
      .describe('Emit the rendered PNG as an MCP image block when it is within maxInlineBytes.'),
    maxInlineBytes: z
      .number()
      .int()
      .min(10_000)
      .max(5_000_000)
      .default(2_000_000)
      .describe('Maximum PNG byte size allowed for inline image emission.'),
  }),
  output: z.object({
    path: z.string().describe('Source vault-relative drawing path.'),
    outputPath: z.string().describe('Vault-relative PNG output path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    mimeType: z.literal('image/png').describe('Rendered preview MIME type.'),
    previousSizeInBytes: z.number().describe('Previous PNG byte size, or zero for a new file.'),
    currentSizeInBytes: z.number().describe('Rendered PNG byte size.'),
    imageIncluded: z.boolean().describe('True when an inline MCP image block was emitted.'),
  }),
  auth: ['tool:obsidian_export_preview:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The source is unreadable or the PNG output is outside the write scope.',
      recovery: 'Use source and output paths inside the configured vault scopes.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'No drawing exists at the source path.',
      recovery: 'Verify the exact drawing path.',
    },
    {
      reason: 'output_exists',
      code: JsonRpcErrorCode.Conflict,
      when: 'The PNG output already exists and overwrite is false.',
      recovery: 'Choose a new outputPath or retry with overwrite true.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The source is not a parseable native Excalidraw drawing.',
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
      when: 'The Excalidraw export API failed.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const result = await getObsidianService().exportDrawing(ctx, input.path, input.outputPath, {
      scale: input.scale,
      padding: input.padding,
      theme: input.theme,
      overwrite: input.overwrite,
      includeImage: input.includeImage,
      maxInlineBytes: input.maxInlineBytes,
    });
    if (result.imageBase64) ctx.content.image(result.imageBase64, result.mimeType);
    const { imageBase64: _, ...output } = result;
    return output;
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Rendered Excalidraw preview: ${result.outputPath}**\n- source: ${result.path}\n- Excalidraw plugin: ${result.pluginVersion}\n- MIME type: ${result.mimeType}\n- size: ${result.previousSizeInBytes} → ${result.currentSizeInBytes} bytes\n- inline image: ${result.imageIncluded}`,
    },
  ],
});
