import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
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

  const svg = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        'size-4 shrink-0',
        official ? 'text-theme' : 'text-muted-foreground',
        className
      )}
      aria-hidden="true"
    >
      <path d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="3" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <path d="M15 13v2" />
      <path d="M9 13v2" />
    </svg>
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
      {svg}
    </button>
  ) : (
    <span className="inline-flex shrink-0 items-center justify-center" aria-label={tooltipText}>
      {svg}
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
