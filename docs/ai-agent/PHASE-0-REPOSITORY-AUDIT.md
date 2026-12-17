# AIEMS — Phase 0 Repository Audit and Implementation Plan

Date: 2026-12-17
Scope: Audit only. No application code, schema, dependency, or configuration changes were made in Phase 0.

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
- `TenantOrgGuard` falls back to first membership when no org header is sent. For AI endpoints, the organization and store must be resolved explicitly and bound to the conversation; the model must not be able to switch store.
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
   - `AgentUsageService`: records `usage_records` (aiRequests, aiTokens), per-request audit, optional rate limiting using Redis.
2. **`ai-tools` (shared package refactor)** — unify tool registration.
   - Extend `packages/ai-tools` with `ToolDefinition` (name, description, mode, requiresApproval, inputSchema, capability, execute(context, input)) and a registry that enforces `TenantContext` + `storeId` binding. Move the inline registry from `AiService` into this package or make one registry authoritative.
   - Tools receive a `ToolExecutionContext` built by the orchestrator, not by model args.
3. **`analytics/`** — deterministic metric layer in `packages/analytics`, backed by SQL/service functions.
   - Central `MetricsService` queries `orders`, `order_items`, `products`, `inventory_levels`, `customers`; returns typed metrics with period, currency, definitions.
   - Define: gross sales, net sales (after refunds where data exists), refund amount, order count, AOV, cancellation rate, refund rate, new/returning customers, product revenue/units, stock levels, days of stock remaining.
4. **`commerce/` extensions** — add normalized data ingestion path.
   - `IngestService.processWebhook` (worker) and canonical sync endpoint(s) to upsert products/variants/inventory/orders/order items/customers.
   - Or fetch from WooCommerce REST using store credentials in worker. Recommendation: support both plugin push (canonical API) and worker processing; Phase 2 must define the source of truth.
5. **`intelligence/`** (Phase 4) — analysis services and recommendation engine built on `MetricsService`.
6. **`monitoring/`** (Phase 6) — monitoring rules CRUD, scheduler setup, event handlers, alert deduplication, notification dispatch, audit logs.
7. **`reports/`** (Phase 6) — daily/weekly/monthly report generation and storage.
8. **`approvals/` extensions** (Phase 4+) — proposal creation from agent, approve/reject endpoints, execution handlers with audit.

### 4.2 Provider integration
- Reuse `AiService` and `GeminiProvider` unchanged.
- Add a thin `AgentModelGateway` inside `agent/` that calls `AiService.generateWithHistory`/`executeToolRoundTrip` (or a single method) so the agent does not touch provider internals or duplicate tool loop logic. Pick one implementation: consolidate `generateOrchestrated`, `executeToolRoundTrip`, and `generateWithHistory` into one path to avoid divergence.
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
- `agent_conversations`:
  - `id uuid pk`, `organization_id text not null fk`, `store_id uuid not null fk`, `created_by_user_id text fk`, `title text`, `status text` (active/archived), `created_at`, `updated_at`, `last_message_at`.
  - Index `(organization_id, store_id, updated_at)`.
- `agent_messages`:
  - `id uuid pk`, `conversation_id uuid fk cascade`, `organization_id`, `store_id`, `role` (`user`/`model`/`function`/`system`), `content_json jsonb`, `text text`, `token_usage_json jsonb`, `model`, `created_at`.
  - Index `(conversation_id, created_at)`.
- `agent_tool_runs`:
  - `id uuid pk`, `conversation_id`, `message_id` (nullable), `organization_id`, `store_id`, `tool_name`, `arguments_json jsonb`, `result_json jsonb` (bounded/sanitized), `ok boolean`, `error_code text`, `duration_ms int`, `created_at`.
- `ai_request_logs` (or reuse `audit_logs` + usage): recommend lightweight table:
  - `id uuid pk`, `organization_id`, `store_id`, `conversation_id`, `provider`, `model`, `input_tokens`, `output_tokens`, `total_tokens`, `duration_ms`, `status`, `error_code`, `created_at`.
  - Only if querying/billing requires detail; otherwise record aggregate into `usage_records` plus audit event.

### Phase 2
- `customers`: `id uuid pk`, `organization_id`, `store_id`, `external_id`, `email` (encrypted or hashed? store only what is needed; consider masked display), `first_name`/`last_name` optional or display name, `first_order_at`, `last_order_at`, `order_count`, `total_spent_cents`, `currency`, timestamps, unique `(store_id, external_id)`.
- `orders.customer_id` nullable fk (`on delete set null`) plus backfill plan.
- Optional: `analytics_daily_store_metrics` rollup table for fast trends and historical comparisons (per store, per day: gross/net sales, refunds, order count, AOV, new/returning customers, units). Keep raw orders as source; rollups can be rebuilt.
- If refunds need amounts: add `refund_total_cents`, `discount_total_cents`, `tax_total_cents`, `shipping_total_cents` to `orders` (nullable/default 0) or a `order_refunds` table. Define metrics before adding.

### Phase 4
- `recommendations`: `id`, `organization_id`, `store_id`, `conversation_id nullable`, `type`, `title`, `description`, `supporting_metrics_json`, `reasoning`, `confidence`, `limitations_json`, `next_steps_json`, `status`, `created_at`.
- Extend `action_proposals` usage for agent-proposed actions (already has needed core fields).

### Phase 5
- Capability feature keys in plan `limits_json.features` (data change, not schema): `business_analytics`, `product_intelligence`, `inventory_intelligence`, `customer_intelligence`, `sales_trend_analysis`, `growth_recommendations`, `proactive_monitoring`, `advanced_forecasting`, `pricing_intelligence`, `business_reports`, `what_if_analysis`.
- Possibly add dedicated capability table if plan features become insufficient; start with existing `features[]` and `EntitlementService.checkFeature`.
- Add optional `analysis_requests` limit fields only if limits cannot map to existing `monthlyAiUnits`; avoid schema churn until needed.

### Phase 6
- `monitoring_rules`: `id`, `organization_id`, `store_id nullable`, `rule_type`, `enabled`, `config_json`, `threshold`, `frequency`, `created_by`, timestamps.
- `notifications`: `id`, `organization_id`, `store_id`, `user_id nullable`, `type`, `title`, `body`, `data_json`, `read_at`, `created_at`.
- `alert_dedup` keys or unique index on `(store_id, type, dedup_key, window)`; simplest: add `dedup_key text` and `last_triggered_at` on alerts or separate table.
- `report_runs` if scheduled reports are stored.

All schema changes generated with `drizzle-kit generate` and applied with `drizzle-kit migrate`; review SQL before applying.

---

## 6. Proposed API Endpoints

### Merchant agent (all under `TenantOrgGuard`, `/api/v1/agent`)
- `POST /conversations` — `{ storeId, title? }` → creates conversation bound to store (validates store belongs to org, connected/active, capability/entitlement).
- `GET /conversations?storeId=&cursor=` — list user's/org's conversations (scoped).
- `GET /conversations/:id` — conversation with messages and tool evidence.
- `DELETE /conversations/:id` (or archive).
- `POST /conversations/:id/messages` — `{ message }` → runs agent turn, returns structured answer: `{ answer, findings, metrics, comparison, evidence, dataFreshness, limitations, recommendations?, toolCalls summary, usage }`.
- `GET /capabilities` — returns capability availability for current plan (with upgrade info).
- Phase 4: `POST /analysis/investigate` or handled via conversation tool; `GET /recommendations`.
- Phase 6: `GET/PATCH /monitoring/settings`, `GET /notifications`, mark read.
- Approvals: `POST /approvals` (from agent proposal), `POST /approvals/:id/approve|reject`. (Sensitive execution remains approval-gated.)

Admin:
- Existing `/api/v1/admin/ai/*` unchanged. Optionally add AI usage/summary endpoints later.

Error contract: 401 unauthenticated, 403 wrong org/store or capability not included, 400 invalid request/ambiguous, 409 store not connected, 429 AI rate limit, 502/503 provider unavailable.

---

## 7. Proposed Frontend Components

Reuse `DashboardShell`, `@aiem/ui`, `apiFetch`, existing alert/approval pages.

Phase 1/3:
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

Phase 4:
- `components/assistant/recommendation-card.tsx` — title, description, evidence, confidence, limitations, next steps, "Propose action" button (creates proposal, not executes).
- Phase 6:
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

## 9. Phase-by-Phase Implementation Plan

### Phase 1 — Agent Foundation
1. Refactor/unify tool registry (pick `packages/ai-tools`; migrate `AiService` demo tool; keep one execution path).
2. Add conversation/message/tool-run schema + migration (additive).
3. Build `AgentModule`: conversation service, orchestrator, controller, store/org authorization, entitlement gate hook, structured response schema (Zod), error handling, usage recording, basic rate limit via Redis.
4. Add one controlled read-only tool (`store.overview.summary` or test tool) with store-binding; demo scope not used for merchants.
5. Merchant endpoints for create/list/get conversation and send message.
6. Frontend minimal assistant page with store context, thread, suggested question, evidence panel.
7. Tests: agent init, provider via existing config, conversation CRUD, store binding, cross-tenant denial, tool registry/args/invalid tool, provider error mapping, usage record. Fix/update stale AI specs needed for reliable checks.
8. Report `docs/ai-agent/PHASE-1-IMPLEMENTATION.md`.

Dependencies: existing `AiService`, Gemini provider, auth guards, DB.
Risks: duplicated orchestration methods; token usage not yet metered; tool loop max rounds; prompt-injection baseline needed here.

### Phase 2 — Ecommerce Data Intelligence Layer
1. Define and implement canonical ingest/sync path to populate products, variants, inventory, orders, order items (and customer data) for WooCommerce. Evaluate worker REST pull vs plugin canonical push; keep one source of truth.
2. Add customer schema + order linkage if needed; explicit forward migrations.
3. Build metric layer (`packages/analytics` + `MetricsService`) with documented definitions, currency handling, date ranges, refund/discount/tax/shipping treatment, freshness.
4. Build controlled read tools: orders, order statuses, totals, refunds/cancellations; products, product sales, stock, status; customers, history, purchase counts; inventory, low-stock, out-of-stock. Pagination and data volume caps.
5. Handle connector/API failures, rate limits, validation, freshness, no sensitive customer exposure.
6. Tests with fixtures/test data store; verify pagination, dates, metric accuracy, missing data, isolation, failures.
7. Report `docs/ai-agent/PHASE-2-IMPLEMENTATION.md`.

Risks: connector is a skeleton; current DB lacks real order/product data; refunds/breakdown fields absent; multi-currency aggregation.

### Phase 3 — Conversational Business Intelligence
1. Intent/period resolution rules; clarification for ambiguous periods/metrics.
2. System prompt with evidence rules, no fabrication, unavailable-data handling, prompt-injection isolation.
3. Connect orchestrator to Phase 2 tools and structured answer schema (answer, figures, comparison, explanation, source, freshness, limitations).
4. Follow-up context from persisted history; conversation context window management.
5. Frontend answer/evidence cards, suggested questions, follow-ups.
6. 30+ question test set with independently computed expected values; test wrong assumptions, missing data, ambiguous questions, unauthorized store, provider failures.
7. Report `docs/ai-agent/PHASE-3-IMPLEMENTATION.md`.

### Phase 4 — Advanced Intelligence and Recommendations
1. Analysis/investigation tools (period comparison, order/volume/AOV decomposition, product contribution, customer patterns where permitted).
2. Recommendation engine with mandatory evidence fields; persist recommendations.
3. Extend approvals to create proposals from agent; approval workflow endpoints (still no unapproved execution).
4. Tests against known business scenarios.
5. Report `docs/ai-agent/PHASE-4-IMPLEMENTATION.md`.

### Phase 5 — Subscription Capability Management
1. Map capabilities to plan features; data migration/seed for plans without inventing prices (plan pricing changes require approval).
2. Enforce capability gate in orchestrator/tool registry/controller; AI usage and analysis limits via existing entitlements + `usage_records`; monitoring frequency limits later.
3. Upgrade messaging in responses and UI; 403 for direct API bypass with clear code.
4. Tests: plan enforcement, expired/grace, upgrade/downgrade, direct API access.
5. Report `docs/ai-agent/PHASE-5-IMPLEMENTATION.md`.

### Phase 6 — Proactive Monitoring and Notifications
1. Monitoring rules schema/API/UI, merchant settings.
2. Event-driven handlers on normalized webhook processing (stock thresholds, out-of-stock, order changes, refunds).
3. Scheduled jobs via existing BullMQ workers (repeatable jobs) for daily/weekly/monthly analysis and reports; use existing queue infrastructure.
4. Deduplication, notification history, failure retries, audit logs, subscription frequency enforcement.
5. Tests: scheduling, duplicates, failures, freshness, plan limits, notifications.
6. Report `docs/ai-agent/PHASE-6-IMPLEMENTATION.md`.

### Phase 7 — Advanced Intelligence
Modular extensions (forecasting, demand, segmentation, pricing, what-if, marketing, anomaly detection, custom reports, approved action execution), each with its own report and tests, only after prior phases are stable.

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

1. **Data ingestion gap**: without real normalized order/product/customer data, Phase 2/3 cannot be validated on real store data. Must resolve WooCommerce sync path early in Phase 2.
2. **Customer identity**: no customer table or order customer link. Needed for Phase 2 customer tools and Phase 4 retention insights.
3. **Refunds/taxes/shipping**: order model lacks breakdown; metrics must state limitations and avoid profit claims.
4. **Multi-currency**: mixed-currency stores cannot be summed naively; decide per-store conversation scope (already decided: one store context per conversation) which avoids cross-currency sums; still display one currency.
5. **Prompt injection**: retrieved text is untrusted; system prompt plus result sanitization plus tests required from Phase 1.
6. **Usage/billing**: AI calls must increment `usage_records` and enforce `monthlyAiUnits`; otherwise subscription limits are unenforceable.
7. **Tool registry duplication**: must unify before adding tools or behavior will diverge.
8. **Test drift**: existing failing AI tests and compiled `.js` files in `apps/api/test` can mask regressions; clean up as part of Phase 1.
9. **Auth cookie config**: `crossSubDomainCookies` is hardcoded to `.localhost`; production deployment needs environment-aware domain configuration. Not blocking local phases, but note for deployment.
10. **Migration tracking**: ensure deployment applies Drizzle migrations; local DB previously lacked `__drizzle_migrations` and migration 0009 was pending. Add a deployment check.
11. **No scheduler runtime** yet; BullMQ repeatable jobs need worker process running in deployment.
12. **Timezones**: stores have a timezone; dashboards currently use UTC day buckets. Agent metrics must define reporting timezone per store and keep it consistent.

---

## 12. Acceptance Criteria for Phase 0

- This audit document exists at `docs/ai-agent/PHASE-0-REPOSITORY-AUDIT.md`.
- No application code, schema, dependencies, or configuration were modified.
- Inventory, gaps, proposed architecture, DB changes, endpoints, frontend components, testing strategy, risks, and phase plan are documented for review.

Status: Phase 0 complete. Awaiting approval before Phase 1.
