import { Hono } from 'hono';
import { z } from 'zod';
import { adminUpdateBot } from '../../bots/service';
import { BotError } from '../../bots/types';
import {
  InvalidAiUsageFilter,
  parseAiUsageFilters,
  parseAiUsagePagination,
} from '../../aiUsage/filters';
import { getAiUsageStatistics } from '../../aiUsage/statistics';
import { getAiUsageUserStatistics } from '../../aiUsage/userStatistics';
import { authenticateJWT, requireSuperAdmin } from '../../middleware/jwtAuth';
import type { HonoContext, HonoVariables } from '../../types/hono';
import { UserRole } from '../../types/main';
import { isPushNotificationsEnabled } from '../../push/config';
import {
  certifyUser,
  deleteUserById,
  getDashboardStats,
  getRoleStats,
  getUserByIdForAdmin,
  listUsers,
  uncertifyUser,
  updateUserRole,
} from '../../utils/dbMethods';
import { createResponse, isValidUUID } from '../../utils/main';

const adminUsersRouter = new Hono<{ Variables: HonoVariables }>();

async function handleCertifyUser(c: HonoContext) {
  const userId = c.req.param('userId');

  const { user } = await certifyUser(userId, isPushNotificationsEnabled());

  if (!user) {
    throw new Error('User not found');
  }

  return c.json(createResponse(user, 'User certified successfully'), 200);
}

async function handleUncertifyUser(c: HonoContext) {
  const userId = c.req.param('userId');

  const { user } = await uncertifyUser(userId, isPushNotificationsEnabled());

  if (!user) {
    throw new Error('User not found');
  }

  return c.json(createResponse(user, 'User certification removed successfully'), 200);
}

// 获取数据看板统计（管理员）
adminUsersRouter.get(
  '/stats/dashboard',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    try {
      const stats = await getDashboardStats();
      return c.json(createResponse(stats), 200);
    } catch (error: any) {
      console.error('Failed to get dashboard stats:', error);
      return c.json(createResponse(null, 'Failed to get dashboard stats'), 500);
    }
  }
);

adminUsersRouter.get(
  '/stats/ai-usage',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    let filters;
    try {
      filters = parseAiUsageFilters(c.req.query());
    } catch (error) {
      if (error instanceof InvalidAiUsageFilter)
        return c.json(createResponse(null, 'invalid_ai_usage_filter'), 400);
      throw error;
    }
    const stats = await getAiUsageStatistics(filters);
    return c.json(createResponse(stats), 200);
  }
);

// 获取完整 AI 用户用量（管理员）
adminUsersRouter.get(
  '/stats/ai-usage/users',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    let filters;
    let pagination;
    try {
      const query = c.req.query();
      filters = parseAiUsageFilters(query);
      pagination = parseAiUsagePagination(query);
    } catch (error) {
      if (error instanceof InvalidAiUsageFilter)
        return c.json(createResponse(null, 'invalid_ai_usage_filter'), 400);
      throw error;
    }
    const stats = await getAiUsageUserStatistics(filters, pagination);
    return c.json(createResponse(stats), 200);
  }
);

// 获取所有用户列表（管理员）
adminUsersRouter.get('/users', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  const page = c.req.query('page') || '1';
  const limit = c.req.query('limit') || '10';
  const role = c.req.query('role');
  const search = c.req.query('search');
  const sortField = c.req.query('sortField');
  const sortOrder = c.req.query('sortOrder') as 'asc' | 'desc' | undefined;
  const { users, total } = await listUsers({ page, limit, role, search, sortField, sortOrder });

  return c.json(
    createResponse({
      users,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        pages: Math.ceil(total / Number(limit)),
      },
    }),
    200
  );
});

// 更新用户角色（超级管理员）
adminUsersRouter.put(
  '/users/:userId/role',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    const userId = c.req.param('userId');
    const body = await c.req.json();
    const { role } = body as { role: UserRole };

    if (!Object.values(UserRole).includes(role)) {
      throw new Error('Invalid role');
    }

    const user = await updateUserRole(userId, role);

    return c.json(createResponse(user, 'User role updated successfully'), 200);
  }
);

// 获取用户详细信息（管理员）
adminUsersRouter.get(
  '/users/:userId',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    const userId = c.req.param('userId');

    const user = await getUserByIdForAdmin(userId);

    if (!user) {
      throw new Error('User not found');
    }

    return c.json(createResponse(user), 200);
  }
);

// 删除用户（超级管理员）
adminUsersRouter.delete(
  '/users/:userId',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    const userId = c.req.param('userId');

    await deleteUserById(userId);

    return c.json(createResponse(null, 'User deleted successfully'), 200);
  }
);

// 用户认证（管理员）
adminUsersRouter.put(
  '/users/:userId/certification',
  authenticateJWT,
  requireSuperAdmin,
  handleCertifyUser
);

// 取消用户认证（管理员）
adminUsersRouter.delete(
  '/users/:userId/certification',
  authenticateJWT,
  requireSuperAdmin,
  handleUncertifyUser
);

// 获取角色统计信息（管理员）
adminUsersRouter.get('/roles/stats', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  const stats = await getRoleStats();
  return c.json(createResponse(stats), 200);
});

const AdminUpdateBotZod = z.object({
  official: z.boolean().optional(),
  status: z.enum(['active', 'disabled']).optional(),
  semanticIndexEnabled: z.boolean().optional(),
});

// 管理员更新 Bot 治理状态（official / status / semanticIndexEnabled）
adminUsersRouter.patch(
  '/bots/:botId',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    const botId = c.req.param('botId');
    if (!botId || !isValidUUID(botId)) {
      return c.json(createResponse(null, 'Invalid bot ID', 400), 400);
    }
    try {
      const updates = AdminUpdateBotZod.parse(await c.req.json());
      const updated = await adminUpdateBot(botId, updates);
      return c.json(createResponse(updated), 200);
    } catch (error) {
      if (error instanceof BotError) {
        return c.json(
          { ...createResponse(null, error.message, error.status), errorCode: error.code },
          error.status
        );
      }
      if (error instanceof z.ZodError) {
        return c.json(createResponse(null, error.issues[0]?.message || 'Invalid input', 400), 400);
      }
      throw error;
    }
  }
);

export default adminUsersRouter;
