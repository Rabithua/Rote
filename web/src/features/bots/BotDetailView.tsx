import { BotIcon } from '@/components/icons/BotIcon';
import NavBar from '@/components/layout/navBar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import OpenKeySection from '@/pages/profile/components/OpenKeySection';
import type { OpenKey, OpenKeyUsageLog, OpenKeys } from '@/types/main';
import { ExternalLink, Info, Loader, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { KeyedMutator } from 'swr';
import BotAvatarPicker from './BotAvatarPicker';
import BotVisibilitySelector, { getBotVisibilityOption } from './BotVisibilitySelector';
import type { BotVisibility, ManagedBotItem } from './types';

export interface BotEditFormState {
  nickname: string;
  description: string;
  avatar: string;
  avatarAttachmentId: string | null;
}

interface BotDetailViewProps {
  bot: ManagedBotItem;
  editForm: BotEditFormState;
  onEditFormChange: (updater: (prev: BotEditFormState) => BotEditFormState) => void;
  onBack: () => void;
  onPickAvatar: () => void;
  isUploadingAvatar: boolean;
  onSaveProfile: () => void | Promise<void>;
  onChangeVisibility: (visibility: BotVisibility) => void | Promise<void>;
  onOpenVisibilityTip: () => void;
  onToggleStatus: () => void | Promise<void>;
  onRequestDelete: () => void;
  busyAction: string | null;
  openKeys: OpenKeys | undefined;
  openKeysLoading: boolean;
  openKeysError: unknown;
  onRetryOpenKeys: () => void;
  onMutateOpenKeys: KeyedMutator<OpenKeys>;
  onCreateOpenKey: () => void;
  onUpdateOpenKey: (openKey: OpenKey, permissions: string[]) => Promise<OpenKey>;
  fetchOpenKeyLogs: (openKey: OpenKey, limit: number, skip: number) => Promise<OpenKeyUsageLog[]>;
  onDeleteOpenKey: (openKey: OpenKey) => void | Promise<void>;
}

export default function BotDetailView({
  bot,
  editForm,
  onEditFormChange,
  onBack,
  onPickAvatar,
  isUploadingAvatar,
  onSaveProfile,
  onChangeVisibility,
  onOpenVisibilityTip,
  onToggleStatus,
  onRequestDelete,
  busyAction,
  openKeys,
  openKeysLoading,
  openKeysError,
  onRetryOpenKeys,
  onMutateOpenKeys,
  onCreateOpenKey,
  onUpdateOpenKey,
  fetchOpenKeyLogs,
  onDeleteOpenKey,
}: BotDetailViewProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });

  const isDirty =
    editForm.nickname.trim() !== (bot.nickname ?? '').trim() ||
    editForm.description.trim() !== (bot.description ?? '').trim() ||
    editForm.avatar !== (bot.avatar ?? '') ||
    Boolean(editForm.avatarAttachmentId);

  const deletingOpenKeyId = busyAction?.startsWith('deleteKey:')
    ? busyAction.slice('deleteKey:'.length)
    : null;

  return (
    <>
      <NavBar
        title={bot.nickname || bot.username}
        icon={<BotIcon official={bot.official} className="size-5" showTooltip={false} />}
        onBack={onBack}
      >
        <Button variant="ghost" size="sm" asChild className="ml-auto shrink-0">
          <Link to={`/${bot.username}`}>
            <ExternalLink className="size-4" />
            {t('openHomepage')}
          </Link>
        </Button>
      </NavBar>

      {/* Section 1: Avatar & Basic Info */}
      <div className="space-y-4 p-4">
        <div className="flex items-center gap-4">
          <BotAvatarPicker
            avatar={editForm.avatar || bot.avatar}
            onClick={onPickAvatar}
            isUploading={isUploadingAvatar}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-base font-semibold">
              <span className="truncate">{bot.nickname || bot.username}</span>
              <BotIcon official={bot.official} showTooltip={false} />
              {bot.adminDisabled ? (
                <Badge variant="destructive">{t('suspendedBadge')}</Badge>
              ) : (
                bot.status === 'disabled' && <Badge variant="secondary">{t('disabledBadge')}</Badge>
              )}
            </div>
            <div className="text-muted-foreground font-mono text-sm">@{bot.username}</div>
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
              onChange={(e) => onEditFormChange((prev) => ({ ...prev, nickname: e.target.value }))}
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
                onEditFormChange((prev) => ({ ...prev, description: e.target.value }))
              }
              maxLength={300}
            />
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={busyAction === 'save' || !isDirty}
            onClick={() => void onSaveProfile()}
            className="w-full cursor-pointer"
          >
            {busyAction === 'save' && <Loader className="size-4 animate-spin" />}
            {t('saveProfile')}
          </Button>
        </div>
      </div>

      {/* Section 2: Visibility (matches ProfilePreferencesSection) */}
      <div className="p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1">
              <div className="text-base font-semibold">{t('visibilityHeading')}</div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground size-6 cursor-pointer"
                    onClick={onOpenVisibilityTip}
                    aria-label={t('visibilityTipLabel')}
                  >
                    <Info className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={4}>{t('visibilityTipLabel')}</TooltipContent>
              </Tooltip>
            </div>
            <p className="text-muted-foreground text-sm">
              {t(getBotVisibilityOption(bot.visibility).descKey)}
            </p>
          </div>
          <BotVisibilitySelector
            value={bot.visibility}
            disabled={busyAction !== null}
            onChange={(visibility) => void onChangeVisibility(visibility)}
          />
        </div>
      </div>

      {/* Section 3: Reuses native OpenKeySection + OpenKeyItem */}
      <OpenKeySection
        compact
        title={t('openKeysTitle')}
        description={t('storageOwnerHint')}
        openKeys={openKeys}
        isLoading={openKeysLoading}
        error={openKeysError}
        onRetry={onRetryOpenKeys}
        onMutate={onMutateOpenKeys}
        onCreateOpenKey={onCreateOpenKey}
        onUpdateOpenKey={onUpdateOpenKey}
        fetchOpenKeyLogs={fetchOpenKeyLogs}
        onDeleteOpenKey={onDeleteOpenKey}
        deletingOpenKeyId={deletingOpenKeyId}
        isCreating={busyAction === 'createKey'}
        canCreate={busyAction !== 'createKey'}
        emptyLabel={t('createOpenKey')}
        addLabel={t('createOpenKey')}
      />

      {/* Section 4: Status & Danger Zone (matches SettingsPage bottom sections) */}
      <div className="space-y-4 p-4">
        <div className="space-y-1">
          <div className="text-destructive text-base font-semibold">{t('dangerTitle')}</div>
          <p className="text-muted-foreground text-sm">{t('dangerDesc')}</p>
        </div>

        {bot.adminDisabled && (
          <div className="border-destructive/30 bg-destructive/10 text-destructive rounded-md border p-3 text-sm">
            {t('suspendedNotice')}
          </div>
        )}

        <div className="space-y-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={busyAction === 'status' || bot.adminDisabled}
            onClick={() => void onToggleStatus()}
            className="w-full cursor-pointer"
          >
            {busyAction === 'status' && <Loader className="size-4 animate-spin" />}
            {bot.status === 'active' ? t('disableBot') : t('enableBot')}
          </Button>

          <Button
            type="button"
            variant="destructive"
            onClick={onRequestDelete}
            className="w-full cursor-pointer"
          >
            <Trash2 className="size-4" />
            {t('deleteBot')}
          </Button>
        </div>
      </div>
    </>
  );
}
