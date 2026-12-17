CREATE TABLE "agent_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"store_id" uuid NOT NULL,
	"created_by_user_id" text,
	"title" text,
	"status" text DEFAULT 'active' NOT NULL,
	"last_message_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"organization_id" text NOT NULL,
	"store_id" uuid NOT NULL,
	"role" text NOT NULL,
	"text" text,
	"content_json" jsonb,
	"token_usage_json" jsonb,
	"model" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_tool_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"message_id" uuid,
	"organization_id" text NOT NULL,
	"store_id" uuid NOT NULL,
	"tool_name" text NOT NULL,
	"arguments_json" jsonb,
	"result_json" jsonb,
	"ok" boolean DEFAULT false NOT NULL,
	"error_code" text,
	"duration_ms" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "stores_id_org_uidx" ON "stores" USING btree ("id","organization_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_conversations_id_org_store_uidx" ON "agent_conversations" USING btree ("id","organization_id","store_id");
--> statement-breakpoint
CREATE INDEX "agent_conversations_org_store_updated_idx" ON "agent_conversations" USING btree ("organization_id","store_id","updated_at");
--> statement-breakpoint
CREATE INDEX "agent_conversations_org_creator_idx" ON "agent_conversations" USING btree ("organization_id","created_by_user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_messages_id_conv_org_store_uidx" ON "agent_messages" USING btree ("id","conversation_id","organization_id","store_id");
--> statement-breakpoint
CREATE INDEX "agent_messages_conversation_created_idx" ON "agent_messages" USING btree ("conversation_id","created_at");
--> statement-breakpoint
CREATE INDEX "agent_messages_org_store_idx" ON "agent_messages" USING btree ("organization_id","store_id");
--> statement-breakpoint
CREATE INDEX "agent_tool_runs_conversation_created_idx" ON "agent_tool_runs" USING btree ("conversation_id","created_at");
--> statement-breakpoint
CREATE INDEX "agent_tool_runs_org_store_created_idx" ON "agent_tool_runs" USING btree ("organization_id","store_id","created_at");
--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_store_org_fk" FOREIGN KEY ("store_id","organization_id") REFERENCES "public"."stores"("id","organization_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_conversation_org_store_fk" FOREIGN KEY ("conversation_id","organization_id","store_id") REFERENCES "public"."agent_conversations"("id","organization_id","store_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_tool_runs" ADD CONSTRAINT "agent_tool_runs_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_tool_runs" ADD CONSTRAINT "agent_tool_runs_conversation_org_store_fk" FOREIGN KEY ("conversation_id","organization_id","store_id") REFERENCES "public"."agent_conversations"("id","organization_id","store_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agent_tool_runs" ADD CONSTRAINT "agent_tool_runs_message_conv_org_store_fk" FOREIGN KEY ("message_id","conversation_id","organization_id","store_id") REFERENCES "public"."agent_messages"("id","conversation_id","organization_id","store_id") ON DELETE no action ON UPDATE no action;
