/**
 * CLI script to losslessly migrate a legacy user account (e.g. `biaobiao`) into a managed Bot
 * owned by a human user account. Preserves all notes, attachments, reactions, and OpenKeys.
 *
 * Usage:
 *   bun run scripts/migrateBotAccount.ts --bot <bot_username> --owner <owner_username> [--visibility public|unlisted|owner_only] [--official]
 */
import { eq } from 'drizzle-orm';
import { users, type BotVisibility } from '../drizzle/schema';
import { migrateExistingAccountToBot } from '../bots/repository';
import db from '../utils/drizzle';

function parseArgs(argv: string[]) {
  const result: {
    botUsername?: string;
    ownerUsername?: string;
    visibility: BotVisibility;
    official: boolean;
  } = {
    visibility: 'public',
    official: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--bot') result.botUsername = argv[++i];
    else if (arg === '--owner') result.ownerUsername = argv[++i];
    else if (arg === '--visibility') {
      const value = argv[++i];
      if (value !== 'public' && value !== 'unlisted' && value !== 'owner_only') {
        throw new Error(`Invalid visibility: ${value}`);
      }
      result.visibility = value;
    } else if (arg === '--official') {
      result.official = true;
    }
  }

  if (!result.botUsername || !result.ownerUsername) {
    throw new Error(
      'Usage: bun run scripts/migrateBotAccount.ts --bot <bot_username> --owner <owner_username> [--visibility public|unlisted|owner_only] [--official]'
    );
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [[botUser], [ownerUser]] = await Promise.all([
    db.select().from(users).where(eq(users.username, args.botUsername!)).limit(1),
    db.select().from(users).where(eq(users.username, args.ownerUsername!)).limit(1),
  ]);

  if (!botUser) throw new Error(`Bot user not found: ${args.botUsername}`);
  if (!ownerUser) throw new Error(`Owner user not found: ${args.ownerUsername}`);

  const migrated = await migrateExistingAccountToBot({
    actorUserId: botUser.id,
    ownerId: ownerUser.id,
    visibility: args.visibility,
    official: args.official,
    autoSubscribeOwner: true,
  });

  console.log(
    `Migrated @${botUser.username} (${migrated.actorUserId}) -> managed Bot owned by @${ownerUser.username} [visibility=${migrated.visibility}, official=${migrated.official}]`
  );
  process.exit(0);
}

main().catch((error) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
