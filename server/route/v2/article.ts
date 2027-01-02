import { Hono } from 'hono';
import type { User } from '../../drizzle/schema';
import { authenticateJWT, optionalJWT } from '../../middleware/jwtAuth';
import { assertContentAllowed } from '../../moderation/service';
import type { HonoContext, HonoVariables } from '../../types/hono';
import {
  createArticle,
  deleteArticle,
  findArticleById,
  findRoteById,
  getNoteArticleCard,
  getNoteByArticleId,
  listMyArticles,
  setNoteArticleId,
  updateArticle,
} from '../../utils/dbMethods';
import { bodyTypeCheck, createResponse, getClientIp, isValidUUID } from '../../utils/main';
import { ArticleCreateZod, ArticleUpdateZod } from '../../utils/zod';

const articlesRouter = new Hono<{ Variables: HonoVariables }>();

function isNoteAccessible(rote: any, user?: User | null) {
  if (!rote) return false;
  if (rote.state === 'public') return true;
  if (user && rote.authorid === user.id) return true;
  return false;
}

// 创建文章
articlesRouter.post('/', authenticateJWT, bodyTypeCheck, async (c: HonoContext) => {
  const body = await c.req.json();
  ArticleCreateZod.parse(body);

  const user = c.get('user') as User;
  const { content } = body as { content: string };

  const article = await createArticle({ content, authorId: user.id });

  return c.json(createResponse(article), 201);
});

// 更新文章
articlesRouter.put('/:id', authenticateJWT, bodyTypeCheck, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const id = c.req.param('id');

  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const body = await c.req.json();
  const input = ArticleUpdateZod.parse(body);

  if (typeof input.content === 'string') {
    const linkedNote = await getNoteByArticleId(id, user.id);
    if (linkedNote && linkedNote.authorid === user.id && linkedNote.state === 'public') {
      await assertContentAllowed({
        scene: 'public_note',
        texts: [input.content],
        user,
        ip: getClientIp(c),
      });
    }
  }

  const updated = await updateArticle({ id, authorId: user.id, ...body });
  if (!updated) {
    throw new Error('Article not found or permission denied');
  }

  return c.json(createResponse(updated), 200);
});

// 删除文章
articlesRouter.delete('/:id', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const id = c.req.param('id');

  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const removed = await deleteArticle({ id, authorId: user.id });
  if (!removed) {
    throw new Error('Article not found or permission denied');
  }

  // 删除文章会级联将 rotes.articleId 设为 null（数据库外键 onDelete set null）
  return c.json(createResponse(removed), 200);
});

// 我的文章列表（用于选择引用）
articlesRouter.get('/', authenticateJWT, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const skip = c.req.query('skip');
  const limit = c.req.query('limit');
  const keyword = c.req.query('keyword');

  const parsedSkip = typeof skip === 'string' ? parseInt(skip) : undefined;
  const parsedLimit = typeof limit === 'string' ? parseInt(limit) : undefined;
  const parsedKeyword = typeof keyword === 'string' ? keyword : undefined;

  const items = await listMyArticles(user.id, {
    skip: parsedSkip,
    limit: parsedLimit,
    keyword: parsedKeyword,
  });

  return c.json(createResponse(items), 200);
});

// 获取某个笔记下的文章引用（简略，用于卡片展示）
articlesRouter.get('/by-note/:noteId', optionalJWT, async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const noteId = c.req.param('noteId');

  if (!noteId || !isValidUUID(noteId)) {
    throw new Error('Invalid or missing noteId');
  }

  const note = await findRoteById(noteId, user?.id);
  if (!note) {
    throw new Error('Note not found');
  }
  if (!isNoteAccessible(note, user)) {
    throw new Error('Access denied: note is private');
  }

  const article = await getNoteArticleCard(noteId, user?.id);
  return c.json(createResponse(article), 200);
});

// 获取文章全文（作者可直接访问，非作者自动查找公开笔记引用并返回笔记数据）
articlesRouter.get('/:id', optionalJWT, async (c: HonoContext) => {
  const user = c.get('user') as User | undefined;
  const id = c.req.param('id');

  if (!id || !isValidUUID(id)) {
    throw new Error('Invalid or missing ID');
  }

  const article = await findArticleById(id, user?.id);

  if (!article) {
    throw new Error('Article not found');
  }

  const note = await getNoteByArticleId(id, user?.id);

  // 作者可直接访问，返回文章和其关联的笔记（如有）
  if (user && article.authorId === user.id) {
    return c.json(createResponse({ ...article, note }), 200);
  }

  if (!note || note.state !== 'public') {
    throw new Error('Access denied: no public note references this article');
  }

  // 返回文章和公开笔记数据
  return c.json(createResponse({ ...article, note }), 200);
});

// 更新笔记与文章引用（仅作者，一对一绑定）
articlesRouter.post('/refs/:noteId', authenticateJWT, bodyTypeCheck, async (c: HonoContext) => {
  const user = c.get('user') as User;
  const noteId = c.req.param('noteId');
  const body = await c.req.json();
  const articleIds = (body?.articleIds ?? []) as string[];
  const articleId = (body?.articleId ?? null) as string | null;

  if (!noteId || !isValidUUID(noteId)) {
    throw new Error('Invalid or missing noteId');
  }

  // 优先使用 articleId，其次使用 articleIds 的第一个（一对一绑定）
  const articleIdToSet =
    articleId !== null && typeof articleId === 'string'
      ? articleId
      : Array.isArray(articleIds) && articleIds.length > 0
        ? articleIds[0]
        : null;

  if (articleIdToSet && isValidUUID(articleIdToSet)) {
    const [note, targetArticle] = await Promise.all([
      findRoteById(noteId, user.id),
      findArticleById(articleIdToSet, user.id),
    ]);
    if (
      note &&
      note.authorid === user.id &&
      note.state === 'public' &&
      targetArticle &&
      targetArticle.authorId === user.id
    ) {
      await assertContentAllowed({
        scene: 'public_note',
        texts: [targetArticle.content],
        user,
        ip: getClientIp(c),
      });
    }
  }

  await setNoteArticleId(noteId, articleIdToSet, user.id);

  const article = await getNoteArticleCard(noteId, user.id);
  return c.json(createResponse(article), 200);
});

export default articlesRouter;
