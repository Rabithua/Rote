import { and, eq, ne } from 'drizzle-orm';
import { users } from '../../drizzle/schema';
import {
  releaseReplacedProfileAttachments,
  resolveProfileMediaUpdate,
  type ProfileMediaLifecycleOptions,
} from '../../profile/mediaLifecycle';
import db from '../drizzle';
import { DATABASE_ERROR_CODES, DatabaseError } from './common';
import { getUserOAuthBindings } from './userOAuth';
import { getMySettings } from './userSettings';

export type EditProfileInput = {
  avatar?: string | null;
  avatarAttachmentId?: string | null;
  nickname?: string | null;
  description?: string | null;
  cover?: string | null;
  coverAttachmentId?: string | null;
  username?: string;
};

export async function updateUserProfileInTransaction(
  transaction: any,
  userid: string,
  data: EditProfileInput,
  mediaOptions?: ProfileMediaLifecycleOptions
) {
  const [currentUser] = await transaction
    .select()
    .from(users)
    .where(eq(users.id, userid))
    .limit(1)
    .for('update');
  if (!currentUser) throw new DatabaseError('User not found');

  if (data.username !== undefined) {
    const existingUser = await transaction
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, data.username), ne(users.id, userid)))
      .limit(1);
    if (existingUser.length > 0) {
      throw new DatabaseError(
        'Username already exists',
        new Error('Username already exists'),
        DATABASE_ERROR_CODES.usernameAlreadyExists
      );
    }
  }

  const resolvedMedia = await resolveProfileMediaUpdate(transaction, userid, data, mediaOptions);
  const updateData: {
    avatar?: string | null;
    nickname?: string | null;
    description?: string | null;
    cover?: string | null;
    username?: string;
    updatedAt: Date;
  } = {
    updatedAt: new Date(),
  };
  if (resolvedMedia.avatar !== undefined) updateData.avatar = resolvedMedia.avatar;
  if (data.nickname !== undefined) updateData.nickname = data.nickname || null;
  if (data.description !== undefined) updateData.description = data.description || null;
  if (resolvedMedia.cover !== undefined) updateData.cover = resolvedMedia.cover;
  if (data.username !== undefined) updateData.username = data.username;

  const [updatedUser] = await transaction
    .update(users)
    .set(updateData)
    .where(eq(users.id, userid))
    .returning();
  await releaseReplacedProfileAttachments(
    transaction,
    userid,
    { avatar: currentUser.avatar, cover: currentUser.cover },
    { avatar: updatedUser.avatar, cover: updatedUser.cover },
    mediaOptions
  );
  return updatedUser;
}

export async function editMyProfile(
  userid: string,
  data: EditProfileInput
): Promise<{
  id: string;
  email: string | null;
  username: string;
  nickname: string | null;
  description: string | null;
  avatar: string | null;
  cover: string | null;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}> {
  try {
    const user = await db.transaction(async (transaction) =>
      updateUserProfileInTransaction(transaction, userid, data)
    );

    return {
      id: user.id,
      email: user.email,
      username: user.username,
      nickname: user.nickname,
      description: user.description,
      avatar: user.avatar,
      cover: user.cover,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  } catch (error: any) {
    // 处理 PostgreSQL 唯一约束冲突错误
    if (error?.code === '23505' || error?.cause?.code === '23505') {
      throw new DatabaseError(
        'Username already exists',
        error,
        DATABASE_ERROR_CODES.usernameAlreadyExists
      );
    }
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw new DatabaseError('Failed to update user profile', error);
  }
}

export async function getUserInfoByUsername(username: string): Promise<{
  id: string;
  avatar: string | null;
  cover: string | null;
  nickname: string | null;
  username: string;
  createdAt: Date;
  description: string | null;
  certified: boolean;
  isBot: boolean;
  accountType: 'human' | 'bot';
}> {
  try {
    const [user] = await db
      .select({
        id: users.id,
        avatar: users.avatar,
        cover: users.cover,
        nickname: users.nickname,
        username: users.username,
        createdAt: users.createdAt,
        description: users.description,
        certified: users.emailVerified,
        accountType: users.accountType,
      })
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (!user) {
      throw new DatabaseError('User not found');
    }

    return {
      ...user,
      isBot: user.accountType === 'bot',
    };
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw new DatabaseError(`Failed to get user info: ${username}`, error);
  }
}

export async function getMyProfile(userId: string): Promise<{
  id: string;
  certified: boolean;
  email: string | null;
  username: string;
  nickname: string | null;
  description: string | null;
  avatar: string | null;
  cover: string | null;
  role: string;
  createdAt: Date;
  updatedAt: Date;
  allowExplore: boolean;
  oauthBindings: Array<{
    provider: string;
    providerId: string;
    providerUsername: string | null;
  }>;
  hasPassword: boolean;
  phoneMasked: string | null;
  phoneVerifiedAt: Date | null;
}> {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new DatabaseError('User not found');
    }

    // 读取或构建用户设置（目前仅包含 allowExplore）
    const setting = await getMySettings(userId);
    const allowExplore = setting.allowExplore;

    // 获取用户的所有 OAuth 绑定（支持多个 OAuth 提供商）
    const oauthBindings = await getUserOAuthBindings(userId);

    return {
      id: user.id,
      certified: user.emailVerified,
      email: user.email,
      username: user.username,
      nickname: user.nickname,
      description: user.description,
      avatar: user.avatar,
      cover: user.cover,
      role: user.role,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      allowExplore,
      hasPassword: !!user.passwordhash,
      phoneMasked: user.phoneMasked ?? null,
      phoneVerifiedAt: user.phoneVerifiedAt ?? null,
      // 注意：authProvider 已移除，主登录方式可以通过 passwordhash 和 oauthBindings 推断
      // - 如果有 passwordhash，主登录方式是 'local'
      // - 如果没有 passwordhash 但有 oauthBindings，主登录方式是第一个绑定的提供商
      oauthBindings: oauthBindings.map((binding) => ({
        provider: binding.provider,
        providerId: binding.providerId,
        providerUsername: binding.providerUsername,
      })), // 返回完整的绑定信息
    };
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }
    throw new DatabaseError(`Failed to get user profile: ${userId}`, error);
  }
}
