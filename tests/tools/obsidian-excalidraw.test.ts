/**
 * @fileoverview Handler and format tests for Excalidraw drawing tools.
 * @module tests/tools/obsidian-excalidraw.test
 */

import { createMockContext, getContentBlocks } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { obsidianAddElements } from '@/mcp-server/tools/definitions/obsidian-add-elements.tool.js';
import { obsidianCreateDrawing } from '@/mcp-server/tools/definitions/obsidian-create-drawing.tool.js';
import { obsidianDeleteElements } from '@/mcp-server/tools/definitions/obsidian-delete-elements.tool.js';
import { obsidianEmbedDrawing } from '@/mcp-server/tools/definitions/obsidian-embed-drawing.tool.js';
import { obsidianExportPreview } from '@/mcp-server/tools/definitions/obsidian-export-preview.tool.js';
import { obsidianFocusElements } from '@/mcp-server/tools/definitions/obsidian-focus-elements.tool.js';
import { obsidianGetScene } from '@/mcp-server/tools/definitions/obsidian-get-scene.tool.js';
import { obsidianLayoutDrawing } from '@/mcp-server/tools/definitions/obsidian-layout-drawing.tool.js';
import { obsidianLinkElement } from '@/mcp-server/tools/definitions/obsidian-link-element.tool.js';
import { obsidianUpdateElements } from '@/mcp-server/tools/definitions/obsidian-update-elements.tool.js';
import { obsidianValidateDrawing } from '@/mcp-server/tools/definitions/obsidian-validate-drawing.tool.js';
import {
  type ObsidianCliRunner,
  ObsidianService,
  setObsidianService,
} from '@/services/obsidian/obsidian-service.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';
let queue: unknown[];

beforeEach(() => {
  queue = [];
  const runner: ObsidianCliRunner = vi.fn(async () => {
    const result = queue.shift();
    return { stdout: `=> ${marker}${JSON.stringify(result)}\n`, stderr: '' };
  });
  setObsidianService(new ObsidianService(makeTestConfig(), undefined, runner));
});

afterEach(() => {
  setObsidianService(undefined);
});

const fiveNodesAndFourRelations = [
  {
    kind: 'node' as const,
    semanticId: 'question',
    text: '引力为什么能被忽略？',
    x: 0,
    y: 0,
    role: 'question' as const,
  },
  {
    kind: 'node' as const,
    semanticId: 'old-model',
    text: '引力存在就必须计算',
    x: 360,
    y: 0,
    role: 'old_model' as const,
  },
  {
    kind: 'node' as const,
    semanticId: 'contradiction',
    text: '分子尺度却几乎不受其主导',
    x: 720,
    y: 0,
    role: 'contradiction' as const,
  },
  {
    kind: 'node' as const,
    semanticId: 'correction',
    text: '比较当前尺度的主导作用',
    x: 1080,
    y: 0,
    role: 'correction' as const,
  },
  {
    kind: 'node' as const,
    semanticId: 'new-model',
    text: '存在不等于必须纳入模型',
    x: 1440,
    y: 0,
    role: 'new_model' as const,
  },
  ...[
    ['q-old', 'question', 'old-model'],
    ['old-conflict', 'old-model', 'contradiction'],
    ['conflict-fix', 'contradiction', 'correction'],
    ['fix-new', 'correction', 'new-model'],
  ].map(([semanticId, startSemanticId, endSemanticId]) => ({
    kind: 'relation' as const,
    semanticId: semanticId!,
    startSemanticId: startSemanticId!,
    endSemanticId: endSemanticId!,
  })),
];

describe('obsidian_create_drawing', () => {
  it('creates a native drawing as one batch and reports observable state', async () => {
    queue.push({
      status: 'ok',
      path: '00_资料/_附件/认知地图/Test.excalidraw.md',
      pluginVersion: '2.25.3',
      created: true,
      requestedElementCount: 9,
      sceneElementCount: 14,
      semanticIds: fiveNodesAndFourRelations.map((element) => element.semanticId),
    });

    const output = await obsidianCreateDrawing.handler(
      obsidianCreateDrawing.input.parse({
        path: '00_资料/_附件/认知地图/Test.excalidraw.md',
        elements: fiveNodesAndFourRelations,
      }),
      createMockContext({ errors: obsidianCreateDrawing.errors }),
    );

    expect(output).toMatchObject({
      created: true,
      requestedElementCount: 9,
      sceneElementCount: 14,
      pluginVersion: '2.25.3',
    });
    expect(obsidianCreateDrawing.format!(output)[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('9 requested elements'),
    });
  });

  it('rejects duplicate semantic IDs before any vault mutation', async () => {
    const duplicate = [fiveNodesAndFourRelations[0], fiveNodesAndFourRelations[0]];
    await expect(
      obsidianCreateDrawing.handler(
        obsidianCreateDrawing.input.parse({
          path: '00_资料/_附件/认知地图/Duplicate.excalidraw.md',
          elements: duplicate,
        }),
        createMockContext({ errors: obsidianCreateDrawing.errors }),
      ),
    ).rejects.toMatchObject({ data: { reason: 'duplicate_semantic_id' } });
    expect(queue).toHaveLength(0);
  });
});

describe('obsidian_get_scene', () => {
  it('returns semantic summaries instead of the full raw scene JSON', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      elementCount: 2,
      managedElementCount: 1,
      elements: [
        {
          id: 'element-1',
          semanticId: 'question',
          kind: 'node',
          type: 'rectangle',
          role: 'question',
          x: 0,
          y: 0,
          width: 260,
          height: 120,
          text: '为什么？',
          link: '[[Physics.md#Gravity]]',
        },
      ],
    });

    const output = await obsidianGetScene.handler(
      obsidianGetScene.input.parse({ path: 'Map.excalidraw.md' }),
      createMockContext({ errors: obsidianGetScene.errors }),
    );

    expect(output.elements).toHaveLength(1);
    expect(output.elements[0]).toMatchObject({
      semanticId: 'question',
      role: 'question',
      link: '[[Physics.md#Gravity]]',
    });
  });
});

describe('obsidian_add_elements', () => {
  it('reports added and idempotently skipped semantic IDs', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      requestedElementCount: 2,
      addedElementCount: 1,
      sceneElementCount: 4,
      addedSemanticIds: ['new-model'],
      skippedSemanticIds: ['question'],
    });

    const output = await obsidianAddElements.handler(
      obsidianAddElements.input.parse({
        path: 'Map.excalidraw.md',
        elements: [fiveNodesAndFourRelations[0], fiveNodesAndFourRelations[4]],
      }),
      createMockContext({ errors: obsidianAddElements.errors }),
    );

    expect(output).toMatchObject({ addedElementCount: 1, skippedSemanticIds: ['question'] });
  });
});

describe('obsidian_validate_drawing', () => {
  it('returns invalid as data, not as a thrown tool failure', async () => {
    queue.push({
      status: 'ok',
      path: 'Broken.excalidraw.md',
      pluginVersion: '2.25.3',
      valid: false,
      elementCount: 1,
      managedElementCount: 1,
      issues: [
        {
          code: 'dangling_relation',
          message: "Relation 'r1' points to a missing semantic node.",
          semanticId: 'r1',
        },
      ],
    });

    const output = await obsidianValidateDrawing.handler(
      obsidianValidateDrawing.input.parse({ path: 'Broken.excalidraw.md' }),
      createMockContext({ errors: obsidianValidateDrawing.errors }),
    );

    expect(output.valid).toBe(false);
    expect(output.issues[0]?.code).toBe('dangling_relation');
  });
});

describe('Excalidraw mutation and preview tools', () => {
  it('updates managed elements by semantic ID', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      updatedElementCount: 1,
      updatedSemanticIds: ['new-model'],
      sceneElementCount: 9,
    });

    const output = await obsidianUpdateElements.handler(
      obsidianUpdateElements.input.parse({
        path: 'Map.excalidraw.md',
        patches: [{ semanticId: 'new-model', text: '新的理解', x: 100 }],
      }),
      createMockContext({ errors: obsidianUpdateElements.errors }),
    );

    expect(output).toMatchObject({ updatedElementCount: 1, updatedSemanticIds: ['new-model'] });
  });

  it('deletes selected elements and reports cascaded relations', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      deletedElementCount: 3,
      deletedSemanticIds: ['old-model', 'old-conflict'],
      cascadedRelationCount: 1,
      sceneElementCount: 6,
    });

    const output = await obsidianDeleteElements.handler(
      obsidianDeleteElements.input.parse({
        path: 'Map.excalidraw.md',
        semanticIds: ['old-model'],
      }),
      createMockContext({ errors: obsidianDeleteElements.errors }),
    );

    expect(output).toMatchObject({ cascadedRelationCount: 1, sceneElementCount: 6 });
  });

  it('lays out managed nodes into relation layers', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      direction: 'left-to-right',
      movedNodeCount: 5,
      resizedFrameCount: 1,
      layerCount: 5,
      sceneElementCount: 9,
    });

    const output = await obsidianLayoutDrawing.handler(
      obsidianLayoutDrawing.input.parse({ path: 'Map.excalidraw.md' }),
      createMockContext({ errors: obsidianLayoutDrawing.errors }),
    );

    expect(output).toMatchObject({ movedNodeCount: 5, resizedFrameCount: 1, layerCount: 5 });
  });

  it('attaches an external link and reports the before/after state', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      semanticId: 'new-model',
      previousLink: '',
      currentLink: 'https://example.com/research',
      changed: true,
      sceneElementCount: 9,
    });

    const output = await obsidianLinkElement.handler(
      obsidianLinkElement.input.parse({
        path: 'Map.excalidraw.md',
        semanticId: 'new-model',
        target: { kind: 'url', url: 'https://example.com/research' },
      }),
      createMockContext({ errors: obsidianLinkElement.errors }),
    );

    expect(output).toMatchObject({
      targetKind: 'url',
      changed: true,
      previousLink: '',
      currentLink: 'https://example.com/research',
    });
  });

  it('opens and focuses a semantic path in the live drawing view', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      mode: 'focus',
      focusedSemanticIds: ['question', 'q-old', 'old-model'],
      focusedElementCount: 5,
      sceneElementCount: 9,
      dimmingApplied: true,
      dimmedElementCount: 4,
      dimOpacity: 18,
      restoredElementCount: 0,
      margin: 0.08,
      selected: true,
      viewOnly: true,
    });

    const output = await obsidianFocusElements.handler(
      obsidianFocusElements.input.parse({
        path: 'Map.excalidraw.md',
        semanticIds: ['question', 'q-old', 'old-model'],
      }),
      createMockContext({ errors: obsidianFocusElements.errors }),
    );

    expect(output).toMatchObject({
      mode: 'focus',
      focusedElementCount: 5,
      dimmingApplied: true,
      dimmedElementCount: 4,
      selected: true,
      margin: 0.08,
      viewOnly: true,
    });
  });

  it('rejects focus mode without targets before invoking the runtime', async () => {
    await expect(
      obsidianFocusElements.handler(
        obsidianFocusElements.input.parse({ path: 'Map.excalidraw.md' }),
        createMockContext({ errors: obsidianFocusElements.errors }),
      ),
    ).rejects.toMatchObject({ data: { reason: 'focus_targets_required' } });
    expect(queue).toHaveLength(0);
  });

  it('restores the overview without requiring semantic targets', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      pluginVersion: '2.25.3',
      mode: 'restore-overview',
      focusedSemanticIds: [],
      focusedElementCount: 9,
      sceneElementCount: 9,
      dimmingApplied: false,
      dimmedElementCount: 0,
      dimOpacity: 18,
      restoredElementCount: 4,
      margin: 0.08,
      selected: false,
      viewOnly: true,
    });

    const output = await obsidianFocusElements.handler(
      obsidianFocusElements.input.parse({
        path: 'Map.excalidraw.md',
        mode: 'restore-overview',
      }),
      createMockContext({ errors: obsidianFocusElements.errors }),
    );

    expect(output).toMatchObject({
      mode: 'restore-overview',
      focusedSemanticIds: [],
      restoredElementCount: 4,
      dimmingApplied: false,
      viewOnly: true,
    });
  });

  it('embeds only a requested frame using the plugin frame-reference syntax', async () => {
    const appendToNote = vi.fn(async () => undefined);
    setObsidianService({
      getDrawingScene: vi.fn(async () => ({
        path: 'Map.excalidraw.md',
        pluginVersion: '2.25.3',
        elementCount: 1,
        managedElementCount: 1,
        elements: [
          {
            id: 'native-frame-1',
            semanticId: 'overview',
            kind: 'frame' as const,
            type: 'frame',
            role: 'neutral' as const,
            x: 0,
            y: 0,
            width: 800,
            height: 600,
          },
        ],
      })),
      getNoteContent: vi.fn(async () => '# Note\n'),
      appendToNote,
      getSize: vi.fn(async () => 96),
    } as unknown as ObsidianService);

    const output = await obsidianEmbedDrawing.handler(
      obsidianEmbedDrawing.input.parse({
        notePath: 'Note.md',
        drawingPath: 'Map.excalidraw.md',
        frameSemanticId: 'overview',
      }),
      createMockContext({ errors: obsidianEmbedDrawing.errors }),
    );

    expect(output).toMatchObject({
      frameMode: 'clipped-frame',
      frameSemanticId: 'overview',
      frameNativeId: 'native-frame-1',
      embed: '![[Map.excalidraw.md#^clippedframe=native-frame-1|1000]]',
      embedded: true,
    });
    expect(appendToNote).toHaveBeenCalledWith(
      expect.anything(),
      { type: 'path', path: 'Note.md' },
      '\n![[Map.excalidraw.md#^clippedframe=native-frame-1|1000]]\n',
    );
  });

  it('emits a bounded PNG image block without returning base64 in structured output', async () => {
    queue.push({
      status: 'ok',
      path: 'Map.excalidraw.md',
      outputPath: 'Map.png',
      pluginVersion: '2.25.3',
      mimeType: 'image/png',
      previousSizeInBytes: 0,
      currentSizeInBytes: 5,
      imageIncluded: true,
      imageBase64: 'aGVsbG8=',
    });
    const ctx = createMockContext({ errors: obsidianExportPreview.errors });

    const output = await obsidianExportPreview.handler(
      obsidianExportPreview.input.parse({
        path: 'Map.excalidraw.md',
        outputPath: 'Map.png',
      }),
      ctx,
    );

    expect(output).not.toHaveProperty('imageBase64');
    expect(getContentBlocks(ctx)).toEqual([
      { type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' },
    ]);
  });
});
