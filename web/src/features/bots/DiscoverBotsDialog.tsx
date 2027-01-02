import { BotIcon } from '@/components/icons/BotIcon';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import UserAvatar from '@/components/others/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatTimeAgo } from '@/utils/main';
import { X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import useSWR from 'swr';
import { fetchDiscoverableBots, subscribeToBot, unsubscribeFromBot } from './api';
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
    isLoading,
    mutate: mutateDiscover,
  } = useSWR<DiscoverableBotItem[]>(open ? '/bots/discover' : null, () => fetchDiscoverableBots());

  const subscribedIdSet = useMemo(
    () => new Set(subscribedBots.map((item) => item.botId)),
    [subscribedBots]
  );

  // Prioritize unsubscribed bots first, preserving server ordering within each group.
  const sortedPublicBots = useMemo(() => {
    if (!publicBots) return [];
    const unsubscribed: DiscoverableBotItem[] = [];
    const subscribed: DiscoverableBotItem[] = [];
    for (const bot of publicBots) {
      if (subscribedIdSet.has(bot.botId) || bot.viewerHasSubscribed) {
        subscribed.push(bot);
      } else {
        unsubscribed.push(bot);
      }
    }
    return [...unsubscribed, ...subscribed];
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
        className="flex max-h-[82vh] flex-col overflow-hidden sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Subscribed Bots row on top */}
          {subscribedBots.length > 0 && (
            <div className="space-y-2 border-b pb-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">
                  {t('subscribedHeading', { count: subscribedBots.length })}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {subscribedBots.map((bot) => (
                  <span
                    key={bot.botId}
                    className="bg-muted/40 inline-flex items-center gap-1.5 rounded-full border py-1 pr-2 pl-1.5 text-xs"
                  >
                    <UserAvatar avatar={bot.avatar} className="size-5 border" />
                    <Link
                      to={`/${bot.username}`}
                      onClick={() => onOpenChange(false)}
                      className="max-w-28 truncate hover:underline"
                    >
                      {bot.nickname || bot.username}
                    </Link>
                    <button
                      type="button"
                      disabled={pendingBotId === bot.botId}
                      onClick={() => void handleToggleSubscription(bot.botId, true)}
                      aria-label={t('unsubscribeBot', { name: bot.nickname || bot.username })}
                      className="text-muted-foreground hover:text-destructive cursor-pointer rounded-full transition-colors outline-none focus-visible:ring-1"
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Public Bots Directory (unsubscribed first) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">{t('directoryHeading')}</span>
              <span className="text-muted-foreground">
                {t('count', { count: sortedPublicBots.length })}
              </span>
            </div>

            {isLoading ? (
              <LoadingPlaceholder className="py-8" size={5} />
            ) : sortedPublicBots.length === 0 ? (
              <div className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-xs">
                {t('emptyDirectory')}
              </div>
            ) : (
              <div className="space-y-2">
                {sortedPublicBots.map((bot) => {
                  const isSubscribed = subscribedIdSet.has(bot.botId) || bot.viewerHasSubscribed;
                  const isBusy = pendingBotId === bot.botId;
                  return (
                    <div
                      key={bot.botId}
                      className="bg-muted/20 flex items-start justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Link
                          to={`/${bot.username}`}
                          onClick={() => onOpenChange(false)}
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
                            <BotIcon official={bot.official} showTooltip={false} />
                          </div>
                          <div className="text-muted-foreground truncate text-xs">
                            @{bot.username}
                            {bot.latestNoteAt
                              ? ` · ${t('updatedAt', { time: formatTimeAgo(bot.latestNoteAt) })}`
                              : ''}
                          </div>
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
                        variant={isSubscribed ? 'secondary' : 'default'}
                        disabled={isBusy}
                        onClick={() => void handleToggleSubscription(bot.botId, isSubscribed)}
                        className="shrink-0"
                      >
                        {isSubscribed ? t('subscribed') : t('subscribe')}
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
