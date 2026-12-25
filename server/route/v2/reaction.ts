import { Hono } from 'hono';
import type { User } from '../../drizzle/schema';
import { optionalJWT } from '../../middleware/jwtAuth';
import { isPresetReaction, mayAddReaction } from '../../reactions/policy';
import { reactionActorName } from '../../push/reactionPresentation';
import { assertContentAllowed, isCustomReactionAllowed } from '../../moderation/service';
import type { SecurityConfig } from '../../types/config';
import type { HonoContext, HonoVariables } from '../../types/hono';
import { assertUsersMayInteract } from '../../userBlocks/service';
import { getConfig } from '../../utils/config';
import { addReaction, findRoteById, removeReaction } from '../../utils/dbMethods';
import { createResponse, getClientIp, isValidUUID } from '../../utils/main';
import { ReactionCreateZod } from '../../utils/zod';

// 反应相关路由
const reactionsRouter = new Hono<{ Variables: HonoVariables }>();

// 为 reactions 路由添加可选JWT认证
reactionsRouter.use('*', optionalJWT);

// 添加反应
reactionsRouter.post('/', async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const body = await c.req.json();
  const { type, roteid, visitorId, visitorInfo, metadata } = body;

  // 如果用户未登录，visitorId 是必需的
  if (!user && !visitorId) {
    throw new Error('Visitor ID is required for unauthenticated users');
  }

  // 验证输入长度和格式
  ReactionCreateZod.parse(body);

  const securityConfig = await getConfig<SecurityConfig>('security');
  const allowCustomReactions = isCustomReactionAllowed(securityConfig);

  if (!mayAddReaction(Boolean(user), type, allowCustomReactions)) {
    const errorCode = user ? 'custom_reaction_not_allowed' : 'anonymous_reaction_not_allowed';
    return c.json(createResponse(null, errorCode, 403), 403);
  }

  if (user && !isPresetReaction(type)) {
    await assertContentAllowed({
      scene: 'reaction',
      texts: [type],
      user,
      ip: getClientIp(c),
    });
  }

  // 验证 roteid 格式（zod 已经验证了 UUID 格式，但保留双重检查）
  if (!isValidUUID(roteid)) {
    throw new Error('Invalid rote ID format');
  }

  // 检查笔记是否存在
  const rote = await findRoteById(roteid);
  if (!rote) {
    throw new Error('Rote not found');
  }
  if (user) {
    await assertUsersMayInteract(user.id, rote.authorid);
  }

  // 构建反应数据
  const reactionData: any = {
    type,
    roteid,
    metadata,
  };

  if (user) {
    // 已登录用户
    reactionData.userid = user.id;
    reactionData.actorName = reactionActorName(user.nickname, user.username);
  } else {
    // 访客用户（visitorId 已在前面验证）
    reactionData.visitorId = visitorId;
    reactionData.visitorInfo = visitorInfo;
  }

  const reaction = await addReaction(reactionData);
  return c.json(createResponse(reaction), 201);
});

// 删除反应
reactionsRouter.delete('/:roteid/:type', async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const roteid = c.req.param('roteid');
  const type = c.req.param('type');
  const visitorId = c.req.query('visitorId');

  if (!type || !roteid) {
    throw new Error('Type and rote ID are required');
  }

  // 验证 roteid 格式
  if (!isValidUUID(roteid)) {
    throw new Error('Invalid rote ID format');
  }

  // 构建删除条件
  const removeData: any = {
    type,
    roteid,
  };

  if (user) {
    removeData.userid = user.id;
  } else {
    if (!visitorId) {
      throw new Error('Visitor ID is required for unauthenticated users');
    }
    removeData.visitorId = visitorId;
  }

  const result = await removeReaction(removeData);
  return c.json(createResponse(result), 200);
});

export default reactionsRouter;
