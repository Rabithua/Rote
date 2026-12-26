import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ChevronDown, Cloud } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ModerationFailurePolicy, TencentBlockSuggestion } from '../../types';
import { clampInt, type NormalizedTencentSnapshot } from './types';

interface ModerationTencentSectionProps {
  disabled: boolean;
  envConfigured: boolean;
  value: NormalizedTencentSnapshot;
  onChange: <K extends keyof NormalizedTencentSnapshot>(
    field: K,
    nextValue: NormalizedTencentSnapshot[K]
  ) => void;
}

export default function ModerationTencentSection({
  disabled,
  envConfigured,
  value,
  onChange,
}: ModerationTencentSectionProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.moderation' });
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="bg-muted/20 space-y-4 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <Cloud className="size-4" />
            {t('tencent.title')}
            {envConfigured && (
              <Badge variant="secondary" className="text-[11px] font-normal">
                {t('envReadyBadge')}
              </Badge>
            )}
          </Label>
          <p className="text-muted-foreground text-xs">{t('tencent.description')}</p>
        </div>
        <Switch
          checked={value.enabled}
          onCheckedChange={(checked) => onChange('enabled', checked)}
          disabled={disabled}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="tencent-mod-secret-id">{t('tencent.secretId')}</Label>
          <Input
            id="tencent-mod-secret-id"
            value={value.secretId}
            onChange={(e) => onChange('secretId', e.target.value)}
            placeholder="AKID..."
            autoComplete="off"
            disabled={disabled}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="tencent-mod-secret-key">{t('tencent.secretKey')}</Label>
          <Input
            id="tencent-mod-secret-key"
            type="password"
            value={value.secretKey}
            onChange={(e) => onChange('secretKey', e.target.value)}
            placeholder={t('tencent.secretPlaceholder')}
            autoComplete="new-password"
            disabled={disabled}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="tencent-mod-region">{t('tencent.region')}</Label>
          <Input
            id="tencent-mod-region"
            value={value.region}
            onChange={(e) => onChange('region', e.target.value)}
            placeholder="ap-shanghai"
            disabled={disabled}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="tencent-mod-timeout">{t('tencent.timeoutMs')}</Label>
          <Input
            id="tencent-mod-timeout"
            type="number"
            min={1000}
            max={30000}
            step={500}
            value={value.timeoutMs}
            onChange={(e) => onChange('timeoutMs', clampInt(e.target.value, 3000, 1000, 30_000))}
            disabled={disabled}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label>{t('tencent.blockSuggestion')}</Label>
          <Select
            value={value.blockSuggestion}
            onValueChange={(next) => onChange('blockSuggestion', next as TencentBlockSuggestion)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Block">{t('tencent.suggestionBlock')}</SelectItem>
              <SelectItem value="Review">{t('tencent.suggestionReview')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label>{t('tencent.failurePolicy')}</Label>
          <Select
            value={value.failurePolicy}
            onValueChange={(next) => onChange('failurePolicy', next as ModerationFailurePolicy)}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fail_open">{t('tencent.failureFailOpen')}</SelectItem>
              <SelectItem value="fail_closed">{t('tencent.failureFailClosed')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-xs font-medium transition-colors"
        >
          <ChevronDown
            className={`size-3.5 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
          />
          {t('tencent.advancedToggle')}
        </button>

        {showAdvanced && (
          <div className="bg-background grid grid-cols-1 gap-3 rounded-md border p-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">{t('tencent.textBizType')}</Label>
              <Input
                value={value.textBizType}
                onChange={(e) => onChange('textBizType', e.target.value)}
                placeholder={t('tencent.bizTypePlaceholder')}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('tencent.imageBizType')}</Label>
              <Input
                value={value.imageBizType}
                onChange={(e) => onChange('imageBizType', e.target.value)}
                placeholder={t('tencent.bizTypePlaceholder')}
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('tencent.tmsEndpoint')}</Label>
              <Input
                value={value.tmsEndpoint}
                onChange={(e) => onChange('tmsEndpoint', e.target.value)}
                placeholder="https://tms.tencentcloudapi.com"
                disabled={disabled}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t('tencent.imsEndpoint')}</Label>
              <Input
                value={value.imsEndpoint}
                onChange={(e) => onChange('imsEndpoint', e.target.value)}
                placeholder="https://ims.tencentcloudapi.com"
                disabled={disabled}
              />
            </div>
          </div>
        )}
      </div>

      <p className="text-muted-foreground text-xs">{t('tencent.envFallbackHint')}</p>
    </div>
  );
}
