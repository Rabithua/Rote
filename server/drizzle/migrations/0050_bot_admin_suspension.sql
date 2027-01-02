ALTER TABLE "bots" ADD COLUMN IF NOT EXISTS "admin_disabled" boolean DEFAULT false NOT NULL;
