/**
 * @fileoverview Fixed Obsidian workspace expressions for typed inspection and
 * UI control. Caller input is serialized as data and never interpolated as
 * executable source.
 * @module services/obsidian/workspace-runtime
 */

import type { WorkspaceControlInput } from './types.js';

const WORKSPACE_STATE_SOURCE = `(() => {
  const workspace = app.workspace;
  const leaves = [];
  const roots = [
    ['main', workspace.rootSplit],
    ['left', workspace.leftSplit],
    ['right', workspace.rightSplit],
    ['floating', workspace.floatingSplit],
  ];
  const visit = (node, area, groupId) => {
    if (!node) return;
    if (Array.isArray(node.children)) {
      const nextGroupId = node.children.some((child) => !Array.isArray(child?.children))
        ? String(node.id ?? groupId ?? '') || undefined
        : groupId;
      for (const child of node.children) visit(child, area, nextGroupId);
      return;
    }
    if (typeof node.getViewState !== 'function') return;
    const viewState = node.getViewState() ?? {};
    const state = viewState.state ?? {};
    const filePath = node.view?.file?.path ?? state.file;
    let editorMode;
    if (viewState.type === 'markdown') {
      const mode = state.mode;
      editorMode = mode === 'preview' ? 'reading' : state.source ? 'source' : 'live_preview';
    }
    leaves.push({
      id: String(node.id),
      ...(groupId ? { groupId: String(groupId) } : {}),
      area,
      viewType: String(viewState.type ?? 'unknown'),
      title: String(node.getDisplayText?.() ?? viewState.title ?? viewState.type ?? 'Untitled'),
      ...(typeof filePath === 'string' && filePath ? { filePath } : {}),
      ...(editorMode ? { editorMode } : {}),
      active: node === workspace.activeLeaf,
      visible: Boolean(node.isVisible?.()),
      pinned: Boolean(viewState.pinned),
    });
  };
  for (const [area, root] of roots) visit(root, area, undefined);
  const active = leaves.find((leaf) => leaf.active);
  return {
    ...(active ? { activeLeafId: active.id } : {}),
    ...(active?.filePath ? { activeFilePath: active.filePath } : {}),
    leftSidebarVisible: !Boolean(workspace.leftSplit?.collapsed),
    rightSidebarVisible: !Boolean(workspace.rightSplit?.collapsed),
    leafCount: leaves.length,
    leaves,
  };
})()`;

export function buildWorkspaceInspectExpression(): string {
  return WORKSPACE_STATE_SOURCE;
}

export function buildWorkspaceControlExpression(input: WorkspaceControlInput): string {
  const serialized = JSON.stringify(input);
  return `(async () => {
    const payload = JSON.parse(${JSON.stringify(serialized)});
    const workspace = app.workspace;
    let changed = false;

    if (payload.action === 'set_sidebar') {
      const split = payload.sidebar === 'left' ? workspace.leftSplit : workspace.rightSplit;
      const visible = !Boolean(split?.collapsed);
      if (visible !== payload.visible) {
        if (payload.visible) split?.expand?.(); else split?.collapse?.();
        changed = true;
      }
    } else if (payload.action === 'focus_leaf') {
      const leaf = workspace.getLeafById?.(payload.leafId);
      if (!leaf) return { status: 'leaf_missing', leafId: payload.leafId };
      workspace.setActiveLeaf(leaf, { focus: true });
      workspace.revealLeaf?.(leaf);
      changed = workspace.activeLeaf === leaf;
    } else if (payload.action === 'close_leaf') {
      const leaf = workspace.getLeafById?.(payload.leafId);
      if (!leaf) return { status: 'leaf_missing', leafId: payload.leafId };
      leaf.detach();
      changed = true;
    } else if (payload.action === 'split_active') {
      const leaf = workspace.getLeaf('split', payload.direction);
      if (!leaf) return { status: 'action_failed', action: payload.action };
      workspace.setActiveLeaf(leaf, { focus: true });
      changed = true;
    } else if (payload.action === 'new_tab') {
      const leaf = workspace.getLeaf('tab');
      if (!leaf) return { status: 'action_failed', action: payload.action };
      workspace.setActiveLeaf(leaf, { focus: true });
      changed = true;
    } else if (payload.action === 'set_editor_mode') {
      const leaf = workspace.getLeafById?.(payload.leafId);
      if (!leaf) return { status: 'leaf_missing', leafId: payload.leafId };
      const current = leaf.getViewState();
      if (current.type !== 'markdown') {
        return { status: 'leaf_not_markdown', leafId: payload.leafId, viewType: current.type };
      }
      const nextState = { ...(current.state ?? {}) };
      if (payload.editorMode === 'reading') {
        nextState.mode = 'preview';
        nextState.source = false;
      } else {
        nextState.mode = 'source';
        nextState.source = payload.editorMode === 'source';
      }
      await leaf.setViewState({ ...current, state: nextState }, { focus: true });
      workspace.setActiveLeaf(leaf, { focus: true });
      changed = true;
    } else if (payload.action === 'open_search') {
      const searchPlugin = app.internalPlugins?.getPluginById?.('global-search');
      const search = searchPlugin?.instance ?? searchPlugin;
      if (!search?.openGlobalSearch) return { status: 'search_unavailable' };
      await search.openGlobalSearch();
      if (payload.query) {
        const leaves = workspace.getLeavesOfType?.('search') ?? [];
        const leaf = leaves[0];
        if (leaf) {
          const current = leaf.getViewState();
          await leaf.setViewState({
            ...current,
            state: { ...(current.state ?? {}), query: payload.query },
          });
          workspace.revealLeaf?.(leaf);
        }
      }
      changed = true;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
    const workspaceState = ${WORKSPACE_STATE_SOURCE};
    return { status: 'ok', action: payload.action, changed, workspace: workspaceState };
  })()`;
}
