import { Hono } from 'hono';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuthenticationPolicyError } from '../authentication/policy';
import { users, type User } from '../drizzle/schema';
import { authenticateJWT, optionalJWT } from '../middleware/jwtAuth';
import { assertContentAllowed } from '../moderation/service';
import type { HonoContext, HonoVariables } from '../types/hono';
import db from '../utils/drizzle';
import { createResponse, getClientIp } from '../utils/main';
import {
  checkSmsVerifyCode,
  getCarrierSdkInfo,
  getMobileByOneTapToken,
  sendSmsVerifyCode,
  verifyCarrierMobile,
} from './aliyunDypns';
import { getPhoneVerificationConfig } from './config';
import { PhoneVerificationError } from './errors';
import {
  authenticateWithVerifiedPhone,
  bindPhoneToAccount,
  registerAccountWithVerifiedPhone,
} from './phoneAuth';
import { requiresPhoneVerificationForRequest } from './region';
import {
  hashPhone,
  issuePhoneVerifyToken,
  maskPhone,
  normalizeCnPhone,
  verifyPhoneVerifyToken,
} from './tokens';

const smsSendIpLimiter = new RateLimiterMemory({ points: 10, duration: 60 * 60 });
const smsSendPhoneLimiter = new RateLimiterMemory({ points: 1, duration: 60 });
const smsSendPhoneHourlyLimiter = new RateLimiterMemory({ points: 5, duration: 60 * 60 });
const smsVerifyIpLimiter = new RateLimiterMemory({ points: 30, duration: 15 * 60 });
const smsVerifyPhoneLimiter = new RateLimiterMemory({ points: 8, duration: 15 * 60 });
const carrierVerifyIpLimiter = new RateLimiterMemory({ points: 20, duration: 15 * 60 });

const intentSchema = z.enum(['register', 'login', 'bind']).optional();

const carrierVerifyBodyZod = z.object({
  phoneNumber: z.string().min(1, 'Phone number is required').max(32),
  accessCode: z.string().min(1, 'Access code is required').max(4096),
  intent: intentSchema,
});

const oneTapVerifyBodyZod = z.object({
  accessToken: z.string().min(1, 'Access token is required').max(8192),
  intent: intentSchema,
});

const smsSendBodyZod = z.object({
  phoneNumber: z.string().min(1, 'Phone number is required').max(32),
  intent: intentSchema,
});

const smsVerifyBodyZod = z.object({
  phoneNumber: z.string().min(1, 'Phone number is required').max(32),
  code: z
    .string()
    .trim()
    .regex(/^\d{4,8}$/, '验证码格式不正确'),
  intent: intentSchema,
});

const phoneAuthenticateBodyZod = z.object({
  phoneVerifyToken: z.string().min(1, 'Phone verification token is required').max(2048),
});

const phoneRegisterBodyZod = z.object({
  phoneVerifyToken: z.string().min(1, 'Phone verification token is required').max(2048),
  username: z.string().min(1, 'Username is required').max(20),
});

async function consumeOrRateLimit(limiter: RateLimiterMemory, key: string, message: string) {
  try {
    await limiter.consume(key);
  } catch {
    throw new PhoneVerificationError('phone_rate_limited', message, 429);
  }
}

async function assertPhoneAvailable(phoneHash: string, currentUserId?: string) {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.phoneHash, phoneHash))
    .limit(1);
  if (existing) {
    if (currentUserId && existing.id === currentUserId) {
      throw new PhoneVerificationError(
        'phone_already_bound_to_self',
        '当前账号已绑定该手机号',
        409
      );
    }
    throw new PhoneVerificationError(
      'phone_already_registered',
      currentUserId ? '该手机号已绑定其他账号' : '该手机号已绑定其他账号，请直接登录',
      409
    );
  }
}

async function assertPhoneAvailableForIntent(
  c: HonoContext,
  phoneHash: string,
  intent: 'register' | 'login' | 'bind' | undefined
) {
  const resolvedIntent = intent ?? 'register';
  if (resolvedIntent === 'register') {
    await assertPhoneAvailable(phoneHash);
  } else if (resolvedIntent === 'bind') {
    const currentUser = c.get('user') as User | undefined;
    await assertPhoneAvailable(phoneHash, currentUser?.id);
  }
}

const phoneVerificationRouter = new Hono<{ Variables: HonoVariables }>();

phoneVerificationRouter.onError((error, c: HonoContext) => {
  if (error instanceof PhoneVerificationError) {
    return c.json(
      { ...createResponse(null, error.message, error.status), errorCode: error.code },
      error.status
    );
  }
  if (error instanceof AuthenticationPolicyError) {
    return c.json(
      { ...createResponse(null, error.message, error.status), errorCode: error.code },
      error.status
    );
  }
  throw error;
});

phoneVerificationRouter.get('/status', async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  const carrierSdkInfo =
    config.enabled && config.carrierEnabled ? await getCarrierSdkInfo(config) : null;
  return c.json(
    createResponse({
      enabled: config.enabled,
      loginEnabled: config.enabled,
      required: requiresPhoneVerificationForRequest(c),
      methods: {
        carrier: config.carrierEnabled && Boolean(carrierSdkInfo),
        sms: config.smsEnabled,
      },
      carrierSdkInfo: carrierSdkInfo ?? undefined,
      smsResendSeconds: config.smsIntervalSeconds,
      codeLength: config.codeLength,
    }),
    200
  );
});

phoneVerificationRouter.post('/verify/carrier', optionalJWT, async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled || !config.carrierEnabled) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      '本机号码校验未启用，请使用短信验证码',
      503
    );
  }

  const parsed = carrierVerifyBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError(
      'phone_number_invalid',
      parsed.error.issues[0]?.message || '请求参数无效',
      400
    );
  }

  await consumeOrRateLimit(carrierVerifyIpLimiter, getClientIp(c), '操作过于频繁，请稍后再试');

  const normalizedPhone = normalizeCnPhone(parsed.data.phoneNumber);
  const phoneHash = hashPhone(normalizedPhone, config.hashPepper);
  await assertPhoneAvailableForIntent(c, phoneHash, parsed.data.intent);

  const passed = await verifyCarrierMobile(config, {
    phoneNumber: normalizedPhone,
    accessCode: parsed.data.accessCode,
  });
  if (!passed) {
    throw new PhoneVerificationError(
      'phone_carrier_verify_failed',
      '当前号码与本机流量卡不一致，请改用短信验证码',
      400
    );
  }

  const issued = await issuePhoneVerifyToken({ normalizedPhone, method: 'carrier' });
  return c.json(
    createResponse({
      phoneVerifyToken: issued.token,
      phoneMasked: issued.phoneMasked,
      method: 'carrier',
      expiresIn: issued.expiresIn,
    }),
    200
  );
});

phoneVerificationRouter.post('/verify/one-tap', optionalJWT, async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled || !config.carrierEnabled) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      '本机号码一键登录未启用，请使用短信验证码',
      503
    );
  }

  const parsed = oneTapVerifyBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError(
      'phone_carrier_unavailable',
      parsed.error.issues[0]?.message || '请求参数无效',
      400
    );
  }

  await consumeOrRateLimit(carrierVerifyIpLimiter, getClientIp(c), '操作过于频繁，请稍后再试');

  const rawMobile = await getMobileByOneTapToken(config, {
    accessToken: parsed.data.accessToken,
  });
  const normalizedPhone = normalizeCnPhone(rawMobile);
  const phoneHash = hashPhone(normalizedPhone, config.hashPepper);
  await assertPhoneAvailableForIntent(c, phoneHash, parsed.data.intent);

  const issued = await issuePhoneVerifyToken({ normalizedPhone, method: 'carrier' });
  return c.json(
    createResponse({
      phoneVerifyToken: issued.token,
      phoneMasked: issued.phoneMasked,
      method: 'carrier',
      expiresIn: issued.expiresIn,
    }),
    200
  );
});

phoneVerificationRouter.post('/sms/send', optionalJWT, async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled || !config.smsEnabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '短信验证码服务未启用', 503);
  }

  const parsed = smsSendBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError(
      'phone_number_invalid',
      parsed.error.issues[0]?.message || '请输入有效的手机号',
      400
    );
  }

  const normalizedPhone = normalizeCnPhone(parsed.data.phoneNumber);
  const phoneHash = hashPhone(normalizedPhone, config.hashPepper);
  await assertPhoneAvailableForIntent(c, phoneHash, parsed.data.intent);

  await consumeOrRateLimit(smsSendIpLimiter, getClientIp(c), '请求过于频繁，请稍后再试');
  await consumeOrRateLimit(smsSendPhoneLimiter, phoneHash, '发送过于频繁，请稍后再试');
  await consumeOrRateLimit(
    smsSendPhoneHourlyLimiter,
    phoneHash,
    '该手机号获取验证码次数已达上限，请一小时后再试'
  );

  await sendSmsVerifyCode(config, { phoneNumber: normalizedPhone });
  return c.json(
    createResponse({
      phoneMasked: maskPhone(normalizedPhone),
      resendAfterSeconds: config.smsIntervalSeconds,
      codeLength: config.codeLength,
    }),
    200
  );
});

phoneVerificationRouter.post('/sms/verify', optionalJWT, async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled || !config.smsEnabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '短信验证码服务未启用', 503);
  }

  const parsed = smsVerifyBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError(
      'phone_sms_code_invalid',
      parsed.error.issues[0]?.message || '验证码格式不正确',
      400
    );
  }

  const normalizedPhone = normalizeCnPhone(parsed.data.phoneNumber);
  const phoneHash = hashPhone(normalizedPhone, config.hashPepper);

  await consumeOrRateLimit(smsVerifyIpLimiter, getClientIp(c), '尝试次数过多，请稍后再试');
  await consumeOrRateLimit(smsVerifyPhoneLimiter, phoneHash, '尝试次数过多，请稍后再试');

  const passed = await checkSmsVerifyCode(config, {
    phoneNumber: normalizedPhone,
    verifyCode: parsed.data.code,
  });
  if (!passed) {
    throw new PhoneVerificationError('phone_sms_code_invalid', '验证码错误或已过期', 400);
  }

  await assertPhoneAvailableForIntent(c, phoneHash, parsed.data.intent);

  const issued = await issuePhoneVerifyToken({ normalizedPhone, method: 'sms' });
  return c.json(
    createResponse({
      phoneVerifyToken: issued.token,
      phoneMasked: issued.phoneMasked,
      method: 'sms',
      expiresIn: issued.expiresIn,
    }),
    200
  );
});

phoneVerificationRouter.post('/authenticate', async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '手机号验证服务未启用', 503);
  }

  const parsed = phoneAuthenticateBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError('phone_verification_required', '请先完成手机号验证', 400);
  }

  const claims = await verifyPhoneVerifyToken(parsed.data.phoneVerifyToken);
  const result = await authenticateWithVerifiedPhone(claims);
  return c.json(
    createResponse(
      result.status === 'registration_required'
        ? { ...result, phoneVerifyToken: parsed.data.phoneVerifyToken }
        : result,
      result.status === 'authenticated' ? 'Login successful' : 'Registration required'
    ),
    200
  );
});

phoneVerificationRouter.post('/register', async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '手机号验证服务未启用', 503);
  }

  const parsed = phoneRegisterBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError(
      'phone_number_invalid',
      parsed.error.issues[0]?.message || '请求参数无效',
      400
    );
  }

  const claims = await verifyPhoneVerifyToken(parsed.data.phoneVerifyToken);
  await assertContentAllowed({
    scene: 'profile',
    texts: [parsed.data.username],
    ip: getClientIp(c),
  });

  const session = await registerAccountWithVerifiedPhone(claims, parsed.data.username);
  return c.json(createResponse(session, 'Registration successful'), 201);
});

phoneVerificationRouter.post('/bind', authenticateJWT, async (c: HonoContext) => {
  c.header('Cache-Control', 'no-store');
  const config = getPhoneVerificationConfig();
  if (!config.enabled) {
    throw new PhoneVerificationError('phone_verification_disabled', '手机号验证服务未启用', 503);
  }

  const parsed = phoneAuthenticateBodyZod.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new PhoneVerificationError('phone_verification_required', '请先完成手机号验证', 400);
  }

  const user = c.get('user') as User;
  const claims = await verifyPhoneVerifyToken(parsed.data.phoneVerifyToken);
  const result = await bindPhoneToAccount(user.id, claims);
  return c.json(createResponse(result, 'Phone number bound'), 200);
});

export default phoneVerificationRouter;
