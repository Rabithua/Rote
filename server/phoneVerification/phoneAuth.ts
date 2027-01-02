import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  AuthenticationPolicyError,
  readAuthenticationPolicy,
  requireAccountRegistration,
} from '../authentication/policy';
import { users } from '../drizzle/schema';
import { notifyUserRegistered } from '../utils/adminHooks';
import { trackBackgroundTask } from '../utils/backgroundTask';
import db from '../utils/drizzle';
import { generateAccessToken, generateRefreshToken } from '../utils/jwt';
import { sanitizeUserData } from '../utils/main';
import { UsernameZod } from '../utils/zod';
import { PhoneVerificationError } from './errors';
import type { VerifiedPhoneClaims } from './tokens';

function buildSuggestedUsername(phoneMasked: string): string {
  const suffix = phoneMasked.slice(-4).replace(/[^0-9]/g, '');
  if (suffix.length === 4) {
    return `user_${suffix}`;
  }
  return `user_${randomBytes(3).toString('hex')}`;
}

function isUniqueConstraint(error: unknown, keyword?: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: string; constraint_name?: string; cause?: unknown };
  if (record.code === '23505') {
    if (!keyword) return true;
    return typeof record.constraint_name === 'string' && record.constraint_name.includes(keyword);
  }
  return record.cause ? isUniqueConstraint(record.cause, keyword) : false;
}

export async function authenticateWithVerifiedPhone(claims: VerifiedPhoneClaims) {
  const [existingUser] = await db
    .select()
    .from(users)
    .where(eq(users.phoneHash, claims.phoneHash))
    .limit(1);

  if (existingUser) {
    if (existingUser.accountType === 'bot') {
      throw new PhoneVerificationError('bot_login_not_allowed', 'bot_login_not_allowed', 403);
    }
    const payload = { userId: existingUser.id, username: existingUser.username };
    const [accessToken, refreshToken] = await Promise.all([
      generateAccessToken(payload),
      generateRefreshToken(payload),
    ]);
    return {
      status: 'authenticated' as const,
      user: { ...sanitizeUserData(existingUser), email: existingUser.email ?? '' },
      accessToken,
      refreshToken,
    };
  }

  const policy = await db.transaction(readAuthenticationPolicy);
  requireAccountRegistration(policy);

  return {
    status: 'registration_required' as const,
    phoneMasked: claims.phoneMasked,
    suggestedUsername: buildSuggestedUsername(claims.phoneMasked),
  };
}

export async function registerAccountWithVerifiedPhone(
  claims: VerifiedPhoneClaims,
  rawUsername: unknown
) {
  const parsedUsername = UsernameZod.safeParse(rawUsername);
  if (!parsedUsername.success) {
    throw new PhoneVerificationError(
      'phone_number_invalid',
      parsedUsername.error.issues[0]?.message || '用户名格式不正确',
      400
    );
  }

  let createdUser;
  try {
    createdUser = await db.transaction(async (tx) => {
      const policy = await readAuthenticationPolicy(tx);
      requireAccountRegistration(policy);

      const [existingByPhone] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phoneHash, claims.phoneHash))
        .limit(1);
      if (existingByPhone) {
        throw new PhoneVerificationError(
          'phone_already_registered',
          '该手机号已绑定其他账号，请直接登录',
          409
        );
      }

      const [existingByUsername] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, parsedUsername.data))
        .limit(1);
      if (existingByUsername) {
        throw new PhoneVerificationError('phone_username_unavailable', '该用户名已被占用', 409);
      }

      const [created] = await tx
        .insert(users)
        .values({
          username: parsedUsername.data,
          nickname: parsedUsername.data,
          email: null,
          phoneMasked: claims.phoneMasked,
          phoneHash: claims.phoneHash,
          phoneVerifiedAt: new Date(),
          phoneVerifyMethod: claims.method,
          role: policy.ui?.defaultUserRole || 'user',
        })
        .returning();
      return created;
    });
  } catch (error) {
    if (error instanceof PhoneVerificationError || error instanceof AuthenticationPolicyError) {
      throw error;
    }
    if (isUniqueConstraint(error, 'phoneHash')) {
      throw new PhoneVerificationError(
        'phone_already_registered',
        '该手机号已绑定其他账号，请直接登录',
        409
      );
    }
    if (isUniqueConstraint(error)) {
      throw new PhoneVerificationError('phone_username_unavailable', '该用户名已被占用', 409);
    }
    throw error;
  }

  trackBackgroundTask(notifyUserRegistered(createdUser), 'admin_hook_user_registered_failed');
  const payload = { userId: createdUser.id, username: createdUser.username };
  const [accessToken, refreshToken] = await Promise.all([
    generateAccessToken(payload),
    generateRefreshToken(payload),
  ]);

  return {
    user: { ...sanitizeUserData(createdUser), email: createdUser.email ?? '' },
    accessToken,
    refreshToken,
  };
}

export async function bindPhoneToAccount(userId: string, claims: VerifiedPhoneClaims) {
  let updatedUser;
  try {
    updatedUser = await db.transaction(async (tx) => {
      const [currentUser] = await tx
        .select({ id: users.id, phoneHash: users.phoneHash })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!currentUser) {
        throw new PhoneVerificationError('phone_user_not_found', '用户不存在', 404);
      }
      if (currentUser.phoneHash === claims.phoneHash) {
        throw new PhoneVerificationError(
          'phone_already_bound_to_self',
          '当前账号已绑定该手机号',
          409
        );
      }

      const [existingByPhone] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phoneHash, claims.phoneHash))
        .limit(1);
      if (existingByPhone) {
        throw new PhoneVerificationError('phone_already_registered', '该手机号已绑定其他账号', 409);
      }

      const verifiedAt = new Date();
      const [updated] = await tx
        .update(users)
        .set({
          phoneMasked: claims.phoneMasked,
          phoneHash: claims.phoneHash,
          phoneVerifiedAt: verifiedAt,
          phoneVerifyMethod: claims.method,
          updatedAt: verifiedAt,
        })
        .where(eq(users.id, userId))
        .returning({
          phoneMasked: users.phoneMasked,
          phoneVerifiedAt: users.phoneVerifiedAt,
          phoneVerifyMethod: users.phoneVerifyMethod,
        });
      if (!updated) {
        throw new PhoneVerificationError('phone_user_not_found', '用户不存在', 404);
      }
      return updated;
    });
  } catch (error) {
    if (error instanceof PhoneVerificationError) {
      throw error;
    }
    if (isUniqueConstraint(error, 'phoneHash')) {
      throw new PhoneVerificationError('phone_already_registered', '该手机号已绑定其他账号', 409);
    }
    throw error;
  }

  return {
    phoneMasked: updatedUser.phoneMasked ?? claims.phoneMasked,
    phoneVerifiedAt: updatedUser.phoneVerifiedAt,
    phoneVerifyMethod: updatedUser.phoneVerifyMethod ?? claims.method,
  };
}
