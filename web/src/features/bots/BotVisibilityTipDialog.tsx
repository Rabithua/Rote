import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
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

export default function BotVisibilityTipDialog({
  open,
  onOpenChange,
}: BotVisibilityTipDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'bots.visibilityTip' });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Info className="size-4" />
            {t('title')}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-2.5 text-xs leading-relaxed">
          <div className="bg-muted/40 rounded-xl border p-3">
            <div className="mb-1 font-semibold">{t('exploreTitle')}</div>
            <p className="text-muted-foreground">{t('exploreDesc')}</p>
          </div>
          <div className="bg-muted/40 rounded-xl border p-3">
            <div className="mb-1 font-semibold">{t('publicTitle')}</div>
            <p className="text-muted-foreground">{t('publicDesc')}</p>
          </div>
          <div className="bg-muted/40 rounded-xl border p-3">
            <div className="mb-1 font-semibold">{t('unlistedTitle')}</div>
            <p className="text-muted-foreground">{t('unlistedDesc')}</p>
          </div>
          <div className="bg-muted/40 rounded-xl border p-3">
            <div className="mb-1 font-semibold">{t('ownerOnlyTitle')}</div>
            <p className="text-muted-foreground">{t('ownerOnlyDesc')}</p>
          </div>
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
