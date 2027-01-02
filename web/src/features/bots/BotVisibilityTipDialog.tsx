import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface BotVisibilityTipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const VISIBILITY_TIP_ITEMS = [
  { titleKey: 'exploreTitle', descKey: 'exploreDesc' },
  { titleKey: 'publicTitle', descKey: 'publicDesc' },
  { titleKey: 'unlistedTitle', descKey: 'unlistedDesc' },
  { titleKey: 'ownerOnlyTitle', descKey: 'ownerOnlyDesc' },
] as const;

export default function BotVisibilityTipDialog({
  open,
  onOpenChange,
}: BotVisibilityTipDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.visibilityTip' });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('confirm')} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Info className="size-4" />
            {t('title')}
          </DialogTitle>
          <DialogDescription className="text-xs">{t('subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="divide-y rounded-lg border">
          {VISIBILITY_TIP_ITEMS.map((item) => (
            <div key={item.titleKey} className="space-y-1 p-3.5">
              <div className="text-sm font-medium">{t(item.titleKey)}</div>
              <p className="text-muted-foreground text-xs leading-relaxed">{t(item.descKey)}</p>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            {t('confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
