import { and, asc, desc, eq, inArray, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { bots, userBlocks, userBotSubscriptions, users } from '../../drizzle/schema';
import db from '../drizzle';
import { DatabaseError } from './common';

export interface UserBlockRelationship {
  viewerHasBlocked: boolean;
  targetHasBlocked: boolean;
}

export interface BlockedUserSummary {
  id: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
  description: string | null;
  certified: boolean;
  blockedAt: Date;
}

export async function createUserBlock(blockerId: string, blockedId: string): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(userBlocks)
        .values({ blockerId, blockedId })
        .onConflictDoNothing({
          target: [userBlocks.blockerId, userBlocks.blockedId],
        });
      // Blocking a Bot or a human Bot owner removes subscriptions across both sides' Bots.
      await tx
        .delete(userBotSubscriptions)
        .where(
          or(
            and(
              eq(userBotSubscriptions.subscriberId, blockerId),
              or(
                eq(userBotSubscriptions.botUserId, blockedId),
                sql`${userBotSubscriptions.botUserId} IN (SELECT b."actor_user_id" FROM "bots" b WHERE b."owner_id" = ${blockedId})`
              )
            ),
            and(
              eq(userBotSubscriptions.subscriberId, blockedId),
              or(
                eq(userBotSubscriptions.botUserId, blockerId),
                sql`${userBotSubscriptions.botUserId} IN (SELECT b."actor_user_id" FROM "bots" b WHERE b."owner_id" = ${blockerId})`
              )
            )
          )
        );
    });
  } catch (error) {
    throw new DatabaseError('Failed to block user', error);
  }
}

export async function deleteUserBlock(blockerId: string, blockedId: string): Promise<void> {
  try {
    await db
      .delete(userBlocks)
      .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId)));
  } catch (error) {
    throw new DatabaseError('Failed to unblock user', error);
  }
}

export async function listUserBlocks(blockerId: string): Promise<BlockedUserSummary[]> {
  try {
    return await db
      .select({
        id: users.id,
        username: users.username,
        nickname: users.nickname,
        avatar: users.avatar,
        description: users.description,
        certified: users.emailVerified,
        blockedAt: userBlocks.createdAt,
      })
      .from(userBlocks)
      .innerJoin(users, eq(users.id, userBlocks.blockedId))
      .where(eq(userBlocks.blockerId, blockerId))
      .orderBy(desc(userBlocks.createdAt), asc(userBlocks.blockedId));
  } catch (error) {
    throw new DatabaseError('Failed to list blocked users', error);
  }
}

export async function hasUserBlocked(blockerId: string, blockedId: string): Promise<boolean> {
  try {
    const [relationship] = await db
      .select({ blockerId: userBlocks.blockerId })
      .from(userBlocks)
      .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, blockedId)))
      .limit(1);
    return Boolean(relationship);
  } catch (error) {
    throw new DatabaseError('Failed to check user block relationship', error);
  }
}

export async function getUserBlockRelationship(
  viewerId: string,
  targetId: string
): Promise<UserBlockRelationship> {
  try {
    if (viewerId === targetId) {
      return { viewerHasBlocked: false, targetHasBlocked: false };
    }

    const botRows = await db
      .select({
        actorUserId: bots.actorUserId,
        ownerId: bots.ownerId,
      })
      .from(bots)
      .where(inArray(bots.actorUserId, [viewerId, targetId]));

    const viewerOwnerId = botRows.find((row) => row.actorUserId === viewerId)?.ownerId;
    const targetOwnerId = botRows.find((row) => row.actorUserId === targetId)?.ownerId;

    const viewerPrincipals = [...new Set([viewerId, ...(viewerOwnerId ? [viewerOwnerId] : [])])];
    const targetPrincipals = [...new Set([targetId, ...(targetOwnerId ? [targetOwnerId] : [])])];

    const relationships = await db
      .select({
        blockerId: userBlocks.blockerId,
        blockedId: userBlocks.blockedId,
      })
      .from(userBlocks)
      .where(
        or(
          and(
            inArray(userBlocks.blockerId, viewerPrincipals),
            inArray(userBlocks.blockedId, targetPrincipals)
          ),
          and(
            inArray(userBlocks.blockerId, targetPrincipals),
            inArray(userBlocks.blockedId, viewerPrincipals)
          )
        )
      );

    const viewerSet = new Set(viewerPrincipals);
    const targetSet = new Set(targetPrincipals);

    return {
      viewerHasBlocked: relationships.some(
        ({ blockerId, blockedId }) => viewerSet.has(blockerId) && targetSet.has(blockedId)
      ),
      targetHasBlocked: relationships.some(
        ({ blockerId, blockedId }) => targetSet.has(blockerId) && viewerSet.has(blockedId)
      ),
    };
  } catch (error) {
    throw new DatabaseError('Failed to get user block relationship', error);
  }
}

export async function hasBlockInEitherDirection(
  userId: string,
  targetId: string
): Promise<boolean> {
  const relationship = await getUserBlockRelationship(userId, targetId);
  return relationship.viewerHasBlocked || relationship.targetHasBlocked;
}

/**
 * SQL predicate used by viewer-aware content queries. It must be included in
 * the database WHERE clause before offset/limit are applied.
 * Extends block relationships across managed Bots and their human owners.
 */
export function subjectIsVisibleToViewer(
  subjectId: SQLWrapper,
  viewerId?: string
): SQL | undefined {
  if (!viewerId) return undefined;

  return sql`NOT EXISTS (
    SELECT 1
    FROM "user_blocks" AS viewer_blocks
    WHERE (
      (
        viewer_blocks."blockerId" = ${viewerId}
        OR EXISTS (
          SELECT 1 FROM "bots" vb
          WHERE vb."actor_user_id" = ${viewerId}
            AND vb."owner_id" = viewer_blocks."blockerId"
        )
      )
      AND (
        viewer_blocks."blockedId" = ${subjectId}
        OR EXISTS (
          SELECT 1 FROM "bots" sb
          WHERE sb."actor_user_id" = ${subjectId}
            AND sb."owner_id" = viewer_blocks."blockedId"
        )
      )
    )
    OR (
      (
        viewer_blocks."blockerId" = ${subjectId}
        OR EXISTS (
          SELECT 1 FROM "bots" sb
          WHERE sb."actor_user_id" = ${subjectId}
            AND sb."owner_id" = viewer_blocks."blockerId"
        )
      )
      AND (
        viewer_blocks."blockedId" = ${viewerId}
        OR EXISTS (
          SELECT 1 FROM "bots" vb
          WHERE vb."actor_user_id" = ${viewerId}
            AND vb."owner_id" = viewer_blocks."blockedId"
        )
      )
    )
  )`;
}

/**
 * Anonymous reactions stay public. Named reactions are hidden when the viewer
 * and reacting account have a block in either direction.
 */
export function reactionIsVisibleToViewer(
  reactionUserId: SQLWrapper,
  viewerId?: string
): SQL | undefined {
  if (!viewerId) return undefined;
  const userVisible = subjectIsVisibleToViewer(reactionUserId, viewerId);
  return sql`(${reactionUserId} IS NULL OR ${userVisible})`;
}
