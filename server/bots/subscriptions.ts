import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { bots, rotes, userBotSubscriptions, users } from '../drizzle/schema';
import { findRotesByIds } from '../utils/dbMethods/note';
import { hasBlockInEitherDirection, subjectIsVisibleToViewer } from '../utils/dbMethods/userBlock';
import db from '../utils/drizzle';
import {
  canViewerAccessBotProfile,
  canViewerSubscribeBot,
  hasBotUnreadNotes,
  resolveBotReadCursor,
  sortSubscribedBots,
} from './policy';
import { fetchLatestPublicNoteTimestamps, findBotRecordByActorId } from './repository';
import {
  BOT_ERROR_CODES,
  BotError,
  type DiscoverableBotItem,
  type SubscribedBotItem,
  type SubscribedBotsResponse,
} from './types';

export async function listSubscribedBotsForUser(
  subscriberId: string
): Promise<SubscribedBotsResponse> {
  const visible = subjectIsVisibleToViewer(bots.actorUserId, subscriberId);
  const whereConditions = [
    eq(userBotSubscriptions.subscriberId, subscriberId),
    eq(bots.status, 'active'),
    eq(bots.adminDisabled, false),
    eq(users.accountType, 'bot'),
  ];
  if (visible) whereConditions.push(visible);

  const rows = await db
    .select({
      botId: bots.actorUserId,
      ownerId: bots.ownerId,
      visibility: bots.visibility,
      status: bots.status,
      adminDisabled: bots.adminDisabled,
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
      {
        actorUserId: row.botId,
        ownerId: row.ownerId,
        visibility: row.visibility,
        status: row.status,
        adminDisabled: row.adminDisabled,
      },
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
    const [updated] = await db
      .update(userBotSubscriptions)
      .set({
        lastReadAt: sql`GREATEST(COALESCE(${userBotSubscriptions.lastReadAt}, '-infinity'::timestamptz), ${nextReadAt.toISOString()}::timestamptz)`,
      })
      .where(
        and(
          eq(userBotSubscriptions.subscriberId, subscriberId),
          eq(userBotSubscriptions.botUserId, botUserId)
        )
      )
      .returning({ lastReadAt: userBotSubscriptions.lastReadAt });

    const effective = updated?.lastReadAt ?? nextReadAt;
    return {
      botId: botUserId,
      lastReadAt: effective ? new Date(effective).toISOString() : null,
    };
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
          .set({
            lastReadAt: sql`GREATEST(COALESCE(${userBotSubscriptions.lastReadAt}, '-infinity'::timestamptz), ${nextReadAt.toISOString()}::timestamptz)`,
          })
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
    eq(bots.adminDisabled, false),
    eq(bots.visibility, 'public'),
    eq(users.accountType, 'bot'),
  ];
  if (visible) conditions.push(visible);

  const latestPublicNoteAtExpr = sql<Date | string | null>`(
    SELECT MAX(r."createdAt")
    FROM "rotes" r
    WHERE r."authorid" = ${bots.actorUserId}
      AND r."state" = 'public'
      AND r."archived" = false
  )`;

  const rows = await db
    .select({
      botId: bots.actorUserId,
      username: users.username,
      nickname: users.nickname,
      avatar: users.avatar,
      description: users.description,
      official: bots.official,
      visibility: bots.visibility,
      latestNoteAt: latestPublicNoteAtExpr.as('latest_note_at'),
      ownerUsername: ownerUser.username,
      ownerNickname: ownerUser.nickname,
      ownerAvatar: ownerUser.avatar,
    })
    .from(bots)
    .innerJoin(users, eq(users.id, bots.actorUserId))
    .innerJoin(ownerUser, eq(ownerUser.id, bots.ownerId))
    .where(and(...conditions))
    .orderBy(
      desc(bots.official),
      sql`${latestPublicNoteAtExpr} DESC NULLS LAST`,
      desc(bots.createdAt),
      desc(bots.actorUserId)
    )
    .offset(skip)
    .limit(limit);

  if (rows.length === 0) return [];

  const botIds = rows.map((r) => r.botId);
  const subRows = await db
    .select({ botUserId: userBotSubscriptions.botUserId })
    .from(userBotSubscriptions)
    .where(
      and(
        eq(userBotSubscriptions.subscriberId, viewerId),
        inArray(userBotSubscriptions.botUserId, botIds)
      )
    );

  const subscribedSet = new Set(subRows.map((s) => s.botUserId));

  return rows.map((row) => ({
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
    latestNoteAt: row.latestNoteAt ? new Date(row.latestNoteAt).toISOString() : null,
    viewerHasSubscribed: subscribedSet.has(row.botId),
  }));
}
