import { Badge } from '@/components/ui/badge';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronDown, ShieldCheck, Smartphone } from 'lucide-react';
import { useState, type ReactNode } from 'react';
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

interface CollapsibleComplianceSectionProps {
  icon: ReactNode;
  title: string;
  description: string;
  statusLabel: string;
  statusActive: boolean;
  isDirty: boolean;
  unsavedLabel: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function CollapsibleComplianceSection({
  icon,
  title,
  description,
  statusLabel,
  statusActive,
  isDirty,
  unsavedLabel,
  open,
  onToggle,
  children,
}: CollapsibleComplianceSectionProps) {
  return (
    <section className="rounded-lg border">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="hover:bg-muted/40 flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors"
      >
        <div className="flex min-w-0 items-start gap-3">
          <div className="text-muted-foreground mt-0.5 shrink-0">{icon}</div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{title}</span>
              <Badge variant={statusActive ? 'default' : 'secondary'} className="text-[11px]">
                {statusLabel}
              </Badge>
              {isDirty && (
                <Badge variant="outline" className="text-[11px]">
                  {unsavedLabel}
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground text-xs">{description}</p>
          </div>
        </div>
        <ChevronDown
          className={`text-muted-foreground size-4 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {children}
    </section>
  );
}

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
  const [moderationOpen, setModerationOpen] = useState(false);
  const [moderationMounted, setModerationMounted] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);

  const moderationEnabled = securityConfig?.contentModeration?.enabled === true;
  const phoneEnabled = securityConfig?.phoneVerification?.enabled === true;
  const phoneMode = securityConfig?.phoneVerification?.mode === 'always' ? 'always' : 'cn_only';

  const phoneStatusLabel = phoneEnabled
    ? phoneMode === 'always'
      ? t('compliance.phoneEnabledAlways')
      : t('compliance.phoneEnabledCnOnly')
    : t('compliance.statusDisabled');

  const toggleModeration = () => {
    setModerationOpen((prev) => {
      const next = !prev;
      if (next) setModerationMounted(true);
      return next;
    });
  };

  return (
    <AdminSettingsPanel
      header={
        <CardHeader className="pb-0">
          <CardTitle>{t('compliance.title')}</CardTitle>
          <CardDescription>{t('compliance.description')}</CardDescription>
        </CardHeader>
      }
    >
      <CardContent className="space-y-4">
        <CollapsibleComplianceSection
          icon={<ShieldCheck className="size-4" />}
          title={t('moderation.title')}
          description={t('moderation.description')}
          statusLabel={
            moderationEnabled ? t('compliance.statusEnabled') : t('compliance.statusDisabled')
          }
          statusActive={moderationEnabled}
          isDirty={moderationDirty}
          unsavedLabel={t('compliance.unsavedBadge')}
          open={moderationOpen}
          onToggle={toggleModeration}
        >
          {moderationMounted && (
            <div className={moderationOpen ? 'border-t p-4' : 'hidden'}>
              <ModerationTab
                key={moderationDiscardKey}
                embedded
                fetchLogs={moderationMounted}
                securityConfig={securityConfig}
                isSaving={isSaving}
                setIsSaving={setIsSaving}
                onMutate={onMutate}
                onDirtyChange={onModerationDirtyChange}
              />
            </div>
          )}
        </CollapsibleComplianceSection>

        <CollapsibleComplianceSection
          icon={<Smartphone className="size-4" />}
          title={t('phoneVerification.title')}
          description={t('phoneVerification.description')}
          statusLabel={phoneStatusLabel}
          statusActive={phoneEnabled}
          isDirty={hasUnsavedPhoneChanges}
          unsavedLabel={t('compliance.unsavedBadge')}
          open={phoneOpen}
          onToggle={() => setPhoneOpen((prev) => !prev)}
        >
          {phoneOpen && (
            <div className="border-t p-4">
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
          )}
        </CollapsibleComplianceSection>
      </CardContent>
    </AdminSettingsPanel>
  );
}
