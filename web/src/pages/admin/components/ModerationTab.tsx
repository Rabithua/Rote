import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import Divider from '@/components/ui/divider';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { get, put } from '@/utils/api';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import useSWR, { useSWRConfig } from 'swr';
import type { SystemConfig } from '../types';
import ModerationLogsTable from './moderation/ModerationLogsTable';
import ModerationTencentSection from './moderation/ModerationTencentSection';
import ModerationTestPanel from './moderation/ModerationTestPanel';
import {
  DEFAULT_TENCENT_CONFIG,
  maskSavedModerationSnapshot,
  normalizeSnapshot,
  normalizeTencentSnapshot,
  parseWordLines,
  snapshotsEqual,
  type ModerationLogsPayload,
  type ModerationSnapshot,
  type NormalizedTencentSnapshot,
} from './moderation/types';

interface ModerationTabProps {
  securityConfig: SystemConfig['security'] | undefined;
  isSaving: boolean;
  setIsSaving: (saving: boolean) => void;
  onMutate: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  embedded?: boolean;
  fetchLogs?: boolean;
}

export default function ModerationTab({
  securityConfig,
  isSaving,
  setIsSaving,
  onMutate,
  onDirtyChange,
  embedded = false,
  fetchLogs = true,
}: ModerationTabProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.moderation' });
  const { mutate: globalMutate } = useSWRConfig();
  const {
    data: moderationData,
    isLoading: logsLoading,
    mutate: mutateLogs,
  } = useSWR<ModerationLogsPayload>(fetchLogs ? '/admin/moderation/logs' : null, async () => {
    const res = await get('/admin/moderation/logs?limit=50');
    return res.data as ModerationLogsPayload;
  });

  const [enabled, setEnabled] = useState(false);
  const [checkPublicNotes, setCheckPublicNotes] = useState(true);
  const [checkProfile, setCheckProfile] = useState(true);
  const [checkReactions, setCheckReactions] = useState(true);
  const [checkImages, setCheckImages] = useState(true);
  const [checkAiChat, setCheckAiChat] = useState(true);
  const [tencent, setTencent] = useState<NormalizedTencentSnapshot>(DEFAULT_TENCENT_CONFIG);

  const [wordsText, setWordsText] = useState('');
  const [allowWordsText, setAllowWordsText] = useState('');
  const [baseline, setBaseline] = useState<ModerationSnapshot | null>(null);

  const parsedWords = useMemo(() => parseWordLines(wordsText), [wordsText]);
  const parsedAllowWords = useMemo(() => parseWordLines(allowWordsText), [allowWordsText]);

  const currentSnapshot = useMemo<ModerationSnapshot>(
    () => ({
      enabled,
      blockWords: parsedWords,
      allowWords: parsedAllowWords,
      checkPublicNotes,
      checkProfile,
      checkReactions,
      checkImages,
      checkAiChat,
      tencent: normalizeTencentSnapshot(tencent),
    }),
    [
      enabled,
      parsedWords,
      parsedAllowWords,
      checkPublicNotes,
      checkProfile,
      checkReactions,
      checkImages,
      checkAiChat,
      tencent,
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
    setCheckImages(snapshot.checkImages);
    setCheckAiChat(snapshot.checkAiChat);
    setTencent(snapshot.tencent);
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

  const totalActiveWordCount =
    baseline && !isDirty && typeof moderationData?.activeWordCount === 'number'
      ? moderationData.activeWordCount
      : parsedWords.length;

  const updateTencentField = <K extends keyof NormalizedTencentSnapshot>(
    field: K,
    value: NormalizedTencentSnapshot[K]
  ) => {
    setTencent((prev) => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const payload: ModerationSnapshot = {
        enabled,
        blockWords: parsedWords,
        allowWords: parsedAllowWords,
        checkPublicNotes,
        checkProfile,
        checkReactions,
        checkImages,
        checkAiChat,
        tencent: normalizeTencentSnapshot(tencent),
      };
      await put('/admin/settings', {
        group: 'security',
        config: {
          contentModeration: payload,
        },
      });
      const maskedSaved = maskSavedModerationSnapshot(payload);
      setTencent(maskedSaved.tencent);
      setBaseline(maskedSaved);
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

  const tencentEnvConfigured = Boolean(moderationData?.config?.tencent?.envConfigured);
  const tencentConfigured =
    Boolean(moderationData?.config?.tencent?.configured) ||
    Boolean(tencent.secretId.trim() && tencent.secretKey.trim());

  const summaryBadges = (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={tencent.enabled && tencentConfigured ? 'default' : 'outline'}>
        {tencent.enabled && tencentConfigured
          ? t('tencent.badgeActive')
          : t('tencent.badgeInactive')}
      </Badge>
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
  );

  const bodyContent = (
    <div className="divide-y">
      {embedded && <div className="px-6 py-4">{summaryBadges}</div>}

      {/* 1. 总开关 */}
      <div className="flex items-center justify-between gap-4 px-6 py-4">
        <div className="space-y-1">
          <Label className="text-base">{t('enableTitle')}</Label>
          <p className="text-muted-foreground text-sm">{t('enableDesc')}</p>
        </div>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </div>

      {/* 2. 覆盖场景 2x2 细线平铺 */}
      <div className="divide-y sm:grid sm:grid-cols-2 sm:divide-y-0">
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 sm:border-r sm:border-b">
          <Label className="text-sm">{t('scenePublicNotes')}</Label>
          <Switch
            checked={checkPublicNotes}
            onCheckedChange={setCheckPublicNotes}
            disabled={!enabled}
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 sm:border-b">
          <Label className="text-sm">{t('sceneProfile')}</Label>
          <Switch checked={checkProfile} onCheckedChange={setCheckProfile} disabled={!enabled} />
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 sm:border-r sm:border-b">
          <Label className="text-sm">{t('sceneReactions')}</Label>
          <Switch
            checked={checkReactions}
            onCheckedChange={setCheckReactions}
            disabled={!enabled}
          />
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 sm:border-b">
          <Label className="text-sm">{t('sceneImages')}</Label>
          <Switch checked={checkImages} onCheckedChange={setCheckImages} disabled={!enabled} />
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 sm:col-span-2">
          <Label className="text-sm">{t('sceneAiChat')}</Label>
          <Switch checked={checkAiChat} onCheckedChange={setCheckAiChat} disabled={!enabled} />
        </div>
      </div>

      {/* 3. 腾讯云内容安全 */}
      <div className="px-6 py-5">
        <ModerationTencentSection
          disabled={!enabled}
          envConfigured={tencentEnvConfigured}
          value={tencent}
          onChange={updateTencentField}
        />
      </div>

      {/* 4. 自定义补充黑名单 + 白名单 + 保存 */}
      <div className="space-y-4 px-6 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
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

        <Button
          onClick={handleSave}
          disabled={isSaving || (baseline !== null && !isDirty)}
          className="w-full sm:w-auto"
        >
          {isSaving ? t('savingButton') : t('saveButton')}
        </Button>
      </div>

      {/* 5. 在线测试框 */}
      <div className="px-6 py-5">
        <ModerationTestPanel
          blockWords={parsedWords}
          allowWords={parsedAllowWords}
          tencent={tencent}
        />
      </div>

      {/* 6. 拦截审计日志 */}
      <ModerationLogsTable
        items={moderationData?.items ?? []}
        loading={logsLoading}
        onRefresh={() => void mutateLogs()}
      />
    </div>
  );

  if (embedded) {
    return bodyContent;
  }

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
            {summaryBadges}
          </div>
        </CardHeader>
        <Divider />
        <CardContent className="space-y-6 pt-5">{bodyContent}</CardContent>
      </Card>
    </div>
  );
}
