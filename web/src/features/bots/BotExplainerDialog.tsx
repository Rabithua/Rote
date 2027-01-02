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

interface BotExplainerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bot: {
    nickname?: string | null;
    username: string;
    avatar?: string | null;
    official?: boolean;
    ownerUsername?: string | null;
  } | null;
}

export default function BotExplainerDialog({ open, onOpenChange, bot }: BotExplainerDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.explainer' });

  if (!bot) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <UserAvatar avatar={bot.avatar} className="size-11 shrink-0 border" />
            <div className="min-w-0 text-left">
              <DialogTitle className="flex items-center gap-1.5 text-base">
                <span className="truncate">{bot.nickname || bot.username}</span>
                <BotIcon official={bot.official} showTooltip={false} />
              </DialogTitle>
              <DialogDescription className="truncate text-xs">
                @{bot.username}
                {bot.ownerUsername
                  ? ` · ${t('maintainedBy', { owner: `@${bot.ownerUsername}` })}`
                  : ''}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="bg-muted/40 space-y-2 rounded-xl border p-3.5 text-sm leading-relaxed">
          <p className="font-medium">{t('heading')}</p>
          <p className="text-muted-foreground text-xs">{t('pointManaged')}</p>
          <p className="text-muted-foreground text-xs">{t('pointExploreIsolated')}</p>
          <p className="text-muted-foreground text-xs">{t('pointSilentRead')}</p>
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
