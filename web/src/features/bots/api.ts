import type { OpenKey, OpenKeyUsageLog } from '@/types/main';
import { del, get, patch, post, put } from '@/utils/api';
import {
  isBotMockEnabled,
  mockCreateBotOpenKey,
  mockCreateManagedBot,
  mockDeleteBotOpenKey,
  mockDeleteManagedBot,
  mockFetchBotOpenKeyLogs,
  mockFetchBotOpenKeys,
  mockFetchDiscoverableBots,
  mockFetchOwnedBots,
  mockFetchSubscribedBots,
  mockMarkBotAsRead,
  mockMarkBotsAsReadBatch,
  mockSubscribeToBot,
  mockUnsubscribeFromBot,
  mockUpdateBotOpenKey,
  mockUpdateManagedBot,
} from './devMock';
import type {
  BotStatus,
  BotVisibility,
  DiscoverableBotItem,
  ManagedBotItem,
  OwnedBotsResponse,
  SubscribedBotsResponse,
} from './types';

export async function fetchSubscribedBots(): Promise<SubscribedBotsResponse> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockFetchSubscribedBots();
  const res = await get('/bots/subscriptions');
  return res.data as SubscribedBotsResponse;
}

export async function subscribeToBot(
  botId: string
): Promise<{ subscribed: boolean; botId: string }> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockSubscribeToBot(botId);
  const res = await put(`/bots/${botId}/subscription`);
  return res.data;
}

export async function unsubscribeFromBot(
  botId: string
): Promise<{ subscribed: boolean; botId: string }> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockUnsubscribeFromBot(botId);
  const res = await del(`/bots/${botId}/subscription`);
  return res.data;
}

export async function markBotAsRead(botId: string, readUpTo?: string | null): Promise<void> {
  if (import.meta.env.DEV && isBotMockEnabled()) {
    mockMarkBotAsRead(botId, readUpTo);
    return;
  }
  await post(`/bots/${botId}/read`, readUpTo ? { readUpTo } : {});
}

export async function markBotsAsReadBatch(botIds: string[]): Promise<void> {
  if (botIds.length === 0) return;
  if (import.meta.env.DEV && isBotMockEnabled()) {
    mockMarkBotsAsReadBatch(botIds);
    return;
  }
  await post('/bots/subscriptions/read-batch', { botIds });
}

export async function fetchDiscoverableBots(skip = 0, limit = 50): Promise<DiscoverableBotItem[]> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockFetchDiscoverableBots();
  const res = await get('/bots/discover', { skip, limit });
  return (res.data ?? []) as DiscoverableBotItem[];
}

export async function fetchOwnedBots(): Promise<OwnedBotsResponse> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockFetchOwnedBots();
  const res = await get('/bots/mine');
  return res.data as OwnedBotsResponse;
}

export async function createManagedBot(payload: {
  username: string;
  nickname: string;
  description?: string | null;
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  visibility?: BotVisibility;
}): Promise<{ bot: ManagedBotItem; openKey: OpenKey }> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockCreateManagedBot(payload);
  const res = await post('/bots', payload);
  return res.data;
}

export async function updateManagedBot(
  botId: string,
  payload: {
    username?: string;
    nickname?: string | null;
    description?: string | null;
    avatar?: string | null;
    avatarAttachmentId?: string | null;
    cover?: string | null;
    visibility?: BotVisibility;
    status?: BotStatus;
  }
): Promise<ManagedBotItem> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockUpdateManagedBot(botId, payload);
  const res = await patch(`/bots/${botId}`, payload);
  return res.data;
}

export async function deleteManagedBot(botId: string): Promise<void> {
  if (import.meta.env.DEV && isBotMockEnabled()) {
    mockDeleteManagedBot(botId);
    return;
  }
  await del(`/bots/${botId}`);
}

export async function fetchBotOpenKeys(botId: string): Promise<OpenKey[]> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockFetchBotOpenKeys(botId);
  const res = await get(`/bots/${botId}/openkeys`);
  return (res.data ?? []) as OpenKey[];
}

export async function createBotOpenKey(botId: string, permissions?: string[]): Promise<OpenKey> {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockCreateBotOpenKey(botId, permissions);
  const res = await post(`/bots/${botId}/openkeys`, permissions ? { permissions } : {});
  return res.data;
}

export async function updateBotOpenKey(
  botId: string,
  keyId: string,
  permissions: string[]
): Promise<OpenKey> {
  if (import.meta.env.DEV && isBotMockEnabled()) {
    return mockUpdateBotOpenKey(botId, keyId, permissions);
  }
  const res = await put(`/bots/${botId}/openkeys/${keyId}`, { permissions });
  return res.data as OpenKey;
}

export async function fetchBotOpenKeyLogs(
  botId: string,
  keyId: string,
  limit = 20,
  skip = 0
): Promise<OpenKeyUsageLog[]> {
  if (import.meta.env.DEV && isBotMockEnabled()) {
    return mockFetchBotOpenKeyLogs(botId, keyId, limit, skip);
  }
  const res = await get(`/bots/${botId}/openkeys/${keyId}/logs`, { limit, skip });
  return (res.data ?? []) as OpenKeyUsageLog[];
}

export async function deleteBotOpenKey(botId: string, keyId: string): Promise<void> {
  if (import.meta.env.DEV && isBotMockEnabled()) {
    mockDeleteBotOpenKey(botId, keyId);
    return;
  }
  await del(`/bots/${botId}/openkeys/${keyId}`);
}

export async function adminUpdateBotGovernance(
  botId: string,
  payload: { official?: boolean; adminDisabled?: boolean; semanticIndexEnabled?: boolean }
) {
  if (import.meta.env.DEV && isBotMockEnabled()) return mockUpdateManagedBot(botId, payload);
  const res = await patch(`/admin/bots/${botId}`, payload);
  return res.data;
}
