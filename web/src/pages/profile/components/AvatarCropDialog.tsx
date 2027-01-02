import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Area } from 'react-easy-crop';
import Cropper from 'react-easy-crop';
import { useTranslation } from 'react-i18next';

interface AvatarCropDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  imageFile: File | null;
  onSave: (croppedAreaPixels: Area) => Promise<void>;
  isUploading: boolean;
}

export default function AvatarCropDialog({
  isOpen,
  onOpenChange,
  imageFile,
  onSave,
  isUploading,
}: AvatarCropDialogProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.profile' });
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  const previewUrl = useMemo(
    () => (imageFile ? URL.createObjectURL(imageFile) : undefined),
    [imageFile]
  );

  useEffect(
    () => () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl]
  );

  const onCropComplete = useCallback((_: Area, croppedAreaPixelsData: Area) => {
    setCroppedAreaPixels(croppedAreaPixelsData);
  }, []);

  const handleSave = async () => {
    if (!croppedAreaPixels) {
      return;
    }
    await onSave(croppedAreaPixels);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('cropAvatar')}</DialogTitle>
        </DialogHeader>
        <div className="relative h-[300px] w-full">
          {previewUrl && (
            <Cropper
              image={previewUrl}
              crop={crop}
              zoom={zoom}
              aspect={1}
              onCropChange={setCrop}
              onCropComplete={onCropComplete}
              onZoomChange={setZoom}
            />
          )}
        </div>
        <Button className="mt-4 w-full" onClick={handleSave} disabled={isUploading}>
          {isUploading && <Loader className="mr-2 size-4 animate-spin" />}
          {isUploading ? t('uploading') : t('done')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
