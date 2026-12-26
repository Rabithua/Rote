import { SignJWT } from 'jose';
import { isBuiltinLexiconCategory } from '../moderation/lexicon';
import {
  maskContentModerationSecretsForAdmin,
  maskOAuthSecretsForAdmin,
  maskPhoneVerificationSecretsForAdmin,
} from './adminSecrets';
import type {
  BuiltinLexiconCategory,
  ModerationFailurePolicy,
  SecurityConfig,
  SecuritySettings,
  SecuritySettingsUpdate,
  TencentBlockSuggestion,
  TencentContentModerationConfig,
} from '../types/config';

const signingKeys = ['jwtSecret', 'jwtRefreshSecret', 'sessionSecret'] as const;
const editableFields = [
  'jwtAccessExpiry',
  'jwtRefreshExpiry',
  'requireCertifiedUserForExplore',
  'requireVerifiedEmailForExplore',
  'allowCustomReactions',
  'contentModeration',
  'phoneVerification',
  'oauth',
  'passkey',
] as const;

export class SecuritySettingsError extends Error {
  constructor(
    public readonly code: 'security_signing_keys_not_editable' | 'security_settings_invalid',
    public readonly status: 400 | 403
  ) {
    super(code);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(): never {
  throw new SecuritySettingsError('security_settings_invalid', 400);
}

export function readSecuritySettings(config: unknown): SecuritySettings {
  if (!isRecord(config)) return {} as SecuritySettings;
  const settings = Object.fromEntries(
    editableFields
      .filter((field) => Object.prototype.hasOwnProperty.call(config, field))
      .map((field) => [field, config[field]])
  ) as SecuritySettings;
  // 次要管理员永远收不到真实的 OAuth 凭据材料（与签名密钥同一边界）
  const oauth = maskOAuthSecretsForAdmin(settings.oauth as Record<string, any> | undefined | null);
  if (oauth !== undefined && oauth !== null) {
    settings.oauth = oauth as SecuritySettings['oauth'];
  }
  const phoneVerification = maskPhoneVerificationSecretsForAdmin(
    settings.phoneVerification as Record<string, any> | undefined | null
  );
  if (phoneVerification !== undefined && phoneVerification !== null) {
    settings.phoneVerification = phoneVerification as SecuritySettings['phoneVerification'];
  }
  const contentModeration = maskContentModerationSecretsForAdmin(
    settings.contentModeration as Record<string, any> | undefined | null
  );
  if (contentModeration !== undefined && contentModeration !== null) {
    settings.contentModeration = contentModeration as SecuritySettings['contentModeration'];
  }
  return settings;
}

export function parseSecuritySettingsUpdate(value: unknown): SecuritySettingsUpdate {
  if (!isRecord(value)) return invalid();
  if (signingKeys.some((key) => Object.prototype.hasOwnProperty.call(value, key))) {
    throw new SecuritySettingsError('security_signing_keys_not_editable', 403);
  }
  if (
    Object.keys(value).some(
      (key) => !editableFields.includes(key as (typeof editableFields)[number])
    )
  ) {
    return invalid();
  }
  for (const field of ['jwtAccessExpiry', 'jwtRefreshExpiry'] as const) {
    if (!Object.prototype.hasOwnProperty.call(value, field)) continue;
    if (typeof value[field] !== 'string' || !value[field]) return invalid();
    try {
      new SignJWT({}).setExpirationTime(value[field]);
    } catch {
      return invalid();
    }
  }
  for (const field of [
    'requireCertifiedUserForExplore',
    'requireVerifiedEmailForExplore',
    'allowCustomReactions',
  ] as const) {
    if (Object.prototype.hasOwnProperty.call(value, field) && typeof value[field] !== 'boolean')
      return invalid();
  }
  if (Object.prototype.hasOwnProperty.call(value, 'contentModeration')) {
    const cm = value.contentModeration;
    if (!isRecord(cm)) return invalid();
    const allowedCmKeys = new Set([
      'enabled',
      'builtinCategories',
      'blockWords',
      'allowWords',
      'checkPublicNotes',
      'checkProfile',
      'checkReactions',
      'checkImages',
      'tencent',
    ]);
    if (Object.keys(cm).some((key) => !allowedCmKeys.has(key))) return invalid();
    for (const flag of ['enabled', 'checkPublicNotes', 'checkProfile', 'checkReactions'] as const) {
      if (typeof cm[flag] !== 'boolean') return invalid();
    }
    if (cm.checkImages !== undefined && typeof cm.checkImages !== 'boolean') return invalid();
    if (!Array.isArray(cm.blockWords) || cm.blockWords.length > 2000) return invalid();
    const normalizedWords: string[] = [];
    const seen = new Set<string>();
    for (const raw of cm.blockWords) {
      if (typeof raw !== 'string') return invalid();
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (trimmed.length > 100) return invalid();
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        normalizedWords.push(trimmed);
      }
    }

    let normalizedBuiltinCategories: BuiltinLexiconCategory[] | undefined;
    if (Object.prototype.hasOwnProperty.call(cm, 'builtinCategories')) {
      if (!Array.isArray(cm.builtinCategories)) return invalid();
      const catSet = new Set<BuiltinLexiconCategory>();
      for (const raw of cm.builtinCategories) {
        if (!isBuiltinLexiconCategory(raw)) return invalid();
        catSet.add(raw);
      }
      normalizedBuiltinCategories = Array.from(catSet);
    }

    let normalizedAllowWords: string[] | undefined;
    if (Object.prototype.hasOwnProperty.call(cm, 'allowWords')) {
      if (!Array.isArray(cm.allowWords) || cm.allowWords.length > 1000) return invalid();
      normalizedAllowWords = [];
      const seenAllow = new Set<string>();
      for (const raw of cm.allowWords) {
        if (typeof raw !== 'string') return invalid();
        const trimmed = raw.trim();
        if (!trimmed) continue;
        if (trimmed.length > 100) return invalid();
        const key = trimmed.toLowerCase();
        if (!seenAllow.has(key)) {
          seenAllow.add(key);
          normalizedAllowWords.push(trimmed);
        }
      }
    }

    let normalizedTencent: TencentContentModerationConfig | undefined;
    if (Object.prototype.hasOwnProperty.call(cm, 'tencent')) {
      const tencent = cm.tencent;
      if (!isRecord(tencent)) return invalid();
      const allowedTencentKeys = new Set([
        'enabled',
        'secretId',
        'secretKey',
        'region',
        'tmsEndpoint',
        'imsEndpoint',
        'timeoutMs',
        'blockSuggestion',
        'failurePolicy',
        'textBizType',
        'imageBizType',
      ]);
      if (Object.keys(tencent).some((key) => !allowedTencentKeys.has(key))) return invalid();
      if (typeof tencent.enabled !== 'boolean') return invalid();
      for (const field of [
        'secretId',
        'secretKey',
        'region',
        'tmsEndpoint',
        'imsEndpoint',
        'textBizType',
        'imageBizType',
      ] as const) {
        if (tencent[field] !== undefined) {
          if (typeof tencent[field] !== 'string' || tencent[field].length > 256) return invalid();
        }
      }
      for (const epField of ['tmsEndpoint', 'imsEndpoint'] as const) {
        if (typeof tencent[epField] === 'string' && tencent[epField].trim()) {
          try {
            const parsedUrl = new URL(tencent[epField].trim());
            if (parsedUrl.protocol !== 'https:') return invalid();
          } catch {
            return invalid();
          }
        }
      }
      if (
        tencent.timeoutMs !== undefined &&
        (typeof tencent.timeoutMs !== 'number' ||
          !Number.isInteger(tencent.timeoutMs) ||
          tencent.timeoutMs < 1000 ||
          tencent.timeoutMs > 30_000)
      ) {
        return invalid();
      }
      if (
        tencent.blockSuggestion !== undefined &&
        tencent.blockSuggestion !== 'Block' &&
        tencent.blockSuggestion !== 'Review'
      ) {
        return invalid();
      }
      if (
        tencent.failurePolicy !== undefined &&
        tencent.failurePolicy !== 'fail_open' &&
        tencent.failurePolicy !== 'fail_closed'
      ) {
        return invalid();
      }

      normalizedTencent = {
        enabled: tencent.enabled,
        ...(typeof tencent.secretId === 'string' ? { secretId: tencent.secretId.trim() } : {}),
        ...(typeof tencent.secretKey === 'string' ? { secretKey: tencent.secretKey.trim() } : {}),
        ...(typeof tencent.region === 'string' ? { region: tencent.region.trim() } : {}),
        ...(typeof tencent.tmsEndpoint === 'string'
          ? { tmsEndpoint: tencent.tmsEndpoint.trim() }
          : {}),
        ...(typeof tencent.imsEndpoint === 'string'
          ? { imsEndpoint: tencent.imsEndpoint.trim() }
          : {}),
        ...(typeof tencent.timeoutMs === 'number' ? { timeoutMs: tencent.timeoutMs } : {}),
        ...(tencent.blockSuggestion !== undefined
          ? { blockSuggestion: tencent.blockSuggestion as TencentBlockSuggestion }
          : {}),
        ...(tencent.failurePolicy !== undefined
          ? { failurePolicy: tencent.failurePolicy as ModerationFailurePolicy }
          : {}),
        ...(typeof tencent.textBizType === 'string'
          ? { textBizType: tencent.textBizType.trim() }
          : {}),
        ...(typeof tencent.imageBizType === 'string'
          ? { imageBizType: tencent.imageBizType.trim() }
          : {}),
      };
    }

    value.contentModeration = {
      enabled: cm.enabled,
      ...(normalizedBuiltinCategories !== undefined
        ? { builtinCategories: normalizedBuiltinCategories }
        : {}),
      blockWords: normalizedWords,
      ...(normalizedAllowWords !== undefined ? { allowWords: normalizedAllowWords } : {}),
      checkPublicNotes: cm.checkPublicNotes,
      checkProfile: cm.checkProfile,
      checkReactions: cm.checkReactions,
      ...(cm.checkImages !== undefined ? { checkImages: cm.checkImages } : {}),
      ...(normalizedTencent !== undefined ? { tencent: normalizedTencent } : {}),
    };
  }
  if (
    Object.prototype.hasOwnProperty.call(value, 'requireCertifiedUserForExplore') &&
    Object.prototype.hasOwnProperty.call(value, 'requireVerifiedEmailForExplore') &&
    value.requireCertifiedUserForExplore !== value.requireVerifiedEmailForExplore
  )
    return invalid();
  if (Object.prototype.hasOwnProperty.call(value, 'phoneVerification')) {
    const pv = value.phoneVerification;
    if (!isRecord(pv)) return invalid();
    const allowedPvKeys = new Set([
      'enabled',
      'mode',
      'accessKeyId',
      'accessKeySecret',
      'schemeCode',
      'endpoint',
      'signName',
      'templateCode',
      'smsValidMinutes',
      'smsIntervalSeconds',
      'codeLength',
    ]);
    if (Object.keys(pv).some((key) => !allowedPvKeys.has(key))) return invalid();
    if (typeof pv.enabled !== 'boolean') return invalid();
    if (pv.mode !== undefined && pv.mode !== 'cn_only' && pv.mode !== 'always') return invalid();
    for (const field of [
      'accessKeyId',
      'accessKeySecret',
      'schemeCode',
      'endpoint',
      'signName',
      'templateCode',
    ] as const) {
      if (pv[field] !== undefined && typeof pv[field] !== 'string') return invalid();
    }
    if (typeof pv.endpoint === 'string' && pv.endpoint.trim()) {
      try {
        const parsedUrl = new URL(pv.endpoint.trim());
        if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return invalid();
      } catch {
        return invalid();
      }
    }
    if (
      pv.smsValidMinutes !== undefined &&
      (typeof pv.smsValidMinutes !== 'number' ||
        !Number.isInteger(pv.smsValidMinutes) ||
        pv.smsValidMinutes < 1 ||
        pv.smsValidMinutes > 30)
    ) {
      return invalid();
    }
    if (
      pv.smsIntervalSeconds !== undefined &&
      (typeof pv.smsIntervalSeconds !== 'number' ||
        !Number.isInteger(pv.smsIntervalSeconds) ||
        pv.smsIntervalSeconds < 30 ||
        pv.smsIntervalSeconds > 300)
    ) {
      return invalid();
    }
    if (
      pv.codeLength !== undefined &&
      (typeof pv.codeLength !== 'number' ||
        !Number.isInteger(pv.codeLength) ||
        pv.codeLength < 4 ||
        pv.codeLength > 8)
    ) {
      return invalid();
    }
  }
  if (Object.prototype.hasOwnProperty.call(value, 'oauth')) {
    if (!isRecord(value.oauth) || typeof value.oauth.enabled !== 'boolean') return invalid();
    if (
      Object.prototype.hasOwnProperty.call(value.oauth, 'providers') &&
      !isRecord(value.oauth.providers)
    )
      return invalid();
  }
  if (Object.prototype.hasOwnProperty.call(value, 'passkey')) {
    if (!isRecord(value.passkey)) return invalid();
    for (const [field, entry] of Object.entries(value.passkey)) {
      if (
        field === 'enabled'
          ? typeof entry !== 'boolean'
          : !['rpId', 'rpName', 'origin'].includes(field) || typeof entry !== 'string'
      ) {
        return invalid();
      }
    }
  }
  return value as SecuritySettingsUpdate;
}

export function mergeSecuritySettings(
  existing: SecurityConfig,
  update: SecuritySettingsUpdate
): SecurityConfig {
  const merged = { ...existing };
  for (const [key, value] of Object.entries(update)) {
    if (value !== undefined) {
      (merged as Record<string, unknown>)[key] = value;
    }
  }
  // Keep the released alias synchronized when either client spelling is submitted.
  if (
    update.requireCertifiedUserForExplore !== undefined ||
    update.requireVerifiedEmailForExplore !== undefined
  ) {
    merged.requireCertifiedUserForExplore =
      update.requireCertifiedUserForExplore ?? update.requireVerifiedEmailForExplore;
    delete merged.requireVerifiedEmailForExplore;
  }
  return merged;
}

export async function validateSecuritySettings(config: SecurityConfig): Promise<void> {
  if (!config.oauth?.enabled || !config.oauth.providers) return;
  const { oauthProviderRegistry } = await import('../utils/oauth/providers');
  for (const [provider, providerConfig] of Object.entries(config.oauth.providers)) {
    if (!providerConfig?.enabled) continue;
    try {
      await oauthProviderRegistry.validateProviderConfig(provider, providerConfig);
      new URL(providerConfig.callbackUrl);
    } catch {
      throw new SecuritySettingsError('security_settings_invalid', 400);
    }
  }
}
