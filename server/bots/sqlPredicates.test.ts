import { beforeAll, describe, expect, test } from 'bun:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { articles, rotes, users } from '../drizzle/schema';
import {
  botProfileAccessCondition,
  excludeBotAuthorsCondition,
  publicSearchBotCondition,
} from './sqlPredicates';

let subjectIsVisibleToViewer: typeof import('../utils/dbMethods/userBlock').subjectIsVisibleToViewer;

beforeAll(async () => {
  process.env.POSTGRESQL_URL ||= 'postgres://test:test@127.0.0.1:5432/test';
  ({ subjectIsVisibleToViewer } = await import('../utils/dbMethods/userBlock'));
});

const dialect = new PgDialect();

describe('bot SQL access and block predicates', () => {
  test('botProfileAccessCondition allows owner and operational self-actor while failing closed on zombie and suspended bots', () => {
    const viewerId = '22222222-2222-4222-8222-222222222222';
    const withViewer = dialect.sqlToQuery(botProfileAccessCondition(rotes.authorid, viewerId));

    expect(withViewer.sql).toContain('"account_type" = \'human\'');
    expect(withViewer.sql).toContain('b."owner_id" = $');
    expect(withViewer.sql).toContain('b."admin_disabled" = false');
    expect(withViewer.sql).toContain('b."actor_user_id" = $');
    expect(withViewer.params).toEqual([viewerId, viewerId]);

    const anonymous = dialect.sqlToQuery(botProfileAccessCondition(articles.authorId));
    expect(anonymous.sql).toContain('"account_type" = \'human\'');
    expect(anonymous.sql).toContain('b."admin_disabled" = false');
    expect(anonymous.sql).toContain('b."visibility" <> \'owner_only\'');
    expect(anonymous.sql).not.toContain('b."owner_id" =');
    expect(anonymous.params).toEqual([]);
  });

  test('publicSearchBotCondition restricts public discovery/search to human authors and active non-suspended public bots', () => {
    const compiled = dialect.sqlToQuery(publicSearchBotCondition(rotes.authorid));
    expect(compiled.sql).toContain('"account_type" = \'human\'');
    expect(compiled.sql).toContain('b."status" = \'active\'');
    expect(compiled.sql).toContain('b."admin_disabled" = false');
    expect(compiled.sql).toContain('b."visibility" = \'public\'');
  });

  test('excludeBotAuthorsCondition excludes both bot account_type and bots table rows', () => {
    const compiled = dialect.sqlToQuery(excludeBotAuthorsCondition(rotes.authorid));
    expect(compiled.sql).toContain('bot_u."account_type" = \'bot\'');
    expect(compiled.sql).toContain('FROM "bots" bot_row');
  });

  test('subjectIsVisibleToViewer resolves viewer principals via uncorrelated InitPlan and extends blocks across bot owners', () => {
    expect(subjectIsVisibleToViewer(users.id)).toBeUndefined();

    const viewerId = '11111111-1111-4111-8111-111111111111';
    const predicate = subjectIsVisibleToViewer(users.id, viewerId);
    expect(predicate).toBeDefined();
    const compiled = dialect.sqlToQuery(predicate!);
    const normalizedSql = compiled.sql.replace(/\s+/g, ' ');

    expect(normalizedSql).toContain('FROM "user_blocks" AS viewer_blocks');
    expect(normalizedSql).toContain(
      'viewer_blocks."blockerId" IN ( SELECT $1::uuid UNION SELECT vb."owner_id" FROM "bots" vb WHERE vb."actor_user_id" = $2 )'
    );
    expect(normalizedSql).toContain(
      'viewer_blocks."blockedId" IN ( SELECT $3::uuid UNION SELECT vb."owner_id" FROM "bots" vb WHERE vb."actor_user_id" = $4 )'
    );
    expect(normalizedSql).not.toContain('vb."owner_id" = viewer_blocks."blockerId"');
    expect(normalizedSql).not.toContain('vb."owner_id" = viewer_blocks."blockedId"');
    expect(normalizedSql).toContain('sb."owner_id" = viewer_blocks."blockedId"');
    expect(normalizedSql).toContain('sb."owner_id" = viewer_blocks."blockerId"');
    expect(compiled.params).toEqual([viewerId, viewerId, viewerId, viewerId]);
  });
});
