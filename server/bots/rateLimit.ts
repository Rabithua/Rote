import { HTTPException } from 'hono/http-exception';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import type { HonoContext } from '../types/hono';
import { isBotOperational } from './policy';
import { resolveOpenKeyActorState, type OpenKeyActorState } from './repository';
import { BOT_ERROR_CODES, BotError } from './types';

export interface BotRateLimiterOptions {
  minutePoints?: number;
  minuteDurationSeconds?: number;
  dailyPoints?: number;
  dailyDurationSeconds?: number;
}

function isRateLimiterRejection(error: unknown): error is RateLimiterRes {
  return (
    error instanceof RateLimiterRes ||
    Boolean(
      error &&
      typeof error === 'object' &&
      'msBeforeNext' in error &&
      'remainingPoints' in error &&
      typeof (error as { msBeforeNext: unknown }).msBeforeNext === 'number'
    )
  );
}

export function createBotPublishRateLimiter(options: BotRateLimiterOptions = {}) {
  const minuteLimiter = new RateLimiterMemory({
    points: options.minutePoints ?? 20,
    duration: options.minuteDurationSeconds ?? 60,
  });

  const dailyLimiter = new RateLimiterMemory({
    points: options.dailyPoints ?? 300,
    duration: options.dailyDurationSeconds ?? 86_400,
  });

  async function consume(botUserId: string, points = 1): Promise<void> {
    if (points <= 0) return;

    try {
      await minuteLimiter.consume(botUserId, points);
    } catch (error) {
      if (isRateLimiterRejection(error)) {
        throw new BotError(
          BOT_ERROR_CODES.botPublishRateLimited,
          'Bot publish rate limit exceeded. Please try again later.',
          429
        );
      }
      throw error;
    }

    try {
      await dailyLimiter.consume(botUserId, points);
    } catch (error) {
      await minuteLimiter.reward(botUserId, points).catch(() => undefined);
      if (isRateLimiterRejection(error)) {
        throw new BotError(
          BOT_ERROR_CODES.botPublishRateLimited,
          'Bot publish rate limit exceeded. Please try again later.',
          429
        );
      }
      throw error;
    }
  }

  return { consume };
}

// Protects subscribers and database against runaway automated scripts:
// 20 published items per minute and 300 per day per Bot actor.
const defaultBotPublishLimiter = createBotPublishRateLimiter();

export async function consumeBotPublishQuota(botUserId: string, points = 1): Promise<void> {
  return defaultBotPublishLimiter.consume(botUserId, points);
}

export async function enforceBotActorPublishQuota(params: {
  actorUserId: string;
  points?: number;
  preloadedActor?: OpenKeyActorState | null;
  resolveActor?: typeof resolveOpenKeyActorState;
  consumeQuota?: (botUserId: string, points: number) => Promise<void>;
}): Promise<void> {
  const points = params.points ?? 1;
  if (points <= 0) return;

  const resolveActor = params.resolveActor ?? resolveOpenKeyActorState;
  const consumeQuota = params.consumeQuota ?? consumeBotPublishQuota;
  const actorState =
    params.preloadedActor !== undefined
      ? params.preloadedActor
      : await resolveActor(params.actorUserId);

  if (!actorState) {
    throw new BotError(BOT_ERROR_CODES.botDisabled, 'Bot actor not found', 403);
  }

  const isBotActor = actorState.accountType === 'bot' || Boolean(actorState.bot);
  if (!isBotActor) return;

  // Fail closed on zombie bot rows (`account_type = 'bot'` without `bots` row), disabled, or suspended bots.
  if (!actorState.bot || !isBotOperational(actorState.bot)) {
    throw new BotError(BOT_ERROR_CODES.botDisabled, 'Bot is disabled', 403);
  }

  await consumeQuota(params.actorUserId, points);
}

export async function enforceBotOpenKeyPublishQuota(c: HonoContext, points = 1): Promise<void> {
  if (points <= 0) return;
  const openKey = c.get('openKey');
  if (!openKey) return;

  try {
    await enforceBotActorPublishQuota({
      actorUserId: openKey.userid,
      points,
      preloadedActor: c.get('openKeyActor'),
    });
  } catch (error) {
    if (error instanceof BotError) {
      throw new HTTPException(error.status, { message: error.code });
    }
    throw error;
  }
}
