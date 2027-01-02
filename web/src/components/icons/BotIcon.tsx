import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Bot } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

interface BotIconProps {
  official?: boolean;
  className?: string;
  showTooltip?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function BotIcon({
  official = false,
  className,
  showTooltip = true,
  onClick,
}: BotIconProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.icon' });
  const tooltipText = official ? t('officialTooltip') : t('tooltip');

  const icon = (
    <Bot
      className={cn(
        'size-4 shrink-0',
        official ? 'text-theme' : 'text-muted-foreground',
        className
      )}
      aria-hidden="true"
    />
  );

  const element = onClick ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
      aria-label={tooltipText}
      className="inline-flex shrink-0 cursor-pointer items-center justify-center transition-opacity hover:opacity-75"
    >
      {icon}
    </button>
  ) : (
    <span className="inline-flex shrink-0 items-center justify-center" aria-label={tooltipText}>
      {icon}
    </span>
  );

  if (!showTooltip) {
    return element;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{element}</TooltipTrigger>
      <TooltipContent sideOffset={4}>{tooltipText}</TooltipContent>
    </Tooltip>
  );
}
