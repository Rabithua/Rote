import { RateLimiterMemory } from 'rate-limiter-flexible';
import { BOT_ERROR_CODES, BotError } from './types';

// Protects subscribers and database against runaway automated scripts:
// 20 published notes per minute and 300 per day per Bot actor.
const botMinuteLimiter = new RateLimiterMemory({
  points: 20,
  duration: 60,
});

const botDailyLimiter = new RateLimiterMemory({
  points: 300,
  duration: 86_400,
});

export async function consumeBotPublishQuota(botUserId: string): Promise<void> {
  try {
    await botMinuteLimiter.consume(botUserId);
    await botDailyLimiter.consume(botUserId);
  } catch {
    throw new BotError(
      BOT_ERROR_CODES.botPublishRateLimited,
      'Bot publish rate limit exceeded. Please try again later.',
      429
    );
  }
}
