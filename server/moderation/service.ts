import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { articles, contentModerationLogs } from '../drizzle/schema';
import type { BuiltinLexiconCategory, SecurityConfig } from '../types/config';
import { getConfig } from '../utils/config';
import db from '../utils/drizzle';
import {
  BUILTIN_LEXICON_VERSION,
  getBuiltinLexiconCatalog,
  isBuiltinLexiconCategory,
} from './lexicon';
import {
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  findBlockedWord,
  findBlockedWordWithConfig,
  getActiveModerationWordCount,
  getStartOfDayInTimeZone,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  type ModerationCategory,
  type ModerationHit,
  type ModerationScene,
} from './policy';

export {
  BUILTIN_LEXICON_VERSION,
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  findBlockedWord,
  findBlockedWordWithConfig,
  getActiveModerationWordCount,
  getBuiltinLexiconCatalog,
  getStartOfDayInTimeZone,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  type ModerationCategory,
  type ModerationHit,
  type ModerationScene,
};

export async function recordModerationBlock(params: {
  scene: ModerationScene;
  matchedWord: string;
  categoryLabel?: string;
  excerpt: string;
  userId?: string | null;
  username?: string | null;
  ip?: string | null;
}) {
  try {
    const formattedMatch = params.categoryLabel
      ? `[${params.categoryLabel}] ${params.matchedWord}`
      : params.matchedWord;
    await db.insert(contentModerationLogs).values({
      userId: params.userId ?? null,
      username: params.username?.slice(0, 120) ?? null,
      ip: params.ip?.slice(0, 128) ?? null,
      scene: params.scene,
      matchedWord: formattedMatch.slice(0, 120),
      excerpt: params.excerpt.slice(0, 240),
      action: 'blocked',
    });
  } catch (error) {
    // eslint-disable-next-line no-console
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

  const hit = findBlockedWordWithConfig(params.texts, {
    builtinCategories: config.builtinCategories,
    blockWords: config.blockWords,
    allowWords: config.allowWords,
  });
  if (!hit) return;

  await recordModerationBlock({
    scene: params.scene,
    matchedWord: hit.matchedWord,
    categoryLabel: hit.categoryLabel,
    excerpt: hit.excerpt,
    userId: params.user?.id ?? null,
    username: params.user?.username ?? null,
    ip: params.ip ?? null,
  });

  throw new HTTPException(400, {
    message: '内容包含敏感词，暂不支持公开发布或保存',
  });
}

async function fetchOwnedArticleContent(
  authorId: string | undefined,
  articleId: string | null | undefined
): Promise<string | null> {
  if (!authorId || !articleId) return null;
  const [article] = await db
    .select({ content: articles.content })
    .from(articles)
    .where(and(eq(articles.id, articleId), eq(articles.authorId, authorId)))
    .limit(1);
  return article?.content ?? null;
}

export async function assertPublicNoteContentAllowed(params: {
  title?: string | null;
  content?: string | null;
  tags?: string[] | null;
  articleId?: string | null;
  user?: { id?: string; username?: string | null };
  ip?: string | null;
}) {
  const articleContent = await fetchOwnedArticleContent(params.user?.id, params.articleId);
  await assertContentAllowed({
    scene: 'public_note',
    texts: [params.title, params.content, articleContent, ...(params.tags ?? [])],
    user: params.user,
    ip: params.ip,
  });
}

export async function testContentModeration(
  text: string,
  overrides?: {
    blockWords?: string[];
    builtinCategories?: BuiltinLexiconCategory[];
    allowWords?: string[];
  }
) {
  const securityConfig = await getConfig<SecurityConfig>('security');
  const config = resolveContentModerationConfig(securityConfig);

  const blockWords = Array.isArray(overrides?.blockWords)
    ? overrides.blockWords.map((w) => w.trim()).filter(Boolean)
    : config.blockWords;
  const builtinCategories = Array.isArray(overrides?.builtinCategories)
    ? Array.from(new Set(overrides.builtinCategories.filter(isBuiltinLexiconCategory)))
    : config.builtinCategories;
  const allowWords = Array.isArray(overrides?.allowWords)
    ? overrides.allowWords.map((w) => w.trim()).filter(Boolean)
    : config.allowWords;

  const start = performance.now();
  const hit = findBlockedWordWithConfig([text], {
    builtinCategories,
    blockWords,
    allowWords,
  });
  const durationMs = Math.round((performance.now() - start) * 100) / 100;
  const checkedWordCount = getActiveModerationWordCount({ builtinCategories, blockWords });

  return {
    blocked: Boolean(hit),
    matchedWord: hit?.matchedWord ?? null,
    category: hit?.category ?? null,
    categoryLabel: hit?.categoryLabel ?? null,
    checkedWordCount,
    durationMs,
    enabled: config.enabled,
  };
}

export async function listModerationLogs(limit = 50, offset = 0) {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  const safeOffset = Math.max(0, Math.floor(offset));
  const startOfToday = getStartOfDayInTimeZone();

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
