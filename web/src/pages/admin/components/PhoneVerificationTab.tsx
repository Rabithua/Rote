import { Button } from '@/components/ui/button';
import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { put } from '@/utils/api';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useSWRConfig } from 'swr';
import AdminSettingsPanel from '../settings/AdminSettingsPanel';
import type { PhoneVerificationSettings, SystemConfig } from '../types';

interface PhoneVerificationTabProps {
  securityConfig: SystemConfig['security'] | undefined;
  setSecurityConfig: (config: SystemConfig['security'] | undefined) => void;
  isSaving: boolean;
  hasUnsavedChanges?: boolean;
  setIsSaving: (saving: boolean) => void;
  onMutate: () => void;
  onSaved?: (phoneVerification: PhoneVerificationSettings) => void;
  embedded?: boolean;
}

const DEFAULT_PHONE_VERIFICATION: PhoneVerificationSettings = {
  enabled: false,
  mode: 'cn_only',
  accessKeyId: '',
  accessKeySecret: '',
  schemeCode: '',
  endpoint: 'https://dypnsapi.aliyuncs.com',
  signName: '',
  templateCode: '100001',
  smsValidMinutes: 5,
  smsIntervalSeconds: 60,
  codeLength: 4,
};

function clampNumber(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

export default function PhoneVerificationTab({
  securityConfig,
  setSecurityConfig,
  isSaving,
  hasUnsavedChanges = true,
  setIsSaving,
  onMutate,
  onSaved,
  embedded = false,
}: PhoneVerificationTabProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin' });
  const { mutate: globalMutate } = useSWRConfig();
  const [saveError, setSaveError] = useState<string | null>(null);

  const phoneVerification: PhoneVerificationSettings = {
    ...DEFAULT_PHONE_VERIFICATION,
    ...(securityConfig?.phoneVerification || {}),
  };

  const updateField = <K extends keyof PhoneVerificationSettings>(
    field: K,
    value: PhoneVerificationSettings[K]
  ) => {
    setSecurityConfig({
      ...(securityConfig || {}),
      phoneVerification: {
        ...phoneVerification,
        [field]: value,
      },
    });
  };

  const handleSave = async () => {
    setSaveError(null);
    setIsSaving(true);
    const payload: PhoneVerificationSettings = {
      enabled: Boolean(phoneVerification.enabled),
      mode: phoneVerification.mode === 'always' ? 'always' : 'cn_only',
      accessKeyId: phoneVerification.accessKeyId?.trim() || '',
      accessKeySecret: phoneVerification.accessKeySecret?.trim() || '',
      schemeCode: phoneVerification.schemeCode?.trim() || '',
      endpoint: phoneVerification.endpoint?.trim() || 'https://dypnsapi.aliyuncs.com',
      signName: phoneVerification.signName?.trim() || '',
      templateCode: phoneVerification.templateCode?.trim() || '100001',
      smsValidMinutes: clampNumber(String(phoneVerification.smsValidMinutes ?? 5), 5, 1, 30),
      smsIntervalSeconds: clampNumber(
        String(phoneVerification.smsIntervalSeconds ?? 60),
        60,
        30,
        300
      ),
      codeLength: clampNumber(String(phoneVerification.codeLength ?? 4), 4, 4, 8),
    };

    try {
      await put('/admin/settings', {
        group: 'security',
        config: { phoneVerification: payload },
      });
      onSaved?.(payload);
      toast.success(t('saveSuccess'));
      onMutate();
      globalMutate('/admin/settings');
    } catch (error: any) {
      const errorMessage =
        error?.response?.data?.message ||
        error?.message ||
        error?.response?.data?.error ||
        'Unknown error';
      const message = t('saveFailed', {
        error: t(`security.errors.${errorMessage}`, { defaultValue: errorMessage }),
      });
      setSaveError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const fieldsContent = (
    <div className="divide-y">
      <div className="flex items-center justify-between gap-4 px-6 py-4">
        <div className="space-y-0.5">
          <Label>{t('phoneVerification.enabled')}</Label>
          <p className="text-muted-foreground text-sm">{t('phoneVerification.enabledDesc')}</p>
        </div>
        <Switch
          checked={phoneVerification.enabled}
          onCheckedChange={(checked) => updateField('enabled', checked)}
        />
      </div>

      <div className="space-y-4 px-6 py-5">
        <div className="space-y-2">
          <Label>{t('phoneVerification.mode')}</Label>
          <Select
            value={phoneVerification.mode ?? 'cn_only'}
            onValueChange={(value) => updateField('mode', value as 'cn_only' | 'always')}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cn_only">{t('phoneVerification.modeCnOnly')}</SelectItem>
              <SelectItem value="always">{t('phoneVerification.modeAlways')}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-muted-foreground text-xs">{t('phoneVerification.modeDesc')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>{t('phoneVerification.accessKeyId')}</Label>
            <Input
              value={phoneVerification.accessKeyId ?? ''}
              onChange={(e) => updateField('accessKeyId', e.target.value)}
              placeholder="LTAI..."
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label>{t('phoneVerification.accessKeySecret')}</Label>
            <Input
              type="password"
              value={phoneVerification.accessKeySecret ?? ''}
              onChange={(e) => updateField('accessKeySecret', e.target.value)}
              placeholder={t('phoneVerification.secretPlaceholder')}
              autoComplete="new-password"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>{t('phoneVerification.schemeCode')}</Label>
            <Input
              value={phoneVerification.schemeCode ?? ''}
              onChange={(e) => updateField('schemeCode', e.target.value)}
              placeholder="FC220000013680347"
            />
          </div>

          <div className="space-y-2">
            <Label>{t('phoneVerification.endpoint')}</Label>
            <Input
              value={phoneVerification.endpoint ?? ''}
              onChange={(e) => updateField('endpoint', e.target.value)}
              placeholder="https://dypnsapi.aliyuncs.com"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>{t('phoneVerification.signName')}</Label>
            <Input
              value={phoneVerification.signName ?? ''}
              onChange={(e) => updateField('signName', e.target.value)}
              placeholder={t('phoneVerification.signNamePlaceholder')}
            />
          </div>

          <div className="space-y-2">
            <Label>{t('phoneVerification.templateCode')}</Label>
            <Input
              value={phoneVerification.templateCode ?? ''}
              onChange={(e) => updateField('templateCode', e.target.value)}
              placeholder="100001"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label>{t('phoneVerification.smsValidMinutes')}</Label>
            <Input
              type="number"
              min={1}
              max={30}
              value={phoneVerification.smsValidMinutes ?? 5}
              onChange={(e) =>
                updateField('smsValidMinutes', clampNumber(e.target.value, 5, 1, 30))
              }
            />
          </div>

          <div className="space-y-2">
            <Label>{t('phoneVerification.smsIntervalSeconds')}</Label>
            <Input
              type="number"
              min={30}
              max={300}
              value={phoneVerification.smsIntervalSeconds ?? 60}
              onChange={(e) =>
                updateField('smsIntervalSeconds', clampNumber(e.target.value, 60, 30, 300))
              }
            />
          </div>

          <div className="space-y-2">
            <Label>{t('phoneVerification.codeLength')}</Label>
            <Input
              type="number"
              min={4}
              max={8}
              value={phoneVerification.codeLength ?? 4}
              onChange={(e) => updateField('codeLength', clampNumber(e.target.value, 4, 4, 8))}
            />
          </div>
        </div>

        <p className="text-muted-foreground text-xs">{t('phoneVerification.envFallbackHint')}</p>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div className="divide-y">
        {fieldsContent}
        <div className="space-y-3 px-6 py-5">
          {saveError && (
            <p role="alert" className="text-destructive text-sm">
              {saveError}
            </p>
          )}
          <Button
            onClick={handleSave}
            disabled={isSaving || !hasUnsavedChanges}
            className="w-full sm:w-auto"
          >
            {isSaving ? t('saving') : t('save')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <AdminSettingsPanel
      isDirty={hasUnsavedChanges}
      saveError={saveError}
      header={
        <CardHeader className="pb-0">
          <CardTitle>{t('phoneVerification.title')}</CardTitle>
          <CardDescription>{t('phoneVerification.description')}</CardDescription>
        </CardHeader>
      }
      actions={
        <Button onClick={handleSave} disabled={isSaving || !hasUnsavedChanges} className="w-full">
          {isSaving ? t('saving') : t('save')}
        </Button>
      }
    >
      {fieldsContent}
    </AdminSettingsPanel>
  );
}
