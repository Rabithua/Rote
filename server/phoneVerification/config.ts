import { isCnComplianceEnabled } from '../compliance/config';
import type { PhoneVerificationSettings, SecurityConfig } from '../types/config';
import { getGlobalConfig } from '../utils/config';

export type PhoneVerificationMode = 'cn_only' | 'always';

export interface PhoneVerificationConfig {
  enabled: boolean;
  mode: PhoneVerificationMode;
  accessKeyId: string;
  accessKeySecret: string;
  schemeCode: string;
  endpoint: string;
  signName: string;
  templateCode: string;
  smsValidMinutes: number;
  smsIntervalSeconds: number;
  codeLength: number;
  tokenSecret: string;
  hashPepper: string;
  carrierEnabled: boolean;
  smsEnabled: boolean;
}

function clampInt(
  value: number | string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim()
        ? Number.parseInt(value, 10)
        : Number.NaN;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

function nonEmptyString(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

export function resolvePhoneVerificationConfig(
  stored: PhoneVerificationSettings | undefined,
  jwtSecret: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): PhoneVerificationConfig {
  const accessKeyId = nonEmptyString(stored?.accessKeyId, env.ALIYUN_DYPNS_ACCESS_KEY_ID);
  const accessKeySecret = nonEmptyString(
    stored?.accessKeySecret,
    env.ALIYUN_DYPNS_ACCESS_KEY_SECRET
  );
  const schemeCode = nonEmptyString(stored?.schemeCode, env.ALIYUN_DYPNS_SCHEME_CODE);
  const endpoint = (
    nonEmptyString(stored?.endpoint, env.ALIYUN_DYPNS_ENDPOINT) || 'https://dypnsapi.aliyuncs.com'
  ).replace(/\/+$/, '');
  const signName = nonEmptyString(stored?.signName, env.ALIYUN_DYPNS_SIGN_NAME);
  const templateCode =
    nonEmptyString(stored?.templateCode, env.ALIYUN_DYPNS_TEMPLATE_CODE) || '100001';
  const smsValidMinutes = clampInt(
    stored?.smsValidMinutes ?? env.ALIYUN_DYPNS_SMS_VALID_MINUTES,
    5,
    1,
    30
  );
  const smsIntervalSeconds = clampInt(
    stored?.smsIntervalSeconds ?? env.ALIYUN_DYPNS_SMS_INTERVAL_SECONDS,
    60,
    30,
    300
  );
  const codeLength = clampInt(stored?.codeLength ?? env.ALIYUN_DYPNS_CODE_LENGTH, 4, 4, 8);
  const rawMode = (stored?.mode ?? env.PHONE_VERIFICATION_MODE?.trim().toLowerCase()) || 'cn_only';
  const mode: PhoneVerificationMode = rawMode === 'always' ? 'always' : 'cn_only';

  const tokenSecret = nonEmptyString(env.PHONE_VERIFICATION_TOKEN_SECRET, jwtSecret);
  const hashPepper = nonEmptyString(env.PHONE_VERIFICATION_HASH_PEPPER, tokenSecret);

  const flagEnabled =
    stored?.enabled !== undefined
      ? stored.enabled
      : env.PHONE_VERIFICATION_ENABLED?.trim().toLowerCase() === 'true';
  const hasCredentials = Boolean(accessKeyId && accessKeySecret);
  const enabled =
    isCnComplianceEnabled(env) && flagEnabled && hasCredentials && Boolean(tokenSecret);
  const carrierEnabled = enabled && Boolean(schemeCode);
  const smsEnabled = enabled && Boolean(signName && templateCode);

  return {
    enabled,
    mode,
    accessKeyId,
    accessKeySecret,
    schemeCode,
    endpoint,
    signName,
    templateCode,
    smsValidMinutes,
    smsIntervalSeconds,
    codeLength,
    tokenSecret,
    hashPepper,
    carrierEnabled,
    smsEnabled,
  };
}

export function getPhoneVerificationConfig(): PhoneVerificationConfig {
  const securityConfig = getGlobalConfig<SecurityConfig>('security');
  return resolvePhoneVerificationConfig(
    securityConfig?.phoneVerification,
    securityConfig?.jwtSecret,
    process.env
  );
}
