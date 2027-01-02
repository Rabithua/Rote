ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "account_type" varchar(16) DEFAULT 'human' NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_account_type_idx" ON "users" USING btree ("account_type");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "users" ADD CONSTRAINT "users_valid_account_type" CHECK ("account_type" IN ('human', 'bot'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "bots" (
	"actor_user_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"visibility" varchar(20) DEFAULT 'unlisted' NOT NULL,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"official" boolean DEFAULT false NOT NULL,
	"semantic_index_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (6) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (6) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bots_valid_visibility" CHECK ("visibility" IN ('public', 'unlisted', 'owner_only')),
	CONSTRAINT "bots_valid_status" CHECK ("status" IN ('active', 'disabled')),
	CONSTRAINT "bots_no_self_ownership" CHECK ("actor_user_id" <> "owner_id")
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bots" ADD CONSTRAINT "bots_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bots" ADD CONSTRAINT "bots_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bots_owner_id_idx" ON "bots" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bots_visibility_status_idx" ON "bots" USING btree ("visibility","status");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_bot_subscriptions" (
	"subscriber_id" uuid NOT NULL,
	"bot_user_id" uuid NOT NULL,
	"last_read_at" timestamp (6) with time zone,
	"created_at" timestamp (6) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_bot_subscriptions_pk" PRIMARY KEY("subscriber_id","bot_user_id")
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_bot_subscriptions" ADD CONSTRAINT "user_bot_subscriptions_subscriber_id_users_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_bot_subscriptions" ADD CONSTRAINT "user_bot_subscriptions_bot_user_id_bots_actor_user_id_fk" FOREIGN KEY ("bot_user_id") REFERENCES "public"."bots"("actor_user_id") ON DELETE cascade ON UPDATE cascade;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_bot_subscriptions_subscriber_idx" ON "user_bot_subscriptions" USING btree ("subscriber_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_bot_subscriptions_bot_idx" ON "user_bot_subscriptions" USING btree ("bot_user_id");
