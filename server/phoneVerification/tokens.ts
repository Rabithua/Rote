import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { getPhoneVerificationConfig } from './config';
import { PhoneVerificationError } from './errors';

export type PhoneVerifyMethod = 'carrier' | 'sms';

export interface VerifiedPhoneClaims {
  phoneHash: string;
  phoneMasked: string;
  method: PhoneVerifyMethod;
}

const PHONE_TOKEN_ISSUER = 'rote-phone-verify';
const PHONE_TOKEN_TYPE = 'phone_verify';
const PHONE_TOKEN_EXPIRY = '15m';
export const PHONE_TOKEN_TTL_SECONDS = 15 * 60;

export function normalizeCnPhone(raw: string): string {
  const compact = raw.replace(/[\s\-()]/g, '');
  const withoutPrefix = compact.startsWith('+86')
    ? compact.slice(3)
    : compact.startsWith('0086')
      ? compact.slice(4)
      : compact.startsWith('86') && compact.length === 13
        ? compact.slice(2)
        : compact;

  if (!/^1[3-9]\d{9}$/.test(withoutPrefix)) {
    throw new PhoneVerificationError('phone_number_invalid', '请输入有效的中国大陆手机号', 400);
  }
  return withoutPrefix;
}

export function maskPhone(normalizedPhone: string): string {
  if (normalizedPhone.length !== 11) return '***';
  return `${normalizedPhone.slice(0, 3)}****${normalizedPhone.slice(-4)}`;
}

export function hashPhone(normalizedPhone: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(`cn:${normalizedPhone}`).digest('hex');
}

export async function issuePhoneVerifyToken(params: {
  normalizedPhone: string;
  method: PhoneVerifyMethod;
}): Promise<{ token: string; phoneMasked: string; phoneHash: string; expiresIn: number }> {
  const config = getPhoneVerificationConfig();
  if (!config.tokenSecret || !config.hashPepper) {
    throw new PhoneVerificationError('phone_verification_disabled', '手机号验证服务未配置', 503);
  }

  const phoneMasked = maskPhone(params.normalizedPhone);
  const phoneHash = hashPhone(params.normalizedPhone, config.hashPepper);
  const secret = new TextEncoder().encode(config.tokenSecret);
  const token = await new SignJWT({
    typ: PHONE_TOKEN_TYPE,
    phoneHash,
    phoneMasked,
    method: params.method,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(PHONE_TOKEN_ISSUER)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(PHONE_TOKEN_EXPIRY)
    .sign(secret);

  return { token, phoneMasked, phoneHash, expiresIn: PHONE_TOKEN_TTL_SECONDS };
}

export async function verifyPhoneVerifyToken(token: unknown): Promise<VerifiedPhoneClaims> {
  if (typeof token !== 'string' || !token.trim()) {
    throw new PhoneVerificationError('phone_verification_required', '请先完成手机号验证', 400);
  }

  const config = getPhoneVerificationConfig();
  if (!config.tokenSecret) {
    throw new PhoneVerificationError('phone_verification_disabled', '手机号验证服务未配置', 503);
  }

  try {
    const secret = new TextEncoder().encode(config.tokenSecret);
    const { payload } = await jwtVerify(token.trim(), secret, { issuer: PHONE_TOKEN_ISSUER });
    if (
      payload.typ !== PHONE_TOKEN_TYPE ||
      typeof payload.phoneHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(payload.phoneHash) ||
      typeof payload.phoneMasked !== 'string' ||
      (payload.method !== 'carrier' && payload.method !== 'sms')
    ) {
      throw new Error('Invalid claims');
    }

    return {
      phoneHash: payload.phoneHash,
      phoneMasked: payload.phoneMasked,
      method: payload.method,
    };
  } catch {
    throw new PhoneVerificationError(
      'phone_verification_invalid_token',
      '手机号验证已失效，请重新验证',
      401
    );
  }
}
