/**
 * @fileoverview obsidian_create_folder — create one or more missing vault
 * folder levels through Obsidian's Vault API.
 * @module mcp-server/tools/definitions/obsidian-create-folder.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { getObsidianService } from '@/services/obsidian/obsidian-service.js';

export const obsidianCreateFolder = tool('obsidian_create_folder', {
  title: 'Create Vault Folder',
  description:
    'Create a vault folder through Obsidian, including any missing parent folders. Existing folders are treated as an idempotent no-op; an existing file at any path segment is reported as a conflict.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  input: z.object({
    path: z.string().min(1).describe('Vault-relative folder path to create.'),
  }),
  output: z.object({
    path: z.string().describe('Normalized vault-relative folder path.'),
    created: z.boolean().describe('True when at least one folder level was created.'),
    createdFolderCount: z.number().describe('Number of folder levels created.'),
  }),
  auth: ['tool:obsidian_create_folder:write'],
  errors: [
    {
      reason: 'path_forbidden',
      code: JsonRpcErrorCode.Forbidden,
      when: 'The folder path is outside OBSIDIAN_WRITE_PATHS, or read-only mode denies writes.',
      recovery: 'Use a path inside the configured write scope. Error data echoes the active scope.',
    },
    {
      reason: 'path_is_file',
      code: JsonRpcErrorCode.Conflict,
      when: 'The target or one of its parent segments is an existing file.',
      recovery: 'Rename the conflicting file or choose a different folder path and retry.',
    },
    {
      reason: 'folder_create_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'Obsidian returned from folder creation but the folder was not present in both the vault index and storage adapter.',
      retryable: true,
      recovery: 'Keep Obsidian open, wait for the vault to finish syncing, and retry.',
    },
  ],

  async handler(input, ctx) {
    return await getObsidianService().createFolder(ctx, input.path);
  },

  format: (result) => [
    {
      type: 'text',
      text: `**Folder ${result.created ? 'created' : 'already existed'}: ${result.path}** (created folder levels: ${result.createdFolderCount})`,
    },
  ],
});
