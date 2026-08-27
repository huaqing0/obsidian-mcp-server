/**
 * @fileoverview Shared types for the Obsidian Local REST API service layer.
 * Mirrors the upstream plugin's response shapes (NoteJson, document map, etc.).
 * @module services/obsidian/types
 */

export type PeriodicPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export type NoteTarget =
  | { type: 'path'; path: string }
  | { type: 'active' }
  | { type: 'periodic'; period: PeriodicPeriod; date?: string | undefined };

export type SectionType = 'heading' | 'block' | 'frontmatter';

export interface SectionTarget {
  /** Heading name ("::" delimits nesting), block reference, or frontmatter field name. */
  target: string;
  type: SectionType;
}

export interface NoteStat {
  ctime: number;
  mtime: number;
  size: number;
}

export interface NoteJson {
  backlinks?: string[];
  content: string;
  frontmatter: Record<string, unknown>;
  links?: string[];
  path: string;
  stat: NoteStat;
  tags: string[];
}

export type VaultEntryType = 'file' | 'folder';

export interface VaultPathInfo {
  exists: boolean;
  fileCount: number;
  folderCount: number;
  path: string;
  type?: VaultEntryType;
}

export interface MoveVaultPathResult {
  createdParentFolders: number;
  moved: boolean;
  newPath: string;
  oldPath: string;
  overwritten: boolean;
  type: VaultEntryType;
}

export interface CreateVaultFolderResult {
  created: boolean;
  createdFolderCount: number;
  path: string;
}

export interface DeleteVaultFolderResult {
  deleted: boolean;
  deletionMode: 'local-trash' | 'permanent' | 'system-trash';
  fileCount: number;
  folderCount: number;
  path: string;
}

export type DrawingRole =
  | 'old_model'
  | 'question'
  | 'contradiction'
  | 'correction'
  | 'new_model'
  | 'principle'
  | 'neutral';

export interface DrawingElementStyle {
  backgroundColor?: string | undefined;
  fontSize?: number | undefined;
  opacity?: number | undefined;
  roughness?: number | undefined;
  strokeColor?: string | undefined;
  strokeWidth?: number | undefined;
}

export interface DrawingNodeInput {
  height: number;
  kind: 'node';
  role: DrawingRole;
  semanticId: string;
  shape: 'rectangle' | 'ellipse' | 'diamond' | 'text';
  style?: DrawingElementStyle | undefined;
  text: string;
  width: number;
  x: number;
  y: number;
}

export interface DrawingRelationInput {
  endSemanticId: string;
  endSide: 'top' | 'bottom' | 'left' | 'right' | 'auto';
  kind: 'relation';
  label?: string | undefined;
  role: DrawingRole;
  semanticId: string;
  startSemanticId: string;
  startSide: 'top' | 'bottom' | 'left' | 'right' | 'auto';
  style?: DrawingElementStyle | undefined;
}

export interface DrawingFrameInput {
  height: number;
  kind: 'frame';
  memberSemanticIds: string[];
  name: string;
  role: DrawingRole;
  semanticId: string;
  style?: DrawingElementStyle | undefined;
  width: number;
  x: number;
  y: number;
}

export type DrawingElementInput = DrawingNodeInput | DrawingRelationInput | DrawingFrameInput;

export interface DrawingElementPatch {
  height?: number | undefined;
  role?: DrawingRole | undefined;
  semanticId: string;
  style?: DrawingElementStyle | undefined;
  text?: string | undefined;
  width?: number | undefined;
  x?: number | undefined;
  y?: number | undefined;
}

export interface DrawingElementSummary {
  endSemanticId?: string | undefined;
  height: number;
  id: string;
  kind: 'node' | 'relation' | 'frame';
  link?: string | undefined;
  role: DrawingRole;
  semanticId: string;
  startSemanticId?: string | undefined;
  text?: string | undefined;
  type: string;
  width: number;
  x: number;
  y: number;
}

export interface DrawingCreateResult {
  created: boolean;
  path: string;
  pluginVersion: string;
  requestedElementCount: number;
  sceneElementCount: number;
  semanticIds: string[];
}

export interface DrawingSceneResult {
  elementCount: number;
  elements: DrawingElementSummary[];
  managedElementCount: number;
  path: string;
  pluginVersion: string;
}

export interface DrawingAddResult {
  addedElementCount: number;
  addedSemanticIds: string[];
  path: string;
  pluginVersion: string;
  requestedElementCount: number;
  sceneElementCount: number;
  skippedSemanticIds: string[];
}

export interface DrawingUpdateResult {
  path: string;
  pluginVersion: string;
  sceneElementCount: number;
  updatedElementCount: number;
  updatedSemanticIds: string[];
}

export interface DrawingDeleteResult {
  cascadedRelationCount: number;
  deletedElementCount: number;
  deletedSemanticIds: string[];
  path: string;
  pluginVersion: string;
  sceneElementCount: number;
}

export interface DrawingLayoutResult {
  direction: 'left-to-right' | 'top-to-bottom';
  layerCount: number;
  movedNodeCount: number;
  path: string;
  pluginVersion: string;
  resizedFrameCount: number;
  sceneElementCount: number;
}

export interface DrawingLinkResult {
  changed: boolean;
  currentLink: string;
  path: string;
  pluginVersion: string;
  previousLink: string;
  sceneElementCount: number;
  semanticId: string;
}

export interface DrawingFocusResult {
  dimmedElementCount: number;
  dimmingApplied: boolean;
  dimOpacity: number;
  focusedElementCount: number;
  focusedSemanticIds: string[];
  margin: number;
  mode: 'focus' | 'restore-overview';
  path: string;
  pluginVersion: string;
  restoredElementCount: number;
  sceneElementCount: number;
  selected: boolean;
  viewOnly: true;
}

export interface DrawingValidationIssue {
  code: string;
  message: string;
  semanticId?: string | undefined;
}

export interface DrawingValidationResult {
  elementCount: number;
  issues: DrawingValidationIssue[];
  managedElementCount: number;
  path: string;
  pluginVersion: string;
  valid: boolean;
}

export interface DrawingExportResult {
  currentSizeInBytes: number;
  imageBase64?: string | undefined;
  imageIncluded: boolean;
  mimeType: 'image/png';
  outputPath: string;
  path: string;
  pluginVersion: string;
  previousSizeInBytes: number;
}

export interface DocumentMap {
  blocks: string[];
  frontmatterFields: string[];
  headings: string[];
}

export interface FileListing {
  files: string[];
}

export interface VaultStatus {
  authenticated: boolean;
  manifest?: { id: string; name: string; version: string };
  service: string;
  status: string;
  versions?: { obsidian?: string; self?: string };
}

export interface ObsidianTag {
  count: number;
  name: string;
}

export interface ObsidianCommand {
  id: string;
  name: string;
}

export type WorkspaceArea = 'main' | 'left' | 'right' | 'floating';

export type WorkspaceEditorMode = 'reading' | 'live_preview' | 'source';

export interface WorkspaceLeafState {
  active: boolean;
  area: WorkspaceArea;
  editorMode?: WorkspaceEditorMode | undefined;
  filePath?: string | undefined;
  groupId?: string | undefined;
  id: string;
  pinned: boolean;
  title: string;
  viewType: string;
  visible: boolean;
}

export interface WorkspaceState {
  activeFilePath?: string | undefined;
  activeLeafId?: string | undefined;
  leafCount: number;
  leaves: WorkspaceLeafState[];
  leftSidebarVisible: boolean;
  rightSidebarVisible: boolean;
}

export type WorkspaceControlInput =
  | { action: 'set_sidebar'; sidebar: 'left' | 'right'; visible: boolean }
  | { action: 'focus_leaf'; leafId: string }
  | { action: 'close_leaf'; leafId: string }
  | { action: 'split_active'; direction: 'horizontal' | 'vertical' }
  | { action: 'new_tab' }
  | { action: 'set_editor_mode'; leafId: string; editorMode: WorkspaceEditorMode }
  | { action: 'open_search'; query?: string | undefined };

export interface WorkspaceControlResult {
  action: WorkspaceControlInput['action'];
  changed: boolean;
  workspace: WorkspaceState;
}

export interface WorkspaceCaptureResult {
  heightInPixels: number;
  imageBase64?: string | undefined;
  imageIncluded: boolean;
  mimeType: 'image/png';
  sizeInBytes: number;
  widthInPixels: number;
}

export type SearchMode = 'text' | 'jsonlogic' | 'omnisearch';

export interface TextSearchHit {
  filename: string;
  matches: Array<{
    context: string;
    /**
     * `start`/`end` are upstream's own offsets into the subject it matched —
     * the note body, or the note basename for a filename match.
     * `contextStart`/`contextEnd` are derived by the service and index
     * `context` directly.
     */
    match: { start: number; end: number; contextStart: number; contextEnd: number };
  }>;
}

export interface StructuredSearchHit {
  filename: string;
  result: unknown;
}

/**
 * Normalized Omnisearch hit. The upstream `path` is renamed to `filename` so
 * the shape composes with `PathPolicy.filterReadable`. `excerpt` has had its
 * HTML entities decoded and `<br>` tags converted to newlines. `vault` is
 * dropped — this server is single-vault.
 */
export interface OmnisearchHit {
  basename: string;
  excerpt: string;
  filename: string;
  foundWords: string[];
  matches: Array<{ match: string; offset: number }>;
  score: number;
}

export interface PatchHeaders {
  /**
   * When false/undefined (the protective default), the patch is rejected if
   * matching content already exists in the target. Set to true to force-apply
   * even when it would duplicate. The wire header is `Reject-If-Content-
   * Preexists` (markdown-patch 1.0+) — the service inverts this flag on the
   * way out. Replace operations are exempt at the plugin layer.
   */
  applyIfContentPreexists?: boolean | undefined;
  contentType?: 'markdown' | 'json' | undefined;
  createTargetIfMissing?: boolean | undefined;
  operation: 'append' | 'prepend' | 'replace';
  target: string;
  targetDelimiter?: string | undefined;
  targetType: SectionType;
  trimTargetWhitespace?: boolean | undefined;
}
