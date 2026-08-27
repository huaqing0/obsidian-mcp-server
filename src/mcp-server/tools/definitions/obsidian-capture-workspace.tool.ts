/**
 * @fileoverview obsidian_capture_workspace — capture the Obsidian window for visual verification.
 * @module mcp-server/tools/definitions/obsidian-capture-workspace.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';

export const obsidianCaptureWorkspace = tool('obsidian_capture_workspace', {
  title: 'Capture Obsidian Workspace',
  description:
    'Capture the entire current Obsidian window as an image for visual verification. Available only with full-vault access because the window may show content from any open note.',
  annotations: { readOnlyHint: true, idempotentHint: true },
  input: z.object({
    maxInlineBytes: z
      .number()
      .int()
      .min(100_000)
      .max(10_000_000)
      .default(5_000_000)
      .describe('Maximum PNG byte size allowed for inline MCP image emission.'),
  }),
  output: z.object({
    mimeType: z.literal('image/png').describe('Captured image MIME type.'),
    widthInPixels: z.number().int().positive().describe('Screenshot width in pixels.'),
    heightInPixels: z.number().int().positive().describe('Screenshot height in pixels.'),
    sizeInBytes: z.number().int().nonnegative().describe('Screenshot byte size.'),
    imageIncluded: z.boolean().describe('True when an inline MCP image block was emitted.'),
  }),
  auth: ['tool:obsidian_capture_workspace:read'],
  errors: [
    {
      reason: 'ui_capture_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'A read/write path scope or global read-only mode is active, so a whole-window capture could reveal out-of-scope note content.',
      recovery:
        'Use obsidian_inspect_workspace, or remove path scoping before requesting a full-window capture.',
    },
  ],

  async handler(input, ctx) {
    const result = await getObsidianService().captureWorkspace(ctx, {
      maxInlineBytes: input.maxInlineBytes,
    });
    if (result.imageBase64) ctx.content.image(result.imageBase64, result.mimeType);
    const { imageBase64: _, ...output } = result;
    return output;
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Captured Obsidian workspace**\n- MIME type: ${result.mimeType}\n- dimensions: ${result.widthInPixels} x ${result.heightInPixels} pixels\n- size: ${result.sizeInBytes} bytes\n- inline image: ${result.imageIncluded}`,
    },
  ],
});
