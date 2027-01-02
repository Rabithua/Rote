import { Context } from 'hono';
import type { AccountType, Bot } from '../drizzle/schema';

// 安全用户类型（不包含敏感信息）
export type SafeUser = {
  id: string;
  certified: boolean;
  emailVerified: boolean;
  phoneMasked: string | null;
  phoneHash: string | null;
  phoneVerifiedAt: Date | null;
  phoneVerifyMethod: string | null;
  passwordhash: Buffer | null;
  salt: Buffer | null;
  email: string | null;
  username: string;
  nickname: string | null;
  description: string | null;
  avatar: string | null;
  cover: string | null;
  role: string;
  accountType: 'human' | 'bot';
  createdAt: Date;
  updatedAt: Date;
};

// Hono Context Variables 类型定义
export interface HonoVariables {
  user?: SafeUser;
  dynamicApiUrl?: string;
  dynamicFrontendUrl?: string;
  mcpAuth?: {
    token: string;
    userId: string;
    clientId: string;
    scopes: string[];
    resource: string;
  };
  openKey?: {
    id: string;
    userid: string;
    permissions: string[];
    createdAt: Date;
    updatedAt: Date;
  } | null;
  openKeyActor?: {
    accountType: AccountType;
    bot: Bot | null;
  } | null;
}

// 扩展 Hono Context 类型
export type HonoContext = Context<{
  Variables: HonoVariables;
}>;
