export type BotVisibility = 'public' | 'unlisted' | 'owner_only';
export type BotStatus = 'active' | 'disabled';

export const BOT_UNREAD_DIGEST_MIN_SUBSCRIBED = 5;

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
    avatar?: string | null;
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

export type ExploreFeedSource =
  | { kind: 'explore' }
  | { kind: 'unread_digest'; lockedBotIds: string[] }
  | { kind: 'bot'; botId: string; username: string };
