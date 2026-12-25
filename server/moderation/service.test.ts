import { describe, expect, it } from 'bun:test';
import {
  ALL_BUILTIN_LEXICON_CATEGORIES,
  getBuiltinLexiconCatalog,
  loadBuiltinLexicon,
} from './lexicon';
import {
  DEFAULT_BLOCK_WORDS,
  findBlockedWord,
  findBlockedWordWithConfig,
  getActiveModerationWordCount,
  getStartOfDayInTimeZone,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
} from './policy';
import { isPresetReaction, mayAddReaction } from '../reactions/policy';
import { parseSecuritySettingsUpdate } from '../settings/securitySettings';

describe('content moderation & reaction policy', () => {
  it('defaults to disabling custom reactions and enabling moderation with 4 built-in categories', () => {
    expect(isCustomReactionAllowed(null)).toBe(false);
    expect(isCustomReactionAllowed({ allowCustomReactions: true })).toBe(true);

    const cfg = resolveContentModerationConfig(null);
    expect(cfg.enabled).toBe(true);
    expect(cfg.checkPublicNotes).toBe(true);
    expect(cfg.checkProfile).toBe(true);
    expect(cfg.checkReactions).toBe(true);
    expect(cfg.builtinCategories).toEqual([...ALL_BUILTIN_LEXICON_CATEGORIES]);
    expect(cfg.blockWords).toEqual([...DEFAULT_BLOCK_WORDS]);
    expect(cfg.allowWords).toEqual([]);

    const catalog = getBuiltinLexiconCatalog();
    expect(catalog.length).toBe(4);
    for (const item of catalog) {
      expect(item.wordCount).toBeGreaterThan(400);
    }
    expect(
      getActiveModerationWordCount({
        builtinCategories: cfg.builtinCategories,
        blockWords: cfg.blockWords,
      })
    ).toBeGreaterThan(3000);
  });

  it('matches blocked words via DFA across built-in categories, custom words, and obfuscation', () => {
    expect(normalizeTextForModeration('VPN\u200B出售')).toBe('vpn出售');

    const benign =
      '今天记录一下 TypeScript、React 和 Docker 的性能优化笔记，顺便整理分析 analytics 数据与网络代理配置。';
    expect(
      findBlockedWordWithConfig([benign], {
        builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
        blockWords: DEFAULT_BLOCK_WORDS,
      })
    ).toBeNull();

    const customHit = findBlockedWordWithConfig(['包含 违禁\u200B测试词 的公开笔记'], {
      builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
      blockWords: DEFAULT_BLOCK_WORDS,
    });
    expect(customHit).toEqual({
      matchedWord: '违禁测试词',
      category: 'custom',
      categoryLabel: '自定义词库',
      excerpt: '包含 违禁\u200B测试词 的公开笔记',
    });

    const violenceHit = findBlockedWordWithConfig(['严禁私造枪支弹药'], {
      builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
      blockWords: [],
    });
    expect(violenceHit?.category).toBe('violence_weapons');
    expect(violenceHit?.categoryLabel).toBe('暴恐与涉枪涉爆');

    const illegalHit = findBlockedWordWithConfig(['出售 vpn 出售 通道'], {
      builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
      blockWords: [],
    });
    expect(illegalHit?.category).toBe('illegal_black');
    expect(illegalHit?.matchedWord).toBe('vpn出售');

    // Legacy direct helper remains compatible
    expect(findBlockedWord(['包含 赌博 内容'], ['赌博'])?.matchedWord).toBe('赌博');
  });

  it('respects ASCII word boundaries, category toggles, and allowlist masking', () => {
    // Pure ASCII words require word boundaries so normal English words are not false-matched
    expect(
      findBlockedWordWithConfig(['The heroine saved the day in analytics'], {
        builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
        blockWords: ['heroin', 'anal'],
      })
    ).toBeNull();
    expect(
      findBlockedWordWithConfig(['sell heroin online'], {
        builtinCategories: [],
        blockWords: ['heroin'],
      })?.matchedWord
    ).toBe('heroin');

    // Disabling illegal_black stops matching built-in gambling words
    expect(
      findBlockedWordWithConfig(['禁止参与线上赌场'], {
        builtinCategories: ['violence_weapons'],
        blockWords: [],
      })
    ).toBeNull();

    // Allowlist masks safe phrases without allowing the same word outside the phrase
    expect(
      findBlockedWordWithConfig(['这篇合规说明讨论如何防范电信诈骗风险'], {
        builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
        blockWords: [],
        allowWords: ['防范电信诈骗'],
      })
    ).toBeNull();
    expect(
      findBlockedWordWithConfig(['防范电信诈骗很重要，但有人搞电信诈骗'], {
        builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
        blockWords: [],
        allowWords: ['防范电信诈骗'],
      })?.matchedWord
    ).toBe('电信诈骗');
  });

  it('scans long text against the full built-in lexicon in milliseconds', () => {
    const lexicon = loadBuiltinLexicon();
    expect(Object.keys(lexicon).length).toBe(4);
    const longNote =
      '这是一段用于性能测试的正常中文技术开发笔记内容，记录日常研发进展与复盘。'.repeat(40);
    // Warm up compiled DFA cache
    findBlockedWordWithConfig([longNote], {
      builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
      blockWords: DEFAULT_BLOCK_WORDS,
    });

    const start = performance.now();
    for (let i = 0; i < 20; i++) {
      expect(
        findBlockedWordWithConfig([longNote], {
          builtinCategories: ALL_BUILTIN_LEXICON_CATEGORIES,
          blockWords: DEFAULT_BLOCK_WORDS,
        })
      ).toBeNull();
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(100);
  });

  it('restricts authenticated reactions to preset emojis when custom reactions are disabled', () => {
    expect(isPresetReaction('❤️')).toBe(true);
    expect(isPresetReaction('自定义评论')).toBe(false);
    expect(mayAddReaction(true, '❤️', false)).toBe(true);
    expect(mayAddReaction(true, '自定义评论', false)).toBe(false);
    expect(mayAddReaction(true, '自定义评论', true)).toBe(true);
    expect(mayAddReaction(false, '❤️', true)).toBe(true);
    expect(mayAddReaction(false, '自定义评论', true)).toBe(false);
  });

  it('validates and deduplicates contentModeration builtinCategories, blockWords, and allowWords', () => {
    const parsed = parseSecuritySettingsUpdate({
      allowCustomReactions: false,
      contentModeration: {
        enabled: true,
        builtinCategories: ['violence_weapons', 'politics', 'politics'],
        blockWords: [' 违禁测试词 ', '赌博', '赌博', ''],
        allowWords: [' 防范电信诈骗 ', '防范电信诈骗', ''],
        checkPublicNotes: true,
        checkProfile: true,
        checkReactions: false,
      },
    });
    expect(parsed.allowCustomReactions).toBe(false);
    expect(parsed.contentModeration).toEqual({
      enabled: true,
      builtinCategories: ['violence_weapons', 'politics'],
      blockWords: ['违禁测试词', '赌博'],
      allowWords: ['防范电信诈骗'],
      checkPublicNotes: true,
      checkProfile: true,
      checkReactions: false,
    });

    expect(() =>
      parseSecuritySettingsUpdate({
        contentModeration: {
          enabled: true,
          builtinCategories: ['unknown_category'],
          blockWords: [],
          checkPublicNotes: true,
          checkProfile: true,
          checkReactions: true,
        },
      })
    ).toThrow('security_settings_invalid');
  });

  it('deduplicates overlapping custom and built-in words in active word count and resolves timezone day start', () => {
    const baseCount = getActiveModerationWordCount({
      builtinCategories: ['illegal_black'],
      blockWords: [],
    });
    const withDuplicate = getActiveModerationWordCount({
      builtinCategories: ['illegal_black'],
      blockWords: ['赌博', '赌博', '专属测试词'],
    });
    expect(withDuplicate).toBe(baseCount + 1);

    // 2026-12-24T17:00:00Z is 2026-12-25 01:00 Asia/Shanghai -> midnight is 2026-12-24T16:00:00Z
    expect(
      getStartOfDayInTimeZone(new Date('2026-12-24T17:00:00.000Z'), 'Asia/Shanghai').toISOString()
    ).toBe('2026-12-24T16:00:00.000Z');
    // 2026-12-25T01:30:00Z is 2026-12-25 09:30 Asia/Shanghai -> same midnight
    expect(
      getStartOfDayInTimeZone(new Date('2026-12-25T01:30:00.000Z'), 'Asia/Shanghai').toISOString()
    ).toBe('2026-12-24T16:00:00.000Z');
  });
});
