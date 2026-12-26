import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { User } from '../../drizzle/schema';
import { authenticateJWT, optionalJWT } from '../../middleware/jwtAuth';
import { assertPublicNoteContentAllowed } from '../../moderation/service';
import { createUserNote, deleteUserNote, updateUserNote } from '../../notes/actions';
import type { HonoContext, HonoVariables } from '../../types/hono';
import {
  findMyRandomRote,
  findMyRote,
  findPublicRote,
  findRandomPublicRote,
  findRoteById,
  findRotesByIds,
  findUserPublicRote,
  getUserInfoByUsername,
  searchMyRotes,
  searchPublicRotes,
  searchUserPublicRotes,
} from '../../utils/dbMethods';
import { bodyTypeCheck, createResponse, getClientIp, isValidUUID } from '../../utils/main';
import { NoteCreateZod, NoteUpdateZod, SearchKeywordZod } from '../../utils/zod';

// 笔记相关路由
const notesRouter = new Hono<{ Variables: HonoVariables }>();

async function authenticateBatchRead(c: HonoContext, next: () => Promise<void>) {
  // A supplied credential must authenticate; a partial guest result cannot
  // acknowledge the private note bodies requested by synchronization.
  const authenticate = c.req.header('authorization') !== undefined ? authenticateJWT : optionalJWT;
  return authenticate(c, next);
}

// 创建笔记
notesRouter.post('/', authenticateJWT, bodyTypeCheck, async (c: HonoContext) => {
  const body = await c.req.json();
  const input = NoteCreateZod.parse(body);
  const user = c.get('user') as User;
  const idempotencyKey = c.req.header('Idempotency-Key')?.toLowerCase();
  if (idempotencyKey !== undefined && !isValidUUID(idempotencyKey)) {
    throw new HTTPException(400, { message: 'invalid_note_create_identity' });
  }
  if ((input.state || 'private') === 'public') {
    const articleId =
      typeof input.articleId === 'string' ? input.articleId : (input.articleIds?.[0] ?? null);
    await assertPublicNoteContentAllowed({
      title: input.title,
      content: input.content,
      tags: input.tags,
      articleId,
      attachmentIds: input.attachmentIds,
      user,
      ip: getClientIp(c),
    });
  }
  const note = await createUserNote(user.id, input, idempotencyKey);
  return c.json(createResponse(note), 201);
});

// 获取随机笔记 - 移到前面避免被当作ID匹配
notesRouter.get('/random', optionalJWT, async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  let rote: any;

  if (user) {
    rote = await findMyRandomRote(user.id);
  } else {
    rote = await findRandomPublicRote();
  }

  return c.json(createResponse(rote), 200);
});

// 搜索当前用户的笔记
notesRouter.get('/search', authenticateJWT, async (c: HonoContext) => {
  const keyword = c.req.query('keyword');
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');
  const archived = c.req.query('archived');
  const user = c.get('user') as User;

  // 验证搜索关键词
  if (keyword && typeof keyword === 'string') {
    SearchKeywordZod.parse({ keyword });
  } else {
    throw new Error('Keyword is required');
  }

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  const tag = c.req.query('tag') || c.req.query('tag[]');
  if (tag) {
    let tags: string[] = [];
    if (Array.isArray(tag)) {
      tags = tag
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => (t as string).trim());
    } else if (typeof tag === 'string' && tag.trim().length > 0) {
      tags = [tag.trim()];
    }

    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数（排除已知的查询参数和数组格式的 tag）
  const excludedKeys = ['skip', 'limit', 'archived', 'keyword', 'tag', 'tag[]', 'type'];
  Object.entries(query).forEach(([key, value]) => {
    if (!excludedKeys.includes(key) && value !== undefined) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  const rotes = await searchMyRotes(
    user.id,
    keyword,
    parsedSkip,
    parsedLimit,
    filter,
    archived ? (archived === 'true' ? true : false) : undefined
  );

  return c.json(createResponse(rotes), 200);
});

// 搜索公开笔记
notesRouter.get('/search/public', optionalJWT, async (c: HonoContext) => {
  const viewer = c.get('user') as User | undefined;
  const keyword = c.req.query('keyword');
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');

  // 验证搜索关键词
  if (keyword && typeof keyword === 'string') {
    SearchKeywordZod.parse({ keyword });
  } else {
    throw new Error('Keyword is required');
  }

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  const tag = c.req.query('tag') || c.req.query('tag[]');
  if (tag) {
    let tags: string[] = [];
    if (Array.isArray(tag)) {
      tags = tag
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => (t as string).trim());
    } else if (typeof tag === 'string' && tag.trim().length > 0) {
      tags = [tag.trim()];
    }

    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数（排除已知的查询参数和数组格式的 tag）
  const excludedKeys = ['skip', 'limit', 'keyword', 'tag', 'tag[]', 'type'];
  Object.entries(query).forEach(([key, value]) => {
    if (!excludedKeys.includes(key) && value !== undefined) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  const rotes = await searchPublicRotes(keyword, parsedSkip, parsedLimit, filter, viewer?.id);

  return c.json(createResponse(rotes), 200);
});

// 搜索指定用户的公开笔记
notesRouter.get('/search/users/:username', optionalJWT, async (c: HonoContext) => {
  const viewer = c.get('user') as User | undefined;
  const username = c.req.param('username');
  const keyword = c.req.query('keyword');
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');
  const archived = c.req.query('archived');
  const tag = c.req.query('tag');

  if (!username) {
    throw new Error('Username is required');
  }

  // 验证搜索关键词
  if (keyword && typeof keyword === 'string') {
    SearchKeywordZod.parse({ keyword });
  } else {
    throw new Error('Keyword is required');
  }

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  if (tag) {
    let tags: string[] = [];
    if (Array.isArray(tag)) {
      tags = tag
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => (t as string).trim());
    } else if (typeof tag === 'string' && tag.trim().length > 0) {
      tags = [tag.trim()];
    }

    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数
  Object.entries(query).forEach(([key, value]) => {
    if (
      !['skip', 'limit', 'archived', 'keyword', 'tag', 'type'].includes(key) &&
      value !== undefined
    ) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  const userInfo = await getUserInfoByUsername(username);

  if (!userInfo.id) {
    throw new Error('Username not found');
  }

  const rotes = await searchUserPublicRotes(
    userInfo.id,
    keyword,
    parsedSkip,
    parsedLimit,
    filter,
    archived ? (archived === 'true' ? true : false) : undefined,
    viewer?.id
  );

  return c.json(createResponse(rotes), 200);
});

// 获取当前用户的笔记列表
notesRouter.get('/', authenticateJWT, async (c: HonoContext) => {
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');
  const archived = c.req.query('archived');
  const user = c.get('user') as User;

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  const tag = c.req.query('tag') || c.req.query('tag[]');
  if (tag) {
    let tags: string[] = [];
    if (Array.isArray(tag)) {
      tags = tag
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => (t as string).trim());
    } else if (typeof tag === 'string' && tag.trim().length > 0) {
      tags = [tag.trim()];
    }

    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数（排除已知的查询参数和数组格式的 tag）
  const excludedKeys = ['skip', 'limit', 'archived', 'tag', 'tag[]', 'type'];
  Object.entries(query).forEach(([key, value]) => {
    if (!excludedKeys.includes(key) && value !== undefined) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  const rote = await findMyRote(
    user.id,
    parsedSkip,
    parsedLimit,
    filter,
    archived ? (archived === 'true' ? true : false) : undefined
  );

  return c.json(createResponse(rote), 200);
});

// 获取用户公开笔记
notesRouter.get('/users/:username', optionalJWT, async (c: HonoContext) => {
  const viewer = c.get('user') as User | undefined;
  const username = c.req.param('username');
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');
  const archived = c.req.query('archived');

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  const tag = c.req.query('tag') || c.req.query('tag[]');
  if (tag) {
    let tags: string[] = [];
    if (Array.isArray(tag)) {
      tags = tag
        .filter((t) => typeof t === 'string' && t.trim().length > 0)
        .map((t) => (t as string).trim());
    } else if (typeof tag === 'string' && tag.trim().length > 0) {
      tags = [tag.trim()];
    }

    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数（排除已知的查询参数和数组格式的 tag）
  const excludedKeys = ['skip', 'limit', 'archived', 'tag', 'tag[]', 'type'];
  Object.entries(query).forEach(([key, value]) => {
    if (!excludedKeys.includes(key) && value !== undefined) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  if (!username) {
    throw new Error('Username not found');
  }

  const userInfo = await getUserInfoByUsername(username);

  if (!userInfo.id) {
    throw new Error('Username not found');
  }

  const rote = await findUserPublicRote(
    userInfo.id,
    parsedSkip,
    parsedLimit,
    filter,
    archived ? (archived === 'true' ? true : false) : undefined,
    viewer?.id
  );

  return c.json(createResponse(rote), 200);
});

// 获取所有公开笔记
notesRouter.get('/public', optionalJWT, async (c: HonoContext) => {
  const viewer = c.get('user') as User | undefined;
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');

  // 构建过滤器对象
  const filter: any = {};
  const query = c.req.query();

  // 处理标签过滤（支持 tag 和 tag[] 两种格式）
  const tag = c.req.query('tag') || c.req.query('tag[]');
  if (tag) {
    const tags = Array.isArray(tag) ? tag : [tag];
    if (tags.length > 0) {
      filter.tags = { hasEvery: tags };
    }
  }

  // 处理其他过滤参数（排除已知的查询参数和数组格式的 tag）
  const excludedKeys = ['skip', 'limit', 'tag', 'tag[]', 'type'];
  Object.entries(query).forEach(([key, value]) => {
    if (!excludedKeys.includes(key) && value !== undefined) {
      filter[key] = value;
    }
  });

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;

  const rote = await findPublicRote(parsedSkip, parsedLimit, filter, viewer?.id);

  return c.json(createResponse(rote), 200);
});

// 批量获取笔记
notesRouter.post('/batch', authenticateBatchRead, bodyTypeCheck, async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const body = await c.req.json();
  const { ids } = body as { ids: string[] };

  // 验证 ids 参数
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    throw new Error('ids must be a non-empty array');
  }

  // 去重并验证每个 id 的格式
  const uniqueIds = [...new Set(ids)];
  const invalidIds = uniqueIds.filter((id) => !isValidUUID(id));
  if (invalidIds.length > 0) {
    throw new Error(`Invalid UUID format: ${invalidIds.join(', ')}`);
  }

  // 限制批量获取的数量，防止滥用
  if (uniqueIds.length > 100) {
    throw new Error('Maximum 100 notes can be requested at once');
  }

  // 批量获取笔记
  const rotes = await findRotesByIds(uniqueIds, user?.id);

  // 权限过滤：只返回用户有权限访问的笔记
  const accessibleRotes = rotes.filter((rote) => {
    // 公开笔记，任何人都可以访问
    if (rote.state === 'public') {
      return true;
    }

    // 私有笔记，只有作者可以访问
    if (user && rote.authorid === user.id) {
      return true;
    }

    // 其他情况（私有笔记且不是作者），无权限访问
    return false;
  });

  // 按照请求的 ids 顺序排序返回结果
  const roteMap = new Map(accessibleRotes.map((rote) => [rote.id, rote]));
  const orderedRotes = uniqueIds.map((id) => roteMap.get(id)).filter((rote) => rote !== undefined);

  return c.json(createResponse(orderedRotes), 200);
});

// 获取笔记详情
notesRouter.get('/:id', optionalJWT, async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const id = c.req.param('id');

  // UUID 格式验证
  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const rote = await findRoteById(id, user?.id);
  if (!rote) {
    throw new Error('Note not found');
  }

  if (rote.state === 'public') {
    return c.json(createResponse(rote), 200);
  }

  if (rote.authorid === user?.id) {
    return c.json(createResponse(rote), 200);
  }

  throw new Error('Access denied: note is private');
});

// 更新笔记
notesRouter.put('/:id', authenticateJWT, bodyTypeCheck, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const id = c.req.param('id');
  const body = await c.req.json();

  // 验证 ID 格式
  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const input = NoteUpdateZod.parse(body);
  const existingNote = await findRoteById(id, user.id);
  const nextState = input.state ?? existingNote?.state ?? 'private';
  if (existingNote && existingNote.authorid === user.id && nextState === 'public') {
    const nextArticleId = Object.prototype.hasOwnProperty.call(input, 'articleId')
      ? (input.articleId ?? null)
      : Object.prototype.hasOwnProperty.call(input, 'articleIds')
        ? (input.articleIds?.[0] ?? null)
        : (existingNote.articleId ?? null);
    await assertPublicNoteContentAllowed({
      title: input.title ?? existingNote.title,
      content: input.content ?? existingNote.content,
      tags: input.tags ?? existingNote.tags,
      articleId: nextArticleId,
      attachmentIds: input.attachmentIds,
      noteId: id,
      skipExistingNoteAttachments: existingNote.state === 'public',
      previousContent: existingNote.content,
      user,
      ip: getClientIp(c),
    });
  }
  const data = await updateUserNote(user.id, id, input);

  return c.json(createResponse(data), 200);
});

// 删除笔记
notesRouter.delete('/:id', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const id = c.req.param('id');
  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const data = await deleteUserNote(user.id, id);

  return c.json(createResponse(data), 200);
});

export default notesRouter;
