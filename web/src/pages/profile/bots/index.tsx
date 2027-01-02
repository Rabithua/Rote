import { BotIcon } from '@/components/icons/BotIcon';
import NavBar from '@/components/layout/navBar';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import UserAvatar from '@/components/others/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import BotVisibilityTipDialog from '@/features/bots/BotVisibilityTipDialog';
import {
  createBotOpenKey,
  createManagedBot,
  deleteBotOpenKey,
  deleteManagedBot,
  fetchBotOpenKeys,
  fetchOwnedBots,
  updateManagedBot,
} from '@/features/bots/api';
import type { BotVisibility, ManagedBotItem, OwnedBotsResponse } from '@/features/bots/types';
import ContainerWithSideBar from '@/layout/ContainerWithSideBar';
import ProfileSidebar from '@/pages/profile/components/ProfileSidebar';
import type { OpenKey } from '@/types/main';
import { getErrorMessage } from '@/utils/error';
import {
  Check,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  Stars,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import useSWR from 'swr';

export default function MyBotsPage() {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });
  const { t: tProfile } = useTranslation('translation', { keyPrefix: 'pages.profile' });

  const {
    data: ownedData,
    isLoading,
    mutate: mutateOwned,
  } = useSWR<OwnedBotsResponse>('/bots/mine', fetchOwnedBots);

  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [visibilityTipOpen, setVisibilityTipOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ManagedBotItem | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState({
    username: '',
    nickname: '',
    description: '',
    visibility: 'unlisted' as BotVisibility,
  });

  const [editForm, setEditForm] = useState({
    nickname: '',
    description: '',
  });

  const items = ownedData?.items ?? [];
  const selectedBot = items.find((item) => item.botId === selectedBotId) ?? items[0] ?? null;

  useEffect(() => {
    if (selectedBot) {
      setSelectedBotId(selectedBot.botId);
      setEditForm({
        nickname: selectedBot.nickname ?? '',
        description: selectedBot.description ?? '',
      });
    }
  }, [selectedBot?.botId, selectedBot?.nickname, selectedBot?.description]);

  const {
    data: openKeys,
    isLoading: openKeysLoading,
    mutate: mutateOpenKeys,
  } = useSWR<OpenKey[]>(selectedBot ? `/bots/${selectedBot.botId}/openkeys` : null, () =>
    fetchBotOpenKeys(selectedBot!.botId)
  );

  const handleOpenCreate = () => {
    if (ownedData && !ownedData.canCreate) {
      if (ownedData.limit === 0) {
        toast.info(t('requiresProNotice'));
      } else {
        toast.info(t('limitReachedNotice', { limit: ownedData.limit ?? 0 }));
      }
      return;
    }
    setCreateForm({ username: '', nickname: '', description: '', visibility: 'unlisted' });
    setCreateOpen(true);
  };

  const handleCreateBot = async () => {
    if (!createForm.username.trim() || !createForm.nickname.trim()) {
      toast.error(t('requiredFields'));
      return;
    }
    setBusyAction('create');
    try {
      const created = await createManagedBot({
        username: createForm.username.trim(),
        nickname: createForm.nickname.trim(),
        description: createForm.description.trim() || null,
        visibility: createForm.visibility,
      });
      await mutateOwned();
      setSelectedBotId(created.bot.botId);
      setCreateOpen(false);
      toast.success(t('createSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveProfile = async () => {
    if (!selectedBot) return;
    setBusyAction('save');
    try {
      await updateManagedBot(selectedBot.botId, {
        nickname: editForm.nickname.trim() || selectedBot.username,
        description: editForm.description.trim() || null,
      });
      await mutateOwned();
      toast.success(t('saveSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleVisibilityChange = async (visibility: BotVisibility) => {
    if (!selectedBot || selectedBot.visibility === visibility) return;
    setBusyAction('visibility');
    try {
      await updateManagedBot(selectedBot.botId, { visibility });
      await mutateOwned();
      toast.success(t('saveSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleStatus = async () => {
    if (!selectedBot) return;
    const nextStatus = selectedBot.status === 'active' ? 'disabled' : 'active';
    setBusyAction('status');
    try {
      await updateManagedBot(selectedBot.botId, { status: nextStatus });
      await mutateOwned();
      toast.success(nextStatus === 'active' ? t('enabledSuccess') : t('disabledSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteBot = async () => {
    if (!deleteTarget) return;
    setBusyAction('delete');
    try {
      await deleteManagedBot(deleteTarget.botId);
      setDeleteTarget(null);
      setSelectedBotId(null);
      await mutateOwned();
      toast.success(t('deleteSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateOpenKey = async () => {
    if (!selectedBot) return;
    setBusyAction('createKey');
    try {
      await createBotOpenKey(selectedBot.botId);
      await Promise.all([mutateOpenKeys(), mutateOwned()]);
      toast.success(t('openKeyCreated'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteOpenKey = async (keyId: string) => {
    if (!selectedBot) return;
    setBusyAction(`deleteKey:${keyId}`);
    try {
      await deleteBotOpenKey(selectedBot.botId, keyId);
      await Promise.all([mutateOpenKeys(), mutateOwned()]);
      toast.success(t('openKeyDeleted'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  const visibilityOptions: Array<{ key: BotVisibility; title: string; desc: string }> = [
    { key: 'public', title: t('visibility.public'), desc: t('visibility.publicDesc') },
    { key: 'unlisted', title: t('visibility.unlisted'), desc: t('visibility.unlistedDesc') },
    { key: 'owner_only', title: t('visibility.ownerOnly'), desc: t('visibility.ownerOnlyDesc') },
  ];

  return (
    <ContainerWithSideBar
      sidebar={<ProfileSidebar />}
      sidebarHeader={
        <div className="flex items-center gap-2 p-3 text-lg font-semibold">
          <Stars className="size-5" />
          {tProfile('sideBarTitle')}
        </div>
      }
      className="divide-y"
    >
      <NavBar
        title={t('title')}
        icon={<BotIcon className="text-foreground size-5" showTooltip={false} />}
      >
        <Button type="button" size="sm" onClick={handleOpenCreate} className="ml-auto shrink-0">
          <Plus className="size-4" />
          {t('createButton')}
        </Button>
      </NavBar>

      {isLoading ? (
        <LoadingPlaceholder className="py-16" size={6} />
      ) : (
        <div className="space-y-6 p-4">
          <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              {ownedData?.limit === null
                ? t('usageUnlimited', { count: ownedData?.usedCount ?? 0 })
                : t('usageLimited', {
                    count: ownedData?.usedCount ?? 0,
                    limit: ownedData?.limit ?? 0,
                  })}
            </span>
            <span>{t('storageOwnerHint')}</span>
          </div>

          {items.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed p-8 text-center">
              <div className="text-sm font-medium">{t('emptyTitle')}</div>
              <p className="text-muted-foreground text-xs">{t('emptyDesc')}</p>
              <Button type="button" size="sm" onClick={handleOpenCreate}>
                <Plus className="size-4" />
                {t('createButton')}
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-12">
              <div className="space-y-2 md:col-span-5">
                {items.map((bot) => {
                  const isSelected = selectedBot?.botId === bot.botId;
                  return (
                    <button
                      key={bot.botId}
                      type="button"
                      onClick={() => setSelectedBotId(bot.botId)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${
                        isSelected ? 'border-primary bg-muted/40' : 'hover:bg-muted/20'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar avatar={bot.avatar} className="size-9 shrink-0 border" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">
                              {bot.nickname || bot.username}
                            </span>
                            <BotIcon official={bot.official} showTooltip={false} />
                            {bot.status === 'disabled' && (
                              <span className="bg-destructive/15 text-destructive rounded px-1.5 py-0.5 text-xs">
                                {t('disabledBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-muted-foreground truncate text-xs">
                            @{bot.username} ·{' '}
                            {visibilityOptions.find((o) => o.key === bot.visibility)?.title}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedBot && (
                <div className="space-y-5 rounded-xl border p-4 md:col-span-7">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                    <div className="flex items-center gap-3">
                      <UserAvatar avatar={selectedBot.avatar} className="size-11 border" />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-base font-semibold">
                            {selectedBot.nickname || selectedBot.username}
                          </span>
                          <BotIcon official={selectedBot.official} showTooltip={false} />
                        </div>
                        <div className="text-muted-foreground text-xs">@{selectedBot.username}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button type="button" variant="outline" size="sm" asChild>
                        <Link to={`/${selectedBot.username}`}>
                          <ExternalLink className="size-3.5" />
                          {t('openHomepage')}
                        </Link>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyAction === 'status'}
                        onClick={() => void handleToggleStatus()}
                      >
                        {selectedBot.status === 'active' ? t('disableBot') : t('enableBot')}
                      </Button>
                    </div>
                  </div>

                  {/* Basic profile fields */}
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="bot-edit-nickname" className="text-xs">
                        {t('nicknameLabel')}
                      </Label>
                      <Input
                        id="bot-edit-nickname"
                        value={editForm.nickname}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, nickname: e.target.value }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bot-edit-desc" className="text-xs">
                        {t('descriptionLabel')}
                      </Label>
                      <Textarea
                        id="bot-edit-desc"
                        rows={2}
                        value={editForm.description}
                        onChange={(e) =>
                          setEditForm((prev) => ({ ...prev, description: e.target.value }))
                        }
                      />
                    </div>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyAction === 'save'}
                        onClick={() => void handleSaveProfile()}
                      >
                        {busyAction === 'save' && <Loader2 className="size-3.5 animate-spin" />}
                        {t('saveProfile')}
                      </Button>
                    </div>
                  </div>

                  {/* Visibility 3-state selector with Tip icon */}
                  <div className="space-y-2.5 border-t pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-semibold">{t('visibilityHeading')}</span>
                        <button
                          type="button"
                          onClick={() => setVisibilityTipOpen(true)}
                          aria-label={t('visibilityTipLabel')}
                          className="text-muted-foreground hover:text-foreground hover:bg-muted inline-flex cursor-pointer items-center justify-center rounded-full p-1 transition-colors"
                        >
                          <Info className="size-3.5" />
                        </button>
                      </div>
                      <span className="text-muted-foreground text-xs">
                        {t('exploreLockedHint')}
                      </span>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-3">
                      {visibilityOptions.map((option) => {
                        const active = selectedBot.visibility === option.key;
                        return (
                          <button
                            key={option.key}
                            type="button"
                            disabled={busyAction === 'visibility'}
                            onClick={() => void handleVisibilityChange(option.key)}
                            className={`cursor-pointer space-y-1 rounded-xl border p-2.5 text-left transition-colors ${
                              active
                                ? 'border-primary bg-primary/5'
                                : 'bg-muted/20 hover:border-foreground/30'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs font-semibold">
                              <span>{option.title}</span>
                              {active && <Check className="text-primary size-3.5" />}
                            </div>
                            <p className="text-muted-foreground text-xs leading-snug">
                              {option.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="bg-muted/30 flex items-center justify-between gap-3 rounded-xl border p-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 font-medium">
                          <Lock className="size-3.5" />
                          <span>{t('allowExploreLockedTitle')}</span>
                        </div>
                        <p className="text-muted-foreground">{t('allowExploreLockedDesc')}</p>
                      </div>
                      <span className="bg-secondary text-muted-foreground shrink-0 rounded-full px-2.5 py-1 font-medium">
                        {t('lockedOff')}
                      </span>
                    </div>
                  </div>

                  {/* OpenKey management */}
                  <div className="space-y-2.5 border-t pt-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold">
                        <KeyRound className="size-3.5" />
                        {t('openKeysTitle')}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyAction === 'createKey'}
                        onClick={() => void handleCreateOpenKey()}
                      >
                        <Plus className="size-3.5" />
                        {t('createOpenKey')}
                      </Button>
                    </div>

                    {openKeysLoading ? (
                      <LoadingPlaceholder className="py-4" size={4} />
                    ) : !openKeys || openKeys.length === 0 ? (
                      <p className="text-muted-foreground text-xs">{t('noOpenKeys')}</p>
                    ) : (
                      <div className="space-y-2">
                        {openKeys.map((key) => (
                          <div
                            key={key.id}
                            className="bg-muted/30 flex items-center gap-2 rounded-xl border p-2.5"
                          >
                            <code className="min-w-0 flex-1 truncate font-mono text-xs">
                              {key.id}
                            </code>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleCopy(key.id)}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busyAction === `deleteKey:${key.id}`}
                              onClick={() => void handleDeleteOpenKey(key.id)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end border-t pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(selectedBot)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                      {t('deleteBot')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create Bot Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('createDialogTitle')}</DialogTitle>
            <DialogDescription>{t('createDialogDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-bot-username">{t('usernameLabel')}</Label>
              <Input
                id="new-bot-username"
                placeholder="biaobiao"
                value={createForm.username}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, username: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-bot-nickname">{t('nicknameLabel')}</Label>
              <Input
                id="new-bot-nickname"
                placeholder={t('nicknamePlaceholder')}
                value={createForm.nickname}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, nickname: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-bot-desc">{t('descriptionLabel')}</Label>
              <Textarea
                id="new-bot-desc"
                rows={2}
                value={createForm.description}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, description: e.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={busyAction === 'create'}
              onClick={() => void handleCreateBot()}
            >
              {busyAction === 'create' && <Loader2 className="size-4 animate-spin" />}
              {t('createSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Bot Confirmation */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('deleteConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {t('deleteConfirmDesc', {
                name: deleteTarget?.nickname || deleteTarget?.username || '',
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busyAction === 'delete'}
              onClick={() => void handleDeleteBot()}
            >
              {t('deleteBot')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BotVisibilityTipDialog open={visibilityTipOpen} onOpenChange={setVisibilityTipOpen} />
    </ContainerWithSideBar>
  );
}
