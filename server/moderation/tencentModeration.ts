import crypto from 'node:crypto';
import type { ModerationFailurePolicy, TencentBlockSuggestion } from '../types/config';

export const TENCENT_TMS_API_VERSION = '2020-12-29';
export const TENCENT_IMS_API_VERSION = '2020-07-13';
export const DEFAULT_TENCENT_TMS_ENDPOINT = 'https://tms.tencentcloudapi.com';
export const DEFAULT_TENCENT_IMS_ENDPOINT = 'https://ims.tencentcloudapi.com';
export const DEFAULT_TENCENT_REGION = 'ap-shanghai';
export const DEFAULT_TENCENT_TIMEOUT_MS = 3_000;
const TENCENT_TEXT_CHUNK_CONCURRENCY = 3;

export type TencentModerationAction = 'TextModeration' | 'ImageModeration';
export type TencentDetectedSuggestion = 'Pass' | 'Review' | 'Block';

export interface ResolvedTencentModerationConfig {
  enabled: boolean;
  configured: boolean;
  envConfigured: boolean;
  secretId: string;
  secretKey: string;
  region: string;
  tmsEndpoint: string;
  imsEndpoint: string;
  timeoutMs: number;
  blockSuggestion: TencentBlockSuggestion;
  failurePolicy: ModerationFailurePolicy;
  textBizType: string;
  imageBizType: string;
}

export interface TencentModerationDecision {
  blocked: boolean;
  suggestion: TencentDetectedSuggestion;
  action: TencentModerationAction;
  service: string;
  label: string | null;
  subLabel: string | null;
  score: number | null;
  keywords: string | null;
  requestId: string | null;
  durationMs: number;
}

export class TencentModerationError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'tencent_moderation_error',
    public readonly httpStatus?: number
  ) {
    super(message);
    this.name = 'TencentModerationError';
  }
}

interface TencentApiEnvelope {
  Response?: {
    Error?: {
      Code?: string;
      Message?: string;
    };
    Suggestion?: string;
    Label?: string;
    SubLabel?: string;
    Score?: number;
    Keywords?: string[];
    RequestId?: string;
  };
}

const SUGGESTION_RANK: Record<TencentDetectedSuggestion, number> = {
  Pass: 0,
  Review: 1,
  Block: 2,
};

const TENCENT_LABEL_MAP: Record<string, string> = {
  Porn: '色情',
  Abuse: '谩骂',
  Ad: '广告',
  Illegal: '违法',
  Polity: '涉政',
  Terror: '暴恐',
  Sexy: '性感',
  Custom: '自定义词库',
  Normal: '正常',
};

export function normalizeTencentSuggestion(raw: unknown): TencentDetectedSuggestion {
  if (typeof raw !== 'string') return 'Pass';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'block') return 'Block';
  if (lowered === 'review') return 'Review';
  return 'Pass';
}

export function isTencentSuggestionBlocked(
  detected: TencentDetectedSuggestion,
  threshold: TencentBlockSuggestion
): boolean {
  if (threshold === 'Review') {
    return detected === 'Block' || detected === 'Review';
  }
  return detected === 'Block';
}

function sha256Hex(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function hmacSha256Raw(key: string | Buffer, content: string): Buffer {
  return crypto.createHmac('sha256', key).update(content, 'utf8').digest();
}

function hmacSha256Hex(key: string | Buffer, content: string): string {
  return crypto.createHmac('sha256', key).update(content, 'utf8').digest('hex');
}

export function splitTextForModeration(
  input: string,
  maxChars = 2500,
  overlapChars = 80
): string[] {
  const trimmed = input.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const safeOverlap = Math.min(Math.max(0, overlapChars), Math.floor(maxChars / 4));
  const chunks: string[] = [];
  let start = 0;

  while (start < trimmed.length) {
    let end = Math.min(start + maxChars, trimmed.length);
    if (end < trimmed.length) {
      const windowStart = Math.max(start + Math.floor(maxChars * 0.7), start + 1);
      const slice = trimmed.slice(windowStart, end);
      const breakOffset = Math.max(
        slice.lastIndexOf('\n'),
        slice.lastIndexOf('。'),
        slice.lastIndexOf('！'),
        slice.lastIndexOf('？'),
        slice.lastIndexOf('. '),
        slice.lastIndexOf(' ')
      );
      if (breakOffset > 0) {
        end = windowStart + breakOffset + 1;
      }
    }

    const chunk = trimmed.slice(start, end).trim();
    if (chunk) {
      chunks.push(chunk);
    }
    if (end >= trimmed.length) break;
    start = Math.max(end - safeOverlap, start + 1);
  }

  return chunks;
}

export function buildTc3SignedRequest(params: {
  endpoint: string;
  tcService: 'tms' | 'ims';
  action: TencentModerationAction;
  version: string;
  region: string;
  payload: Record<string, unknown>;
  secretId: string;
  secretKey: string;
  timestampSeconds?: number;
}): {
  url: string;
  headers: Record<string, string>;
  body: string;
  canonicalRequest: string;
  stringToSign: string;
} {
  const parsedUrl = new URL(params.endpoint);
  if (parsedUrl.protocol !== 'https:') {
    throw new TencentModerationError(
      '腾讯云内容安全接口地址必须使用 HTTPS',
      'tencent_invalid_endpoint'
    );
  }
  const canonicalUri = parsedUrl.pathname && parsedUrl.pathname !== '' ? parsedUrl.pathname : '/';
  const contentType = 'application/json; charset=utf-8';
  const body = JSON.stringify(params.payload);

  const timestamp = params.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);

  const canonicalHeaders = [
    `content-type:${contentType}`,
    `host:${parsedUrl.host.toLowerCase()}`,
    `x-tc-action:${params.action.toLowerCase()}`,
  ].join('\n');
  const signedHeaders = 'content-type;host;x-tc-action';
  const hashedPayload = sha256Hex(body);

  const canonicalRequest = [
    'POST',
    canonicalUri,
    '',
    `${canonicalHeaders}\n`,
    signedHeaders,
    hashedPayload,
  ].join('\n');

  const credentialScope = `${date}/${params.tcService}/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const secretDate = hmacSha256Raw(`TC3${params.secretKey}`, date);
  const secretService = hmacSha256Raw(secretDate, params.tcService);
  const secretSigning = hmacSha256Raw(secretService, 'tc3_request');
  const signature = hmacSha256Hex(secretSigning, stringToSign);

  const authorization = `TC3-HMAC-SHA256 Credential=${params.secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `${parsedUrl.origin}${canonicalUri}`,
    body,
    canonicalRequest,
    stringToSign,
    headers: {
      'Content-Type': contentType,
      Accept: 'application/json',
      Authorization: authorization,
      'X-TC-Action': params.action,
      'X-TC-Version': params.version,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': params.region,
    },
  };
}

function parseTencentEnvelope(
  envelope: TencentApiEnvelope,
  params: {
    action: TencentModerationAction;
    service: string;
    blockSuggestion: TencentBlockSuggestion;
    durationMs: number;
  }
): TencentModerationDecision {
  const response = envelope.Response;
  if (!response) {
    throw new TencentModerationError('腾讯云内容安全返回格式异常', 'tencent_invalid_response');
  }
  if (response.Error) {
    throw new TencentModerationError(
      response.Error.Message || `腾讯云内容安全返回异常 (${response.Error.Code ?? 'Unknown'})`,
      response.Error.Code || 'tencent_api_error'
    );
  }

  const suggestion = normalizeTencentSuggestion(response.Suggestion);
  const label = response.Label && response.Label !== 'Normal' ? response.Label.trim() : null;
  const subLabel = response.SubLabel?.trim() || null;
  const keywords =
    Array.isArray(response.Keywords) && response.Keywords.length > 0
      ? response.Keywords.map((item) => item.trim())
          .filter(Boolean)
          .join(', ')
      : null;

  return {
    blocked: isTencentSuggestionBlocked(suggestion, params.blockSuggestion),
    suggestion,
    action: params.action,
    service: params.service,
    label,
    subLabel,
    score: typeof response.Score === 'number' ? response.Score : null,
    keywords,
    requestId: typeof response.RequestId === 'string' ? response.RequestId : null,
    durationMs: params.durationMs,
  };
}

export async function callTencentModeration(
  config: ResolvedTencentModerationConfig,
  params: {
    tcService: 'tms' | 'ims';
    action: TencentModerationAction;
    version: string;
    endpoint: string;
    serviceLabel: string;
    payload: Record<string, unknown>;
    fetchImpl?: typeof fetch;
  }
): Promise<TencentModerationDecision> {
  if (!config.secretId || !config.secretKey) {
    throw new TencentModerationError(
      '腾讯云内容安全未配置 SecretId / SecretKey',
      'tencent_moderation_unconfigured'
    );
  }

  const signed = buildTc3SignedRequest({
    endpoint: params.endpoint,
    tcService: params.tcService,
    action: params.action,
    version: params.version,
    region: config.region,
    payload: params.payload,
    secretId: config.secretId,
    secretKey: config.secretKey,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  const start = performance.now();
  const fetcher = params.fetchImpl ?? fetch;

  try {
    const response = await fetcher(signed.url, {
      method: 'POST',
      headers: signed.headers,
      body: signed.body,
      signal: controller.signal,
    });
    const durationMs = Math.round((performance.now() - start) * 100) / 100;
    const envelope = (await response.json().catch(() => ({}))) as TencentApiEnvelope;

    if (!response.ok) {
      const code = envelope.Response?.Error?.Code || `HTTP_${response.status}`;
      const message =
        envelope.Response?.Error?.Message || `腾讯云内容安全接口请求失败 (${response.status})`;
      throw new TencentModerationError(message, code, response.status);
    }

    return parseTencentEnvelope(envelope, {
      action: params.action,
      service: params.serviceLabel,
      blockSuggestion: config.blockSuggestion,
      durationMs,
    });
  } catch (error) {
    if (error instanceof TencentModerationError) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new TencentModerationError(
        `腾讯云内容安全请求超时 (${config.timeoutMs}ms)`,
        'tencent_moderation_timeout'
      );
    }
    throw new TencentModerationError(
      error instanceof Error ? error.message : '腾讯云内容安全服务连接失败',
      'tencent_moderation_network_error'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function moderateTextWithTencent(
  config: ResolvedTencentModerationConfig,
  params: {
    text: string;
    userId?: string | null;
    bizType?: string;
    maxChars?: number;
    fetchImpl?: typeof fetch;
  }
): Promise<TencentModerationDecision> {
  const chunks = splitTextForModeration(params.text, params.maxChars ?? 2500, 80);
  const bizType = (params.bizType ?? config.textBizType).trim();
  const serviceLabel = bizType ? `tms:${bizType}` : 'tms:default';

  if (chunks.length === 0) {
    return {
      blocked: false,
      suggestion: 'Pass',
      action: 'TextModeration',
      service: serviceLabel,
      label: null,
      subLabel: null,
      score: null,
      keywords: null,
      requestId: null,
      durationMs: 0,
    };
  }

  const start = performance.now();
  let cursor = 0;
  let blockedDecision: TencentModerationDecision | null = null;
  let highestDecision: TencentModerationDecision | null = null;
  let firstError: unknown = null;

  const worker = async () => {
    while (cursor < chunks.length && !blockedDecision && !firstError) {
      const chunk = chunks[cursor++];
      try {
        const decision = await callTencentModeration(config, {
          tcService: 'tms',
          action: 'TextModeration',
          version: TENCENT_TMS_API_VERSION,
          endpoint: config.tmsEndpoint,
          serviceLabel,
          payload: {
            Content: Buffer.from(chunk, 'utf8').toString('base64'),
            DataId: crypto.randomUUID(),
            ...(bizType ? { BizType: bizType } : {}),
            ...(params.userId ? { User: { UserId: params.userId } } : {}),
          },
          fetchImpl: params.fetchImpl,
        });
        if (
          !highestDecision ||
          SUGGESTION_RANK[decision.suggestion] > SUGGESTION_RANK[highestDecision.suggestion]
        ) {
          highestDecision = decision;
        }
        if (decision.blocked && !blockedDecision) {
          blockedDecision = decision;
        }
      } catch (error) {
        if (!firstError) {
          firstError = error;
        }
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(TENCENT_TEXT_CHUNK_CONCURRENCY, chunks.length) }, () => worker())
  );

  const wallDurationMs = Math.round((performance.now() - start) * 100) / 100;
  if (blockedDecision) {
    return { ...(blockedDecision as TencentModerationDecision), durationMs: wallDurationMs };
  }
  if (firstError) {
    throw firstError;
  }

  if (!highestDecision) {
    return {
      blocked: false,
      suggestion: 'Pass',
      action: 'TextModeration',
      service: serviceLabel,
      label: null,
      subLabel: null,
      score: null,
      keywords: null,
      requestId: null,
      durationMs: wallDurationMs,
    };
  }

  return {
    ...(highestDecision as TencentModerationDecision),
    durationMs: wallDurationMs,
  };
}

export async function moderateImageWithTencent(
  config: ResolvedTencentModerationConfig,
  params: {
    imageUrl: string;
    bizType?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<TencentModerationDecision> {
  const trimmedUrl = params.imageUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new TencentModerationError('无效的图片 URL', 'tencent_invalid_image_url');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new TencentModerationError(
      '图片 URL 必须为 HTTP/HTTPS 地址',
      'tencent_invalid_image_url'
    );
  }

  const bizType = (params.bizType ?? config.imageBizType).trim();
  const serviceLabel = bizType ? `ims:${bizType}` : 'ims:default';

  return callTencentModeration(config, {
    tcService: 'ims',
    action: 'ImageModeration',
    version: TENCENT_IMS_API_VERSION,
    endpoint: config.imsEndpoint,
    serviceLabel,
    payload: {
      FileUrl: trimmedUrl,
      DataId: crypto.randomUUID(),
      ...(bizType ? { BizType: bizType } : {}),
    },
    fetchImpl: params.fetchImpl,
  });
}

export function formatTencentMatchedSummary(decision: TencentModerationDecision): string {
  const prefix = decision.action === 'ImageModeration' ? '腾讯云图片' : '腾讯云文本';
  const labelName =
    (decision.label && TENCENT_LABEL_MAP[decision.label]) || decision.label || decision.suggestion;
  const detail = decision.keywords
    ? decision.keywords
    : decision.subLabel
      ? `${decision.subLabel}${decision.score !== null ? ` (${Math.round(decision.score)}%)` : ''}`
      : decision.score !== null
        ? `${decision.label || decision.suggestion} (${Math.round(decision.score)}%)`
        : decision.label || decision.suggestion;
  return `[${prefix}·${labelName}] ${detail}`.slice(0, 120);
}
