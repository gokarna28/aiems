ALTER TABLE "ai_provider_configs" ADD COLUMN "last_test_error_code" text;--> statement-breakpoint
ALTER TABLE "ai_provider_configs" ADD COLUMN "last_test_duration_ms" integer;