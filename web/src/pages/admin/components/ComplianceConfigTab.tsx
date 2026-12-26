import { Badge } from '@/components/ui/badge';
import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

const SUBTAB_TRIGGER_CLASS =
  'text-muted-foreground hover:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground -mb-px flex-none gap-2 rounded-none border-0 border-b-2 border-transparent bg-transparent px-1 py-2.5 text-sm font-medium shadow-none transition-colors data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:border-b-foreground dark:data-[state=active]:bg-transparent';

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

  return (
    <AdminSettingsPanel
      header={
        <div>
          <CardHeader className="pb-0">
            <CardTitle>{t('compliance.title')}</CardTitle>
            <CardDescription>{t('compliance.description')}</CardDescription>
          </CardHeader>
          <div className="mt-4 -mb-4 border-t px-6">
            <Tabs
              value={activeSubTab}
              onValueChange={(value) => setActiveSubTab(value as ComplianceSubTab)}
            >
              <TabsList className="h-auto w-full justify-start gap-6 rounded-none bg-transparent p-0">
                <TabsTrigger value="moderation" className={SUBTAB_TRIGGER_CLASS}>
                  <ShieldCheck className="size-4" />
                  <span>{t('moderation.title')}</span>
                  {moderationDirty && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                      {t('compliance.unsavedBadge')}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="phone" className={SUBTAB_TRIGGER_CLASS}>
                  <Smartphone className="size-4" />
                  <span>{t('phoneVerification.title')}</span>
                  {hasUnsavedPhoneChanges && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                      {t('compliance.unsavedBadge')}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>
      }
    >
      <div className={activeSubTab === 'moderation' ? 'divide-y' : 'hidden'}>
        <p className="text-muted-foreground px-6 py-4 text-sm">{t('moderation.description')}</p>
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

      <div className={activeSubTab === 'phone' ? 'divide-y' : 'hidden'}>
        <p className="text-muted-foreground px-6 py-4 text-sm">
          {t('phoneVerification.description')}
        </p>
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
    </AdminSettingsPanel>
  );
}
