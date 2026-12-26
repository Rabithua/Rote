import { Badge } from '@/components/ui/badge';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ShieldCheck, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import AdminSettingsPanel from '../settings/AdminSettingsPanel';
import type { PhoneVerificationSettings, SystemConfig } from '../types';
import ModerationTab from './ModerationTab';
import PhoneVerificationTab from './PhoneVerificationTab';

interface ComplianceConfigTabProps {
  securityConfig: SystemConfig['security'] | undefined;
  setSecurityConfig: (config: SystemConfig['security'] | undefined) => void;
  isSaving: boolean;
  setIsSaving: (saving: boolean) => void;
  onMutate: () => void;
  onPhoneSaved?: (phoneVerification: PhoneVerificationSettings) => void;
  hasUnsavedPhoneChanges: boolean;
  moderationDirty: boolean;
  moderationDiscardKey: number;
  onModerationDirtyChange: (dirty: boolean) => void;
}

type ComplianceSubTab = 'moderation' | 'phone';

export default function ComplianceConfigTab({
  securityConfig,
  setSecurityConfig,
  isSaving,
  setIsSaving,
  onMutate,
  onPhoneSaved,
  hasUnsavedPhoneChanges,
  moderationDirty,
  moderationDiscardKey,
  onModerationDirtyChange,
}: ComplianceConfigTabProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin' });
  const [activeSubTab, setActiveSubTab] = useState<ComplianceSubTab>('moderation');

  const moderationEnabled = securityConfig?.contentModeration?.enabled === true;
  const phoneEnabled = securityConfig?.phoneVerification?.enabled === true;
  const phoneMode = securityConfig?.phoneVerification?.mode === 'always' ? 'always' : 'cn_only';

  const phoneStatusLabel = phoneEnabled
    ? phoneMode === 'always'
      ? t('compliance.phoneEnabledAlways')
      : t('compliance.phoneEnabledCnOnly')
    : t('compliance.statusDisabled');

  return (
    <AdminSettingsPanel
      header={
        <CardHeader className="pb-0">
          <CardTitle>{t('compliance.title')}</CardTitle>
          <CardDescription>{t('compliance.description')}</CardDescription>
        </CardHeader>
      }
    >
      <CardContent className="space-y-5">
        <Tabs
          value={activeSubTab}
          onValueChange={(value) => setActiveSubTab(value as ComplianceSubTab)}
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 p-1 sm:w-fit">
            <TabsTrigger value="moderation" className="gap-2 px-3 py-1.5">
              <ShieldCheck className="size-4" />
              <span>{t('moderation.title')}</span>
              <Badge
                variant={moderationEnabled ? 'default' : 'secondary'}
                className="px-1.5 py-0 text-[11px]"
              >
                {moderationEnabled ? t('compliance.statusEnabled') : t('compliance.statusDisabled')}
              </Badge>
              {moderationDirty && (
                <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                  {t('compliance.unsavedBadge')}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="phone" className="gap-2 px-3 py-1.5">
              <Smartphone className="size-4" />
              <span>{t('phoneVerification.title')}</span>
              <Badge
                variant={phoneEnabled ? 'default' : 'secondary'}
                className="px-1.5 py-0 text-[11px]"
              >
                {phoneStatusLabel}
              </Badge>
              {hasUnsavedPhoneChanges && (
                <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                  {t('compliance.unsavedBadge')}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className={activeSubTab === 'moderation' ? 'space-y-4' : 'hidden'}>
          <p className="text-muted-foreground text-sm">{t('moderation.description')}</p>
          <ModerationTab
            key={moderationDiscardKey}
            embedded
            fetchLogs
            securityConfig={securityConfig}
            isSaving={isSaving}
            setIsSaving={setIsSaving}
            onMutate={onMutate}
            onDirtyChange={onModerationDirtyChange}
          />
        </div>

        <div className={activeSubTab === 'phone' ? 'space-y-4' : 'hidden'}>
          <p className="text-muted-foreground text-sm">{t('phoneVerification.description')}</p>
          <PhoneVerificationTab
            embedded
            securityConfig={securityConfig}
            setSecurityConfig={setSecurityConfig}
            isSaving={isSaving}
            setIsSaving={setIsSaving}
            onMutate={onMutate}
            onSaved={onPhoneSaved}
            hasUnsavedChanges={hasUnsavedPhoneChanges}
          />
        </div>
      </CardContent>
    </AdminSettingsPanel>
  );
}
