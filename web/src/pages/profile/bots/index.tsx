import { BotIcon } from '@/components/icons/BotIcon';
import NavBar from '@/components/layout/navBar';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import PageRequestError from '@/components/others/PageRequestError';
import UserAvatar from '@/components/others/UserAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DeleteConfirmDialog } from '@/components/ui/delete-confirm-dialog';
import BotDetailView, { type BotEditFormState } from '@/features/bots/BotDetailView';
import BotVisibilityTipDialog from '@/features/bots/BotVisibilityTipDialog';
import CreateBotDialog, { type CreateBotFormState } from '@/features/bots/CreateBotDialog';
import { BOT_VISIBILITY_OPTIONS } from '@/features/bots/BotVisibilitySelector';
import {
  createBotOpenKey,
  createManagedBot,
  deleteBotOpenKey,
  deleteManagedBot,
  fetchBotOpenKeyLogs,
  fetchBotOpenKeys,
  fetchOwnedBots,
  updateBotOpenKey,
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
import { ChevronRight, Plus, Stars } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Area } from 'react-easy-crop';
import { useTranslation } from 'react-i18next';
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

const INITIAL_CREATE_FORM: CreateBotFormState = {
  username: '',
  nickname: '',
  description: '',
  avatar: '',
  avatarAttachmentId: null,
  visibility: 'unlisted',
};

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
    error: ownedError,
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
  const loadedBotIdRef = useRef<string | null>(null);
  const [avatarCropTarget, setAvatarCropTarget] = useState<'create' | 'edit' | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);

  const [createForm, setCreateForm] = useState<CreateBotFormState>(INITIAL_CREATE_FORM);
  const [editForm, setEditForm] = useState<BotEditFormState>({
    nickname: '',
    description: '',
    avatar: '',
    avatarAttachmentId: null,
  });

  const items = ownedData?.items ?? [];
  const selectedBot = selectedBotId
    ? (items.find((item) => item.botId === selectedBotId) ?? null)
    : null;

  useEffect(() => {
    if (!selectedBot) {
      loadedBotIdRef.current = null;
      return;
    }
    if (loadedBotIdRef.current !== selectedBot.botId) {
      loadedBotIdRef.current = selectedBot.botId;
      setEditForm({
        nickname: selectedBot.nickname ?? '',
        description: selectedBot.description ?? '',
        avatar: selectedBot.avatar ?? '',
        avatarAttachmentId: null,
      });
    }
  }, [selectedBot]);

  const {
    data: openKeys,
    error: openKeysError,
    isLoading: openKeysLoading,
    mutate: mutateOpenKeys,
  } = useSWR<OpenKey[]>(selectedBot ? `/bots/${selectedBot.botId}/openkeys` : null, () =>
    fetchBotOpenKeys(selectedBot!.botId)
  );

  const triggerAvatarPicker = (target: 'create' | 'edit') => {
    if (!canUpload) {
      toast.info(t('uploadNotSupported'));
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
      toast.error(tProfile('heicNotSupported'));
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
          setCreateForm((prev) => ({ ...prev, avatar: dataUrl, avatarAttachmentId: null }));
        } else if (selectedBot) {
          await updateManagedBot(selectedBot.botId, { avatar: dataUrl });
          setEditForm((prev) => ({ ...prev, avatar: dataUrl, avatarAttachmentId: null }));
          await mutateOwned();
          toast.success(t('saveSuccess'));
        }
      } else {
        const attachment = await uploadAvatar(croppedBlob, {
          browserDirectUpload: siteStatus?.ui?.attachmentDirectBrowserUpload,
        });
        const url = profileAttachmentUrl(attachment);
        if (avatarCropTarget === 'create') {
          setCreateForm((prev) => ({
            ...prev,
            avatar: url,
            avatarAttachmentId: attachment.id,
          }));
        } else if (selectedBot) {
          await updateManagedBot(selectedBot.botId, {
            avatar: url,
            avatarAttachmentId: attachment.id,
          });
          // Merge only avatar into editForm so unsaved nickname/description edits stay intact.
          setEditForm((prev) => ({ ...prev, avatar: url, avatarAttachmentId: null }));
          await mutateOwned();
          toast.success(t('saveSuccess'));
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
      toast.info(
        ownedData.limit === 0
          ? t('requiresProNotice')
          : t('limitReachedNotice', { limit: ownedData.limit ?? 0 })
      );
      return;
    }
    setCreateForm(INITIAL_CREATE_FORM);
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
        ...(createForm.avatarAttachmentId
          ? { avatarAttachmentId: createForm.avatarAttachmentId }
          : {}),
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
      const nextNickname = editForm.nickname.trim() || selectedBot.username;
      const nextDescription = editForm.description.trim() || null;
      const nextAvatar = editForm.avatar.trim() || null;
      await updateManagedBot(selectedBot.botId, {
        nickname: nextNickname,
        description: nextDescription,
        avatar: nextAvatar,
        ...(editForm.avatarAttachmentId ? { avatarAttachmentId: editForm.avatarAttachmentId } : {}),
      });
      setEditForm({
        nickname: nextNickname,
        description: nextDescription ?? '',
        avatar: nextAvatar ?? '',
        avatarAttachmentId: null,
      });
      await mutateOwned();
      toast.success(t('saveSuccess'));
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

  const handleUpdateOpenKey = async (openKey: OpenKey, permissions: string[]) => {
    if (!selectedBot) {
      throw new Error('No Bot selected');
    }
    return updateBotOpenKey(selectedBot.botId, openKey.id, permissions);
  };

  const handleFetchOpenKeyLogs = async (openKey: OpenKey, limit: number, skip: number) => {
    if (!selectedBot) return [];
    return fetchBotOpenKeyLogs(selectedBot.botId, openKey.id, limit, skip);
  };

  const handleDeleteOpenKey = async (openKey: OpenKey) => {
    if (!selectedBot) return;
    setBusyAction(`deleteKey:${openKey.id}`);
    try {
      await deleteBotOpenKey(selectedBot.botId, openKey.id);
      await Promise.all([mutateOpenKeys(), mutateOwned()]);
      toast.success(t('openKeyDeleted'));
    } catch (error) {
      toast.error(getErrorMessage(error) || t('actionFailed'));
    } finally {
      setBusyAction(null);
    }
  };

  const quotaLabel =
    ownedData?.limit === null
      ? t('usageUnlimited', { count: ownedData?.usedCount ?? 0 })
      : t('usageLimited', {
          count: ownedData?.usedCount ?? 0,
          limit: ownedData?.limit ?? 0,
        });

  const visibilityLabel = (visibility: BotVisibility) => {
    const match = BOT_VISIBILITY_OPTIONS.find((option) => option.key === visibility);
    return match ? t(match.titleKey) : visibility;
  };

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
        <BotDetailView
          bot={selectedBot}
          editForm={editForm}
          onEditFormChange={setEditForm}
          onBack={() => setSelectedBotId(null)}
          onPickAvatar={() => triggerAvatarPicker('edit')}
          isUploadingAvatar={avatarUploading && avatarCropTarget === 'edit'}
          onSaveProfile={handleSaveProfile}
          onChangeVisibility={handleChangeVisibility}
          onOpenVisibilityTip={() => setVisibilityTipOpen(true)}
          onToggleStatus={handleToggleStatus}
          onRequestDelete={() => setDeleteTarget(selectedBot)}
          busyAction={busyAction}
          openKeys={openKeys}
          openKeysLoading={openKeysLoading}
          openKeysError={openKeysError}
          onRetryOpenKeys={() => void mutateOpenKeys()}
          onMutateOpenKeys={mutateOpenKeys}
          onCreateOpenKey={() => void handleCreateOpenKey()}
          onUpdateOpenKey={handleUpdateOpenKey}
          fetchOpenKeyLogs={handleFetchOpenKeyLogs}
          onDeleteOpenKey={handleDeleteOpenKey}
        />
      ) : (
        <>
          <NavBar
            title={t('title')}
            icon={<BotIcon className="text-foreground size-5" showTooltip={false} />}
          >
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleOpenCreate}
              className="ml-auto shrink-0 cursor-pointer"
            >
              <Plus className="size-4" />
              {t('createButton')}
            </Button>
          </NavBar>

          {isLoading ? (
            <LoadingPlaceholder className="py-16" size={6} />
          ) : ownedError ? (
            <PageRequestError error={ownedError} onRetry={() => void mutateOwned()} />
          ) : (
            <>
              <div className="space-y-3 p-4">
                <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>{quotaLabel}</span>
                  <span>{t('storageOwnerHint')}</span>
                </div>
                {ownedData && !ownedData.canCreate && (
                  <div className="bg-muted text-muted-foreground rounded-md p-3 text-sm">
                    {ownedData.limit === 0
                      ? t('requiresProNotice')
                      : t('limitReachedNotice', { limit: ownedData.limit ?? 0 })}
                  </div>
                )}
              </div>

              {items.length === 0 ? (
                <div className="p-4">
                  <div className="space-y-3 rounded-lg border border-dashed p-10 text-center">
                    <BotIcon className="text-info mx-auto size-8" showTooltip={false} />
                    <div className="text-sm font-medium">{t('emptyTitle')}</div>
                    <p className="text-muted-foreground text-xs">{t('emptyDesc')}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleOpenCreate}
                      className="cursor-pointer"
                    >
                      <Plus className="size-4" />
                      {t('createButton')}
                    </Button>
                  </div>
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
                        <UserAvatar avatar={bot.avatar} className="size-10 shrink-0 border" />
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">
                              {bot.nickname || bot.username}
                            </span>
                            <BotIcon official={bot.official} showTooltip={false} />
                            {bot.adminDisabled ? (
                              <Badge variant="destructive">{t('suspendedBadge')}</Badge>
                            ) : (
                              bot.status === 'disabled' && (
                                <Badge variant="secondary">{t('disabledBadge')}</Badge>
                              )
                            )}
                          </div>
                          <div className="text-muted-foreground truncate text-xs">
                            <span className="font-mono">@{bot.username}</span> ·{' '}
                            {visibilityLabel(bot.visibility)}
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

      <CreateBotDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        onFormChange={setCreateForm}
        onPickAvatar={() => triggerAvatarPicker('create')}
        onOpenVisibilityTip={() => setVisibilityTipOpen(true)}
        onSubmit={handleCreateBot}
        isSubmitting={busyAction === 'create'}
        isUploadingAvatar={avatarUploading && avatarCropTarget === 'create'}
      />

      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('deleteConfirmTitle')}
        description={t('deleteConfirmDesc', {
          name: deleteTarget?.nickname || deleteTarget?.username || '',
        })}
        cancelLabel={t('cancel')}
        confirmLabel={t('deleteBot')}
        deletingLabel={t('deleting')}
        isDeleting={busyAction === 'delete'}
        onConfirm={handleConfirmDelete}
      />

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
