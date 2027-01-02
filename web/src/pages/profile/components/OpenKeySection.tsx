import OpenKeyItem from '@/components/openKey/openKey';
import LoadingPlaceholder from '@/components/others/LoadingPlaceholder';
import PageRequestError from '@/components/others/PageRequestError';
import { Button } from '@/components/ui/button';
import type { ResourceState } from '@/features/resources/types';
import type { OpenKey, OpenKeyUsageLog, OpenKeys } from '@/types/main';
import { KeyRoundIcon, Loader } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { KeyedMutator } from 'swr';

interface OpenKeySectionProps {
  openKeys: OpenKeys | undefined;
  isLoading: boolean;
  onCreateOpenKey: () => void;
  onMutate: KeyedMutator<OpenKeys>;
  canCreate: boolean;
  resourceState?: ResourceState['openKey'];
  title?: string;
  description?: string;
  headerRight?: ReactNode;
  compact?: boolean;
  error?: unknown;
  onRetry?: () => void;
  isCreating?: boolean;
  emptyLabel?: string;
  addLabel?: string;
  onDeleteOpenKey?: (openKey: OpenKey) => void | Promise<void>;
  onUpdateOpenKey?: (openKey: OpenKey, permissions: string[]) => Promise<OpenKey>;
  fetchOpenKeyLogs?: (openKey: OpenKey, limit: number, skip: number) => Promise<OpenKeyUsageLog[]>;
  deletingOpenKeyId?: string | null;
  allowEdit?: boolean;
  allowLogs?: boolean;
  showUsageStats?: boolean;
}

export default function OpenKeySection({
  openKeys,
  isLoading,
  onCreateOpenKey,
  onMutate,
  canCreate,
  resourceState,
  title = 'OpenKey',
  description,
  headerRight,
  compact = false,
  error,
  onRetry,
  isCreating = false,
  emptyLabel,
  addLabel,
  onDeleteOpenKey,
  onUpdateOpenKey,
  fetchOpenKeyLogs,
  deletingOpenKeyId = null,
  allowEdit = true,
  allowLogs = true,
  showUsageStats = true,
}: OpenKeySectionProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.profile' });
  const resolvedDescription = description ?? t('openKeyDescription');
  const resolvedEmptyLabel = emptyLabel ?? t('noOpenKey');
  const resolvedAddLabel = addLabel ?? t('addOpenKey');

  return (
    <div className="flex flex-col divide-y">
      <div className="space-y-2 p-4">
        <div
          className={
            compact
              ? 'flex items-baseline justify-between gap-4 text-base font-semibold'
              : 'flex items-baseline justify-between gap-4 text-2xl font-semibold'
          }
        >
          <span>{title}</span>
          {resourceState ? (
            <span className="text-muted-foreground text-base font-normal">
              {resourceState.policy === 'unlimited'
                ? t('resources.openKey.countUnlimited', {
                    count: resourceState.existingCount,
                  })
                : t('resources.openKey.countThreshold', {
                    count: resourceState.existingCount,
                    limit: resourceState.creationThreshold ?? 1,
                  })}
            </span>
          ) : (
            headerRight
          )}
        </div>
        <p className="text-muted-foreground text-sm font-normal">{resolvedDescription}</p>
        {resourceState && !resourceState.canCreate ? (
          <p className="text-muted-foreground text-sm font-normal">
            {t('resources.openKey.noNewTitle')} {t('resources.openKey.noNewDescription')}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col divide-y">
        {isLoading ? (
          <LoadingPlaceholder className="py-8" size={6} />
        ) : error && onRetry ? (
          <PageRequestError compact error={error} onRetry={onRetry} />
        ) : (
          <>
            {openKeys?.map((openKey: OpenKey) => (
              <OpenKeyItem
                key={openKey.id}
                openKey={openKey}
                mutate={onMutate}
                onDelete={onDeleteOpenKey}
                onUpdate={onUpdateOpenKey}
                fetchLogs={fetchOpenKeyLogs}
                isDeleting={deletingOpenKeyId === openKey.id}
                allowEdit={allowEdit}
                allowLogs={allowLogs}
                showUsageStats={showUsageStats}
              />
            ))}
            <div className="flex flex-col items-center justify-center gap-4 py-8">
              {openKeys?.length === 0 && <KeyRoundIcon className="text-info size-8" />}
              <Button
                variant="secondary"
                onClick={onCreateOpenKey}
                disabled={!canCreate || isCreating}
                className="cursor-pointer p-4"
              >
                {isCreating && <Loader className="size-4 animate-spin" />}
                {openKeys?.length === 0 ? resolvedEmptyLabel : resolvedAddLabel}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
