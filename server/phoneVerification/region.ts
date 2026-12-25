import type { HonoContext } from '../types/hono';
import { getClientIp } from '../utils/main';
import { isChinaMainlandIp } from './cnIp';
import { getPhoneVerificationConfig, type PhoneVerificationMode } from './config';

export interface RegionEvaluationInput {
  enabled: boolean;
  mode: PhoneVerificationMode;
  storefront?: string | null;
  ipCountry?: string | null;
}

export function normalizeStorefront(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(trimmed) ? trimmed : null;
}

export function normalizeIpCountry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toUpperCase();
  if (!trimmed || trimmed === 'XX' || trimmed === 'T1') return null;
  return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null;
}

export function shouldRequirePhoneVerification(input: RegionEvaluationInput): boolean {
  if (!input.enabled) return false;
  if (input.mode === 'always') return true;
  const storefront = normalizeStorefront(input.storefront);
  const ipCountry = normalizeIpCountry(input.ipCountry);
  return storefront === 'CHN' && ipCountry === 'CN';
}

export function readRequestStorefront(c: HonoContext, bodyStorefront?: unknown): string | null {
  return (
    normalizeStorefront(bodyStorefront) ||
    normalizeStorefront(c.req.header('x-app-storefront')) ||
    null
  );
}

export function readRequestIpCountry(c: HonoContext): string | null {
  const candidates = [
    c.req.header('cf-ipcountry'),
    c.req.header('x-vercel-ip-country'),
    c.req.header('x-country-code'),
    c.req.header('x-geoip-country'),
  ];
  for (const candidate of candidates) {
    const normalized = normalizeIpCountry(candidate);
    if (normalized) return normalized;
  }
  return isChinaMainlandIp(getClientIp(c)) ? 'CN' : null;
}

export function requiresPhoneVerificationForRequest(
  c: HonoContext,
  bodyStorefront?: unknown
): boolean {
  const config = getPhoneVerificationConfig();
  return shouldRequirePhoneVerification({
    enabled: config.enabled,
    mode: config.mode,
    storefront: readRequestStorefront(c, bodyStorefront),
    ipCountry: readRequestIpCountry(c),
  });
}
