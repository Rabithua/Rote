import type {
  BuiltinLexiconCategory,
  ContentModerationConfig,
  SecurityConfig,
} from '../types/config';
import {
  ALL_BUILTIN_LEXICON_CATEGORIES,
  BUILTIN_LEXICON_CATEGORY_META,
  getBuiltinCategoryWords,
  isBuiltinLexiconCategory,
} from './lexicon';

export type ModerationScene = 'public_note' | 'profile' | 'reaction';
export type ModerationCategory = BuiltinLexiconCategory | 'custom';

export interface ResolvedContentModerationConfig {
  enabled: boolean;
  builtinCategories: BuiltinLexiconCategory[];
  blockWords: string[];
  allowWords: string[];
  checkPublicNotes: boolean;
  checkProfile: boolean;
  checkReactions: boolean;
}

export interface ModerationHit {
  matchedWord: string;
  category: ModerationCategory;
  categoryLabel: string;
  excerpt: string;
}

export const CUSTOM_CATEGORY_LABEL = '自定义词库';

export const DEFAULT_BLOCK_WORDS: readonly string[] = ['违禁测试词'];

export const DEFAULT_CONTENT_MODERATION_CONFIG: ResolvedContentModerationConfig = {
  enabled: true,
  builtinCategories: [...ALL_BUILTIN_LEXICON_CATEGORIES],
  blockWords: [...DEFAULT_BLOCK_WORDS],
  allowWords: [],
  checkPublicNotes: true,
  checkProfile: true,
  checkReactions: true,
};

export function getModerationCategoryLabel(category: ModerationCategory): string {
  if (category === 'custom') return CUSTOM_CATEGORY_LABEL;
  return BUILTIN_LEXICON_CATEGORY_META[category]?.label ?? category;
}

export function isCustomReactionAllowed(securityConfig?: Partial<SecurityConfig> | null): boolean {
  return securityConfig?.allowCustomReactions === true;
}

function dedupeWords(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export function resolveContentModerationConfig(
  securityConfig?: Partial<SecurityConfig> | null
): ResolvedContentModerationConfig {
  const configured = securityConfig?.contentModeration as
    | Partial<ContentModerationConfig>
    | undefined;
  if (!configured) {
    return {
      ...DEFAULT_CONTENT_MODERATION_CONFIG,
      builtinCategories: [...DEFAULT_CONTENT_MODERATION_CONFIG.builtinCategories],
      blockWords: [...DEFAULT_CONTENT_MODERATION_CONFIG.blockWords],
      allowWords: [],
    };
  }
  const builtinCategories = Array.isArray(configured.builtinCategories)
    ? Array.from(new Set(configured.builtinCategories.filter(isBuiltinLexiconCategory)))
    : [...ALL_BUILTIN_LEXICON_CATEGORIES];

  return {
    enabled: configured.enabled ?? true,
    builtinCategories,
    blockWords: Array.isArray(configured.blockWords)
      ? dedupeWords(configured.blockWords)
      : [...DEFAULT_BLOCK_WORDS],
    allowWords: Array.isArray(configured.allowWords) ? dedupeWords(configured.allowWords) : [],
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

function isPureAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) >= 128) return false;
  }
  return true;
}

function isAsciiWordChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 122);
}

function buildExcerpt(source: string, maxLen = 160): string {
  const compact = source.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1)}…`;
}

interface TrieMatch {
  word: string;
  category: ModerationCategory;
}

interface TrieNode {
  children: Map<string, TrieNode>;
  match?: TrieMatch;
}

interface CompiledMatcher {
  asciiRoot: TrieNode;
  cjkRoot: TrieNode;
  hasAscii: boolean;
  hasCjk: boolean;
  wordCount: number;
}

function createTrieNode(): TrieNode {
  return { children: new Map() };
}

function insertWord(root: TrieNode, pattern: string, match: TrieMatch) {
  let node = root;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    let next = node.children.get(ch);
    if (!next) {
      next = createTrieNode();
      node.children.set(ch, next);
    }
    node = next;
  }
  if (!node.match) {
    node.match = match;
  }
}

function compileMatcher(
  entries: Iterable<{ word: string; category: ModerationCategory }>
): CompiledMatcher {
  const asciiRoot = createTrieNode();
  const cjkRoot = createTrieNode();
  let hasAscii = false;
  let hasCjk = false;
  let wordCount = 0;

  for (const entry of entries) {
    const raw = entry.word.trim();
    const normalized = normalizeTextForModeration(raw);
    if (!normalized) continue;
    wordCount += 1;

    if (isPureAscii(normalized)) {
      hasAscii = true;
      insertWord(asciiRoot, normalized, { word: raw, category: entry.category });
    } else {
      const compact = normalized.replace(/\s+/g, '');
      if (!compact) continue;
      hasCjk = true;
      insertWord(cjkRoot, compact, { word: raw, category: entry.category });
    }
  }

  return { asciiRoot, cjkRoot, hasAscii, hasCjk, wordCount };
}

function scanTrie(text: string, root: TrieNode, requireAsciiBoundary: boolean): TrieMatch | null {
  const len = text.length;
  for (let i = 0; i < len; i++) {
    if (requireAsciiBoundary && i > 0 && isAsciiWordChar(text.charCodeAt(i - 1))) {
      continue;
    }
    let node: TrieNode | undefined = root.children.get(text[i]);
    if (!node) continue;
    let j = i;
    while (node) {
      if (node.match) {
        if (!requireAsciiBoundary || j + 1 >= len || !isAsciiWordChar(text.charCodeAt(j + 1))) {
          return node.match;
        }
      }
      j += 1;
      if (j >= len) break;
      node = node.children.get(text[j]);
    }
  }
  return null;
}

// Mask allowlisted phrases with NUL barriers so adjacent characters never merge into false hits.
function maskAllowWords(text: string, allowWords: readonly string[], compact: boolean): string {
  let masked = text;
  for (const raw of allowWords) {
    const normalized = normalizeTextForModeration(raw);
    const needle = compact ? normalized.replace(/\s+/g, '') : normalized;
    if (!needle) continue;
    if (masked.includes(needle)) {
      masked = masked.split(needle).join('\u0000');
    }
  }
  return masked;
}

const builtinMatcherCache = new Map<string, CompiledMatcher>();
let customMatcherCache: { key: string; matcher: CompiledMatcher } | null = null;

function getBuiltinMatcher(categories: readonly BuiltinLexiconCategory[]): CompiledMatcher {
  const sorted = [...categories].sort();
  const cacheKey = sorted.join(',');
  const cached = builtinMatcherCache.get(cacheKey);
  if (cached) return cached;

  const entries: Array<{ word: string; category: ModerationCategory }> = [];
  for (const category of sorted) {
    for (const word of getBuiltinCategoryWords(category)) {
      entries.push({ word, category });
    }
  }
  const compiled = compileMatcher(entries);
  if (builtinMatcherCache.size >= 8) {
    builtinMatcherCache.clear();
  }
  builtinMatcherCache.set(cacheKey, compiled);
  return compiled;
}

function getCustomMatcher(words: readonly string[]): CompiledMatcher {
  const key = words.join('\n');
  if (customMatcherCache && customMatcherCache.key === key) {
    return customMatcherCache.matcher;
  }
  const compiled = compileMatcher(words.map((word) => ({ word, category: 'custom' as const })));
  customMatcherCache = { key, matcher: compiled };
  return compiled;
}

function matchWithMatcher(
  normalizedText: string,
  compactText: string,
  matcher: CompiledMatcher
): TrieMatch | null {
  if (matcher.hasCjk) {
    const cjkHit = scanTrie(compactText, matcher.cjkRoot, false);
    if (cjkHit) return cjkHit;
  }
  if (matcher.hasAscii) {
    const asciiHit = scanTrie(normalizedText, matcher.asciiRoot, true);
    if (asciiHit) return asciiHit;
  }
  return null;
}

export function getActiveModerationWordCount(options: {
  builtinCategories?: readonly BuiltinLexiconCategory[];
  blockWords?: readonly string[];
}): number {
  const seen = new Set<string>();
  for (const category of options.builtinCategories ?? []) {
    for (const word of getBuiltinCategoryWords(category)) {
      const normalized = normalizeTextForModeration(word);
      if (!normalized) continue;
      seen.add(isPureAscii(normalized) ? normalized : normalized.replace(/\s+/g, ''));
    }
  }
  for (const word of options.blockWords ?? []) {
    const normalized = normalizeTextForModeration(word);
    if (!normalized) continue;
    seen.add(isPureAscii(normalized) ? normalized : normalized.replace(/\s+/g, ''));
  }
  return seen.size;
}

export function getStartOfDayInTimeZone(
  now: Date = new Date(),
  timeZone: string = process.env.TZ || 'Asia/Shanghai'
): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const getPart = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
    const zonedAsUtcMs = Date.UTC(
      getPart('year'),
      getPart('month') - 1,
      getPart('day'),
      getPart('hour'),
      getPart('minute'),
      getPart('second')
    );
    const offsetMs = zonedAsUtcMs - Math.floor(now.getTime() / 1000) * 1000;
    const midnightZonedAsUtcMs = Date.UTC(getPart('year'), getPart('month') - 1, getPart('day'));
    return new Date(midnightZonedAsUtcMs - offsetMs);
  } catch {
    const fallback = new Date(now);
    fallback.setHours(0, 0, 0, 0);
    return fallback;
  }
}

export function findBlockedWordWithConfig(
  texts: Array<string | null | undefined>,
  options: {
    builtinCategories?: readonly BuiltinLexiconCategory[];
    blockWords?: readonly string[];
    allowWords?: readonly string[];
  }
): ModerationHit | null {
  const customWords = options.blockWords ?? [];
  const builtinCategories = options.builtinCategories ?? [];
  const allowWords = options.allowWords ?? [];

  const customMatcher = customWords.length > 0 ? getCustomMatcher(customWords) : null;
  const builtinMatcher = builtinCategories.length > 0 ? getBuiltinMatcher(builtinCategories) : null;

  if (!customMatcher && !builtinMatcher) return null;

  for (const text of texts) {
    if (!text) continue;
    const normalized = normalizeTextForModeration(text);
    const compact = normalized.replace(/\s+/g, '');
    const screenedNormalized =
      allowWords.length > 0 ? maskAllowWords(normalized, allowWords, false) : normalized;
    const screenedCompact =
      allowWords.length > 0 ? maskAllowWords(compact, allowWords, true) : compact;

    // Check custom block words first so admin-added rules take clear priority.
    const hit =
      (customMatcher && matchWithMatcher(screenedNormalized, screenedCompact, customMatcher)) ||
      (builtinMatcher && matchWithMatcher(screenedNormalized, screenedCompact, builtinMatcher));

    if (hit) {
      return {
        matchedWord: hit.word,
        category: hit.category,
        categoryLabel: getModerationCategoryLabel(hit.category),
        excerpt: buildExcerpt(text),
      };
    }
  }

  return null;
}

// Legacy helper kept for direct word-list checks and backwards compatibility.
export function findBlockedWord(
  texts: Array<string | null | undefined>,
  blockWords: readonly string[],
  allowWords: readonly string[] = []
): { matchedWord: string; excerpt: string } | null {
  const hit = findBlockedWordWithConfig(texts, {
    builtinCategories: [],
    blockWords,
    allowWords,
  });
  if (!hit) return null;
  return {
    matchedWord: hit.matchedWord,
    excerpt: hit.excerpt,
  };
}
