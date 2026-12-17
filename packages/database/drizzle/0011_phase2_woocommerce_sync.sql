CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"store_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"email" text,
	"first_name" text,
	"last_name" text,
	"currency" text DEFAULT 'USD' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "details_json" jsonb;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_consumer_key_encrypted" text;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_consumer_secret_encrypted" text;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_key_last_four" text;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_webhook_secret_encrypted" text;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_products_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_orders_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "store_connections" ADD COLUMN "woocommerce_customers_synced_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customers_org_store_idx" ON "customers" USING btree ("organization_id","store_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_store_ext_uidx" ON "customers" USING btree ("store_id","external_id");--> statement-breakpoint
CREATE INDEX "customers_store_email_idx" ON "customers" USING btree ("store_id","email");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sync_runs_store_started_idx" ON "sync_runs" USING btree ("store_id","started_at");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id");