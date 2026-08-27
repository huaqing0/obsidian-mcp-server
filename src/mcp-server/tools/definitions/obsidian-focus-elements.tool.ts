/**
 * @fileoverview obsidian_focus_elements — open an Excalidraw drawing, zoom
 * the live view to selected MCP-managed elements, and optionally dim unrelated
 * elements without modifying the drawing file.
 * @module mcp-server/tools/definitions/obsidian-focus-elements.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';
import { DrawingPathSchema, SemanticIdSchema } from './_shared/excalidraw-schemas.js';

export const obsidianFocusElements = tool('obsidian_focus_elements', {
  title: 'Focus Excalidraw Elements',
  description:
    'Open a native Excalidraw drawing and focus a semantic path in the live Obsidian view. Focus mode can dim unrelated elements while preserving selected nodes, relations, labels, and frame context; restore-overview mode removes the temporary dimming and fits the whole drawing. These visual changes never modify the drawing file.',
  annotations: { readOnlyHint: true, idempotentHint: true },
  input: z.object({
    path: DrawingPathSchema,
    mode: z
      .enum(['focus', 'restore-overview'])
      .default('focus')
      .describe(
        'Use focus to zoom to semantic IDs, or restore-overview to remove temporary dimming and fit the whole drawing.',
      ),
    semanticIds: z
      .array(SemanticIdSchema)
      .max(200)
      .default([])
      .describe(
        'Managed semantic IDs to select and fit. Required in focus mode and ignored in restore-overview mode.',
      ),
    margin: z
      .number()
      .min(0)
      .max(0.5)
      .default(0.08)
      .describe('Whitespace around the focused elements as a fraction of the view size.'),
    selectElements: z
      .boolean()
      .default(true)
      .describe('Select focused elements after zooming so the active path remains visible.'),
    dimUnfocused: z
      .boolean()
      .default(true)
      .describe('Temporarily dim every unrelated live-view element while focus mode is active.'),
    dimOpacity: z
      .number()
      .int()
      .min(5)
      .max(80)
      .default(18)
      .describe('Opacity from 5 through 80 applied to unrelated live-view elements.'),
  }),
  output: z.object({
    path: z.string().describe('Vault-relative drawing path opened in Obsidian.'),
    pluginVersion: z.string().describe('Loaded Excalidraw plugin version.'),
    mode: z.enum(['focus', 'restore-overview']).describe('Visual focus operation performed.'),
    focusedSemanticIds: z.array(z.string()).describe('Semantic IDs focused in the live view.'),
    focusedElementCount: z
      .number()
      .describe('Native elements included in the focus, including bound labels.'),
    sceneElementCount: z.number().describe('Total active native elements in the live scene.'),
    dimmingApplied: z.boolean().describe('Whether unrelated elements are dimmed in the live view.'),
    dimmedElementCount: z.number().describe('Native elements dimmed in the resulting live view.'),
    dimOpacity: z.number().describe('Opacity used for unrelated live-view elements.'),
    restoredElementCount: z
      .number()
      .describe('Native elements restored to their original opacity by this operation.'),
    margin: z.number().describe('Applied focus margin as a fraction of the view size.'),
    selected: z.boolean().describe('Whether the focused elements were selected.'),
    viewOnly: z.literal(true).describe('Confirms that the drawing file was not modified.'),
  }),
  auth: ['tool:obsidian_focus_elements:read'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The drawing is outside the configured read scope.',
      recovery: 'Use a drawing path inside OBSIDIAN_READ_PATHS or OBSIDIAN_WRITE_PATHS.',
    },
    {
      reason: 'drawing_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'No drawing exists at the requested path.',
      recovery: 'Verify the exact drawing path before focusing elements.',
    },
    {
      reason: 'semantic_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'One or more requested semantic IDs are absent from the drawing.',
      recovery: 'Call obsidian_get_scene and retry with existing semantic IDs.',
    },
    {
      reason: 'focus_targets_required',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Focus mode was requested without any semantic IDs.',
      recovery: 'Provide at least one semantic ID or use restore-overview mode.',
    },
    {
      reason: 'invalid_drawing',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The file is not a parseable native Excalidraw drawing.',
      recovery: 'Open or repair the drawing in Excalidraw, then retry.',
    },
    {
      reason: 'excalidraw_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw plugin, drawing view, or focus API is unavailable.',
      recovery: 'Open Obsidian, enable Excalidraw, and retry the focus operation.',
    },
    {
      reason: 'excalidraw_runtime_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The Excalidraw Automation API failed while focusing elements.',
      recovery: 'Keep Obsidian open and retry after checking the error detail.',
    },
  ],

  async handler(input, ctx) {
    const semanticIds = [...new Set(input.semanticIds)];
    if (input.mode === 'focus' && semanticIds.length === 0) {
      throw ctx.fail('focus_targets_required', undefined, {
        ...ctx.recoveryFor('focus_targets_required'),
      });
    }
    return await getObsidianService().focusDrawingElements(ctx, input.path, semanticIds, {
      mode: input.mode,
      margin: input.margin,
      selectElements: input.selectElements,
      dimUnfocused: input.dimUnfocused,
      dimOpacity: input.dimOpacity,
    });
  },

  format: (result) => [
    {
      type: 'text',
      text: `**${result.mode === 'focus' ? `Focused ${result.focusedSemanticIds.length} semantic elements` : 'Restored the drawing overview'} in ${result.path}**\n- Excalidraw plugin: ${result.pluginVersion}\n- mode: ${result.mode}\n- semantic IDs: ${result.focusedSemanticIds.join(', ') || '(all elements)'}\n- native elements in focus: ${result.focusedElementCount}\n- active scene elements: ${result.sceneElementCount}\n- dimming applied: ${result.dimmingApplied}\n- dimmed elements: ${result.dimmedElementCount}\n- dim opacity: ${result.dimOpacity}\n- restored elements: ${result.restoredElementCount}\n- margin: ${result.margin}\n- selected: ${result.selected}\n- view only: ${result.viewOnly}`,
    },
  ],
});
