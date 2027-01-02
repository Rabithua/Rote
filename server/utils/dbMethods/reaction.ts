import { and, eq, isNull, sql } from 'drizzle-orm';
import { reactions, rotes, users } from '../../drizzle/schema';
import { isPushNotificationsEnabled } from '../../push/config';
import { reactionActorName, reactionNotificationSender } from '../../push/reactionPresentation';
import { enqueueAggregatedReactionPushEventInTransaction } from '../../push/reactionQueue';
import db from '../drizzle';
import { lockNoteSyncOwner } from '../../sync/journal';
import { createRoteChange } from './change';
import { DatabaseError } from './common';

type ReactionIdentity = {
  type: string;
  roteid: string;
  userid?: string;
  visitorId?: string;
};

function reactionLockKey(data: ReactionIdentity): string {
  const actorKey = data.userid ? `user:${data.userid}` : `visitor:${data.visitorId ?? ''}`;
  return `reaction:${data.roteid}:${data.type}:${actorKey}`;
}

function reactionIdentity(data: ReactionIdentity) {
  return and(
    eq(reactions.type, data.type),
    eq(reactions.roteid, data.roteid),
    data.userid ? eq(reactions.userid, data.userid) : isNull(reactions.userid),
    data.visitorId ? eq(reactions.visitorId, data.visitorId) : isNull(reactions.visitorId)
  );
}

// 反应相关方法
export async function addReaction(data: {
  type: string;
  roteid: string;
  userid?: string;
  visitorId?: string;
  visitorInfo?: any;
  metadata?: any;
  actorName?: string;
}): Promise<any> {
  try {
    const insertedReaction = await db.transaction(async (transaction) => {
      const note = await lockNoteSyncOwner(transaction, data.roteid);
      if (!note) throw new Error('Note not found');
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${reactionLockKey(data)}))`
      );
      const [existing] = await transaction
        .select({ id: reactions.id })
        .from(reactions)
        .where(reactionIdentity(data))
        .limit(1);
      const reactionValues = {
        // 不包含 id 字段，让数据库使用 defaultRandom() 自动生成
        // 使用 sql`now()` 让数据库原子性地在同一时间点计算时间戳
        type: data.type,
        roteid: data.roteid,
        userid: data.userid || null,
        visitorId: data.visitorId || null,
        visitorInfo: data.visitorInfo || null,
        metadata: data.metadata || null,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      };
      const [inserted] = existing
        ? await transaction
            .update(reactions)
            .set({
              updatedAt: sql`now()`,
              visitorInfo: data.visitorInfo || null,
              metadata: data.metadata || null,
            })
            .where(eq(reactions.id, existing.id))
            .returning()
        : await transaction.insert(reactions).values(reactionValues).returning();
      if (!existing && isPushNotificationsEnabled()) {
        const [rote] = await transaction
          .select({
            id: rotes.id,
            authorid: rotes.authorid,
            authorAccountType: users.accountType,
            title: rotes.title,
            content: rotes.content,
          })
          .from(rotes)
          .innerJoin(users, eq(users.id, rotes.authorid))
          .where(eq(rotes.id, data.roteid))
          .limit(1);
        if (rote && rote.authorAccountType !== 'bot' && rote.authorid !== data.userid) {
          let actorName = data.actorName;
          let sender: ReturnType<typeof reactionNotificationSender>;
          if (data.userid) {
            const [actor] = await transaction
              .select({ nickname: users.nickname, username: users.username, avatar: users.avatar })
              .from(users)
              .where(eq(users.id, data.userid))
              .limit(1);
            if (actor) {
              actorName = actorName || reactionActorName(actor.nickname, actor.username);
              sender = reactionNotificationSender(data.userid, actorName, actor.avatar);
            }
          }
          await enqueueAggregatedReactionPushEventInTransaction(transaction, {
            userid: rote.authorid,
            roteId: rote.id,
            reactionType: data.type,
            actorKey: data.userid ? `user:${data.userid}` : `visitor:${data.visitorId}`,
            actorName,
            sender,
            noteTitle: rote.title,
            noteContent: rote.content,
          });
        }
      }
      await createRoteChange(
        { originid: note.id, roteid: note.id, action: 'UPDATE', userid: note.authorid },
        transaction
      );
      return inserted;
    });

    // 查询带用户信息的完整记录
    const reaction = await db.query.reactions.findFirst({
      where: (reactions, { eq }) => eq(reactions.id, insertedReaction.id),
      with: {
        user: {
          columns: {
            username: true,
            nickname: true,
            avatar: true,
          },
        },
      },
    });

    return reaction;
  } catch (error) {
    throw new DatabaseError('Failed to add reaction', error);
  }
}

export async function removeReaction(data: {
  type: string;
  roteid: string;
  userid?: string;
  visitorId?: string;
}): Promise<any> {
  try {
    const result = await db.transaction(async (transaction) => {
      const note = await lockNoteSyncOwner(transaction, data.roteid);
      if (!note) return [];
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${reactionLockKey(data)}))`
      );
      const deleted = await transaction.delete(reactions).where(reactionIdentity(data)).returning();
      if (deleted.length > 0) {
        await createRoteChange(
          { originid: note.id, roteid: note.id, action: 'UPDATE', userid: note.authorid },
          transaction
        );
      }
      return deleted;
    });

    return { count: result.length };
  } catch (error) {
    throw new DatabaseError('Failed to remove reaction', error);
  }
}
