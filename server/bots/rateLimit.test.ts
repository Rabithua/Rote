import { beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { Bot } from '../drizzle/schema';
import { BOT_ERROR_CODES, BotError } from './types';

let createBotPublishRateLimiter: typeof import('./rateLimit').createBotPublishRateLimiter;
let enforceBotActorPublishQuota: typeof import('./rateLimit').enforceBotActorPublishQuota;

beforeAll(async () => {
  process.env.POSTGRESQL_URL ||= 'postgres://test:test@127.0.0.1:5432/test';
  ({ createBotPublishRateLimiter, enforceBotActorPublishQuota } = await import('./rateLimit'));
});

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    actorUserId: randomUUID(),
    ownerId: randomUUID(),
    visibility: 'public',
    status: 'active',
    adminDisabled: false,
    official: false,
    semanticIndexEnabled: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('bot publish rate limiter', () => {
  test('counts multi-point bulk imports and rejects once minute limit is exceeded', async () => {
    const limiter = createBotPublishRateLimiter({ minutePoints: 5, dailyPoints: 20 });
    const botId = randomUUID();

    await limiter.consume(botId, 3);
    await limiter.consume(botId, 2);

    await expect(limiter.consume(botId, 1)).rejects.toMatchObject({
      code: BOT_ERROR_CODES.botPublishRateLimited,
      status: 429,
    });
  });

  test('ignores zero-point requests (e.g. idempotent import replay with 0 new items)', async () => {
    const limiter = createBotPublishRateLimiter({ minutePoints: 1, dailyPoints: 1 });
    const botId = randomUUID();

    await limiter.consume(botId, 1);
    await expect(limiter.consume(botId, 0)).resolves.toBeUndefined();
  });

  test('skips rate limit for human OpenKey actors', async () => {
    let consumed = 0;
    await enforceBotActorPublishQuota({
      actorUserId: randomUUID(),
      points: 50,
      preloadedActor: { accountType: 'human', bot: null },
      async consumeQuota(_id, pts) {
        consumed += pts;
      },
    });
    expect(consumed).toBe(0);
  });

  test('fails closed with 403 for zombie, owner-disabled, or admin-suspended bot actors', async () => {
    for (const actorState of [
      { accountType: 'bot' as const, bot: null },
      { accountType: 'bot' as const, bot: makeBot({ status: 'disabled' }) },
      { accountType: 'bot' as const, bot: makeBot({ status: 'active', adminDisabled: true }) },
    ]) {
      try {
        await enforceBotActorPublishQuota({
          actorUserId: randomUUID(),
          points: 1,
          preloadedActor: actorState,
        });
        throw new Error('Expected fail-closed BotError');
      } catch (error) {
        expect(error).toBeInstanceOf(BotError);
        expect((error as BotError).code).toBe(BOT_ERROR_CODES.botDisabled);
        expect((error as BotError).status).toBe(403);
      }
    }
  });

  test('rethrows unexpected non-RateLimiterRes errors without masking them as 429', async () => {
    await expect(
      enforceBotActorPublishQuota({
        actorUserId: randomUUID(),
        points: 1,
        preloadedActor: { accountType: 'bot', bot: makeBot() },
        async consumeQuota() {
          throw new Error('unexpected internal failure');
        },
      })
    ).rejects.toThrow('unexpected internal failure');
  });
});
