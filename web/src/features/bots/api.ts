import type { OpenKey } from '@/types/main';
import { del, get, patch, post, put } from '@/utils/api';
import type {
  BotStatus,
  BotVisibility,
  DiscoverableBotItem,
  ManagedBotItem,
  OwnedBotsResponse,
  SubscribedBotsResponse,
} from './types';

export async function fetchSubscribedBots(): Promise<SubscribedBotsResponse> {
  const res = await get('/bots/subscriptions');
  return res.data as SubscribedBotsResponse;
}

export async function subscribeToBot(
  botId: string
): Promise<{ subscribed: boolean; botId: string }> {
  const res = await put(`/bots/${botId}/subscription`);
  return res.data;
}

export async function unsubscribeFromBot(
  botId: string
): Promise<{ subscribed: boolean; botId: string }> {
  const res = await del(`/bots/${botId}/subscription`);
  return res.data;
}

export async function markBotAsRead(botId: string, readUpTo?: string | null): Promise<void> {
  await post(`/bots/${botId}/read`, readUpTo ? { readUpTo } : {});
}

export async function markBotsAsReadBatch(botIds: string[]): Promise<void> {
  if (botIds.length === 0) return;
  await post('/bots/subscriptions/read-batch', { botIds });
}

export async function fetchDiscoverableBots(skip = 0, limit = 50): Promise<DiscoverableBotItem[]> {
  const res = await get('/bots/discover', { skip, limit });
  return (res.data ?? []) as DiscoverableBotItem[];
}

export async function fetchOwnedBots(): Promise<OwnedBotsResponse> {
  const res = await get('/bots/mine');
  return res.data as OwnedBotsResponse;
}

export async function createManagedBot(payload: {
  username: string;
  nickname: string;
  description?: string | null;
  avatar?: string | null;
  visibility?: BotVisibility;
}): Promise<{ bot: ManagedBotItem; openKey: OpenKey }> {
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
    cover?: string | null;
    visibility?: BotVisibility;
    status?: BotStatus;
  }
): Promise<ManagedBotItem> {
  const res = await patch(`/bots/${botId}`, payload);
  return res.data;
}

export async function deleteManagedBot(botId: string): Promise<void> {
  await del(`/bots/${botId}`);
}

export async function fetchBotOpenKeys(botId: string): Promise<OpenKey[]> {
  const res = await get(`/bots/${botId}/openkeys`);
  return (res.data ?? []) as OpenKey[];
}

export async function createBotOpenKey(botId: string, permissions?: string[]): Promise<OpenKey> {
  const res = await post(`/bots/${botId}/openkeys`, permissions ? { permissions } : {});
  return res.data;
}

export async function deleteBotOpenKey(botId: string, keyId: string): Promise<void> {
  await del(`/bots/${botId}/openkeys/${keyId}`);
}

export async function adminUpdateBotGovernance(
  botId: string,
  payload: { official?: boolean; status?: BotStatus; semanticIndexEnabled?: boolean }
) {
  const res = await patch(`/admin/bots/${botId}`, payload);
  return res.data;
}
