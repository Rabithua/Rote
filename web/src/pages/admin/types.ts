export interface SystemConfig {
  features?: {
    cnComplianceEnabled?: boolean;
  };
  site?: {
    name: string;
    frontendUrl: string;
    description?: string;
    defaultLanguage?: string;
    allowedOrigins?: string[];
    icpRecord?: string;
    announcement?: {
      enabled: boolean;
      content: string;
      link?: string;
    };
    customMetaTags?: string;
    customHeadScripts?: string;
  };
  storage?: {
    endpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    urlPrefix: string;
    region?: string;
  };
  security?: {
    jwtAccessExpiry?: string;
    jwtRefreshExpiry?: string;
    passkey?: {
      enabled?: boolean;
      rpName?: string;
      rpId?: string;
      origin?: string;
    };
    requireCertifiedUserForExplore?: boolean;
    // TODO: 下下次更新移除 requireVerifiedEmailForExplore 旧配置键兼容。
    requireVerifiedEmailForExplore?: boolean;
    allowCustomReactions?: boolean;
    contentModeration?: ContentModerationSettings;
    phoneVerification?: PhoneVerificationSettings;
    oauth?: {
      enabled?: boolean;
      providers?: Record<string, any>;
    };
  };
  ui?: {
    theme?: string;
    language?: string;
    allowRegistration?: boolean;
    defaultUserRole?: string;
    apiRateLimit?: number;
    allowUploadFile?: boolean;
    maxVideoUploadSizeMB?: number;
  };
  notification?: {
    vapidPublicKey?: string;
    vapidPrivateKey?: string;
    adminHooks?: AdminHooksConfig;
  };
  ai?: {
    schemaVersion: 2;
    revision: number;
    enabled?: boolean;
    vectorEnabled?: boolean;
    autoIndexEnabled?: boolean;
    publicExploreVectorEnabled?: boolean;
    chat?: AiProviderConfig;
    embedding?: AiProviderConfig & {
      output: EmbeddingOutput;
    };
    indexing?: {
      chunkSize?: number;
      chunkOverlap?: number;
      batchSize?: number;
      maxRetries?: number;
      paused?: boolean;
    };
  };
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

export type TencentBlockSuggestion = 'Block' | 'Review';
export type ModerationFailurePolicy = 'fail_open' | 'fail_closed';

export interface TencentContentModerationSettings {
  enabled: boolean;
  configured?: boolean;
  envConfigured?: boolean;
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

export interface ContentModerationSettings {
  enabled: boolean;
  builtinCategories?: Array<'violence_weapons' | 'politics' | 'pornography' | 'illegal_black'>;
  blockWords: string[];
  allowWords?: string[];
  checkPublicNotes: boolean;
  checkProfile: boolean;
  checkReactions: boolean;
  checkImages?: boolean;
  tencent?: TencentContentModerationSettings;
}

export type AdminHookEvent = 'user.registered' | 'note.public.created';

export type AdminHookChannel =
  | {
      enabled: boolean;
      events: AdminHookEvent[];
      group?: string;
      icon?: string;
      id: string;
      key: string;
      name: string;
      serverUrl?: string;
      sound?: string;
      type: 'bark';
    }
  | {
      enabled: boolean;
      events: AdminHookEvent[];
      headers?: Record<string, string>;
      id: string;
      name: string;
      type: 'http';
      url: string;
    }
  | {
      enabled: boolean;
      events: AdminHookEvent[];
      id: string;
      name: string;
      type: 'admin_pwa';
    };

export interface AdminHooksConfig {
  enabled: boolean;
  channels: AdminHookChannel[];
}

export interface AiProviderConfig {
  providerId: string;
  apiFormat?: 'openai_compatible';
  baseUrl: string;
  apiKey?: string;
  model: string;
  reasoningEffort?: 'high';
}

export interface AiProviderPreset {
  id: string;
  name: string;
  apiFormat: 'openai_compatible';
  baseUrl: string;
  capabilities: Array<'chat' | 'embedding'>;
  chatModels: string[];
  embeddingModels: string[];
  requiresApiKey: boolean;
}

export interface DashboardStats {
  globalStats: {
    users: number;
    rotes: number;
    articles: number;
    attachments: number;
    embeddingJobs: {
      pending: number;
      running: number;
      succeeded: number;
      failed: number;
    };
  };
  topUsersByNotes: Array<{
    id: string;
    username: string;
    email: string | null;
    nickname: string | null;
    avatar: string | null;
    roteCount: number;
    articleCount: number;
    createdAt: string;
  }>;
  topUsersByApi: Array<{
    id: string;
    username: string;
    email: string | null;
    nickname: string | null;
    avatar: string | null;
    apiCallCount: number;
  }>;
  topUsersByStorage: Array<{
    id: string;
    username: string;
    email: string | null;
    nickname: string | null;
    avatar: string | null;
    storageUsage: number | string;
  }>;
  topUsersByTokenUsage: Array<{
    id: string;
    username: string;
    email: string | null;
    nickname: string | null;
    avatar: string | null;
    tokenUsage: number | string;
  }>;
}

export type EmbeddingOutput = { mode: 'native' } | { mode: 'dimensions'; dimensions: number };
