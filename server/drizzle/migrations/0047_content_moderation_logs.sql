CREATE TABLE IF NOT EXISTS "content_moderation_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid,
	"username" varchar(120),
	"ip" varchar(128),
	"scene" varchar(40) NOT NULL,
	"matchedWord" varchar(120) NOT NULL,
	"excerpt" varchar(240) DEFAULT '' NOT NULL,
	"action" varchar(40) DEFAULT 'blocked' NOT NULL,
	"createdAt" timestamp(6) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "content_moderation_logs" ADD CONSTRAINT "content_moderation_logs_user_id_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_moderation_logs_created_at_idx" ON "content_moderation_logs" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_moderation_logs_scene_idx" ON "content_moderation_logs" USING btree ("scene","createdAt");
