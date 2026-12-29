import { assertPublicNoteContentAllowed } from '../moderation/service';
import type { HonoContext } from '../types/hono';
import { createUserNote, deleteUserNote, updateUserNote } from '../notes/actions';
import { findMyRote, findRoteById, findRotesByIds, searchMyRotes } from '../utils/dbMethods';
import { MAX_BATCH_SIZE } from '../utils/fileValidation';
import { getClientIp } from '../utils/main';
import { NoteCreateZod, NoteUpdateZod, SearchKeywordZod } from '../utils/zod';
import mcpErrors from './errorCodes.json';
import { defineMcpTool } from './registry';
import {
  assertUuid,
  buildNoteFilter,
  parseArchived,
  parseOptionalInteger,
  parseOptionalLimit,
  requireAuth,
} from './shared';
import type { McpTool } from './types';

async function createNote(c: HonoContext, args: Record<string, any>) {
  const auth = requireAuth(c);
  const input = NoteCreateZod.parse(args);
  if ((input.state || 'private') === 'public') {
    const articleId =
      typeof input.articleId === 'string' ? input.articleId : (input.articleIds?.[0] ?? null);
    await assertPublicNoteContentAllowed({
      title: input.title,
      content: input.content,
      tags: input.tags,
      articleId,
      attachmentIds: input.attachmentIds,
      user: { id: auth.userId },
      ip: getClientIp(c),
    });
  }
  return await createUserNote(auth.userId, input);
}

async function updateNote(c: HonoContext, args: Record<string, any>) {
  const auth = requireAuth(c);
  const id = assertUuid(args.id, 'note_id');
  const input = NoteUpdateZod.parse(args);
  const existingNote = await findRoteById(id, auth.userId);
  const nextState = input.state ?? existingNote?.state ?? 'private';
  if (existingNote && existingNote.authorid === auth.userId && nextState === 'public') {
    const nextArticleId = Object.prototype.hasOwnProperty.call(input, 'articleId')
      ? (input.articleId ?? null)
      : Object.prototype.hasOwnProperty.call(input, 'articleIds')
        ? (input.articleIds?.[0] ?? null)
        : (existingNote.articleId ?? null);
    await assertPublicNoteContentAllowed({
      title: input.title ?? existingNote.title,
      content: input.content ?? existingNote.content,
      tags: input.tags ?? existingNote.tags,
      articleId: nextArticleId,
      attachmentIds: input.attachmentIds,
      noteId: id,
      skipExistingNoteAttachments: existingNote.state === 'public',
      previousContent: existingNote.content,
      user: { id: auth.userId },
      ip: getClientIp(c),
    });
  }
  return await updateUserNote(auth.userId, id, input);
}

export const noteTools: McpTool[] = [
  defineMcpTool('notes_create', createNote),
  defineMcpTool('notes_list', async (c, args) => {
    const auth = requireAuth(c);
    return await findMyRote(
      auth.userId,
      parseOptionalInteger(args.skip, 'skip'),
      parseOptionalLimit(args.limit),
      buildNoteFilter(args),
      parseArchived(args.archived)
    );
  }),
  defineMcpTool('notes_search', async (c, args) => {
    const auth = requireAuth(c);
    SearchKeywordZod.parse({ keyword: args.keyword });
    return await searchMyRotes(
      auth.userId,
      args.keyword,
      parseOptionalInteger(args.skip, 'skip'),
      parseOptionalLimit(args.limit),
      buildNoteFilter(args),
      parseArchived(args.archived)
    );
  }),
  defineMcpTool('notes_get', async (c, args) => {
    const auth = requireAuth(c);
    const id = assertUuid(args.id, 'note_id');
    const note = await findRoteById(id, auth.userId);
    if (!note) throw new Error(mcpErrors.noteNotFound);
    if (note.state === 'public' || note.authorid === auth.userId) return note;
    throw new Error(mcpErrors.notePrivate);
  }),
  defineMcpTool('notes_batch_get', async (c, args) => {
    const auth = requireAuth(c);
    const ids = args.ids as string[];
    if (!Array.isArray(ids) || ids.length === 0) throw new Error(mcpErrors.idsRequired);
    if (ids.length > MAX_BATCH_SIZE) throw new Error(mcpErrors.batchLimitExceeded);
    ids.forEach((id) => assertUuid(id, 'note_id'));
    const notes = await findRotesByIds(ids, auth.userId);
    return notes.filter((note) => note.state === 'public' || note.authorid === auth.userId);
  }),
  defineMcpTool('notes_update', updateNote),
  defineMcpTool('notes_delete', async (c, args) => {
    const auth = requireAuth(c);
    const id = assertUuid(args.id, 'note_id');
    return await deleteUserNote(auth.userId, id);
  }),
];
