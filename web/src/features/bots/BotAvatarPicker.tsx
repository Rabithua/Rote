import UserAvatar from '@/components/others/UserAvatar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/utils/cn';
import { Camera, Loader } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface BotAvatarPickerProps {
  avatar?: string | null;
  onClick: () => void;
  sizeClassName?: string;
  isUploading?: boolean;
  disabled?: boolean;
}

export default function BotAvatarPicker({
  avatar,
  onClick,
  sizeClassName = 'size-16',
  isUploading = false,
  disabled = false,
}: BotAvatarPickerProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled || isUploading}
          aria-label={t('changeAvatar')}
          className="group relative shrink-0 cursor-pointer rounded-full disabled:cursor-not-allowed disabled:opacity-60"
        >
          <UserAvatar avatar={avatar || undefined} className={cn(sizeClassName, 'border')} />
          <span className="bg-background/95 text-foreground absolute right-0 bottom-0 flex size-6 items-center justify-center rounded-full border shadow-xs transition-transform group-hover:scale-105">
            {isUploading ? (
              <Loader className="size-3.5 animate-spin" />
            ) : (
              <Camera className="size-3.5" />
            )}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent sideOffset={4}>{t('changeAvatar')}</TooltipContent>
    </Tooltip>
  );
}
