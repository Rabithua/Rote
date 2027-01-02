import { describe, expect, test } from 'bun:test';
import { UserRole } from '../types/main';
import {
  canViewerAccessBotProfile,
  canViewerSubscribeBot,
  hasBotUnreadNotes,
  isBotOperational,
  isBotPubliclyDiscoverable,
  isBotSemanticIndexEligible,
  normalizeAndValidateBotOpenKeyPermissions,
  resolveBotCreationPolicy,
  resolveBotReadCursor,
  shouldShowUnreadDigest,
  sortSubscribedBots,
} from './policy';
import { BOT_ERROR_CODES, BotError } from './types';

describe('bot visibility and access policy', () => {
  const botId = 'bot-1';
  const ownerId = 'owner-1';
  const strangerId = 'user-2';

  test('active public and unlisted bots are readable and subscribable by anyone', () => {
    for (const visibility of ['public', 'unlisted'] as const) {
      const bot = { actorUserId: botId, ownerId, visibility, status: 'active' as const };
      expect(isBotOperational(bot)).toBe(true);
      expect(canViewerAccessBotProfile(bot, null)).toBe(true);
      expect(canViewerAccessBotProfile(bot, strangerId)).toBe(true);
      expect(canViewerSubscribeBot(bot, strangerId)).toBe(true);
    }
  });

  test('owner_only bots are hidden from strangers/anonymous but accessible to owner and self actor', () => {
    const bot = {
      actorUserId: botId,
      ownerId,
      visibility: 'owner_only' as const,
      status: 'active' as const,
    };
    expect(canViewerAccessBotProfile(bot, null)).toBe(false);
    expect(canViewerAccessBotProfile(bot, strangerId)).toBe(false);
    expect(canViewerSubscribeBot(bot, strangerId)).toBe(false);
    expect(canViewerAccessBotProfile(bot, ownerId)).toBe(true);
    expect(canViewerAccessBotProfile(bot, botId)).toBe(true);
    expect(canViewerSubscribeBot(bot, ownerId)).toBe(true);
  });

  test('disabled bots remain visible to owner only and cannot be subscribed', () => {
    const bot = {
      actorUserId: botId,
      ownerId,
      visibility: 'public' as const,
      status: 'disabled' as const,
    };
    expect(isBotOperational(bot)).toBe(false);
    expect(canViewerAccessBotProfile(bot, strangerId)).toBe(false);
    expect(canViewerAccessBotProfile(bot, botId)).toBe(false);
    expect(canViewerAccessBotProfile(bot, ownerId)).toBe(true);
    expect(canViewerSubscribeBot(bot, ownerId)).toBe(false);
    expect(canViewerSubscribeBot(bot, strangerId)).toBe(false);
  });

  test('admin-suspended bots are non-operational even when owner status is active', () => {
    const bot = {
      actorUserId: botId,
      ownerId,
      visibility: 'public' as const,
      status: 'active' as const,
      adminDisabled: true,
    };
    expect(isBotOperational(bot)).toBe(false);
    expect(canViewerAccessBotProfile(bot, null)).toBe(false);
    expect(canViewerAccessBotProfile(bot, strangerId)).toBe(false);
    expect(canViewerAccessBotProfile(bot, botId)).toBe(false);
    expect(canViewerAccessBotProfile(bot, ownerId)).toBe(true);
    expect(canViewerSubscribeBot(bot, ownerId)).toBe(false);
    expect(canViewerSubscribeBot(bot, strangerId)).toBe(false);
    expect(isBotPubliclyDiscoverable(bot)).toBe(false);
    expect(
      isBotSemanticIndexEligible({
        ...bot,
        semanticIndexEnabled: true,
      })
    ).toBe(false);
  });

  test('public discovery and semantic indexing eligibility enforce active non-suspended public status', () => {
    expect(isBotPubliclyDiscoverable({ visibility: 'public', status: 'active' })).toBe(true);
    expect(isBotPubliclyDiscoverable({ visibility: 'unlisted', status: 'active' })).toBe(false);
    expect(isBotPubliclyDiscoverable({ visibility: 'public', status: 'disabled' })).toBe(false);

    expect(
      isBotSemanticIndexEligible({
        visibility: 'public',
        status: 'active',
        semanticIndexEnabled: false,
      })
    ).toBe(false);
    expect(
      isBotSemanticIndexEligible({
        visibility: 'public',
        status: 'active',
        semanticIndexEnabled: true,
      })
    ).toBe(true);
    expect(
      isBotSemanticIndexEligible({
        visibility: 'unlisted',
        status: 'active',
        semanticIndexEnabled: true,
      })
    ).toBe(false);
  });
});

describe('bot unread cursor, sorting, and digest threshold', () => {
  test('hasBotUnreadNotes compares server timestamps strictly', () => {
    const t1 = new Date('2027-01-02T10:00:00.000Z');
    const t2 = new Date('2027-01-02T10:05:00.000Z');
    expect(hasBotUnreadNotes(null, null)).toBe(false);
    expect(hasBotUnreadNotes(t1, null)).toBe(true);
    expect(hasBotUnreadNotes(t1, t1)).toBe(false);
    expect(hasBotUnreadNotes(t2, t1)).toBe(true);
    expect(hasBotUnreadNotes(t1, t2)).toBe(false);
  });

  test('resolveBotReadCursor clamps to latestNoteAt and never rewinds', () => {
    const t1 = new Date('2027-01-02T10:00:00.000Z');
    const t2 = new Date('2027-01-02T10:05:00.000Z');
    const future = new Date('2027-01-02T12:00:00.000Z');

    expect(
      resolveBotReadCursor({ latestNoteAt: t2, currentLastReadAt: t1, requestedReadUpTo: future })
    ).toEqual(t2);
    expect(
      resolveBotReadCursor({ latestNoteAt: t2, currentLastReadAt: t2, requestedReadUpTo: t1 })
    ).toEqual(t2);
    expect(resolveBotReadCursor({ latestNoteAt: null, currentLastReadAt: t1 })).toEqual(t1);
  });

  test('sortSubscribedBots floats unread bots first, then newest note', () => {
    const sorted = sortSubscribedBots([
      {
        id: 'read-new',
        hasUnread: false,
        latestNoteAt: '2027-01-02T12:00:00.000Z',
        subscribedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'unread-old',
        hasUnread: true,
        latestNoteAt: '2027-01-02T09:00:00.000Z',
        subscribedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'unread-new',
        hasUnread: true,
        latestNoteAt: '2027-01-02T11:00:00.000Z',
        subscribedAt: '2027-01-01T00:00:00.000Z',
      },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['unread-new', 'unread-old', 'read-new']);
  });

  test('unread digest threshold requires >= 5 subscribed and >= 3 unread', () => {
    expect(shouldShowUnreadDigest(4, 4)).toBe(false);
    expect(shouldShowUnreadDigest(5, 2)).toBe(false);
    expect(shouldShowUnreadDigest(5, 3)).toBe(true);
    expect(shouldShowUnreadDigest(12, 4)).toBe(true);
  });
});

describe('bot creation policy', () => {
  test('allows super_admin unlimited, Pro users up to limit, blocks free users under billing', () => {
    expect(
      resolveBotCreationPolicy({
        role: UserRole.SUPER_ADMIN,
        billingEnabled: true,
        hasActiveProGrant: false,
        existingCount: 99,
      })
    ).toEqual({ canCreate: true, limit: null });

    expect(
      resolveBotCreationPolicy({
        role: UserRole.USER,
        billingEnabled: true,
        hasActiveProGrant: false,
        existingCount: 0,
      })
    ).toEqual({ canCreate: false, limit: 0, reason: 'requires_pro' });

    expect(
      resolveBotCreationPolicy({
        role: UserRole.USER,
        billingEnabled: true,
        hasActiveProGrant: true,
        existingCount: 3,
        maxProBots: 10,
      })
    ).toEqual({ canCreate: true, limit: 10 });

    expect(
      resolveBotCreationPolicy({
        role: UserRole.USER,
        billingEnabled: true,
        hasActiveProGrant: true,
        existingCount: 10,
        maxProBots: 10,
      })
    ).toEqual({ canCreate: false, limit: 10, reason: 'limit_reached' });
  });
});

describe('bot openkey permission validation', () => {
  const allowed = ['SENDROTE', 'GETROTE', 'EDITROTE', 'UPLOADATTACHMENT'];

  test('trims and deduplicates valid permissions', () => {
    expect(
      normalizeAndValidateBotOpenKeyPermissions([' SENDROTE ', 'GETROTE', 'SENDROTE'], allowed)
    ).toEqual(['SENDROTE', 'GETROTE']);
  });

  test('rejects empty, non-array, blank, or unknown permissions with 400 BotError', () => {
    for (const invalid of [[], null, [''], ['SENDROTE', 'ADMIN_ALL']]) {
      try {
        normalizeAndValidateBotOpenKeyPermissions(invalid, allowed);
        throw new Error('Expected validation failure');
      } catch (error) {
        expect(error).toBeInstanceOf(BotError);
        expect((error as BotError).code).toBe(BOT_ERROR_CODES.botInvalidPermissions);
        expect((error as BotError).status).toBe(400);
      }
    }
  });
});
