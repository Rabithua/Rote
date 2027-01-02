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

const BOT_SEAL_PATH =
  'M38.004 5.48639C42.9268 -1.8288 53.6914 -1.82879 58.6142 5.48639C61.4025 9.6297 66.4011 11.7002 71.3025 10.742C79.9561 9.05037 87.5678 16.6621 85.8762 25.3157C84.918 30.2171 86.9885 35.2157 91.1318 38.004C98.447 42.9268 98.447 53.6914 91.1318 58.6142C86.9885 61.4025 84.918 66.4011 85.8762 71.3025C87.5678 79.9561 79.9561 87.5678 71.3025 85.8762C66.4011 84.918 61.4025 86.9885 58.6142 91.1318C53.6914 98.447 42.9268 98.447 38.004 91.1318C35.2157 86.9885 30.2171 84.918 25.3157 85.8762C16.6621 87.5678 9.05037 79.9561 10.742 71.3025C11.7002 66.4011 9.6297 61.4025 5.48639 58.6142C-1.82879 53.6914 -1.8288 42.9268 5.48639 38.004C9.6297 35.2157 11.7002 30.2171 10.742 25.3157C9.05037 16.6621 16.6621 9.05037 25.3157 10.742C30.2171 11.7002 35.2157 9.6297 38.004 5.48639ZM57.4401 28.7138C51.8955 28.7138 47.4008 34.8223 47.4008 42.3575C47.4008 49.8927 51.8955 56.0012 57.4401 56.0012C62.9847 56.0012 67.4794 49.8927 67.4794 42.3575C67.4794 34.8223 62.9847 28.7138 57.4401 28.7138ZM29.4511 28.7138C23.9065 28.7138 19.4117 34.8223 19.4117 42.3575C19.4117 49.8927 23.9065 56.0012 29.4511 56.0012C34.9957 56.0012 39.4905 49.8927 39.4905 42.3575C39.4905 34.8223 34.9957 28.7138 29.4511 28.7138Z';

export function BotIcon({
  official = false,
  className,
  showTooltip = true,
  onClick,
}: BotIconProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.icon' });
  const tooltipText = official ? t('officialTooltip') : t('tooltip');

  const icon = (
    <svg
      width="97"
      height="97"
      viewBox="0 0 97 97"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('size-4 shrink-0 text-[#0084FF]', className)}
      aria-hidden="true"
    >
      <path d={BOT_SEAL_PATH} fill="currentColor" fillRule="evenodd" clipRule="evenodd" />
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
      {icon}
    </button>
  ) : (
    <span
      role="img"
      className="inline-flex shrink-0 items-center justify-center"
      aria-label={tooltipText}
    >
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
