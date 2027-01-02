import { cn } from '@/utils/cn';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BotVisibility } from './types';

interface BotVisibilitySelectorProps {
  value: BotVisibility;
  onChange: (value: BotVisibility) => void;
  disabled?: boolean;
  compact?: boolean;
}

export const BOT_VISIBILITY_OPTIONS: Array<{
  key: BotVisibility;
  titleKey: 'visibility.public' | 'visibility.unlisted' | 'visibility.ownerOnly';
  descKey: 'visibility.publicDesc' | 'visibility.unlistedDesc' | 'visibility.ownerOnlyDesc';
}> = [
  { key: 'public', titleKey: 'visibility.public', descKey: 'visibility.publicDesc' },
  { key: 'unlisted', titleKey: 'visibility.unlisted', descKey: 'visibility.unlistedDesc' },
  { key: 'owner_only', titleKey: 'visibility.ownerOnly', descKey: 'visibility.ownerOnlyDesc' },
];

export default function BotVisibilitySelector({
  value,
  onChange,
  disabled = false,
  compact = false,
}: BotVisibilitySelectorProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });

  return (
    <div
      role="radiogroup"
      aria-label={t('visibilityHeading')}
      className="divide-y overflow-hidden rounded-lg border"
    >
      {BOT_VISIBILITY_OPTIONS.map((option) => {
        const active = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(option.key)}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between gap-3 text-left transition-colors disabled:pointer-events-none disabled:opacity-60',
              compact ? 'px-3 py-2.5' : 'p-3.5',
              active ? 'bg-muted/50' : 'hover:bg-muted/20'
            )}
          >
            <div className="min-w-0 space-y-0.5">
              <div className={cn('font-medium', compact ? 'text-xs' : 'text-sm')}>
                {t(option.titleKey)}
              </div>
              <div className="text-muted-foreground text-xs">{t(option.descKey)}</div>
            </div>
            {active && <Check className="text-theme size-4 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}
