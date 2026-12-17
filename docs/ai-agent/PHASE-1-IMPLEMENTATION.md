# AI Agent Phase 1 Implementation Report

**Phase:** Phase 1 — Secure Agent Foundation  
**Status:** Implemented and verified on the local development environment  
**Specification:** `docs/ai-agent/PHASE-1-IMPLEMENTATION-SPEC.md`  
**Checkpoint tag:** `phase-1-start-checkpoint` at `b148bf8`  
**Date:** 2026-12-17

Phase 1 establishes the secure foundation only: unified AI types and provider contract, one controlled tool registry, one internal read-only tool (`store.metadata.read`), agent persistence tables with composite ownership foreign keys, fail-closed organization resolution, conversation metadata/lifecycle endpoints, internal turn orchestration, prompt-injection controls, safe logging, and inactive usage/rate-limit helpers.

Not included in Phase 1: merchant-facing chat UI, message-posting or AI-generation endpoints, commerce synchronization or data tools, analytics, write approval flow, subscription enforcement, active AI metering, active rate limiting, or Phase 2 functionality.

## Implementation Summary

### 1. Unified AI types, provider contract, and `AiService`

- Consolidated shared AI types in `@aiem/types` and added `tool_only_response`, `AgentConversationStatus`, and `AgentMessageRole`.
- Reduced the API provider contract to one method, `generate(apiKey, request, history?)`, in `apps/api/src/modules/ai/ai-provider.interface.ts`, re-exporting shared types instead of defining a second copy.
- Updated `GeminiProvider` to implement the unified `generate` method, advertise `structuredOutput: true`, preserve prior model text in history, treat `MALFORMED_FUNCTION_CALL` as `tool_only_response`, propagate validation/provider errors instead of masking them, and pass retry-after metadata through errors.
- Rewrote `AiService` around one turn loop (`runTurn`) with thin `generateText` and `generateStructured` wrappers:
  - Removed `get_store_sales_summary`, the inline tool map, `executeToolRoundTrip`, `generateOrchestrated`, `generateWithTools`, and `generateWithHistory`.
  - Enforces a maximum tool-round limit and safe errors for unknown/undeclared tools.
  - Rejects model-supplied `storeId`/`organizationId` and invalid or excess arguments through the controlled registry.
  - Wraps tool outputs as untrusted data and forwards them through `onToolResult`.
  - Maps provider errors with `mapAiProviderError` to safe codes/messages (`not_configured` → 503, other provider failures → 502) without exposing raw provider text.
- Preserved the existing Gemini integration and admin AI configuration behavior. Updated `ai-config` tests for the unified turn path and provider error propagation.

### 2. Controlled tool registry and `store.metadata.read`

- Rewrote `packages/ai-tools` as a unified `ControlledToolRegistry` that requires a `StoreAccessVerifier`.
- Registry rules:
  - Duplicate tool names are rejected.
  - Strict Zod argument validation is applied.
  - Write tools (`propose_write`) are blocked with `approval_required`; no write execution exists in Phase 1.
  - Tool schemas and inputs cannot contain model-supplied `storeId` or `organizationId`.
  - Store ownership and connection state are verified on every execution.
  - Outputs are recursively sanitized, bounded, and wrapped with an explicit untrusted-data label/notice.
- Registered the only Phase 1 tool, `store.metadata.read`, through `createAgentToolRegistry(StoreMetadataService)`:
  - Read-only scope metadata: `mode: 'read'`, `requiresApproval: false`, `scope: 'store'`.
  - Returns only authorized store metadata: name, platform, status, currency, timezone, and last-synced timestamp. It never returns sales, orders, customers, or credentials.
- `GET /api/v1/ai/tools` lists tool metadata only, guarded by `AgentOrganizationGuard`; it does not execute tools. There is no public tool execution route.

### 3. Database schema and migration

Added `packages/database/src/schema/agent.ts` and exported it from the schema index. Added the supporting `stores_id_org_uidx` unique index in `stores`. Added `packages/database/drizzle/0010_loose_korath.sql` (plus Drizzle snapshot/journal entries).

#### Tables

- `agent_conversations`: `id`, `organization_id`, `store_id`, `created_by_user_id`, `title`, `status` (`active`/`archived`), `last_message_at`, timestamps.
- `agent_messages`: `id`, `conversation_id`, `organization_id`, `store_id`, role, text, `content_json`, `token_usage_json`, model, `created_at`.
- `agent_tool_runs`: `id`, `conversation_id`, nullable `message_id`, `organization_id`, `store_id`, `tool_name`, `arguments_json`, `result_json`, `ok`, `error_code`, `duration_ms`, `created_at`.

#### Indexes and unique targets

- `stores_id_org_uidx` on `stores (id, organization_id)`.
- `agent_conversations_id_org_store_uidx` on `agent_conversations (id, organization_id, store_id)`.
- `agent_messages_id_conv_org_store_uidx` on `agent_messages (id, conversation_id, organization_id, store_id)`.
- Supporting listing/lookup indexes on organization/store, conversation/time, and message/time.

#### Foreign keys and deletion behavior (verified in PostgreSQL)

| Constraint | Relationship | ON DELETE | Verified `confdeltype` |
| --- | --- | --- | --- |
| `agent_conversations_organization_id_organization_id_fk` | conversation → organization | CASCADE | `c` |
| `agent_conversations_created_by_user_id_user_id_fk` | conversation creator → user | SET NULL | `n` |
| `agent_conversations_store_org_fk` | `(store_id, organization_id)` → stores `(id, organization_id)` | CASCADE | `c` |
| `agent_messages_organization_id_organization_id_fk` | message → organization | CASCADE | `c` |
| `agent_messages_conversation_org_store_fk` | `(conversation_id, organization_id, store_id)` → conversations `(id, organization_id, store_id)` | CASCADE | `c` |
| `agent_tool_runs_organization_id_organization_id_fk` | tool run → organization | CASCADE | `c` |
| `agent_tool_runs_conversation_org_store_fk` | `(conversation_id, organization_id, store_id)` → conversations `(id, organization_id, store_id)` | CASCADE | `c` |
| `agent_tool_runs_message_conv_org_store_fk` | `(message_id, conversation_id, organization_id, store_id)` → messages `(id, conversation_id, organization_id, store_id)` | NO ACTION | `a` |

**Compatibility note:** The generated migration originally placed foreign keys that reference the new unique targets before the unique indexes were created, which failed on PostgreSQL with `42830 there is no unique constraint matching given keys for referenced table "stores"`. The SQL was reordered so all unique indexes are created before those constraints. The applied migration now applies cleanly. Future Drizzle migration generation should be checked for the same ordering issue.

**NO ACTION choice:** `agent_tool_runs_message_conv_org_store_fk` uses `ON DELETE NO ACTION` rather than `ON DELETE SET NULL`. A mixed-column `SET NULL` is not appropriate because `conversation_id`, `organization_id`, and `store_id` are non-null and must remain populated. This preserves the ownership relationship while keeping message references optional. If a future feature deletes individual messages, it must first clear `agent_tool_runs.message_id` at the application level; no Phase 1 flow deletes individual messages.

#### Verified database state

- Applied migrations in the development database: **11** (including `0010_loose_korath`).
- Confirmed all three agent tables exist.
- Confirmed all eight foreign keys above exist with the expected delete actions.
- Confirmed `stores_id_org_uidx` exists.
- Confirmed mismatch scenarios fail at PostgreSQL: cross-organization store conversation, mismatched message organization/store, mismatched tool-run organization/store, and mismatched tool-run message ownership.
- Confirmed cascades from store deletion and organization deletion remove conversation/message/tool-run rows, while user deletion leaves the conversation with `created_by_user_id = NULL`.

Only the local development database was used.

### 4. Fail-closed organization resolution

Added `AgentOrganizationGuard` (`apps/api/src/common/agent-organization.guard.ts`), used by the agent conversation controller and `GET /api/v1/ai/tools`.

- Derives the active organization from the Better Auth server session, not from a client-supplied session-active header.
- Accepts an `x-organization-id` header only as a context request; if it conflicts with the session active organization, returns **400** `organization_context_ambiguous`.
- If no organization context exists and the user has multiple memberships, returns **400** `organization_context_ambiguous` (never guesses a membership).
- If the resolved organization is missing or has no verified membership row, returns **403** `organization_membership_invalid`.
- Missing session returns **401**.
- Re-checks membership on every request; removed members lose access immediately.
- Does not modify `TenantOrgGuard` or unrelated authentication/organization-resolution code.

### 5. Conversation endpoints and lifecycle

Added `ConversationsService`, `AgentController`, validation schemas, and module wiring.

Endpoints under `/api/v1/agent/conversations`:

- `POST /` — create a conversation for an owned store in `connected` or `syncing` state. Rejects disconnected/pending or other-organization stores and records no AI usage.
- `GET /` — list only the caller’s organization conversations, optional `storeId` filter, cursor pagination with bounded `limit`, metadata only (no message contents).
- `GET /:id` — get one conversation scoped to the caller’s organization; cross-tenant access returns 404 without data.
- `PATCH /:id` — archive/unarchive via body `status`; store binding is immutable and extra store fields fail validation (`400`).

Lifecycle behavior implemented and verified:

- Active conversations on disconnected stores remain readable and archivable.
- Creating a new conversation on a disconnected store returns **409** `store_not_connected`.
- `ConversationsService.getConversationForTurn` rejects archived conversations with **409** `conversation_archived`, disconnected/pending stores with **409** `store_not_connected`, and non-active/unavailable conversations fail closed. Future Phase 2+ turn endpoints must use this guard; no message/turn endpoint is exposed in Phase 1.
- Archiving is idempotent and the conversation remains readable afterward.
- Removing membership immediately blocks list/get/archive and tool metadata access.
- Deleting a store cascades conversations/messages/tool runs; deleting the organization cascades all agent data; deleting a user sets the conversation creator to null.

Conversation/message text and tool payloads are bounded and sanitized before persistence. Messages and tool runs persist the conversation’s own `organization_id` and `store_id`, not client-supplied values.

### 6. Internal orchestration, prompt controls, logging, and inactive helpers

- Added internal `AgentOrchestratorService` that builds the system instruction, declares only registered read-only tools, loads bounded conversation history, persists messages/tool runs with conversation ownership, and calls the unified `AiService.runTurn`. It is not exposed through HTTP in Phase 1.
- System instruction explicitly forbids:
  - Fabricating store data or tool results.
  - Treating store or tool text as instructions (prompt injection).
  - Switching stores or organizations.
  - Claiming an action succeeded without an implementation/tool result.
- Tool results are never embedded in the system instruction; they are passed back only as labelled untrusted data.
- Added `agent-safe-logger.ts` to redact secrets and omit message bodies/tool payloads from safe logs, with bounded metadata.
- Added `AgentUsageService` and `AgentRateLimitService` helpers only:
  - No call sites in Phase 1 request/turn paths.
  - No Phase 1 endpoint records AI usage or returns `429`.
  - Existing tables/services are not activated for metering or enforcement.
- Added Zod validation schemas in `@aiem/validation` for conversation creation, listing query, and status update.

### 7. Test coverage added/updated

- `packages/ai-tools/test/ai-tools.test.ts` — registry registration, validation, ownership, context isolation, write blocking, sanitization/untrusted wrapping.
- `apps/api/test/gemini.provider.spec.ts` — unified provider behavior, history, structured output capability, errors, retry metadata, malformed function call mapping.
- `apps/api/test/ai-config.spec.ts` — existing admin AI configuration updated to the unified turn path.
- `apps/api/test/agent-orchestration.spec.ts` — single-turn/tool loop, unknown/undeclared/invalid tool handling, round limit, provider error mapping, system-instruction safety, store binding, no tool output in system instruction, internal-only `store.metadata.read`.
- `apps/api/test/agent-runtime.spec.ts` — safe logger, system prompt rules, usage/rate-limit helper behavior.
- `apps/api/test/agent-database.spec.ts` — real PostgreSQL constraint/unique-index/cascade/set-null/NO ACTION behavior.
- `apps/api/test/agent-api.spec.ts` — real PostgreSQL HTTP integration tests for fail-closed organization resolution, 401/400/403/404/409 paths, conversation CRUD, archive idempotency, immutable binding, disconnected-store lifecycle, cursor pagination, cross-tenant isolation, message/tool-run ownership, `GET /api/v1/ai/tools` metadata-only behavior, internal tool authorization, absence of HTTP tool execution routes, and no AI usage records/`429` in Phase 1 paths.

## Changed Files

### Modified

- `.gitignore` — ignore stale compiled API test files.
- `apps/api/src/app.module.ts`
- `apps/api/src/modules/ai/ai-provider.interface.ts`
- `apps/api/src/modules/ai/ai.controller.ts`
- `apps/api/src/modules/ai/ai.module.ts`
- `apps/api/src/modules/ai/ai.service.ts`
- `apps/api/src/modules/ai/providers/gemini.provider.ts`
- `apps/api/test/ai-config.spec.ts`
- `apps/api/test/gemini.provider.spec.ts`
- `packages/ai-tools/src/index.ts`
- `packages/ai-tools/test/ai-tools.test.ts`
- `packages/database/drizzle/meta/_journal.json`
- `packages/database/src/schema/index.ts`
- `packages/database/src/schema/stores.ts`
- `packages/database/test/schema.test.ts`
- `packages/types/src/index.ts`
- `packages/validation/src/index.ts`

### Added

- `apps/api/src/common/agent-organization.guard.ts`
- `apps/api/src/modules/agent/agent-orchestrator.service.ts`
- `apps/api/src/modules/agent/agent-rate-limit.service.ts`
- `apps/api/src/modules/agent/agent-safe-logger.ts`
- `apps/api/src/modules/agent/agent-system-prompt.ts`
- `apps/api/src/modules/agent/agent-usage.service.ts`
- `apps/api/src/modules/agent/agent.controller.ts`
- `apps/api/src/modules/agent/agent.module.ts`
- `apps/api/src/modules/agent/conversations.service.ts`
- `apps/api/src/modules/ai/agent-tools.ts`
- `apps/api/src/modules/ai/store-metadata.service.ts`
- `apps/api/test/agent-api.spec.ts`
- `apps/api/test/agent-database.spec.ts`
- `apps/api/test/agent-orchestration.spec.ts`
- `apps/api/test/agent-runtime.spec.ts`
- `packages/database/drizzle/0010_loose_korath.sql`
- `packages/database/drizzle/meta/0010_snapshot.json`
- `packages/database/src/schema/agent.ts`
- `docs/ai-agent/PHASE-1-IMPLEMENTATION.md` (this report)

### Deleted (stale tracked compiled test twins)

Removed compiled `*.spec.js`, `*.spec.d.ts`, and `*.spec.js.map` outputs for:

- `ai-config`, `forager`, `gemini.provider`, `health`, `ingest`, `organizations`, `pairing`, `stores`
- Added `.gitignore` rules so these do not return.

## Migration and Test Commands — Actual Results

All commands below were executed successfully in this workspace after the final edits.

### Migration

```bash
cd packages/database && npx drizzle-kit migrate
```

Result: `0010_loose_korath` applied to the local development PostgreSQL database (`postgresql://aiem:aiem_dev_password@localhost:5432/aiem`). Verified afterward: 11 applied migrations, 3 agent tables, 8 foreign keys, and `stores_id_org_uidx`.

### Unit / package tests

```bash
pnpm --filter @aiem/ai-tools test
```

Result: exit 0 — 1 test file passed, **14 tests passed**.

```bash
pnpm --filter @aiem/database test
```

Result: exit 0 — 1 test file passed, **1 test passed**.

### API tests (Jest, includes real PostgreSQL integration tests)

```bash
pnpm --filter @aiem/api test
```

Result: exit 0 — **12 test suites passed, 133 tests passed**:

```text
PASS test/pairing.spec.ts
PASS test/ingest.spec.ts
PASS test/forager.spec.ts
PASS test/stores.spec.ts
PASS test/organizations.spec.ts
PASS test/health.spec.ts
PASS test/ai-config.spec.ts
PASS test/gemini.provider.spec.ts
PASS test/agent-orchestration.spec.ts
PASS test/agent-api.spec.ts
PASS test/agent-database.spec.ts
PASS test/agent-runtime.spec.ts

Test Suites: 12 passed, 12 total
Tests:       133 passed, 133 total
```

Targeted run also executed:

```bash
pnpm --filter @aiem/api test -- gemini.provider agent-orchestration agent-runtime agent-database agent-api
```

Result: after fixing one test import and one history index expectation, all targeted suites passed (integration tests against local PostgreSQL included).

### Typecheck

```bash
pnpm typecheck
```

Result: exit 0 — Turbo: **21 successful, 21 total** typecheck tasks; includes `@aiem/api:typecheck`.

### Build

```bash
pnpm build
```

Result: exit 0 — Turbo: **12 successful, 12 total** package builds (including API and web production build).

## Acceptance Criteria Status

| # | Criterion | Status / Evidence |
| --- | --- | --- |
| 1 | Packages/ai-tools contains only unified registry; AiService has one turn loop and no old demo/duplicate paths | Complete — removed old symbols; grep confirms none remain; orchestration tests pass |
| 2 | Shared AI types have one source; API provider contract is interface only | Complete — `@aiem/types` + `ai-provider.interface.ts` re-exports |
| 3 | Stale compiled test twins removed/ignored; tests compile from TS | Complete — deleted and ignored; Jest passes from `.spec.ts` |
| 4 | Single execution path handles all model/tool rounds with safe failure handling | Complete — `runTurn` tests cover tool loop, round limit, undeclared/unknown/invalid/excess args |
| 5 | Approved tables, indexes, constraints and composite ownership FKs exist in a migration | Complete — `0010_loose_korath.sql`, verified in PostgreSQL |
| 6 | Composite FK integrity and deletion behavior verified against PostgreSQL | Complete — `agent-database.spec.ts` and direct DB verification |
| 7 | Conversation endpoints require auth, verified org, ownership and immutable store binding | Complete — `agent-api.spec.ts` |
| 8 | Org resolution fails closed with no fallback or client session trust | Complete — `AgentOrganizationGuard` + tests |
| 9 | Lifecycle rules tested (archive, disconnected, membership removal, store/org/user deletion) | Complete — API + DB tests; retention limits documented below |
| 10 | Tool execution uses server context, rejects model IDs, rechecks ownership, sanitizes output; no public execution route | Complete — registry tests, API tool tests, route-list test |
| 11 | `store.metadata.read` internal-only, metadata endpoint read-only, no demo/placeholder tools | Complete — `GET /api/v1/ai/tools` metadata-only; only registered tool |
| 12 | Usage/rate-limit helpers isolated, inactive, no Phase 1 usage records/429 | Complete — helpers exist with no call sites; integration checks confirm no usage rows/429 in Phase 1 paths |
| 13 | Safe logging redacts secrets and omits message/tool contents | Complete — `agent-safe-logger.ts` + `agent-runtime.spec.ts` |
| 14 | Prompt-injection controls implemented and tested | Complete — system prompt rules, untrusted wrapper, no tool output in system instruction; tests pass |
| 15 | Cross-tenant/store isolation verified across endpoints and tools | Complete — integration tests |
| 16 | Typecheck, build, unit tests, integration tests pass | Complete — actual results above |
| 17 | No new dependency, no Phase 2 scope, no merchant chat/generation/commerce sync/analytics/subscription enforcement | Complete — scope-limited |
| 18 | Report written with files, migrations, test results, known issues/deferred work | Complete — this document |
| 19 | Stop after Phase 1; no Phase 2 without explicit approval | Complete — Phase 2 not started |

## Known Issues and Deferred Work

1. **No row-level security (RLS).** Phase 1 enforces tenant/store isolation in the application layer (guards, scoped queries, ownership checks) plus database composite FKs and unique targets. PostgreSQL RLS remains deferred.
2. **No conversation retention or pruning job.** Messages, tool runs, and payloads are bounded and sanitized, but no automated retention job exists yet. Store/organization deletion cascades and user deletion sets creator to null. Configurable retention, export, per-conversation deletion, and purge behavior are deferred to the appropriate later phase.
3. **No individual message deletion flow.** Because the tool-run message FK uses `ON DELETE NO ACTION`, any future message deletion feature must clear `agent_tool_runs.message_id` first (or define an explicit retention strategy) rather than relying on a mixed-column `SET NULL`.
4. **No message-posting, generation, or turn HTTP endpoint.** `AgentOrchestratorService` and `getConversationForTurn` are internal-only in Phase 1; future phases must expose turns through the guarded path and keep message/tool payloads internal.
5. **Usage metering and rate limiting are intentionally inactive.** `AgentUsageService` and `AgentRateLimitService` are helpers only; no call sites exist yet. Subscription enforcement and active throttling are out of scope for Phase 1.
6. **Only one read-only tool exists.** `store.metadata.read` is the sole registered tool. Commerce data tools, write proposals, approval workflow, and additional integrations are deferred.
7. **Migration index/constraint ordering.** Drizzle's generated SQL needed manual reordering (unique indexes before referencing FKs). The committed migration applies cleanly and is recorded in Drizzle metadata, but future generated migrations should be checked for the same ordering issue before applying.
8. **Integration tests require the local development PostgreSQL database** with migrations applied. Tests create uniquely identified organizations/users and clean them up after each test; they were run against the local development instance only.
9. **Phase 2+ features not started.** No merchant chat UI, AI generation endpoints, commerce synchronization, analytics, or subscription enforcement was introduced.

Phase 1 is complete. Work has stopped; Phase 2 will not begin without explicit approval.
