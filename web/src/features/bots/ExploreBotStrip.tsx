import UserAvatar from '@/components/others/UserAvatar';
import { Button } from '@/components/ui/button';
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
    <div className="flex min-w-0 flex-1 items-center gap-2">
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
                      aria-label={hasAnyUnread ? t('unreadDigest') : t('allBotsFeed')}
                      aria-pressed={isDigestActive}
                      className="group relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
                    >
                      <span
                        className={cn(
                          'bg-foreground text-background flex size-7 items-center justify-center rounded-full transition-opacity duration-200',
                          isDigestActive ? 'opacity-100' : 'opacity-45 group-hover:opacity-85'
                        )}
                      >
                        <Rss className="size-3.5" />
                      </span>
                      {hasAnyUnread && (
                        <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={4}>
                    {hasAnyUnread ? t('unreadDigest') : t('allBotsFeed')}
                  </TooltipContent>
                </Tooltip>
              )}

              {orderedBots.map((bot) => {
                const isSelected = activeSource.kind === 'bot' && activeSource.botId === bot.botId;
                const isMenuOpen = menuBotId === bot.botId;
                const displayName = bot.nickname || bot.username;
                const tooltipLabel =
                  bot.nickname && bot.nickname !== bot.username
                    ? `${bot.nickname} (@${bot.username})`
                    : `@${bot.username}`;
                return (
                  <DropdownMenu
                    key={bot.botId}
                    open={isMenuOpen}
                    onOpenChange={(open) => {
                      if (!open && isMenuOpen) setMenuBotId(null);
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
                            onKeyDown={(event) => {
                              if (
                                event.key === 'ContextMenu' ||
                                (event.key === 'F10' && event.shiftKey)
                              ) {
                                event.preventDefault();
                                event.stopPropagation();
                                setMenuBotId(bot.botId);
                              }
                            }}
                            aria-label={displayName}
                            aria-pressed={isSelected}
                            className="group relative flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
                          >
                            <UserAvatar
                              avatar={bot.avatar}
                              className={cn(
                                'size-7 transition-opacity duration-200',
                                isSelected ? 'opacity-100' : 'opacity-45 group-hover:opacity-85'
                              )}
                            />
                            {bot.hasUnread && (
                              <span className="bg-destructive ring-background absolute top-0 right-0 size-2 rounded-full ring-[1.5px]" />
                            )}
                          </button>
                        </TooltipTrigger>
                        {!isMenuOpen && (
                          <TooltipContent side="bottom" sideOffset={4}>
                            {tooltipLabel}
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </div>
                    <DropdownMenuContent align="start" onClick={(event) => event.stopPropagation()}>
                      <DropdownMenuItem onClick={() => navigate(`/${bot.username}`)}>
                        <ExternalLink className="size-4" />
                        {t('viewProfile')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onUnsubscribeBot(bot.botId)}
                      >
                        <Trash2 className="size-4" />
                        {t('unsubscribe')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              })}
            </div>
            <div className="to-background pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-r from-transparent" />
          </div>
        )}

        {/* Circular '+' right behind the avatars */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={(event) => {
                event.stopPropagation();
                onOpenDiscover();
              }}
              aria-label={t('discoverBots')}
              className="border-border text-muted-foreground hover:text-foreground size-7 shrink-0 cursor-pointer rounded-full border shadow-none"
            >
              <Plus className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {t('discoverBots')}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
