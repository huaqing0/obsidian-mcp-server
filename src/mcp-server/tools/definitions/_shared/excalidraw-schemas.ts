/**
 * @fileoverview Shared schemas for semantic Excalidraw drawing operations.
 * @module mcp-server/tools/definitions/_shared/excalidraw-schemas
 */

import { z } from '@cyanheads/mcp-ts-core';

const ColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .describe('Six-digit hexadecimal color such as #1971c2.');

export const DrawingPathSchema = z
  .string()
  .min(1)
  .refine((path) => path.toLowerCase().endsWith('.excalidraw.md'), {
    message: "Drawing path must end with '.excalidraw.md'.",
  })
  .describe('Vault-relative native Excalidraw path ending in .excalidraw.md.');

export const DrawingPreviewPathSchema = z
  .string()
  .min(1)
  .refine((path) => path.toLowerCase().endsWith('.png'), {
    message: "Preview path must end with '.png'.",
  })
  .describe('Vault-relative PNG output path ending in .png.');

export const DrawingRoleSchema = z
  .enum([
    'old_model',
    'question',
    'contradiction',
    'correction',
    'new_model',
    'principle',
    'neutral',
  ])
  .describe(
    'Semantic role that selects the cognition-map palette: old model, question, contradiction, correction, new model, principle, or neutral.',
  );

export const DrawingElementStyleSchema = z
  .object({
    strokeColor: ColorSchema.optional().describe('Optional outline and text color override.'),
    backgroundColor: ColorSchema.optional().describe('Optional solid fill color override.'),
    fontSize: z
      .number()
      .min(8)
      .max(96)
      .optional()
      .describe('Optional text size in drawing pixels.'),
    opacity: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Optional element opacity from 0 through 100.'),
    roughness: z
      .number()
      .int()
      .min(0)
      .max(2)
      .optional()
      .describe('Optional Excalidraw roughness: 0 architectural, 1 artist, or 2 cartoonist.'),
    strokeWidth: z
      .number()
      .min(1)
      .max(8)
      .optional()
      .describe('Optional outline width in drawing pixels.'),
  })
  .optional()
  .describe('Optional visual overrides; omitted values come from the semantic role palette.');

export const SemanticIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)
  .describe('Stable semantic ID used for idempotent updates and relationships.');

const CoordinateSchema = z
  .number()
  .min(-100_000)
  .max(100_000)
  .describe('Canvas coordinate in drawing pixels.');

const DimensionSchema = z
  .number()
  .min(20)
  .max(5_000)
  .describe('Element dimension in drawing pixels.');

export const DrawingNodeSchema = z
  .object({
    kind: z.literal('node').describe('Create a text node, optionally enclosed by a shape.'),
    semanticId: SemanticIdSchema,
    text: z.string().min(1).max(4_000).describe('Visible node text.'),
    x: CoordinateSchema.default(0).describe('Left canvas coordinate in drawing pixels.'),
    y: CoordinateSchema.default(0).describe('Top canvas coordinate in drawing pixels.'),
    width: DimensionSchema.default(260).describe('Node width in drawing pixels.'),
    height: DimensionSchema.default(120).describe('Node height in drawing pixels.'),
    shape: z
      .enum(['rectangle', 'ellipse', 'diamond', 'text'])
      .default('rectangle')
      .describe('Bounding shape; text creates unboxed text.'),
    role: DrawingRoleSchema.default('neutral').describe('Semantic role and default palette color.'),
    style: DrawingElementStyleSchema,
  })
  .describe('Semantic cognition-map node with visible text and optional bounding shape.');

const BindingSideSchema = z
  .enum(['top', 'bottom', 'left', 'right', 'auto'])
  .describe('Element side used for arrow binding; auto lets Excalidraw choose.');

export const DrawingRelationSchema = z
  .object({
    kind: z.literal('relation').describe('Create a bound arrow between two semantic elements.'),
    semanticId: SemanticIdSchema,
    startSemanticId: SemanticIdSchema.describe('Semantic ID of the arrow source.'),
    endSemanticId: SemanticIdSchema.describe('Semantic ID of the arrow destination.'),
    startSide: BindingSideSchema.default('auto').describe('Binding side on the source element.'),
    endSide: BindingSideSchema.default('auto').describe('Binding side on the destination element.'),
    label: z.string().max(1_000).optional().describe('Optional text label attached to the arrow.'),
    role: DrawingRoleSchema.default('neutral').describe('Semantic role and default arrow color.'),
    style: DrawingElementStyleSchema,
  })
  .describe('Semantic directed relation bound to source and destination elements.');

export const DrawingFrameSchema = z
  .object({
    kind: z
      .literal('frame')
      .describe('Create an Excalidraw frame that can contain managed elements.'),
    semanticId: SemanticIdSchema,
    name: z.string().min(1).max(500).describe('Visible frame title.'),
    x: CoordinateSchema.default(0).describe('Left canvas coordinate in drawing pixels.'),
    y: CoordinateSchema.default(0).describe('Top canvas coordinate in drawing pixels.'),
    width: DimensionSchema.default(800).describe('Frame width in drawing pixels.'),
    height: DimensionSchema.default(600).describe('Frame height in drawing pixels.'),
    memberSemanticIds: z
      .array(SemanticIdSchema)
      .max(200)
      .default([])
      .describe('Semantic IDs to place inside this frame after all elements are created.'),
    role: DrawingRoleSchema.default('neutral').describe('Semantic role and default frame color.'),
    style: DrawingElementStyleSchema,
  })
  .describe('Semantic Excalidraw frame with an optional set of managed members.');

export const DrawingElementSchema = z
  .discriminatedUnion('kind', [DrawingNodeSchema, DrawingRelationSchema, DrawingFrameSchema])
  .describe('Semantic Excalidraw node, relation, or frame specification.');

export const DrawingElementPatchSchema = z
  .object({
    semanticId: SemanticIdSchema,
    text: z
      .string()
      .min(1)
      .max(4_000)
      .optional()
      .describe('Replacement node text, relation label, or frame title.'),
    x: CoordinateSchema.optional().describe('Replacement left coordinate.'),
    y: CoordinateSchema.optional().describe('Replacement top coordinate.'),
    width: DimensionSchema.optional().describe('Replacement element width.'),
    height: DimensionSchema.optional().describe('Replacement element height.'),
    role: DrawingRoleSchema.optional().describe('Replacement semantic role and palette color.'),
    style: DrawingElementStyleSchema,
  })
  .describe('Surgical update for one managed element identified by semantic ID.');

export const DrawingElementSummarySchema = z
  .object({
    id: z.string().describe('Native Excalidraw element ID.'),
    semanticId: SemanticIdSchema,
    kind: z.enum(['node', 'relation', 'frame']).describe('Managed semantic element kind.'),
    role: DrawingRoleSchema.describe('Managed semantic role.'),
    type: z.string().describe('Native Excalidraw element type.'),
    x: z.number().describe('Current left canvas coordinate.'),
    y: z.number().describe('Current top canvas coordinate.'),
    width: z.number().describe('Current element width.'),
    height: z.number().describe('Current element height.'),
    text: z.string().optional().describe('Visible text when present.'),
    link: z.string().optional().describe('Clickable Excalidraw link when present.'),
    startSemanticId: z.string().optional().describe('Source semantic ID for a relation.'),
    endSemanticId: z.string().optional().describe('Destination semantic ID for a relation.'),
  })
  .describe('Compact summary of one MCP-managed Excalidraw scene element.');

export const DrawingValidationIssueSchema = z
  .object({
    code: z.string().describe('Stable validation issue code.'),
    message: z.string().describe('Human-readable validation issue.'),
    semanticId: z.string().optional().describe('Affected semantic ID when known.'),
  })
  .describe('One parse, geometry, semantic ID, or relation validation issue.');

export function findDuplicateSemanticId(
  elements: ReadonlyArray<{ semanticId: string }>,
): string | undefined {
  const seen = new Set<string>();
  for (const element of elements) {
    if (seen.has(element.semanticId)) return element.semanticId;
    seen.add(element.semanticId);
  }
  return;
}
