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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Info, Loader } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import BotAvatarPicker from './BotAvatarPicker';
import BotVisibilitySelector, { getBotVisibilityOption } from './BotVisibilitySelector';
import type { BotVisibility } from './types';

export interface CreateBotFormState {
  username: string;
  nickname: string;
  description: string;
  avatar: string;
  avatarAttachmentId: string | null;
  visibility: BotVisibility;
}

interface CreateBotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: CreateBotFormState;
  onFormChange: (updater: (prev: CreateBotFormState) => CreateBotFormState) => void;
  onPickAvatar: () => void;
  onOpenVisibilityTip: () => void;
  onSubmit: () => void | Promise<void>;
  isSubmitting: boolean;
  isUploadingAvatar: boolean;
}

export default function CreateBotDialog({
  open,
  onOpenChange,
  form,
  onFormChange,
  onPickAvatar,
  onOpenVisibilityTip,
  onSubmit,
  isSubmitting,
  isUploadingAvatar,
}: CreateBotDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('cancel')} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('createDialogTitle')}</DialogTitle>
          <DialogDescription>{t('createDialogDesc')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex justify-center py-1">
            <BotAvatarPicker
              avatar={form.avatar}
              sizeClassName="size-20"
              onClick={onPickAvatar}
              isUploading={isUploadingAvatar}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bot-create-username" className="text-sm font-medium">
              {t('usernameLabel')}
            </Label>
            <Input
              id="bot-create-username"
              className="font-mono"
              placeholder="daily_digest"
              value={form.username}
              onChange={(e) => onFormChange((prev) => ({ ...prev, username: e.target.value }))}
              maxLength={20}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bot-create-nickname" className="text-sm font-medium">
              {t('nicknameLabel')}
            </Label>
            <Input
              id="bot-create-nickname"
              placeholder={t('nicknamePlaceholder')}
              value={form.nickname}
              onChange={(e) => onFormChange((prev) => ({ ...prev, nickname: e.target.value }))}
              maxLength={20}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bot-create-desc" className="text-sm font-medium">
              {t('descriptionLabel')}
            </Label>
            <Textarea
              id="bot-create-desc"
              rows={3}
              value={form.description}
              onChange={(e) => onFormChange((prev) => ({ ...prev, description: e.target.value }))}
              maxLength={300}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label>{t('visibilityHeading')}</Label>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-foreground size-7 cursor-pointer"
                    onClick={onOpenVisibilityTip}
                    aria-label={t('visibilityTipLabel')}
                  >
                    <Info className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent sideOffset={4}>{t('visibilityTipLabel')}</TooltipContent>
              </Tooltip>
            </div>
            <BotVisibilitySelector
              className="w-full"
              value={form.visibility}
              onChange={(visibility) => onFormChange((prev) => ({ ...prev, visibility }))}
            />
            <p className="text-muted-foreground text-xs">
              {t(getBotVisibilityOption(form.visibility).descKey)}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button type="button" disabled={isSubmitting} onClick={() => void onSubmit()}>
            {isSubmitting && <Loader className="size-4 animate-spin" />}
            {t('createSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
