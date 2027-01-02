import { billingGrantRepository } from '../billing/grantRepository';
import { billingConfig } from '../billing/runtimeConfig';
import type { BotStatus, BotVisibility, User } from '../drizzle/schema';
import mainJson from '../json/main.json';
import { assertProfileContentAllowed } from '../moderation/service';
import { normalizeAndValidateBotOpenKeyPermissions, resolveBotCreationPolicy } from './policy';
import {
  createBotOpenKeyForOwner,
  createManagedBotRecord,
  deleteBotOpenKeyForOwner,
  deleteManagedBotRecord,
  getBotOpenKeyLogsForOwner,
  listBotOpenKeysForOwner,
  listOwnedBotsForUser,
  updateBotByAdmin,
  updateBotOpenKeyForOwner,
  updateManagedBotRecord,
} from './management';
import { assertBotOwnedBy, countOwnedBots } from './repository';
import {
  findUnreadDigestNotesForUser,
  listDiscoverableBotsForUser,
  listSubscribedBotsForUser,
  markBotReadForUser,
  markBotsReadBatchForUser,
  subscribeBotForUser,
  unsubscribeBotForUser,
} from './subscriptions';
import { BOT_ERROR_CODES, BotError, type ManagedBotItem, type OwnedBotsResponse } from './types';

function grantIsActivePro(
  grant: { status: string; leaseExpiresAt: Date | null } | null,
  now = new Date()
): boolean {
  return Boolean(
    grant &&
    (grant.status === 'active' || grant.status === 'grace_period') &&
    grant.leaseExpiresAt &&
    grant.leaseExpiresAt.getTime() > now.getTime()
  );
}

async function resolveOwnerCreationPolicy(owner: Pick<User, 'id' | 'role'>) {
  const [existingCount, grant] = await Promise.all([
    countOwnedBots(owner.id),
    billingConfig.enabled
      ? billingGrantRepository.findGrantForUser(owner.id)
      : Promise.resolve(null),
  ]);
  const policy = resolveBotCreationPolicy({
    role: owner.role,
    billingEnabled: billingConfig.enabled,
    hasActiveProGrant: grantIsActivePro(grant),
    existingCount,
  });
  return { ...policy, existingCount };
}

export async function getSubscribedBots(subscriberId: string) {
  return listSubscribedBotsForUser(subscriberId);
}

export async function subscribeBot(subscriberId: string, botId: string) {
  return subscribeBotForUser(subscriberId, botId);
}

export async function unsubscribeBot(subscriberId: string, botId: string) {
  return unsubscribeBotForUser(subscriberId, botId);
}

export async function markBotRead(
  subscriberId: string,
  botId: string,
  readUpToIso?: string | null
) {
  const parsedDate = readUpToIso ? new Date(readUpToIso) : null;
  if (parsedDate && Number.isNaN(parsedDate.getTime())) {
    throw new BotError(BOT_ERROR_CODES.botNotFound, 'Invalid readUpTo timestamp', 400);
  }
  return markBotReadForUser(subscriberId, botId, parsedDate);
}

export async function markBotsReadBatch(subscriberId: string, botIds: readonly string[]) {
  return markBotsReadBatchForUser(subscriberId, botIds);
}

export async function getUnreadDigestNotes(params: {
  subscriberId: string;
  botIds?: readonly string[];
  skip?: number;
  limit?: number;
}) {
  return findUnreadDigestNotesForUser(params);
}

export async function discoverBots(params: { viewerId: string; skip?: number; limit?: number }) {
  return listDiscoverableBotsForUser(params);
}

export async function getOwnedBots(owner: Pick<User, 'id' | 'role'>): Promise<OwnedBotsResponse> {
  const [items, policy] = await Promise.all([
    listOwnedBotsForUser(owner.id),
    resolveOwnerCreationPolicy(owner),
  ]);
  return {
    items,
    canCreate: policy.canCreate,
    limit: policy.limit,
    usedCount: policy.existingCount,
  };
}

export async function createBotForOwner(params: {
  owner: Pick<User, 'id' | 'role' | 'username'>;
  username: string;
  nickname: string;
  description?: string | null;
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  cover?: string | null;
  coverAttachmentId?: string | null;
  visibility?: BotVisibility;
  ip?: string;
}) {
  const policy = await resolveOwnerCreationPolicy(params.owner);
  if (!policy.canCreate) {
    if (policy.reason === 'requires_pro') {
      throw new BotError(
        BOT_ERROR_CODES.botCreationRequiresPro,
        'Creating bots requires an active Pro subscription',
        403
      );
    }
    throw new BotError(
      BOT_ERROR_CODES.botLimitReached,
      `Bot limit reached (${policy.limit ?? 0})`,
      409
    );
  }

  await assertProfileContentAllowed({
    username: params.username,
    nickname: params.nickname,
    description: params.description,
    avatar: params.avatar,
    avatarAttachmentId: params.avatarAttachmentId,
    cover: params.cover,
    coverAttachmentId: params.coverAttachmentId,
    user: { id: params.owner.id, username: params.owner.username },
    ip: params.ip,
  });

  return createManagedBotRecord({
    ownerId: params.owner.id,
    username: params.username,
    nickname: params.nickname,
    description: params.description,
    avatar: params.avatar,
    avatarAttachmentId: params.avatarAttachmentId,
    cover: params.cover,
    coverAttachmentId: params.coverAttachmentId,
    visibility: params.visibility,
    maxBots: policy.limit,
  });
}

export async function updateBotForOwner(
  params: {
    owner: Pick<User, 'id' | 'username'>;
    botId: string;
    username?: string;
    nickname?: string | null;
    description?: string | null;
    avatar?: string | null;
    avatarAttachmentId?: string | null;
    cover?: string | null;
    coverAttachmentId?: string | null;
    visibility?: BotVisibility;
    status?: BotStatus;
    ip?: string;
  },
  dependencies: {
    assertOwned?: typeof assertBotOwnedBy;
    moderateProfile?: typeof assertProfileContentAllowed;
    persistUpdate?: typeof updateManagedBotRecord;
  } = {}
): Promise<ManagedBotItem> {
  const assertOwned = dependencies.assertOwned ?? assertBotOwnedBy;
  const moderateProfile = dependencies.moderateProfile ?? assertProfileContentAllowed;
  const persistUpdate = dependencies.persistUpdate ?? updateManagedBotRecord;

  // Verify ownership and admin suspension BEFORE invoking (potentially paid) content moderation.
  const existingBot = await assertOwned(params.botId, params.owner.id);
  if (existingBot.adminDisabled && params.status === 'active') {
    throw new BotError(
      BOT_ERROR_CODES.botSuspended,
      'This bot has been suspended by an administrator',
      403
    );
  }

  if (
    params.username !== undefined ||
    params.nickname !== undefined ||
    params.description !== undefined ||
    params.avatar !== undefined ||
    params.cover !== undefined ||
    params.avatarAttachmentId !== undefined ||
    params.coverAttachmentId !== undefined
  ) {
    await moderateProfile({
      username: params.username,
      nickname: params.nickname,
      description: params.description,
      avatar: params.avatar,
      cover: params.cover,
      avatarAttachmentId: params.avatarAttachmentId,
      coverAttachmentId: params.coverAttachmentId,
      attachmentOwnerIds: [params.owner.id, params.botId],
      user: { id: params.owner.id, username: params.owner.username },
      ip: params.ip,
    });
  }

  return persistUpdate({
    botId: params.botId,
    ownerId: params.owner.id,
    username: params.username,
    nickname: params.nickname,
    description: params.description,
    avatar: params.avatar,
    avatarAttachmentId: params.avatarAttachmentId,
    cover: params.cover,
    coverAttachmentId: params.coverAttachmentId,
    visibility: params.visibility,
    status: params.status,
  });
}

export async function deleteBotForOwner(botId: string, ownerId: string) {
  await deleteManagedBotRecord(botId, ownerId);
  return { deleted: true, botId };
}

export async function listBotOpenKeys(botId: string, ownerId: string) {
  return listBotOpenKeysForOwner(botId, ownerId);
}

export async function createBotOpenKey(botId: string, ownerId: string, permissions?: string[]) {
  const validated =
    permissions !== undefined
      ? normalizeAndValidateBotOpenKeyPermissions(permissions, mainJson.openkeyPermissions)
      : undefined;
  return createBotOpenKeyForOwner(botId, ownerId, validated);
}

export async function updateBotOpenKey(
  botId: string,
  ownerId: string,
  keyId: string,
  permissions: string[]
) {
  const validated = normalizeAndValidateBotOpenKeyPermissions(
    permissions,
    mainJson.openkeyPermissions
  );
  return updateBotOpenKeyForOwner(botId, ownerId, keyId, validated);
}

export async function getBotOpenKeyLogs(
  botId: string,
  ownerId: string,
  keyId: string,
  limit = 50,
  skip = 0
) {
  return getBotOpenKeyLogsForOwner(botId, ownerId, keyId, limit, skip);
}

export async function deleteBotOpenKey(botId: string, ownerId: string, keyId: string) {
  return deleteBotOpenKeyForOwner(botId, ownerId, keyId);
}

export async function adminUpdateBot(
  botId: string,
  updates: { official?: boolean; adminDisabled?: boolean; semanticIndexEnabled?: boolean }
) {
  return updateBotByAdmin(botId, updates);
}
