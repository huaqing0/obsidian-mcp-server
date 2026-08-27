/**
 * @fileoverview obsidian_link_element — attach a validated Obsidian or web link
 * to one MCP-managed Excalidraw element.
 * @module mcp-server/tools/definitions/obsidian-link-element.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema, SemanticIdSchema } from './_shared/excalidraw-schemas.js';

const WikiPathSchema = z
  .string()
  .min(1)
  .describe('Vault-relative target note path including its file extension.');

const LinkTargetSchema = z
  .discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('note').describe('Link to a whole Obsidian note.'),
        path: WikiPathSchema,
      })
      .describe('Whole-note link destination.'),
    z
      .object({
        kind: z.literal('heading').describe('Link to a heading in an Obsidian note.'),
        path: WikiPathSchema,
        heading: z.string().min(1).describe('Exact heading text returned by the document map.'),
      })
      .describe('Heading link destination.'),
    z
      .object({
        kind: z.literal('block').describe('Link to a block reference in an Obsidian note.'),
        path: WikiPathSchema,
        blockId: z
          .string()
          .min(1)
          .describe(
            'Exact block ID returned by the document map, with or without a leading caret.',
          ),
      })
      .describe('Block-reference link destination.'),
    z
      .object({
        kind: z.literal('frame').describe('Link to a specific frame in an Excalidraw drawing.'),
        path: DrawingPathSchema,
        frameSemanticId: SemanticIdSchema.describe('Semantic ID of the destination frame.'),
        clipped: z
          .boolean()
          .default(false)
          .describe('Use the clipped-frame reference variant for the destination.'),
      })
      .describe('Excalidraw frame link destination.'),
    z
      .object({
        kind: z.literal('url').describe('Link to an external HTTP or HTTPS URL.'),
        url: z.string().min(1).describe('Absolute HTTP or HTTPS URL.'),
      })
      .describe('External web link destination.'),
  ])
  .describe('Validated destination attached to the Excalidraw element.');

function isWikiSafe(value: string): boolean {
  return !value.includes(']') && !value.includes('|');
}

export const obsidianLinkElement = tool('obsidian_link_element', {
  title: 'Link Excalidraw Element',
  description:
    'Attach a validated note, heading, block, Excalidraw frame, or web URL to one MCP-managed Excalidraw element. Repeating the same link is a no-op and reports unchanged state.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    semanticId: SemanticIdSchema.describe('Semantic ID of the source drawing element.'),
    target: LinkTargetSchema,
  }),
  output: z.object({
    path: z.string().describe('Vault-relative source drawing path.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    semanticId: z.string().describe('Semantic ID of the linked source element.'),
    targetKind: z
      .enum(['note', 'heading', 'block', 'frame', 'url'])
      .describe('Resolved destination kind.'),
    previousLink: z.string().describe('Link value before the operation; empty when absent.'),
    currentLink: z.string().describe('Link value after the operation.'),
    changed: z.boolean().describe('True when this call changed the source element link.'),
    sceneElementCount: z
      .number()
      .describe('Active native scene element count after the operation.'),
  }),
  auth: ['tool:obsidian_link_element:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The source is outside write scope or the destination is outside read scope.',
      recovery: 'Use source and destination paths inside the configured vault scopes.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The source or destination drawing does not exist.',
      recovery: 'Verify the exact drawing path or create the drawing first.',
    },
    {
      reason: 'note_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The destination note does not exist.',
      recovery: 'Verify the exact note path before creating the element link.',
    },
    {
      reason: 'semantic_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The source element or destination frame semantic ID is absent.',
      recovery: 'Call obsidian_get_scene and retry with an existing semantic ID.',
    },
    {
      reason: 'target_section_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The requested heading or block is absent from the destination note.',
      recovery: 'Read the destination document map and use an exact heading or block ID.',
    },
    {
      reason: 'invalid_link_target',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The destination cannot be represented safely as an Excalidraw link.',
      recovery: 'Remove wiki-link delimiters or provide a valid HTTP or HTTPS URL.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The source or destination file is not a parseable Excalidraw drawing.',
      recovery: 'Open or repair the drawing in Excalidraw, then retry.',
    },
    {
      reason: 'excalidraw_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw plugin or drawing view is unavailable.',
      recovery: 'Open Obsidian, enable Excalidraw, and retry the link operation.',
    },
    {
      reason: 'excalidraw_runtime_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw Automation API failed while saving the link.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const service = getObsidianService();
    const target = input.target;
    let link: string;

    const assertWikiSafe = (value: string) => {
      if (!isWikiSafe(value)) {
        throw ctx.fail(
          'invalid_link_target',
          'The destination contains characters that would break an Obsidian wiki-link.',
          { value },
        );
      }
    };

    switch (target.kind) {
      case 'note':
        assertWikiSafe(target.path);
        await service.getNoteContent(ctx, { type: 'path', path: target.path });
        link = `[[${target.path}]]`;
        break;
      case 'heading': {
        assertWikiSafe(target.path);
        assertWikiSafe(target.heading);
        const map = await service.getDocumentMap(ctx, { type: 'path', path: target.path });
        if (!map.headings.includes(target.heading)) {
          throw ctx.fail(
            'target_section_missing',
            `Heading '${target.heading}' was not found in '${target.path}'.`,
            { path: target.path, heading: target.heading },
          );
        }
        link = `[[${target.path}#${target.heading}]]`;
        break;
      }
      case 'block': {
        assertWikiSafe(target.path);
        const blockId = target.blockId.replace(/^\^/, '');
        assertWikiSafe(blockId);
        const map = await service.getDocumentMap(ctx, { type: 'path', path: target.path });
        if (!map.blocks.some((candidate) => candidate.replace(/^\^/, '') === blockId)) {
          throw ctx.fail(
            'target_section_missing',
            `Block '${blockId}' was not found in '${target.path}'.`,
            { path: target.path, blockId },
          );
        }
        link = `[[${target.path}#^${blockId}]]`;
        break;
      }
      case 'frame': {
        assertWikiSafe(target.path);
        const scene = await service.getDrawingScene(ctx, target.path);
        const frame = scene.elements.find(
          (element) => element.semanticId === target.frameSemanticId && element.kind === 'frame',
        );
        if (!frame) {
          throw ctx.fail(
            'semantic_not_found',
            `Frame '${target.frameSemanticId}' was not found in '${target.path}'.`,
            { path: target.path, missingSemanticIds: [target.frameSemanticId] },
          );
        }
        const frameKind = target.clipped ? 'clippedframe' : 'frame';
        link = `[[${target.path}#^${frameKind}=${frame.id}]]`;
        break;
      }
      case 'url': {
        if (!URL.canParse(target.url)) {
          throw ctx.fail('invalid_link_target', 'The destination is not a valid absolute URL.', {
            url: target.url,
          });
        }
        const parsed = new URL(target.url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw ctx.fail('invalid_link_target', 'Only HTTP and HTTPS links are supported.', {
            protocol: parsed.protocol,
          });
        }
        link = target.url;
        break;
      }
    }

    const result = await service.linkDrawingElement(ctx, input.path, input.semanticId, link);
    return { ...result, targetKind: target.kind };
  },

  format: (result) => [
    {
      type: 'text',
      text: `**${result.changed ? 'Linked' : 'Link unchanged for'} ${result.semanticId} in ${result.path}**\n- Excalidraw plugin: ${result.pluginVersion}\n- target kind: ${result.targetKind}\n- previous link: ${result.previousLink || '(none)'}\n- current link: ${result.currentLink}\n- changed: ${result.changed}\n- active scene elements: ${result.sceneElementCount}`,
    },
  ],
});
