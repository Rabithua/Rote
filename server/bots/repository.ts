import { and, count, eq, inArray, max } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  bots,
  rotes,
  userBotSubscriptions,
  users,
  type AccountType,
  type Bot,
} from '../drizzle/schema';
import db from '../utils/drizzle';
import { BOT_ERROR_CODES, BotError, type PublicBotMetadata } from './types';

export const DEFAULT_BOT_OPENKEY_PERMISSIONS = [
  'SENDROTE',
  'GETROTE',
  'EDITROTE',
  'DELETEROTE',
  'UPLOADATTACHMENT',
];

export interface OpenKeyActorState {
  accountType: AccountType;
  bot: Bot | null;
}

export async function findBotRecordByActorId(
  actorUserId: string,
  executor: Pick<typeof db, 'select'> = db
): Promise<Bot | null> {
  const [bot] = await executor
    .select()
    .from(bots)
    .where(eq(bots.actorUserId, actorUserId))
    .limit(1);
  return bot ?? null;
}

export async function resolveOpenKeyActorState(
  userId: string,
  executor: Pick<typeof db, 'select'> = db
): Promise<OpenKeyActorState | null> {
  const [row] = await executor
    .select({
      accountType: users.accountType,
      bot: bots,
    })
    .from(users)
    .leftJoin(bots, eq(bots.actorUserId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;
  return {
    accountType: row.accountType,
    bot: row.bot ?? null,
  };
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

export async function countOwnedBots(
  ownerId: string,
  executor: Pick<typeof db, 'select'> = db
): Promise<number> {
  const [row] = await executor
    .select({ value: count() })
    .from(bots)
    .where(eq(bots.ownerId, ownerId));
  return Number(row?.value ?? 0);
}

export async function assertBotOwnedBy(
  botId: string,
  ownerId: string,
  executor: Pick<typeof db, 'select'> = db,
  lock = false
): Promise<Bot> {
  const baseQuery = executor.select().from(bots).where(eq(bots.actorUserId, botId)).limit(1);
  const [bot] = lock ? await baseQuery.for('update') : await baseQuery;
  if (!bot) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Bot not found', 404);
  }
  if (bot.ownerId !== ownerId) {
    throw new BotError(BOT_ERROR_CODES.botOwnershipRequired, 'Bot ownership required', 403);
  }
  return bot;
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
      adminDisabled: row.bot.adminDisabled,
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

export async function fetchLatestPublicNoteTimestamps(
  botIds: readonly string[],
  executor: Pick<typeof db, 'select'> = db
): Promise<Map<string, Date>> {
  const latestMap = new Map<string, Date>();
  if (botIds.length === 0) return latestMap;

  const rows = await executor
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
