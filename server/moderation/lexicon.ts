import { gunzipSync } from 'node:zlib';
import type { BuiltinLexiconCategory } from '../types/config';
import { BUILTIN_LEXICON_GZ_BASE64, BUILTIN_LEXICON_VERSION } from './lexiconData';

export { BUILTIN_LEXICON_VERSION };

export interface BuiltinLexiconCategoryInfo {
  id: BuiltinLexiconCategory;
  label: string;
  description: string;
  wordCount: number;
}

export const ALL_BUILTIN_LEXICON_CATEGORIES: readonly BuiltinLexiconCategory[] = [
  'violence_weapons',
  'politics',
  'pornography',
  'illegal_black',
] as const;

export const BUILTIN_LEXICON_CATEGORY_META: Record<
  BuiltinLexiconCategory,
  { label: string; description: string }
> = {
  violence_weapons: {
    label: '暴恐与涉枪涉爆',
    description: '暴力恐怖、枪支弹药、爆炸物制作等高危违禁词',
  },
  politics: {
    label: '涉政与违法违规',
    description: '反动言论、违法政治、涉贪腐等合规必查词',
  },
  pornography: {
    label: '涉黄与低俗',
    description: '色情、招嫖、裸聊等低俗违禁词',
  },
  illegal_black: {
    label: '赌毒诈与黑灰产',
    description: '网络赌博、毒品、电信诈骗、假证发票等黑灰产词',
  },
};

export function isBuiltinLexiconCategory(value: unknown): value is BuiltinLexiconCategory {
  return (
    typeof value === 'string' &&
    ALL_BUILTIN_LEXICON_CATEGORIES.includes(value as BuiltinLexiconCategory)
  );
}

let decodedLexiconCache: Record<BuiltinLexiconCategory, readonly string[]> | null = null;

export function loadBuiltinLexicon(): Record<BuiltinLexiconCategory, readonly string[]> {
  if (decodedLexiconCache) return decodedLexiconCache;
  const raw = gunzipSync(Buffer.from(BUILTIN_LEXICON_GZ_BASE64, 'base64')).toString('utf8');
  const parsed = JSON.parse(raw) as Record<BuiltinLexiconCategory, string[]>;
  decodedLexiconCache = {
    violence_weapons: parsed.violence_weapons ?? [],
    politics: parsed.politics ?? [],
    pornography: parsed.pornography ?? [],
    illegal_black: parsed.illegal_black ?? [],
  };
  return decodedLexiconCache;
}

export function getBuiltinLexiconCatalog(): BuiltinLexiconCategoryInfo[] {
  const lexicon = loadBuiltinLexicon();
  return ALL_BUILTIN_LEXICON_CATEGORIES.map((id) => ({
    id,
    label: BUILTIN_LEXICON_CATEGORY_META[id].label,
    description: BUILTIN_LEXICON_CATEGORY_META[id].description,
    wordCount: lexicon[id].length,
  }));
}

export function getBuiltinCategoryWords(category: BuiltinLexiconCategory): readonly string[] {
  return loadBuiltinLexicon()[category];
}
