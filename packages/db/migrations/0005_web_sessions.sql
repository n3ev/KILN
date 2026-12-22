CREATE TABLE IF NOT EXISTS "web_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "token_hash" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "web_sessions_token_hash_idx" ON "web_sessions" ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_sessions_user_idx" ON "web_sessions" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "auth_attempts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" text NOT NULL,
  "email_hash" text NOT NULL,
  "ip" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_attempts_email_idx" ON "auth_attempts" ("kind", "email_hash", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_attempts_ip_idx" ON "auth_attempts" ("kind", "ip", "created_at");
