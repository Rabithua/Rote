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

interface ModerationTabProps {
  securityConfig: SystemConfig['security'] | undefined;
  isSaving: boolean;
  setIsSaving: (saving: boolean) => void;
  onMutate: () => void;
}

const SCENE_LABELS: Record<ModerationLogItem['scene'], string> = {
  public_note: '公开笔记',
  profile: '用户资料',
  reaction: '互动表情',
};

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

export default function ModerationTab({
  securityConfig,
  isSaving,
  setIsSaving,
  onMutate,
}: ModerationTabProps) {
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
  const [initializedFromServer, setInitializedFromServer] = useState(false);

  const [testInput, setTestInput] = useState('');
  const [isTestingText, setIsTestingText] = useState(false);
  const [testResult, setTestResult] = useState<{
    blocked: boolean;
    matchedWord: string | null;
    categoryLabel: string | null;
    checkedWordCount: number;
    durationMs?: number;
  } | null>(null);

  useEffect(() => {
    const resolved = securityConfig?.contentModeration ?? moderationData?.config;
    if (!resolved || initializedFromServer) return;
    setEnabled(resolved.enabled);
    setCheckPublicNotes(resolved.checkPublicNotes);
    setCheckProfile(resolved.checkProfile);
    setCheckReactions(resolved.checkReactions);
    setBuiltinCategories(
      Array.isArray(resolved.builtinCategories)
        ? resolved.builtinCategories
        : DEFAULT_BUILTIN_CATEGORIES
    );
    setWordsText(resolved.blockWords.join('\n'));
    setAllowWordsText((resolved.allowWords ?? []).join('\n'));
    setInitializedFromServer(true);
  }, [securityConfig?.contentModeration, moderationData?.config, initializedFromServer]);

  const parsedWords = useMemo(() => parseWordLines(wordsText), [wordsText]);
  const parsedAllowWords = useMemo(() => parseWordLines(allowWordsText), [allowWordsText]);

  const lexiconCategories = moderationData?.lexicon?.categories ?? [];

  const activeBuiltinWordCount = useMemo(() => {
    const selected = new Set(builtinCategories);
    return lexiconCategories.reduce(
      (sum, category) => (selected.has(category.id) ? sum + category.wordCount : sum),
      0
    );
  }, [builtinCategories, lexiconCategories]);

  const totalActiveWordCount = activeBuiltinWordCount + parsedWords.length;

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
      await put('/admin/settings', {
        group: 'security',
        config: {
          contentModeration: {
            enabled,
            builtinCategories,
            blockWords: parsedWords,
            allowWords: parsedAllowWords,
            checkPublicNotes,
            checkProfile,
            checkReactions,
          },
        },
      });
      toast.success('内容安全配置已保存并立即生效');
      onMutate();
      void mutateLogs();
      void globalMutate('/admin/settings');
      void globalMutate('site-status');
    } catch (error: any) {
      const msg = error?.response?.data?.message || error?.message || '保存失败';
      toast.error(`保存失败：${msg}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunTest = async () => {
    if (!testInput.trim()) {
      toast.warning('请先输入要测试的文本');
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
      toast.error(error?.response?.data?.message || error?.message || '检测失败');
    } finally {
      setIsTestingText(false);
    }
  };

  return (
    <div id="admin-settings-scroll" className="min-h-0 flex-1 overflow-y-auto">
      <Card className="rounded-none border-none shadow-none">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-5" />
                内容安全与合规审计
              </CardTitle>
              <CardDescription className="mt-1">
                内置轻量 DFA
                分级词库与自定义黑白名单，仅校验公开内容与资料（私密笔记不受拦截；自定义文字
                Reaction 开关位于「系统设置」页）。
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">生效词条：{totalActiveWordCount.toLocaleString()}</Badge>
              <Badge variant="secondary">今日拦截：{moderationData?.todayCount ?? 0}</Badge>
              <Badge variant="secondary">累计拦截：{moderationData?.total ?? 0}</Badge>
            </div>
          </div>
        </CardHeader>
        <Divider />

        <CardContent className="space-y-6 pt-5">
          {/* 1. 敏感词前置过滤与词库配置 */}
          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <Label className="text-base">启用敏感词前置过滤</Label>
                <p className="text-muted-foreground text-sm">
                  开启后在公开发布前自动归一化校验（全半角、大小写、空格与零宽字符），命中即拒绝写入并留存审计日志。
                </p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-3">
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">公开笔记（含私密转公开）</Label>
                <Switch
                  checked={checkPublicNotes}
                  onCheckedChange={setCheckPublicNotes}
                  disabled={!enabled}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">用户昵称与简介</Label>
                <Switch
                  checked={checkProfile}
                  onCheckedChange={setCheckProfile}
                  disabled={!enabled}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <Label className="text-sm">自定义 Reaction</Label>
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
                    内置合规词库（按需启用，共 {activeBuiltinWordCount.toLocaleString()} 词生效）
                  </Label>
                  {moderationData?.lexicon?.version && (
                    <span className="text-muted-foreground text-xs">
                      词库版本 {moderationData.lexicon.version} · DFA 引擎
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
                            <span className="text-sm font-medium">{category.label}</span>
                            <Badge variant="secondary" className="text-[11px]">
                              {category.wordCount} 词
                            </Badge>
                          </div>
                          <p className="text-muted-foreground text-xs">{category.description}</p>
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
                  <Label htmlFor="moderation-words">自定义补充黑名单（每行一词）</Label>
                  <span className="text-muted-foreground text-xs">{parsedWords.length} 词</span>
                </div>
                <Textarea
                  id="moderation-words"
                  rows={5}
                  value={wordsText}
                  onChange={(e) => setWordsText(e.target.value)}
                  placeholder="每行输入一个额外拦截词，例如：&#10;违禁测试词"
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="moderation-allow-words">
                    白名单 / 放行词（防误杀，每行一词）
                  </Label>
                  <span className="text-muted-foreground text-xs">
                    {parsedAllowWords.length} 词
                  </span>
                </div>
                <Textarea
                  id="moderation-allow-words"
                  rows={5}
                  value={allowWordsText}
                  onChange={(e) => setAllowWordsText(e.target.value)}
                  placeholder="遇到正常用语被误杀时填入短语即可放行，例如：&#10;防范电信诈骗"
                  className="font-mono text-sm"
                />
              </div>
            </div>

            <Button onClick={handleSave} disabled={isSaving} className="w-full sm:w-auto">
              {isSaving ? '保存中...' : '保存内容安全配置'}
            </Button>
          </div>

          {/* 2. 在线测试框 */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="space-y-1">
              <Label className="text-base">敏感词规则在线测试</Label>
              <p className="text-muted-foreground text-sm">
                实时验证上方词库与白名单的拦截效果（不会写入正式审计日志）。
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="例如：这是一条包含 违禁测试词 或 枪支弹药 的公开笔记"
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
                {isTestingText ? '检测中...' : '测试检测'}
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
                      已拦截：命中{' '}
                      {testResult.categoryLabel ? `[${testResult.categoryLabel}] ` : ''}
                      <strong>{testResult.matchedWord}</strong>（共检测{' '}
                      {testResult.checkedWordCount.toLocaleString()} 词
                      {typeof testResult.durationMs === 'number'
                        ? ` · ${testResult.durationMs} ms`
                        : ''}
                      ）
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4 shrink-0" />
                    <span>
                      检测通过：未命中敏感词（共检测 {testResult.checkedWordCount.toLocaleString()}{' '}
                      词
                      {typeof testResult.durationMs === 'number'
                        ? ` · ${testResult.durationMs} ms`
                        : ''}
                      ）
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
                <Label className="text-base">内容拦截审计日志</Label>
                <p className="text-muted-foreground text-sm">
                  记录所有被拦截的公开笔记、资料修改与互动请求，留存备查（最新 50 条）。
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void mutateLogs()}
                disabled={logsLoading}
              >
                <RefreshCw className={`mr-1.5 size-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                刷新日志
              </Button>
            </div>

            {!moderationData?.items?.length ? (
              <div className="text-muted-foreground rounded-md border border-dashed py-8 text-center text-sm">
                暂无拦截记录。发布包含敏感词的公开笔记后，拦截记录将实时出现在此处。
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 border-b text-xs">
                    <tr>
                      <th className="px-3 py-2 font-medium">时间</th>
                      <th className="px-3 py-2 font-medium">场景</th>
                      <th className="px-3 py-2 font-medium">用户</th>
                      <th className="px-3 py-2 font-medium">来源 IP</th>
                      <th className="px-3 py-2 font-medium">命中词</th>
                      <th className="px-3 py-2 font-medium">内容摘要</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {moderationData.items.map((item) => (
                      <tr key={item.id}>
                        <td className="text-muted-foreground px-3 py-2 text-xs whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge variant="outline">{SCENE_LABELS[item.scene] ?? item.scene}</Badge>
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
