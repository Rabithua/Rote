import { assertProfileContentAllowed } from '../moderation/service';
import { editMyProfile, getMyProfile } from '../utils/dbMethods';
import { getClientIp } from '../utils/main';
import { UsernameUpdateZod } from '../utils/zod';
import { defineMcpTool } from './registry';
import { requireAuth } from './shared';
import type { McpTool } from './types';

export const profileTools: McpTool[] = [
  defineMcpTool('profile_get', async (c) => await getMyProfile(requireAuth(c).userId)),
  defineMcpTool('profile_update', async (c, args) => {
    const auth = requireAuth(c);
    if (args.username !== undefined) UsernameUpdateZod.parse({ username: args.username });
    await assertProfileContentAllowed({
      nickname: args.nickname,
      description: args.description,
      username: args.username,
      avatar: args.avatar,
      cover: args.cover,
      avatarAttachmentId: args.avatarAttachmentId,
      coverAttachmentId: args.coverAttachmentId,
      user: { id: auth.userId },
      ip: getClientIp(c),
    });
    return await editMyProfile(auth.userId, args);
  }),
];
