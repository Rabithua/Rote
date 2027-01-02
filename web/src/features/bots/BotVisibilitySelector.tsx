import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/utils/cn';
import { useTranslation } from 'react-i18next';
import type { BotVisibility } from './types';

interface BotVisibilitySelectorProps {
  value: BotVisibility;
  onChange: (value: BotVisibility) => void;
  disabled?: boolean;
  className?: string;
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

export function getBotVisibilityOption(visibility: BotVisibility) {
  return (
    BOT_VISIBILITY_OPTIONS.find((option) => option.key === visibility) ?? BOT_VISIBILITY_OPTIONS[0]
  );
}

export default function BotVisibilitySelector({
  value,
  onChange,
  disabled = false,
  className,
}: BotVisibilitySelectorProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.console' });

  return (
    <Select
      value={value}
      onValueChange={(nextValue) => onChange(nextValue as BotVisibility)}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={t('visibilityHeading')}
        className={cn('min-w-30 shrink-0', className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {BOT_VISIBILITY_OPTIONS.map((option) => (
          <SelectItem key={option.key} value={option.key}>
            {t(option.titleKey)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
