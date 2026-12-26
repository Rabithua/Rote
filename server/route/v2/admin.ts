import { isCnComplianceEnabled } from '../../compliance/config';
import { saveAiSettings, getStoredAiConfig } from '../../embeddings/configStore';
import { EmbeddingError } from '../../embeddings/errors';
import {
  buildAdminModerationConfig,
  BUILTIN_LEXICON_VERSION,
  getActiveModerationWordCount,
  getBuiltinLexiconCatalog,
  listModerationLogs,
  testContentModeration,
} from '../../moderation/service';
import { isBuiltinLexiconCategory } from '../../moderation/lexicon';
import { Hono } from 'hono';
import { authenticateJWT, optionalJWT, requireSuperAdmin } from '../../middleware/jwtAuth';
import type {
  AiConfig,
  ConfigTestResult,
  NotificationConfig,
  SecurityConfig,
  SecuritySettingsUpdate,
  SiteConfig,
} from '../../types/config';
import type { HonoContext, HonoVariables } from '../../types/hono';
import settingsMessages from '../../settings/messages.json';
import { InvalidCustomMetaTags } from '../../settings/customMetaTags';
import { applySiteHeadSettings, SiteHeadSettingsError } from '../../settings/siteHeadSettings';
import { isSecurityKeyRotationScope } from '../../settings/securityKeys';
import {
  contentModerationCredentialChanges,
  maskContentModerationSecretsForAdmin,
  maskStorageSecretForAdmin,
  oauthProviderCredentialChanges,
  phoneVerificationCredentialChanges,
  resolveMaskedContentModerationSecrets,
  resolveMaskedOAuthProviderSecrets,
  resolveMaskedPhoneVerificationSecrets,
  maskNotificationSecretsForAdmin,
  resolveNotificationSecrets,
  resolveStorageSecret,
} from '../../settings/adminSecrets';
import {
  mergeSecuritySettings,
  parseSecuritySettingsUpdate,
  readSecuritySettings,
  SecuritySettingsError,
  validateSecuritySettings,
} from '../../settings/securitySettings';
import {
  getAllConfigs,
  getConfig,
  isInitialized,
  refreshConfigCache,
  rotateSecurityKeys,
  setConfig,
  updateConfig,
} from '../../utils/config';
import { sanitizeAiConfig } from '../../utils/ai/providers';
import {
  buildUserRegisteredEnvelope,
  findAdminHookChannel,
  sendAdminHookEnvelope,
  validateAdminHookChannel,
  validateNotificationConfig,
} from '../../utils/adminHooks';
import { ConfigTester } from '../../utils/configTester';
import { createResponse, getApiUrl } from '../../utils/main';
import {
  getStorageFriendlyError,
  logStorageTestResult,
  logStorageTestStart,
} from './adminStorageUtils';
import adminSetupRouter from './adminSetup';
import adminUsersRouter from './adminUsers';

const adminRouter = new Hono<{ Variables: HonoVariables }>();

adminRouter.route('/', adminSetupRouter);

adminRouter.post('/hooks/test', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const channel = body.channel
      ? validateAdminHookChannel(body.channel)
      : typeof body.channelId === 'string'
        ? await findAdminHookChannel(body.channelId)
        : null;

    if (!channel) {
      return c.json(createResponse(null, ''), 404);
    }

    // 管理端 GET 拿到的是掩码后的通道；测试前用已存配置还原真实凭据
    // （与 storage 分支先 resolve 再 testStorage 同一惯例）。
    const storedNotification = await getConfig('notification');
    const resolvedChannel =
      (
        resolveNotificationSecrets({ adminHooks: { channels: [channel] } }, storedNotification)
          ?.adminHooks?.channels as any[] | undefined
      )?.[0] ?? channel;

    const testChannel = {
      ...resolvedChannel,
      enabled: true,
      events: ['user.registered' as const],
    };
    const result = await sendAdminHookEnvelope(
      buildUserRegisteredEnvelope({
        createdAt: new Date(),
        id: '00000000-0000-0000-0000-000000000000',
        nickname: 'Hook Test',
        role: 'user',
        username: 'hook-test',
      }),
      [testChannel]
    );

    const failedResult = result.results.find((item) => item.status === 'failed');
    if (failedResult) {
      return c.json(createResponse(result, failedResult.error || 'Hook test failed'), 502);
    }

    return c.json(createResponse(result), 200);
  } catch (error: any) {
    return c.json(
      createResponse(null, error instanceof Error ? error.message : String(error ?? '')),
      400
    );
  }
});

const sanitizeSettingsForAdmin = (configs: Record<string, any>) => ({
  ...configs,
  ...(configs.ai ? { ai: sanitizeAiConfig(configs.ai) } : {}),
  ...(configs.security ? { security: readSecuritySettings(configs.security) } : {}),
  ...(configs.storage ? { storage: maskStorageSecretForAdmin(configs.storage) } : {}),
  ...(configs.notification
    ? { notification: maskNotificationSecretsForAdmin(configs.notification) }
    : {}),
});

// 获取所有配置（管理员）
adminRouter.get('/settings', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  try {
    const group = c.req.query('group');

    if (group) {
      // 获取指定分组的配置
      const config = group === 'ai' ? await getStoredAiConfig() : await getConfig(group as any);
      if (!config) {
        return c.json(createResponse(null, 'Configuration group not found'), 404);
      }

      return c.json(
        createResponse({
          group,
          config:
            group === 'ai'
              ? sanitizeAiConfig(config as AiConfig)
              : group === 'security'
                ? readSecuritySettings(config)
                : group === 'storage'
                  ? maskStorageSecretForAdmin(config as Record<string, any>)
                  : group === 'notification'
                    ? maskNotificationSecretsForAdmin(config as Record<string, any>)
                    : config,
        }),
        200
      );
    } else {
      // 获取所有配置
      const allConfigs = await getAllConfigs();
      allConfigs.ai = await getStoredAiConfig();
      return c.json(
        createResponse({
          ...sanitizeSettingsForAdmin(allConfigs),
          features: {
            cnComplianceEnabled: isCnComplianceEnabled(),
          },
        }),
        200
      );
    }
  } catch (error: any) {
    console.error('Failed to get settings:', error);
    return c.json(createResponse(null, 'Failed to get settings'), 500);
  }
});

// 更新配置（管理员）
adminRouter.put('/settings', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  try {
    const body = await c.req.json();
    const { group } = body as { group: string; config: any };
    let { config } = body as { group: string; config: any };

    if (!group || !config) {
      return c.json(createResponse(null, 'Group and config are required'), 400);
    }

    // 验证分组是否有效
    const validGroups = ['site', 'storage', 'security', 'notification', 'ui', 'system', 'ai'];
    if (!validGroups.includes(group)) {
      return c.json(createResponse(null, 'Invalid configuration group'), 400);
    }

    // 对于系统配置，只允许超级管理员修改
    const user = c.get('user') as any;
    if (group === 'system' && user?.role !== 'super_admin') {
      return c.json(createResponse(null, 'Only super admin can modify system configuration'), 403);
    }

    if (group === 'security') {
      const patch = parseSecuritySettingsUpdate(config);
      const existingSecurity = await getConfig('security');
      if (
        (oauthProviderCredentialChanges(patch.oauth, existingSecurity) ||
          phoneVerificationCredentialChanges(patch.phoneVerification, existingSecurity) ||
          contentModerationCredentialChanges(patch.contentModeration, existingSecurity)) &&
        user?.role !== 'super_admin'
      ) {
        return c.json(
          createResponse(null, settingsMessages.oauth_credentials_super_admin_only),
          403
        );
      }
      const resolvedPatch: SecuritySettingsUpdate = { ...patch };
      if (patch.oauth !== undefined) {
        resolvedPatch.oauth = (resolveMaskedOAuthProviderSecrets(patch.oauth, existingSecurity) ??
          patch.oauth) as SecuritySettingsUpdate['oauth'];
      }
      if (patch.phoneVerification !== undefined) {
        resolvedPatch.phoneVerification = (resolveMaskedPhoneVerificationSecrets(
          patch.phoneVerification,
          existingSecurity
        ) ?? patch.phoneVerification) as SecuritySettingsUpdate['phoneVerification'];
      }
      if (patch.contentModeration !== undefined) {
        resolvedPatch.contentModeration = (resolveMaskedContentModerationSecrets(
          patch.contentModeration,
          existingSecurity
        ) ?? patch.contentModeration) as SecuritySettingsUpdate['contentModeration'];
      }
      const saved = await updateConfig<SecurityConfig>(
        'security',
        async (existing) => {
          const merged = mergeSecuritySettings(existing || ({} as SecurityConfig), resolvedPatch);
          await validateSecuritySettings(merged);
          return merged;
        },
        { isRequired: true, isInitialized: true }
      );
      return c.json(
        createResponse(
          { group, config: readSecuritySettings(saved) },
          settingsMessages.security_settings_updated
        ),
        200
      );
    }

    if (group === 'site') {
      try {
        const saved = await updateConfig<SiteConfig>(
          'site',
          (existing) => applySiteHeadSettings(config, existing, user?.role === 'super_admin'),
          { isRequired: true, isSystem: false, isInitialized: true }
        );
        return c.json(
          createResponse({ group, config: saved }, 'Configuration updated successfully')
        );
      } catch (error) {
        if (error instanceof InvalidCustomMetaTags) {
          return c.json(createResponse(null, error.message, 400), 400);
        }
        if (error instanceof SiteHeadSettingsError) {
          return c.json(createResponse(null, error.message), error.status);
        }
        console.error('Failed to update site configuration');
        return c.json(createResponse(null, 'Failed to update configuration'), 500);
      }
    }

    // 如果是存储配置，需要先验证配置是否可用
    if (group === 'storage') {
      // 掩码占位符/空 secret 还原为已存值（管理端 UI 会把掩码原样回传）；
      // 无已存值时按配置不完整处理，占位符永远不会被持久化。
      const existingStorage = await getConfig('storage');
      const resolvedSecret = resolveStorageSecret(config, existingStorage);
      if (!resolvedSecret) {
        return c.json(createResponse(null, 'Storage configuration is incomplete'), 400);
      }
      config = { ...config, secretAccessKey: resolvedSecret };

      // 验证存储配置字段是否完整
      if (
        !config.endpoint ||
        !config.bucket ||
        !config.accessKeyId ||
        !config.secretAccessKey ||
        !config.urlPrefix
      ) {
        return c.json(createResponse(null, 'Storage configuration is incomplete'), 400);
      }

      // 测试存储配置是否可用
      logStorageTestStart('settings:update', config);
      const storageTest = await ConfigTester.testStorage(config);
      logStorageTestResult('settings:update', storageTest);
      if (!storageTest.success) {
        const friendlyMessage = getStorageFriendlyError(storageTest.details, storageTest.message);
        return c.json(
          createResponse(null, `Storage configuration test failed: ${friendlyMessage}`),
          400
        );
      }
    }

    // 如果是 UI 配置，验证 apiRateLimit
    if (group === 'ui') {
      if (
        config.apiRateLimit !== undefined &&
        (typeof config.apiRateLimit !== 'number' || config.apiRateLimit < 10)
      ) {
        return c.json(createResponse(null, 'API rate limit must be a number and at least 10'), 400);
      }
      if (
        config.maxVideoUploadSizeMB !== undefined &&
        (typeof config.maxVideoUploadSizeMB !== 'number' || config.maxVideoUploadSizeMB < 1)
      ) {
        return c.json(
          createResponse(null, 'Video upload size limit must be a number and at least 1 MB'),
          400
        );
      }
      // 验证 defaultUserRole 必须是有效角色
      if (config.defaultUserRole && config.defaultUserRole !== 'user') {
        return c.json(
          createResponse(null, 'Default user role must be either "user" or "moderator"'),
          400
        );
      }
    }

    if (group === 'ai') {
      const saved = await saveAiSettings(config);
      return c.json(createResponse({ group, config: sanitizeAiConfig(saved) }), 200);
    }

    if (group === 'notification') {
      // 掩码占位符/空值还原为已存机密（管理端 UI 会把掩码原样回传）
      const existingNotification = await getConfig('notification');
      config = resolveNotificationSecrets(config, existingNotification) as NotificationConfig;
      try {
        config = validateNotificationConfig(config as NotificationConfig);
      } catch (error: any) {
        return c.json(
          createResponse(null, error instanceof Error ? error.message : String(error ?? '')),
          400
        );
      }
    }

    // 更新配置
    const success = await setConfig(group as any, config, {
      isRequired: ['storage', 'security'].includes(group),
      isSystem: group === 'system',
      isInitialized: true,
    });

    if (!success) {
      return c.json(createResponse(null, 'Failed to update configuration'), 500);
    }

    const responseConfig =
      group === 'ai'
        ? sanitizeAiConfig(config as AiConfig)
        : group === 'storage'
          ? maskStorageSecretForAdmin(config as Record<string, any>)
          : group === 'notification'
            ? maskNotificationSecretsForAdmin(config as Record<string, any>)
            : config;
    return c.json(
      createResponse({ group, config: responseConfig }, 'Configuration updated successfully'),
      200
    );
  } catch (error: any) {
    if (error instanceof SecuritySettingsError) {
      return c.json(createResponse(null, error.code, error.status), error.status);
    }
    if (error instanceof EmbeddingError) throw error;
    console.error('Failed to update settings');
    return c.json(createResponse(null, 'Failed to update settings', 1), 500);
  }
});

// 测试配置连接（初始化前公开，初始化后需管理员）
adminRouter.post('/settings/test', optionalJWT, async (c: HonoContext) => {
  try {
    // 若系统已初始化，要求管理员权限
    const initialized = await isInitialized();
    if (initialized) {
      const user = (c.get('user') as any) || null;
      if (!user) {
        return c.json(createResponse(null, 'Authentication required'), 401);
      }
      if (user.role !== 'super_admin') {
        return c.json(createResponse(null, 'Only admin can test configuration'), 403);
      }
    }

    const body = await c.req.json();
    const { type, config } = body as { type: string; config: any };

    if (!type || !config) {
      return c.json(createResponse(null, 'Type and config are required'), 400);
    }

    let testResult: ConfigTestResult;

    switch (type) {
      case 'storage':
        if (!config.urlPrefix) {
          return c.json(createResponse(null, 'Storage configuration is incomplete'), 400);
        }
        logStorageTestStart('settings:test', config);
        testResult = await ConfigTester.testStorage(config);
        logStorageTestResult('settings:test', testResult);
        break;
      case 'database':
        testResult = await ConfigTester.testDatabase();
        break;
      default:
        return c.json(createResponse(null, 'Invalid test type'), 400);
    }

    return c.json(createResponse(testResult), 200);
  } catch (error: any) {
    console.error('Configuration test failed:', error);
    return c.json(createResponse(null, 'Configuration test failed'), 500);
  }
});

// 重新生成安全密钥（超级管理员）
adminRouter.post(
  '/settings/regenerate-keys',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    try {
      const body = await c.req.text();
      let scope: unknown = 'authentication';
      if (body) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          return c.json(createResponse(null, 'security_key_rotation_scope_invalid', 400), 400);
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
          return c.json(createResponse(null, 'security_key_rotation_scope_invalid', 400), 400);
        scope = (parsed as { scope?: unknown }).scope ?? 'authentication';
      }
      if (!isSecurityKeyRotationScope(scope))
        return c.json(createResponse(null, 'security_key_rotation_scope_invalid', 400), 400);
      const success = await rotateSecurityKeys(scope);

      if (!success) {
        return c.json(createResponse(null, 'Failed to regenerate security keys'), 500);
      }

      // 获取新生成的密钥
      const securityConfig = await getConfig('security');
      const notificationConfig = await getConfig('notification');

      return c.json(
        createResponse(
          {
            message: 'Security keys regenerated successfully',
            scope,
            keys: {
              jwtSecret: (securityConfig as any)?.jwtSecret ? '***regenerated***' : '',
              jwtRefreshSecret: (securityConfig as any)?.jwtRefreshSecret
                ? '***regenerated***'
                : '',
              sessionSecret: (securityConfig as any)?.sessionSecret ? '***regenerated***' : '',
              vapidPublicKey: (notificationConfig as any)?.vapidPublicKey || '',
              vapidPrivateKey: (notificationConfig as any)?.vapidPrivateKey
                ? scope === 'all'
                  ? '***regenerated***'
                  : '***configured***'
                : '',
            },
          },
          'Security keys regenerated successfully'
        ),
        200
      );
    } catch (error: any) {
      console.error('Failed to regenerate security keys:', error);
      return c.json(createResponse(null, 'Failed to regenerate security keys'), 500);
    }
  }
);

// 自动检测当前 URL（管理员）
adminRouter.get(
  '/settings/detect-urls',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    try {
      // 动态检测当前 API URL（始终自动检测）
      const detectedApiUrl = getApiUrl(c);

      // 获取当前站点配置
      const currentSiteConfig = (await getConfig('site')) as any;
      const currentFrontendUrl = currentSiteConfig?.frontendUrl || 'http://localhost:3001';

      return c.json(
        createResponse({
          detected: {
            apiUrl: detectedApiUrl,
            frontendUrl: currentFrontendUrl,
          },
          current: {
            frontendUrl: currentSiteConfig?.frontendUrl || '',
          },
        }),
        200
      );
    } catch (error: any) {
      console.error('Failed to detect URLs:', error);
      return c.json(createResponse(null, 'Failed to detect URLs'), 500);
    }
  }
);

// 更新 URL 配置（管理员）
adminRouter.post(
  '/settings/update-urls',
  authenticateJWT,
  requireSuperAdmin,
  async (c: HonoContext) => {
    try {
      const body = await c.req.json();
      const { frontendUrl } = body as { frontendUrl?: string };

      // 获取当前站点配置
      const currentSiteConfig = await getConfig<SiteConfig>('site');
      if (!currentSiteConfig) {
        return c.json(createResponse(null, 'Site configuration not found'), 404);
      }

      // 更新前端 URL 配置（API URL 始终自动检测，不需要更新）
      const updatedConfig = await updateConfig<SiteConfig>(
        'site',
        (existing) => {
          const latest = existing ?? currentSiteConfig;
          return { ...latest, frontendUrl: frontendUrl || latest.frontendUrl };
        },
        { isRequired: true, isInitialized: true }
      );

      return c.json(
        createResponse(
          {
            message: 'URL configuration updated successfully',
            urls: {
              frontendUrl: updatedConfig.frontendUrl,
            },
          },
          'URL configuration updated successfully'
        ),
        200
      );
    } catch {
      console.error('Failed to update URL configuration');
      return c.json(createResponse(null, 'Failed to update URL configuration'), 500);
    }
  }
);

// 获取内容审核拦截审计日志（管理员）
adminRouter.get('/moderation/logs', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  if (!isCnComplianceEnabled()) {
    return c.json(createResponse(null, 'Not found'), 404);
  }
  try {
    const limit = Number(c.req.query('limit') || 50);
    const offset = Number(c.req.query('offset') || 0);
    const [logs, securityConfig] = await Promise.all([
      listModerationLogs(Number.isFinite(limit) ? limit : 50, Number.isFinite(offset) ? offset : 0),
      getConfig<SecurityConfig>('security'),
    ]);
    const config = buildAdminModerationConfig(securityConfig);
    return c.json(
      createResponse({
        ...logs,
        config: maskContentModerationSecretsForAdmin(config),
        lexicon: {
          version: BUILTIN_LEXICON_VERSION,
          categories: getBuiltinLexiconCatalog(),
          activeWordCount: getActiveModerationWordCount({
            builtinCategories: config.builtinCategories,
            blockWords: config.blockWords,
          }),
        },
      }),
      200
    );
  } catch (error: any) {
    console.error('Failed to get moderation logs:', error);
    return c.json(createResponse(null, 'Failed to get moderation logs'), 500);
  }
});

// 管理员实时测试内容安全（支持文本与图片 URL）
adminRouter.post('/moderation/test', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  if (!isCnComplianceEnabled()) {
    return c.json(createResponse(null, 'Not found'), 404);
  }
  try {
    const body = await c.req.json().catch(() => ({}));
    const text = typeof body.text === 'string' ? body.text : '';
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl : '';
    const mode =
      typeof body.mode === 'string' &&
      ['public_note', 'profile', 'reaction', 'image'].includes(body.mode)
        ? (body.mode as 'public_note' | 'profile' | 'reaction' | 'image')
        : 'public_note';
    const blockWords = Array.isArray(body.blockWords)
      ? body.blockWords.filter((item: unknown): item is string => typeof item === 'string')
      : undefined;
    const builtinCategories = Array.isArray(body.builtinCategories)
      ? body.builtinCategories.filter(isBuiltinLexiconCategory)
      : undefined;
    const allowWords = Array.isArray(body.allowWords)
      ? body.allowWords.filter((item: unknown): item is string => typeof item === 'string')
      : undefined;
    const existingSecurity = await getConfig<SecurityConfig>('security');
    const resolvedTencent =
      body.tencent && typeof body.tencent === 'object'
        ? (
            resolveMaskedContentModerationSecrets(
              { tencent: body.tencent },
              existingSecurity as Record<string, any> | undefined
            ) as { tencent?: Record<string, any> } | undefined
          )?.tencent
        : undefined;
    const result = await testContentModeration(text, {
      mode,
      imageUrl,
      blockWords,
      builtinCategories,
      allowWords,
      tencent: resolvedTencent,
    });
    return c.json(createResponse(result), 200);
  } catch (error: any) {
    console.error('Failed to test content moderation:', error);
    return c.json(createResponse(null, 'Failed to test content moderation'), 500);
  }
});

// 刷新配置缓存（测试专用）
adminRouter.post('/refresh-cache', authenticateJWT, requireSuperAdmin, async (c: HonoContext) => {
  try {
    await refreshConfigCache();
    return c.json(createResponse(null, 'Configuration cache refreshed successfully'), 200);
  } catch (error: any) {
    console.error('Failed to refresh configuration cache:', error);
    return c.json(createResponse(null, 'Failed to refresh configuration cache'), 500);
  }
});

adminRouter.route('/', adminUsersRouter);

export default adminRouter;
