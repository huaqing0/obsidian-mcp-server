/**
 * @fileoverview obsidian_delete_folder — delete a vault folder through
 * Obsidian, using configured trash by default or permanent deletion on request.
 * @module mcp-server/tools/definitions/obsidian-delete-folder.tool
 */

import { inputRequired, tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';

const DeleteFolderConfirmation = z.object({
  confirm: z
    .boolean()
    .describe('Set to true to delete the folder and all descendants. Any other value cancels.'),
});

export const obsidianDeleteFolder = tool('obsidian_delete_folder', {
  title: 'Delete Vault Folder',
  description:
    "Delete a vault folder and all descendants. By default this follows Obsidian's configured trash behavior; set `permanent` to bypass trash. The output reports the exact file/folder count removed and the actual deletion mode.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  input: z.object({
    path: z.string().min(1).describe('Existing vault-relative folder path to delete.'),
    permanent: z
      .boolean()
      .default(false)
      .describe('When true, recursively delete without using Obsidian trash.'),
  }),
  output: z.object({
    path: z.string().describe('Deleted vault-relative folder path.'),
    deleted: z.boolean().describe('True after the folder was removed.'),
    deletionMode: z
      .enum(['system-trash', 'local-trash', 'permanent'])
      .describe('Actual deletion behavior used by Obsidian.'),
    fileCount: z.number().describe('Number of descendant files removed.'),
    folderCount: z.number().describe('Number of descendant folders removed, excluding the target.'),
  }),
  auth: ['tool:obsidian_delete_folder:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The folder path is outside OBSIDIAN_WRITE_PATHS, or read-only mode denies writes.',
      recovery: 'Use a path inside the configured write scope. Error data echoes the active scope.',
    },
    {
      reason: 'cancelled',
      code: JsonRpcErrorCode.InvalidRequest,
      when: 'The user declined, cancelled, or answered false to the folder deletion confirmation.',
      recovery: 'Re-run the tool when the user is ready to confirm folder deletion.',
    },
    {
      reason: 'folder_missing',
      code: JsonRpcErrorCode.NotFound,
      when: 'The supplied path does not resolve to an existing vault folder.',
      recovery: 'Call obsidian_list_notes on the parent folder and retry with the exact path.',
    },
    {
      reason: 'path_is_file',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The supplied path resolves to a file rather than a folder.',
      recovery: 'Use obsidian_delete_note for files, or pass an existing folder path.',
    },
  ],

  async handler(input, ctx) {
    const service = getObsidianService();
    const info = await service.getVaultPathInfo(ctx, input.path);
    if (!info.exists) {
      throw ctx.fail('folder_missing', `Folder not found: '${info.path}'.`, {
        path: info.path,
        ...ctx.recoveryFor('folder_missing'),
      });
    }
    if (info.type !== 'folder') {
      throw ctx.fail('path_is_file', `'${info.path}' is a file, not a folder.`, {
        path: info.path,
        ...ctx.recoveryFor('path_is_file'),
      });
    }
    const view = ctx.inputs.view('confirm');
    if (view.kind === 'elicit' && view.action !== 'accept') {
      throw ctx.fail(
        'cancelled',
        `User sent '${view.action}' for the folder deletion confirmation.`,
        {
          path: info.path,
          ...ctx.recoveryFor('cancelled'),
        },
      );
    }

    const answer = ctx.inputs.accepted('confirm', DeleteFolderConfirmation);
    if (!answer) {
      return ctx.requestInput({
        inputRequests: {
          confirm: inputRequired.elicit({
            message: `Delete folder '${info.path}' with ${info.fileCount} files and ${info.folderCount} descendant folders? ${input.permanent ? 'This deletion is permanent.' : "Obsidian's configured trash behavior will be used."}`,
            requestedSchema: DeleteFolderConfirmation,
          }),
        },
      });
    }

    if (!answer.confirm) {
      throw ctx.fail('cancelled', 'Folder deletion cancelled by user.', {
        path: info.path,
        ...ctx.recoveryFor('cancelled'),
      });
    }
    return service.deleteFolder(ctx, info.path, input.permanent);
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Deleted folder: ${result.path}** (deleted: ${result.deleted}; mode: ${result.deletionMode}; files: ${result.fileCount}; descendant folders: ${result.folderCount})`,
    },
  ],
});
