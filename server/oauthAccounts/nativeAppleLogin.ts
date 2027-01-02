import type { AppleOAuthProviderConfig } from '../types/config';
import type { HonoContext } from '../types/hono';
import { requiresPhoneVerificationForRequest } from '../phoneVerification/region';
import { findUserByOAuthBinding } from '../utils/dbMethods/userOAuth';
import { generateAccessToken, generateRefreshToken } from '../utils/jwt';
import { createResponse, sanitizeUserData } from '../utils/main';
import {
  composeNativeName,
  NativeAppleBindError,
  verifyAppleIdentityToken,
  type AppleNativeBindBody,
} from './nativeAppleBind';
import { getFrontendBaseUrl } from './redirects';
import { beginOAuthRegistration, getOAuthRegistrationOptions } from './registration';
import { OAuthRegistrationError } from './registrationError';
import messages from './messages.json';

function deriveAppleUsernameSeed(body: AppleNativeBindBody, payload: Record<string, any>): string {
  const fullName = composeNativeName(body);
  if (fullName) return fullName;

  const rawEmail =
    typeof body.email === 'string' && body.email.trim()
      ? body.email.trim()
      : typeof payload.email === 'string'
        ? payload.email.trim()
        : '';
  const localPart = rawEmail.split('@')[0]?.trim();
  return localPart || '';
}

export async function completeNativeAppleLogin(
  c: HonoContext,
  config: AppleOAuthProviderConfig,
  body: AppleNativeBindBody
): Promise<Response> {
  c.header('Cache-Control', 'no-store');

  if (!body.identityToken || !body.nonce) {
    throw new NativeAppleBindError(messages.nativeAppleBindInvalidToken, 400);
  }

  const payload = await verifyAppleIdentityToken(body.identityToken, body.nonce, config);
  const providerUserId = String(payload.sub);

  const existingUser = await findUserByOAuthBinding('apple', providerUserId);
  if (existingUser) {
    if (existingUser.accountType === 'bot') {
      return c.json(createResponse(null, 'bot_login_not_allowed', 403), 403);
    }
    const tokenPayload = { userId: existingUser.id, username: existingUser.username };
    const [accessToken, refreshToken] = await Promise.all([
      generateAccessToken(tokenPayload),
      generateRefreshToken(tokenPayload),
    ]);

    return c.json(
      createResponse(
        {
          status: 'authenticated',
          user: { ...sanitizeUserData(existingUser), email: existingUser.email ?? '' },
          accessToken,
          refreshToken,
        },
        'Login successful'
      ),
      200
    );
  }

  const email: string | null =
    typeof body.email === 'string' && body.email.trim()
      ? body.email.trim()
      : typeof payload.email === 'string' && payload.email.trim()
        ? payload.email.trim()
        : null;

  const context = {
    frontendBaseUrl: await getFrontendBaseUrl(c),
    redirectUrl: '/login',
    iosLogin: true,
  };

  const fullName = composeNativeName(body);

  try {
    const registrationToken = await beginOAuthRegistration(
      'apple',
      {
        id: providerUserId,
        username: deriveAppleUsernameSeed(body, payload),
        email,
        name: fullName,
      },
      context
    );
    const options = await getOAuthRegistrationOptions(registrationToken);

    return c.json(
      createResponse(
        {
          status: 'registration_required',
          registrationToken,
          suggestedUsername: options.suggestedUsername,
          provider: options.provider,
          requiresPhoneVerification: requiresPhoneVerificationForRequest(c),
        },
        messages.nativeAppleRegistrationRequired
      ),
      200
    );
  } catch (error) {
    if (error instanceof OAuthRegistrationError) {
      return c.json(
        { ...createResponse(null, error.message, error.status), errorCode: error.code },
        error.status
      );
    }
    throw error;
  }
}
