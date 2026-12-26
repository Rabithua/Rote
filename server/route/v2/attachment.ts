import { Hono } from 'hono';
import {
  assertFinalizeAttachmentBatchInput,
  finalizeAttachmentBatch,
} from '../../attachments/finalizeBatch';
import { finalizeAttachmentUploads } from '../../attachments/finalizeUpload';
import { finalizeAttachmentReservation } from '../../attachments/finalizeReservation';
import {
  presignAttachmentUploads,
  refreshAttachmentUploadReservation,
} from '../../attachments/presignUpload';
import type { FinalizeAttachmentInput, PresignAttachmentInput } from '../../attachments/types';
import {
  finalizeInputIncludesVideo,
  presignInputIncludesVideo,
} from '../../attachments/uploadMedia';
import { getAttachmentUploadPolicy } from '../../attachments/uploadPolicy';
import type { User } from '../../drizzle/schema';
import { requireStorageConfig } from '../../middleware/configCheck';
import { authenticateJWT } from '../../middleware/jwtAuth';
import { assertPublicNotePendingAttachmentsAllowed } from '../../moderation/service';
import type { HonoContext, HonoVariables } from '../../types/hono';
import {
  deleteAttachment,
  deleteAttachments,
  updateAttachmentsSortOrder,
} from '../../utils/dbMethods';
import { MAX_BATCH_SIZE } from '../../utils/fileValidation';
import { createResponse, getClientIp, isValidUUID } from '../../utils/main';
import { AttachmentPresignZod } from '../../utils/zod';
import { uploadDerivedObject } from '../../resources/uploadProxy';
import { RESOURCE_ERROR_CODES, ResourcePolicyError } from '../../resources/errors';
import { cancelUploadReservation } from '../../resources/service';

const attachmentsRouter = new Hono<{ Variables: HonoVariables }>();

attachmentsRouter.put('/upload-proxy', async (c: HonoContext) => {
  try {
    await uploadDerivedObject(c.req.query('token') ?? '', c.req.raw);
    return c.body(null, 204);
  } catch (error) {
    if (error instanceof ResourcePolicyError) {
      return c.json(createResponse(null, error.code), error.status);
    }
    throw error;
  }
});

attachmentsRouter.post(
  '/reservations/:reservationId/refresh',
  authenticateJWT,
  requireStorageConfig,
  async (c: HonoContext) => {
    const user = c.get('user') as User;
    const reservationId = c.req.param('reservationId');
    if (!isValidUUID(reservationId)) throw new Error('Invalid reservation ID');
    return c.json(createResponse(await refreshAttachmentUploadReservation(user.id, reservationId)));
  }
);

attachmentsRouter.delete(
  '/reservations/:reservationId',
  authenticateJWT,
  async (c: HonoContext) => {
    const user = c.get('user') as User;
    const reservationId = c.req.param('reservationId');
    if (!isValidUUID(reservationId)) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch, 400);
    }
    await cancelUploadReservation(user.id, reservationId.toLowerCase());
    return c.json(createResponse(null), 200);
  }
);

attachmentsRouter.delete('/:id', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const id = c.req.param('id');
  if (!id || !isValidUUID(id)) throw new Error('Invalid attachment ID');

  const data = await deleteAttachment(id, user.id);
  return c.json(createResponse(data), 200);
});

attachmentsRouter.delete('/', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const { ids } = (await c.req.json()) as { ids?: string[] };
  if (!ids || ids.length === 0) throw new Error('No attachments to delete');
  if (ids.length > MAX_BATCH_SIZE) {
    throw new Error(`Maximum ${MAX_BATCH_SIZE} attachments can be deleted at once`);
  }

  const data = await deleteAttachments(
    ids.map((id) => ({ id })),
    user.id
  );
  return c.json(createResponse(data), 200);
});

attachmentsRouter.put('/sort', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const { roteId, attachmentIds } = (await c.req.json()) as {
    roteId?: string;
    attachmentIds?: string[];
  };
  if (!roteId || !isValidUUID(roteId)) throw new Error('Invalid rote ID');
  if (!attachmentIds || attachmentIds.length === 0) {
    throw new Error('Invalid attachment IDs');
  }
  if (attachmentIds.length > MAX_BATCH_SIZE) {
    throw new Error(`Maximum ${MAX_BATCH_SIZE} attachments can be sorted at once`);
  }
  for (const id of attachmentIds) {
    if (!isValidUUID(id)) throw new Error(`Invalid attachment ID: ${id}`);
  }

  const data = await updateAttachmentsSortOrder(user.id, roteId, attachmentIds);
  return c.json(createResponse(data), 200);
});

attachmentsRouter.post(
  '/finalize-batch',
  authenticateJWT,
  requireStorageConfig,
  async (c: HonoContext) => {
    const user = c.get('user') as User;
    const input: unknown = await c.req.json();
    const invalidBatch = () =>
      new ResourcePolicyError(RESOURCE_ERROR_CODES.attachmentBatchInvalid, 400);
    assertFinalizeAttachmentBatchInput(input);
    if (!isValidUUID(input.batchId)) throw invalidBatch();
    if (!isValidUUID(input.noteId)) throw invalidBatch();
    if (input.reservationId && !isValidUUID(input.reservationId)) {
      throw invalidBatch();
    }
    if (
      !Array.isArray(input.attachments) ||
      input.attachments.some(
        (attachment) => !attachment.clientId || !isValidUUID(attachment.clientId)
      )
    ) {
      throw invalidBatch();
    }
    if (
      !Array.isArray(input.order) ||
      input.order.some(
        (reference) =>
          (reference.attachmentId && !isValidUUID(reference.attachmentId)) ||
          (reference.clientId && !isValidUUID(reference.clientId))
      )
    ) {
      throw invalidBatch();
    }
    const uploadPolicy = await getAttachmentUploadPolicy(user.id);
    if (!uploadPolicy.canUploadAttachments) {
      return c.json(createResponse(null, 'capability_required:attachment.upload'), 403);
    }
    if (
      Array.isArray(input.attachments) &&
      finalizeInputIncludesVideo(input.attachments) &&
      !uploadPolicy.canUploadVideo
    ) {
      return c.json(createResponse(null, 'capability_required:attachment.video.upload'), 403);
    }
    if (Array.isArray(input.attachments) && input.attachments.length > 0) {
      await assertPublicNotePendingAttachmentsAllowed({
        noteId: input.noteId,
        pendingAttachments: input.attachments,
        user,
        ip: getClientIp(c),
      });
    }
    const result = await finalizeAttachmentBatch({
      input,
      scopes: ['video:upload'],
      userId: user.id,
    });
    return c.json(createResponse(result), 201);
  }
);

attachmentsRouter.post(
  '/presign',
  authenticateJWT,
  requireStorageConfig,
  async (c: HonoContext) => {
    const user = c.get('user') as User;
    const body = await c.req.json();
    AttachmentPresignZod.parse(body);
    const { files, browserDirectUpload } = body as PresignAttachmentInput;
    const uploadPolicy = await getAttachmentUploadPolicy(user.id);
    if (!uploadPolicy.canUploadAttachments) {
      return c.json(createResponse(null, 'capability_required:attachment.upload'), 403);
    }
    if (presignInputIncludesVideo(files) && !uploadPolicy.canUploadVideo) {
      return c.json(createResponse(null, 'capability_required:attachment.video.upload'), 403);
    }
    const result = await presignAttachmentUploads({
      browserDirectUpload,
      files,
      scopes: ['video:upload'],
      userId: user.id,
    });
    return c.json(createResponse(result), 200);
  }
);

attachmentsRouter.post(
  '/finalize',
  authenticateJWT,
  requireStorageConfig,
  async (c: HonoContext) => {
    const user = c.get('user') as User;
    const { attachments, noteId, reservationId } = (await c.req.json()) as {
      attachments?: FinalizeAttachmentInput[];
      noteId?: string;
      reservationId?: string;
    };
    if (reservationId && !isValidUUID(reservationId)) {
      throw new ResourcePolicyError(RESOURCE_ERROR_CODES.uploadManifestMismatch, 400);
    }
    const uploadPolicy = await getAttachmentUploadPolicy(user.id);
    if (!uploadPolicy.canUploadAttachments) {
      return c.json(createResponse(null, 'capability_required:attachment.upload'), 403);
    }
    if (
      Array.isArray(attachments) &&
      finalizeInputIncludesVideo(attachments) &&
      !uploadPolicy.canUploadVideo
    ) {
      return c.json(createResponse(null, 'capability_required:attachment.video.upload'), 403);
    }
    if (noteId && Array.isArray(attachments) && attachments.length > 0) {
      await assertPublicNotePendingAttachmentsAllowed({
        noteId,
        pendingAttachments: attachments,
        user,
        ip: getClientIp(c),
      });
    }
    const result = reservationId
      ? await finalizeAttachmentReservation({
          attachments: attachments ?? [],
          noteId,
          reservationId,
          scopes: ['video:upload'],
          userId: user.id,
        })
      : await finalizeAttachmentUploads({
          attachments,
          noteId,
          scopes: ['video:upload'],
          userId: user.id,
        });
    return c.json(createResponse(result), 201);
  }
);

export default attachmentsRouter;
