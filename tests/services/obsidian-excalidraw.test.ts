/** @fileoverview Service boundary tests for native Excalidraw operations. */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it, vi } from 'vitest';
import { buildExcalidrawExpression } from '@/services/obsidian/excalidraw-runtime.js';
import { type ObsidianCliRunner, ObsidianService } from '@/services/obsidian/obsidian-service.js';
import { makeTestConfig } from '../helpers.js';

const marker = '__OBSIDIAN_MCP_RESULT__';

function runnerFor(result: unknown): ObsidianCliRunner {
  return vi.fn(async () => ({ stdout: `=> ${marker}${JSON.stringify(result)}\n`, stderr: '' }));
}

describe('Excalidraw runtime expression safety', () => {
  it('serializes user content as data inside a fixed runtime expression', () => {
    const hostileText = `'); globalThis.obsidianMcpPwned = true; ('`;
    const expression = buildExcalidrawExpression('create', {
      path: 'Maps/Safe.excalidraw.md',
      elements: [{ kind: 'node', semanticId: 'safe', text: hostileText }],
    });
    const payloadLiteral = /const payload = JSON\.parse\((.+)\);/.exec(expression)?.[1];
    expect(payloadLiteral).toBeDefined();
    const decoded = JSON.parse(JSON.parse(payloadLiteral!)) as {
      elements: Array<{ text: string }>;
    };
    expect(decoded.elements[0]?.text).toBe(hostileText);
    expect(expression).toContain('const operation = "create"');
  });

  it('waits for the persisted scene and atomically updates a node plus a frame title', async () => {
    const persistedElement = {
      id: 'native-node',
      type: 'text',
      x: 0,
      y: 0,
      width: 120,
      height: 40,
      strokeColor: '#495057',
      backgroundColor: '#f1f3f5',
      strokeWidth: 2,
      roughness: 0,
      opacity: 100,
      fontSize: 20,
      text: 'Before',
      customData: {
        obsidianMcp: { semanticId: 'node', kind: 'node', role: 'neutral' },
      },
    };
    const persistedFrame = {
      id: 'native-frame',
      type: 'frame',
      name: 'Before frame',
      x: -40,
      y: -40,
      width: 500,
      height: 260,
      strokeColor: '#495057',
      backgroundColor: 'transparent',
      strokeWidth: 2,
      roughness: 0,
      opacity: 100,
      customData: {
        obsidianMcp: { semanticId: 'frame', kind: 'frame', role: 'neutral' },
      },
    };
    const persistedScene: { elements: Array<Record<string, unknown>> } = {
      elements: [structuredClone(persistedElement), structuredClone(persistedFrame)],
    };
    let viewElements: Array<Record<string, unknown>> = [];
    let opened = false;
    const editingElements = new Map<string, Record<string, unknown>>();
    const semaphores = { autosaving: true, saving: false };
    const leaf = {
      detach: vi.fn(),
      view: {
        _loaded: true,
        file: { path: 'Maps/Test.excalidraw.md' },
        forceSave: vi.fn(async () => {
          if (semaphores.autosaving || semaphores.saving) return;
          persistedScene.elements = viewElements.map((element) => structuredClone(element));
        }),
        getViewElements: () => viewElements,
        semaphores,
      },
    };
    const ea = {
      addAppendUpdateCustomData: (id: string, value: Record<string, unknown>) => {
        const element = editingElements.get(id)!;
        element.customData = {
          ...(element.customData as Record<string, unknown> | undefined),
          ...value,
        };
      },
      addElementsToView: vi.fn(async () => {
        const nextViewElements = [...editingElements.values()].map((element) =>
          structuredClone(element),
        );
        // The real plugin can resolve before its live scene reflects the
        // mutation. The runtime must wait instead of reporting a false failure.
        setTimeout(() => {
          viewElements = nextViewElements;
        }, 120);
        return true;
      }),
      copyViewElementsToEAforEditing: (elements: Array<Record<string, unknown>>) => {
        for (const element of elements)
          editingElements.set(String(element.id), structuredClone(element));
      },
      getElement: (id: string) => editingElements.get(id),
      getViewElements: () => viewElements,
      refreshTextElementSize: vi.fn((id: string) => {
        const element = editingElements.get(id);
        if (element && element.rawText === 'After node') element.text = 'After\nnode';
      }),
      reset: () => editingElements.clear(),
    };
    const plugin = {
      ea: {
        getAPI: () => ea,
        getSceneFromFile: async () => structuredClone(persistedScene),
      },
      isExcalidrawFile: () => true,
      manifest: { version: 'test' },
      openDrawing: () => {
        opened = true;
        setTimeout(() => {
          viewElements = persistedScene.elements.map((element) => structuredClone(element));
        }, 20);
        setTimeout(() => {
          semaphores.autosaving = false;
        }, 80);
      },
    };
    const app = {
      plugins: { getPlugin: () => plugin },
      vault: { getAbstractFileByPath: () => leaf.view.file },
      workspace: { getLeavesOfType: () => (opened ? [leaf] : []) },
    };
    const expression = buildExcalidrawExpression('update', {
      path: 'Maps/Test.excalidraw.md',
      patches: [
        { semanticId: 'node', x: 42, text: 'After node' },
        { semanticId: 'frame', text: 'After frame' },
      ],
    });

    const run = new Function('app', `return (${expression})`) as (
      appValue: typeof app,
    ) => Promise<Record<string, unknown>>;
    const result = await run(app);

    expect(result).toMatchObject({
      status: 'ok',
      updatedSemanticIds: ['node', 'frame'],
    });
    expect(persistedScene.elements[0]).toMatchObject({
      x: 42,
      text: 'After\nnode',
      rawText: 'After node',
    });
    expect(persistedScene.elements[1]).toMatchObject({ name: 'After frame' });
    expect(leaf.view.forceSave).toHaveBeenCalledWith(true);
    expect(leaf.detach).toHaveBeenCalledOnce();
  });

  it('copies persisted view elements into the editing buffer before incremental adds', () => {
    const expression = buildExcalidrawExpression('add', {
      path: 'Maps/Test.excalidraw.md',
      elements: [],
    });
    const addBranch = expression.slice(
      expression.indexOf("if (operation === 'add')"),
      expression.indexOf("if (operation === 'update')"),
    );

    expect(
      addBranch.indexOf('ea.copyViewElementsToEAforEditing(existingElements)'),
    ).toBeGreaterThan(addBranch.indexOf('const existingElements = ea.getViewElements()'));
    expect(addBranch.indexOf('const build = addSpecs')).toBeGreaterThan(
      addBranch.indexOf('ea.copyViewElementsToEAforEditing(existingElements)'),
    );
  });

  it('resizes a managed frame around its laid-out member nodes with uniform padding', async () => {
    const makeNode = (id: string, semanticId: string, x: number, y: number, width: number) => ({
      id,
      type: 'text',
      x,
      y,
      width,
      height: 50,
      frameId: 'native-frame',
      text: semanticId,
      customData: {
        obsidianMcp: { semanticId, kind: 'node', role: 'neutral' },
      },
    });
    const persistedScene: { elements: Array<Record<string, unknown>> } = {
      elements: [
        makeNode('node-a', 'a', 0, 0, 360),
        makeNode('node-b', 'b', 400, 0, 380),
        makeNode('node-c', 'c', 800, 0, 500),
        {
          id: 'relation-a-b',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 40,
          height: 0,
          customData: {
            obsidianMcp: {
              semanticId: 'a-b',
              kind: 'relation',
              role: 'neutral',
              startSemanticId: 'a',
              endSemanticId: 'b',
            },
          },
        },
        {
          id: 'relation-b-c',
          type: 'arrow',
          x: 0,
          y: 0,
          width: 40,
          height: 0,
          customData: {
            obsidianMcp: {
              semanticId: 'b-c',
              kind: 'relation',
              role: 'neutral',
              startSemanticId: 'b',
              endSemanticId: 'c',
            },
          },
        },
        {
          id: 'native-frame',
          type: 'frame',
          name: 'Flow',
          x: -20,
          y: -20,
          width: 250,
          height: 120,
          customData: {
            obsidianMcp: { semanticId: 'flow-frame', kind: 'frame', role: 'neutral' },
          },
        },
      ],
    };
    let viewElements: Array<Record<string, unknown>> = [];
    let opened = false;
    const editingElements = new Map<string, Record<string, unknown>>();
    const leaf = {
      detach: vi.fn(),
      view: {
        _loaded: true,
        file: { path: 'Maps/Layout.excalidraw.md' },
        forceSave: vi.fn(async () => {
          persistedScene.elements = viewElements.map((element) => structuredClone(element));
        }),
        getViewElements: () => viewElements,
        semaphores: { autosaving: false, saving: false },
      },
    };
    const ea = {
      addElementsToView: vi.fn(async () => {
        const updates = new Map(
          [...editingElements.values()].map((element) => [String(element.id), element]),
        );
        viewElements = viewElements.map((element) =>
          structuredClone(updates.get(String(element.id)) ?? element),
        );
        return true;
      }),
      copyViewElementsToEAforEditing: (elements: Array<Record<string, unknown>>) => {
        for (const element of elements)
          editingElements.set(String(element.id), structuredClone(element));
      },
      getElement: (id: string) => editingElements.get(id),
      getViewElements: () => viewElements,
      reset: () => editingElements.clear(),
    };
    const plugin = {
      ea: {
        getAPI: () => ea,
        getSceneFromFile: async () => structuredClone(persistedScene),
      },
      isExcalidrawFile: () => true,
      manifest: { version: 'test' },
      openDrawing: () => {
        opened = true;
        setTimeout(() => {
          viewElements = persistedScene.elements.map((element) => structuredClone(element));
        }, 20);
      },
    };
    const app = {
      plugins: { getPlugin: () => plugin },
      vault: { getAbstractFileByPath: () => leaf.view.file },
      workspace: { getLeavesOfType: () => (opened ? [leaf] : []) },
    };
    const expression = buildExcalidrawExpression('layout', {
      path: 'Maps/Layout.excalidraw.md',
      direction: 'left-to-right',
      horizontalGap: 100,
      verticalGap: 120,
      framePadding: 60,
    });

    const run = new Function('app', `return (${expression})`) as (
      appValue: typeof app,
    ) => Promise<Record<string, unknown>>;
    const result = await run(app);

    expect(result).toMatchObject({ status: 'ok', movedNodeCount: 3, resizedFrameCount: 1 });
    const frame = persistedScene.elements.find((element) => element.id === 'native-frame');
    const nodes = persistedScene.elements.filter((element) => element.frameId === 'native-frame');
    const nodeA = nodes[0]!;
    const nodeB = nodes[1]!;
    const nodeC = nodes[2]!;
    expect(Number(nodeB.x) - (Number(nodeA.x) + Number(nodeA.width))).toBe(100);
    expect(Number(nodeC.x) - (Number(nodeB.x) + Number(nodeB.width))).toBe(100);
    const minX = Math.min(...nodes.map((node) => Number(node.x)));
    const minY = Math.min(...nodes.map((node) => Number(node.y)));
    const maxX = Math.max(...nodes.map((node) => Number(node.x) + Number(node.width)));
    const maxY = Math.max(...nodes.map((node) => Number(node.y) + Number(node.height)));
    expect(frame).toMatchObject({
      x: minX - 60,
      y: minY - 60,
      width: maxX - minX + 120,
      height: maxY - minY + 120,
    });
  });

  it('dims unrelated live-view elements and restores them without changing the drawing file', async () => {
    const managed = (
      id: string,
      semanticId: string,
      x: number,
      text: string,
    ): Record<string, unknown> => ({
      id,
      type: 'rectangle',
      x,
      y: 0,
      width: 260,
      height: 120,
      opacity: 100,
      customData: {
        obsidianMcp: { semanticId, kind: 'node', role: 'neutral' },
      },
      text,
    });
    const persistedScene: { elements: Array<Record<string, unknown>> } = {
      elements: [
        managed('node-a', 'a', 0, 'A'),
        {
          id: 'label-a',
          type: 'text',
          containerId: 'node-a',
          x: 50,
          y: 40,
          width: 40,
          height: 30,
          opacity: 100,
          text: 'A',
        },
        managed('node-b', 'b', 420, 'B'),
        {
          id: 'label-b',
          type: 'text',
          containerId: 'node-b',
          x: 470,
          y: 40,
          width: 40,
          height: 30,
          opacity: 100,
          text: 'B',
        },
        {
          id: 'relation-a-b',
          type: 'arrow',
          x: 260,
          y: 60,
          width: 160,
          height: 0,
          opacity: 100,
          customData: {
            obsidianMcp: {
              semanticId: 'a-b',
              kind: 'relation',
              role: 'neutral',
              startSemanticId: 'a',
              endSemanticId: 'b',
            },
          },
        },
      ],
    };
    let viewElements: Array<Record<string, unknown>> = persistedScene.elements.map((element) => ({
      ...structuredClone(element),
      opacity: ['node-a', 'label-a'].includes(String(element.id)) ? 100 : 15,
    }));
    let opened = true;
    const zoomToElements = vi.fn();
    const updateScene = vi.fn((scene: { elements: Array<Record<string, unknown>> }) => {
      viewElements = scene.elements.map((element) => structuredClone(element));
    });
    const leaf = {
      detach: vi.fn(),
      view: {
        _loaded: true,
        file: { path: 'Maps/Focus.excalidraw.md' },
        getViewElements: () => viewElements,
        updateScene,
        zoomToElements,
      },
    };
    const plugin = {
      ea: {
        getAPI: () => ({ getViewElements: () => viewElements }),
        getSceneFromFile: async () => structuredClone(persistedScene),
      },
      isExcalidrawFile: () => true,
      manifest: { version: 'test' },
      openDrawing: () => {
        opened = true;
        setTimeout(() => {
          viewElements = persistedScene.elements.map((element) => structuredClone(element));
        }, 20);
      },
    };
    const setActiveLeaf = vi.fn();
    const app = {
      plugins: { getPlugin: () => plugin },
      vault: { getAbstractFileByPath: () => leaf.view.file },
      workspace: {
        getLeavesOfType: () => (opened ? [leaf] : []),
        setActiveLeaf,
      },
    };
    const execute = async (payload: Record<string, unknown>) => {
      const expression = buildExcalidrawExpression('focus', {
        path: 'Maps/Focus.excalidraw.md',
        semanticIds: [],
        mode: 'focus',
        margin: 0.08,
        selectElements: true,
        dimUnfocused: true,
        dimOpacity: 18,
        ...payload,
      });
      const run = new Function('app', `return (${expression})`) as (
        appValue: typeof app,
      ) => Promise<Record<string, unknown>>;
      return await run(app);
    };

    const focused = await execute({ semanticIds: ['a'] });

    expect(focused).toMatchObject({
      status: 'ok',
      mode: 'focus',
      focusedSemanticIds: ['a'],
      focusedElementCount: 2,
      sceneElementCount: 5,
      dimmingApplied: true,
      dimmedElementCount: 3,
      viewOnly: true,
    });
    expect(
      Object.fromEntries(viewElements.map((element) => [String(element.id), element.opacity])),
    ).toEqual({
      'node-a': 100,
      'label-a': 100,
      'node-b': 18,
      'label-b': 18,
      'relation-a-b': 18,
    });
    expect(persistedScene.elements.every((element) => element.opacity === 100)).toBe(true);
    expect(zoomToElements).toHaveBeenLastCalledWith(
      true,
      expect.arrayContaining([
        expect.objectContaining({ id: 'node-a' }),
        expect.objectContaining({ id: 'label-a' }),
      ]),
      0.08,
    );

    const restored = await execute({ mode: 'restore-overview', semanticIds: [] });

    expect(restored).toMatchObject({
      status: 'ok',
      mode: 'restore-overview',
      restoredElementCount: 3,
      dimmingApplied: false,
      viewOnly: true,
    });
    expect(viewElements.every((element) => element.opacity === 100)).toBe(true);
    expect(persistedScene.elements.every((element) => element.opacity === 100)).toBe(true);
    expect(zoomToElements).toHaveBeenLastCalledWith(false, expect.any(Array), 0.08);
    expect(setActiveLeaf).toHaveBeenCalled();
    expect(leaf.detach).not.toHaveBeenCalled();
  });
});

describe('ObsidianService Excalidraw path and error boundaries', () => {
  it('enforces the write policy before invoking the Obsidian CLI', async () => {
    const runner = runnerFor({ status: 'ok' });
    const service = new ObsidianService(
      makeTestConfig({ writePaths: ['allowed'] }),
      undefined,
      runner,
    );

    await expect(
      service.createDrawing(createMockContext(), 'denied/Test.excalidraw.md', [], {
        theme: 'light',
        backgroundColor: '#ffffff',
      }),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.Forbidden,
      data: { reason: 'path_forbidden', subreason: 'outside_write_paths' },
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it('rejects non-native drawing paths before invoking the CLI', async () => {
    const runner = runnerFor({ status: 'ok' });
    const service = new ObsidianService(makeTestConfig(), undefined, runner);

    await expect(service.getDrawingScene(createMockContext(), 'Map.md')).rejects.toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      data: { reason: 'invalid_drawing_path' },
    });
    expect(runner).not.toHaveBeenCalled();
  });

  it('maps native runtime statuses to stable MCP error reasons', async () => {
    const missing = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({ status: 'file_missing', path: 'Missing.excalidraw.md' }),
    );
    await expect(
      missing.getDrawingScene(createMockContext(), 'Missing.excalidraw.md'),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'drawing_missing' },
    });

    const duplicate = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({ status: 'duplicate_semantic_id', semanticId: 'same' }),
    );
    await expect(
      duplicate.addDrawingElements(createMockContext(), 'Map.excalidraw.md', []),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      data: { reason: 'duplicate_semantic_id', semanticId: 'same' },
    });

    const notPersisted = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({
        status: 'persistence_verification_failed',
        path: 'Map.excalidraw.md',
        actualElementCount: 4,
      }),
    );
    await expect(
      notPersisted.updateDrawingElements(createMockContext(), 'Map.excalidraw.md', [
        { semanticId: 'node', x: 42 },
      ]),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'excalidraw_runtime_failed', actualElementCount: 4 },
    });
  });

  it('rejects a folder creation result that failed its storage postcondition', async () => {
    const service = new ObsidianService(
      makeTestConfig(),
      undefined,
      runnerFor({
        status: 'folder_create_failed',
        path: 'Maps/New',
        createdFolderCount: 1,
      }),
    );

    await expect(service.createFolder(createMockContext(), 'Maps/New')).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      data: { reason: 'folder_create_failed', createdFolderCount: 1 },
    });
  });

  it('gates both source and output paths before preview export', async () => {
    const runner = runnerFor({ status: 'ok' });
    const service = new ObsidianService(
      makeTestConfig({ readPaths: ['maps'], writePaths: ['previews'] }),
      undefined,
      runner,
    );

    await expect(
      service.exportDrawing(createMockContext(), 'maps/Map.excalidraw.md', 'elsewhere/Map.png', {
        includeImage: false,
        maxInlineBytes: 2_000_000,
        overwrite: false,
        padding: 20,
        scale: 1,
        theme: 'light',
      }),
    ).rejects.toMatchObject({
      code: JsonRpcErrorCode.Forbidden,
      data: { reason: 'path_forbidden', subreason: 'outside_write_paths' },
    });
    expect(runner).not.toHaveBeenCalled();
  });
});
