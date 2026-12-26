import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { post } from '@/utils/api';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  normalizeTencentSnapshot,
  type BuiltinLexiconCategory,
  type ModerationScene,
  type ModerationTestResult,
  type NormalizedTencentSnapshot,
} from './types';

interface ModerationTestPanelProps {
  builtinCategories: BuiltinLexiconCategory[];
  blockWords: string[];
  allowWords: string[];
  tencent: NormalizedTencentSnapshot;
}

export default function ModerationTestPanel({
  builtinCategories,
  blockWords,
  allowWords,
  tencent,
}: ModerationTestPanelProps) {
  const { t } = useTranslation('translation', { keyPrefix: 'pages.admin.moderation' });
  const [testMode, setTestMode] = useState<ModerationScene>('public_note');
  const [testInput, setTestInput] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ModerationTestResult | null>(null);

  const handleRunTest = async () => {
    if (!testInput.trim()) {
      toast.warning(testMode === 'image' ? t('testImageEmptyWarning') : t('testEmptyWarning'));
      return;
    }
    setIsTesting(true);
    try {
      const res = await post('/admin/moderation/test', {
        mode: testMode,
        text: testMode === 'image' ? '' : testInput,
        imageUrl: testMode === 'image' ? testInput.trim() : undefined,
        builtinCategories,
        blockWords,
        allowWords,
        tencent: normalizeTencentSnapshot(tencent),
      });
      setTestResult(res.data);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || t('testFailed'));
    } finally {
      setIsTesting(false);
    }
  };

  const formatTestCategory = (result: ModerationTestResult) => {
    if (result.category === 'tencent') {
      return '';
    }
    if (result.category === 'custom') {
      return `[${t('categories.custom')}] `;
    }
    if (result.category) {
      const label = t(`categories.${result.category}.label`, {
        defaultValue: result.categoryLabel ?? result.category,
      });
      return `[${label}] `;
    }
    return result.categoryLabel ? `[${result.categoryLabel}] ` : '';
  };

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="space-y-1">
        <Label className="text-base">{t('testTitle')}</Label>
        <p className="text-muted-foreground text-sm">{t('testDesc')}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select
          value={testMode}
          onValueChange={(value) => {
            setTestMode(value as ModerationScene);
            setTestResult(null);
          }}
        >
          <SelectTrigger className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="public_note">{t('scenes.public_note')}</SelectItem>
            <SelectItem value="profile">{t('scenes.profile')}</SelectItem>
            <SelectItem value="reaction">{t('scenes.reaction')}</SelectItem>
            <SelectItem value="image">{t('scenes.image')}</SelectItem>
          </SelectContent>
        </Select>
        <Input
          value={testInput}
          onChange={(e) => setTestInput(e.target.value)}
          placeholder={testMode === 'image' ? t('testImagePlaceholder') : t('testPlaceholder')}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleRunTest();
            }
          }}
        />
        <Button type="button" variant="secondary" onClick={handleRunTest} disabled={isTesting}>
          {isTesting ? t('testingButton') : t('testButton')}
        </Button>
      </div>
      {testResult && (
        <div className="space-y-2">
          <div
            className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${
              testResult.blocked
                ? 'border-destructive/40 bg-destructive/5 text-destructive'
                : 'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {testResult.blocked ? (
              <>
                <ShieldAlert className="size-4 shrink-0" />
                <span>
                  {t('testBlocked', {
                    category: formatTestCategory(testResult),
                    word: testResult.matchedWord ?? '',
                    count: testResult.checkedWordCount.toLocaleString(),
                    duration:
                      typeof testResult.durationMs === 'number'
                        ? ` · ${testResult.durationMs} ms`
                        : '',
                  })}
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4 shrink-0" />
                <span>
                  {t('testPassed', {
                    count: testResult.checkedWordCount.toLocaleString(),
                    duration:
                      typeof testResult.durationMs === 'number'
                        ? ` · ${testResult.durationMs} ms`
                        : '',
                  })}
                </span>
              </>
            )}
          </div>
          {testResult.tencent?.error && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              {t('tencent.testError', { error: testResult.tencent.error })}
            </div>
          )}
          {testResult.tencent?.checked && (
            <div className="text-muted-foreground rounded-md border px-3 py-2 text-xs">
              {t('tencent.testSummary', {
                service: testResult.tencent.service ?? '-',
                suggestion: testResult.tencent.suggestion ?? 'Pass',
                duration:
                  typeof testResult.tencent.durationMs === 'number'
                    ? `${testResult.tencent.durationMs} ms`
                    : '-',
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
