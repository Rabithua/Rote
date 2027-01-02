import { and, count, desc, eq, inArray, max, sql } from 'drizzle-orm';
import {
  bots,
  resourceStorageAccounts,
  rotes,
  userBotSubscriptions,
  userOAuthBindings,
  userOpenKeys,
  userPasskeys,
  userSettings,
  users,
  type Bot,
  type BotStatus,
  type BotVisibility,
} from '../drizzle/schema';
import { alias } from 'drizzle-orm/pg-core';
import db from '../utils/drizzle';
import { getMyOpenKeysWithStats, getOpenKeyUsageLogs } from '../utils/dbMethods/apikey';
import { findRotesByIds } from '../utils/dbMethods/note';
import { hasBlockInEitherDirection, subjectIsVisibleToViewer } from '../utils/dbMethods/userBlock';
import { editMyProfile } from '../utils/dbMethods/userProfile';
import {
  canViewerAccessBotProfile,
  canViewerSubscribeBot,
  hasBotUnreadNotes,
  resolveBotReadCursor,
  sortSubscribedBots,
} from './policy';
import {
  BOT_ERROR_CODES,
  BotError,
  type DiscoverableBotItem,
  type ManagedBotItem,
  type PublicBotMetadata,
  type SubscribedBotItem,
  type SubscribedBotsResponse,
} from './types';

const DEFAULT_BOT_OPENKEY_PERMISSIONS = [
  'SENDROTE',
  'GETROTE',
  'EDITROTE',
  'DELETEROTE',
  'UPLOADATTACHMENT',
];

export async function findBotRecordByActorId(actorUserId: string): Promise<Bot | null> {
  const [bot] = await db.select().from(bots).where(eq(bots.actorUserId, actorUserId)).limit(1);
  return bot ?? null;
}

export async function resolveBotOwnerId(
  executor: Pick<typeof db, 'select'>,
  userId: string
): Promise<string | null> {
  const [bot] = await executor
    .select({ ownerId: bots.ownerId })
    .from(bots)
    .where(eq(bots.actorUserId, userId))
    .limit(1);
  return bot?.ownerId ?? null;
}

export async function countOwnedBots(ownerId: string): Promise<number> {
  const [row] = await db.select({ value: count() }).from(bots).where(eq(bots.ownerId, ownerId));
  return Number(row?.value ?? 0);
}

export async function getPublicBotMetadataForActor(
  actorUserId: string,
  viewerId?: string
): Promise<{ bot: Bot; metadata: PublicBotMetadata } | null> {
  const ownerUser = alias(users, 'bot_owner');
  const [row] = await db
    .select({
      bot: bots,
      ownerUsername: ownerUser.username,
      ownerNickname: ownerUser.nickname,
      ownerAvatar: ownerUser.avatar,
    })
    .from(bots)
    .innerJoin(ownerUser, eq(ownerUser.id, bots.ownerId))
    .where(eq(bots.actorUserId, actorUserId))
    .limit(1);

  if (!row) return null;

  let viewerHasSubscribed: boolean | undefined;
  if (viewerId) {
    const [sub] = await db
      .select({ botUserId: userBotSubscriptions.botUserId })
      .from(userBotSubscriptions)
      .where(
        and(
          eq(userBotSubscriptions.subscriberId, viewerId),
          eq(userBotSubscriptions.botUserId, actorUserId)
        )
      )
      .limit(1);
    viewerHasSubscribed = Boolean(sub);
  }

  return {
    bot: row.bot,
    metadata: {
      visibility: row.bot.visibility,
      status: row.bot.status,
      official: row.bot.official,
      owner: {
        username: row.ownerUsername,
        nickname: row.ownerNickname,
        avatar: row.ownerAvatar,
      },
      ...(viewerHasSubscribed !== undefined ? { viewerHasSubscribed } : {}),
    },
  };
}

async function fetchLatestPublicNoteTimestamps(
  botIds: readonly string[]
): Promise<Map<string, Date>> {
  const latestMap = new Map<string, Date>();
  if (botIds.length === 0) return latestMap;

  const rows = await db
    .select({
      authorId: rotes.authorid,
      latestNoteAt: max(rotes.createdAt),
    })
    .from(rotes)
    .where(
      and(
        inArray(rotes.authorid, [...botIds]),
        eq(rotes.state, 'public'),
        eq(rotes.archived, false)
      )
    )
    .groupBy(rotes.authorid);

  for (const row of rows) {
    if (row.latestNoteAt) {
      latestMap.set(row.authorId, new Date(row.latestNoteAt));
    }
  }
  return latestMap;
}

export async function listSubscribedBotsForUser(
  subscriberId: string
): Promise<SubscribedBotsResponse> {
  const visible = subjectIsVisibleToViewer(bots.actorUserId, subscriberId);
  const whereConditions = [
    eq(userBotSubscriptions.subscriberId, subscriberId),
    eq(bots.status, 'active'),
    eq(users.accountType, 'bot'),
  ];
  if (visible) whereConditions.push(visible);

  const rows = await db
    .select({
      botId: bots.actorUserId,
      ownerId: bots.ownerId,
      visibility: bots.visibility,
      status: bots.status,
      official: bots.official,
      username: users.username,
      nickname: users.nickname,
      avatar: users.avatar,
      description: users.description,
      lastReadAt: userBotSubscriptions.lastReadAt,
      subscribedAt: userBotSubscriptions.createdAt,
    })
    .from(userBotSubscriptions)
    .innerJoin(bots, eq(bots.actorUserId, userBotSubscriptions.botUserId))
    .innerJoin(users, eq(users.id, bots.actorUserId))
    .where(and(...whereConditions));

  const accessibleRows = rows.filter((row) =>
    canViewerAccessBotProfile(
      { ownerId: row.ownerId, visibility: row.visibility, status: row.status },
      subscriberId
    )
  );

  const latestMap = await fetchLatestPublicNoteTimestamps(accessibleRows.map((r) => r.botId));

  const items: SubscribedBotItem[] = accessibleRows.map((row) => {
    const latestNoteAt = latestMap.get(row.botId) ?? null;
    const hasUnread = hasBotUnreadNotes(latestNoteAt, row.lastReadAt);
    return {
      botId: row.botId,
      username: row.username,
      nickname: row.nickname,
      avatar: row.avatar,
      description: row.description,
      official: row.official,
      visibility: row.visibility,
      latestNoteAt: latestNoteAt ? latestNoteAt.toISOString() : null,
      lastReadAt: row.lastReadAt ? row.lastReadAt.toISOString() : null,
      hasUnread,
      subscribedAt: row.subscribedAt.toISOString(),
    };
  });

  const sorted = sortSubscribedBots(items);
  const unreadBotCount = sorted.filter((item) => item.hasUnread).length;

  return {
    items: sorted,
    unreadBotCount,
    totalSubscribedCount: sorted.length,
  };
}

export async function subscribeBotForUser(subscriberId: string, botUserId: string) {
  const bot = await findBotRecordByActorId(botUserId);
  if (!bot) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  if (!canViewerSubscribeBot(bot, subscriberId)) {
    throw new BotError(
      BOT_ERROR_CODES.botNotSubscribable,
      'This bot cannot be subscribed to',
      bot.visibility === 'owner_only' ? 404 : 403
    );
  }
  if (await hasBlockInEitherDirection(subscriberId, botUserId)) {
    throw new BotError(
      BOT_ERROR_CODES.botNotSubscribable,
      'Cannot subscribe to a blocked bot',
      403
    );
  }

  const latestMap = await fetchLatestPublicNoteTimestamps([botUserId]);
  const initialReadAt = latestMap.get(botUserId) ?? new Date();

  await db
    .insert(userBotSubscriptions)
    .values({
      subscriberId,
      botUserId,
      lastReadAt: initialReadAt,
    })
    .onConflictDoNothing({
      target: [userBotSubscriptions.subscriberId, userBotSubscriptions.botUserId],
    });

  return { subscribed: true, botId: botUserId };
}

export async function unsubscribeBotForUser(subscriberId: string, botUserId: string) {
  await db
    .delete(userBotSubscriptions)
    .where(
      and(
        eq(userBotSubscriptions.subscriberId, subscriberId),
        eq(userBotSubscriptions.botUserId, botUserId)
      )
    );
  return { subscribed: false, botId: botUserId };
}

export async function markBotReadForUser(
  subscriberId: string,
  botUserId: string,
  requestedReadUpTo?: Date | null
): Promise<{ botId: string; lastReadAt: string | null }> {
  const [sub] = await db
    .select({
      lastReadAt: userBotSubscriptions.lastReadAt,
    })
    .from(userBotSubscriptions)
    .where(
      and(
        eq(userBotSubscriptions.subscriberId, subscriberId),
        eq(userBotSubscriptions.botUserId, botUserId)
      )
    )
    .limit(1);

  if (!sub) {
    return { botId: botUserId, lastReadAt: null };
  }

  const latestMap = await fetchLatestPublicNoteTimestamps([botUserId]);
  const latestNoteAt = latestMap.get(botUserId) ?? null;
  const nextReadAt = resolveBotReadCursor({
    latestNoteAt,
    currentLastReadAt: sub.lastReadAt,
    requestedReadUpTo,
  });

  if (nextReadAt && (!sub.lastReadAt || nextReadAt.getTime() > sub.lastReadAt.getTime())) {
    await db
      .update(userBotSubscriptions)
      .set({ lastReadAt: nextReadAt })
      .where(
        and(
          eq(userBotSubscriptions.subscriberId, subscriberId),
          eq(userBotSubscriptions.botUserId, botUserId)
        )
      );
  }

  return {
    botId: botUserId,
    lastReadAt: nextReadAt ? nextReadAt.toISOString() : null,
  };
}

export async function markBotsReadBatchForUser(
  subscriberId: string,
  botIds: readonly string[]
): Promise<{ updatedCount: number }> {
  const uniqueIds = [...new Set(botIds)];
  if (uniqueIds.length === 0) return { updatedCount: 0 };

  const subs = await db
    .select({
      botUserId: userBotSubscriptions.botUserId,
      lastReadAt: userBotSubscriptions.lastReadAt,
    })
    .from(userBotSubscriptions)
    .where(
      and(
        eq(userBotSubscriptions.subscriberId, subscriberId),
        inArray(userBotSubscriptions.botUserId, uniqueIds)
      )
    );

  if (subs.length === 0) return { updatedCount: 0 };

  const latestMap = await fetchLatestPublicNoteTimestamps(subs.map((s) => s.botUserId));
  let updatedCount = 0;

  await db.transaction(async (tx) => {
    for (const sub of subs) {
      const latestNoteAt = latestMap.get(sub.botUserId) ?? null;
      const nextReadAt = resolveBotReadCursor({
        latestNoteAt,
        currentLastReadAt: sub.lastReadAt,
      });
      if (nextReadAt && (!sub.lastReadAt || nextReadAt.getTime() > sub.lastReadAt.getTime())) {
        await tx
          .update(userBotSubscriptions)
          .set({ lastReadAt: nextReadAt })
          .where(
            and(
              eq(userBotSubscriptions.subscriberId, subscriberId),
              eq(userBotSubscriptions.botUserId, sub.botUserId)
            )
          );
        updatedCount += 1;
      }
    }
  });

  return { updatedCount };
}

export async function findUnreadDigestNotesForUser(params: {
  subscriberId: string;
  botIds?: readonly string[];
  skip?: number;
  limit?: number;
}): Promise<any[]> {
  const { subscriberId, skip = 0, limit = 20 } = params;
  const subscribed = await listSubscribedBotsForUser(subscriberId);
  const allowedIds = new Set(subscribed.items.map((item) => item.botId));

  let targetBotIds: string[];
  if (params.botIds && params.botIds.length > 0) {
    targetBotIds = [...new Set(params.botIds)].filter((id) => allowedIds.has(id));
  } else {
    const unreadIds = subscribed.items.filter((item) => item.hasUnread).map((item) => item.botId);
    targetBotIds = unreadIds.length > 0 ? unreadIds : subscribed.items.map((item) => item.botId);
  }

  if (targetBotIds.length === 0) return [];

  const rows = await db
    .select({ id: rotes.id })
    .from(rotes)
    .where(
      and(
        inArray(rotes.authorid, targetBotIds),
        eq(rotes.state, 'public'),
        eq(rotes.archived, false)
      )
    )
    .orderBy(desc(rotes.createdAt), desc(rotes.id))
    .offset(skip)
    .limit(limit);

  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const hydrated = await findRotesByIds(ids, subscriberId);
  const byId = new Map(hydrated.map((note) => [note.id, note]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

export async function listDiscoverableBotsForUser(params: {
  viewerId: string;
  skip?: number;
  limit?: number;
}): Promise<DiscoverableBotItem[]> {
  const { viewerId, skip = 0, limit = 50 } = params;
  const ownerUser = alias(users, 'discover_bot_owner');
  const visible = subjectIsVisibleToViewer(bots.actorUserId, viewerId);

  const conditions = [
    eq(bots.status, 'active'),
    eq(bots.visibility, 'public'),
    eq(users.accountType, 'bot'),
  ];
  if (visible) conditions.push(visible);

  const rows = await db
    .select({
      botId: bots.actorUserId,
      username: users.username,
      nickname: users.nickname,
      avatar: users.avatar,
      description: users.description,
      official: bots.official,
      visibility: bots.visibility,
      createdAt: bots.createdAt,
      ownerUsername: ownerUser.username,
      ownerNickname: ownerUser.nickname,
      ownerAvatar: ownerUser.avatar,
    })
    .from(bots)
    .innerJoin(users, eq(users.id, bots.actorUserId))
    .innerJoin(ownerUser, eq(ownerUser.id, bots.ownerId))
    .where(and(...conditions))
    .orderBy(desc(bots.official), desc(bots.createdAt))
    .offset(skip)
    .limit(limit);

  if (rows.length === 0) return [];

  const botIds = rows.map((r) => r.botId);
  const [latestMap, subRows] = await Promise.all([
    fetchLatestPublicNoteTimestamps(botIds),
    db
      .select({ botUserId: userBotSubscriptions.botUserId })
      .from(userBotSubscriptions)
      .where(
        and(
          eq(userBotSubscriptions.subscriberId, viewerId),
          inArray(userBotSubscriptions.botUserId, botIds)
        )
      ),
  ]);

  const subscribedSet = new Set(subRows.map((s) => s.botUserId));

  const items: DiscoverableBotItem[] = rows.map((row) => {
    const latestNoteAt = latestMap.get(row.botId) ?? null;
    return {
      botId: row.botId,
      username: row.username,
      nickname: row.nickname,
      avatar: row.avatar,
      description: row.description,
      official: row.official,
      visibility: row.visibility,
      owner: {
        username: row.ownerUsername,
        nickname: row.ownerNickname,
        avatar: row.ownerAvatar,
      },
      latestNoteAt: latestNoteAt ? latestNoteAt.toISOString() : null,
      viewerHasSubscribed: subscribedSet.has(row.botId),
    };
  });

  // Official first, then most recently active
  return items.sort((a, b) => {
    if (a.official !== b.official) return a.official ? -1 : 1;
    const aLatest = a.latestNoteAt ? Date.parse(a.latestNoteAt) : 0;
    const bLatest = b.latestNoteAt ? Date.parse(b.latestNoteAt) : 0;
    return bLatest - aLatest;
  });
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
  cover?: string | null;
  visibility?: BotVisibility;
  autoSubscribeOwner?: boolean;
}) {
  try {
    return await db.transaction(async (tx) => {
      const [actor] = await tx
        .insert(users)
        .values({
          username: params.username,
          nickname: params.nickname,
          description: params.description ?? null,
          avatar: params.avatar ?? null,
          cover: params.cover ?? null,
          email: null,
          emailVerified: false,
          passwordhash: null,
          salt: null,
          role: 'user',
          accountType: 'bot',
        })
        .returning();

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
  } catch (error: any) {
    const constraintError = error?.cause || error;
    if (constraintError?.code === '23505') {
      throw new BotError(BOT_ERROR_CODES.botUsernameUnavailable, 'Username already exists', 409);
    }
    throw error;
  }
}

export async function assertBotOwnedBy(botId: string, ownerId: string): Promise<Bot> {
  const bot = await findBotRecordByActorId(botId);
  if (!bot) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  if (bot.ownerId !== ownerId) {
    throw new BotError(BOT_ERROR_CODES.botOwnershipRequired, 'Bot ownership required', 403);
  }
  return bot;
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
  await assertBotOwnedBy(params.botId, params.ownerId);

  const hasProfileChange =
    params.username !== undefined ||
    params.nickname !== undefined ||
    params.description !== undefined ||
    params.avatar !== undefined ||
    params.avatarAttachmentId !== undefined ||
    params.cover !== undefined ||
    params.coverAttachmentId !== undefined;

  if (hasProfileChange) {
    try {
      await editMyProfile(params.botId, {
        username: params.username,
        nickname: params.nickname,
        description: params.description,
        avatar: params.avatar,
        avatarAttachmentId: params.avatarAttachmentId,
        cover: params.cover,
        coverAttachmentId: params.coverAttachmentId,
      });
    } catch (error: any) {
      if (String(error?.message).includes('Username already exists')) {
        throw new BotError(BOT_ERROR_CODES.botUsernameUnavailable, 'Username already exists', 409);
      }
      throw error;
    }
  }

  const botUpdates: Partial<{ visibility: BotVisibility; status: BotStatus; updatedAt: Date }> = {};
  if (params.visibility !== undefined) botUpdates.visibility = params.visibility;
  if (params.status !== undefined) botUpdates.status = params.status;
  if (Object.keys(botUpdates).length > 0) {
    botUpdates.updatedAt = new Date();
    await db.update(bots).set(botUpdates).where(eq(bots.actorUserId, params.botId));
  }

  const owned = await listOwnedBotsForUser(params.ownerId);
  const updated = owned.find((item) => item.botId === params.botId);
  if (!updated) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  return updated;
}

export async function deleteManagedBotRecord(botId: string, ownerId: string): Promise<void> {
  await assertBotOwnedBy(botId, ownerId);
  await db.delete(users).where(and(eq(users.id, botId), eq(users.accountType, 'bot')));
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
    status?: BotStatus;
    semanticIndexEnabled?: boolean;
  }
) {
  const existing = await findBotRecordByActorId(botId);
  if (!existing) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  const patch: Partial<{
    official: boolean;
    status: BotStatus;
    semanticIndexEnabled: boolean;
    updatedAt: Date;
  }> = { updatedAt: new Date() };
  if (updates.official !== undefined) patch.official = updates.official;
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.semanticIndexEnabled !== undefined) {
    patch.semanticIndexEnabled = updates.semanticIndexEnabled;
  }

  const [updated] = await db.update(bots).set(patch).where(eq(bots.actorUserId, botId)).returning();
  return updated;
}

/**
 * Lossless migration for a legacy human-registered bot account (e.g. `biaobiao`)
 * into a managed Bot owned by `ownerId`. Preserves notes, attachments, and OpenKeys.
 */
export async function migrateExistingAccountToBot(params: {
  actorUserId: string;
  ownerId: string;
  visibility?: BotVisibility;
  official?: boolean;
  autoSubscribeOwner?: boolean;
}) {
  if (params.actorUserId === params.ownerId) {
    throw new Error('Bot actor and owner cannot be the same user');
  }

  return db.transaction(async (tx) => {
    const [actor] = await tx
      .select()
      .from(users)
      .where(eq(users.id, params.actorUserId))
      .limit(1)
      .for('update');
    if (!actor) throw new Error('Target bot user not found');

    const [owner] = await tx.select().from(users).where(eq(users.id, params.ownerId)).limit(1);
    if (!owner || owner.accountType !== 'human') {
      throw new Error('Owner must be an existing human account');
    }

    await tx
      .update(users)
      .set({
        accountType: 'bot',
        email: null,
        emailVerified: false,
        passwordhash: null,
        salt: null,
        phoneMasked: null,
        phoneHash: null,
        phoneVerifiedAt: null,
        phoneVerifyMethod: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, params.actorUserId));

    await tx.delete(userOAuthBindings).where(eq(userOAuthBindings.userid, params.actorUserId));
    await tx.delete(userPasskeys).where(eq(userPasskeys.userid, params.actorUserId));

    const [existingSetting] = await tx
      .select({ id: userSettings.id })
      .from(userSettings)
      .where(eq(userSettings.userid, params.actorUserId))
      .limit(1);
    if (existingSetting) {
      await tx
        .update(userSettings)
        .set({ allowExplore: false, updatedAt: new Date() })
        .where(eq(userSettings.id, existingSetting.id));
    } else {
      await tx.insert(userSettings).values({
        userid: params.actorUserId,
        darkmode: false,
        allowExplore: false,
      });
    }

    const [bot] = await tx
      .insert(bots)
      .values({
        actorUserId: params.actorUserId,
        ownerId: params.ownerId,
        visibility: params.visibility ?? 'public',
        status: 'active',
        official: params.official ?? false,
        semanticIndexEnabled: false,
      })
      .onConflictDoUpdate({
        target: bots.actorUserId,
        set: {
          ownerId: params.ownerId,
          visibility: params.visibility ?? 'public',
          official: params.official ?? false,
          status: 'active',
          updatedAt: new Date(),
        },
      })
      .returning();

    // Fold legacy storage accounting into owner's storage account
    const [legacyStorage] = await tx
      .select()
      .from(resourceStorageAccounts)
      .where(eq(resourceStorageAccounts.userId, params.actorUserId))
      .limit(1)
      .for('update');
    if (legacyStorage && legacyStorage.usedBytes > BigInt(0)) {
      await tx
        .insert(resourceStorageAccounts)
        .values({
          userId: params.ownerId,
          usedBytes: legacyStorage.usedBytes,
        })
        .onConflictDoUpdate({
          target: resourceStorageAccounts.userId,
          set: {
            usedBytes: sql`${resourceStorageAccounts.usedBytes} + ${legacyStorage.usedBytes}`,
            updatedAt: new Date(),
          },
        });
      await tx
        .delete(resourceStorageAccounts)
        .where(eq(resourceStorageAccounts.userId, params.actorUserId));
    }

    if (params.autoSubscribeOwner !== false) {
      await tx
        .insert(userBotSubscriptions)
        .values({
          subscriberId: params.ownerId,
          botUserId: params.actorUserId,
          lastReadAt: new Date(),
        })
        .onConflictDoNothing();
    }

    return bot;
  });
}
