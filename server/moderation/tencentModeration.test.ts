import { describe, expect, it } from 'bun:test';
import {
  buildTc3SignedRequest,
  DEFAULT_TENCENT_IMS_ENDPOINT,
  DEFAULT_TENCENT_REGION,
  DEFAULT_TENCENT_TMS_ENDPOINT,
  formatTencentMatchedSummary,
  isTencentSuggestionBlocked,
  moderateImageWithTencent,
  moderateTextWithTencent,
  TENCENT_IMS_API_VERSION,
  TENCENT_TMS_API_VERSION,
  TencentModerationError,
  type ResolvedTencentModerationConfig,
} from './tencentModeration';

const baseConfig: ResolvedTencentModerationConfig = {
  enabled: true,
  configured: true,
  envConfigured: false,
  secretId: 'AKIDtest123456',
  secretKey: 'test-secret-key',
  region: DEFAULT_TENCENT_REGION,
  tmsEndpoint: DEFAULT_TENCENT_TMS_ENDPOINT,
  imsEndpoint: DEFAULT_TENCENT_IMS_ENDPOINT,
  timeoutMs: 5000,
  blockSuggestion: 'Block',
  failurePolicy: 'fail_open',
  textBizType: '',
  imageBizType: '',
};

describe('Tencent TMS/IMS TC3 client', () => {
  it('builds deterministic TC3-HMAC-SHA256 signed requests matching Tencent Cloud API v3 spec', () => {
    const first = buildTc3SignedRequest({
      endpoint: DEFAULT_TENCENT_TMS_ENDPOINT,
      tcService: 'tms',
      action: 'TextModeration',
      version: TENCENT_TMS_API_VERSION,
      region: 'ap-shanghai',
      payload: { Content: Buffer.from('测试文本', 'utf8').toString('base64') },
      secretId: 'AKIDtest123456',
      secretKey: 'test-secret-key',
      timestampSeconds: 1766700000,
    });
    const second = buildTc3SignedRequest({
      endpoint: DEFAULT_TENCENT_TMS_ENDPOINT,
      tcService: 'tms',
      action: 'TextModeration',
      version: TENCENT_TMS_API_VERSION,
      region: 'ap-shanghai',
      payload: { Content: Buffer.from('测试文本', 'utf8').toString('base64') },
      secretId: 'AKIDtest123456',
      secretKey: 'test-secret-key',
      timestampSeconds: 1766700000,
    });

    expect(first.headers.Authorization).toBe(second.headers.Authorization);
    expect(first.headers.Authorization).toContain(
      'TC3-HMAC-SHA256 Credential=AKIDtest123456/2025-12-25/tms/tc3_request, SignedHeaders=content-type;host;x-tc-action, Signature='
    );
    expect(first.headers['X-TC-Action']).toBe('TextModeration');
    expect(first.headers['X-TC-Version']).toBe(TENCENT_TMS_API_VERSION);
    expect(first.headers['X-TC-Region']).toBe('ap-shanghai');
  });

  it('evaluates Block vs Review threshold and formats matched summary', async () => {
    expect(isTencentSuggestionBlocked('Block', 'Block')).toBe(true);
    expect(isTencentSuggestionBlocked('Review', 'Block')).toBe(false);
    expect(isTencentSuggestionBlocked('Review', 'Review')).toBe(true);
    expect(isTencentSuggestionBlocked('Pass', 'Review')).toBe(false);

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      expect(Buffer.from(body.Content, 'base64').toString('utf8')).toBe('包含违禁词的文本');
      return new Response(
        JSON.stringify({
          Response: {
            Suggestion: 'Block',
            Label: 'Illegal',
            SubLabel: 'Gambling',
            Score: 95,
            Keywords: ['违禁词'],
            RequestId: 'req-tms-1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const decision = await moderateTextWithTencent(baseConfig, {
      text: '包含违禁词的文本',
      userId: 'user-1',
      fetchImpl: mockFetch,
    });
    expect(decision.blocked).toBe(true);
    expect(decision.suggestion).toBe('Block');
    expect(decision.label).toBe('Illegal');
    expect(decision.keywords).toBe('违禁词');
    expect(formatTencentMatchedSummary(decision)).toBe('[腾讯云文本·违法] 违禁词');
  });

  it('moderates COS image URLs via IMS and surfaces Tencent API errors cleanly', async () => {
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['X-TC-Action']).toBe('ImageModeration');
      expect(headers['X-TC-Version']).toBe(TENCENT_IMS_API_VERSION);
      return new Response(
        JSON.stringify({
          Response: {
            Suggestion: 'Review',
            Label: 'Porn',
            SubLabel: 'Sexy',
            Score: 82,
            RequestId: 'req-ims-1',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const passAtBlock = await moderateImageWithTencent(baseConfig, {
      imageUrl: 'https://cdn.example.com/a.webp',
      fetchImpl: mockFetch,
    });
    expect(passAtBlock.blocked).toBe(false);

    const blockAtReview = await moderateImageWithTencent(
      { ...baseConfig, blockSuggestion: 'Review' },
      {
        imageUrl: 'https://cdn.example.com/a.webp',
        fetchImpl: mockFetch,
      }
    );
    expect(blockAtReview.blocked).toBe(true);
    expect(formatTencentMatchedSummary(blockAtReview)).toBe('[腾讯云图片·色情] Sexy (82%)');

    const errorFetch = (async () =>
      new Response(
        JSON.stringify({
          Response: {
            Error: { Code: 'AuthFailure.SignatureFailure', Message: 'Signature mismatch' },
            RequestId: 'req-err',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    await expect(
      moderateImageWithTencent(baseConfig, {
        imageUrl: 'https://cdn.example.com/b.webp',
        fetchImpl: errorFetch,
      })
    ).rejects.toBeInstanceOf(TencentModerationError);
  });
});
