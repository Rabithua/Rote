// 配置分组类型
export type ConfigGroup = 'site' | 'storage' | 'security' | 'notification' | 'ui' | 'system' | 'ai';

// 配置项类型定义
export interface SiteConfig {
  name: string;
  frontendUrl: string; // 前端 URL，用于生成 RSS Feed 链接等
  customHeadScripts?: string;
  customMetaTags?: string;
  description?: string;
  defaultLanguage?: string;
  allowedOrigins?: string[]; // CORS 允许的 origin 列表，为空或不设置则允许所有
  icpRecord?: string; // ICP 备案号
  announcement?: {
    enabled: boolean;
    content: string;
    link?: string;
  };
}

export interface StorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  urlPrefix: string;
  region?: string; // S3 region，默认为 'auto'
}

export interface OAuthProviderConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  scopes?: string[]; // 默认 ['user:email']
}

export interface AppleOAuthProviderConfig extends Omit<OAuthProviderConfig, 'clientSecret'> {
  teamId: string; // Apple Developer Team ID
  keyId: string; // Apple Service ID Key ID
  privateKey: string; // Apple 私钥（用于生成 JWT client_secret）
  scopes?: string[]; // 默认 ['name', 'email']
}

export interface OAuthConfig {
  enabled: boolean;
  providers: Record<string, OAuthProviderConfig | AppleOAuthProviderConfig>;
}

export interface PasskeyConfig {
  enabled?: boolean; // defaults to true
  rpName?: string; // defaults to site name
  rpId?: string; // defaults to hostname from frontendUrl
  origin?: string; // defaults to frontendUrl
}

export type BuiltinLexiconCategory =
  | 'violence_weapons'
  | 'politics'
  | 'pornography'
  | 'illegal_black';

export type TencentBlockSuggestion = 'Block' | 'Review';
export type ModerationFailurePolicy = 'fail_open' | 'fail_closed';

export interface TencentContentModerationConfig {
  enabled: boolean;
  secretId?: string;
  secretKey?: string;
  region?: string;
  tmsEndpoint?: string;
  imsEndpoint?: string;
  timeoutMs?: number;
  blockSuggestion?: TencentBlockSuggestion;
  failurePolicy?: ModerationFailurePolicy;
  textBizType?: string;
  imageBizType?: string;
}

export interface ContentModerationConfig {
  enabled: boolean;
  builtinCategories?: BuiltinLexiconCategory[];
  blockWords: string[];
  allowWords?: string[];
  checkPublicNotes: boolean;
  checkProfile: boolean;
  checkReactions: boolean;
  checkImages?: boolean;
  tencent?: TencentContentModerationConfig;
}

export interface PhoneVerificationSettings {
  enabled: boolean;
  mode?: 'cn_only' | 'always';
  accessKeyId?: string;
  accessKeySecret?: string;
  schemeCode?: string;
  endpoint?: string;
  signName?: string;
  templateCode?: string;
  smsValidMinutes?: number;
  smsIntervalSeconds?: number;
  codeLength?: number;
}

export interface SecurityConfig {
  jwtSecret: string;
  jwtRefreshSecret: string;
  jwtAccessExpiry: string;
  jwtRefreshExpiry: string;
  sessionSecret: string;
  // 是否要求已认证用户才允许出现在探索页
  requireCertifiedUserForExplore?: boolean;
  // TODO: 下下次更新移除 requireVerifiedEmailForExplore 旧配置键兼容。
  requireVerifiedEmailForExplore?: boolean;
  // 是否允许已登录用户输入自定义文字 Reaction（关闭后仅允许预设 Emoji）
  allowCustomReactions?: boolean;
  // 公开内容敏感词前置过滤配置
  contentModeration?: ContentModerationConfig;
  // 中国大陆首次注册手机号验证配置（阿里云 Dypns）
  phoneVerification?: PhoneVerificationSettings;
  // OAuth 配置
  oauth?: OAuthConfig;
  // Passkey 配置
  passkey?: PasskeyConfig;
}

// Signing material is owned by initialization and explicit key rotation, never settings forms.
export type SecuritySettings = Omit<
  SecurityConfig,
  'jwtSecret' | 'jwtRefreshSecret' | 'sessionSecret'
>;
export type SecuritySettingsUpdate = Partial<SecuritySettings>;
export type SecurityKeyRotationScope = 'authentication' | 'all';

export type AdminHookEvent = 'user.registered' | 'note.public.created';

export interface AdminHookChannelBase {
  id: string;
  name: string;
  enabled: boolean;
  events: AdminHookEvent[];
}

export interface BarkAdminHookChannel extends AdminHookChannelBase {
  type: 'bark';
  serverUrl?: string;
  key: string;
  group?: string;
  icon?: string;
  sound?: string;
}

export interface HttpAdminHookChannel extends AdminHookChannelBase {
  type: 'http';
  url: string;
  headers?: Record<string, string>;
}

export interface AdminPwaHookChannel extends AdminHookChannelBase {
  type: 'admin_pwa';
}

export type AdminHookChannel = BarkAdminHookChannel | HttpAdminHookChannel | AdminPwaHookChannel;

export interface AdminHooksConfig {
  enabled: boolean;
  channels: AdminHookChannel[];
}

export interface NotificationConfig {
  vapidPublicKey: string;
  vapidPrivateKey: string;
  adminHooks?: AdminHooksConfig;
}

export interface UiConfig {
  allowRegistration: boolean;
  defaultUserRole: string;
  apiRateLimit: number;
  allowUploadFile: boolean;
  maxVideoUploadSizeMB: number;
}

export interface SystemConfig {
  isInitialized: boolean;
  initializationVersion?: string;
  lastMigrationVersion?: string;
}

export interface AiProviderConfig {
  providerId: string;
  apiFormat?: 'openai_compatible';
  baseUrl: string;
  apiKey?: string;
  model: string;
  reasoningEffort?: 'high';
}

export interface AiIndexingConfig {
  chunkSize: number;
  chunkOverlap: number;
  batchSize: number;
  maxRetries: number;
  paused?: boolean;
}

export type EmbeddingOutput = { mode: 'native' } | { mode: 'dimensions'; dimensions: number };

export interface EmbeddingProviderConfig extends AiProviderConfig {
  output: EmbeddingOutput;
}

export interface AiConfig {
  schemaVersion: 2;
  revision: number;
  enabled: boolean;
  vectorEnabled: boolean;
  autoIndexEnabled: boolean;
  publicExploreVectorEnabled: boolean;
  chat: AiProviderConfig;
  embedding: EmbeddingProviderConfig;
  indexing: AiIndexingConfig;
}

// 所有配置类型联合
export type ConfigData =
  | SiteConfig
  | StorageConfig
  | SecurityConfig
  | NotificationConfig
  | UiConfig
  | SystemConfig
  | AiConfig;

// 配置更新选项
export interface ConfigUpdateOptions {
  isRequired?: boolean;
  isSystem?: boolean;
  isInitialized?: boolean;
}

// 初始化状态响应
export interface InitializationStatus {
  isInitialized: boolean;
  missingRequiredConfigs: ConfigGroup[];
  warnings: string[];
}

// 配置测试结果
export interface ConfigTestResult {
  success: boolean;
  message: string;
  details?: any;
}

// 初始化请求数据
export interface SetupRequest {
  site: {
    name: string;
    frontendUrl: string;
    description?: string;
    defaultLanguage?: string;
  };
  storage?: {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    urlPrefix: string;
    region?: string; // S3 region，默认为 'auto'
  };
  ui: {
    allowRegistration: boolean;
    defaultUserRole: string;
    apiRateLimit: number;
    allowUploadFile: boolean;
    maxVideoUploadSizeMB: number;
  };
  admin: {
    username: string;
    email: string;
    password: string;
    nickname?: string;
  };
}

// 初始化响应数据
export interface SetupResponse {
  success: boolean;
  message: string;
  data?: {
    adminUser: {
      id: string;
      username: string;
      email: string;
      role: string;
    };
    generatedKeys: {
      jwtSecret: string;
      jwtRefreshSecret: string;
      sessionSecret: string;
      vapidPublicKey: string;
      vapidPrivateKey: string;
    };
  };
}
