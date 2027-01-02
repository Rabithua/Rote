import type { BotStatus, BotVisibility } from '../drizzle/schema';

export const BOT_UNREAD_DIGEST_MIN_SUBSCRIBED = 5;
export const BOT_UNREAD_DIGEST_MIN_UNREAD = 3;
export const PRO_DEFAULT_BOT_LIMIT = 10;

export const BOT_ERROR_CODES = {
  botLoginNotAllowed: 'bot_login_not_allowed',
  botDisabled: 'bot_disabled',
  botSuspended: 'bot_suspended',
  botAllowExploreForbidden: 'bot_allow_explore_forbidden',
  botNotFound: 'bot_not_found',
  botNotSubscribable: 'bot_not_subscribable',
  botCreationRequiresPro: 'bot_creation_requires_pro',
  botLimitReached: 'bot_limit_reached',
  botPublishRateLimited: 'bot_publish_rate_limited',
  botOwnershipRequired: 'bot_ownership_required',
  botUsernameUnavailable: 'bot_username_unavailable',
  botInvalidPermissions: 'bot_invalid_permissions',
  botInvalidAttachment: 'bot_invalid_attachment',
} as const;

export type BotErrorCode = (typeof BOT_ERROR_CODES)[keyof typeof BOT_ERROR_CODES];

export class BotError extends Error {
  constructor(
    public readonly code: BotErrorCode,
    message: string,
    public readonly status: 400 | 401 | 403 | 404 | 409 | 429 = 400
  ) {
    super(message);
    this.name = 'BotError';
  }
}

export interface BotOwnerSummary {
  id: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
}

export interface PublicBotMetadata {
  visibility: BotVisibility;
  status: BotStatus;
  adminDisabled: boolean;
  official: boolean;
  owner: {
    username: string;
    nickname: string | null;
    avatar: string | null;
  };
  viewerHasSubscribed?: boolean;
}

export interface SubscribedBotItem {
  botId: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
  description: string | null;
  official: boolean;
  visibility: BotVisibility;
  latestNoteAt: string | null;
  lastReadAt: string | null;
  hasUnread: boolean;
  subscribedAt: string;
}

export interface SubscribedBotsResponse {
  items: SubscribedBotItem[];
  unreadBotCount: number;
  totalSubscribedCount: number;
}

export interface DiscoverableBotItem {
  botId: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
  description: string | null;
  official: boolean;
  visibility: BotVisibility;
  owner: {
    username: string;
    nickname: string | null;
    avatar: string | null;
  };
  latestNoteAt: string | null;
  viewerHasSubscribed: boolean;
}

export interface ManagedBotItem {
  botId: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
  cover: string | null;
  description: string | null;
  visibility: BotVisibility;
  status: BotStatus;
  adminDisabled: boolean;
  official: boolean;
  semanticIndexEnabled: boolean;
  latestNoteAt: string | null;
  openKeyCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OwnedBotsResponse {
  items: ManagedBotItem[];
  canCreate: boolean;
  limit: number | null;
  usedCount: number;
}
