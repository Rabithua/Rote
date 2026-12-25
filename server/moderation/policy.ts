import type { ContentModerationConfig, SecurityConfig } from '../types/config';

export type ModerationScene = 'public_note' | 'profile' | 'reaction';

export const DEFAULT_BLOCK_WORDS: readonly string[] = [
  '违禁测试词',
  '赌博',
  '博彩',
  '六合彩',
  '线上赌场',
  '色情',
  '招嫖',
  '裸聊',
  '代开发票',
  '办假证',
  '枪支弹药',
  '炸药制作',
  '冰毒',
  '海洛因',
  '大麻出售',
  '刷单兼职',
  '电信诈骗',
  '跑分洗钱',
  '翻墙代理',
  'VPN出售',
  '法轮功',
];

export const DEFAULT_CONTENT_MODERATION_CONFIG: ContentModerationConfig = {
  enabled: true,
  blockWords: [...DEFAULT_BLOCK_WORDS],
  checkPublicNotes: true,
  checkProfile: true,
  checkReactions: true,
};

export function isCustomReactionAllowed(securityConfig?: Partial<SecurityConfig> | null): boolean {
  return securityConfig?.allowCustomReactions === true;
}

export function resolveContentModerationConfig(
  securityConfig?: Partial<SecurityConfig> | null
): ContentModerationConfig {
  const configured = securityConfig?.contentModeration;
  if (!configured) {
    return {
      ...DEFAULT_CONTENT_MODERATION_CONFIG,
      blockWords: [...DEFAULT_CONTENT_MODERATION_CONFIG.blockWords],
    };
  }
  return {
    enabled: configured.enabled ?? true,
    blockWords: Array.isArray(configured.blockWords)
      ? configured.blockWords.map((w) => w.trim()).filter(Boolean)
      : [...DEFAULT_BLOCK_WORDS],
    checkPublicNotes: configured.checkPublicNotes ?? true,
    checkProfile: configured.checkProfile ?? true,
    checkReactions: configured.checkReactions ?? true,
  };
}

export function normalizeTextForModeration(input: string): string {
  return input
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function buildExcerpt(source: string, maxLen = 160): string {
  const compact = source.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1)}…`;
}

export function findBlockedWord(
  texts: Array<string | null | undefined>,
  blockWords: readonly string[]
): { matchedWord: string; excerpt: string } | null {
  const normalizedWords = blockWords
    .map((word) => ({ raw: word.trim(), normalized: normalizeTextForModeration(word.trim()) }))
    .filter((entry) => entry.normalized.length > 0);

  if (normalizedWords.length === 0) return null;

  for (const text of texts) {
    if (!text) continue;
    const normalizedText = normalizeTextForModeration(text);
    const compactText = normalizedText.replace(/\s+/g, '');
    for (const word of normalizedWords) {
      const compactWord = word.normalized.replace(/\s+/g, '');
      if (
        normalizedText.includes(word.normalized) ||
        (compactWord.length >= 2 && compactText.includes(compactWord))
      ) {
        return {
          matchedWord: word.raw,
          excerpt: buildExcerpt(text),
        };
      }
    }
  }

  return null;
}
