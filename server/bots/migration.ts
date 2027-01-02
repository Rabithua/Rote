import { eq, sql } from 'drizzle-orm';
import {
  bots,
  resourceStorageAccounts,
  userBotSubscriptions,
  userOAuthBindings,
  userPasskeys,
  userSettings,
  users,
  type BotVisibility,
} from '../drizzle/schema';
import { cancelPendingUploadReservationsForUser } from '../resources/service';
import db from '../utils/drizzle';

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

    if (actor.role === 'super_admin' || actor.role === 'admin') {
      throw new Error('Cannot convert an administrator account into a Bot');
    }

    const [actorOwnedBot] = await tx
      .select({ actorUserId: bots.actorUserId })
      .from(bots)
      .where(eq(bots.ownerId, params.actorUserId))
      .limit(1);
    if (actorOwnedBot) {
      throw new Error('Cannot convert an account that already owns Bots into a Bot');
    }

    const [existingBot] = await tx
      .select({ ownerId: bots.ownerId })
      .from(bots)
      .where(eq(bots.actorUserId, params.actorUserId))
      .limit(1)
      .for('update');
    if (existingBot && existingBot.ownerId !== params.ownerId) {
      throw new Error('Bot account is already owned by another user');
    }

    const [owner] = await tx.select().from(users).where(eq(users.id, params.ownerId)).limit(1);
    if (!owner || owner.accountType !== 'human') {
      throw new Error('Owner must be an existing human account');
    }

    await cancelPendingUploadReservationsForUser(params.actorUserId, tx);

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

    const [bot] = existingBot
      ? await tx
          .update(bots)
          .set({
            visibility: params.visibility ?? 'public',
            official: params.official ?? false,
            updatedAt: new Date(),
          })
          .where(eq(bots.actorUserId, params.actorUserId))
          .returning()
      : await tx
          .insert(bots)
          .values({
            actorUserId: params.actorUserId,
            ownerId: params.ownerId,
            visibility: params.visibility ?? 'public',
            status: 'active',
            adminDisabled: false,
            official: params.official ?? false,
            semanticIndexEnabled: false,
          })
          .returning();

    // Fold legacy storage accounting into owner's storage account
    const [legacyStorage] = await tx
      .select()
      .from(resourceStorageAccounts)
      .where(eq(resourceStorageAccounts.userId, params.actorUserId))
      .limit(1)
      .for('update');
    if (legacyStorage) {
      if (legacyStorage.usedBytes > BigInt(0)) {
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
      }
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
