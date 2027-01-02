import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { attachments } from '../drizzle/schema';
import {
  collectOwnedAttachmentObjectKeys,
  enqueueStorageObjectCleanup,
  releaseStorageObjectReferences,
  transferAttachmentStorageObjectsInTransaction,
} from '../resources/service';
import { DATABASE_ERROR_CODES, DatabaseError } from '../utils/dbMethods/common';

export type ProfileMediaUpdateInput = {
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  cover?: string | null;
  coverAttachmentId?: string | null;
};

export type ProfileMediaValues = {
  avatar: string | null;
  cover: string | null;
};

export type ProfileMediaLifecycleOptions = {
  donorUserId?: string;
  allowedKeyOwnerIds?: readonly string[];
};

type ProfileAttachment = Pick<
  typeof attachments.$inferSelect,
  'id' | 'url' | 'compressUrl' | 'details'
> & {
  userid?: string | null;
};

type ResolvedProfileMediaUpdate = {
  avatar?: string | null;
  cover?: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function profileAttachmentUrl(attachment: ProfileAttachment): string {
  return attachment.compressUrl || attachment.url;
}

export function attachmentMatchesUrl(
  attachment: ProfileAttachment,
  url: string | null | undefined
): boolean {
  return Boolean(url && (attachment.url === url || attachment.compressUrl === url));
}

export function profileReferencesAttachment(
  profile: ProfileMediaValues,
  attachment: ProfileAttachment
): boolean {
  return (
    attachmentMatchesUrl(attachment, profile.avatar) ||
    attachmentMatchesUrl(attachment, profile.cover)
  );
}

export function resolveProfileAttachmentUrl(
  field: 'avatar' | 'cover',
  attachment: ProfileAttachment,
  submittedUrl: string | null | undefined
): string {
  if (submittedUrl !== undefined && !attachmentMatchesUrl(attachment, submittedUrl)) {
    throw new DatabaseError(
      `${field} URL does not match the supplied attachment`,
      undefined,
      DATABASE_ERROR_CODES.attachmentUrlMismatch
    );
  }
  return profileAttachmentUrl(attachment);
}

async function resolveAttachmentUrl(
  transaction: any,
  userId: string,
  field: 'avatar' | 'cover',
  attachmentId: string,
  submittedUrl: string | null | undefined,
  donorUserId?: string
): Promise<string> {
  if (!UUID_PATTERN.test(attachmentId)) {
    throw new DatabaseError(
      `Invalid ${field} attachment`,
      undefined,
      DATABASE_ERROR_CODES.invalidAttachment
    );
  }
  const hasDonor = Boolean(donorUserId && donorUserId !== userId);
  const ownerCondition = hasDonor
    ? inArray(attachments.userid, [userId, donorUserId!])
    : eq(attachments.userid, userId);

  const [attachment] = (await transaction
    .select({
      id: attachments.id,
      userid: attachments.userid,
      url: attachments.url,
      compressUrl: attachments.compressUrl,
      details: attachments.details,
    })
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), ownerCondition, isNull(attachments.roteid)))
    .limit(1)
    .for('update')) as ProfileAttachment[];

  if (!attachment) {
    throw new DatabaseError(
      `Invalid ${field} attachment`,
      undefined,
      DATABASE_ERROR_CODES.invalidAttachment
    );
  }

  const resolvedUrl = resolveProfileAttachmentUrl(field, attachment, submittedUrl);

  if (hasDonor && attachment.userid === donorUserId) {
    await transaction
      .update(attachments)
      .set({ userid: userId, updatedAt: new Date() })
      .where(
        and(
          eq(attachments.id, attachment.id),
          eq(attachments.userid, donorUserId!),
          isNull(attachments.roteid)
        )
      );
    const donorKeys = collectOwnedAttachmentObjectKeys(attachment.details, donorUserId!);
    await transferAttachmentStorageObjectsInTransaction(
      transaction,
      donorUserId!,
      userId,
      donorKeys
    );
  }

  return resolvedUrl;
}

export async function resolveProfileMediaUpdate(
  transaction: any,
  userId: string,
  input: ProfileMediaUpdateInput,
  options?: Pick<ProfileMediaLifecycleOptions, 'donorUserId'>
): Promise<ResolvedProfileMediaUpdate> {
  const resolved: ResolvedProfileMediaUpdate = {};

  if (input.avatarAttachmentId) {
    resolved.avatar = await resolveAttachmentUrl(
      transaction,
      userId,
      'avatar',
      input.avatarAttachmentId,
      input.avatar,
      options?.donorUserId
    );
  } else if (input.avatar !== undefined) {
    resolved.avatar = input.avatar || null;
  }

  if (input.coverAttachmentId) {
    resolved.cover = await resolveAttachmentUrl(
      transaction,
      userId,
      'cover',
      input.coverAttachmentId,
      input.cover,
      options?.donorUserId
    );
  } else if (input.cover !== undefined) {
    resolved.cover = input.cover || null;
  }

  return resolved;
}

export async function releaseReplacedProfileAttachments(
  transaction: any,
  userId: string,
  previous: ProfileMediaValues,
  current: ProfileMediaValues,
  options?: Pick<ProfileMediaLifecycleOptions, 'allowedKeyOwnerIds'>
): Promise<number> {
  const replacedUrls = [previous.avatar, previous.cover].filter((url): url is string =>
    Boolean(url)
  );
  if (replacedUrls.length === 0) return 0;

  const candidates = (await transaction
    .select({
      id: attachments.id,
      url: attachments.url,
      compressUrl: attachments.compressUrl,
      details: attachments.details,
    })
    .from(attachments)
    .where(
      and(
        eq(attachments.userid, userId),
        isNull(attachments.roteid),
        or(inArray(attachments.url, replacedUrls), inArray(attachments.compressUrl, replacedUrls))
      )
    )
    .for('update')) as ProfileAttachment[];

  const removable = candidates.filter(
    (attachment) => !profileReferencesAttachment(current, attachment)
  );
  if (removable.length === 0) return 0;

  const keyOwnerIds =
    options?.allowedKeyOwnerIds && options.allowedKeyOwnerIds.length > 0
      ? options.allowedKeyOwnerIds
      : [userId];
  const objectKeys = removable.flatMap((attachment) =>
    collectOwnedAttachmentObjectKeys(attachment.details, keyOwnerIds)
  );
  const trackedKeys = new Set(
    await releaseStorageObjectReferences(userId, objectKeys, transaction)
  );
  await enqueueStorageObjectCleanup(
    transaction,
    objectKeys.filter((key) => !trackedKeys.has(key))
  );
  await transaction.delete(attachments).where(
    and(
      eq(attachments.userid, userId),
      isNull(attachments.roteid),
      inArray(
        attachments.id,
        removable.map((attachment) => attachment.id)
      )
    )
  );
  return removable.length;
}
