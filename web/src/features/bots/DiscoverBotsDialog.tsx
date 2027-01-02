import { BotIcon } from '@/components/icons/BotIcon';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import PageRequestError from '@/components/others/PageRequestError';
import UserAvatar from '@/components/others/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatTimeAgo } from '@/utils/main';
import { Loader, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import useSWR from 'swr';
import { fetchDiscoverableBots, subscribeToBot, unsubscribeFromBot } from './api';
import BotOwnerLink from './BotOwnerLink';
import type { DiscoverableBotItem, SubscribedBotItem } from './types';

interface DiscoverBotsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subscribedBots: SubscribedBotItem[];
  onSubscriptionsChanged: () => Promise<void> | void;
}

export default function DiscoverBotsDialog({
  open,
  onOpenChange,
  subscribedBots,
  onSubscriptionsChanged,
}: DiscoverBotsDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.discover' });
  const [pendingBotId, setPendingBotId] = useState<string | null>(null);

  const {
    data: publicBots,
    error,
    isLoading,
    mutate: mutateDiscover,
  } = useSWR<DiscoverableBotItem[]>(open ? '/bots/discover' : null, () => fetchDiscoverableBots());

  const subscribedIdSet = useMemo(
    () => new Set(subscribedBots.map((item) => item.botId)),
    [subscribedBots]
  );

  // Only show unsubscribed public bots in the directory list below.
  const unsubscribedPublicBots = useMemo(() => {
    if (!publicBots) return [];
    return publicBots.filter((bot) => !subscribedIdSet.has(bot.botId) && !bot.viewerHasSubscribed);
  }, [publicBots, subscribedIdSet]);

  const handleToggleSubscription = async (botId: string, currentlySubscribed: boolean) => {
    if (pendingBotId) return;
    setPendingBotId(botId);
    try {
      if (currentlySubscribed) {
        await unsubscribeFromBot(botId);
      } else {
        await subscribeToBot(botId);
      }
      await Promise.all([mutateDiscover(), onSubscriptionsChanged()]);
    } catch {
      toast.error(t('actionFailed'));
    } finally {
      setPendingBotId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={(event) => event.preventDefault()}
        closeLabel={t('close')}
        className="flex max-h-[82vh] flex-col overflow-hidden sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Subscribed Bots: compact avatar-only strip on top */}
          {subscribedBots.length > 0 && (
            <div className="space-y-2 border-b pb-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">
                  {t('subscribedHeading', { count: subscribedBots.length })}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {subscribedBots.map((bot) => {
                  const displayName = bot.nickname || bot.username;
                  const tooltipLabel =
                    bot.nickname && bot.nickname !== bot.username
                      ? `${bot.nickname} (@${bot.username})`
                      : `@${bot.username}`;
                  const isBusy = pendingBotId === bot.botId;
                  return (
                    <Tooltip key={bot.botId}>
                      <TooltipTrigger asChild>
                        <div className="group relative inline-flex shrink-0">
                          <Link
                            to={`/${bot.username}`}
                            onClick={() => onOpenChange(false)}
                            aria-label={displayName}
                            className="block rounded-full"
                          >
                            <UserAvatar
                              avatar={bot.avatar}
                              className="size-9 border transition-opacity group-hover:opacity-90"
                            />
                          </Link>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleSubscription(bot.botId, true)}
                            aria-label={t('unsubscribeBot', { name: displayName })}
                            className="bg-background text-muted-foreground hover:border-foreground/30 hover:bg-foreground hover:text-background focus-visible:ring-ring absolute -top-1 -right-1 flex size-4 cursor-pointer items-center justify-center rounded-full border shadow-xs transition-colors outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
                          >
                            <X className="size-2.5" />
                          </button>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" sideOffset={4}>
                        {tooltipLabel}
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          )}

          {/* Public Bots Directory: unsubscribed bots only */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">{t('directoryHeading')}</span>
              <span className="text-muted-foreground">
                {t('count', { count: unsubscribedPublicBots.length })}
              </span>
            </div>

            {isLoading ? (
              <LoadingPlaceholder className="py-8" size={5} />
            ) : error ? (
              <PageRequestError compact error={error} onRetry={() => void mutateDiscover()} />
            ) : unsubscribedPublicBots.length === 0 ? (
              <div className="text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm">
                {t('emptyDirectory')}
              </div>
            ) : (
              <div className="divide-y rounded-lg border">
                {unsubscribedPublicBots.map((bot) => {
                  const isBusy = pendingBotId === bot.botId;
                  return (
                    <div key={bot.botId} className="flex items-start justify-between gap-3 p-3.5">
                      <div className="flex min-w-0 items-start gap-3">
                        <Link
                          to={`/${bot.username}`}
                          onClick={() => onOpenChange(false)}
                          aria-hidden="true"
                          tabIndex={-1}
                          className="shrink-0"
                        >
                          <UserAvatar avatar={bot.avatar} className="size-9 border" />
                        </Link>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <Link
                              to={`/${bot.username}`}
                              onClick={() => onOpenChange(false)}
                              className="truncate text-sm font-semibold hover:underline"
                            >
                              {bot.nickname || bot.username}
                            </Link>
                            <BotIcon official={bot.official} />
                          </div>
                          <div className="text-muted-foreground truncate text-xs">
                            @{bot.username}
                            {bot.latestNoteAt
                              ? ` · ${t('updatedAt', { time: formatTimeAgo(bot.latestNoteAt) })}`
                              : ''}
                          </div>
                          {bot.owner?.username && (
                            <div className="pt-0.5">
                              <BotOwnerLink
                                owner={bot.owner}
                                size="sm"
                                onNavigate={() => onOpenChange(false)}
                              />
                            </div>
                          )}
                          {bot.description && (
                            <p className="text-muted-foreground line-clamp-2 pt-0.5 text-xs">
                              {bot.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleToggleSubscription(bot.botId, false)}
                        className="shrink-0 cursor-pointer"
                      >
                        {isBusy && <Loader className="size-3.5 animate-spin" />}
                        {t('subscribe')}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
