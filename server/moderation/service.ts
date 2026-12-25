import { desc, gte, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { contentModerationLogs } from '../drizzle/schema';
import type { SecurityConfig } from '../types/config';
import { getConfig } from '../utils/config';
import db from '../utils/drizzle';
import {
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  findBlockedWord,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  type ModerationScene,
} from './policy';

export {
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  findBlockedWord,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  type ModerationScene,
};

export async function recordModerationBlock(params: {
  scene: ModerationScene;
  matchedWord: string;
  excerpt: string;
  userId?: string | null;
  username?: string | null;
  ip?: string | null;
}) {
  try {
    await db.insert(contentModerationLogs).values({
      userId: params.userId ?? null,
      username: params.username?.slice(0, 120) ?? null,
      ip: params.ip?.slice(0, 128) ?? null,
      scene: params.scene,
      matchedWord: params.matchedWord.slice(0, 120),
      excerpt: params.excerpt.slice(0, 240),
      action: 'blocked',
    });
  } catch (error) {
    console.error('Failed to persist content moderation log:', error);
  }
}

export async function assertContentAllowed(params: {
  scene: ModerationScene;
  texts: Array<string | null | undefined>;
  user?: { id?: string; username?: string | null };
  ip?: string | null;
}) {
  const securityConfig = await getConfig<SecurityConfig>('security');
  const config = resolveContentModerationConfig(securityConfig);

  if (!config.enabled) return;
  if (params.scene === 'public_note' && !config.checkPublicNotes) return;
  if (params.scene === 'profile' && !config.checkProfile) return;
  if (params.scene === 'reaction' && !config.checkReactions) return;

  const hit = findBlockedWord(params.texts, config.blockWords);
  if (!hit) return;

  await recordModerationBlock({
    scene: params.scene,
    matchedWord: hit.matchedWord,
    excerpt: hit.excerpt,
    userId: params.user?.id ?? null,
    username: params.user?.username ?? null,
    ip: params.ip ?? null,
  });

  throw new HTTPException(400, {
    message: '内容包含敏感词，暂不支持公开发布或保存',
  });
}

export async function testContentModeration(text: string, overrideWords?: string[]) {
  const securityConfig = await getConfig<SecurityConfig>('security');
  const config = resolveContentModerationConfig(securityConfig);
  const words = Array.isArray(overrideWords)
    ? overrideWords.map((w) => w.trim()).filter(Boolean)
    : config.blockWords;

  const hit = findBlockedWord([text], words);
  return {
    blocked: Boolean(hit),
    matchedWord: hit?.matchedWord ?? null,
    checkedWordCount: words.length,
    enabled: config.enabled,
  };
}

export async function listModerationLogs(limit = 50, offset = 0) {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  const safeOffset = Math.max(0, Math.floor(offset));
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [items, totalRows, todayRows] = await Promise.all([
    db
      .select()
      .from(contentModerationLogs)
      .orderBy(desc(contentModerationLogs.createdAt))
      .limit(safeLimit)
      .offset(safeOffset),
    db.select({ count: sql<number>`count(*)::int` }).from(contentModerationLogs),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(contentModerationLogs)
      .where(gte(contentModerationLogs.createdAt, startOfToday)),
  ]);

  return {
    items,
    total: totalRows[0]?.count ?? 0,
    todayCount: todayRows[0]?.count ?? 0,
  };
}
