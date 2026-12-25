import crypto from 'node:crypto';
import type { PhoneVerificationConfig } from './config';
import { PhoneVerificationError } from './errors';

const DYPNS_API_VERSION = '2017-05-25';
const DYPNS_TIMEOUT_MS = 10_000;

export function percentEncode(value: string): string {
  return encodeURIComponent(value)
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~')
    .replace(/[!'()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function buildSignedRpcParams(params: {
  action: string;
  actionParams: Record<string, string | number | undefined>;
  accessKeyId: string;
  accessKeySecret: string;
  timestamp?: string;
  nonce?: string;
}): URLSearchParams {
  const query: Record<string, string> = {
    AccessKeyId: params.accessKeyId,
    Action: params.action,
    Format: 'JSON',
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: params.nonce ?? crypto.randomUUID(),
    SignatureVersion: '1.0',
    Timestamp: params.timestamp ?? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: DYPNS_API_VERSION,
  };

  for (const [key, value] of Object.entries(params.actionParams)) {
    if (value !== undefined && value !== '') {
      query[key] = String(value);
    }
  }

  const canonicalizedQuery = Object.keys(query)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(query[key])}`)
    .join('&');

  const stringToSign = `POST&${percentEncode('/')}&${percentEncode(canonicalizedQuery)}`;
  const signature = crypto
    .createHmac('sha1', `${params.accessKeySecret}&`)
    .update(stringToSign)
    .digest('base64');

  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    body.set(key, value);
  }
  body.set('Signature', signature);
  return body;
}

interface AliyunDypnsEnvelope {
  Code?: string;
  Message?: string;
  Success?: boolean;
  RequestId?: string;
  GateVerifyResultDTO?: {
    VerifyResult?: string;
    VerifyId?: string;
  };
  GetMobileResultDTO?: {
    Mobile?: string;
  };
  SchemeQueryResultDTO?: {
    AppEncryptInfo?: string;
  };
  Model?: {
    VerifyResult?: string;
    BizId?: string;
  };
}

const SCHEME_CACHE_TTL_MS = 60 * 60 * 1000;
const schemeSecretCache = new Map<string, { value: string; expiresAt: number }>();
const schemeSecretInFlight = new Map<string, Promise<string | null>>();

async function callAliyunDypns(
  config: PhoneVerificationConfig,
  action: string,
  actionParams: Record<string, string | number | undefined>
): Promise<AliyunDypnsEnvelope> {
  const body = buildSignedRpcParams({
    action,
    actionParams,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DYPNS_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.endpoint}/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      },
      body: body.toString(),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as AliyunDypnsEnvelope;
    if (!response.ok) {
      throw new PhoneVerificationError(
        action === 'VerifyMobile' || action === 'GetMobile'
          ? 'phone_carrier_unavailable'
          : 'phone_sms_send_failed',
        payload.Message || `验证服务暂不可用 (${response.status})`,
        502
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof PhoneVerificationError) throw error;
    throw new PhoneVerificationError(
      action === 'VerifyMobile' || action === 'GetMobile'
        ? 'phone_carrier_unavailable'
        : 'phone_sms_send_failed',
      '验证服务连接失败，请稍后重试',
      502
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyCarrierMobile(
  config: PhoneVerificationConfig,
  params: { phoneNumber: string; accessCode: string; outId?: string }
): Promise<boolean> {
  if (!config.carrierEnabled) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      '本机号码校验未启用，请使用短信验证码',
      503
    );
  }
  const result = await callAliyunDypns(config, 'VerifyMobile', {
    PhoneNumber: params.phoneNumber,
    AccessCode: params.accessCode,
    OutId: params.outId,
  });

  if (result.Code !== 'OK') {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      result.Message || '本机号码校验失败，请改用短信验证码',
      502
    );
  }
  return result.GateVerifyResultDTO?.VerifyResult === 'PASS';
}

export async function getMobileByOneTapToken(
  config: PhoneVerificationConfig,
  params: { accessToken: string; outId?: string }
): Promise<string> {
  if (!config.carrierEnabled) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      '本机号码一键登录未启用，请使用短信验证码',
      503
    );
  }
  const result = await callAliyunDypns(config, 'GetMobile', {
    AccessToken: params.accessToken,
    OutId: params.outId,
  });
  const mobile = result.GetMobileResultDTO?.Mobile?.trim();
  if (result.Code !== 'OK' || !mobile) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      result.Message || '本机号码一键登录失败，请改用短信验证码',
      502
    );
  }
  return mobile;
}

export async function sendSmsVerifyCode(
  config: PhoneVerificationConfig,
  params: { phoneNumber: string; outId?: string }
): Promise<void> {
  if (!config.smsEnabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '短信验证码服务未启用', 503);
  }

  const result = await callAliyunDypns(config, 'SendSmsVerifyCode', {
    CountryCode: '86',
    PhoneNumber: params.phoneNumber,
    SignName: config.signName,
    TemplateCode: config.templateCode,
    TemplateParam: JSON.stringify({ code: '##code##', min: String(config.smsValidMinutes) }),
    CodeLength: config.codeLength,
    CodeType: 1,
    ValidTime: config.smsValidMinutes * 60,
    Interval: config.smsIntervalSeconds,
    AutoRetry: 1,
    OutId: params.outId,
  });

  if (result.Code !== 'OK' || result.Success === false) {
    if (result.Code === 'biz.FREQUENCY' || result.Code === 'isv.BUSINESS_LIMIT_CONTROL') {
      throw new PhoneVerificationError('phone_rate_limited', '发送过于频繁，请稍后再试', 429);
    }
    throw new PhoneVerificationError(
      'phone_sms_send_failed',
      result.Message || '验证码发送失败，请稍后重试',
      502
    );
  }
}

export async function checkSmsVerifyCode(
  config: PhoneVerificationConfig,
  params: { phoneNumber: string; verifyCode: string; outId?: string }
): Promise<boolean> {
  if (!config.smsEnabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '短信验证码服务未启用', 503);
  }

  const result = await callAliyunDypns(config, 'CheckSmsVerifyCode', {
    CountryCode: '86',
    PhoneNumber: params.phoneNumber,
    VerifyCode: params.verifyCode,
    OutId: params.outId,
  });

  if (result.Code !== 'OK') {
    return false;
  }
  return result.Model?.VerifyResult === 'PASS';
}

export async function getCarrierSdkInfo(config: PhoneVerificationConfig): Promise<string | null> {
  if (!config.enabled || !config.carrierEnabled || !config.schemeCode) {
    return null;
  }

  const cacheKey = `${config.endpoint}|${config.accessKeyId}|${config.schemeCode}`;
  const cached = schemeSecretCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const existing = schemeSecretInFlight.get(cacheKey);
  if (existing) {
    return existing;
  }

  const task = (async () => {
    try {
      const result = await callAliyunDypns(config, 'DescribeVerifyScheme', {
        SchemeCode: config.schemeCode,
      });
      const appEncryptInfo = result.SchemeQueryResultDTO?.AppEncryptInfo?.trim();
      if (result.Code === 'OK' && appEncryptInfo) {
        schemeSecretCache.set(cacheKey, {
          value: appEncryptInfo,
          expiresAt: Date.now() + SCHEME_CACHE_TTL_MS,
        });
        return appEncryptInfo;
      }
      return null;
    } catch {
      return null;
    } finally {
      schemeSecretInFlight.delete(cacheKey);
    }
  })();

  schemeSecretInFlight.set(cacheKey, task);
  return task;
}
