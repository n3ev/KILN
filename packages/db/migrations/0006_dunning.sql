ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "payment_failed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "billing_paused_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "retention_notice_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "ventures" ADD COLUMN IF NOT EXISTS "billing_paused_from" "venture_status";
--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN IF NOT EXISTS "synced_at" timestamp with time zone;
