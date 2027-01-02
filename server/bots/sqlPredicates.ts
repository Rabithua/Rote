import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * Excludes all Bot shadow accounts (both managed `bots` rows and `users.account_type = 'bot'`).
 * Used for Global Explore Plaza, Random Walk, and site-wide public RSS.
 */
export function excludeBotAuthorsCondition(authorIdCol: SQLWrapper): SQL {
  return sql`(
    NOT EXISTS (
      SELECT 1 FROM "users" bot_u
      WHERE bot_u."id" = ${authorIdCol} AND bot_u."account_type" = 'bot'
    )
    AND NOT EXISTS (
      SELECT 1 FROM "bots" bot_row
      WHERE bot_row."actor_user_id" = ${authorIdCol}
    )
  )`;
}

/**
 * Enforces Bot visibility, owner/admin status, and zombie fail-closed rules on content queries:
 * - Human accounts (not in `bots`) are allowed.
 * - Zombie bot actors (`users.account_type = 'bot'` without a `bots` row) fail closed.
 * - Disabled or admin-suspended bots are visible only to their owner.
 * - Operational `owner_only` bots are visible only to their owner and the Bot actor itself.
 */
export function botProfileAccessCondition(authorIdCol: SQLWrapper, viewerId?: string): SQL {
  const humanCondition = sql`(
    EXISTS (
      SELECT 1 FROM "users" human_u
      WHERE human_u."id" = ${authorIdCol} AND human_u."account_type" = 'human'
    )
    AND NOT EXISTS (
      SELECT 1 FROM "bots" orphan_b
      WHERE orphan_b."actor_user_id" = ${authorIdCol}
    )
  )`;

  if (viewerId) {
    return sql`(
      ${humanCondition}
      OR EXISTS (
        SELECT 1 FROM "bots" b
        WHERE b."actor_user_id" = ${authorIdCol}
          AND (
            b."owner_id" = ${viewerId}
            OR (
              b."status" = 'active'
              AND b."admin_disabled" = false
              AND (b."visibility" <> 'owner_only' OR b."actor_user_id" = ${viewerId})
            )
          )
      )
    )`;
  }

  return sql`(
    ${humanCondition}
    OR EXISTS (
      SELECT 1 FROM "bots" b
      WHERE b."actor_user_id" = ${authorIdCol}
        AND b."status" = 'active'
        AND b."admin_disabled" = false
        AND b."visibility" <> 'owner_only'
    )
  )`;
}

/**
 * Allows only human accounts and operational `public` bots.
 * Used for site-wide public keyword search and XML sitemaps.
 */
export function publicSearchBotCondition(authorIdCol: SQLWrapper): SQL {
  return sql`(
    (
      EXISTS (
        SELECT 1 FROM "users" human_u
        WHERE human_u."id" = ${authorIdCol} AND human_u."account_type" = 'human'
      )
      AND NOT EXISTS (
        SELECT 1 FROM "bots" orphan_b
        WHERE orphan_b."actor_user_id" = ${authorIdCol}
      )
    )
    OR EXISTS (
      SELECT 1 FROM "bots" b
      WHERE b."actor_user_id" = ${authorIdCol}
        AND b."status" = 'active'
        AND b."admin_disabled" = false
        AND b."visibility" = 'public'
    )
  )`;
}
