import UserAvatar from '@/components/others/UserAvatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { ExternalLink, Globe2, Plus, Rss, Trash2 } from 'lucide-react';
import { useState } from 'react';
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
  const [menuBotId, setMenuBotId] = useState<string | null>(null);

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
      className="flex min-w-0 flex-1 items-center gap-2"
      onClick={(event) => event.stopPropagation()}
    >
      {/* Keep Rote Web's original flat NavBar title */}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onSelectExplore();
        }}
        className={cn(
          'hover:text-theme flex shrink-0 cursor-pointer items-center gap-2 py-3 pr-1 pl-3 text-lg font-semibold duration-300',
          isExploreActive ? 'text-foreground' : 'text-muted-foreground'
        )}
      >
        <Globe2 className="size-5 shrink-0" />
        <span className="truncate">{exploreTitle}</span>
      </button>

      {/* Circular Bot avatars strip + trailing '+' immediately following the avatars */}
      <div className="flex min-w-0 flex-1 items-center gap-2 py-2 pr-2">
        {hasScrollRail && (
          <div className="relative flex max-w-full min-w-0 items-center overflow-hidden">
            <div className="noScrollBar flex items-center gap-2 overflow-x-auto px-1 py-0.5 pr-4">
              {showUnreadDigest && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectUnreadDigest();
                      }}
                      aria-label={t('unreadDigest')}
                      className={cn(
                        'relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-all',
                        isDigestActive
                          ? 'border-theme bg-theme text-primary-foreground opacity-100'
                          : 'border-border bg-secondary text-foreground opacity-75 hover:opacity-100'
                      )}
                    >
                      <Rss className="size-3.5" />
                      {hasAnyUnread && (
                        <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    {t('unreadDigest')}
                  </TooltipContent>
                </Tooltip>
              )}

              {orderedBots.map((bot) => {
                const isSelected = activeSource.kind === 'bot' && activeSource.botId === bot.botId;
                const displayName = bot.nickname || bot.username;
                return (
                  <DropdownMenu
                    key={bot.botId}
                    open={menuBotId === bot.botId}
                    onOpenChange={(open) => {
                      if (!open && menuBotId === bot.botId) setMenuBotId(null);
                    }}
                  >
                    <div className="relative inline-flex shrink-0">
                      <DropdownMenuTrigger asChild>
                        <span aria-hidden className="pointer-events-none absolute inset-0" />
                      </DropdownMenuTrigger>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setMenuBotId(null);
                              onSelectBot(bot);
                            }}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setMenuBotId(bot.botId);
                            }}
                            aria-label={displayName}
                            className={cn(
                              'relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all',
                              isSelected
                                ? 'ring-theme ring-offset-background opacity-100 ring-2 ring-offset-1'
                                : 'opacity-70 hover:opacity-100'
                            )}
                          >
                            <UserAvatar
                              avatar={bot.avatar}
                              className="size-7 rounded-full border"
                            />
                            {bot.hasUnread && (
                              <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                            )}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="text-xs">
                          {displayName} (@{bot.username})
                        </TooltipContent>
                      </Tooltip>
                    </div>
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
            <div className="from-background/0 to-background pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-r" />
          </div>
        )}

        {/* Circular '+' right behind the avatars */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenDiscover();
              }}
              aria-label={t('discoverBots')}
              className="border-border bg-secondary/70 text-muted-foreground hover:bg-secondary hover:text-foreground flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors"
            >
              <Plus className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="text-xs">
            {t('discoverBots')}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
