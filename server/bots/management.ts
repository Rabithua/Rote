import { and, count, desc, eq, inArray } from 'drizzle-orm';
import {
  bots,
  userBotSubscriptions,
  userOpenKeys,
  userSettings,
  users,
  type BotStatus,
  type BotVisibility,
} from '../drizzle/schema';
import { deleteEmbeddingsForOwner } from '../embeddings/queue';
import { resolveProfileMediaUpdate } from '../profile/mediaLifecycle';
import { prepareAccountResourceDeletion } from '../resources/service';
import { getMyOpenKeysWithStats, getOpenKeyUsageLogs } from '../utils/dbMethods/apikey';
import { DATABASE_ERROR_CODES, DatabaseError } from '../utils/dbMethods/common';
import { updateUserProfileInTransaction } from '../utils/dbMethods/userProfile';
import db from '../utils/drizzle';
import {
  assertBotOwnedBy,
  countOwnedBots,
  DEFAULT_BOT_OPENKEY_PERMISSIONS,
  fetchLatestPublicNoteTimestamps,
  findBotRecordByActorId,
} from './repository';
import { BOT_ERROR_CODES, BotError, type ManagedBotItem } from './types';

export function translateBotProfileMutationError(error: unknown): never {
  if (error instanceof BotError) throw error;
  if (error instanceof DatabaseError) {
    if (error.code === DATABASE_ERROR_CODES.usernameAlreadyExists) {
      throw new BotError(BOT_ERROR_CODES.botUsernameUnavailable, 'Username already exists', 409);
    }
    if (
      error.code === DATABASE_ERROR_CODES.invalidAttachment ||
      error.code === DATABASE_ERROR_CODES.attachmentUrlMismatch
    ) {
      throw new BotError(BOT_ERROR_CODES.botInvalidAttachment, error.message, 400);
    }
  }
  const errObj = error as {
    code?: unknown;
    cause?: { code?: unknown };
    originalError?: { code?: unknown };
  } | null;
  if (
    errObj?.code === '23505' ||
    errObj?.cause?.code === '23505' ||
    errObj?.originalError?.code === '23505'
  ) {
    throw new BotError(BOT_ERROR_CODES.botUsernameUnavailable, 'Username already exists', 409);
  }
  throw error;
}

export async function listOwnedBotsForUser(ownerId: string): Promise<ManagedBotItem[]> {
  const rows = await db
    .select({
      botId: bots.actorUserId,
      username: users.username,
      nickname: users.nickname,
      avatar: users.avatar,
      cover: users.cover,
      description: users.description,
      visibility: bots.visibility,
      status: bots.status,
      adminDisabled: bots.adminDisabled,
      official: bots.official,
      semanticIndexEnabled: bots.semanticIndexEnabled,
      createdAt: bots.createdAt,
      updatedAt: bots.updatedAt,
    })
    .from(bots)
    .innerJoin(users, eq(users.id, bots.actorUserId))
    .where(eq(bots.ownerId, ownerId))
    .orderBy(desc(bots.createdAt));

  if (rows.length === 0) return [];

  const botIds = rows.map((r) => r.botId);
  const [latestMap, openKeyCounts] = await Promise.all([
    fetchLatestPublicNoteTimestamps(botIds),
    db
      .select({
        userid: userOpenKeys.userid,
        value: count(),
      })
      .from(userOpenKeys)
      .where(inArray(userOpenKeys.userid, botIds))
      .groupBy(userOpenKeys.userid),
  ]);

  const keyCountMap = new Map(openKeyCounts.map((row) => [row.userid, Number(row.value)]));

  return rows.map((row) => ({
    botId: row.botId,
    username: row.username,
    nickname: row.nickname,
    avatar: row.avatar,
    cover: row.cover,
    description: row.description,
    visibility: row.visibility,
    status: row.status,
    adminDisabled: row.adminDisabled,
    official: row.official,
    semanticIndexEnabled: row.semanticIndexEnabled,
    latestNoteAt: latestMap.get(row.botId)?.toISOString() ?? null,
    openKeyCount: keyCountMap.get(row.botId) ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function createManagedBotRecord(params: {
  ownerId: string;
  username: string;
  nickname: string;
  description?: string | null;
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  cover?: string | null;
  coverAttachmentId?: string | null;
  visibility?: BotVisibility;
  maxBots?: number | null;
  autoSubscribeOwner?: boolean;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [lockedOwner] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, params.ownerId))
        .limit(1)
        .for('update');
      if (!lockedOwner) {
        throw new BotError(BOT_ERROR_CODES.botOwnershipRequired, 'Owner not found', 403);
      }

      if (params.maxBots !== null && params.maxBots !== undefined) {
        const currentCount = await countOwnedBots(params.ownerId, tx);
        if (currentCount >= params.maxBots) {
          throw new BotError(
            BOT_ERROR_CODES.botLimitReached,
            `Bot limit reached (${params.maxBots})`,
            409
          );
        }
      }

      let [actor] = await tx
        .insert(users)
        .values({
          username: params.username,
          nickname: params.nickname,
          description: params.description ?? null,
          avatar: params.avatarAttachmentId ? null : (params.avatar ?? null),
          cover: params.coverAttachmentId ? null : (params.cover ?? null),
          email: null,
          emailVerified: false,
          passwordhash: null,
          salt: null,
          role: 'user',
          accountType: 'bot',
        })
        .returning();

      if (params.avatarAttachmentId || params.coverAttachmentId) {
        const resolvedMedia = await resolveProfileMediaUpdate(
          tx,
          actor.id,
          {
            avatar: params.avatar,
            avatarAttachmentId: params.avatarAttachmentId,
            cover: params.cover,
            coverAttachmentId: params.coverAttachmentId,
          },
          { donorUserId: params.ownerId }
        );
        const mediaPatch: Partial<{ avatar: string | null; cover: string | null }> = {};
        if (resolvedMedia.avatar !== undefined) mediaPatch.avatar = resolvedMedia.avatar;
        if (resolvedMedia.cover !== undefined) mediaPatch.cover = resolvedMedia.cover;
        if (Object.keys(mediaPatch).length > 0) {
          [actor] = await tx
            .update(users)
            .set(mediaPatch)
            .where(eq(users.id, actor.id))
            .returning();
        }
      }

      await tx.insert(userSettings).values({
        userid: actor.id,
        darkmode: false,
        allowExplore: false,
      });

      const [bot] = await tx
        .insert(bots)
        .values({
          actorUserId: actor.id,
          ownerId: params.ownerId,
          visibility: params.visibility ?? 'unlisted',
          status: 'active',
          adminDisabled: false,
          official: false,
          semanticIndexEnabled: false,
        })
        .returning();

      const [initialOpenKey] = await tx
        .insert(userOpenKeys)
        .values({
          userid: actor.id,
          permissions: DEFAULT_BOT_OPENKEY_PERMISSIONS,
        })
        .returning();

      if (params.autoSubscribeOwner !== false) {
        await tx
          .insert(userBotSubscriptions)
          .values({
            subscriberId: params.ownerId,
            botUserId: actor.id,
            lastReadAt: new Date(),
          })
          .onConflictDoNothing();
      }

      return {
        bot: {
          botId: actor.id,
          username: actor.username,
          nickname: actor.nickname,
          avatar: actor.avatar,
          cover: actor.cover,
          description: actor.description,
          visibility: bot.visibility,
          status: bot.status,
          adminDisabled: bot.adminDisabled,
          official: bot.official,
          semanticIndexEnabled: bot.semanticIndexEnabled,
          latestNoteAt: null,
          openKeyCount: 1,
          createdAt: bot.createdAt.toISOString(),
          updatedAt: bot.updatedAt.toISOString(),
        } satisfies ManagedBotItem,
        openKey: initialOpenKey,
      };
    });
  } catch (error: unknown) {
    translateBotProfileMutationError(error);
  }
}

export async function updateManagedBotRecord(params: {
  botId: string;
  ownerId: string;
  username?: string;
  nickname?: string | null;
  description?: string | null;
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  cover?: string | null;
  coverAttachmentId?: string | null;
  visibility?: BotVisibility;
  status?: BotStatus;
}): Promise<ManagedBotItem> {
  const hasProfileChange =
    params.username !== undefined ||
    params.nickname !== undefined ||
    params.description !== undefined ||
    params.avatar !== undefined ||
    params.avatarAttachmentId !== undefined ||
    params.cover !== undefined ||
    params.coverAttachmentId !== undefined;

  let shouldPurgeEmbeddings = false;

  try {
    await db.transaction(async (tx) => {
      const existingBot = await assertBotOwnedBy(params.botId, params.ownerId, tx, true);
      if (existingBot.adminDisabled && params.status === 'active') {
        throw new BotError(
          BOT_ERROR_CODES.botSuspended,
          'This bot has been suspended by an administrator',
          403
        );
      }

      if (hasProfileChange) {
        await updateUserProfileInTransaction(
          tx,
          params.botId,
          {
            username: params.username,
            nickname: params.nickname,
            description: params.description,
            avatar: params.avatar,
            avatarAttachmentId: params.avatarAttachmentId,
            cover: params.cover,
            coverAttachmentId: params.coverAttachmentId,
          },
          {
            donorUserId: params.ownerId,
            allowedKeyOwnerIds: [params.botId, params.ownerId],
          }
        );
      }

      const botUpdates: Partial<{
        visibility: BotVisibility;
        status: BotStatus;
        updatedAt: Date;
      }> = {};
      if (params.visibility !== undefined) botUpdates.visibility = params.visibility;
      if (params.status !== undefined) botUpdates.status = params.status;
      if (Object.keys(botUpdates).length > 0) {
        botUpdates.updatedAt = new Date();
        const [updatedBot] = await tx
          .update(bots)
          .set(botUpdates)
          .where(eq(bots.actorUserId, params.botId))
          .returning();
        if (
          updatedBot &&
          (updatedBot.status !== 'active' ||
            updatedBot.adminDisabled ||
            updatedBot.visibility !== 'public')
        ) {
          shouldPurgeEmbeddings = true;
        }
      }
    });
  } catch (error: unknown) {
    translateBotProfileMutationError(error);
  }

  if (shouldPurgeEmbeddings) {
    await deleteEmbeddingsForOwner(params.botId);
  }

  const owned = await listOwnedBotsForUser(params.ownerId);
  const updated = owned.find((item) => item.botId === params.botId);
  if (!updated) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  return updated;
}

export async function deleteManagedBotRecord(botId: string, ownerId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await assertBotOwnedBy(botId, ownerId, tx, true);
    await prepareAccountResourceDeletion(botId, tx);
    await tx.delete(users).where(and(eq(users.id, botId), eq(users.accountType, 'bot')));
  });
}

export async function listBotOpenKeysForOwner(botId: string, ownerId: string) {
  await assertBotOwnedBy(botId, ownerId);
  return getMyOpenKeysWithStats(botId);
}

export async function createBotOpenKeyForOwner(
  botId: string,
  ownerId: string,
  permissions?: string[]
) {
  await assertBotOwnedBy(botId, ownerId);
  const [created] = await db
    .insert(userOpenKeys)
    .values({
      userid: botId,
      permissions:
        permissions && permissions.length > 0 ? permissions : DEFAULT_BOT_OPENKEY_PERMISSIONS,
    })
    .returning();
  return created;
}

export async function updateBotOpenKeyForOwner(
  botId: string,
  ownerId: string,
  keyId: string,
  permissions: string[]
) {
  await assertBotOwnedBy(botId, ownerId);
  const [updated] = await db
    .update(userOpenKeys)
    .set({ permissions, updatedAt: new Date() })
    .where(and(eq(userOpenKeys.id, keyId), eq(userOpenKeys.userid, botId)))
    .returning();
  if (!updated) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'OpenKey not found', 404);
  }
  const withStats = (await getMyOpenKeysWithStats(botId)) as Array<{ id: string }>;
  return withStats.find((item) => item.id === keyId) ?? updated;
}

export async function getBotOpenKeyLogsForOwner(
  botId: string,
  ownerId: string,
  keyId: string,
  limit = 50,
  skip = 0
) {
  await assertBotOwnedBy(botId, ownerId);
  const [existing] = await db
    .select({ id: userOpenKeys.id })
    .from(userOpenKeys)
    .where(and(eq(userOpenKeys.id, keyId), eq(userOpenKeys.userid, botId)))
    .limit(1);
  if (!existing) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'OpenKey not found', 404);
  }
  return getOpenKeyUsageLogs(keyId, limit, skip);
}

export async function deleteBotOpenKeyForOwner(botId: string, ownerId: string, keyId: string) {
  await assertBotOwnedBy(botId, ownerId);
  const [deleted] = await db
    .delete(userOpenKeys)
    .where(and(eq(userOpenKeys.id, keyId), eq(userOpenKeys.userid, botId)))
    .returning();
  if (!deleted) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'OpenKey not found', 404);
  }
  return deleted;
}

export async function updateBotByAdmin(
  botId: string,
  updates: {
    official?: boolean;
    adminDisabled?: boolean;
    semanticIndexEnabled?: boolean;
  }
) {
  const existing = await findBotRecordByActorId(botId);
  if (!existing) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  const patch: Partial<{
    official: boolean;
    adminDisabled: boolean;
    semanticIndexEnabled: boolean;
    updatedAt: Date;
  }> = { updatedAt: new Date() };
  if (updates.official !== undefined) patch.official = updates.official;
  if (updates.adminDisabled !== undefined) patch.adminDisabled = updates.adminDisabled;
  if (updates.semanticIndexEnabled !== undefined) {
    patch.semanticIndexEnabled = updates.semanticIndexEnabled;
  }

  const [updated] = await db.update(bots).set(patch).where(eq(bots.actorUserId, botId)).returning();

  if (updated && (updated.adminDisabled || !updated.semanticIndexEnabled)) {
    await deleteEmbeddingsForOwner(botId);
  }

  return updated;
}
