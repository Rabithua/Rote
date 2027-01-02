import { BotIcon } from '@/components/icons/BotIcon';
import { VerifiedIcon } from '@/components/icons/Verified';
import UserAvatar from '@/components/others/UserAvatar';
import RoteItem from '@/components/rote/roteItem';
import { Button } from '@/components/ui/button';
import BotExplainerDialog from '@/features/bots/BotExplainerDialog';
import BotVisibilityTipDialog from '@/features/bots/BotVisibilityTipDialog';
import DiscoverBotsDialog from '@/features/bots/DiscoverBotsDialog';
import ExploreBotStrip from '@/features/bots/ExploreBotStrip';
import {
  getBotMockScenario,
  getMockHumanExploreRotes,
  mockCreateBotOpenKey,
  mockCreateManagedBot,
  mockDeleteBotOpenKey,
  mockDeleteManagedBot,
  mockFetchBotOpenKeys,
  mockFetchBotProfile,
  mockFetchBotPublicRotes,
  mockFetchOwnedBots,
  mockFetchSubscribedBots,
  mockFetchUnreadDigestRotes,
  mockMarkBotAsRead,
  mockMarkBotsAsReadBatch,
  mockSubscribeToBot,
  mockUnsubscribeFromBot,
  mockUpdateManagedBot,
  resetBotMockState,
  setBotMockScenario,
  type BotMockScenario,
} from '@/features/bots/devMock';
import {
  BOT_UNREAD_DIGEST_MIN_SUBSCRIBED,
  BOT_UNREAD_DIGEST_MIN_UNREAD,
  type BotVisibility,
  type ExploreFeedSource,
  type SubscribedBotItem,
} from '@/features/bots/types';
import {
  Check,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

type PreviewTab = 'explore' | 'profile' | 'console';

const SCENARIO_OPTIONS: Array<{ value: Exclude<BotMockScenario, 'off'>; label: string }> = [
  { value: 'digest', label: '7 订 · 4 未读（触发未读汇总）' },
  { value: 'few', label: '4 订 · 3 未读（未达阈值）' },
  { value: 'allRead', label: '7 订 · 全部已读' },
  { value: 'empty', label: '0 订（仅 + 按钮）' },
  { value: 'free', label: '非 Pro 用户（配额 0）' },
];

export default function BotsPreview() {
  const initial = getBotMockScenario();
  const [scenario, setScenario] = useState<Exclude<BotMockScenario, 'off'>>(
    initial === 'off' ? 'digest' : initial
  );
  const [globalInjectEnabled, setGlobalInjectEnabled] = useState<boolean>(initial !== 'off');
  const [tab, setTab] = useState<PreviewTab>('explore');
  const [revision, setRevision] = useState(0);

  // Explore preview state
  const [activeSource, setActiveSource] = useState<ExploreFeedSource>({ kind: 'explore' });
  const [sessionOrderIds, setSessionOrderIds] = useState<string[]>([]);
  const [unreadDigestLocked, setUnreadDigestLocked] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);

  // Profile preview state
  const [explainerOpen, setExplainerOpen] = useState(false);

  // Console preview state
  const [visibilityTipOpen, setVisibilityTipOpen] = useState(false);
  const [selectedManagedBotId, setSelectedManagedBotId] = useState<string>('mock-bot-biaobiao');
  const [newUsername, setNewUsername] = useState('');
  const [newNickname, setNewNickname] = useState('');
  const [newVisibility, setNewVisibility] = useState<BotVisibility>('public');

  // Ensure mock runtime initializes with current scenario
  useEffect(() => {
    setBotMockScenario(scenario);
    setGlobalInjectEnabled(true);
    setSessionOrderIds([]);
    setActiveSource({ kind: 'explore' });
    setUnreadDigestLocked(false);
    setRevision((r) => r + 1);
  }, [scenario]);

  const subscriptions = useMemo(() => {
    void revision;
    return mockFetchSubscribedBots(scenario);
  }, [scenario, revision]);

  const orderedBots = useMemo(() => {
    const items = subscriptions.items;
    if (sessionOrderIds.length === 0) return items;
    const byId = new Map(items.map((item) => [item.botId, item]));
    const kept = sessionOrderIds
      .map((id) => byId.get(id))
      .filter((item): item is SubscribedBotItem => Boolean(item));
    const seen = new Set(kept.map((i) => i.botId));
    return [...kept, ...items.filter((i) => !seen.has(i.botId))];
  }, [subscriptions, sessionOrderIds]);

  const unreadBots = orderedBots.filter((b) => b.hasUnread);
  const meetsDigest =
    orderedBots.length >= BOT_UNREAD_DIGEST_MIN_SUBSCRIBED &&
    unreadBots.length >= BOT_UNREAD_DIGEST_MIN_UNREAD;
  const showUnreadDigest = meetsDigest || unreadDigestLocked;

  const feedRotes = useMemo(() => {
    void revision;
    if (activeSource.kind === 'explore') return getMockHumanExploreRotes();
    if (activeSource.kind === 'unread_digest') {
      return mockFetchUnreadDigestRotes(activeSource.lockedBotIds);
    }
    return mockFetchBotPublicRotes(activeSource.username) ?? [];
  }, [activeSource, revision]);

  const biaobiaoProfile = useMemo(() => {
    void revision;
    return mockFetchBotProfile('biaobiao');
  }, [revision]);

  const ownedBots = useMemo(() => {
    void revision;
    return mockFetchOwnedBots(scenario);
  }, [scenario, revision]);

  const activeManagedBot =
    ownedBots.items.find((b) => b.botId === selectedManagedBotId) ?? ownedBots.items[0] ?? null;

  const activeOpenKeys = useMemo(() => {
    void revision;
    return activeManagedBot ? mockFetchBotOpenKeys(activeManagedBot.botId) : [];
  }, [activeManagedBot, revision]);

  const bump = () => setRevision((r) => r + 1);

  const handleSelectExplore = () => {
    setUnreadDigestLocked(false);
    setActiveSource({ kind: 'explore' });
  };

  const handleSelectBot = (bot: SubscribedBotItem) => {
    if (sessionOrderIds.length === 0) {
      setSessionOrderIds(orderedBots.map((i) => i.botId));
    }
    setUnreadDigestLocked(false);
    setActiveSource({ kind: 'bot', botId: bot.botId, username: bot.username });
    if (bot.hasUnread) {
      mockMarkBotAsRead(bot.botId, bot.latestNoteAt);
      bump();
    }
  };

  const handleSelectUnreadDigest = () => {
    if (sessionOrderIds.length === 0) {
      setSessionOrderIds(orderedBots.map((i) => i.botId));
    }
    const ids = unreadBots.map((b) => b.botId);
    setUnreadDigestLocked(true);
    setActiveSource({ kind: 'unread_digest', lockedBotIds: ids });
    if (ids.length > 0) {
      mockMarkBotsAsReadBatch(ids);
      bump();
    }
  };

  const handleSimulateRefresh = () => {
    if (activeSource.kind !== 'unread_digest') {
      setUnreadDigestLocked(false);
    }
    setSessionOrderIds([]);
    bump();
    toast.success('已模拟下拉刷新：已按未读状态重新排序');
  };

  const handleReset = () => {
    resetBotMockState(scenario);
    setSessionOrderIds([]);
    setUnreadDigestLocked(false);
    setActiveSource({ kind: 'explore' });
    bump();
    toast.success('已重置当前 Mock 场景数据');
  };

  const handleToggleGlobalInject = () => {
    if (globalInjectEnabled) {
      setBotMockScenario('off');
      setGlobalInjectEnabled(false);
      toast.info('已关闭全站真实页面 Mock 注入');
    } else {
      setBotMockScenario(scenario);
      setGlobalInjectEnabled(true);
      toast.success('已开启全站真实页面 Mock 注入');
    }
  };

  return (
    <div className="bg-background text-foreground min-h-dvh">
      {/* Top Dev Toolbar */}
      <div className="bg-background/95 sticky top-0 z-20 border-b backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <BotIcon official className="size-4" showTooltip={false} />
              Bot 交互 Mock 预览（真实 Web 组件）
            </span>
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value as Exclude<BotMockScenario, 'off'>)}
              className="bg-background rounded-lg border px-2.5 py-1 text-xs"
            >
              {SCENARIO_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Button variant="outline" size="sm" onClick={handleReset}>
              <RotateCcw className="mr-1 size-3.5" />
              重置数据
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={globalInjectEnabled ? 'default' : 'outline'}
              size="sm"
              onClick={handleToggleGlobalInject}
            >
              {globalInjectEnabled ? '已注入全站真实页面' : '注入全站真实页面'}
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to={`/explore?botMock=${scenario}`}>
                真实 /explore
                <ExternalLink className="ml-1 size-3" />
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to={`/biaobiao?botMock=${scenario}`}>
                真实 /biaobiao
                <ExternalLink className="ml-1 size-3" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Preview Tabs */}
        <div className="mx-auto flex max-w-5xl gap-1 px-4 pb-2">
          {(
            [
              ['explore', '1. 探索页（独立胶囊 & 静默已读）'],
              ['profile', '2. Bot 主页 vs 真人主页'],
              ['console', '3. 我的 Bot（主号控制台）'],
            ] as Array<[PreviewTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                tab === key
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="mx-auto max-w-5xl px-4 py-6">
        {tab === 'explore' && (
          <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border shadow-xs">
            {/* Real ExploreBotStrip inside mock NavBar */}
            <div className="bg-background/90 flex items-center justify-between border-b pr-2">
              <ExploreBotStrip
                exploreTitle="探索"
                isAuthenticated
                activeSource={activeSource}
                orderedBots={orderedBots}
                showUnreadDigest={showUnreadDigest}
                hasAnyUnread={unreadBots.length > 0}
                onSelectExplore={handleSelectExplore}
                onSelectUnreadDigest={handleSelectUnreadDigest}
                onSelectBot={handleSelectBot}
                onOpenDiscover={() => setDiscoverOpen(true)}
                onUnsubscribeBot={(botId) => {
                  mockUnsubscribeFromBot(botId);
                  if (activeSource.kind === 'bot' && activeSource.botId === botId) {
                    setActiveSource({ kind: 'explore' });
                  }
                  bump();
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0"
                title="模拟下拉刷新（触发按未读重排）"
                onClick={handleSimulateRefresh}
              >
                <RefreshCw className="size-4" />
              </Button>
            </div>

            {/* Announcement banner (only shown in global Explore) */}
            {activeSource.kind === 'explore' && (
              <div className="bg-muted/40 border-b px-4 py-2.5 text-xs">
                公告：探索页现已支持订阅站内 Bot 信息源，点击顶部 + 发现更多（切到 Bot
                时自动隐藏）。
              </div>
            )}

            {/* Live Feed */}
            <div className="divide-y">
              {feedRotes.length === 0 ? (
                <div className="text-muted-foreground py-16 text-center text-sm">
                  当前信息源暂无笔记
                </div>
              ) : (
                feedRotes.map((rote) => (
                  <RoteItem key={rote.id} rote={rote} mutate={() => Promise.resolve(undefined)} />
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'profile' && biaobiaoProfile && (
          <div className="grid gap-6 md:grid-cols-2">
            {/* Bot Profile Card */}
            <div className="overflow-hidden rounded-2xl border">
              <div className="bg-muted/50 h-28" />
              <div className="px-5 pb-5">
                <div className="-mt-10 flex items-end justify-between">
                  <UserAvatar
                    avatar={biaobiaoProfile.avatar}
                    className="bg-background border-background size-20 rounded-2xl border-4"
                  />
                  <Button
                    variant={biaobiaoProfile.bot?.viewerHasSubscribed ? 'secondary' : 'default'}
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      if (biaobiaoProfile.bot?.viewerHasSubscribed) {
                        mockUnsubscribeFromBot(biaobiaoProfile.id);
                      } else {
                        mockSubscribeToBot(biaobiaoProfile.id);
                      }
                      bump();
                    }}
                  >
                    {biaobiaoProfile.bot?.viewerHasSubscribed ? (
                      <>
                        <Check className="mr-1 size-3.5" />
                        已订阅
                      </>
                    ) : (
                      <>
                        <Plus className="mr-1 size-3.5" />
                        订阅到探索
                      </>
                    )}
                  </Button>
                </div>

                <div className="mt-3 flex items-center gap-1.5">
                  <span className="text-lg font-bold">{biaobiaoProfile.nickname}</span>
                  <button
                    type="button"
                    onClick={() => setExplainerOpen(true)}
                    className="hover:bg-muted inline-flex cursor-pointer items-center rounded-md p-1 transition-colors"
                    title="点击查看 Bot 说明"
                  >
                    <BotIcon
                      official={biaobiaoProfile.botOfficial}
                      className="size-[18px]"
                      showTooltip={false}
                    />
                  </button>
                </div>
                <div className="text-muted-foreground text-xs">
                  @{biaobiaoProfile.username} · 由 @{biaobiaoProfile.bot?.owner.username} 维护
                </div>
                <p className="mt-2 text-sm">{biaobiaoProfile.description}</p>
              </div>
            </div>

            {/* Human Profile Card */}
            <div className="overflow-hidden rounded-2xl border">
              <div className="bg-muted/50 h-28" />
              <div className="px-5 pb-5">
                <div className="-mt-10 flex items-end justify-between">
                  <UserAvatar
                    avatar={getMockHumanExploreRotes()[0]?.author.avatar}
                    className="bg-background border-background size-20 rounded-2xl border-4"
                  />
                  <span className="text-muted-foreground text-[11px]">真人主页不出现订阅按钮</span>
                </div>

                <div className="mt-3 flex items-center gap-1.5">
                  <span className="text-lg font-bold">Rabithua</span>
                  <VerifiedIcon className="text-theme size-4" />
                </div>
                <div className="text-muted-foreground text-xs">@rabithua</div>
                <p className="mt-2 text-sm">
                  普通真人账号主页保持完全干净，不显示任何订阅/关注按钮。
                </p>
              </div>
            </div>
          </div>
        )}

        {tab === 'console' && (
          <div className="grid gap-6 md:grid-cols-12">
            {/* Owned Bots List + Create */}
            <div className="space-y-4 md:col-span-5">
              <div className="rounded-2xl border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold">我的 Bot</h2>
                    <p className="text-muted-foreground text-xs">
                      已创建 {ownedBots.usedCount} / {ownedBots.limit ?? '∞'} · 附件计入主号存储配额
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setVisibilityTipOpen(true)}
                    title="可见性与搜索说明"
                  >
                    <Info className="size-4" />
                  </Button>
                </div>

                {!ownedBots.canCreate && ownedBots.limit === 0 && (
                  <div className="bg-muted/50 text-muted-foreground mt-3 rounded-xl border px-3 py-2 text-xs">
                    当前场景为非 Pro 用户：标题不放廉价 PRO 角标，仅在创建处轻提示需要 Pro 权益。
                  </div>
                )}

                <div className="mt-3 space-y-2">
                  {ownedBots.items.map((bot) => (
                    <button
                      key={bot.botId}
                      type="button"
                      onClick={() => setSelectedManagedBotId(bot.botId)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                        activeManagedBot?.botId === bot.botId
                          ? 'border-primary bg-muted/40'
                          : 'hover:bg-muted/30'
                      }`}
                    >
                      <UserAvatar avatar={bot.avatar} className="size-9 shrink-0 rounded-xl" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{bot.nickname || bot.username}</span>
                          <BotIcon
                            official={bot.official}
                            className="size-3.5"
                            showTooltip={false}
                          />
                        </div>
                        <div className="text-muted-foreground truncate text-xs">
                          @{bot.username} · {bot.visibility} ·{' '}
                          {bot.status === 'active' ? '运行中' : '已暂停'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick Create Box */}
              <div className="rounded-2xl border p-4">
                <div className="mb-3 text-sm font-semibold">快速新建 Mock Bot</div>
                <div className="space-y-2">
                  <input
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="用户名（如 daily_news）"
                    className="bg-background w-full rounded-lg border px-3 py-1.5 text-xs"
                  />
                  <input
                    value={newNickname}
                    onChange={(e) => setNewNickname(e.target.value)}
                    placeholder="显示名称（如 每日速报）"
                    className="bg-background w-full rounded-lg border px-3 py-1.5 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={newVisibility}
                      onChange={(e) => setNewVisibility(e.target.value as BotVisibility)}
                      className="bg-background flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                    >
                      <option value="public">公开目录</option>
                      <option value="unlisted">仅链接可见</option>
                      <option value="owner_only">仅自己可见</option>
                    </select>
                    <Button
                      size="sm"
                      disabled={!ownedBots.canCreate || !newUsername.trim() || !newNickname.trim()}
                      onClick={() => {
                        const res = mockCreateManagedBot({
                          username: newUsername.trim(),
                          nickname: newNickname.trim(),
                          visibility: newVisibility,
                        });
                        setSelectedManagedBotId(res.bot.botId);
                        setNewUsername('');
                        setNewNickname('');
                        bump();
                        toast.success(`已创建 Bot 并生成 OpenKey: ${res.openKey.id}`);
                      }}
                    >
                      <Plus className="mr-1 size-3.5" />
                      创建
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            {/* Selected Managed Bot Detail */}
            <div className="md:col-span-7">
              {activeManagedBot ? (
                <div className="space-y-4 rounded-2xl border p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <UserAvatar
                        avatar={activeManagedBot.avatar}
                        className="size-12 rounded-2xl"
                      />
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold">
                          {activeManagedBot.nickname || activeManagedBot.username}
                          <BotIcon official={activeManagedBot.official} className="size-4" />
                        </div>
                        <div className="text-muted-foreground text-xs">
                          @{activeManagedBot.username}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          mockUpdateManagedBot(activeManagedBot.botId, {
                            status: activeManagedBot.status === 'active' ? 'disabled' : 'active',
                          });
                          bump();
                        }}
                      >
                        {activeManagedBot.status === 'active' ? (
                          <>
                            <Pause className="mr-1 size-3.5" />
                            暂停
                          </>
                        ) : (
                          <>
                            <Play className="mr-1 size-3.5" />
                            恢复
                          </>
                        )}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          mockDeleteManagedBot(activeManagedBot.botId);
                          bump();
                          toast.success('已删除 Mock Bot');
                        }}
                      >
                        <Trash2 className="mr-1 size-3.5" />
                        删除
                      </Button>
                    </div>
                  </div>

                  {/* Visibility & Locked Explore */}
                  <div className="space-y-2 rounded-xl border p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium">可见范围</span>
                      <button
                        type="button"
                        onClick={() => setVisibilityTipOpen(true)}
                        className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-xs"
                      >
                        <Info className="size-3.5" />
                        说明
                      </button>
                    </div>
                    <div className="flex gap-2">
                      {(['public', 'unlisted', 'owner_only'] as BotVisibility[]).map((vis) => (
                        <Button
                          key={vis}
                          variant={activeManagedBot.visibility === vis ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => {
                            mockUpdateManagedBot(activeManagedBot.botId, { visibility: vis });
                            bump();
                          }}
                        >
                          {vis === 'public'
                            ? '公开目录'
                            : vis === 'unlisted'
                              ? '仅链接可见'
                              : '仅自己可见'}
                        </Button>
                      ))}
                    </div>
                    <p className="text-muted-foreground text-xs">
                      探索广场开关已锁定关闭：Bot 内容永不进入全站探索广场。
                    </p>
                  </div>

                  {/* OpenKeys */}
                  <div className="space-y-2 rounded-xl border p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <KeyRound className="size-3.5" />
                        OpenKey 凭证（{activeOpenKeys.length}）
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const key = mockCreateBotOpenKey(activeManagedBot.botId);
                          bump();
                          toast.success(`已生成 ${key.id}`);
                        }}
                      >
                        <Plus className="mr-1 size-3.5" />
                        生成 Key
                      </Button>
                    </div>

                    <div className="space-y-1.5">
                      {activeOpenKeys.map((k) => (
                        <div
                          key={k.id}
                          className="bg-muted/40 flex items-center justify-between rounded-lg px-3 py-2 font-mono text-xs"
                        >
                          <span className="truncate">{k.id}</span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              onClick={() => {
                                navigator.clipboard?.writeText(k.id);
                                toast.success('已复制 OpenKey');
                              }}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive size-7"
                              onClick={() => {
                                mockDeleteBotOpenKey(activeManagedBot.botId, k.id);
                                bump();
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-muted-foreground rounded-2xl border p-10 text-center text-sm">
                  暂无 Bot，请在左侧创建一个
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Real Dialogs */}
      <DiscoverBotsDialog
        open={discoverOpen}
        onOpenChange={setDiscoverOpen}
        subscribedBots={orderedBots}
        onSubscriptionsChanged={() => bump()}
      />
      <BotExplainerDialog
        open={explainerOpen}
        onOpenChange={setExplainerOpen}
        bot={
          biaobiaoProfile
            ? {
                nickname: biaobiaoProfile.nickname,
                username: biaobiaoProfile.username,
                avatar: biaobiaoProfile.avatar,
                official: biaobiaoProfile.botOfficial,
                ownerUsername: biaobiaoProfile.bot?.owner.username,
              }
            : null
        }
      />
      <BotVisibilityTipDialog open={visibilityTipOpen} onOpenChange={setVisibilityTipOpen} />
    </div>
  );
}
