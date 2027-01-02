import { getMockViewerProfile, isBotMockEnabled } from '@/features/bots/devMock';
import type { Profile } from '@/types/main';
import { get, put } from '@/utils/api';
import { isTokenValid } from '@/utils/main';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { selectAtom } from 'jotai/utils';

export type ProfileUpdateRequest = Partial<NonNullable<Profile>> & {
  avatarAttachmentId?: string | null;
  coverAttachmentId?: string | null;
};

// 全局 Profile 状态（初始为 undefined，沿用现有 Profile 类型定义）
export const profileAtom = atom<Profile>(undefined as Profile);
export const authReadyAtom = atom(false);

// 启动时预热鉴权状态，避免刷新时短暂出现游客态
export const bootstrapAuthAtom = atom(null, async (_get, set) => {
  if (import.meta.env.DEV && isBotMockEnabled() && !isTokenValid()) {
    set(profileAtom, getMockViewerProfile());
    set(authReadyAtom, true);
    return;
  }

  if (!isTokenValid()) {
    set(profileAtom, undefined as Profile);
    set(authReadyAtom, true);
    return;
  }

  try {
    const res = await get('/users/me/profile');
    set(profileAtom, res.data as Profile);
  } catch {
    // token 失效或接口异常时回落为未登录态
    set(profileAtom, undefined as Profile);
  } finally {
    set(authReadyAtom, true);
  }
});

// 用户设置（目前仅包含 allowExplore，后续可扩展）
export interface UserSettings {
  allowExplore: boolean;
}

export const userSettingsAtom = atom<UserSettings>({
  allowExplore: true,
});

// 加载当前用户 Profile 并写入 atom（只管基础资料）
export const loadProfileAtom = atom(null, async (_get, set) => {
  try {
    const res = await get('/users/me/profile');
    const profile = res.data as Profile;
    set(profileAtom, profile);
  } finally {
    set(authReadyAtom, true);
  }
});

// 加载当前用户设置
export const loadUserSettingsAtom = atom(null, async (_get, set) => {
  try {
    const res = await get('/users/me/settings');
    const settings = (res.data || {}) as Partial<UserSettings>;
    set(
      userSettingsAtom,
      (prev) =>
        ({
          ...prev,
          allowExplore: settings.allowExplore ?? prev.allowExplore,
        }) as UserSettings
    );
  } catch {
    // 设置接口失败时保持默认，不影响页面
  }
});

// 局部更新 Profile（先请求后本地合并）
export const patchProfileAtom = atom(null, async (_get, set, patch: ProfileUpdateRequest) => {
  const response = await put('/users/me/profile', patch);
  set(profileAtom, response.data as Profile);
});

// 字段级选择器：组件只订阅自身关心的字段，减少不必要渲染
export const selectProfile = <T>(
  selector: (_p: Profile) => T,
  equalityFn: (_a: T, _b: T) => boolean = Object.is
) => selectAtom(profileAtom, selector, equalityFn);

// 便捷 hooks（可选）
export const useProfile = () => useAtomValue(profileAtom);
export const useSetProfile = () => useSetAtom(profileAtom);

// 统一鉴权状态，避免各页面重复拼接判断逻辑
export const authStateAtom = atom((get) => {
  const authReady = get(authReadyAtom);
  const profile = get(profileAtom);
  const isAuthenticated = !!profile?.id;

  return {
    authReady,
    isAuthenticated,
    profile,
  };
});

export const useAuthState = () => {
  const state = useAtomValue(authStateAtom);
  const devMock = import.meta.env.DEV && isBotMockEnabled();
  const tokenValid = isTokenValid() || devMock;

  return {
    ...state,
    tokenValid,
    isAuthPending: !state.authReady && tokenValid,
  };
};
