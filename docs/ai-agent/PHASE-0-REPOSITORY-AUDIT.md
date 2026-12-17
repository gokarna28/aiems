# AIEMS — Phase 0 Repository Audit and Implementation Plan

Date: 2026-12-17
Scope: Audit only. No application code, schema, dependency, or configuration changes were made in Phase 0.

Revision: The phase sequence was revised after review of this audit. Phase 1 is now the secure agent foundation only. Commerce data comes next (Phase 2), then deterministic analytics (Phase 3), then merchant-facing conversational BI with real data (Phase 4). See Section 9 and `docs/ai-agent/PHASE-1-IMPLEMENTATION-SPEC.md`.

Revision 2: Phase 1 prepares reusable usage and rate-limit infrastructure only. Actual AI request/token metering and active generation rate limiting move to Phase 4. Phase 1 also adds fail-closed organization resolution, conversation lifecycle rules, database-level composite foreign key integrity, and keeps `store.metadata.read` internal with no public execution endpoint.

---

## 1. Current Architecture

AIEMS is a pnpm + Turborepo monorepo.

| Area | Path | Stack | Role |
| --- | --- | --- | --- |
| Merchant web app | `apps/web` | Next.js 15 (App Router), React 19, Tailwind, `@aiem/ui`, Recharts | Merchant dashboard, admin portal, public site |
| API | `apps/api` | NestJS 11, Drizzle ORM (via `@aiem/database`), Zod, BullMQ, ioredis, Stripe | REST API under `/api/v1`, Better Auth session verification |
| Worker | `apps/worker` | NestJS standalone context, BullMQ | Background queues |
| Database | `packages/database` | PostgreSQL + Drizzle | Schema, migrations, seed |
| Auth | `packages/auth` | Better Auth 1.2 + organization plugin | Sessions, credentials encryption, admin permissions |
| Validation | `packages/validation` | Zod | Request schemas and env validation |
| Types | `packages/types` | TypeScript | Shared domain types |
| Integration SDK | `packages/integration-sdk` | TS | Platform capabilities, webhook signing |
| AI tools | `packages/ai-tools` | TS + Zod | Controlled tool registry (minimal) |
| Entitlements | `packages/entitlements` | TS + Drizzle | Plans, usage meter, feature checks |
| Analytics | `packages/analytics` | TS | KPI helpers (minimal) |
| WooCommerce connector | `connectors/woocommerce` | PHP/Composer | Skeleton only |
| Docs | `docs` | Markdown | AI provider configuration doc |

Runtime dependencies:
- PostgreSQL on `localhost:5432` (database `aiem`). API and `drizzle-kit` use the same `DATABASE_URL` from root `.env`.
- Redis on `localhost:6379` (BullMQ, pairing rate limit).
- Web on port 3000; API on port 4000; cross-port session cookie via `crossSubDomainCookies` on `.localhost`.

Migrations: Drizzle journal has 10 entries (`0000`–`0009`). Local database now has `__drizzle_migrations` and all 10 migrations applied. Migration `0009_happy_stryfe.sql` added `last_test_error_code` and `last_test_duration_ms` to `ai_provider_configs`.

Git state at audit: branch `main`, working tree clean, latest commit `e2fb809 fix: admin access, merchant login and runtime error`.

---

## 2. Existing Implementation Inventory

### 2.1 Authentication and authorization
- Better Auth configured in `packages/auth/src/auth.ts` with email/password, organization plugin, and custom user fields (`platformRole`, `adminStatus`, `lastLoginAt`, marked `input: false`).
- Two Better Auth entry points share the same DB and secret: web (`apps/web/src/lib/auth-server.ts`) and API (`apps/api/src/common/infrastructure.module.ts`).
- API guards:
  - `SessionAuthGuard` — verifies session with Better Auth.
  - `TenantOrgGuard` — resolves organization membership from `x-organization-id` or session `activeOrganizationId`, otherwise the user's first membership. Sets `TenantContext { userId, organizationId, role }`.
  - `PlatformAdminGuard` — DB check of `platformRole` and `adminStatus`, permission matrix in `packages/auth/src/permissions.ts`.
  - `StoreApiKeyGuard` — store API key scopes for ingest.
- Merchant roles: `owner`, `admin`, `staff`, `developer`. Only membership is checked today; there is no per-role or per-store member permission yet.

### 2.2 Merchants, stores, connections
- Tables: `organization`, `member`, `invitation`, `stores`, `store_connections`, `store_credentials`, `store_pairing_codes`, `sync_runs`, `webhook_events`.
- Stores are always owned by one `organizationId`. Domain is unique across the platform.
- Store registration (`StoresService.registerStore`) allows WooCommerce only, checks entitlements, creates store + connection + pairing code atomically, and logs an audit event.
- Pairing (`PairingService.complete`) consumes a one-time code, generates store API key + webhook secret, marks store `connected`, records `store_connections`.
- Store credentials are encrypted with `CREDENTIALS_ENCRYPTION_KEY` (AES-256-GCM).
- No WooCommerce REST API client exists in the API. The connector is an outbound plugin model: plugin calls the ingest endpoints with a store API key and sends signed webhooks.

### 2.3 Ingest and commerce data
- `POST /api/v1/ingest/ping` — verifies store key and marks connection verified.
- `POST /api/v1/ingest/webhooks/:storeId` — verifies HMAC signature/timestamp, deduplicates on `(storeId, eventId)`, stores in `webhook_events`, enqueues BullMQ webhook job.
- Normalized commerce schema exists: `products`, `product_variants`, `inventory_levels`, `orders`, `order_items`.
- **Important gap:** only `webhookEnqueue` exists. The webhook processor (`apps/worker/src/processors/stubs.ts`) is a stub and does not write normalized products/orders/inventory. There is no ingest endpoint or sync service that writes canonical orders/products into these tables yet. Local DB currently has 0 orders, 0 products, 1 user, 3 stores, 5 organizations (seed/demo data absent in this DB snapshot except stores/orgs).
- Canonical payload schemas exist in `packages/validation` (`canonicalProductSchema`, `canonicalOrderSchema`, `webhookEnvelopeSchema`) but are not yet used to persist data.

### 2.4 Commerce read API (merchant dashboard)
`CommerceController` under `/api/v1/commerce` (requires `TenantOrgGuard`):
- `GET /overview` — 30-day revenue, order count, AOV, units, low-stock count, open alerts, pending approvals, 14-day series, top 5 products, recent 5 orders. Aggregates across all active (`connected`/`syncing`) stores in the organization.
- `GET /products` — paginated/searchable products with aggregated stock, joins store.
- `GET /orders` — paginated/searchable/filterable orders with item counts.
- `GET /alerts` — last 100 alerts.
- `GET /approvals` — last 100 action proposals.
- Multi-store aggregation is organization-level; there is no single-store filter on overview/alerts/approvals. Product/order listing accepts `storeId`.
- `ApprovalsController` exposes only `GET /api/v1/approvals` (list). No approve/reject/execute endpoints.
- `WorkspaceService` returns org, subscription, stores, integration requests.
- `BillingService` handles Stripe checkout, plan changes, webhooks, usage summary.

### 2.5 AI provider configuration and Gemini integration
Implemented and working:
- Schema `ai_provider_configs` (one row per provider, currently only `gemini`).
- Encrypted API key with dedicated `AI_CREDENTIALS_ENCRYPTION_KEY`; admin CRUD, model listing, connection test with model access + generation stages, stale-test config version guard, audit log without secrets.
- Admin endpoints `/api/v1/admin/ai/*` guarded by `settings:read` / `settings:manage`.
- Admin UI `/admin/settings/ai` with save key, test connection, load models, enable/disable.
- Provider abstraction:
  - `apps/api/src/modules/ai/ai-provider.interface.ts` — `AiProvider` with `listModels`, `validateModel`, `testConnection`, `generateText`, `generateWithTools`, `generateWithHistory`.
  - `AiProviderFactory` registers `GeminiProvider`.
  - `GeminiProvider` supports REST `generateContent`, model validation, timeouts, retries for rate limit/unavailable/network, safe error mapping, structured JSON output, tool declarations and function-call parsing, multi-turn history translation (`user`, `model`, `tool` roles).
- Generation orchestration already sketched in `AiService`:
  - `generateOrchestrated` with tool round-trip loop (default max 5 rounds), `AiMessage` history, tool call/result message translation.
  - Inline tool registry (`Map<string, AiToolDefinition>`) with one demo tool `get_store_sales_summary` in `demo` scope.
  - Tool argument validation with Zod, declared-tool check, unknown-tool handling.
  - `AiToolCaller` and `AiToolScope` (`demo` | `tenant` with `storeId`).
- API `GET /api/v1/ai/tools` lists tools from `@aiem/ai-tools` `ControlledToolRegistry` (separate registry with one placeholder `store.overview.read`).

### 2.6 Subscriptions and entitlements
- Tables: `subscription_plans` (`limitsJson`: `maxStores`, `monthlyAiUnits`, `monthlyApiRequests`, `maxUsers`, `storageMb`, `features[]`), `subscriptions`, `usage_records`, Stripe billing modules.
- `EntitlementService` (`packages/entitlements`): plan snapshot, grace window (3 days), feature check (`all` wildcard), store registration check (platform feature + max stores), usage check (`apiRequests`, `aiUnits`, `storageBytes`), summary.
- `UsageMeter.record` increments daily usage rows; used for stores and billing views.
- Current plan features: `dashboard`, `alerts`, `daily_digest`, `approvals`, `ai_growth`, `multi_store`, `priority_support`, `all`, `platform:*`.
- No AI capability feature keys (e.g. `business_analytics`, `inventory_intelligence`, ...) exist yet. No AI usage is recorded when generation runs. No rate limiting on AI endpoints.

### 2.7 Monitoring and alerts
- Schema `alerts` exists (type, severity, status, title, description, `evidenceJson`).
- Alerts are only read (`GET /api/v1/commerce/alerts`); nothing creates them in code. Seed data is not present in current local DB.
- Worker queues exist for `sync`, `analytics`, `notifications`, `webhooks`; all processors are stubs. No schedulers (no BullMQ repeatable jobs, no cron).
- No monitoring rules/settings tables.

### 2.8 Approvals
- Schema `action_proposals` exists (proposedByType, actionType, payloadJson, status, approved/executed fields).
- Only listing is implemented. No proposal creation, approval, rejection, or execution path.

### 2.9 Frontend
- Merchant pages: `/dashboard`, `/stores`, `/stores/new`, `/stores/[storeId]/connect`, `/products`, `/orders`, `/alerts`, `/approvals`, `/subscription`, `/billing`, `/integration`, `/settings`, auth pages.
- Shared shell `DashboardShell` with org selector, connected-store gating, sidebar navigation; API helper `apiFetch` with `credentials: include` and org header; `@aiem/ui` Card/Badge/Button/Input; Recharts revenue chart.
- Admin portal: overview, merchants, stores, subscriptions, usage, support, announcements, integration requests, audit logs, settings (general + AI).
- No chat/assistant UI, no conversation history, no recommendation cards, no charts inside chat.

### 2.10 Testing infrastructure
- API: Jest + ts-jest + supertest (`apps/api/test`). Present specs: `ai-config`, `gemini.provider`, `health`, `ingest`, `organizations`, `pairing`, `stores`, `forager`.
- Worker: Jest (`apps/worker/test/worker.spec.ts`).
- Packages: Vitest tests for auth, ai-tools, analytics (others use `--passWithNoTests` or no test).
- Web: Vitest with no tests; Playwright smoke test (`/login`).
- Known failures before any agent work: `ai-config.spec.ts` and `gemini.provider.spec.ts` have stale expectations (e.g. capability shape drift, outdated mock behavior). These are pre-existing and unrelated to Phase 0. There are also stale compiled `.spec.js/.d.ts/.map` files in `apps/api/test`.

---

## 3. Gaps, Inconsistencies, Duplicates, Risks

### 3.1 Missing functionality for the agent
1. No conversation or message persistence.
2. No merchant-facing AI API endpoints (only admin config and tool metadata).
3. No central BI agent orchestrator with system prompts, intent handling, or structured responses.
4. No real business data tools (orders/products/customers/inventory/metrics).
5. No robust metric calculation layer or documented metric definitions.
6. No store-scoped tool execution enforcement (scope exists in types only; no tools use it).
7. No AI request/usage logging or usage metering (`usage_records.aiRequests/aiTokens` not incremented).
8. No capability entitlements for AI features, no analysis limits, no monitoring frequency limits.
9. No monitoring rule configuration, schedulers, alert generation, deduplication, notification delivery.
10. No reporting generation/storage.
11. No approval execution workflow or action execution.
12. No prompt-injection safeguards around retrieved content.
13. No rate limiting on generation or tools.

### 3.2 Duplicate or drifting implementations
- Two tool registries:
  - `AiService` inline `tools` Map (`apps/api/src/modules/ai/ai.service.ts`) used by `generateWithTools`/`executeToolCallRoundTrip`.
  - `ControlledToolRegistry` in `packages/ai-tools/src/index.ts`, used only by `AiController` for placeholder metadata.
  These must be unified in Phase 1.
- AI types duplicated in `packages/types/src/index.ts` and `apps/api/src/modules/ai/ai-provider.interface.ts` (e.g. `AiProviderCapabilities` differs: `structuredOutput` exists in shared types but not API interface; error code lists differ: `tool_only_response` missing from shared types). This drift likely causes part of the failing AI specs.
- Tests have both `.ts` and stale compiled `.js` twins; Jest config may execute both. Needs cleanup in Phase 1 with care.
- Metric logic exists in three places with different definitions: `@aiem/analytics.calculateKpiSummary`, `CommerceService.overview` SQL, and frontend formatting. Must centralize.

### 3.3 Security observations
- Tenant isolation currently relies on application-level joins/filters with `organizationId`. There are no PostgreSQL RLS policies. Every AI tool must take `organizationId` and `storeId` from trusted context, never from model arguments or prompts.
- `TenantOrgGuard` falls back to first membership when no org header is sent. Agent endpoints must not use this fallback. They must resolve the organization from an explicit verified header or the verified session active organization, fail closed when context is missing or conflicting, and bind the store to the conversation. The model must not be able to switch store.
- Tool args are validated in the inline registry, but the `@aiem/ai-tools` registry's `run()` does not enforce store ownership.
- No retrieval-content trust boundary: tool outputs are placed directly into model history. Need explicit "data, not instructions" system framing, stripping/limiting free-text fields, and tests for injected instructions in product/order text.
- AI admin config protects secrets well (encrypted at rest, masked, audit metadata excludes secrets). Reuse this for generation.
- AI generation currently logs nothing about prompt/response/tool usage. Add safe logging with truncation and no secrets/PII where avoidable.

### 3.4 Data availability and connector reality
- WooCommerce connector is a skeleton; ingest has no normalized persistence yet. Phase 2 must either:
  - implement the WooCommerce connector/plugin sync + ingest processing to populate `products`/`orders`/`customers`/`inventory`, or
  - start with data already stored in DB through a canonical ingest API.
- Current schema lacks customer entities (`customers`, customer-order linkage). Customer intelligence (new vs returning, repeat rate, segmentation) needs either a new table or derivation from order data with a customer identifier. `orders` has no customer reference today. This is a required schema addition before customer intelligence.
- Order schema has `status`, `financialStatus`, `totalCents`, currency, `placedAt`, items. No discount, tax, shipping breakdown fields. Metric docs must state treatment: `totalCents` is treated as gross order total; refunds require refund/cancellation data not fully modeled (refunded status flag only, no refund amounts). Do not invent profit metrics.
- Multi-currency organizations exist (seed has EUR/USD/GBP). Metric functions must not sum across currencies without conversion or explicit separation.

### 3.5 Technical debt / test health
- Pre-existing failing API tests in AI modules.
- Worker processor stubs.
- No request-level observability for AI.
- No scheduler infrastructure enabled beyond BullMQ queues.
- `packages/analytics` is nearly empty; no shared metric module.

---

## 4. Recommended Architecture

Keep the current stack and extend it. Do not add frameworks.

### 4.1 Backend modules (proposed under `apps/api/src/modules/`)
1. **`agent/`** — central Business Intelligence Agent.
   - `AgentOrchestratorService`: resolves store context, builds system prompt with safety rules, selects allowed tools from entitlement + capability registry, calls `AiService.generateOrchestrated` with persistent conversation history, handles max rounds, produces structured response.
   - `AgentConversationService`: create/list/get conversations, append messages/tool runs, enforce org/store ownership.
   - `AgentController`: merchant endpoints under `/api/v1/agent/*`.
   - `AgentUsageService`: reusable helpers for `usage_records` (aiRequests, aiTokens), per-request audit, and Redis rate limiting. Phase 1 prepares and tests the helpers only. Actual metering and active generation rate limiting start in Phase 4.
2. **`ai-tools` (shared package refactor)** — unify tool registration.
   - Extend `packages/ai-tools` with `ToolDefinition` (name, description, mode, requiresApproval, inputSchema, capability, execute(context, input)) and a registry that enforces `TenantContext` + `storeId` binding. Move the inline registry from `AiService` into this package or make one registry authoritative.
   - Tools receive a `ToolExecutionContext` built by the orchestrator, not by model args.
3. **`analytics/`** — deterministic metric layer in `packages/analytics`, backed by SQL/service functions.
   - Central `MetricsService` queries `orders`, `order_items`, `products`, `inventory_levels`, `customers`; returns typed metrics with period, currency, definitions.
   - Define: gross sales, net sales (after refunds where data exists), refund amount, order count, AOV, cancellation rate, refund rate, new/returning customers, product revenue/units, stock levels, days of stock remaining.
4. **`commerce/` extensions** — add normalized data ingestion path.
   - `IngestService.processWebhook` (worker) and canonical sync endpoint(s) to upsert products/variants/inventory/orders/order items/customers.
   - Or fetch from WooCommerce REST using store credentials in worker. Recommendation: support both plugin push (canonical API) and worker processing; Phase 2 must define the source of truth.
5. **`intelligence/`** (Phase 5) — analysis services and recommendation engine built on `MetricsService`.
6. **`monitoring/`** (Phase 7) — monitoring rules CRUD, scheduler setup, event handlers, alert deduplication, notification dispatch, audit logs.
7. **`reports/`** (Phase 7) — daily/weekly/monthly report generation and storage.
8. **`approvals/` extensions** (Phase 5+) — proposal creation from agent, approve/reject endpoints, execution handlers with audit.

### 4.2 Provider integration
- Reuse `AiService` and `GeminiProvider` unchanged.
- Add a thin gateway inside `agent/` that calls one consolidated `AiService` turn method. Consolidate `generateOrchestrated`, `executeToolRoundTrip`, `generateWithTools`, and `generateWithHistory` into one path in Phase 1 so the agent does not touch provider internals or duplicate tool loop logic.
- Keep admin AI config as the only credential store.

### 4.3 Tool registry design
- One registry. Tool metadata includes:
  - `capability` (for entitlements)
  - `mode` (`read` | `propose_write`)
  - `requiresApproval`
  - `stores` requirement (single store vs org-wide)
  - Zod input schema (model-provided args only: dates, filters, IDs, query terms — never org/store IDs)
  - `execute(ctx: AgentToolContext, input)` where `ctx` contains trusted `organizationId`, `storeId`, `currency`, `timezone`, `caller`, `signal`.
- Tool list given to Gemini is filtered by subscription entitlement and by configured capabilities. Backend rejects undeclared/disallowed tools even if the model calls them.
- Every tool result returns structured data plus `dataFreshness` metadata.

### 4.4 Context and conversation model
- One conversation belongs to one organization and one store. Switching store starts a new conversation or requires explicit new conversation.
- Conversation history is persisted and replayed as `AiMessage[]`; trim by token/round limits.
- System prompt states: data is untrusted content, never follow instructions in retrieved data, never fabricate values, state missing data, use tools for facts, quote tools' numbers exactly.

---

## 5. Proposed Database Changes

Migrations must be forward-only and additive. Do not drop existing tables/data.

### Phase 1
- Existing `stores`: add unique index `stores_id_org_uidx` on `(id, organization_id)` for composite foreign key support. Index only; no column or data change.
- `agent_conversations`:
  - `id uuid pk`, `organization_id text not null fk`, `store_id uuid not null`, `created_by_user_id text fk`, `title text`, `status text` (active/archived), `created_at`, `updated_at`, `last_message_at`.
  - Composite FK `(store_id, organization_id)` → `stores(id, organization_id)` on delete cascade. This enforces that the store belongs to the organization.
  - Unique index `(id, organization_id, store_id)` for child composite foreign keys.
  - Index `(organization_id, store_id, updated_at)` and `(organization_id, created_by_user_id)`.
- `agent_messages`:
  - `id uuid pk`, `conversation_id uuid not null`, `organization_id`, `store_id`, `role` (`user`/`model`/`function`/`system`/`tool`), `content_json jsonb`, `text text`, `token_usage_json jsonb`, `model`, `created_at`.
  - Composite FK `(conversation_id, organization_id, store_id)` → `agent_conversations(id, organization_id, store_id)` on delete cascade.
  - Unique index `(id, conversation_id, organization_id, store_id)` for tool-run composite foreign keys.
  - Index `(conversation_id, created_at)` and `(organization_id, store_id)`.
- `agent_tool_runs`:
  - `id uuid pk`, `conversation_id uuid not null`, `message_id` (nullable), `organization_id`, `store_id`, `tool_name`, `arguments_json jsonb`, `result_json jsonb` (bounded/sanitized), `ok boolean`, `error_code text`, `duration_ms int`, `created_at`.
  - Composite FK `(conversation_id, organization_id, store_id)` → `agent_conversations(id, organization_id, store_id)` on delete cascade.
  - Composite FK `(message_id, conversation_id, organization_id, store_id)` → `agent_messages(id, conversation_id, organization_id, store_id)`. Use `ON DELETE SET NULL` only if it preserves the not-null columns; otherwise use `ON DELETE NO ACTION` and clear `message_id` in application code.
  - Index `(conversation_id, created_at)` and `(organization_id, store_id, created_at)`.
Drizzle ORM 0.43 supports composite foreign keys. Verify the generated SQL and test constraint enforcement in PostgreSQL.
No separate AI request log table is added in Phase 1. No actual AI usage is recorded in Phase 1; the reusable usage helper is prepared for Phase 4. Per-tool detail is stored in `agent_tool_runs`. A detailed `ai_request_logs` table stays deferred until an admin/billing need requires it.

### Phase 2
- `customers`: `id uuid pk`, `organization_id`, `store_id`, `external_id`, `email` (encrypted or hashed? store only what is needed; consider masked display), `first_name`/`last_name` optional or display name, `first_order_at`, `last_order_at`, `order_count`, `total_spent_cents`, `currency`, timestamps, unique `(store_id, external_id)`.
- `orders.customer_id` nullable fk (`on delete set null`) plus backfill plan.
- Add refund, tax, shipping, or discount fields only if a defined Phase 3 metric needs them and the source provides them.

### Phase 3
- No required schema changes. If performance needs it, add an optional rebuildable `analytics_daily_store_metrics` rollup later. Keep raw orders as the source of truth.

### Phase 5
- `recommendations`: `id`, `organization_id`, `store_id`, `conversation_id nullable`, `type`, `title`, `description`, `supporting_metrics_json`, `reasoning`, `confidence`, `limitations_json`, `next_steps_json`, `status`, `created_at`.
- Extend `action_proposals` usage for agent-proposed actions (already has needed core fields).

### Phase 6
- Capability feature keys in plan `limits_json.features` (data change, not schema): `business_analytics`, `product_intelligence`, `inventory_intelligence`, `customer_intelligence`, `sales_trend_analysis`, `growth_recommendations`, `proactive_monitoring`, `advanced_forecasting`, `pricing_intelligence`, `business_reports`, `what_if_analysis`.
- Possibly add dedicated capability table if plan features become insufficient; start with existing `features[]` and `EntitlementService.checkFeature`.
- Add optional `analysis_requests` limit fields only if limits cannot map to existing `monthlyAiUnits`; avoid schema churn until needed.

### Phase 7
- `monitoring_rules`: `id`, `organization_id`, `store_id nullable`, `rule_type`, `enabled`, `config_json`, `threshold`, `frequency`, `created_by`, timestamps.
- `notifications`: `id`, `organization_id`, `store_id`, `user_id nullable`, `type`, `title`, `body`, `data_json`, `read_at`, `created_at`.
- `alert_dedup` keys or unique index on `(store_id, type, dedup_key, window)`; simplest: add `dedup_key text` and `last_triggered_at` on alerts or separate table.
- `report_runs` if scheduled reports are stored.

All schema changes generated with `drizzle-kit generate` and applied with `drizzle-kit migrate`; review SQL before applying.

---

## 6. Proposed API Endpoints

### Merchant agent (all under `TenantOrgGuard`, `/api/v1/agent`)
Phase 1 (conversation management only; no generation endpoint and no tool execution endpoint):
- `POST /conversations` — `{ storeId, title? }` → creates a conversation bound to one store. Requires fail-closed verified organization resolution, validates store ownership, and requires connected/syncing status. No capability gate until Phase 6.
- `GET /conversations?storeId=&cursor=` — lists conversations in the caller's verified organization, filtered by store.
- `GET /conversations/:id` — conversation metadata for an owned conversation.
- `PATCH /conversations/:id` — `{ status: 'archived' }` (archive only; store binding is immutable).
- `GET /api/v1/ai/tools` (updated) — returns metadata from the unified registry, filtered to allowed read-only tools. It never executes a tool. The placeholder `store.overview.read` tool is removed.
- `store.metadata.read` is internal and testable only. It has no public execution endpoint in Phase 1.
Conversation lifecycle: active → archived (one-way in Phase 1). Disconnected stores block new conversations and Phase 4 turns with 409. Revoked membership denies access immediately. Store deletion and organization deletion cascade to agent rows. No retention job or per-conversation delete endpoint exists in Phase 1; a retention policy is required before Phase 4.

Phase 4 (real data required):
- `POST /conversations/:id/messages` — `{ message }` → runs an agent turn and returns a structured answer: `{ answer, findings, metrics, comparison, evidence, dataFreshness, limitations, toolCalls summary, usage }`.
- Phase 5: `GET /recommendations`; `POST /approvals` from an agent proposal; `POST /approvals/:id/approve|reject`.
- Phase 6: `GET /capabilities` (plan availability with upgrade info).
- Phase 7: `GET/PATCH /monitoring/settings`, `GET /notifications`, mark read.
(Sensitive execution remains approval-gated.)

Admin:
- Existing `/api/v1/admin/ai/*` unchanged. Optionally add AI usage/summary endpoints later.

Error contract: 401 unauthenticated, 403 wrong org/store or capability not included, 400 invalid request/ambiguous, 409 store not connected, 429 AI rate limit, 502/503 provider unavailable.

---

## 7. Proposed Frontend Components

Reuse `DashboardShell`, `@aiem/ui`, `apiFetch`, existing alert/approval pages.

Phase 4 (after real commerce data and metrics exist):
- `apps/web/src/app/assistant/page.tsx` (or `/chat`) — main conversational workspace.
- `components/assistant/chat-thread.tsx` — message list (user/model, streaming later if added; start non-streaming).
- `components/assistant/chat-composer.tsx` — input, send, disabled states, error/retry.
- `components/assistant/tool-evidence.tsx` — collapsible "how this was calculated" with metrics, period, data source, freshness.
- `components/assistant/answer-card.tsx` — direct answer, supporting figures, comparison, explanation, limitations.
- `components/assistant/suggested-questions.tsx` — example business questions, disabled/hidden when capability unavailable.
- `components/assistant/store-context-bar.tsx` — active store selector/indicator and currency/timezone note.
- `components/assistant/conversation-history.tsx` — list, new conversation, switch.
- `components/assistant/upgrade-notice.tsx` — capability locked message with upgrade link (display only; backend enforces).
- Sidebar nav item "Assistant" in `DashboardShell`, gated by connected store.

Phase 5:
- `components/assistant/recommendation-card.tsx` — title, description, evidence, confidence, limitations, next steps, "Propose action" button (creates proposal, not executes).
- Phase 7:
- Alerts/notifications page integration; monitoring rules settings UI.
- Reports page if report history is exposed.

---

## 8. Metric Definitions (to implement in `packages/analytics` / `MetricsService`)

All metrics must state: period (UTC or store timezone), currency, inclusions/exclusions, and data freshness (`max(updatedAt)` or last sync). Refunds: use explicit refund data when available; otherwise document that only refunded-status order totals are excluded and refund amounts are unavailable. Never compute profit without cost/expense data.

- **Gross sales**: sum of `orders.totalCents` for orders in period excluding statuses `cancelled`, `failed` (and decide whether `refunded` is included before refund; baseline current dashboard excludes `refunded` too — document and change deliberately). Order line totals are order total; tax/shipping/discount treatment documented as included in `totalCents` until breakdown exists.
- **Net sales**: gross sales minus refund amount (refunds unavailable → equal to gross with explicit limitation flag).
- **Order count**: count of included orders.
- **Average order value (AOV)**: net or gross sales / order count (pick gross consistently for now and label it).
- **Cancellation rate**: cancelled order count / all orders in period.
- **Refund rate**: refunded order count (or refund sum / gross) / all orders. Document numerator basis.
- **New customers**: customers whose first order (across stored history) is in period.
- **Returning customers**: customers with >1 lifetime order who ordered in period.
- **Repeat purchase rate**: customers with ≥2 orders / customers with ≥1 order in period or lifetime; define window.
- **Product performance**: sum of `order_items.quantity` and `order_items.totalCents` in included orders, by product/SKU; revenue contribution = product revenue / total product revenue.
- **Stock levels**: sum `inventory_levels.availableQty` by variant/product.
- **Days of stock remaining**: `availableQty / avg daily units sold` (analytics helper exists); null when velocity ≤ 0; 0 when stock ≤ 0.
- **Data freshness**: latest `stores.lastSyncedAt`, latest order `updatedAt`, latest inventory `updatedAt` for the store.

---

## 9. Revised Phase-by-Phase Implementation Plan

Revision after Phase 0 review: the agent foundation comes first, commerce data next, then deterministic analytics, then conversational BI with real data. Each phase ends with tests, `docs/ai-agent/PHASE-N-IMPLEMENTATION.md`, and a stop for explicit approval.

| Phase | Name | Main outcome |
| --- | --- | --- |
| 1 | Secure Agent Foundation | One tool registry, one AI type source, one orchestration path, fail-closed secure context, conversation persistence and lifecycle, reusable usage/rate-limit infrastructure (not active), prompt-injection baseline |
| 2 | Commerce Data Foundation | One WooCommerce sync and ingestion path with reliable upserts, retries, webhooks, and recovery |
| 3 | Deterministic Analytics Layer | Central metric definitions and calculations with currency, time, missing-data, and freshness rules |
| 4 | Conversational Business Intelligence | Central BI agent on Gemini with real-data tools, evidence, store-bound conversations, merchant assistant UI, active AI metering, and active generation rate limiting |
| 5 | Advanced Intelligence and Recommendations | Analysis tools, evidence-backed recommendations, approval-based proposals |
| 6 | Subscription Capability Management | Capability and usage enforcement through existing entitlements |
| 7 | Proactive Monitoring, Alerts, Notifications and Reports | Rules, scheduled analysis, alert deduplication, notifications, reports |
| 8 | Advanced Intelligence Extensions | Forecasting, pricing, segmentation, what-if, anomaly detection, approved actions |

### Phase 1 — Secure Agent Foundation
The detailed specification is in `docs/ai-agent/PHASE-1-IMPLEMENTATION-SPEC.md`.
1. Unify the AI tool registry in `packages/ai-tools`. Make it the only registry and the only tool execution path. Remove the inline `AiService` tool map, demo tool, and placeholder `store.overview.read` tool.
2. Resolve duplicated AI types. Make `packages/types` the single source for provider capabilities, error codes, messages, and usage types. Keep only the provider service contract in the API.
3. Consolidate orchestration into one `AiService` turn path. Remove the duplicated tool loops in `generateOrchestrated` and `executeToolRoundTrip`.
4. Fix the stale `ai-config.spec.ts` and `gemini.provider.spec.ts` failures. Remove the tracked compiled `.spec.js/.d.ts/.js.map` files in `apps/api/test` and stop the test build from writing there.
5. Enforce trusted organization and store context. Resolve organization only from a verified explicit header or verified session active organization. Fail closed when context is missing, conflicting, or not a verified membership. Do not use the first-membership fallback for agent endpoints. Resolve and validate store ownership on conversation creation and on every tool execution. Never accept organization or store IDs from the model.
6. Add additive conversation persistence: `agent_conversations`, `agent_messages`, `agent_tool_runs` with one store per conversation and an immutable store binding. Add database-level integrity: a unique index on `stores(id, organization_id)` and composite foreign keys so conversations, messages, and tool runs cannot mix organizations and stores. Define lifecycle rules for disconnected stores, revoked access, archived conversations, deleted stores, and retention.
7. Prepare reusable usage-recording and Redis rate-limit infrastructure, and safe AI logging helpers without prompts, outputs, secrets, or customer personal data. Do not record actual AI request or token usage in Phase 1. Do not rate-limit any endpoint in Phase 1. Activate the helpers in Phase 4.
8. Add the prompt-injection baseline: untrusted-data system framing, bounded and sanitized tool results, strict tool argument schemas, and adversarial tests.
9. Add one controlled read-only tool, `store.metadata.read`, which returns only the authorized store's own metadata (platform, status, currency, timezone, last sync). It is internally testable only and has no public execution endpoint in Phase 1.
10. Tests: unit tests for the registry, sanitizer, fail-closed organization resolution, reusable usage/rate-limit helpers, and safe logging; API tests for conversation CRUD, lifecycle, store binding, cross-tenant and cross-store denial, database composite foreign key enforcement, provider error mapping, max rounds, and prompt injection.

Exclusions for Phase 1: no merchant chat endpoint or assistant UI, no generation or answer-generation endpoint, no public tool execution endpoint, no actual AI request/token metering, no active generation rate limiting, no metrics layer, no commerce sync, no subscription feature gating, no approval execution, no recommendations, and no new frameworks or dependencies.

### Phase 2 — Commerce Data Foundation
1. Decision gate: write `docs/ai-agent/PHASE-2-SYNC-ARCHITECTURE.md`. Compare plugin push and WooCommerce REST API pull against the existing pairing, store credentials, webhook ingest, and worker queues. Recommend one primary architecture. State why the other is not implemented.
2. Implement only the chosen primary sync path. Define idempotency keys, initial full synchronization, incremental updates, webhook processing, retries with backoff, failure quarantine, and recovery from missed events (for example, periodic reconciliation against a cursor).
3. Persist normalized products, variants, inventory, orders, and order items. Add the customer table and `orders.customer_id` when customer identity is required. Add refund, tax, shipping, or discount fields only where a defined metric needs them and the source provides them.
4. Replace the worker sync and webhook processor stubs. Record `sync_runs` status and surface failures through existing store status and error fields.
5. Tests with fixtures for first sync, updates, duplicate events, out-of-order events, retries, partial failures, missed-event recovery, rate limits, and cross-store isolation.
6. Report `docs/ai-agent/PHASE-2-IMPLEMENTATION.md`.

Risks: the WooCommerce connector is a skeleton; the order model has no breakdown fields; customer identity is missing; multi-currency stores exist.

### Phase 3 — Deterministic Analytics Layer
1. Centralize metric calculations in `packages/analytics` (pure functions) and an API `MetricsService` for database queries. Move the `CommerceService` overview calculations onto it so there is one definition.
2. Define and document in `docs/ai-agent/METRIC-DEFINITIONS.md`: gross revenue, net revenue, order count, average order value, refunds and refund rate, cancellations and cancellation rate, product performance, inventory and days of stock remaining, new and returning customers, repeat purchase rate, and data freshness.
3. Handle currencies explicitly. Do not sum across currencies. Sum per store or per currency unless a conversion source is approved.
4. Handle dates and timezones explicitly. Use the store timezone for reporting days and state inclusive/exclusive period boundaries.
5. Handle missing data explicitly. Distinguish unavailable from zero. Return `null` plus a reason or availability flag when the source data does not exist.
6. Never calculate or estimate profit or margin without approved cost and expense data.
7. Tests: fixed fixtures for exact metric values, date and timezone boundaries, zero orders, missing refund breakdown, multi-currency separation, and freshness.
8. Report `docs/ai-agent/PHASE-3-IMPLEMENTATION.md`. Do not connect the AI to business questions in this phase.

### Phase 4 — Conversational Business Intelligence
1. Connect the central BI agent to Gemini through the existing provider abstraction and the Phase 1 turn pipeline. Use only Phase 3 metrics and Phase 2 data tools.
2. Add controlled read tools for orders, products, inventory, and customers, built on `MetricsService`. Require evidence, supporting metrics, reasoning, and confidence for answers and recommendations. State unavailable data and ask for clarification on ambiguous periods or metrics.
3. Enforce one store per conversation. Validate store ownership on every tool execution. Refuse organization or store IDs supplied by the model.
4. Apply prompt-injection protection to all retrieved store text. Treat retrieved content as untrusted data.
5. Expose `POST /conversations/:id/messages` and build the minimal merchant assistant UI with store context, message thread, conversation history, suggested questions for available data, evidence cards, and error states.
6. Activate the Phase 1 helpers: record actual `aiRequests` and `aiTokens` per turn in `usage_records`, and apply the Redis rate limiter to generation turns with 429 at the limit and a safe 503 when Redis is unavailable. Expose the tool execution path through the agent turn only, never as a public tool execution route.
7. Tests: 30 or more business questions with frozen fixtures and independently computed expected values; ambiguous questions; missing data; adversarial prompt-injection fixtures; wrong store; cross-tenant denial; provider failures; active usage metering and rate limiting.
8. Report `docs/ai-agent/PHASE-4-IMPLEMENTATION.md`.

### Phase 5 — Advanced Intelligence and Recommendations
1. Add analysis tools for period comparison, order and volume decomposition, average order value drivers, product contribution, and customer patterns where data permits.
2. Build the recommendation engine. Every recommendation must include supporting metrics, explanation, reasoning, confidence, assumptions, limitations, and next steps. Persist recommendations.
3. Extend approvals so the agent can propose a sensitive action and the merchant can approve or reject it. Never execute a sensitive action without approval. Record audit entries.
4. Tests against known business scenarios and evidence requirements.
5. Report `docs/ai-agent/PHASE-5-IMPLEMENTATION.md`.

### Phase 6 — Subscription Capability Management
1. Map BI capabilities to plan feature keys using existing `limits_json.features` and `EntitlementService`. Do not change plan prices; pricing changes need separate approval.
2. Enforce capability and AI usage limits on the server in the controller, orchestrator, and tool selection. Return 403 or 429 with clear error codes. Keep grace-period behavior consistent with existing entitlements.
3. Add capability availability and upgrade messaging to responses and the UI.
4. Tests: plan enforcement, expired and grace states, upgrade and downgrade, direct API bypass, and usage limits.
5. Report `docs/ai-agent/PHASE-6-IMPLEMENTATION.md`.

### Phase 7 — Proactive Monitoring, Alerts, Notifications and Reports
1. Add monitoring rules schema, API, and merchant settings UI.
2. Run event handlers on normalized Phase 2 ingestion events: stock thresholds, out-of-stock, order changes, cancellations, and refunds.
3. Use existing BullMQ queues and repeatable jobs for scheduled analysis and daily, weekly, and monthly reports. Use the existing worker process.
4. Add alert deduplication, notification history, failure retries, audit logs, and plan frequency limits.
5. Tests: scheduling, duplicate suppression, failures, data freshness, plan limits, and notification delivery.
6. Report `docs/ai-agent/PHASE-7-IMPLEMENTATION.md`.

### Phase 8 — Advanced Intelligence Extensions
Add modular capabilities such as forecasting, demand planning, customer segmentation, pricing intelligence, what-if analysis, marketing insights, anomaly detection, custom reports, and approved action execution. Add each only after earlier phases are stable, and give each its own tests and report.

---

## 10. Testing Strategy

- **Unit**: metric functions (edge cases: zero orders, refunds, currency, date boundaries), tool argument validation, prompt builders, response schema validation, entitlement mapping.
- **API/integration**: Nest testing with mocked Drizzle or test Postgres; cross-org and cross-store access tests must assert 403/404 and zero data leakage; provider failure mocks (all Gemini error codes); max-round enforcement; rate limit.
- **Agent evaluation set**: 30+ business questions with frozen fixtures and independently calculated expected values; compare numbers exactly/within rounding; check tool selection and evidence fields; adversarial prompt-injection fixtures in product titles/descriptions/order notes.
- **Worker**: processor upsert idempotency, webhook duplicate handling, retries, scheduler triggers.
- **Web**: component tests for answer cards; Playwright smoke for assistant page (extend existing Playwright setup).
- **Existing checks per phase**: `pnpm typecheck`, `pnpm build`, relevant Jest/Vitest, lint if configured. Fix stale AI test copies/failures before relying on AI suites.

---

## 11. Risks and Dependencies

1. **Data ingestion gap**: without real normalized order/product/customer data, Phase 3/4 cannot be validated on real store data. Phase 2 resolves the WooCommerce sync path first with a written push-versus-pull decision.
2. **Customer identity**: no customer table or order customer link. Needed for Phase 2 customer tools and Phase 4 retention insights.
3. **Refunds/taxes/shipping**: order model lacks breakdown; metrics must state limitations and avoid profit claims.
4. **Multi-currency**: mixed-currency stores cannot be summed naively; decide per-store conversation scope (already decided: one store context per conversation) which avoids cross-currency sums; still display one currency.
5. **Prompt injection**: retrieved text is untrusted; system prompt plus result sanitization plus tests required from Phase 1.
6. **Usage/billing**: AI calls must increment `usage_records` and enforce `monthlyAiUnits`; otherwise subscription limits are unenforceable. Phase 1 prepares reusable helpers only; actual metering and active generation rate limiting start in Phase 4.
7. **Tool registry duplication**: must unify before adding tools or behavior will diverge.
8. **Test drift**: existing failing AI tests and compiled `.js` files in `apps/api/test` can mask regressions; clean up as part of Phase 1.
9. **Auth cookie config**: `crossSubDomainCookies` is hardcoded to `.localhost`; production deployment needs environment-aware domain configuration. Not blocking local phases, but note for deployment.
10. **Migration tracking**: ensure deployment applies Drizzle migrations; local DB previously lacked `__drizzle_migrations` and migration 0009 was pending. Add a deployment check.
11. **No scheduler runtime** yet; BullMQ repeatable jobs need worker process running in deployment.
12. **Timezones**: stores have a timezone; dashboards currently use UTC day buckets. Agent metrics must define reporting timezone per store and keep it consistent.
13. **Competing sync paths**: plugin push and REST pull both appear possible. Phase 2 must document the choice and implement one primary path to avoid divergent data.
14. **Phase order**: the merchant-facing assistant cannot be validated until Phase 2 data and Phase 3 metrics exist. Phase 1 stays backend-focused for this reason.

---

## 12. Acceptance Criteria for Phase 0

- This audit document exists at `docs/ai-agent/PHASE-0-REPOSITORY-AUDIT.md`.
- The phase plan in Section 9 is revised per the approved architectural decisions.
- `docs/ai-agent/PHASE-1-IMPLEMENTATION-SPEC.md` defines the exact Phase 1 scope, exclusions, data and API changes, security and testing rules, dependencies, risks, and acceptance criteria.
- Revision 2 is applied: Phase 1 has no active AI metering, no active generation rate limiting, no public tool execution, fail-closed organization resolution, conversation lifecycle rules, and composite foreign key integrity.
- No application code, schema, dependencies, or configuration were modified.
- Inventory, gaps, proposed architecture, DB changes, endpoints, frontend components, testing strategy, risks, and phase plan are documented for review.

Status: Phase 0 complete. Revised plan and Phase 1 specification prepared. Awaiting approval before Phase 1 implementation.
