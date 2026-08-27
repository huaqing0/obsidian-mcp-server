/**
 * @fileoverview obsidian_move_path — move or rename a file/folder through
 * Obsidian's native FileManager so internal links participate in link updates.
 * @module mcp-server/tools/definitions/obsidian-move-path.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';

export const obsidianMovePath = tool('obsidian_move_path', {
  title: 'Move or Rename Vault Path',
  description:
    "Move or rename an Obsidian vault file or folder. Missing destination parent folders are created automatically. The operation runs through Obsidian's native FileManager so Obsidian can update internal links. Set `allowOverwrite` only for an existing destination file; folder replacement must be performed explicitly with obsidian_delete_folder first.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  input: z.object({
    source: z
      .string()
      .min(1)
      .describe('Existing vault-relative file or folder path to move or rename.'),
    destination: z
      .string()
      .min(1)
      .describe(
        "Vault-relative destination path. End with '/' to preserve the source basename inside that folder.",
      ),
    allowOverwrite: z
      .boolean()
      .default(false)
      .describe(
        'When true, an existing destination file may be permanently replaced. Existing folders are never replaced implicitly.',
      ),
  }),
  output: z.object({
    oldPath: z.string().describe('Original vault-relative path.'),
    newPath: z.string().describe('Final vault-relative path.'),
    type: z.enum(['file', 'folder']).describe('Type of vault entry moved.'),
    moved: z.boolean().describe('False only when source and destination resolve to the same path.'),
    overwritten: z
      .boolean()
      .describe('True when an existing destination file was permanently replaced.'),
    createdParentFolders: z
      .number()
      .describe('Number of missing destination parent folders created by the operation.'),
    linkUpdateRequested: z
      .boolean()
      .describe(
        "True because the move was dispatched through Obsidian's FileManager link-update pipeline.",
      ),
  }),
  auth: ['tool:obsidian_move_path:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The source or destination is outside OBSIDIAN_WRITE_PATHS, or read-only mode denies writes.',
      recovery:
        'Use source and destination paths inside the configured write scope. Error data echoes the active scope.',
    },
    {
      reason: 'source_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The source path does not resolve to an existing vault file or folder.',
      recovery: 'Call obsidian_list_notes on the parent folder and retry with the exact path.',
    },
    {
      reason: 'destination_exists',
      code: JsonRpcErrorCode.Conflict,
      when: 'The destination already exists and allowOverwrite is false.',
      recovery:
        'Choose a different destination, or set allowOverwrite only when replacing an existing file is intentional.',
    },
    {
      reason: 'invalid_move',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The requested move would place a folder inside its own descendant.',
      recovery: 'Choose a destination outside the source folder tree and retry the move.',
    },
    {
      reason: 'parent_is_file',
      code: JsonRpcErrorCode.Conflict,
      when: 'A destination parent segment is an existing file rather than a folder.',
      recovery: 'Rename the conflicting file or choose a destination under an actual folder.',
    },
    {
      reason: 'folder_overwrite_unsupported',
      code: JsonRpcErrorCode.Conflict,
      when: 'The source or existing destination is a folder and allowOverwrite was requested.',
      recovery:
        'Move or delete the destination folder explicitly, then retry without implicit folder overwrite.',
    },
  ],

  async handler(input, ctx) {
    const result = await getObsidianService().movePath(
      ctx,
      input.source,
      input.destination,
      input.allowOverwrite,
    );
    return { ...result, linkUpdateRequested: true };
  },

  format: (result) => [
    {
      type: 'text',
      text: [
        `**Moved ${result.type}: ${result.oldPath} → ${result.newPath}**`,
        `- moved: ${result.moved}`,
        `- overwritten: ${result.overwritten}`,
        `- created parent folders: ${result.createdParentFolders}`,
        `- Obsidian link update requested: ${result.linkUpdateRequested}`,
      ].join('\n'),
    },
  ],
});
