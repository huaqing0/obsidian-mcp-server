/**
 * @fileoverview obsidian_embed_drawing — idempotently embed an Excalidraw drawing in a note.
 * @module mcp-server/tools/definitions/obsidian-embed-drawing.tool
 */

import { Buffer } from 'node:buffer';
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema, SemanticIdSchema } from './_shared/excalidraw-schemas.js';

export const obsidianEmbedDrawing = tool('obsidian_embed_drawing', {
  title: 'Embed Excalidraw Drawing',
  description:
    'Idempotently append an Obsidian wiki-embed for a validated native Excalidraw drawing to an existing Markdown note. The drawing file remains separate while the note displays it inline.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  input: z.object({
    notePath: z.string().min(1).describe('Existing vault-relative Markdown note path.'),
    drawingPath: DrawingPathSchema,
    width: z
      .number()
      .int()
      .min(200)
      .max(4_000)
      .default(1_000)
      .describe('Displayed embed width in Obsidian pixels.'),
    frameSemanticId: SemanticIdSchema.optional().describe(
      'Optional managed frame semantic ID; when present, embed only that frame.',
    ),
    clippedFrame: z
      .boolean()
      .default(true)
      .describe('Crop a frame embed to its frame boundary; ignored for whole-drawing embeds.'),
  }),
  output: z.object({
    notePath: z.string().describe('Vault-relative note path.'),
    drawingPath: z.string().describe('Vault-relative Excalidraw drawing path.'),
    embed: z.string().describe('Exact wiki-embed written or already present.'),
    frameMode: z
      .enum(['whole-drawing', 'frame', 'clipped-frame'])
      .describe('Whether the embed shows the whole drawing or a specific frame.'),
    frameSemanticId: z
      .string()
      .optional()
      .describe('Embedded frame semantic ID when a frame was requested.'),
    frameNativeId: z
      .string()
      .optional()
      .describe('Resolved native Excalidraw frame ID used in the embed reference.'),
    embedded: z
      .boolean()
      .describe('True when this call appended the embed; false when already present.'),
    previousSizeInBytes: z.number().describe('Note byte size before the operation.'),
    currentSizeInBytes: z.number().describe('Note byte size after the operation.'),
  }),
  auth: ['tool:obsidian_embed_drawing:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The note is outside the write scope or the drawing is outside the read scope.',
      recovery: 'Use paths inside the configured vault scopes.',
    },
    {
      reason: 'note_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The target Markdown note does not exist.',
      recovery: 'Create the note first or verify its exact path.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The Excalidraw drawing does not exist.',
      recovery: 'Create the drawing first or verify its exact path.',
    },
    {
      reason: 'semantic_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The requested frame semantic ID is absent from the drawing.',
      recovery: 'Call obsidian_get_scene and retry with an existing frame semantic ID.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The drawing file is not a parseable native Excalidraw file.',
      recovery: 'Open or repair it in Excalidraw, then retry.',
    },
    {
      reason: 'invalid_embed_path',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The drawing path contains wiki-link delimiters that cannot be embedded safely.',
      recovery: 'Rename the drawing to avoid closing brackets or pipe characters.',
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
      when: 'The Excalidraw Automation API failed while validating the drawing.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    if (input.drawingPath.includes(']') || input.drawingPath.includes('|')) {
      throw ctx.fail(
        'invalid_embed_path',
        'Drawing path contains characters that would break an Obsidian wiki-embed.',
        { path: input.drawingPath },
      );
    }

    const service = getObsidianService();
    const scene = await service.getDrawingScene(ctx, input.drawingPath);
    const frame = input.frameSemanticId
      ? scene.elements.find(
          (element) => element.semanticId === input.frameSemanticId && element.kind === 'frame',
        )
      : undefined;
    if (input.frameSemanticId && !frame) {
      throw ctx.fail(
        'semantic_not_found',
        `Frame '${input.frameSemanticId}' was not found in '${input.drawingPath}'.`,
        { path: input.drawingPath, missingSemanticIds: [input.frameSemanticId] },
      );
    }
    const target = { type: 'path' as const, path: input.notePath };
    const existing = await service.getNoteContent(ctx, target);
    const previousSizeInBytes = Buffer.byteLength(existing);
    const frameReference = frame
      ? `#^${input.clippedFrame ? 'clippedframe' : 'frame'}=${frame.id}`
      : '';
    const frameMode = frame
      ? input.clippedFrame
        ? ('clipped-frame' as const)
        : ('frame' as const)
      : ('whole-drawing' as const);
    const embed = `![[${input.drawingPath}${frameReference}|${input.width}]]`;
    const frameResult = frame
      ? { frameSemanticId: input.frameSemanticId, frameNativeId: frame.id }
      : {};
    if (existing.includes(embed)) {
      return {
        notePath: input.notePath,
        drawingPath: input.drawingPath,
        embed,
        frameMode,
        ...frameResult,
        embedded: false,
        previousSizeInBytes,
        currentSizeInBytes: previousSizeInBytes,
      };
    }

    const separator = existing.length === 0 || existing.endsWith('\n') ? '' : '\n';
    await service.appendToNote(ctx, target, `${separator}\n${embed}\n`);
    const currentSizeInBytes = await service.getSize(ctx, target);
    return {
      notePath: input.notePath,
      drawingPath: input.drawingPath,
      embed,
      frameMode,
      ...frameResult,
      embedded: true,
      previousSizeInBytes,
      currentSizeInBytes,
    };
  },

  format: (result) => [
    {
      type: 'text',
      text: `**${result.embedded ? 'Embedded' : 'Already embedded'} ${result.drawingPath} in ${result.notePath}**\n- ${result.embed}\n- frame mode: ${result.frameMode}\n- frame semantic ID: ${result.frameSemanticId ?? '(none)'}\n- frame native ID: ${result.frameNativeId ?? '(none)'}\n- note size: ${result.previousSizeInBytes} → ${result.currentSizeInBytes} bytes`,
    },
  ],
});
