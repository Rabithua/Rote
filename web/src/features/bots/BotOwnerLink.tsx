import UserAvatar from '@/components/others/UserAvatar';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export interface BotOwnerInfo {
  username: string;
  nickname?: string | null;
  avatar?: string | null;
}

interface BotOwnerLinkProps {
  owner: BotOwnerInfo;
  size?: 'sm' | 'md';
  onNavigate?: () => void;
  className?: string;
}

const OWNER_SLOT_TOKEN = '__BOT_OWNER__';

export default function BotOwnerLink({
  owner,
  size = 'md',
  onNavigate,
  className,
}: BotOwnerLinkProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.explainer' });
  const [prefix, suffix] = t('maintainedBy', { owner: OWNER_SLOT_TOKEN }).split(OWNER_SLOT_TOKEN);
  const displayName = owner.nickname?.trim() || `@${owner.username}`;

  return (
    <span
      className={cn(
        'text-muted-foreground inline-flex max-w-full flex-wrap items-center gap-1.5 align-middle',
        size === 'sm' ? 'text-xs' : 'text-sm',
        className
      )}
    >
      {prefix?.trim() ? <span>{prefix.trim()}</span> : null}
      <Link
        to={`/${owner.username}`}
        onClick={(event) => {
          event.stopPropagation();
          onNavigate?.();
        }}
        className="text-foreground inline-flex max-w-full min-w-0 items-center gap-1.5 font-medium transition-opacity hover:underline hover:opacity-80"
      >
        <UserAvatar
          avatar={owner.avatar}
          className={cn('shrink-0 border', size === 'sm' ? 'size-4' : 'size-5')}
        />
        <span className="truncate">{displayName}</span>
      </Link>
      {suffix?.trim() ? <span>{suffix.trim()}</span> : null}
    </span>
  );
}
