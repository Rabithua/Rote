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
    blockWords: string[];
    checkPublicNotes: boolean;
    checkProfile: boolean;
    checkReactions: boolean;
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

  const [allowCustomReactions, setAllowCustomReactions] = useState(
    securityConfig?.allowCustomReactions === true
  );
  const [enabled, setEnabled] = useState(true);
  const [checkPublicNotes, setCheckPublicNotes] = useState(true);
  const [checkProfile, setCheckProfile] = useState(true);
  const [checkReactions, setCheckReactions] = useState(true);
  const [wordsText, setWordsText] = useState('');
  const [initializedFromServer, setInitializedFromServer] = useState(false);

  const [testInput, setTestInput] = useState('');
  const [isTestingText, setIsTestingText] = useState(false);
  const [testResult, setTestResult] = useState<{
    blocked: boolean;
    matchedWord: string | null;
    checkedWordCount: number;
  } | null>(null);

  useEffect(() => {
    setAllowCustomReactions(securityConfig?.allowCustomReactions === true);
  }, [securityConfig?.allowCustomReactions]);

  useEffect(() => {
    const resolved = securityConfig?.contentModeration ?? moderationData?.config;
    if (!resolved || initializedFromServer) return;
    setEnabled(resolved.enabled);
    setCheckPublicNotes(resolved.checkPublicNotes);
    setCheckProfile(resolved.checkProfile);
    setCheckReactions(resolved.checkReactions);
    setWordsText(resolved.blockWords.join('\n'));
    setInitializedFromServer(true);
  }, [securityConfig?.contentModeration, moderationData?.config, initializedFromServer]);

  const parsedWords = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const line of wordsText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    }
    return result;
  }, [wordsText]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await put('/admin/settings', {
        group: 'security',
        config: {
          allowCustomReactions,
          contentModeration: {
            enabled,
            blockWords: parsedWords,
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
        blockWords: parsedWords,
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
                管理自定义文字 Reaction
                限制、公开内容敏感词前置过滤词库，并实时查看拦截审计日志（私密笔记不受拦截）。
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">生效词条：{parsedWords.length}</Badge>
              <Badge variant="secondary">今日拦截：{moderationData?.todayCount ?? 0}</Badge>
              <Badge variant="secondary">累计拦截：{moderationData?.total ?? 0}</Badge>
            </div>
          </div>
        </CardHeader>
        <Divider />

        <CardContent className="space-y-6 pt-5">
          {/* 1. Reaction 安全开关 */}
          <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
            <div className="space-y-1">
              <Label className="text-base">允许自定义文字 Reaction</Label>
              <p className="text-muted-foreground text-sm">
                建议关闭。关闭后 Web 端与 iOS App 均仅允许系统预设 Emoji
                表情，同时自动隐藏存量自定义文字 Reaction（不删库，重新开启即可恢复）。
              </p>
            </div>
            <Switch checked={allowCustomReactions} onCheckedChange={setAllowCustomReactions} />
          </div>

          {/* 2. 敏感词前置过滤配置 */}
          <div className="space-y-4 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <Label className="text-base">启用敏感词前置过滤</Label>
                <p className="text-muted-foreground text-sm">
                  开启后在公开发布前自动归一化校验（忽略大小写、空格与零宽字符），命中即拒绝写入并留存审计日志。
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

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="moderation-words">敏感词词库（每行一个词，保存后立即生效）</Label>
                <span className="text-muted-foreground text-xs">
                  当前共 {parsedWords.length} 个去重词条
                </span>
              </div>
              <Textarea
                id="moderation-words"
                rows={8}
                value={wordsText}
                onChange={(e) => setWordsText(e.target.value)}
                placeholder="每行输入一个敏感词，例如：&#10;违禁测试词&#10;赌博"
                className="font-mono text-sm"
              />
            </div>

            <Button onClick={handleSave} disabled={isSaving} className="w-full sm:w-auto">
              {isSaving ? '保存中...' : '保存内容安全配置'}
            </Button>
          </div>

          {/* 3. 在线测试框 */}
          <div className="space-y-3 rounded-lg border p-4">
            <div className="space-y-1">
              <Label className="text-base">敏感词规则在线测试</Label>
              <p className="text-muted-foreground text-sm">
                现场可输入文本实时验证拦截效果（使用上方当前词库，不会写入正式日志）。
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="例如：这是一条包含 违禁测试词 的公开笔记"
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
                      已拦截：命中敏感词 <strong>{testResult.matchedWord}</strong>（共检测{' '}
                      {testResult.checkedWordCount} 个词条）
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4 shrink-0" />
                    <span>
                      检测通过：未命中敏感词（共检测 {testResult.checkedWordCount} 个词条）
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 4. 拦截审计日志 */}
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
