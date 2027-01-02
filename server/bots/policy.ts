import type { BotStatus, BotVisibility } from '../drizzle/schema';
import { UserRole } from '../types/main';
import {
  BOT_ERROR_CODES,
  BOT_UNREAD_DIGEST_MIN_SUBSCRIBED,
  BOT_UNREAD_DIGEST_MIN_UNREAD,
  BotError,
  PRO_DEFAULT_BOT_LIMIT,
} from './types';

export interface BotAccessSubject {
  actorUserId?: string;
  ownerId: string;
  visibility: BotVisibility;
  status: BotStatus;
  adminDisabled?: boolean;
}

/**
 * Returns whether a Bot is currently operational (active by owner and not suspended by admin).
 */
export function isBotOperational(bot: Pick<BotAccessSubject, 'status' | 'adminDisabled'>): boolean {
  return bot.status === 'active' && !bot.adminDisabled;
}

/**
 * Returns whether a viewer may view a Bot's profile or notes.
 * Disabled/suspended bots remain visible only to their owner.
 * Active `owner_only` bots are visible to their owner and the Bot actor itself.
 */
export function canViewerAccessBotProfile(
  bot: BotAccessSubject,
  viewerId?: string | null
): boolean {
  const isOwner = Boolean(viewerId && viewerId === bot.ownerId);
  if (!isBotOperational(bot)) return isOwner;
  const isSelfActor = Boolean(viewerId && bot.actorUserId && viewerId === bot.actorUserId);
  if (bot.visibility === 'owner_only') return isOwner || isSelfActor;
  return true;
}

/**
 * Returns whether a viewer may subscribe to a Bot.
 * Disabled or admin-suspended bots cannot be newly subscribed; `owner_only` bots are owner-subscribable only.
 */
export function canViewerSubscribeBot(bot: BotAccessSubject, viewerId: string): boolean {
  if (!isBotOperational(bot)) return false;
  if (bot.visibility === 'owner_only') return viewerId === bot.ownerId;
  return true;
}

/**
 * Only operational `public` bots appear in the discovery catalog and site-wide public keyword search.
 */
export function isBotPubliclyDiscoverable(
  bot: Pick<BotAccessSubject, 'visibility' | 'status' | 'adminDisabled'>
): boolean {
  return isBotOperational(bot) && bot.visibility === 'public';
}

/**
 * Whether a Bot is eligible for public semantic vector indexing / search.
 */
export function isBotSemanticIndexEligible(bot: {
  visibility: BotVisibility;
  status: BotStatus;
  adminDisabled?: boolean;
  semanticIndexEnabled: boolean;
}): boolean {
  return isBotOperational(bot) && bot.visibility === 'public' && bot.semanticIndexEnabled;
}

/**
 * Unread evaluation uses server note timestamps only.
 */
export function hasBotUnreadNotes(latestNoteAt: Date | null, lastReadAt: Date | null): boolean {
  if (!latestNoteAt) return false;
  if (!lastReadAt) return true;
  return latestNoteAt.getTime() > lastReadAt.getTime();
}

/**
 * Clamps a reported read cursor so it never exceeds the bot's latest server note timestamp
 * and never moves backward relative to the stored cursor.
 */
export function resolveBotReadCursor(params: {
  latestNoteAt: Date | null;
  currentLastReadAt: Date | null;
  requestedReadUpTo?: Date | null;
}): Date | null {
  const { latestNoteAt, currentLastReadAt, requestedReadUpTo } = params;
  if (!latestNoteAt) return currentLastReadAt;

  let target = latestNoteAt;
  if (requestedReadUpTo && requestedReadUpTo.getTime() < latestNoteAt.getTime()) {
    target = requestedReadUpTo;
  }
  if (currentLastReadAt && currentLastReadAt.getTime() >= target.getTime()) {
    return currentLastReadAt;
  }
  return target;
}

/**
 * Sorts subscribed bots: unread first, then newest note timestamp, then subscription time.
 */
export function sortSubscribedBots<
  T extends { hasUnread: boolean; latestNoteAt: string | null; subscribedAt: string },
>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.hasUnread !== b.hasUnread) return a.hasUnread ? -1 : 1;
    const aLatest = a.latestNoteAt ? Date.parse(a.latestNoteAt) : 0;
    const bLatest = b.latestNoteAt ? Date.parse(b.latestNoteAt) : 0;
    if (aLatest !== bLatest) return bLatest - aLatest;
    return Date.parse(b.subscribedAt) - Date.parse(a.subscribedAt);
  });
}

export function shouldShowUnreadDigest(
  totalSubscribedCount: number,
  unreadBotCount: number
): boolean {
  return (
    totalSubscribedCount >= BOT_UNREAD_DIGEST_MIN_SUBSCRIBED &&
    unreadBotCount >= BOT_UNREAD_DIGEST_MIN_UNREAD
  );
}

/**
 * Bot creation policy:
 * - Super admins: unlimited
 * - Official billing enabled: Pro active/grace_period grant -> up to PRO_DEFAULT_BOT_LIMIT
 * - Unmanaged / self-hosted (billing disabled): allowed up to PRO_DEFAULT_BOT_LIMIT for human users
 */
export function resolveBotCreationPolicy(params: {
  role: string;
  billingEnabled: boolean;
  hasActiveProGrant: boolean;
  existingCount: number;
  maxProBots?: number;
}): { canCreate: boolean; limit: number | null; reason?: 'requires_pro' | 'limit_reached' } {
  const maxProBots = params.maxProBots ?? PRO_DEFAULT_BOT_LIMIT;
  if (params.role === UserRole.SUPER_ADMIN) {
    return { canCreate: true, limit: null };
  }
  if (params.billingEnabled && !params.hasActiveProGrant) {
    return { canCreate: false, limit: 0, reason: 'requires_pro' };
  }
  if (params.existingCount >= maxProBots) {
    return { canCreate: false, limit: maxProBots, reason: 'limit_reached' };
  }
  return { canCreate: true, limit: maxProBots };
}

/**
 * Validates and normalizes Bot OpenKey permissions against the canonical allowlist.
 * Mirrors regular OpenKey validation: requires a non-empty array of valid permission strings.
 */
export function normalizeAndValidateBotOpenKeyPermissions(
  raw: unknown,
  allowedPermissions: readonly string[]
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new BotError(
      BOT_ERROR_CODES.botInvalidPermissions,
      'At least one valid permission is required',
      400
    );
  }

  const allowedSet = new Set(allowedPermissions);
  const normalized: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new BotError(BOT_ERROR_CODES.botInvalidPermissions, 'Permissions must be strings', 400);
    }
    const trimmed = item.trim();
    if (!trimmed) {
      throw new BotError(
        BOT_ERROR_CODES.botInvalidPermissions,
        'Permission value cannot be empty',
        400
      );
    }
    if (!allowedSet.has(trimmed)) {
      throw new BotError(
        BOT_ERROR_CODES.botInvalidPermissions,
        `Invalid permission: ${trimmed}`,
        400
      );
    }
    normalized.push(trimmed);
  }

  return Array.from(new Set(normalized));
}
