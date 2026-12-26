import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ModerationTab from './ModerationTab';

const { get, post, put, mutateGlobal, mutateLogs } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  mutateGlobal: vi.fn(),
  mutateLogs: vi.fn(),
}));

const mockLogsPayload = {
  items: [
    {
      id: 'log-1',
      userId: 'user-1',
      username: 'alice',
      ip: '127.0.0.1',
      scene: 'public_note' as const,
      matchedWord: '[暴恐与涉枪涉爆] 枪支弹药',
      excerpt: '测试拦截摘要',
      action: 'blocked',
      createdAt: '2026-12-25T05:00:00.000Z',
    },
  ],
  total: 3,
  todayCount: 1,
  config: {
    enabled: true,
    builtinCategories: ['violence_weapons', 'politics', 'pornography', 'illegal_black'] as const,
    blockWords: ['违禁测试词'],
    allowWords: [],
    checkPublicNotes: true,
    checkProfile: true,
    checkReactions: true,
    checkImages: true,
    tencent: {
      enabled: false,
      secretId: '',
      secretKey: '',
      region: 'ap-shanghai',
      tmsEndpoint: 'https://tms.tencentcloudapi.com',
      imsEndpoint: 'https://ims.tencentcloudapi.com',
      timeoutMs: 3000,
      blockSuggestion: 'Block' as const,
      failurePolicy: 'fail_open' as const,
      textBizType: '',
      imageBizType: '',
    },
  },
  lexicon: {
    version: '2026.12-lite',
    activeWordCount: 3185,
    categories: [
      { id: 'violence_weapons', label: '暴恐与涉枪涉爆', description: 'desc', wordCount: 611 },
      { id: 'politics', label: '涉政与违法违规', description: 'desc', wordCount: 1001 },
      { id: 'pornography', label: '涉黄与低俗', description: 'desc', wordCount: 541 },
      { id: 'illegal_black', label: '赌毒诈与黑灰产', description: 'desc', wordCount: 1031 },
    ],
  },
};

vi.mock('@/utils/api', () => ({
  get,
  post,
  put,
}));

vi.mock('swr', () => ({
  default: () => ({
    data: mockLogsPayload,
    isLoading: false,
    mutate: mutateLogs,
  }),
  useSWRConfig: () => ({ mutate: mutateGlobal }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params && 'count' in params ? `${key}:${params.count}` : key,
  }),
}));

describe('ModerationTab', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    put.mockReset();
    mutateGlobal.mockReset();
    mutateLogs.mockReset();
  });

  it('tracks dirty state on edits, resets on discard, and saves full moderation settings', async () => {
    put.mockResolvedValue({ data: {} });
    const onDirtyChange = vi.fn();
    const onMutate = vi.fn();
    const setIsSaving = vi.fn();

    const { rerender } = render(
      <ModerationTab
        key={0}
        securityConfig={undefined}
        isSaving={false}
        setIsSaving={setIsSaving}
        onMutate={onMutate}
        onDirtyChange={onDirtyChange}
      />
    );

    expect(screen.getByText('activeWordsBadge:3,185')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();

    const allowBox = screen.getByLabelText('allowWordsLabel') as HTMLTextAreaElement;
    fireEvent.change(allowBox, { target: { value: '防范电信诈骗' } });
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));

    // Remounting with a fresh key on discard restores server baseline
    rerender(
      <ModerationTab
        key={1}
        securityConfig={undefined}
        isSaving={false}
        setIsSaving={setIsSaving}
        onMutate={onMutate}
        onDirtyChange={onDirtyChange}
      />
    );
    const resetAllowBox = screen.getByLabelText('allowWordsLabel') as HTMLTextAreaElement;
    await waitFor(() => expect(resetAllowBox.value).toBe(''));
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));

    // Edit again and save
    fireEvent.change(resetAllowBox, { target: { value: '防范电信诈骗' } });
    fireEvent.click(screen.getByRole('button', { name: 'saveButton' }));

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/admin/settings', {
        group: 'security',
        config: {
          contentModeration: {
            enabled: true,
            builtinCategories: ['illegal_black', 'politics', 'pornography', 'violence_weapons'],
            blockWords: ['违禁测试词'],
            allowWords: ['防范电信诈骗'],
            checkPublicNotes: true,
            checkProfile: true,
            checkReactions: true,
            checkImages: true,
            tencent: {
              enabled: false,
              secretId: '',
              secretKey: '',
              region: 'ap-shanghai',
              tmsEndpoint: 'https://tms.tencentcloudapi.com',
              imsEndpoint: 'https://ims.tencentcloudapi.com',
              timeoutMs: 3000,
              blockSuggestion: 'Block',
              failurePolicy: 'fail_open',
              textBizType: '',
              imageBizType: '',
            },
          },
        },
      })
    );
    expect(onMutate).toHaveBeenCalledTimes(1);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('runs live rule tests with current draft categories and allowlist', async () => {
    post.mockResolvedValue({
      data: {
        blocked: true,
        matchedWord: '枪支弹药',
        category: 'violence_weapons',
        categoryLabel: '暴恐与涉枪涉爆',
        checkedWordCount: 3185,
        durationMs: 0.12,
      },
    });

    render(
      <ModerationTab
        securityConfig={undefined}
        isSaving={false}
        setIsSaving={vi.fn()}
        onMutate={vi.fn()}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('testPlaceholder'), {
      target: { value: '严禁枪支弹药' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'testButton' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/admin/moderation/test', {
        mode: 'public_note',
        text: '严禁枪支弹药',
        imageUrl: undefined,
        builtinCategories: ['illegal_black', 'politics', 'pornography', 'violence_weapons'],
        blockWords: ['违禁测试词'],
        allowWords: [],
        tencent: {
          enabled: false,
          secretId: '',
          secretKey: '',
          region: 'ap-shanghai',
          tmsEndpoint: 'https://tms.tencentcloudapi.com',
          imsEndpoint: 'https://ims.tencentcloudapi.com',
          timeoutMs: 3000,
          blockSuggestion: 'Block',
          failurePolicy: 'fail_open',
          textBizType: '',
          imageBizType: '',
        },
      })
    );
    expect(screen.getByText('testBlocked:3,185')).toBeInTheDocument();
  });
});
