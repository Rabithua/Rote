import { finalizeAttachmentUploads } from '../attachments/finalizeUpload';
import type { FinalizeAttachmentInput } from '../attachments/types';
import { assertPublicNotePendingAttachmentsAllowed } from '../moderation/service';
import type { HonoContext } from '../types/hono';
import { getClientIp } from '../utils/main';
import { requireAuth } from './shared';

export async function finalizeAttachments(c: HonoContext, args: Record<string, any>) {
  const auth = requireAuth(c);
  const noteId = typeof args.noteId === 'string' ? args.noteId : undefined;
  const attachments = args.attachments as FinalizeAttachmentInput[] | undefined;
  if (noteId && Array.isArray(attachments) && attachments.length > 0) {
    await assertPublicNotePendingAttachmentsAllowed({
      noteId,
      pendingAttachments: attachments,
      user: { id: auth.userId },
      ip: getClientIp(c),
    });
  }
  return await finalizeAttachmentUploads({
    userId: auth.userId,
    scopes: auth.scopes,
    noteId,
    attachments,
  });
}
