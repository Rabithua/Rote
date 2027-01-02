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
import { isBotMockEnabled } from '@/features/bots/devMock';
import type { BotVisibility, ManagedBotItem, OwnedBotsResponse } from '@/features/bots/types';
import { usePermissions } from '@/hooks/usePermissions';
import { useSiteStatus } from '@/hooks/useSiteStatus';
import ContainerWithSideBar from '@/layout/ContainerWithSideBar';
import AvatarCropDialog from '@/pages/profile/components/AvatarCropDialog';
import ProfileSidebar from '@/pages/profile/components/ProfileSidebar';
import {
  createCroppedImage,
  profileAttachmentUrl,
  uploadAvatar,
} from '@/pages/profile/utils/avatarUpload';
import type { OpenKey } from '@/types/main';
import { getErrorMessage } from '@/utils/error';
import { isHeicFile } from '@/utils/uploadHelpers';
import {
  Camera,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Plus,
  Stars,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Area } from 'react-easy-crop';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import useSWR from 'swr';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(blob);
  });
}

export default function MyBotsPage() {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });
  const { t: tProfile } = useTranslation('translation', { keyPrefix: 'pages.profile' });
  const { data: siteStatus } = useSiteStatus();
  const { capabilities } = usePermissions();

  const canUpload =
    (import.meta.env.DEV && isBotMockEnabled()) ||
    (!!siteStatus?.storage?.r2Configured &&
      siteStatus?.ui?.allowUploadFile !== false &&
      capabilities?.['attachment.upload']?.allowed === true);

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

  // Avatar upload & crop shared across Create and Edit
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarCropTarget, setAvatarCropTarget] = useState<'create' | 'edit' | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [createForm, setCreateForm] = useState({
    username: '',
    nickname: '',
    description: '',
    avatar: '' as string,
    visibility: 'unlisted' as BotVisibility,
  });

  const [editForm, setEditForm] = useState({
    nickname: '',
    description: '',
    avatar: '' as string,
    avatarAttachmentId: null as string | null,
  });

  const items = ownedData?.items ?? [];
  const selectedBot = selectedBotId
    ? (items.find((item) => item.botId === selectedBotId) ?? null)
    : null;

  useEffect(() => {
    if (selectedBot) {
      setEditForm({
        nickname: selectedBot.nickname ?? '',
        description: selectedBot.description ?? '',
        avatar: selectedBot.avatar ?? '',
        avatarAttachmentId: null,
      });
    }
  }, [selectedBot?.botId, selectedBot?.nickname, selectedBot?.description, selectedBot?.avatar]);

  const {
    data: openKeys,
    isLoading: openKeysLoading,
    mutate: mutateOpenKeys,
  } = useSWR<OpenKey[]>(selectedBot ? `/bots/${selectedBot.botId}/openkeys` : null, () =>
    fetchBotOpenKeys(selectedBot!.botId)
  );

  const triggerAvatarPicker = (target: 'create' | 'edit') => {
    if (!canUpload) {
      toast.info(tProfile('uploadNotSupported') || 'Storage upload is not configured');
      return;
    }
    setAvatarCropTarget(target);
    avatarInputRef.current?.click();
  };

  const handleAvatarFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (isHeicFile(file)) {
      toast.error(tProfile('heicNotSupported') || 'HEIC is not supported');
      return;
    }
    setAvatarFile(file);
  };

  const handleSaveCroppedAvatar = async (croppedAreaPixels: Area) => {
    if (!avatarFile || !avatarCropTarget) return;
    setAvatarUploading(true);
    try {
      const croppedBlob = await createCroppedImage(avatarFile, croppedAreaPixels);
      if (import.meta.env.DEV && isBotMockEnabled()) {
        const dataUrl = await blobToDataUrl(croppedBlob);
        if (avatarCropTarget === 'create') {
          setCreateForm((prev) => ({ ...prev, avatar: dataUrl }));
        } else if (selectedBot) {
          await updateManagedBot(selectedBot.botId, { avatar: dataUrl });
          setEditForm((prev) => ({ ...prev, avatar: dataUrl, avatarAttachmentId: null }));
          await mutateOwned();
          toast.success(t('saved'));
        }
      } else {
        const attachment = await uploadAvatar(croppedBlob, {
          browserDirectUpload: siteStatus?.ui?.attachmentDirectBrowserUpload,
        });
        const url = profileAttachmentUrl(attachment);
        if (avatarCropTarget === 'create') {
          setCreateForm((prev) => ({ ...prev, avatar: url }));
        } else if (selectedBot) {
          await updateManagedBot(selectedBot.botId, {
            avatar: url,
            avatarAttachmentId: attachment.id,
          });
          setEditForm((prev) => ({ ...prev, avatar: url, avatarAttachmentId: attachment.id }));
          await mutateOwned();
          toast.success(t('saved'));
        }
      }
      setAvatarFile(null);
      setAvatarCropTarget(null);
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleOpenCreate = () => {
    if (ownedData && !ownedData.canCreate) {
      if (ownedData.limit === 0) {
        toast.info(t('requiresProNotice'));
      } else {
        toast.info(t('limitReachedNotice', { limit: ownedData.limit ?? 0 }));
      }
      return;
    }
    setCreateForm({
      username: '',
      nickname: '',
      description: '',
      avatar: '',
      visibility: 'unlisted',
    });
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
        avatar: createForm.avatar.trim() || null,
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
        avatar: editForm.avatar.trim() || null,
        ...(editForm.avatarAttachmentId ? { avatarAttachmentId: editForm.avatarAttachmentId } : {}),
      });
      await mutateOwned();
      toast.success(t('saved'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeVisibility = async (visibility: BotVisibility) => {
    if (!selectedBot || selectedBot.visibility === visibility) return;
    setBusyAction(`vis:${visibility}`);
    try {
      await updateManagedBot(selectedBot.botId, { visibility });
      await mutateOwned();
      toast.success(t('saved'));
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
      toast.success(nextStatus === 'disabled' ? t('disabledSuccess') : t('enabledSuccess'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDelete = async () => {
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

  const quotaLabel =
    ownedData?.limit === null || ownedData?.limit === 0
      ? t('usageUnlimited', { count: ownedData?.usedCount ?? 0 })
      : t('usageLimited', {
          count: ownedData?.usedCount ?? 0,
          limit: ownedData?.limit ?? 0,
        });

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
      {/* Hidden file input shared by Create & Edit Avatar pickers */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarFileSelected}
      />

      {selectedBot ? (
        <>
          {/* Single-column Bot Detail view (native Rote Web divide-y style) */}
          <NavBar
            title={selectedBot.nickname || selectedBot.username}
            icon={
              <BotIcon official={selectedBot.official} className="size-5" showTooltip={false} />
            }
            onBack={() => setSelectedBotId(null)}
          >
            <Button variant="ghost" size="sm" asChild className="ml-auto shrink-0">
              <Link to={`/${selectedBot.username}`}>
                <ExternalLink className="size-4" />
                {t('openProfile')}
              </Link>
            </Button>
          </NavBar>

          {/* Section 1: Avatar & Basic Info */}
          <div className="space-y-4 p-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => triggerAvatarPicker('edit')}
                className="group relative shrink-0 cursor-pointer rounded-full"
                title={tProfile('changeAvatar') || 'Change avatar'}
              >
                <UserAvatar
                  avatar={editForm.avatar || selectedBot.avatar}
                  className="size-16 rounded-full border"
                />
                <span className="bg-background/90 text-foreground absolute right-0 bottom-0 flex size-6 items-center justify-center rounded-full border shadow-xs transition-transform group-hover:scale-105">
                  <Camera className="size-3.5" />
                </span>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-base font-semibold">
                  <span className="truncate">{selectedBot.nickname || selectedBot.username}</span>
                  <BotIcon official={selectedBot.official} showTooltip={false} />
                  {selectedBot.status === 'disabled' && (
                    <span className="bg-destructive/15 text-destructive rounded px-1.5 py-0.5 text-xs font-normal">
                      {t('disabledBadge')}
                    </span>
                  )}
                </div>
                <div className="text-muted-foreground text-sm">@{selectedBot.username}</div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="bot-edit-nickname" className="text-sm font-medium">
                  {t('nicknameLabel')}
                </Label>
                <Input
                  id="bot-edit-nickname"
                  value={editForm.nickname}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, nickname: e.target.value }))}
                  maxLength={20}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bot-edit-desc" className="text-sm font-medium">
                  {t('descriptionLabel')}
                </Label>
                <Textarea
                  id="bot-edit-desc"
                  rows={3}
                  value={editForm.description}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  maxLength={300}
                />
              </div>

              <Button
                type="button"
                variant="outline"
                disabled={busyAction === 'save'}
                onClick={() => void handleSaveProfile()}
                className="w-full"
              >
                {busyAction === 'save' && <Loader2 className="mr-2 size-4 animate-spin" />}
                {t('saveProfile')}
              </Button>
            </div>
          </div>

          {/* Section 2: Visibility & Explore Isolation */}
          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-base font-semibold">{t('visibilityHeading')}</div>
              <button
                type="button"
                onClick={() => setVisibilityTipOpen(true)}
                aria-label={t('visibilityTipButton')}
                className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-xs"
              >
                <Info className="size-4" />
              </button>
            </div>

            <div className="divide-y rounded-lg border">
              {visibilityOptions.map((opt) => {
                const active = selectedBot.visibility === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleChangeVisibility(opt.key)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors ${
                      active ? 'bg-muted/50' : 'hover:bg-muted/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{opt.title}</div>
                      <div className="text-muted-foreground text-xs">{opt.desc}</div>
                    </div>
                    {active && <Check className="text-theme size-4 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="bg-muted text-muted-foreground rounded-md p-3 text-sm">
              {t('exploreLockedDesc')}
            </div>
          </div>

          {/* Section 3: Bot OpenKeys (matches OpenKeySection flat divide-y style) */}
          <div className="flex flex-col divide-y">
            <div className="flex items-center justify-between gap-2 p-4">
              <div>
                <div className="flex items-center gap-1.5 text-base font-semibold">
                  <KeyRound className="size-4" />
                  {t('openKeysHeading')}
                </div>
                <p className="text-muted-foreground text-sm">{t('storageOwnerHint')}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction === 'createKey'}
                onClick={() => void handleCreateOpenKey()}
              >
                {busyAction === 'createKey' ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                {t('createOpenKey')}
              </Button>
            </div>

            {openKeysLoading ? (
              <LoadingPlaceholder className="py-8" size={5} />
            ) : !openKeys || openKeys.length === 0 ? (
              <div className="text-muted-foreground p-6 text-center text-sm">
                {t('emptyOpenKeys')}
              </div>
            ) : (
              <div className="divide-y">
                {openKeys.map((key) => (
                  <div
                    key={key.id}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <code className="min-w-0 flex-1 truncate font-mono text-xs">{key.id}</code>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-8"
                        onClick={() => void handleCopy(key.id)}
                        aria-label={t('copyOpenKey')}
                      >
                        <Copy className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive size-8"
                        disabled={busyAction === `deleteKey:${key.id}`}
                        onClick={() => void handleDeleteOpenKey(key.id)}
                        aria-label={t('deleteOpenKey')}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 4: Status & Delete (matches SettingsPage bottom sections) */}
          <div className="space-y-3 p-4">
            <Button
              type="button"
              variant="outline"
              disabled={busyAction === 'status'}
              onClick={() => void handleToggleStatus()}
              className="w-full"
            >
              {selectedBot.status === 'active' ? t('disableBot') : t('enableBot')}
            </Button>

            <Button
              type="button"
              variant="destructive"
              onClick={() => setDeleteTarget(selectedBot)}
              className="w-full"
            >
              <Trash2 className="size-4" />
              {t('deleteBot')}
            </Button>
          </div>
        </>
      ) : (
        <>
          {/* Full-width Bot List view (matches BlockedUsersPage & SettingsPage) */}
          <NavBar
            title={t('title')}
            icon={<BotIcon className="text-foreground size-5" showTooltip={false} />}
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenCreate}
              className="ml-auto shrink-0"
            >
              <Plus className="size-4" />
              {t('createButton')}
            </Button>
          </NavBar>

          {isLoading ? (
            <LoadingPlaceholder className="py-16" size={6} />
          ) : (
            <>
              <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                <span>{quotaLabel}</span>
                <span>{t('storageOwnerHint')}</span>
              </div>

              {items.length === 0 ? (
                <div className="space-y-3 p-10 text-center">
                  <div className="text-sm font-medium">{t('emptyTitle')}</div>
                  <p className="text-muted-foreground text-xs">{t('emptyDesc')}</p>
                  <Button type="button" size="sm" variant="outline" onClick={handleOpenCreate}>
                    <Plus className="size-4" />
                    {t('createButton')}
                  </Button>
                </div>
              ) : (
                <div className="divide-y">
                  {items.map((bot) => (
                    <button
                      key={bot.botId}
                      type="button"
                      onClick={() => setSelectedBotId(bot.botId)}
                      className="hover:bg-muted/30 flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <UserAvatar
                          avatar={bot.avatar}
                          className="size-10 shrink-0 rounded-full border"
                        />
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
                      <ChevronRight className="text-muted-foreground size-4 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* Create Bot Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('createDialogTitle')}</DialogTitle>
            <DialogDescription>{t('createDialogDesc')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => triggerAvatarPicker('create')}
                className="group relative cursor-pointer rounded-full"
                title={tProfile('changeAvatar') || 'Upload avatar'}
              >
                <UserAvatar
                  avatar={createForm.avatar || undefined}
                  className="size-18 rounded-full border"
                />
                <span className="bg-background/90 text-foreground absolute right-0 bottom-0 flex size-6 items-center justify-center rounded-full border shadow-xs transition-transform group-hover:scale-105">
                  <Camera className="size-3.5" />
                </span>
              </button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bot-create-username">{t('usernameLabel')}</Label>
              <Input
                id="bot-create-username"
                placeholder="daily_digest"
                value={createForm.username}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, username: e.target.value }))}
                maxLength={20}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bot-create-nickname">{t('nicknameLabel')}</Label>
              <Input
                id="bot-create-nickname"
                placeholder={t('nicknamePlaceholder')}
                value={createForm.nickname}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, nickname: e.target.value }))}
                maxLength={20}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bot-create-desc">{t('descriptionLabel')}</Label>
              <Textarea
                id="bot-create-desc"
                rows={2}
                value={createForm.description}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, description: e.target.value }))
                }
                maxLength={300}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>{t('visibilityHeading')}</Label>
                <button
                  type="button"
                  onClick={() => setVisibilityTipOpen(true)}
                  className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1 text-xs"
                >
                  <Info className="size-3.5" />
                </button>
              </div>
              <div className="divide-y rounded-lg border">
                {visibilityOptions.map((opt) => {
                  const active = createForm.visibility === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setCreateForm((prev) => ({ ...prev, visibility: opt.key }))}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                        active ? 'bg-muted/50' : 'hover:bg-muted/20'
                      }`}
                    >
                      <div>
                        <div className="font-medium">{opt.title}</div>
                        <div className="text-muted-foreground text-[11px]">{opt.desc}</div>
                      </div>
                      {active && <Check className="text-theme size-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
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
              {busyAction === 'create' && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              {t('createSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Bot Confirm Dialog */}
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
              onClick={() => void handleConfirmDelete()}
            >
              {busyAction === 'delete' && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              {t('deleteConfirmAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AvatarCropDialog
        isOpen={Boolean(avatarFile)}
        onOpenChange={(open) => {
          if (!open) {
            setAvatarFile(null);
            setAvatarCropTarget(null);
          }
        }}
        imageFile={avatarFile}
        onSave={handleSaveCroppedAvatar}
        isUploading={avatarUploading}
      />

      <BotVisibilityTipDialog open={visibilityTipOpen} onOpenChange={setVisibilityTipOpen} />
    </ContainerWithSideBar>
  );
}
