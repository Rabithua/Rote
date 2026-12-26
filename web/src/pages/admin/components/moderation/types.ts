import type {
  ContentModerationSettings,
  ModerationFailurePolicy,
  TencentBlockSuggestion,
  TencentContentModerationSettings,
} from '../../types';

export type BuiltinLexiconCategory =
  | 'violence_weapons'
  | 'politics'
  | 'pornography'
  | 'illegal_black';

export type ModerationScene = 'public_note' | 'profile' | 'reaction' | 'image';

export interface BuiltinLexiconCategoryInfo {
  id: BuiltinLexiconCategory;
  label: string;
  description: string;
  wordCount: number;
}

export interface ModerationLogItem {
  id: string;
  userId: string | null;
  username: string | null;
  ip: string | null;
  scene: ModerationScene;
  matchedWord: string;
  excerpt: string;
  action: string;
  createdAt: string;
}

export interface ModerationLogsPayload {
  items: ModerationLogItem[];
  total: number;
  todayCount: number;
  config: ContentModerationSettings;
  lexicon?: {
    version: string;
    categories: BuiltinLexiconCategoryInfo[];
    activeWordCount: number;
  };
}

export interface NormalizedTencentSnapshot {
  enabled: boolean;
  secretId: string;
  secretKey: string;
  region: string;
  tmsEndpoint: string;
  imsEndpoint: string;
  timeoutMs: number;
  blockSuggestion: TencentBlockSuggestion;
  failurePolicy: ModerationFailurePolicy;
  textBizType: string;
  imageBizType: string;
}

export interface ModerationSnapshot {
  enabled: boolean;
  builtinCategories: BuiltinLexiconCategory[];
  blockWords: string[];
  allowWords: string[];
  checkPublicNotes: boolean;
  checkProfile: boolean;
  checkReactions: boolean;
  checkImages: boolean;
  tencent: NormalizedTencentSnapshot;
}

export interface ModerationTestResult {
  mode?: ModerationScene;
  blocked: boolean;
  provider?: 'local' | 'tencent' | 'none';
  matchedWord: string | null;
  category: string | null;
  categoryLabel: string | null;
  checkedWordCount: number;
  durationMs?: number;
  tencent?: {
    enabled: boolean;
    configured: boolean;
    checked: boolean;
    blocked?: boolean;
    suggestion?: string;
    service?: string;
    label?: string | null;
    subLabel?: string | null;
    score?: number | null;
    keywords?: string | null;
    requestId?: string | null;
    durationMs?: number;
    error?: string;
  };
}

export const MASKED_SECRET = '********';

export const DEFAULT_BUILTIN_CATEGORIES: BuiltinLexiconCategory[] = [];

export const DEFAULT_TENCENT_CONFIG: NormalizedTencentSnapshot = {
  enabled: false,
  secretId: '',
  secretKey: '',
  region: 'ap-shanghai',
  tmsEndpoint: 'https://tms.tencentcloudapi.com',
  imsEndpoint: 'https://ims.tencentcloudapi.com',
  timeoutMs: 3000,
  blockSuggestion: 'Block',
  failurePolicy: 'fail_open',
  textBizType: '',
  imageBizType: '',
};

export function clampInt(
  raw: string | number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = typeof raw === 'number' ? raw : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

export function parseWordLines(input: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of input.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

export function normalizeTencentSnapshot(
  source?: Partial<TencentContentModerationSettings>
): NormalizedTencentSnapshot {
  return {
    enabled: Boolean(source?.enabled),
    secretId: source?.secretId?.trim() ?? '',
    secretKey: source?.secretKey?.trim() ?? '',
    region: source?.region?.trim() || DEFAULT_TENCENT_CONFIG.region,
    tmsEndpoint: source?.tmsEndpoint?.trim() || DEFAULT_TENCENT_CONFIG.tmsEndpoint,
    imsEndpoint: source?.imsEndpoint?.trim() || DEFAULT_TENCENT_CONFIG.imsEndpoint,
    timeoutMs: clampInt(source?.timeoutMs, DEFAULT_TENCENT_CONFIG.timeoutMs, 1000, 30_000),
    blockSuggestion: source?.blockSuggestion === 'Review' ? 'Review' : 'Block',
    failurePolicy: source?.failurePolicy === 'fail_closed' ? 'fail_closed' : 'fail_open',
    textBizType: source?.textBizType?.trim() ?? '',
    imageBizType: source?.imageBizType?.trim() ?? '',
  };
}

export function normalizeSnapshot(
  source: ContentModerationSettings | ModerationLogsPayload['config']
): ModerationSnapshot {
  return {
    enabled: source?.enabled ?? false,
    builtinCategories: Array.isArray(source?.builtinCategories)
      ? [...source.builtinCategories].sort()
      : [...DEFAULT_BUILTIN_CATEGORIES].sort(),
    blockWords: parseWordLines((source?.blockWords ?? []).join('\n')),
    allowWords: parseWordLines((source?.allowWords ?? []).join('\n')),
    checkPublicNotes: source?.checkPublicNotes ?? true,
    checkProfile: source?.checkProfile ?? true,
    checkReactions: source?.checkReactions ?? true,
    checkImages: source?.checkImages ?? true,
    tencent: normalizeTencentSnapshot(source?.tencent),
  };
}

export function maskSavedModerationSnapshot(snapshot: ModerationSnapshot): ModerationSnapshot {
  return {
    ...snapshot,
    tencent: {
      ...snapshot.tencent,
      secretKey: snapshot.tencent.secretKey ? MASKED_SECRET : '',
    },
  };
}

function tencentSnapshotsEqual(
  a: NormalizedTencentSnapshot,
  b: NormalizedTencentSnapshot
): boolean {
  return (
    a.enabled === b.enabled &&
    a.secretId === b.secretId &&
    a.secretKey === b.secretKey &&
    a.region === b.region &&
    a.tmsEndpoint === b.tmsEndpoint &&
    a.imsEndpoint === b.imsEndpoint &&
    a.timeoutMs === b.timeoutMs &&
    a.blockSuggestion === b.blockSuggestion &&
    a.failurePolicy === b.failurePolicy &&
    a.textBizType === b.textBizType &&
    a.imageBizType === b.imageBizType
  );
}

export function snapshotsEqual(a: ModerationSnapshot, b: ModerationSnapshot): boolean {
  return (
    a.enabled === b.enabled &&
    a.checkPublicNotes === b.checkPublicNotes &&
    a.checkProfile === b.checkProfile &&
    a.checkReactions === b.checkReactions &&
    a.checkImages === b.checkImages &&
    tencentSnapshotsEqual(a.tencent, b.tencent) &&
    a.builtinCategories.length === b.builtinCategories.length &&
    a.builtinCategories.every((item, idx) => item === b.builtinCategories[idx]) &&
    a.blockWords.length === b.blockWords.length &&
    a.blockWords.every((item, idx) => item === b.blockWords[idx]) &&
    a.allowWords.length === b.allowWords.length &&
    a.allowWords.every((item, idx) => item === b.allowWords[idx])
  );
}
