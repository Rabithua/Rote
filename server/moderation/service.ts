import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { FinalizeAttachmentInput } from '../attachments/types';
import { isCnComplianceEnabled } from '../compliance/config';
import { articles, attachments, contentModerationLogs, rotes } from '../drizzle/schema';
import { isPresetReaction } from '../reactions/policy';
import type {
  SecurityConfig,
  StorageConfig,
  TencentContentModerationConfig,
} from '../types/config';
import { getConfig } from '../utils/config';
import db from '../utils/drizzle';
import {
  buildAdminModerationConfig,
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  DEFAULT_TENCENT_MODERATION_CONFIG,
  extractMarkdownImageUrls,
  findBlockedWord,
  findBlockedWordWithConfig,
  getActiveModerationWordCount,
  getStartOfDayInTimeZone,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  resolveTencentModerationConfig,
  type ModerationCategory,
  type ModerationHit,
  type ModerationScene,
  type ResolvedContentModerationConfig,
} from './policy';
import {
  formatTencentMatchedSummary,
  moderateImageWithTencent,
  moderateTextWithTencent,
  TencentModerationError,
  type ResolvedTencentModerationConfig,
  type TencentModerationDecision,
} from './tencentModeration';

export {
  buildAdminModerationConfig,
  DEFAULT_BLOCK_WORDS,
  DEFAULT_CONTENT_MODERATION_CONFIG,
  DEFAULT_TENCENT_MODERATION_CONFIG,
  extractMarkdownImageUrls,
  findBlockedWord,
  findBlockedWordWithConfig,
  getActiveModerationWordCount,
  getStartOfDayInTimeZone,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
  resolveTencentModerationConfig,
  TencentModerationError,
  type ModerationCategory,
  type ModerationHit,
  type ModerationScene,
  type ResolvedContentModerationConfig,
  type ResolvedTencentModerationConfig,
  type TencentModerationDecision,
};

const IMAGE_MODERATION_CONCURRENCY = 4;

export interface ModerationUserContext {
  id?: string;
  username?: string | null;
}

function buildCompactExcerpt(texts: Array<string | null | undefined>, maxLen = 200): string {
  const joined = texts
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (joined.length <= maxLen) return joined;
  return `${joined.slice(0, maxLen - 1)}…`;
}

function isHttpUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function dedupeHttpUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of urls) {
    if (!isHttpUrl(raw)) continue;
    const normalized = raw.trim();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

async function runTencentTextCheck(
  config: ResolvedContentModerationConfig,
  params: {
    scene: ModerationScene;
    text: string;
    userId?: string | null;
  }
): Promise<TencentModerationDecision | null> {
  if (!config.tencent.enabled || !config.tencent.configured) return null;
  const trimmed = params.text.trim();
  if (!trimmed) return null;

  try {
    return await moderateTextWithTencent(config.tencent, {
      text: trimmed,
      userId: params.userId,
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Tencent text moderation failed:', {
      scene: params.scene,
      code: error instanceof TencentModerationError ? error.code : 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    if (config.tencent.failurePolicy === 'fail_closed') {
      throw new HTTPException(503, {
        message: '内容安全审核服务暂不可用，请稍后重试',
      });
    }
    return null;
  }
}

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

export async function assertImagesAllowed(params: {
  imageUrls: Array<string | null | undefined>;
  user?: ModerationUserContext;
  ip?: string | null;
  configOverride?: ResolvedContentModerationConfig;
}) {
  if (!isCnComplianceEnabled()) return;

  const config =
    params.configOverride ??
    resolveContentModerationConfig(await getConfig<SecurityConfig>('security'));

  if (!config.enabled || !config.checkImages) return;
  if (!config.tencent.enabled || !config.tencent.configured) return;

  const urls = dedupeHttpUrls(params.imageUrls);
  if (urls.length === 0) return;

  let cursor = 0;
  let blockedDecision: { url: string; decision: TencentModerationDecision } | null = null;
  let failClosedError: HTTPException | null = null;

  const worker = async () => {
    while (cursor < urls.length && !blockedDecision && !failClosedError) {
      const imageUrl = urls[cursor++];
      try {
        const decision = await moderateImageWithTencent(config.tencent, { imageUrl });
        if (decision.blocked && !blockedDecision) {
          blockedDecision = { url: imageUrl, decision };
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Tencent image moderation failed:', {
          code: error instanceof TencentModerationError ? error.code : 'unknown',
          message: error instanceof Error ? error.message : String(error),
        });
        if (config.tencent.failurePolicy === 'fail_closed' && !failClosedError) {
          failClosedError = new HTTPException(503, {
            message: '内容安全审核服务暂不可用，请稍后重试',
          });
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(IMAGE_MODERATION_CONCURRENCY, urls.length) }, () => worker())
  );

  if (blockedDecision) {
    const blocked = blockedDecision as { url: string; decision: TencentModerationDecision };
    await recordModerationBlock({
      scene: 'image',
      matchedWord: formatTencentMatchedSummary(blocked.decision),
      excerpt: blocked.url,
      userId: params.user?.id ?? null,
      username: params.user?.username ?? null,
      ip: params.ip ?? null,
    });
    throw new HTTPException(400, {
      message: '图片未通过内容安全审核，请更换后重试',
    });
  }

  if (failClosedError) {
    throw failClosedError;
  }
}

export async function assertContentAllowed(params: {
  scene: ModerationScene;
  texts: Array<string | null | undefined>;
  user?: ModerationUserContext;
  ip?: string | null;
  imageUrls?: Array<string | null | undefined>;
}) {
  if (!isCnComplianceEnabled()) return;

  const securityConfig = await getConfig<SecurityConfig>('security');
  const config = resolveContentModerationConfig(securityConfig);

  if (!config.enabled) return;
  if (params.scene === 'public_note' && !config.checkPublicNotes) return;
  if (params.scene === 'profile' && !config.checkProfile) return;
  if (params.scene === 'reaction' && !config.checkReactions) return;
  if (params.scene === 'ai_input' && !config.checkAiChat) return;

  const blockedMessage =
    params.scene === 'ai_input'
      ? '提问内容未通过安全审核，请调整表述后重试'
      : '内容未通过安全审核，暂不支持公开发布或保存';
  const localBlockedMessage =
    params.scene === 'ai_input'
      ? '提问内容包含敏感词，请调整表述后重试'
      : '内容包含敏感词，暂不支持公开发布或保存';

  const nonEmptyTexts = params.texts
    .map((item) => item?.trim())
    .filter((item): item is string => Boolean(item));

  if (nonEmptyTexts.length > 0) {
    // 1. Local DFA fast path (<1ms) runs before any external cloud API call.
    const hit = findBlockedWordWithConfig(nonEmptyTexts, {
      blockWords: config.blockWords,
      allowWords: config.allowWords,
    });
    if (hit) {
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
        message: localBlockedMessage,
      });
    }
  }

  // 2. Run Tencent TMS text check and IMS image check in parallel to minimize publish latency.
  const shouldSkipCloudText =
    nonEmptyTexts.length === 0 ||
    (params.scene === 'reaction' && nonEmptyTexts.every((item) => isPresetReaction(item)));
  const hasImages = Boolean(params.imageUrls && params.imageUrls.length > 0);

  const tasks: Array<Promise<void>> = [];

  if (!shouldSkipCloudText) {
    tasks.push(
      (async () => {
        const decision = await runTencentTextCheck(config, {
          scene: params.scene,
          text: nonEmptyTexts.join('\n'),
          userId: params.user?.id,
        });
        if (decision?.blocked) {
          await recordModerationBlock({
            scene: params.scene,
            matchedWord: formatTencentMatchedSummary(decision),
            excerpt: buildCompactExcerpt(nonEmptyTexts),
            userId: params.user?.id ?? null,
            username: params.user?.username ?? null,
            ip: params.ip ?? null,
          });
          throw new HTTPException(400, {
            message: blockedMessage,
          });
        }
      })()
    );
  }

  if (hasImages) {
    tasks.push(
      assertImagesAllowed({
        imageUrls: params.imageUrls ?? [],
        user: params.user,
        ip: params.ip,
        configOverride: config,
      })
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

export async function assertAiInputAllowed(params: {
  message: string;
  user?: ModerationUserContext;
  ip?: string | null;
}) {
  await assertContentAllowed({
    scene: 'ai_input',
    texts: [params.message],
    user: params.user,
    ip: params.ip,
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

function extractModerationImageUrlFromAttachment(row: {
  url?: string | null;
  compressUrl?: string | null;
  posterUrl?: string | null;
  details?: unknown;
}): string | null {
  const details =
    row.details && typeof row.details === 'object' ? (row.details as Record<string, unknown>) : {};
  const mediaKind = typeof details.mediaKind === 'string' ? details.mediaKind : '';
  const mimetype = typeof details.mimetype === 'string' ? details.mimetype.toLowerCase() : '';

  if (mediaKind === 'video' || mimetype.startsWith('video/')) {
    return isHttpUrl(row.posterUrl) ? row.posterUrl : null;
  }
  if (isHttpUrl(row.compressUrl)) return row.compressUrl;
  if (isHttpUrl(row.url)) return row.url;
  if (isHttpUrl(row.posterUrl)) return row.posterUrl;
  return null;
}

function extractModerationImageUrlFromPendingInput(
  urlPrefix: string,
  item: FinalizeAttachmentInput
): string | null {
  const prefix = urlPrefix.replace(/\/+$/, '');
  const toUrl = (key?: string | null) => {
    const trimmed = key?.trim().replace(/^\/+/, '');
    if (!trimmed) return null;
    const candidate = `${prefix}/${trimmed}`;
    return isHttpUrl(candidate) ? candidate : null;
  };
  const mimetype = item.mimetype?.toLowerCase() ?? '';
  if (item.mediaKind === 'video' || mimetype.startsWith('video/')) {
    return toUrl(item.posterKey);
  }
  return toUrl(item.compressedKey) ?? toUrl(item.originalKey) ?? toUrl(item.posterKey);
}

async function fetchOwnedAttachmentImageUrls(params: {
  userId?: string;
  ownerIds?: readonly string[];
  attachmentIds?: Array<string | null | undefined>;
  noteId?: string | null;
}): Promise<string[]> {
  const effectiveOwnerIds = Array.from(
    new Set(
      (params.ownerIds && params.ownerIds.length > 0
        ? params.ownerIds
        : params.userId
          ? [params.userId]
          : []
      ).filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );
  if (effectiveOwnerIds.length === 0) return [];
  const ownerClause =
    effectiveOwnerIds.length === 1
      ? eq(attachments.userid, effectiveOwnerIds[0]!)
      : inArray(attachments.userid, effectiveOwnerIds);
  const urls: string[] = [];

  const validIds = Array.from(
    new Set(
      (params.attachmentIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      )
    )
  );

  if (validIds.length > 0) {
    const rows = await db
      .select({
        url: attachments.url,
        compressUrl: attachments.compressUrl,
        posterUrl: attachments.posterUrl,
        details: attachments.details,
      })
      .from(attachments)
      .where(and(inArray(attachments.id, validIds), ownerClause));
    for (const row of rows) {
      const candidate = extractModerationImageUrlFromAttachment(row);
      if (candidate) urls.push(candidate);
    }
  }

  if (params.noteId) {
    const rows = await db
      .select({
        url: attachments.url,
        compressUrl: attachments.compressUrl,
        posterUrl: attachments.posterUrl,
        details: attachments.details,
      })
      .from(attachments)
      .where(and(eq(attachments.roteid, params.noteId), ownerClause));
    for (const row of rows) {
      const candidate = extractModerationImageUrlFromAttachment(row);
      if (candidate) urls.push(candidate);
    }
  }

  return dedupeHttpUrls(urls);
}

export async function assertPublicNoteContentAllowed(params: {
  title?: string | null;
  content?: string | null;
  tags?: string[] | null;
  articleId?: string | null;
  attachmentIds?: string[] | null;
  noteId?: string | null;
  skipExistingNoteAttachments?: boolean;
  previousContent?: string | null;
  imageUrls?: Array<string | null | undefined>;
  user?: ModerationUserContext;
  ip?: string | null;
}) {
  if (!isCnComplianceEnabled()) return;

  const [articleContent, attachmentImageUrls] = await Promise.all([
    fetchOwnedArticleContent(params.user?.id, params.articleId),
    fetchOwnedAttachmentImageUrls({
      userId: params.user?.id,
      attachmentIds: params.attachmentIds ?? undefined,
      noteId: params.skipExistingNoteAttachments ? null : params.noteId,
    }),
  ]);

  const previousMarkdownImages =
    params.skipExistingNoteAttachments && params.previousContent
      ? new Set(extractMarkdownImageUrls([params.previousContent]))
      : null;
  const markdownImageUrls = extractMarkdownImageUrls([params.content, articleContent]).filter(
    (url) => !previousMarkdownImages || !previousMarkdownImages.has(url)
  );

  const allImageUrls = dedupeHttpUrls([
    ...(params.imageUrls ?? []),
    ...attachmentImageUrls,
    ...markdownImageUrls,
  ]);

  await assertContentAllowed({
    scene: 'public_note',
    texts: [params.title, params.content, articleContent, ...(params.tags ?? [])],
    imageUrls: allImageUrls,
    user: params.user,
    ip: params.ip,
  });
}

export async function assertProfileContentAllowed(params: {
  nickname?: string | null;
  description?: string | null;
  username?: string | null;
  avatar?: string | null;
  cover?: string | null;
  avatarAttachmentId?: string | null;
  coverAttachmentId?: string | null;
  attachmentOwnerIds?: readonly string[];
  user?: ModerationUserContext;
  ip?: string | null;
}) {
  if (!isCnComplianceEnabled()) return;

  const attachmentUrls = await fetchOwnedAttachmentImageUrls({
    userId: params.user?.id,
    ownerIds: params.attachmentOwnerIds,
    attachmentIds: [params.avatarAttachmentId, params.coverAttachmentId],
  });
  const imageUrls = dedupeHttpUrls([params.avatar, params.cover, ...attachmentUrls]);

  await assertContentAllowed({
    scene: 'profile',
    texts: [params.nickname, params.description, params.username],
    imageUrls,
    user: params.user,
    ip: params.ip,
  });
}

/**
 * Validates newly uploaded attachments bound directly to an existing public note BEFORE
 * persisting rows or completing upload reservations (avoiding rollback deletion of existing attachments).
 */
export async function assertPublicNotePendingAttachmentsAllowed(params: {
  noteId?: string | null;
  pendingAttachments: ReadonlyArray<FinalizeAttachmentInput>;
  user?: ModerationUserContext;
  ip?: string | null;
}): Promise<void> {
  if (!isCnComplianceEnabled() || !params.noteId || params.pendingAttachments.length === 0) return;

  const [securityConfig, storageConfig] = await Promise.all([
    getConfig<SecurityConfig>('security'),
    getConfig<StorageConfig>('storage'),
  ]);
  const config = resolveContentModerationConfig(securityConfig);
  if (
    !config.enabled ||
    !config.checkImages ||
    !config.tencent.enabled ||
    !config.tencent.configured
  ) {
    return;
  }
  const urlPrefix = storageConfig?.urlPrefix?.trim();
  if (!urlPrefix) return;

  const [note] = await db
    .select({ state: rotes.state, authorid: rotes.authorid })
    .from(rotes)
    .where(eq(rotes.id, params.noteId))
    .limit(1);

  if (!note || note.state !== 'public') return;
  if (params.user?.id && note.authorid !== params.user.id) return;

  const imageUrls = dedupeHttpUrls(
    params.pendingAttachments.map((item) =>
      extractModerationImageUrlFromPendingInput(urlPrefix, item)
    )
  );
  if (imageUrls.length === 0) return;

  await assertImagesAllowed({
    imageUrls,
    user: params.user,
    ip: params.ip,
    configOverride: config,
  });
}

export async function testContentModeration(
  text: string,
  overrides?: {
    mode?: ModerationScene;
    imageUrl?: string;
    blockWords?: string[];
    allowWords?: string[];
    tencent?: Partial<TencentContentModerationConfig>;
  }
) {
  const securityConfig = await getConfig<SecurityConfig>('security');
  const config = resolveContentModerationConfig(securityConfig);
  const mode: ModerationScene = overrides?.mode ?? 'public_note';

  const blockWords = Array.isArray(overrides?.blockWords)
    ? overrides.blockWords.map((w) => w.trim()).filter(Boolean)
    : config.blockWords;
  const allowWords = Array.isArray(overrides?.allowWords)
    ? overrides.allowWords.map((w) => w.trim()).filter(Boolean)
    : config.allowWords;

  const tencentConfig = overrides?.tencent
    ? resolveTencentModerationConfig({
        ...securityConfig?.contentModeration?.tencent,
        ...overrides.tencent,
      })
    : config.tencent;

  const checkedWordCount = getActiveModerationWordCount({ blockWords });

  if (mode === 'image') {
    const targetUrl = (overrides?.imageUrl || text).trim();
    if (!tencentConfig.enabled || !tencentConfig.configured) {
      return {
        mode,
        blocked: false,
        provider: 'none' as const,
        matchedWord: null,
        category: null,
        categoryLabel: null,
        checkedWordCount,
        durationMs: 0,
        enabled: config.enabled,
        tencent: {
          enabled: tencentConfig.enabled,
          configured: tencentConfig.configured,
          checked: false,
          error: !tencentConfig.enabled
            ? '腾讯云内容安全未开启'
            : '请先配置腾讯云 SecretId 与 SecretKey',
        },
      };
    }

    try {
      const decision = await moderateImageWithTencent(tencentConfig, { imageUrl: targetUrl });
      return {
        mode,
        blocked: decision.blocked,
        provider: decision.blocked ? ('tencent' as const) : ('none' as const),
        matchedWord: decision.blocked ? formatTencentMatchedSummary(decision) : null,
        category: decision.blocked ? 'tencent' : null,
        categoryLabel: decision.blocked
          ? decision.subLabel || decision.label || '腾讯云图片审核'
          : null,
        checkedWordCount,
        durationMs: decision.durationMs,
        enabled: config.enabled,
        tencent: {
          enabled: true,
          configured: true,
          checked: true,
          ...decision,
        },
      };
    } catch (error) {
      return {
        mode,
        blocked: false,
        provider: 'none' as const,
        matchedWord: null,
        category: null,
        categoryLabel: null,
        checkedWordCount,
        durationMs: 0,
        enabled: config.enabled,
        tencent: {
          enabled: true,
          configured: true,
          checked: false,
          error: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  const start = performance.now();
  const hit = findBlockedWordWithConfig([text], {
    blockWords,
    allowWords,
  });
  const localDurationMs = Math.round((performance.now() - start) * 100) / 100;

  let tencentResult:
    | ({
        enabled: boolean;
        configured: boolean;
        checked: boolean;
        error?: string;
      } & Partial<TencentModerationDecision>)
    | undefined;

  if (tencentConfig.enabled && tencentConfig.configured) {
    try {
      const decision = await moderateTextWithTencent(tencentConfig, { text });
      tencentResult = {
        enabled: true,
        configured: true,
        checked: true,
        ...decision,
      };
    } catch (error) {
      tencentResult = {
        enabled: true,
        configured: true,
        checked: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  } else {
    tencentResult = {
      enabled: tencentConfig.enabled,
      configured: tencentConfig.configured,
      checked: false,
    };
  }

  const tencentBlocked = Boolean(tencentResult?.checked && tencentResult.blocked);
  const blocked = Boolean(hit) || tencentBlocked;
  const durationMs = Math.round((localDurationMs + (tencentResult?.durationMs ?? 0)) * 100) / 100;

  if (hit) {
    return {
      mode,
      blocked: true,
      provider: 'local' as const,
      matchedWord: hit.matchedWord,
      category: hit.category,
      categoryLabel: hit.categoryLabel,
      checkedWordCount,
      durationMs,
      enabled: config.enabled,
      tencent: tencentResult,
    };
  }

  if (tencentBlocked && tencentResult) {
    const decision = tencentResult as TencentModerationDecision;
    return {
      mode,
      blocked: true,
      provider: 'tencent' as const,
      matchedWord: formatTencentMatchedSummary(decision),
      category: 'tencent',
      categoryLabel: decision.subLabel || decision.label || '腾讯云内容安全',
      checkedWordCount,
      durationMs,
      enabled: config.enabled,
      tencent: tencentResult,
    };
  }

  return {
    mode,
    blocked,
    provider: 'none' as const,
    matchedWord: null,
    category: null,
    categoryLabel: null,
    checkedWordCount,
    durationMs,
    enabled: config.enabled,
    tencent: tencentResult,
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
