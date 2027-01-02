import { HonoContext } from '../types/hono';
import { UserRole } from '../types/main';
import { getSafeUser } from '../utils/dbMethods';
import { verifyAccessToken } from '../utils/jwt';

type JWTAuthenticationDependencies = {
  verifyAccessToken: typeof verifyAccessToken;
  getSafeUser: typeof getSafeUser;
};

export function createJWTAuthenticationMiddleware(
  dependencies: JWTAuthenticationDependencies = { verifyAccessToken, getSafeUser }
) {
  return async (c: HonoContext, next: () => Promise<void>) => {
    const authHeader = c.req.header('authorization');
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return c.json({ code: 401, message: 'Access token required' }, 401);
    }

    let payload: Awaited<ReturnType<typeof verifyAccessToken>>;
    try {
      payload = await dependencies.verifyAccessToken(token);
    } catch {
      return c.json({ code: 401, message: 'Invalid token' }, 401);
    }

    const user = await dependencies.getSafeUser(payload.userId);
    if (!user) {
      return c.json({ code: 401, message: 'User not found' }, 401);
    }
    if ((user as { accountType?: string }).accountType === 'bot') {
      return c.json({ code: 403, message: 'bot_login_not_allowed' }, 403);
    }

    c.set('user', user);
    await next();
  };
}

export const authenticateJWT = createJWTAuthenticationMiddleware();

// 可选JWT认证中间件，允许访客和用户双重访问
export function createOptionalJWTAuthenticationMiddleware(
  dependencies: JWTAuthenticationDependencies = { verifyAccessToken, getSafeUser }
) {
  return async (c: HonoContext, next: () => Promise<void>) => {
    const authHeader = c.req.header('authorization');
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      c.set('user', undefined);
      await next();
      return;
    }

    let payload: Awaited<ReturnType<typeof verifyAccessToken>>;
    try {
      payload = await dependencies.verifyAccessToken(token);
    } catch {
      // Token无效时，仍然允许继续（作为访客）
      c.set('user', undefined);
      await next();
      return;
    }

    const resolvedUser = await dependencies.getSafeUser(payload.userId);
    c.set(
      'user',
      resolvedUser && (resolvedUser as { accountType?: string }).accountType !== 'bot'
        ? resolvedUser
        : undefined
    );
    await next();
  };
}

export const optionalJWT = createOptionalJWTAuthenticationMiddleware();

// 角色验证中间件（扁平双层：user < super_admin）
export function requireRole(requiredRole: UserRole) {
  return async (c: HonoContext, next: () => Promise<void>) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ code: 401, message: 'Authentication required' }, 401);
    }

    const userRole = (user as any).role as UserRole;
    const roleHierarchy = [UserRole.USER, UserRole.SUPER_ADMIN];

    const userRoleIndex = roleHierarchy.indexOf(userRole);
    const requiredRoleIndex = roleHierarchy.indexOf(requiredRole);

    if (userRoleIndex < requiredRoleIndex) {
      return c.json(
        {
          code: 403,
          message: `Insufficient permissions. Required role: ${requiredRole}`,
        },
        403
      );
    }

    await next();
  };
}

// 超级管理员权限验证中间件
export async function requireSuperAdmin(c: HonoContext, next: () => Promise<void>) {
  return requireRole(UserRole.SUPER_ADMIN)(c, next);
}
