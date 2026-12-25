import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import Divider from '@/components/ui/divider';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { get, post, put } from '@/utils/api';
import { CheckCircle2, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import useSWR, { useSWRConfig } from 'swr';
import type { SystemConfig } from '../types';

type BuiltinLexiconCategory = 'violence_weapons' | 'politics' | 'pornography' | 'illegal_black';

interface BuiltinLexiconCategoryInfo {
  id: BuiltinLexiconCategory;
  label: string;
  description: string;
  wordCount: number;
}

interface ModerationLogItem {
  id: string;
  userId: string | null;
  username: string | null;
  ip: string | null;
  scene: 'public_note' | 'profile' | 'reaction';
  matchedWord: string;
  excerpt: string;
  action: string;
  createdAt: string;
}

interface ModerationLogsPayload {
  items: ModerationLogItem[];
  total: number;
  todayCount: number;
  config: {
    enabled: boolean;
    builtinCategories: BuiltinLexiconCategory[];
    blockWords: string[];
    allowWords: string[];
    checkPublicNotes: boolean;
    checkProfile: boolean;
    checkReactions: boolean;
  };
  lexicon?: {
    version: string;
    categories: BuiltinLexiconCategoryInfo[];
    activeWordCount: number;
  };
}

interface ModerationSnapshot {
  enabled: boolean;
  builtinCategories: BuiltinLexiconCategory[];
  blockWords: string[];
  allowWords: string[];
  checkPublicNotes: boolean;
  checkProfile: boolean;
  checkReactions: boolean;
}

interface ModerationTabProps {
  securityConfig: SystemConfig['security'] | undefined;
  isSaving: boolean;
  setIsSaving: (saving: boolean) => void;
  onMutate: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const DEFAULT_BUILTIN_CATEGORIES: BuiltinLexiconCategory[] = [
  'violence_weapons',
  'politics',
  'pornography',
  'illegal_black',
];

function parseWordLines(input: string): string[] {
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

function normalizeSnapshot(
  source:
    | NonNullable<SystemConfig['security']>['contentModeration']
    | ModerationLogsPayload['config']
): ModerationSnapshot {
  return {
    enabled: source?.enabled ?? true,
    builtinCategories: Array.isArray(source?.builtinCategories)
      ? [...source.builtinCategories].sort()
      : [...DEFAULT_BUILTIN_CATEGORIES].sort(),
    blockWords: parseWordLines((source?.blockWords ?? []).join('\n')),
    allowWords: parseWordLines((source?.allowWords ?? []).join('\n')),
    checkPublicNotes: source?.checkPublicNotes ?? true,
    checkProfile: source?.checkProfile ?? true,
    checkReactions: source?.checkReactions ?? true,
  };
}

function snapshotsEqual(a: ModerationSnapshot, b: ModerationSnapshot): boolean {
  return (
    a.enabled === b.enabled &&
    a.checkPublicNotes === b.checkPublicNotes &&
    a.checkProfile === b.checkProfile &&
    a.checkReactions === b.checkReactions &&
    a.builtinCategories.length === b.builtinCategories.length &&
    a.builtinCategories.every((item, idx) => item === b.builtinCategories[idx]) &&
    a.blockWords.length === b.blockWords.length &&
    a.blockWords.every((item, idx) => item === b.blockWords[idx]) &&
    a.allowWords.length === b.allowWords.length &&
    a.allowWords.every((item, idx) => item === b.allowWords[idx])
  );
}

export default function ModerationTab({
  securityConfig,
  isSaving,
  setIsSaving,
  onMutate,
  onDirtyChange,
}: ModerationTabProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.moderation' });
  const { mutate: globalMutate } = useSWRConfig();
  const {
    data: moderationData,
    isLoading: logsLoading,
    mutate: mutateLogs,
  } = useSWR<ModerationLogsPayload>('/admin/moderation/logs', async () => {
    const res = await get('/admin/moderation/logs?limit=50');
    return res.data as ModerationLogsPayload;
  });

  const [enabled, setEnabled] = useState(true);
  const [checkPublicNotes, setCheckPublicNotes] = useState(true);
  const [checkProfile, setCheckProfile] = useState(true);
  const [checkReactions, setCheckReactions] = useState(true);
  const [builtinCategories, setBuiltinCategories] = useState<BuiltinLexiconCategory[]>(
    DEFAULT_BUILTIN_CATEGORIES
  );
  const [wordsText, setWordsText] = useState('');
  const [allowWordsText, setAllowWordsText] = useState('');
  const [baseline, setBaseline] = useState<ModerationSnapshot | null>(null);

  const [testInput, setTestInput] = useState('');
  const [isTestingText, setIsTestingText] = useState(false);
  const [testResult, setTestResult] = useState<{
    blocked: boolean;
    matchedWord: string | null;
    category: string | null;
    categoryLabel: string | null;
    checkedWordCount: number;
    durationMs?: number;
  } | null>(null);

  const parsedWords = useMemo(() => parseWordLines(wordsText), [wordsText]);
  const parsedAllowWords = useMemo(() => parseWordLines(allowWordsText), [allowWordsText]);

  const currentSnapshot = useMemo<ModerationSnapshot>(
    () => ({
      enabled,
      builtinCategories: [...builtinCategories].sort(),
      blockWords: parsedWords,
      allowWords: parsedAllowWords,
      checkPublicNotes,
      checkProfile,
      checkReactions,
    }),
    [
      enabled,
      builtinCategories,
      parsedWords,
      parsedAllowWords,
      checkPublicNotes,
      checkProfile,
      checkReactions,
    ]
  );

  const isDirty = useMemo(
    () => (baseline ? !snapshotsEqual(currentSnapshot, baseline) : false),
    [baseline, currentSnapshot]
  );

  const applySnapshot = (snapshot: ModerationSnapshot) => {
    setEnabled(snapshot.enabled);
    setCheckPublicNotes(snapshot.checkPublicNotes);
    setCheckProfile(snapshot.checkProfile);
    setCheckReactions(snapshot.checkReactions);
    setBuiltinCategories(snapshot.builtinCategories);
    setWordsText(snapshot.blockWords.join('\n'));
    setAllowWordsText(snapshot.allowWords.join('\n'));
    setBaseline(snapshot);
  };

  useEffect(() => {
    const resolved = moderationData?.config ?? securityConfig?.contentModeration;
    if (!resolved) return;
    const nextSnapshot = normalizeSnapshot(resolved);
    if (!baseline || (!isDirty && !snapshotsEqual(baseline, nextSnapshot))) {
      applySnapshot(nextSnapshot);
    }
  }, [securityConfig?.contentModeration, moderationData?.config, baseline, isDirty]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const lexiconCategories = moderationData?.lexicon?.categories ?? [];

  const activeBuiltinWordCount = useMemo(() => {
    const selected = new Set(builtinCategories);
    return lexiconCategories.reduce(
      (sum, category) => (selected.has(category.id) ? sum + category.wordCount : sum),
      0
    );
  }, [builtinCategories, lexiconCategories]);

  const totalActiveWordCount =
    baseline && !isDirty && typeof moderationData?.lexicon?.activeWordCount === 'number'
      ? moderationData.lexicon.activeWordCount
      : activeBuiltinWordCount + parsedWords.length;

  const toggleBuiltinCategory = (categoryId: BuiltinLexiconCategory, checked: boolean) => {
    setBuiltinCategories((prev) => {
      if (checked) {
        return prev.includes(categoryId) ? prev : [...prev, categoryId];
      }
      return prev.filter((id) => id !== categoryId);
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload: ModerationSnapshot = {
        enabled,
        builtinCategories: [...builtinCategories].sort(),
        blockWords: parsedWords,
        allowWords: parsedAllowWords,
        checkPublicNotes,
        checkProfile,
        checkReactions,
      };
      await put('/admin/settings', {
        group: 'security',
        config: {
          contentModeration: payload,
        },
      });
      setBaseline(payload);
      onDirtyChange?.(false);
      toast.success(t('saveSuccess'));
      onMutate();
      void mutateLogs();
      void globalMutate('/admin/settings');
      void globalMutate('site-status');
    } catch (error: any) {
      const msg = error?.response?.data?.message || error?.message || t('testFailed');
      toast.error(t('saveFailed', { error: msg }));
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunTest = async () => {
    if (!testInput.trim()) {
      toast.warning(t('testEmptyWarning'));
      return;
    }
    setIsTestingText(true);
    try {
      const res = await post('/admin/moderation/test', {
        text: testInput,
        builtinCategories,
        blockWords: parsedWords,
        allowWords: parsedAllowWords,
      });
      setTestResult(res.data);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || t('testFailed'));
    } finally {
      setIsTestingText(false);
    }
  };

  const formatTestCategory = (result: NonNullable<typeof testResult>) => {
    if (result.category === 'custom') {
      return `[${t('categories.custom')}] `;
    }
    if (result.category) {
      const label = t(`categories.${result.category}.label`, {
        defaultValue: result.categoryLabel ?? result.category,
      });
      return `[${label}] `;
    }
    return result.categoryLabel ? `[${result.categoryLabel}] ` : '';
  };

  return (
    <div id="admin-settings-scroll" className="min-h-0 flex-1 overflow-y-auto">
      <Card className="rounded-none border-none shadow-none">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-5" />
                {t('title')}
              </CardTitle>
              <CardDescription className="mt-1">{t('description')}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">
                {t('activeWordsBadge', { count: totalActiveWordCount.toLocaleString() })}
              </Badge>
              <Badge variant="secondary">
                {t('todayBlockedBadge', { count: moderationData?.todayCount ?? 0 })}
              </Badge>
              <Badge variant="secondary">
                {t('totalBlockedBadge', { count: moderationData?.total ?? 0 })}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <Divider />

        <CardContent className="space-y-6 pt-5">
          {/* 1. 敏感词前置过滤与词库配置 */}
          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <Label className="text-base">{t('enableTitle')}</Label>
                <p className="text-muted-foreground text-sm">{t('enableDesc')}</p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-3">
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">{t('scenePublicNotes')}</Label>
                <Switch
                  checked={checkPublicNotes}
                  onCheckedChange={setCheckPublicNotes}
                  disabled={!enabled}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">{t('sceneProfile')}</Label>
                <Switch
                  checked={checkProfile}
                  onCheckedChange={setCheckProfile}
                  disabled={!enabled}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">{t('sceneReactions')}</Label>
                <Switch
                  checked={checkReactions}
                  onCheckedChange={setCheckReactions}
                  disabled={!enabled}
                />
              </div>
            </div>

            {/* 内置合规分类词库 */}
            {lexiconCategories.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-sm font-medium">
                    {t('builtinTitle', { count: activeBuiltinWordCount.toLocaleString() })}
                  </Label>
                  {moderationData?.lexicon?.version && (
                    <span className="text-muted-foreground text-xs">
                      {t('builtinVersion', { version: moderationData.lexicon.version })}
                    </span>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {lexiconCategories.map((category) => {
                    const checked = builtinCategories.includes(category.id);
                    return (
                      <div
                        key={category.id}
                        className="flex items-start justify-between gap-3 rounded-md border px-3 py-2.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">
                              {t(`categories.${category.id}.label`, {
                                defaultValue: category.label,
                              })}
                            </span>
                            <Badge variant="secondary" className="text-[11px]">
                              {t('wordCountUnit', { count: category.wordCount })}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground text-xs">
                            {t(`categories.${category.id}.description`, {
                              defaultValue: category.description,
                            })}
                          </p>
                        </div>
                        <Switch
                          checked={checked}
                          onCheckedChange={(value) => toggleBuiltinCategory(category.id, value)}
                          disabled={!enabled}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 自定义补充黑名单 + 白名单 */}
            <div className="grid gap-4 pt-1 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="moderation-words">{t('customWordsLabel')}</Label>
                  <span className="text-muted-foreground text-xs">
                    {t('wordCountUnit', { count: parsedWords.length })}
                  </span>
                </div>
                <Textarea
                  id="moderation-words"
                  rows={5}
                  value={wordsText}
                  onChange={(e) => setWordsText(e.target.value)}
                  placeholder={t('customWordsPlaceholder')}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="moderation-allow-words">{t('allowWordsLabel')}</Label>
                  <span className="text-muted-foreground text-xs">
                    {t('wordCountUnit', { count: parsedAllowWords.length })}
                  </span>
                </div>
                <Textarea
                  id="moderation-allow-words"
                  rows={5}
                  value={allowWordsText}
                  onChange={(e) => setAllowWordsText(e.target.value)}
                  placeholder={t('allowWordsPlaceholder')}
                  className="font-mono text-sm"
                />
              </div>
            </div>

            <Button onClick={handleSave} disabled={isSaving} className="w-full sm:w-auto">
              {isSaving ? t('savingButton') : t('saveButton')}
            </Button>
          </div>

          {/* 2. 在线测试框 */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="space-y-1">
              <Label className="text-base">{t('testTitle')}</Label>
              <p className="text-muted-foreground text-sm">{t('testDesc')}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder={t('testPlaceholder')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleRunTest();
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={handleRunTest}
                disabled={isTestingText}
              >
                {isTestingText ? t('testingButton') : t('testButton')}
              </Button>
            </div>
            {testResult && (
              <div
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                  testResult.blocked
                    ? 'border-destructive/40 bg-destructive/5 text-destructive'
                    : 'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {testResult.blocked ? (
                  <>
                    <ShieldAlert className="size-4 shrink-0" />
                    <span>
                      {t('testBlocked', {
                        category: formatTestCategory(testResult),
                        word: testResult.matchedWord ?? '',
                        count: testResult.checkedWordCount.toLocaleString(),
                        duration:
                          typeof testResult.durationMs === 'number'
                            ? ` · ${testResult.durationMs} ms`
                            : '',
                      })}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4 shrink-0" />
                    <span>
                      {t('testPassed', {
                        count: testResult.checkedWordCount.toLocaleString(),
                        duration:
                          typeof testResult.durationMs === 'number'
                            ? ` · ${testResult.durationMs} ms`
                            : '',
                      })}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 3. 拦截审计日志 */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <Label className="text-base">{t('logsTitle')}</Label>
                <p className="text-muted-foreground text-sm">{t('logsDesc')}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void mutateLogs()}
                disabled={logsLoading}
              >
                <RefreshCw className={`mr-1.5 size-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                {t('refreshLogs')}
              </Button>
            </div>

            {!moderationData?.items?.length ? (
              <div className="text-muted-foreground rounded-md border border-dashed py-8 text-center text-sm">
                {t('logsEmpty')}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 border-b text-xs">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t('columns.time')}</th>
                      <th className="px-3 py-2 font-medium">{t('columns.scene')}</th>
                      <th className="px-3 py-2 font-medium">{t('columns.user')}</th>
                      <th className="px-3 py-2 font-medium">{t('columns.ip')}</th>
                      <th className="px-3 py-2 font-medium">{t('columns.matchedWord')}</th>
                      <th className="px-3 py-2 font-medium">{t('columns.excerpt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {moderationData.items.map((item) => (
                      <tr key={item.id}>
                        <td className="text-muted-foreground px-3 py-2 text-xs whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge variant="outline">
                            {t(`scenes.${item.scene}`, { defaultValue: item.scene })}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-xs whitespace-nowrap">
                          {item.username || item.userId?.slice(0, 8) || '-'}
                        </td>
                        <td className="text-muted-foreground px-3 py-2 font-mono text-xs whitespace-nowrap">
                          {item.ip || '-'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge variant="destructive">{item.matchedWord}</Badge>
                        </td>
                        <td className="text-muted-foreground max-w-xs truncate px-3 py-2 text-xs">
                          {item.excerpt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
