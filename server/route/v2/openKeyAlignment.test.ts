import { describe, expect, it } from 'bun:test';
import { Hono } from 'hono';
import type { HonoVariables } from '../../types/hono';
import { errorHandler } from '../../utils/handlers';
import { NoteCreateZod, NoteUpdateZod } from '../../utils/zod';
import { extractQueryTags } from './note';
import openKeyArticlesRouter from './openKey/articles';
import { requireOpenKeyPerm } from './openKey/shared';

function createOpenKeyApp(permissions: string[]) {
  const app = new Hono<{ Variables: HonoVariables }>();
  app.onError(errorHandler);
  app.use('*', async (c, next) => {
    c.set('openKey', {
      id: '00000000-0000-4000-8000-000000000001',
      userid: '00000000-0000-4000-8000-000000000002',
      permissions,
    } as any);
    await next();
  });
  return app;
}

describe('cross-client API alignment guards', () => {
  it('returns HTTP 403 when an OpenKey lacks UPLOADATTACHMENT permission', async () => {
    const app = createOpenKeyApp(['SENDROTE']);
    app.post('/attachments/presign', requireOpenKeyPerm('UPLOADATTACHMENT'), (c) =>
      c.json({ ok: true })
    );

    const res = await app.request('/attachments/presign', { method: 'POST' });
    expect(res.status).toBe(403);
  });

  it('requires GETARTICLE on single-article and by-note OpenKey routes', async () => {
    const app = createOpenKeyApp(['SENDROTE']);
    app.route('/', openKeyArticlesRouter);

    const byId = await app.request('/articles/00000000-0000-4000-8000-000000000099');
    expect(byId.status).toBe(403);

    const byNote = await app.request('/articles/by-note/00000000-0000-4000-8000-000000000099');
    expect(byNote.status).toBe(403);
  });

  it('extracts multiple tag and tag[] query parameters without dropping subsequent values', async () => {
    const app = new Hono<{ Variables: HonoVariables }>();
    app.get('/tags', (c) => c.json({ tags: extractQueryTags(c) }));

    const res = await app.request('/tags?tag=swift&tag=ios&tag[]=work&tag=%20%20');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tags: ['swift', 'ios', 'work'] });
  });

  it('rejects non-enum note states in NoteCreateZod and NoteUpdateZod', () => {
    expect(NoteCreateZod.safeParse({ content: 'hello', state: 'public' }).success).toBe(true);
    expect(NoteCreateZod.safeParse({ content: 'hello', state: 'private' }).success).toBe(true);
    expect(NoteCreateZod.safeParse({ content: 'hello' }).success).toBe(true);
    expect(NoteCreateZod.safeParse({ content: 'hello', state: '0' }).success).toBe(false);
    expect(NoteCreateZod.safeParse({ content: 'hello', state: '' }).success).toBe(false);

    expect(NoteUpdateZod.safeParse({ state: 'public' }).success).toBe(true);
    expect(NoteUpdateZod.safeParse({ state: '0' }).success).toBe(false);
  });
});
