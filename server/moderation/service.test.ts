import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_BLOCK_WORDS,
  findBlockedWord,
  isCustomReactionAllowed,
  normalizeTextForModeration,
  resolveContentModerationConfig,
} from './policy';
import { isPresetReaction, mayAddReaction } from '../reactions/policy';
import { parseSecuritySettingsUpdate } from '../settings/securitySettings';

describe('content moderation & reaction policy', () => {
  it('defaults to disabling custom reactions and enabling moderation with default words', () => {
    expect(isCustomReactionAllowed(null)).toBe(false);
    expect(isCustomReactionAllowed({ allowCustomReactions: true })).toBe(true);

    const cfg = resolveContentModerationConfig(null);
    expect(cfg.enabled).toBe(true);
    expect(cfg.checkPublicNotes).toBe(true);
    expect(cfg.checkProfile).toBe(true);
    expect(cfg.checkReactions).toBe(true);
    expect(cfg.blockWords.length).toBe(DEFAULT_BLOCK_WORDS.length);
  });

  it('matches blocked words case-insensitively and across zero-width / spaced obfuscation', () => {
    expect(normalizeTextForModeration('VPN\u200B出售')).toBe('vpn出售');
    expect(findBlockedWord(['这是一条正常技术笔记'], DEFAULT_BLOCK_WORDS)).toBeNull();
    expect(findBlockedWord(['包含 违禁\u200B测试词 的公开笔记'], DEFAULT_BLOCK_WORDS)).toEqual({
      matchedWord: '违禁测试词',
      excerpt: '包含 违禁\u200B测试词 的公开笔记',
    });
    expect(findBlockedWord(['出售 vpn 出售 通道'], ['VPN出售'])?.matchedWord).toBe('VPN出售');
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

  it('validates and deduplicates contentModeration and allowCustomReactions in security settings', () => {
    const parsed = parseSecuritySettingsUpdate({
      allowCustomReactions: false,
      contentModeration: {
        enabled: true,
        blockWords: [' 违禁测试词 ', '赌博', '赌博', ''],
        checkPublicNotes: true,
        checkProfile: true,
        checkReactions: false,
      },
    });
    expect(parsed.allowCustomReactions).toBe(false);
    expect(parsed.contentModeration).toEqual({
      enabled: true,
      blockWords: ['违禁测试词', '赌博'],
      checkPublicNotes: true,
      checkProfile: true,
      checkReactions: false,
    });
  });
});
