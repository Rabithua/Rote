import { BotIcon } from '@/components/icons/BotIcon';
import UserAvatar from '@/components/others/UserAvatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from 'react-i18next';
import BotOwnerLink, { type BotOwnerInfo } from './BotOwnerLink';

interface BotExplainerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bot: {
    nickname?: string | null;
    username: string;
    avatar?: string | null;
    official?: boolean;
    owner?: BotOwnerInfo | null;
  } | null;
}

export default function BotExplainerDialog({ open, onOpenChange, bot }: BotExplainerDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.explainer' });

  if (!bot) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('close')} className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <UserAvatar avatar={bot.avatar} className="size-11 shrink-0 border" />
            <div className="min-w-0 text-left">
              <DialogTitle className="flex items-center gap-1.5 text-base">
                <span className="truncate">{bot.nickname || bot.username}</span>
                <BotIcon official={bot.official} showTooltip={false} />
              </DialogTitle>
              <DialogDescription asChild>
                <div className="text-muted-foreground flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
                  <span className="truncate">@{bot.username}</span>
                  {bot.owner?.username && (
                    <>
                      <span aria-hidden="true">·</span>
                      <BotOwnerLink
                        owner={bot.owner}
                        size="sm"
                        onNavigate={() => onOpenChange(false)}
                      />
                    </>
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="bg-muted space-y-2 rounded-md p-3.5 text-sm leading-relaxed">
          <p className="font-medium">{t('heading')}</p>
          <ul className="text-muted-foreground list-disc space-y-1.5 pl-4 text-xs leading-relaxed">
            <li>{t('pointManaged')}</li>
            <li>{t('pointExploreIsolated')}</li>
            <li>{t('pointSilentRead')}</li>
          </ul>
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
