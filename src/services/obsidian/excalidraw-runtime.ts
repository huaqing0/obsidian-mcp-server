/**
 * @fileoverview Builds the fixed, data-only JavaScript expression executed in
 * Obsidian for Excalidraw Automation API operations. User input is serialized
 * as JSON data and is never interpolated as executable code.
 * @module services/obsidian/excalidraw-runtime
 */

export type ExcalidrawRuntimeOperation =
  | 'add'
  | 'create'
  | 'delete'
  | 'export'
  | 'focus'
  | 'get-scene'
  | 'layout'
  | 'link'
  | 'update'
  | 'validate';

const EXCALIDRAW_RUNTIME = String.raw`
(async () => {
  const operation = __OPERATION__;
  const payload = JSON.parse(__PAYLOAD__);
  const sleep = (durationInMs) => new Promise((resolve) => setTimeout(resolve, durationInMs));
  const plugin = app.plugins.getPlugin('obsidian-excalidraw-plugin');
  if (!plugin || !plugin.ea) {
    return {
      status: 'plugin_missing',
      message: 'The Obsidian Excalidraw plugin is not loaded.',
    };
  }
  const pluginVersion = plugin.manifest && plugin.manifest.version
    ? plugin.manifest.version
    : 'unknown';

  const rolePalette = {
    old_model: { strokeColor: '#c92a2a', backgroundColor: '#ffe3e3' },
    question: { strokeColor: '#e8590c', backgroundColor: '#fff4e6' },
    contradiction: { strokeColor: '#f08c00', backgroundColor: '#fff3bf' },
    correction: { strokeColor: '#1971c2', backgroundColor: '#d0ebff' },
    new_model: { strokeColor: '#2b8a3e', backgroundColor: '#d3f9d8' },
    principle: { strokeColor: '#6741d9', backgroundColor: '#e5dbff' },
    neutral: { strokeColor: '#495057', backgroundColor: '#f1f3f5' },
  };

  const getManagedData = (element) => element && element.customData
    ? element.customData.obsidianMcp
    : undefined;
  const activeElements = (elements) => (elements || []).filter((element) => !element.isDeleted);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const styleFor = (spec, relation) => {
    const role = spec.role || 'neutral';
    const defaults = rolePalette[role] || rolePalette.neutral;
    const override = spec.style || {};
    return {
      strokeColor: override.strokeColor || defaults.strokeColor,
      backgroundColor: relation ? 'transparent' : (override.backgroundColor || defaults.backgroundColor),
      fontSize: override.fontSize || 20,
      opacity: override.opacity === undefined ? 100 : override.opacity,
      roughness: override.roughness === undefined ? 0 : override.roughness,
      strokeWidth: override.strokeWidth || 2,
    };
  };
  const applyCreationStyle = (ea, spec, relation) => {
    const style = styleFor(spec, relation);
    ea.style.strokeColor = style.strokeColor;
    ea.style.backgroundColor = style.backgroundColor;
    ea.style.fillStyle = 'solid';
    ea.style.strokeWidth = style.strokeWidth;
    ea.style.strokeStyle = 'solid';
    ea.style.roughness = style.roughness;
    ea.style.opacity = style.opacity;
    ea.style.fontFamily = 2;
    ea.style.fontSize = style.fontSize;
    ea.style.textAlign = 'center';
    ea.style.verticalAlign = 'middle';
    ea.style.startArrowHead = null;
    ea.style.endArrowHead = 'arrow';
  };
  const setCustomData = (ea, elementId, data) => {
    ea.addAppendUpdateCustomData(elementId, { obsidianMcp: data });
  };
  const buildSemanticMap = (elements) => {
    const map = new Map();
    for (const element of activeElements(elements)) {
      const data = getManagedData(element);
      if (data && typeof data.semanticId === 'string' && !map.has(data.semanticId)) {
        map.set(data.semanticId, element);
      }
    }
    return map;
  };
  const findLabel = (elements, containerId) => activeElements(elements).find(
    (element) => element.type === 'text' && element.containerId === containerId,
  );
  const sourceText = (element) => {
    if (!element) return undefined;
    if (typeof element.rawText === 'string') return element.rawText;
    if (typeof element.originalText === 'string') return element.originalText;
    return typeof element.text === 'string' ? element.text : undefined;
  };
  const summarize = (elements) => {
    const active = activeElements(elements);
    return active.flatMap((element) => {
      const data = getManagedData(element);
      if (!data || typeof data.semanticId !== 'string') return [];
      const label = element.type === 'text' ? element : findLabel(active, element.id);
      const visibleText = data.kind === 'frame' && typeof element.name === 'string'
        ? element.name
        : sourceText(label);
      return [{
        id: element.id,
        semanticId: data.semanticId,
        kind: data.kind || 'node',
        role: data.role || 'neutral',
        type: element.type,
        x: element.x,
        y: element.y,
        width: element.width,
        height: element.height,
        ...(visibleText !== undefined ? { text: visibleText } : {}),
        ...(typeof element.link === 'string' && element.link.length > 0
          ? { link: element.link }
          : {}),
        ...(data.startSemanticId ? { startSemanticId: data.startSemanticId } : {}),
        ...(data.endSemanticId ? { endSemanticId: data.endSemanticId } : {}),
      }];
    });
  };
  const validateElements = (elements) => {
    const active = activeElements(elements);
    const issues = [];
    const seen = new Map();
    const managed = [];
    for (const element of active) {
      const data = getManagedData(element);
      if (!data || typeof data.semanticId !== 'string') continue;
      managed.push(element);
      if (seen.has(data.semanticId)) {
        issues.push({
          code: 'duplicate_semantic_id',
          message: "Semantic ID '" + data.semanticId + "' is used by multiple elements.",
          semanticId: data.semanticId,
        });
      } else {
        seen.set(data.semanticId, element);
      }
      if (![element.x, element.y, element.width, element.height].every(Number.isFinite)) {
        issues.push({
          code: 'invalid_geometry',
          message: "Element '" + data.semanticId + "' contains non-finite geometry.",
          semanticId: data.semanticId,
        });
      }
    }
    for (const element of managed) {
      const data = getManagedData(element);
      if (!data || data.kind !== 'relation') continue;
      if (!seen.has(data.startSemanticId) || !seen.has(data.endSemanticId)) {
        issues.push({
          code: 'dangling_relation',
          message: "Relation '" + data.semanticId + "' points to a missing semantic node.",
          semanticId: data.semanticId,
        });
      }
    }
    return { issues, managedElementCount: managed.length };
  };
  const loadDrawing = async (path) => {
    const file = app.vault.getAbstractFileByPath(path);
    if (!file || Array.isArray(file.children)) {
      return { error: { status: 'file_missing', path } };
    }
    if (!plugin.isExcalidrawFile(file)) {
      return { error: { status: 'not_drawing', path } };
    }
    const scene = await plugin.ea.getSceneFromFile(file);
    if (!scene || !Array.isArray(scene.elements)) {
      return { error: { status: 'invalid_drawing', path } };
    }
    return { file, scene };
  };
  const openDrawingView = async (file) => {
    let leaf = app.workspace.getLeavesOfType('excalidraw').find(
      (candidate) => candidate.view && candidate.view.file && candidate.view.file.path === file.path,
    );
    let openedTemporaryLeaf = false;
    if (!leaf) {
      await plugin.openDrawing(file, 'new-tab', false);
      openedTemporaryLeaf = true;
      for (let attempt = 0; attempt < 100; attempt += 1) {
        await sleep(40);
        leaf = app.workspace.getLeavesOfType('excalidraw').find(
          (candidate) => candidate.view && candidate.view.file && candidate.view.file.path === file.path,
        );
        if (leaf && leaf.view && leaf.view._loaded) break;
      }
    }
    if (!leaf || !leaf.view || !leaf.view._loaded) {
      return { error: { status: 'view_unavailable', path: file.path } };
    }
    return { leaf, view: leaf.view, openedTemporaryLeaf };
  };
  const closeMaybeTemporary = (viewState) => {
    if (viewState.openedTemporaryLeaf && viewState.leaf && viewState.leaf.detach) {
      viewState.leaf.detach();
      viewState.openedTemporaryLeaf = false;
    }
  };
  const waitForViewScene = async (viewState, sourceElements) => {
    const expectedIds = new Set(activeElements(sourceElements).map((element) => element.id));
    let consecutiveReadySamples = 0;
    let actualElementCount = 0;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const viewElements = viewState.view && viewState.view._loaded
        ? activeElements(viewState.view.getViewElements())
        : [];
      actualElementCount = viewElements.length;
      const actualIds = new Set(viewElements.map((element) => element.id));
      const containsPersistedScene = [...expectedIds].every((elementId) => actualIds.has(elementId));
      if (viewState.view && viewState.view._loaded && containsPersistedScene) {
        consecutiveReadySamples += 1;
        if (consecutiveReadySamples >= 2) return { elements: viewElements };
      } else {
        consecutiveReadySamples = 0;
      }
      await sleep(40);
    }
    return {
      error: {
        status: 'view_scene_not_ready',
        path: viewState.view && viewState.view.file ? viewState.view.file.path : undefined,
        expectedElementCount: expectedIds.size,
        actualElementCount,
      },
    };
  };
  const saveAndVerify = async (viewState, file, verify) => {
    // Excalidraw's addElementsToView() can resolve before getViewElements()
    // exposes the new scene. Treat the live view as an eventual signal, never
    // as the persisted source of truth; the independent file read below is the
    // only success condition.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const liveElements = activeElements(viewState.view.getViewElements());
      if (verify(liveElements)) break;
      await sleep(40);
    }
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const semaphores = viewState.view.semaphores || {};
      if (!semaphores.autosaving && !semaphores.saving) break;
      await sleep(40);
    }
    const maybePromise = viewState.view.forceSave ? viewState.view.forceSave(true) : undefined;
    if (maybePromise && typeof maybePromise.then === 'function') await maybePromise;
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const semaphores = viewState.view.semaphores || {};
      if (!semaphores.autosaving && !semaphores.saving) break;
      await sleep(40);
    }
    closeMaybeTemporary(viewState);
    let lastElements = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      await sleep(40);
      const scene = await plugin.ea.getSceneFromFile(file);
      if (scene && Array.isArray(scene.elements)) {
        lastElements = activeElements(scene.elements);
        if (verify(lastElements)) {
          return { elements: lastElements };
        }
      }
    }
    return {
      error: {
        status: 'persistence_verification_failed',
        path: file.path,
        actualElementCount: lastElements.length,
      },
    };
  };
  const numberMatches = (actual, expected) => Math.abs(actual - expected) < 0.01;
  const matchesPatch = (elements, patch) => {
    const semanticMap = buildSemanticMap(elements);
    const target = semanticMap.get(patch.semanticId);
    if (!target) return false;
    const data = getManagedData(target) || {};
    const label = target.type === 'text' ? target : findLabel(elements, target.id);
    const visibleText = data.kind === 'frame' ? target.name : sourceText(label);
    if (patch.x !== undefined && !numberMatches(target.x, patch.x)) return false;
    if (patch.y !== undefined && !numberMatches(target.y, patch.y)) return false;
    if (patch.width !== undefined && !numberMatches(target.width, patch.width)) return false;
    if (patch.height !== undefined && !numberMatches(target.height, patch.height)) return false;
    if (patch.role !== undefined && data.role !== patch.role) return false;
    if (patch.text !== undefined && visibleText !== patch.text) return false;
    if (patch.style) {
      const expectedStyle = styleFor(
        { role: patch.role || data.role || 'neutral', style: patch.style },
        data.kind === 'relation',
      );
      if (patch.style.strokeColor !== undefined && target.strokeColor !== expectedStyle.strokeColor) return false;
      if (patch.style.backgroundColor !== undefined && target.backgroundColor !== expectedStyle.backgroundColor) return false;
      if (patch.style.opacity !== undefined && target.opacity !== expectedStyle.opacity) return false;
      if (patch.style.roughness !== undefined && target.roughness !== expectedStyle.roughness) return false;
      if (patch.style.strokeWidth !== undefined && target.strokeWidth !== expectedStyle.strokeWidth) return false;
      if (patch.style.fontSize !== undefined && (!label || label.fontSize !== expectedStyle.fontSize)) return false;
    }
    return true;
  };
  const preflightSpecs = (specs, existingMap) => {
    const incoming = new Set();
    for (const spec of specs) {
      if (incoming.has(spec.semanticId)) {
        return { status: 'duplicate_semantic_id', semanticId: spec.semanticId };
      }
      incoming.add(spec.semanticId);
    }
    const available = new Set([...existingMap.keys(), ...incoming]);
    for (const spec of specs) {
      if (spec.kind === 'relation') {
        const missing = [spec.startSemanticId, spec.endSemanticId].filter(
          (semanticId) => !available.has(semanticId),
        );
        if (missing.length > 0) {
          return { status: 'missing_reference', semanticId: spec.semanticId, missing };
        }
      }
      if (spec.kind === 'frame') {
        const missing = (spec.memberSemanticIds || []).filter(
          (semanticId) => !available.has(semanticId),
        );
        if (missing.length > 0) {
          return { status: 'missing_reference', semanticId: spec.semanticId, missing };
        }
      }
    }
    return null;
  };
  const addSpecs = (ea, specs, existingElements) => {
    const existingMap = buildSemanticMap(existingElements);
    const preflight = preflightSpecs(specs, existingMap);
    if (preflight) return { error: preflight };
    const semanticToElementId = new Map(
      [...existingMap.entries()].map(([semanticId, element]) => [semanticId, element.id]),
    );
    const addedSemanticIds = [];
    const skippedSemanticIds = [];
    const pendingFrames = [];

    for (const spec of specs.filter((candidate) => candidate.kind === 'node')) {
      if (existingMap.has(spec.semanticId)) {
        skippedSemanticIds.push(spec.semanticId);
        continue;
      }
      applyCreationStyle(ea, spec, false);
      const box = spec.shape === 'text'
        ? undefined
        : (spec.shape === 'rectangle' ? 'box' : spec.shape);
      const boxPadding = 18;
      const elementId = ea.addText(
        spec.x + (box ? boxPadding : 0),
        spec.y + (box ? boxPadding : 0),
        spec.text,
        {
          width: Math.max(20, spec.width - (box ? boxPadding * 2 : 0)),
          height: Math.max(20, spec.height - (box ? boxPadding * 2 : 0)),
          textAlign: 'center',
          textVerticalAlign: 'middle',
          ...(box ? { box, boxPadding } : {}),
        },
      );
      setCustomData(ea, elementId, {
        semanticId: spec.semanticId,
        kind: 'node',
        role: spec.role || 'neutral',
      });
      semanticToElementId.set(spec.semanticId, elementId);
      addedSemanticIds.push(spec.semanticId);
    }

    for (const spec of specs.filter((candidate) => candidate.kind === 'frame')) {
      if (existingMap.has(spec.semanticId)) {
        skippedSemanticIds.push(spec.semanticId);
        continue;
      }
      applyCreationStyle(ea, spec, false);
      const elementId = ea.addFrame(spec.x, spec.y, spec.width, spec.height, spec.name);
      const frameElement = ea.getElement(elementId);
      const frameStyle = styleFor(spec, false);
      frameElement.strokeColor = frameStyle.strokeColor;
      frameElement.backgroundColor = 'transparent';
      frameElement.opacity = frameStyle.opacity;
      setCustomData(ea, elementId, {
        semanticId: spec.semanticId,
        kind: 'frame',
        role: spec.role || 'neutral',
      });
      semanticToElementId.set(spec.semanticId, elementId);
      pendingFrames.push({ spec, elementId });
      addedSemanticIds.push(spec.semanticId);
    }

    for (const spec of specs.filter((candidate) => candidate.kind === 'relation')) {
      if (existingMap.has(spec.semanticId)) {
        skippedSemanticIds.push(spec.semanticId);
        continue;
      }
      const startId = semanticToElementId.get(spec.startSemanticId);
      const endId = semanticToElementId.get(spec.endSemanticId);
      if (!startId || !endId) {
        return {
          error: {
            status: 'missing_reference',
            semanticId: spec.semanticId,
            missing: [spec.startSemanticId, spec.endSemanticId].filter(
              (semanticId) => !semanticToElementId.has(semanticId),
            ),
          },
        };
      }
      applyCreationStyle(ea, spec, true);
      const elementId = ea.connectObjects(
        startId,
        spec.startSide === 'auto' ? null : spec.startSide,
        endId,
        spec.endSide === 'auto' ? null : spec.endSide,
        { endArrowHead: 'arrow', padding: 12 },
      );
      if (!elementId) {
        return { error: { status: 'relation_create_failed', semanticId: spec.semanticId } };
      }
      setCustomData(ea, elementId, {
        semanticId: spec.semanticId,
        kind: 'relation',
        role: spec.role || 'neutral',
        startSemanticId: spec.startSemanticId,
        endSemanticId: spec.endSemanticId,
      });
      if (spec.label) ea.addLabelToLine(elementId, spec.label);
      semanticToElementId.set(spec.semanticId, elementId);
      addedSemanticIds.push(spec.semanticId);
    }

    for (const pending of pendingFrames) {
      const memberIds = (pending.spec.memberSemanticIds || [])
        .map((semanticId) => semanticToElementId.get(semanticId))
        .filter(Boolean);
      ea.addElementsToFrame(pending.elementId, memberIds);
    }

    return { addedSemanticIds, skippedSemanticIds };
  };

  try {
    if (operation === 'create') {
      const existing = app.vault.getAbstractFileByPath(payload.path);
      if (existing) return { status: 'file_exists', path: payload.path };
      const ea = plugin.ea;
      ea.reset();
      const build = addSpecs(ea, payload.elements, []);
      if (build.error) return build.error;
      ea.canvas.theme = payload.theme || 'light';
      ea.canvas.viewBackgroundColor = payload.backgroundColor || '#ffffff';
      const slashIndex = payload.path.lastIndexOf('/');
      const foldername = slashIndex >= 0 ? payload.path.slice(0, slashIndex) : '';
      const basename = slashIndex >= 0 ? payload.path.slice(slashIndex + 1) : payload.path;
      const filename = basename.replace(/\.excalidraw\.md$/i, '');
      const createdPath = await ea.create({
        filename,
        foldername,
        onNewPane: false,
        silent: true,
        frontmatterKeys: {
          'excalidraw-plugin': 'parsed',
          'obsidian-mcp-managed': true,
          'obsidian-mcp-schema': 1,
        },
      });
      return {
        status: 'ok',
        path: createdPath,
        pluginVersion,
        created: true,
        requestedElementCount: payload.elements.length,
        sceneElementCount: ea.getElements().length,
        semanticIds: payload.elements.map((element) => element.semanticId),
      };
    }

    if (operation === 'validate') {
      try {
        const loaded = await loadDrawing(payload.path);
        if (loaded.error) {
          return {
            status: 'ok',
            path: payload.path,
            pluginVersion,
            valid: false,
            elementCount: 0,
            managedElementCount: 0,
            issues: [{ code: loaded.error.status, message: 'Drawing could not be loaded.' }],
          };
        }
        const elements = activeElements(loaded.scene.elements);
        const validation = validateElements(elements);
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          valid: validation.issues.length === 0,
          elementCount: elements.length,
          managedElementCount: validation.managedElementCount,
          issues: validation.issues,
        };
      } catch (error) {
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          valid: false,
          elementCount: 0,
          managedElementCount: 0,
          issues: [{
            code: 'parse_error',
            message: error instanceof Error ? error.message : String(error),
          }],
        };
      }
    }

    const loaded = await loadDrawing(payload.path);
    if (loaded.error) return loaded.error;

    if (operation === 'get-scene') {
      const elements = activeElements(loaded.scene.elements);
      const summaries = summarize(elements);
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        elementCount: elements.length,
        managedElementCount: summaries.length,
        elements: summaries,
      };
    }

    const viewState = await openDrawingView(loaded.file);
    if (viewState.error) return viewState.error;
    const readyView = await waitForViewScene(viewState, loaded.scene.elements);
    if (readyView.error) {
      closeMaybeTemporary(viewState);
      return readyView.error;
    }
    const ea = plugin.ea.getAPI(viewState.view);

    if (operation === 'focus') {
      const existingElements = activeElements(ea.getViewElements());
      const semanticMap = buildSemanticMap(existingElements);
      const mode = payload.mode || 'focus';
      const requestedSemanticIds = payload.semanticIds || [];
      const missing = mode === 'focus'
        ? requestedSemanticIds.filter((semanticId) => !semanticMap.has(semanticId))
        : [];
      if (missing.length > 0) {
        closeMaybeTemporary(viewState);
        return { status: 'semantic_not_found', missingSemanticIds: missing };
      }
      const updateViewScene = viewState.view.updateScene
        ? (scene) => viewState.view.updateScene(scene)
        : viewState.view.excalidrawAPI && viewState.view.excalidrawAPI.updateScene
          ? (scene) => viewState.view.excalidrawAPI.updateScene(scene)
          : undefined;
      if (!viewState.view.zoomToElements || !updateViewScene) {
        closeMaybeTemporary(viewState);
        return { status: 'focus_unavailable', path: payload.path };
      }
      const persistedOpacities = new Map(
        activeElements(loaded.scene.elements).map((element) => [
          element.id,
          Number.isFinite(element.opacity) ? element.opacity : 100,
        ]),
      );
      const originalOpacities = new Map();
      for (const element of existingElements) {
        originalOpacities.set(
          element.id,
          persistedOpacities.has(element.id)
            ? persistedOpacities.get(element.id)
            : Number.isFinite(element.opacity)
              ? element.opacity
              : 100,
        );
      }
      const baselineElements = existingElements.map((element) => {
        const copy = clone(element);
        copy.opacity = originalOpacities.get(element.id);
        return copy;
      });
      const verifyViewOpacities = async (expectedElements) => {
        const expected = new Map(expectedElements.map((element) => [element.id, element.opacity]));
        let actualElementCount = 0;
        for (let attempt = 0; attempt < 50; attempt += 1) {
          const live = activeElements(viewState.view.getViewElements());
          actualElementCount = live.length;
          const matches = live.length === expectedElements.length && live.every(
            (element) => expected.has(element.id) && numberMatches(element.opacity, expected.get(element.id)),
          );
          if (matches) return { elements: live };
          await sleep(20);
        }
        return {
          error: {
            status: 'view_mutation_verification_failed',
            path: payload.path,
            actualElementCount,
          },
        };
      };
      if (app.workspace.setActiveLeaf) {
        app.workspace.setActiveLeaf(viewState.leaf, { focus: true });
      }
      if (mode === 'restore-overview') {
        const restoredElementCount = existingElements.filter(
          (element) => !numberMatches(element.opacity, originalOpacities.get(element.id)),
        ).length;
        await Promise.resolve(updateViewScene({
          elements: baselineElements,
          captureUpdate: 'NEVER',
        }));
        const verified = await verifyViewOpacities(baselineElements);
        if (verified.error) {
          closeMaybeTemporary(viewState);
          return verified.error;
        }
        if (baselineElements.length > 0) {
          viewState.view.zoomToElements(false, baselineElements, payload.margin);
        }
        viewState.openedTemporaryLeaf = false;
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          mode,
          focusedElementCount: baselineElements.length,
          focusedSemanticIds: [],
          sceneElementCount: baselineElements.length,
          dimmingApplied: false,
          dimmedElementCount: 0,
          dimOpacity: payload.dimOpacity,
          restoredElementCount,
          margin: payload.margin,
          selected: false,
          viewOnly: true,
        };
      }
      const targetIds = new Set();
      const explicitlyFocusedFrames = [];
      for (const semanticId of requestedSemanticIds) {
        const element = semanticMap.get(semanticId);
        targetIds.add(element.id);
        const data = getManagedData(element);
        if (data && data.kind === 'frame') explicitlyFocusedFrames.push(element.id);
        if (element.frameId) targetIds.add(element.frameId);
        for (const candidate of existingElements) {
          if (candidate.type === 'text' && candidate.containerId === element.id) {
            targetIds.add(candidate.id);
          }
        }
      }
      const framesToExpand = [...explicitlyFocusedFrames];
      const expandedFrames = new Set();
      while (framesToExpand.length > 0) {
        const frameId = framesToExpand.shift();
        if (expandedFrames.has(frameId)) continue;
        expandedFrames.add(frameId);
        for (const candidate of existingElements) {
          if (candidate.frameId !== frameId) continue;
          targetIds.add(candidate.id);
          if (candidate.type === 'frame') framesToExpand.push(candidate.id);
          for (const label of existingElements) {
            if (label.type === 'text' && label.containerId === candidate.id) {
              targetIds.add(label.id);
            }
          }
        }
      }
      const dimmingApplied = Boolean(payload.dimUnfocused);
      const visualElements = baselineElements.map((element) => {
        if (!dimmingApplied || targetIds.has(element.id)) return element;
        return {
          ...element,
          opacity: Math.min(element.opacity, payload.dimOpacity),
        };
      });
      await Promise.resolve(updateViewScene({
        elements: visualElements,
        captureUpdate: 'NEVER',
      }));
      const verified = await verifyViewOpacities(visualElements);
      if (verified.error) {
        closeMaybeTemporary(viewState);
        return verified.error;
      }
      const targets = visualElements.filter((element) => targetIds.has(element.id));
      viewState.view.zoomToElements(payload.selectElements, targets, payload.margin);
      viewState.openedTemporaryLeaf = false;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        mode,
        focusedElementCount: targets.length,
        focusedSemanticIds: requestedSemanticIds,
        sceneElementCount: visualElements.length,
        dimmingApplied,
        dimmedElementCount: visualElements.filter(
          (element) => !numberMatches(element.opacity, originalOpacities.get(element.id)),
        ).length,
        dimOpacity: payload.dimOpacity,
        restoredElementCount: 0,
        margin: payload.margin,
        selected: payload.selectElements,
        viewOnly: true,
      };
    }

    if (operation === 'link') {
      const existingElements = activeElements(ea.getViewElements());
      const semanticMap = buildSemanticMap(existingElements);
      const original = semanticMap.get(payload.semanticId);
      if (!original) {
        closeMaybeTemporary(viewState);
        return { status: 'semantic_not_found', missingSemanticIds: [payload.semanticId] };
      }
      const previousLink = typeof original.link === 'string' ? original.link : '';
      if (previousLink === payload.link) {
        closeMaybeTemporary(viewState);
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          semanticId: payload.semanticId,
          previousLink,
          currentLink: payload.link,
          changed: false,
          sceneElementCount: existingElements.length,
        };
      }
      ea.reset();
      ea.copyViewElementsToEAforEditing([clone(original)]);
      ea.getElement(original.id).link = payload.link;
      const linkedView = await ea.addElementsToView(false, true, false, false);
      if (!linkedView) {
        closeMaybeTemporary(viewState);
        return { status: 'persistence_verification_failed', path: payload.path };
      }
      const persisted = await saveAndVerify(viewState, loaded.file, (elements) => {
        const target = buildSemanticMap(elements).get(payload.semanticId);
        return target && target.link === payload.link;
      });
      if (persisted.error) return persisted.error;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        semanticId: payload.semanticId,
        previousLink,
        currentLink: payload.link,
        changed: true,
        sceneElementCount: persisted.elements.length,
      };
    }

    if (operation === 'add') {
      ea.reset();
      const existingElements = ea.getViewElements();
      ea.copyViewElementsToEAforEditing(existingElements);
      const build = addSpecs(ea, payload.elements, existingElements);
      if (build.error) {
        closeMaybeTemporary(viewState);
        return build.error;
      }
      if (build.addedSemanticIds.length === 0) {
        closeMaybeTemporary(viewState);
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          requestedElementCount: payload.elements.length,
          addedElementCount: 0,
          sceneElementCount: activeElements(loaded.scene.elements).length,
          addedSemanticIds: [],
          skippedSemanticIds: build.skippedSemanticIds,
        };
      }
      const addedToView = await ea.addElementsToView(false, true, false, false);
      if (!addedToView) {
        closeMaybeTemporary(viewState);
        return { status: 'persistence_verification_failed', path: payload.path };
      }
      const persisted = await saveAndVerify(viewState, loaded.file, (elements) => {
        const semanticMap = buildSemanticMap(elements);
        return build.addedSemanticIds.every((semanticId) => semanticMap.has(semanticId));
      });
      if (persisted.error) return persisted.error;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        requestedElementCount: payload.elements.length,
        addedElementCount: build.addedSemanticIds.length,
        sceneElementCount: persisted.elements.length,
        addedSemanticIds: build.addedSemanticIds,
        skippedSemanticIds: build.skippedSemanticIds,
      };
    }

    if (operation === 'update') {
      const existingElements = activeElements(ea.getViewElements());
      const semanticMap = buildSemanticMap(existingElements);
      const missing = payload.patches
        .map((patch) => patch.semanticId)
        .filter((semanticId) => !semanticMap.has(semanticId));
      if (missing.length > 0) {
        closeMaybeTemporary(viewState);
        return { status: 'semantic_not_found', missingSemanticIds: missing };
      }
      const unsupported = payload.patches.find((patch) => {
        const target = semanticMap.get(patch.semanticId);
        const data = getManagedData(target) || {};
        const label = target.type === 'text' ? target : findLabel(existingElements, target.id);
        return patch.style && patch.style.fontSize !== undefined
          && (data.kind === 'frame' || (data.kind === 'relation' && !label && patch.text === undefined));
      });
      if (unsupported) {
        closeMaybeTemporary(viewState);
        return {
          status: 'unsupported_patch',
          semanticId: unsupported.semanticId,
          unsupportedFields: ['style.fontSize'],
        };
      }
      ea.reset();
      const copiedElementIds = new Set();
      const copies = [];
      for (const patch of payload.patches) {
        const original = semanticMap.get(patch.semanticId);
        const relatedLabels = existingElements.filter(
          (element) => element.type === 'text' && element.containerId === original.id,
        );
        for (const element of [original, ...relatedLabels]) {
          if (copiedElementIds.has(element.id)) continue;
          copiedElementIds.add(element.id);
          copies.push(clone(element));
        }
      }
      ea.copyViewElementsToEAforEditing(copies);
      for (const patch of payload.patches) {
        const original = semanticMap.get(patch.semanticId);
        const relatedLabels = existingElements.filter(
          (element) => element.type === 'text' && element.containerId === original.id,
        );
        const target = ea.getElement(original.id);
        const previousX = target.x;
        const previousY = target.y;
        if (patch.x !== undefined) target.x = patch.x;
        if (patch.y !== undefined) target.y = patch.y;
        if (patch.width !== undefined) target.width = patch.width;
        if (patch.height !== undefined) target.height = patch.height;
        const dx = target.x - previousX;
        const dy = target.y - previousY;
        const currentData = getManagedData(target) || {};
        const role = patch.role || currentData.role || 'neutral';
        const style = styleFor({ role, style: patch.style || {} }, currentData.kind === 'relation');
        target.strokeColor = style.strokeColor;
        target.backgroundColor = currentData.kind === 'relation' ? 'transparent' : style.backgroundColor;
        target.strokeWidth = style.strokeWidth;
        target.roughness = style.roughness;
        target.opacity = style.opacity;
        setCustomData(ea, target.id, { ...currentData, role });

        if (currentData.kind === 'frame' && patch.text !== undefined) {
          target.name = patch.text;
        }
        let labelTargets = target.type === 'text' ? [target] : relatedLabels.map(
          (label) => ea.getElement(label.id),
        ).filter(Boolean);
        if (
          currentData.kind === 'relation'
          && patch.text !== undefined
          && labelTargets.length === 0
        ) {
          const labelId = ea.addLabelToLine(target.id, patch.text);
          const createdLabel = ea.getElement(labelId);
          if (createdLabel) labelTargets = [createdLabel];
        }
        for (const label of labelTargets) {
          if (!label) continue;
          if (label.id !== target.id) {
            label.x += dx;
            label.y += dy;
          }
          label.strokeColor = style.strokeColor;
          label.fontSize = style.fontSize;
          label.opacity = style.opacity;
          if (patch.text !== undefined) {
            label.text = patch.text;
            label.rawText = patch.text;
            label.originalText = patch.text;
            ea.refreshTextElementSize(label.id);
          }
          if (target.type !== 'text' && (patch.width !== undefined || patch.height !== undefined)) {
            label.width = Math.max(20, target.width - 36);
            label.x = target.x + 18;
            label.y = target.y + Math.max(18, (target.height - label.height) / 2);
          }
        }
      }
      const updatedView = await ea.addElementsToView(false, true, false, false);
      if (!updatedView) {
        closeMaybeTemporary(viewState);
        return { status: 'persistence_verification_failed', path: payload.path };
      }
      const persisted = await saveAndVerify(
        viewState,
        loaded.file,
        (elements) => payload.patches.every((patch) => matchesPatch(elements, patch)),
      );
      if (persisted.error) return persisted.error;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        updatedElementCount: payload.patches.length,
        updatedSemanticIds: payload.patches.map((patch) => patch.semanticId),
        sceneElementCount: persisted.elements.length,
      };
    }

    if (operation === 'delete') {
      const existingElements = activeElements(ea.getViewElements());
      const semanticMap = buildSemanticMap(existingElements);
      const missing = payload.semanticIds.filter((semanticId) => !semanticMap.has(semanticId));
      if (missing.length > 0) {
        closeMaybeTemporary(viewState);
        return { status: 'semantic_not_found', missingSemanticIds: missing };
      }
      const targetIds = new Set(payload.semanticIds.map((semanticId) => semanticMap.get(semanticId).id));
      let cascadedRelationCount = 0;
      if (payload.cascadeRelations) {
        for (const element of existingElements) {
          const data = getManagedData(element);
          if (!data || data.kind !== 'relation') continue;
          if (payload.semanticIds.includes(data.startSemanticId) || payload.semanticIds.includes(data.endSemanticId)) {
            if (!targetIds.has(element.id)) cascadedRelationCount += 1;
            targetIds.add(element.id);
          }
        }
      }
      for (const element of existingElements) {
        if (element.containerId && targetIds.has(element.containerId)) targetIds.add(element.id);
      }
      const semanticIdsDeleted = existingElements.flatMap((element) => {
        if (!targetIds.has(element.id)) return [];
        const data = getManagedData(element);
        return data && data.semanticId ? [data.semanticId] : [];
      });
      const elementsToDelete = existingElements.filter((element) => targetIds.has(element.id));
      ea.deleteViewElements(elementsToDelete);
      const persisted = await saveAndVerify(viewState, loaded.file, (elements) => {
        const semanticMap = buildSemanticMap(elements);
        return semanticIdsDeleted.every((semanticId) => !semanticMap.has(semanticId));
      });
      if (persisted.error) return persisted.error;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        deletedElementCount: elementsToDelete.length,
        deletedSemanticIds: semanticIdsDeleted,
        cascadedRelationCount,
        sceneElementCount: persisted.elements.length,
      };
    }

    if (operation === 'layout') {
      const existingElements = activeElements(ea.getViewElements());
      const semanticMap = buildSemanticMap(existingElements);
      const nodes = [...semanticMap.entries()].filter(([, element]) => {
        const data = getManagedData(element);
        return data && data.kind === 'node';
      });
      const nodeIds = new Set(nodes.map(([semanticId]) => semanticId));
      const relations = existingElements.flatMap((element) => {
        const data = getManagedData(element);
        return data && data.kind === 'relation' ? [data] : [];
      }).filter(
        (data) => nodeIds.has(data.startSemanticId) && nodeIds.has(data.endSemanticId),
      );
      const incoming = new Map(nodes.map(([semanticId]) => [semanticId, 0]));
      const outgoing = new Map(nodes.map(([semanticId]) => [semanticId, []]));
      for (const relation of relations) {
        incoming.set(relation.endSemanticId, (incoming.get(relation.endSemanticId) || 0) + 1);
        outgoing.get(relation.startSemanticId).push(relation.endSemanticId);
      }
      const depth = new Map();
      const queue = [...incoming.entries()]
        .filter(([, count]) => count === 0)
        .map(([semanticId]) => semanticId)
        .sort();
      if (queue.length === 0 && nodes.length > 0) queue.push(nodes[0][0]);
      while (queue.length > 0) {
        const semanticId = queue.shift();
        const currentDepth = depth.get(semanticId) || 0;
        depth.set(semanticId, currentDepth);
        for (const next of outgoing.get(semanticId) || []) {
          depth.set(next, Math.max(depth.get(next) || 0, currentDepth + 1));
          incoming.set(next, (incoming.get(next) || 1) - 1);
          if (incoming.get(next) === 0) queue.push(next);
        }
      }
      const fallbackDepth = depth.size === 0 ? 0 : Math.max(...depth.values()) + 1;
      for (const [semanticId] of nodes) {
        if (!depth.has(semanticId)) depth.set(semanticId, fallbackDepth);
      }
      const layers = new Map();
      for (const [semanticId] of nodes) {
        const layer = depth.get(semanticId) || 0;
        if (!layers.has(layer)) layers.set(layer, []);
        layers.get(layer).push(semanticId);
      }
      ea.reset();
      const expectedPositions = new Map();
      const expectedFrameBounds = new Map();
      const horizontalGap = payload.horizontalGap;
      const verticalGap = payload.verticalGap;
      const framePadding = Number.isFinite(payload.framePadding) ? payload.framePadding : 80;
      const frames = [...semanticMap.entries()].filter(([, element]) => {
        const data = getManagedData(element);
        return data && data.kind === 'frame';
      });
      if (frames.length > 0) {
        ea.copyViewElementsToEAforEditing(frames.map(([, element]) => clone(element)));
      }
      let layerCursor = 0;
      for (const [, semanticIds] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
        semanticIds.sort();
        let cursor = 0;
        const layerMainSize = Math.max(
          ...semanticIds.map((semanticId) => {
            const element = semanticMap.get(semanticId);
            return payload.direction === 'left-to-right' ? element.width : element.height;
          }),
        );
        for (const semanticId of semanticIds) {
          const original = semanticMap.get(semanticId);
          const labels = existingElements.filter(
            (element) => element.type === 'text' && element.containerId === original.id,
          );
          const copies = [original, ...labels].map(clone);
          ea.copyViewElementsToEAforEditing(copies);
          const target = ea.getElement(original.id);
          const nextX = payload.direction === 'left-to-right' ? layerCursor : cursor;
          const nextY = payload.direction === 'left-to-right' ? cursor : layerCursor;
          const dx = nextX - target.x;
          const dy = nextY - target.y;
          target.x = nextX;
          target.y = nextY;
          expectedPositions.set(semanticId, { x: nextX, y: nextY });
          for (const label of labels) {
            const copyLabel = ea.getElement(label.id);
            copyLabel.x += dx;
            copyLabel.y += dy;
          }
          cursor += (payload.direction === 'left-to-right' ? target.height : target.width)
            + (payload.direction === 'left-to-right' ? verticalGap : horizontalGap);
        }
        layerCursor += layerMainSize
          + (payload.direction === 'left-to-right' ? horizontalGap : verticalGap);
      }
      for (const [frameSemanticId, originalFrame] of frames) {
        const members = nodes.flatMap(([semanticId, originalNode]) => {
          if (originalNode.frameId !== originalFrame.id) return [];
          const movedNode = ea.getElement(originalNode.id);
          return movedNode ? [{ semanticId, element: movedNode }] : [];
        });
        if (members.length === 0) continue;
        const minX = Math.min(...members.map(({ element }) => element.x));
        const minY = Math.min(...members.map(({ element }) => element.y));
        const maxX = Math.max(...members.map(({ element }) => element.x + element.width));
        const maxY = Math.max(...members.map(({ element }) => element.y + element.height));
        const frame = ea.getElement(originalFrame.id);
        frame.x = minX - framePadding;
        frame.y = minY - framePadding;
        frame.width = maxX - minX + framePadding * 2;
        frame.height = maxY - minY + framePadding * 2;
        expectedFrameBounds.set(frameSemanticId, {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
        });
      }
      if (nodes.length === 0) {
        closeMaybeTemporary(viewState);
        return {
          status: 'ok',
          path: payload.path,
          pluginVersion,
          direction: payload.direction,
          movedNodeCount: 0,
          resizedFrameCount: 0,
          layerCount: 0,
          sceneElementCount: activeElements(loaded.scene.elements).length,
        };
      }
      const laidOutView = await ea.addElementsToView(false, true, false, false);
      if (!laidOutView) {
        closeMaybeTemporary(viewState);
        return { status: 'persistence_verification_failed', path: payload.path };
      }
      const persisted = await saveAndVerify(viewState, loaded.file, (elements) => {
        const semanticMap = buildSemanticMap(elements);
        const nodesMatch = [...expectedPositions.entries()].every(([semanticId, expected]) => {
          const element = semanticMap.get(semanticId);
          return element
            && numberMatches(element.x, expected.x)
            && numberMatches(element.y, expected.y);
        });
        const framesMatch = [...expectedFrameBounds.entries()].every(([semanticId, expected]) => {
          const element = semanticMap.get(semanticId);
          return element
            && numberMatches(element.x, expected.x)
            && numberMatches(element.y, expected.y)
            && numberMatches(element.width, expected.width)
            && numberMatches(element.height, expected.height);
        });
        return nodesMatch && framesMatch;
      });
      if (persisted.error) return persisted.error;
      return {
        status: 'ok',
        path: payload.path,
        pluginVersion,
        direction: payload.direction,
        movedNodeCount: nodes.length,
        resizedFrameCount: expectedFrameBounds.size,
        layerCount: layers.size,
        sceneElementCount: persisted.elements.length,
      };
    }

    if (operation === 'export') {
      const existingOutput = app.vault.getAbstractFileByPath(payload.outputPath);
      if (existingOutput && !payload.overwrite) {
        closeMaybeTemporary(viewState);
        return { status: 'output_exists', outputPath: payload.outputPath };
      }
      const previousSizeInBytes = existingOutput && existingOutput.stat
        ? existingOutput.stat.size
        : 0;
      ea.reset();
      ea.copyViewElementsToEAforEditing(ea.getViewElements(), true);
      const blob = await ea.createPNG(
        undefined,
        payload.scale,
        { withBackground: true, withTheme: true, isMask: false },
        undefined,
        payload.theme,
        payload.padding,
      );
      const bytes = await blob.arrayBuffer();
      const slashIndex = payload.outputPath.lastIndexOf('/');
      if (slashIndex > 0) await ea.checkAndCreateFolder(payload.outputPath.slice(0, slashIndex));
      if (existingOutput) {
        await app.vault.modifyBinary(existingOutput, bytes);
      } else {
        await app.vault.createBinary(payload.outputPath, bytes);
      }
      let imageBase64;
      if (payload.includeImage && bytes.byteLength <= payload.maxInlineBytes) {
        const view = new Uint8Array(bytes);
        let binary = '';
        const chunkSize = 0x8000;
        for (let offset = 0; offset < view.length; offset += chunkSize) {
          binary += String.fromCharCode(...view.subarray(offset, offset + chunkSize));
        }
        imageBase64 = btoa(binary);
      }
      closeMaybeTemporary(viewState);
      return {
        status: 'ok',
        path: payload.path,
        outputPath: payload.outputPath,
        pluginVersion,
        mimeType: 'image/png',
        previousSizeInBytes,
        currentSizeInBytes: bytes.byteLength,
        imageIncluded: Boolean(imageBase64),
        ...(imageBase64 ? { imageBase64 } : {}),
      };
    }

    closeMaybeTemporary(viewState);
    return { status: 'unsupported_operation', operation };
  } catch (error) {
    return {
      status: 'runtime_error',
      message: error instanceof Error ? error.message : String(error),
    };
  }
})()
`;

/** Build a fixed runtime expression with the operation payload embedded only as JSON data. */
export function buildExcalidrawExpression(
  operation: ExcalidrawRuntimeOperation,
  payload: unknown,
): string {
  return EXCALIDRAW_RUNTIME.replace('__OPERATION__', JSON.stringify(operation)).replace(
    '__PAYLOAD__',
    JSON.stringify(JSON.stringify(payload)),
  );
}
