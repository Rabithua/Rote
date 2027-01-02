import { Hono } from 'hono';
import { z } from 'zod';
import {
  createBotForOwner,
  createBotOpenKey,
  deleteBotForOwner,
  deleteBotOpenKey,
  discoverBots,
  getBotOpenKeyLogs,
  getOwnedBots,
  getSubscribedBots,
  getUnreadDigestNotes,
  listBotOpenKeys,
  markBotRead,
  markBotsReadBatch,
  subscribeBot,
  unsubscribeBot,
  updateBotForOwner,
  updateBotOpenKey,
} from '../../bots/service';
import { BotError } from '../../bots/types';
import type { User } from '../../drizzle/schema';
import { authenticateJWT } from '../../middleware/jwtAuth';
import type { HonoContext, HonoVariables } from '../../types/hono';
import { createResponse, getClientIp, isValidUUID } from '../../utils/main';
import { UsernameUpdateZod } from '../../utils/zod';

const botsRouter = new Hono<{ Variables: HonoVariables }>();

const BotVisibilityZod = z.enum(['public', 'unlisted', 'owner_only']);
const BotStatusZod = z.enum(['active', 'disabled']);
const NullableText = z.string().nullable().optional();

const CreateBotZod = z.object({
  username: UsernameUpdateZod.shape.username,
  nickname: z.string().trim().min(1, 'Nickname is required').max(100),
  description: z.string().max(500).nullable().optional(),
  avatar: NullableText,
  avatarAttachmentId: z.string().uuid().nullable().optional(),
  cover: NullableText,
  coverAttachmentId: z.string().uuid().nullable().optional(),
  visibility: BotVisibilityZod.optional(),
});

const UpdateBotZod = z.object({
  username: UsernameUpdateZod.shape.username.optional(),
  nickname: z.string().trim().min(1).max(100).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  avatar: NullableText,
  avatarAttachmentId: z.string().uuid().nullable().optional(),
  cover: NullableText,
  coverAttachmentId: z.string().uuid().nullable().optional(),
  visibility: BotVisibilityZod.optional(),
  status: BotStatusZod.optional(),
});

const MarkReadZod = z.object({
  readUpTo: z.string().datetime().nullable().optional(),
});

const MarkReadBatchZod = z.object({
  botIds: z.array(z.string().uuid()).min(1).max(100),
});

const CreateOpenKeyZod = z.object({
  permissions: z.array(z.string().min(1).max(64)).min(1).max(50).optional(),
});

const UpdateOpenKeyZod = z.object({
  permissions: z.array(z.string().min(1).max(64)).min(1).max(50),
});

function parsePagination(c: HonoContext, defaultLimit = 20, maxLimit = 100) {
  const skipRaw = c.req.query('skip');
  const limitRaw = c.req.query('limit');
  const skip = skipRaw ? Math.max(0, Number.parseInt(skipRaw, 10) || 0) : 0;
  const parsedLimit = limitRaw ? Number.parseInt(limitRaw, 10) : defaultLimit;
  const limit = Math.min(
    maxLimit,
    Math.max(1, Number.isNaN(parsedLimit) ? defaultLimit : parsedLimit)
  );
  return { skip, limit };
}

function handleBotError(c: HonoContext, error: unknown) {
  if (error instanceof BotError) {
    return c.json(
      {
        ...createResponse(null, error.message, error.status),
        errorCode: error.code,
      },
      error.status
    );
  }
  if (error instanceof z.ZodError) {
    return c.json(createResponse(null, error.issues[0]?.message || 'Invalid input', 400), 400);
  }
  throw error;
}

function assertBotUuid(c: HonoContext, paramName = 'botId'): string | Response {
  const id = c.req.param(paramName);
  if (!id || !isValidUUID(id)) {
    return c.json(createResponse(null, 'Invalid bot ID', 400), 400);
  }
  return id;
}

botsRouter.use('*', authenticateJWT);

// ============================================================================
// Consumer Endpoints (Explore Feed, Subscriptions, Unread Cursors, Discovery)
// ============================================================================

botsRouter.get('/subscriptions', async (c: HonoContext) => {
  const user = c.get('user') as User;
  const data = await getSubscribedBots(user.id);
  return c.json(createResponse(data), 200);
});

botsRouter.post('/subscriptions/read-batch', async (c: HonoContext) => {
  try {
    const user = c.get('user') as User;
    const body = MarkReadBatchZod.parse(await c.req.json());
    const data = await markBotsReadBatch(user.id, body.botIds);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.get('/feed/unread', async (c: HonoContext) => {
  const user = c.get('user') as User;
  const { skip, limit } = parsePagination(c, 20, 50);
  const rawBotIds = [
    ...(c.req.queries('botId') ?? []),
    ...(c.req.queries('botIds') ?? []).flatMap((v) => v.split(',')),
  ]
    .map((id) => id.trim())
    .filter((id) => isValidUUID(id));

  const data = await getUnreadDigestNotes({
    subscriberId: user.id,
    botIds: rawBotIds.length > 0 ? rawBotIds : undefined,
    skip,
    limit,
  });
  return c.json(createResponse(data), 200);
});

botsRouter.get('/discover', async (c: HonoContext) => {
  const user = c.get('user') as User;
  const { skip, limit } = parsePagination(c, 50, 100);
  const data = await discoverBots({
    viewerId: user.id,
    skip,
    limit,
  });
  return c.json(createResponse(data), 200);
});

// ============================================================================
// Owner Management Endpoints (My Bots & Bot OpenKeys)
// ============================================================================

botsRouter.get('/mine', async (c: HonoContext) => {
  const user = c.get('user') as User;
  const data = await getOwnedBots(user);
  return c.json(createResponse(data), 200);
});

botsRouter.post('/', async (c: HonoContext) => {
  try {
    const user = c.get('user') as User;
    const input = CreateBotZod.parse(await c.req.json());
    const data = await createBotForOwner({
      owner: user,
      username: input.username,
      nickname: input.nickname,
      description: input.description,
      avatar: input.avatar,
      avatarAttachmentId: input.avatarAttachmentId,
      cover: input.cover,
      coverAttachmentId: input.coverAttachmentId,
      visibility: input.visibility,
      ip: getClientIp(c),
    });
    return c.json(createResponse(data), 201);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.put('/:botId/subscription', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const data = await subscribeBot(user.id, botId);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.delete('/:botId/subscription', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  const user = c.get('user') as User;
  const data = await unsubscribeBot(user.id, botId);
  return c.json(createResponse(data), 200);
});

botsRouter.post('/:botId/read', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const rawBody = await c.req.json().catch(() => ({}));
    const body = MarkReadZod.parse(rawBody);
    const data = await markBotRead(user.id, botId, body.readUpTo);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.patch('/:botId', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const input = UpdateBotZod.parse(await c.req.json());
    const data = await updateBotForOwner({
      owner: user,
      botId,
      username: input.username,
      nickname: input.nickname,
      description: input.description,
      avatar: input.avatar,
      avatarAttachmentId: input.avatarAttachmentId,
      cover: input.cover,
      coverAttachmentId: input.coverAttachmentId,
      visibility: input.visibility,
      status: input.status,
      ip: getClientIp(c),
    });
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.delete('/:botId', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const data = await deleteBotForOwner(botId, user.id);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.get('/:botId/openkeys', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const data = await listBotOpenKeys(botId, user.id);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.post('/:botId/openkeys', async (c: HonoContext) => {
  const botId = assertBotUuid(c);
  if (botId instanceof Response) return botId;
  try {
    const user = c.get('user') as User;
    const rawBody = await c.req.json().catch(() => ({}));
    const body = CreateOpenKeyZod.parse(rawBody);
    const data = await createBotOpenKey(botId, user.id, body.permissions);
    return c.json(createResponse(data), 201);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.put('/:botId/openkeys/:keyId', async (c: HonoContext) => {
  const botId = assertBotUuid(c, 'botId');
  if (botId instanceof Response) return botId;
  const keyId = assertBotUuid(c, 'keyId');
  if (keyId instanceof Response) return keyId;
  try {
    const user = c.get('user') as User;
    const rawBody = await c.req.json().catch(() => ({}));
    const body = UpdateOpenKeyZod.parse(rawBody);
    const data = await updateBotOpenKey(botId, user.id, keyId, body.permissions);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.get('/:botId/openkeys/:keyId/logs', async (c: HonoContext) => {
  const botId = assertBotUuid(c, 'botId');
  if (botId instanceof Response) return botId;
  const keyId = assertBotUuid(c, 'keyId');
  if (keyId instanceof Response) return keyId;
  try {
    const user = c.get('user') as User;
    const { skip, limit } = parsePagination(c, 50, 100);
    const data = await getBotOpenKeyLogs(botId, user.id, keyId, limit, skip);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

botsRouter.delete('/:botId/openkeys/:keyId', async (c: HonoContext) => {
  const botId = assertBotUuid(c, 'botId');
  if (botId instanceof Response) return botId;
  const keyId = assertBotUuid(c, 'keyId');
  if (keyId instanceof Response) return keyId;
  try {
    const user = c.get('user') as User;
    const data = await deleteBotOpenKey(botId, user.id, keyId);
    return c.json(createResponse(data), 200);
  } catch (error) {
    return handleBotError(c, error);
  }
});

export default botsRouter;
