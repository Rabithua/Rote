import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ModerationLogItem } from './types';

interface ModerationLogsTableProps {
  items: ModerationLogItem[];
  loading: boolean;
  onRefresh: () => void;
}

export default function ModerationLogsTable({
  items,
  loading,
  onRefresh,
}: ModerationLogsTableProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.moderation' });

  return (
    <div>
      <div className="flex items-center justify-between gap-2 border-b px-6 py-4">
        <div className="space-y-0.5">
          <Label className="text-base">{t('logsTitle')}</Label>
          <p className="text-muted-foreground text-sm">{t('logsDesc')}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw className={`mr-1.5 size-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('refreshLogs')}
        </Button>
      </div>

      {!items.length ? (
        <div className="text-muted-foreground px-6 py-8 text-center text-sm">{t('logsEmpty')}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 border-b text-xs">
              <tr>
                <th className="py-2.5 pr-3 pl-6 font-medium">{t('columns.time')}</th>
                <th className="px-3 py-2.5 font-medium">{t('columns.scene')}</th>
                <th className="px-3 py-2.5 font-medium">{t('columns.user')}</th>
                <th className="px-3 py-2.5 font-medium">{t('columns.ip')}</th>
                <th className="px-3 py-2.5 font-medium">{t('columns.matchedWord')}</th>
                <th className="py-2.5 pr-6 pl-3 font-medium">{t('columns.excerpt')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="text-muted-foreground py-2.5 pr-3 pl-6 text-xs whitespace-nowrap">
                    {new Date(item.createdAt).toLocaleString()}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <Badge variant="outline">
                      {t(`scenes.${item.scene}`, { defaultValue: item.scene })}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                    {item.username || item.userId?.slice(0, 8) || '-'}
                  </td>
                  <td className="text-muted-foreground px-3 py-2.5 font-mono text-xs whitespace-nowrap">
                    {item.ip || '-'}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <Badge variant="destructive">{item.matchedWord}</Badge>
                  </td>
                  <td className="text-muted-foreground max-w-xs truncate py-2.5 pr-6 pl-3 text-xs">
                    {item.excerpt}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
