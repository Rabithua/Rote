import { canViewerAccessBotProfile } from '../bots/policy';
import { getPublicBotMetadataForActor } from '../bots/repository';
import { oneUser } from '../utils/dbMethods/user';
import { getUserInfoByUsername } from '../utils/dbMethods/userProfile';
import {
  createUserBlock,
  deleteUserBlock,
  getUserBlockRelationship,
  hasBlockInEitherDirection,
  hasUserBlocked,
  listUserBlocks,
} from '../utils/dbMethods/userBlock';

export async function blockUser(blockerId: string, targetUserId: string) {
  if (blockerId === targetUserId) {
    throw new Error('Invalid block target: you cannot block yourself');
  }

  const target = await oneUser(targetUserId);
  if (!target) {
    throw new Error('User not found');
  }

  await createUserBlock(blockerId, targetUserId);
  return { blocked: true, targetUserId };
}

export async function unblockUser(blockerId: string, targetUserId: string) {
  if (blockerId === targetUserId) {
    throw new Error('Invalid block target: you cannot unblock yourself');
  }

  await deleteUserBlock(blockerId, targetUserId);
  return { blocked: false, targetUserId };
}

export async function getBlockedUsers(blockerId: string) {
  return listUserBlocks(blockerId);
}

export async function getViewerAwarePublicUserProfile(username: string, viewerId?: string) {
  const profile = await getUserInfoByUsername(username);
  let botMetadata = null;
  let botOfficial: boolean | undefined;

  if (profile.isBot) {
    const botInfo = await getPublicBotMetadataForActor(profile.id, viewerId);
    if (!botInfo || !canViewerAccessBotProfile(botInfo.bot, viewerId)) {
      throw new Error('User not found');
    }
    botMetadata = botInfo.metadata;
    botOfficial = botInfo.bot.official;
  }

  const enrichedProfile = {
    ...profile,
    ...(botOfficial !== undefined ? { botOfficial } : {}),
    ...(botMetadata ? { bot: botMetadata } : {}),
  };

  if (!viewerId || viewerId === profile.id) {
    return { ...enrichedProfile, viewerHasBlocked: false };
  }

  const relationship = await getUserBlockRelationship(viewerId, profile.id);
  if (relationship.targetHasBlocked) {
    throw new Error('User not found');
  }

  return {
    ...enrichedProfile,
    viewerHasBlocked: relationship.viewerHasBlocked,
  };
}

export async function assertUsersMayInteract(actorId: string, contentOwnerId: string) {
  if (actorId !== contentOwnerId && (await hasBlockInEitherDirection(actorId, contentOwnerId))) {
    throw new Error('Rote not found');
  }
}

export { getUserBlockRelationship, hasBlockInEitherDirection, hasUserBlocked };
