import { describe, expect, it } from 'bun:test';
import { hasRemainingLoginMethod } from '../authentication/loginMethods';
import {
  maskPhoneVerificationSecretsForAdmin,
  phoneVerificationCredentialChanges,
  resolveMaskedPhoneVerificationSecrets,
} from '../settings/adminSecrets';
import { parseSecuritySettingsUpdate, readSecuritySettings } from '../settings/securitySettings';
import { buildSignedRpcParams, percentEncode } from './aliyunDypns';
import { isChinaMainlandIp, parseIpv4ToUint32 } from './cnIp';
import { resolvePhoneVerificationConfig } from './config';
import { shouldRequirePhoneVerification } from './region';
import { hashPhone, maskPhone, normalizeCnPhone } from './tokens';

describe('phoneVerification helpers', () => {
  it('normalizes CN phone numbers and rejects invalid values', () => {
    expect(normalizeCnPhone('173 3713 1971')).toBe('17337131971');
    expect(normalizeCnPhone('+8617337131971')).toBe('17337131971');
    expect(normalizeCnPhone('86-173-3713-1971')).toBe('17337131971');
    expect(() => normalizeCnPhone('12345')).toThrow();
    expect(() => normalizeCnPhone('+14155550100')).toThrow();
  });

  it('masks and hashes normalized phones deterministically', () => {
    expect(maskPhone('17337131971')).toBe('173****1971');
    const a = hashPhone('17337131971', 'pepper-a');
    const b = hashPhone('17337131971', 'pepper-b');
    expect(a).toHaveLength(64);
    expect(a).not.toBe(b);
  });

  it('requires phone verification only for CHN storefront + CN IP in cn_only mode', () => {
    expect(
      shouldRequirePhoneVerification({
        enabled: true,
        mode: 'cn_only',
        storefront: 'CHN',
        ipCountry: 'CN',
      })
    ).toBe(true);
    expect(
      shouldRequirePhoneVerification({
        enabled: true,
        mode: 'cn_only',
        storefront: 'CHN',
        ipCountry: 'US',
      })
    ).toBe(false);
    expect(
      shouldRequirePhoneVerification({
        enabled: true,
        mode: 'cn_only',
        storefront: 'USA',
        ipCountry: 'CN',
      })
    ).toBe(false);
    expect(
      shouldRequirePhoneVerification({
        enabled: true,
        mode: 'cn_only',
        storefront: null,
        ipCountry: 'CN',
      })
    ).toBe(false);
    expect(
      shouldRequirePhoneVerification({
        enabled: false,
        mode: 'always',
        storefront: 'CHN',
        ipCountry: 'CN',
      })
    ).toBe(false);
    expect(
      shouldRequirePhoneVerification({
        enabled: true,
        mode: 'always',
        storefront: 'USA',
        ipCountry: 'US',
      })
    ).toBe(true);
  });

  it('percent-encodes and signs Aliyun RPC parameters deterministically', () => {
    expect(percentEncode('a b*~!')).toBe('a%20b%2A~%21');
    const params = buildSignedRpcParams({
      action: 'CheckSmsVerifyCode',
      actionParams: { CountryCode: '86', PhoneNumber: '17337131971', VerifyCode: '3297' },
      accessKeyId: 'test-key-id',
      accessKeySecret: 'test-secret',
      timestamp: '2026-12-25T13:39:25Z',
      nonce: 'fixed-nonce',
    });
    expect(params.get('Action')).toBe('CheckSmsVerifyCode');
    expect(params.get('SignatureMethod')).toBe('HMAC-SHA1');
    expect(params.get('Signature')).toBeTruthy();
    const again = buildSignedRpcParams({
      action: 'CheckSmsVerifyCode',
      actionParams: { CountryCode: '86', PhoneNumber: '17337131971', VerifyCode: '3297' },
      accessKeyId: 'test-key-id',
      accessKeySecret: 'test-secret',
      timestamp: '2026-12-25T13:39:25Z',
      nonce: 'fixed-nonce',
    });
    expect(params.get('Signature')).toBe(again.get('Signature'));
  });

  it('requires CN_COMPLIANCE_ENABLED=true and prefers admin security config over env fallback', () => {
    const disabledByDefault = resolvePhoneVerificationConfig(
      {
        enabled: true,
        mode: 'always',
        accessKeyId: 'db-ak',
        accessKeySecret: 'db-sk',
        schemeCode: 'FC220000013680347',
        signName: 'ExampleSign',
        templateCode: '100001',
      },
      'jwt-fallback-secret',
      {}
    );
    expect(disabledByDefault.enabled).toBe(false);
    expect(disabledByDefault.carrierEnabled).toBe(false);
    expect(disabledByDefault.smsEnabled).toBe(false);

    const resolved = resolvePhoneVerificationConfig(
      {
        enabled: true,
        mode: 'always',
        accessKeyId: 'db-ak',
        accessKeySecret: 'db-sk',
        schemeCode: 'FC220000013680347',
        signName: 'ExampleSign',
        templateCode: '100001',
        smsValidMinutes: 10,
        smsIntervalSeconds: 90,
        codeLength: 6,
      },
      'jwt-fallback-secret',
      {
        CN_COMPLIANCE_ENABLED: 'true',
        PHONE_VERIFICATION_ENABLED: 'false',
        ALIYUN_DYPNS_ACCESS_KEY_ID: 'env-ak',
        ALIYUN_DYPNS_ACCESS_KEY_SECRET: 'env-sk',
      }
    );
    expect(resolved.enabled).toBe(true);
    expect(resolved.mode).toBe('always');
    expect(resolved.accessKeyId).toBe('db-ak');
    expect(resolved.accessKeySecret).toBe('db-sk');
    expect(resolved.signName).toBe('ExampleSign');
    expect(resolved.codeLength).toBe(6);
    expect(resolved.tokenSecret).toBe('jwt-fallback-secret');

    const fallback = resolvePhoneVerificationConfig(undefined, 'jwt-fallback-secret', {
      CN_COMPLIANCE_ENABLED: 'true',
      PHONE_VERIFICATION_ENABLED: 'true',
      ALIYUN_DYPNS_ACCESS_KEY_ID: 'env-ak',
      ALIYUN_DYPNS_ACCESS_KEY_SECRET: 'env-sk',
    });
    expect(fallback.enabled).toBe(true);
    expect(fallback.accessKeyId).toBe('env-ak');
    expect(fallback.signName).toBe('');
    expect(fallback.smsEnabled).toBe(false);
    expect(fallback.mode).toBe('cn_only');

    const parsed = parseSecuritySettingsUpdate({
      phoneVerification: {
        enabled: true,
        mode: 'cn_only',
        accessKeyId: 'db-ak',
        accessKeySecret: '********',
        schemeCode: 'FC220000013680347',
        signName: 'ExampleSign',
        templateCode: '100001',
        smsValidMinutes: 5,
        smsIntervalSeconds: 60,
        codeLength: 4,
      },
    });
    expect(parsed.phoneVerification?.enabled).toBe(true);
    expect(maskPhoneVerificationSecretsForAdmin(parsed.phoneVerification)?.accessKeySecret).toBe(
      '********'
    );
    const existing = { phoneVerification: { accessKeyId: 'db-ak', accessKeySecret: 'real-sk' } };
    expect(phoneVerificationCredentialChanges(parsed.phoneVerification, existing)).toBe(false);
    expect(
      resolveMaskedPhoneVerificationSecrets(parsed.phoneVerification, existing)?.accessKeySecret
    ).toBe('real-sk');
    const redacted = readSecuritySettings(existing);
    expect(redacted.phoneVerification?.accessKeySecret).toBe('********');
  });

  it('detects China mainland IPv4 addresses offline without external calls', () => {
    expect(parseIpv4ToUint32('114.114.114.114')).toBe(0x72727272);
    expect(parseIpv4ToUint32('::ffff:223.5.5.5')).toBe(0xdf050505);
    expect(parseIpv4ToUint32('invalid')).toBeNull();
    // Well-known Mainland China public DNS / ISP IPs
    expect(isChinaMainlandIp('223.5.5.5')).toBe(true); // Aliyun DNS (CN)
    expect(isChinaMainlandIp('119.29.29.29')).toBe(true); // DNSPod (CN)
    expect(isChinaMainlandIp('::ffff:114.114.114.114')).toBe(true);
    // Well-known non-CN & private IPs
    expect(isChinaMainlandIp('8.8.8.8')).toBe(false);
    expect(isChinaMainlandIp('1.1.1.1')).toBe(false);
    expect(isChinaMainlandIp('127.0.0.1')).toBe(false);
    expect(isChinaMainlandIp('local')).toBe(false);
  });

  it('counts a verified phone number as a remaining login method', () => {
    expect(
      hasRemainingLoginMethod(
        { hasPassword: true, hasPhone: true, oauthProviders: [], passkeyIds: [] },
        { type: 'password' }
      )
    ).toBe(true);
    expect(
      hasRemainingLoginMethod(
        { hasPassword: false, hasPhone: true, oauthProviders: ['apple'], passkeyIds: [] },
        { type: 'oauth', provider: 'apple' }
      )
    ).toBe(true);
    expect(
      hasRemainingLoginMethod(
        { hasPassword: false, hasPhone: false, oauthProviders: ['apple'], passkeyIds: [] },
        { type: 'oauth', provider: 'apple' }
      )
    ).toBe(false);
  });
});
