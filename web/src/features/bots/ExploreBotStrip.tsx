import UserAvatar from '@/components/others/UserAvatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { ExternalLink, Globe2, Plus, Rss, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { ExploreFeedSource, SubscribedBotItem } from './types';

interface ExploreBotStripProps {
  exploreTitle: string;
  isAuthenticated: boolean;
  activeSource: ExploreFeedSource;
  orderedBots: SubscribedBotItem[];
  showUnreadDigest: boolean;
  hasAnyUnread: boolean;
  onSelectExplore: () => void;
  onSelectUnreadDigest: () => void;
  onSelectBot: (bot: SubscribedBotItem) => void;
  onOpenDiscover: () => void;
  onUnsubscribeBot: (botId: string) => void;
}

export default function ExploreBotStrip({
  exploreTitle,
  isAuthenticated,
  activeSource,
  orderedBots,
  showUnreadDigest,
  hasAnyUnread,
  onSelectExplore,
  onSelectUnreadDigest,
  onSelectBot,
  onOpenDiscover,
  onUnsubscribeBot,
}: ExploreBotStripProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.exploreStrip' });
  const navigate = useNavigate();

  const isExploreActive = activeSource.kind === 'explore';
  const isDigestActive = activeSource.kind === 'unread_digest';
  const hasScrollRail = orderedBots.length > 0 || showUnreadDigest;

  if (!isAuthenticated) {
    return (
      <div className="flex min-w-0 items-center gap-2 p-3">
        <Globe2 className="size-5 shrink-0" />
        <div className="min-w-0 truncate">{exploreTitle}</div>
      </div>
    );
  }

  return (
    <div
      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2"
      onClick={(event) => event.stopPropagation()}
    >
      {/* Standalone Explore pill (separated from Bot avatars) */}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onSelectExplore();
        }}
        className={cn(
          'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition-all',
          isExploreActive
            ? 'border-primary/60 bg-muted/60 text-foreground'
            : 'border-border/80 bg-background text-muted-foreground hover:text-foreground opacity-80 hover:opacity-100'
        )}
      >
        <Globe2 className="size-4 shrink-0" />
        <span>{exploreTitle}</span>
      </button>

      {/* Separate scrollable Bot avatar capsule */}
      {hasScrollRail && (
        <div className="bg-background/90 relative flex max-w-full min-w-0 flex-1 items-center overflow-hidden rounded-full border">
          <div className="noScrollBar flex items-center gap-2 overflow-x-auto py-1 pr-6 pl-2">
            {showUnreadDigest && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectUnreadDigest();
                }}
                aria-label={t('unreadDigest')}
                title={t('unreadDigest')}
                className={cn(
                  'relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all',
                  isDigestActive
                    ? 'border-primary bg-primary text-primary-foreground ring-background ring-offset-primary ring-2 ring-offset-1'
                    : 'border-border bg-secondary text-foreground opacity-80 hover:opacity-100'
                )}
              >
                <Rss className="size-3.5" />
                {hasAnyUnread && (
                  <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                )}
              </button>
            )}

            {orderedBots.map((bot) => {
              const isSelected = activeSource.kind === 'bot' && activeSource.botId === bot.botId;
              const displayName = bot.nickname || bot.username;
              return (
                <DropdownMenu key={bot.botId}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectBot(bot);
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                      }}
                      aria-label={displayName}
                      title={`${displayName} (@${bot.username})`}
                      className={cn(
                        'relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all',
                        isSelected
                          ? 'ring-primary ring-offset-background opacity-100 ring-2 ring-offset-1'
                          : 'opacity-72 hover:opacity-100'
                      )}
                    >
                      <UserAvatar avatar={bot.avatar} className="size-7 border" />
                      {bot.hasUnread && (
                        <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" onClick={(event) => event.stopPropagation()}>
                    <DropdownMenuItem onClick={() => navigate(`/${bot.username}`)}>
                      <ExternalLink className="mr-2 size-4" />
                      {t('viewProfile')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => onUnsubscribeBot(bot.botId)}
                    >
                      <Trash2 className="mr-2 size-4" />
                      {t('unsubscribe')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            })}
          </div>
          <div className="from-background/0 to-background pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-r" />
        </div>
      )}

      {/* Separate circular discover '+' button fixed on the right */}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpenDiscover();
        }}
        aria-label={t('discoverBots')}
        title={t('discoverBots')}
        className="border-border bg-background text-muted-foreground hover:text-foreground flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}
