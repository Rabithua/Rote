import { beforeAll, describe, expect, test } from 'bun:test';
import type { Bot } from '../drizzle/schema';
import { BOT_ERROR_CODES, BotError, type ManagedBotItem } from './types';

let updateBotForOwner: typeof import('./service').updateBotForOwner;

beforeAll(async () => {
  process.env.POSTGRESQL_URL ||= 'postgres://test:test@127.0.0.1:5432/test';
  ({ updateBotForOwner } = await import('./service'));
});

function makeBotRow(overrides: Partial<Bot> = {}): Bot {
  return {
    actorUserId: '22222222-2222-4222-8222-222222222222',
    ownerId: '11111111-1111-4111-8111-111111111111',
    visibility: 'public',
    status: 'active',
    adminDisabled: false,
    official: false,
    semanticIndexEnabled: false,
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
    updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeManagedItem(overrides: Partial<ManagedBotItem> = {}): ManagedBotItem {
  return {
    botId: '22222222-2222-4222-8222-222222222222',
    username: 'makerhub_bot',
    nickname: 'MakerHub',
    avatar: null,
    cover: null,
    description: null,
    visibility: 'public',
    status: 'active',
    adminDisabled: false,
    official: false,
    semanticIndexEnabled: false,
    latestNoteAt: null,
    openKeyCount: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('updateBotForOwner authorization and moderation ordering', () => {
  test('checks ownership BEFORE invoking profile moderation', async () => {
    let moderationCalled = false;

    await expect(
      updateBotForOwner(
        {
          owner: { id: '33333333-3333-4333-8333-333333333333', username: 'intruder' },
          botId: '22222222-2222-4222-8222-222222222222',
          nickname: 'Hijacked',
        },
        {
          async assertOwned() {
            throw new BotError(BOT_ERROR_CODES.botOwnershipRequired, 'Bot ownership required', 403);
          },
          async moderateProfile() {
            moderationCalled = true;
          },
        }
      )
    ).rejects.toMatchObject({
      code: BOT_ERROR_CODES.botOwnershipRequired,
      status: 403,
    });

    expect(moderationCalled).toBe(false);
  });

  test('blocks owner from re-activating an admin-suspended bot before moderation or DB writes', async () => {
    let moderationCalled = false;
    let persistCalled = false;

    await expect(
      updateBotForOwner(
        {
          owner: { id: '11111111-1111-4111-8111-111111111111', username: 'owner' },
          botId: '22222222-2222-4222-8222-222222222222',
          nickname: 'Attempted Re-enable',
          status: 'active',
        },
        {
          async assertOwned() {
            return makeBotRow({ status: 'disabled', adminDisabled: true });
          },
          async moderateProfile() {
            moderationCalled = true;
          },
          async persistUpdate() {
            persistCalled = true;
            return makeManagedItem();
          },
        }
      )
    ).rejects.toMatchObject({
      code: BOT_ERROR_CODES.botSuspended,
      status: 403,
    });

    expect(moderationCalled).toBe(false);
    expect(persistCalled).toBe(false);
  });

  test('passes both owner and bot IDs to moderation attachment lookup after ownership passes', async () => {
    let capturedOwnerIds: readonly string[] | undefined;

    const result = await updateBotForOwner(
      {
        owner: { id: '11111111-1111-4111-8111-111111111111', username: 'owner' },
        botId: '22222222-2222-4222-8222-222222222222',
        avatar: 'https://storage.example/avatar.webp',
        avatarAttachmentId: 'ce77f797-8a90-4868-b24c-a3ab0f498085',
      },
      {
        async assertOwned() {
          return makeBotRow();
        },
        async moderateProfile(input) {
          capturedOwnerIds = input.attachmentOwnerIds;
        },
        async persistUpdate() {
          return makeManagedItem({ avatar: 'https://storage.example/avatar.webp' });
        },
      }
    );

    expect(capturedOwnerIds).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ]);
    expect(result.avatar).toBe('https://storage.example/avatar.webp');
  });
});
