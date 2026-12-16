CREATE TABLE "store_pairing_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"store_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"created_by_user_id" text,
	"expires_at" timestamp NOT NULL,
	"consumed_at" timestamp,
	"invalidated_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "normalized_domain" text;--> statement-breakpoint
UPDATE "stores" SET "normalized_domain" = trim(trailing '.' from regexp_replace(regexp_replace(regexp_replace(lower(trim("domain")), '^https?://', ''), '^www\.', ''), '/.*$', ''));--> statement-breakpoint
UPDATE "stores" SET "normalized_domain" = lower(trim("domain")) WHERE "normalized_domain" IS NULL OR "normalized_domain" = '';--> statement-breakpoint
ALTER TABLE "stores" ALTER COLUMN "normalized_domain" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "store_pairing_codes" ADD CONSTRAINT "store_pairing_codes_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_pairing_codes" ADD CONSTRAINT "store_pairing_codes_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_pairing_codes" ADD CONSTRAINT "store_pairing_codes_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "store_pairing_codes_code_hash_uidx" ON "store_pairing_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "store_pairing_codes_store_idx" ON "store_pairing_codes" USING btree ("store_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stores_normalized_domain_uidx" ON "stores" USING btree ("normalized_domain");--> statement-breakpoint
UPDATE "subscription_plans"
SET "limits_json" = jsonb_set(
  "limits_json",
  '{features}',
  COALESCE("limits_json"->'features', '[]'::jsonb) || '["platform:woocommerce"]'::jsonb
)
WHERE "code" IN ('free', 'starter', 'professional', 'business')
  AND NOT (COALESCE("limits_json"->'features', '[]'::jsonb) ? 'platform:woocommerce')
  AND NOT (COALESCE("limits_json"->'features', '[]'::jsonb) ? 'all');
