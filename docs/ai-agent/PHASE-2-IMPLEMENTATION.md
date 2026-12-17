# Phase 2 — WooCommerce Commerce Data Foundation

Date: 2026-12-17

## Architecture decision

Primary path: platform-side WooCommerce REST API pull in the BullMQ sync worker, using encrypted WooCommerce consumer key/secret credentials.

- WooCommerce REST API is the source of truth. The worker fetches authoritative products, variations, inventory, customers, and orders by ID or page. It never trusts webhook payload bodies as data.
- WooCommerce native webhooks are signed refresh triggers only. The API verifies the `x-wc-webhook-signature` HMAC on the raw body, stores minimal trigger metadata (`provider`, `topic`, `resourceId`, optional product kind/parentId), and enqueues a webhook job. Raw payloads are not stored.
- Periodic incremental reconciliation runs in the worker every 15 minutes. Each store is enqueued with an incremental cursor job when it is due, and stalled runs older than 30 minutes are marked failed for recovery.
- The existing AIEM pairing/plugin push flow and legacy `x-aiem-*` webhook endpoint remain intact for compatibility.

Why: this fits the existing NestJS API, BullMQ workers, PostgreSQL/Drizzle schema, and encrypted credential helpers. It gives reliable source-of-truth ingestion, simple idempotent upserts, and recovery without requiring a WooCommerce plugin write path for sync.

## Implemented

### Database and migration

- Migration: `packages/database/drizzle/0011_phase2_woocommerce_sync.sql`.
- Added `customers` table and indexes, plus `orders.customer_id` FK (`ON DELETE SET NULL`).
- Added encrypted WooCommerce credential columns, key last four, encrypted webhook secret, and per-entity sync cursors to `store_connections`.
- Extended `sync_runs` with `details_json`, `error_code`, typed status, and a store/started index.
- Applied locally: dev database now has 12 migrations. A fresh temporary database applied all 12 migrations successfully (37 tables, 12 migrations, customers table and order customer FK present).

### API

- `POST /api/v1/commerce/stores/:storeId/woocommerce/connect`
  - Validates store ownership by organization.
  - Verifies read access to WooCommerce products, orders, and customers with consumer key/secret.
  - Encrypts credentials with AES-256-GCM via existing credential helpers.
  - Stores encrypted webhook secret and returns the raw webhook secret and webhook URL once.
  - Queues the initial full sync job and writes an audit log without secrets.
- `POST /api/v1/commerce/stores/:storeId/sync`
  - Body: `{ "syncType": "full" | "incremental" }` (default `incremental`).
  - Requires ownership, configured credentials, and no running sync run.
  - Enqueues a BullMQ sync job and writes an audit log.
- `GET /api/v1/commerce/stores/:storeId/sync-status`
  - Returns sanitized store status, connection status/cursors, latest and recent sync runs with counts/errors/duration, and recent webhook events without payloads.
  - Never selects or returns encrypted credentials.
- `POST /api/v1/ingest/webhooks/:storeId`
  - Native WooCommerce branch uses `x-wc-webhook-signature`, `x-wc-webhook-topic`, and `x-wc-webhook-delivery-id`.
  - Verifies base64 HMAC-SHA256 against the raw body with timing-safe comparison.
  - Deduplicates by delivery ID (or a body hash fallback) using the existing store/event unique key.
  - Queues the existing webhooks branch; legacy `x-aiem-signature`/`x-aiem-timestamp` path is unchanged.

### Worker and SDK

- Shared WooCommerce REST client in `packages/integration-sdk`:
  - Basic Auth header only; keys are not put in URLs.
  - Domain validation, HTTPS enforcement, redirect rejection, timeouts.
  - Safe fixed error messages and retries for rate limits, transient server errors, and network errors with `Retry-After`/exponential backoff.
  - Pagination and normalizers for products, variations, customers, orders, money to integer cents, statuses, and dates.
- Sync processor:
  - Full and incremental sync with 100-item pages and `modified_after` cursors.
  - Transactional normalized upserts for products, variants, inventory levels, customers, orders, and order items.
  - Order items link to local product/variant rows; orders link to customers when present.
  - Stale variants removed when a product's variants change.
  - No raw payload storage (`raw_payload` remains null).
  - Safe failed-run state in `sync_runs`, `stores`, and `store_connections`; logs only safe event metadata.
- Webhook processor:
  - Fetches authoritative order, product (parent for variation events), or customer by ID.
  - Handles `*.deleted` and `not_found` by deleting the local row where safe.
  - Tracks attempts and safe last error, and rethrows retryable failures so BullMQ retries.
- Background jobs:
  - BullMQ retries: 3 attempts with exponential backoff for sync and webhook jobs.
  - Webhook jobs use deterministic IDs per store/event; sync webhooks are idempotent through unique keys and upserts.
  - Reconciliation scheduler recovers stalled running syncs and enqueues due stores with bucket-scoped job IDs.
  - Analytics and notification queues remain Phase 1 stubs.

### Security and isolation

- Every store query is scoped by `organization_id` and `store_id`; malformed store IDs are rejected before database access.
- Credentials and webhook secrets are encrypted at rest and excluded from status responses.
- Webhook verification uses the raw body and timing-safe comparison; stored metadata strips customer/product data from payloads.
- Errors and logs avoid credentials, raw payloads, and sensitive store data.

## Verification

- `pnpm typecheck`: 21/21 tasks passed.
- `pnpm build`: 12/12 packages built.
- `pnpm test`: 21/21 tasks passed.
- API tests: 14 suites, 151 tests passed (including 18 new WooCommerce connect/sync/status/webhook tests; legacy ingest tests still pass).
- Worker tests: 2 suites, 8 tests passed, including real local PostgreSQL sync, incremental cursor, idempotency, safe failure, webhook, and reconciliation recovery tests.
- Integration SDK tests: 12 tests passed.
- Validation tests: 7 tests passed.
- Database schema test: 1 test passed.
- Fresh PostgreSQL migration test: all 12 migrations applied successfully.

## Remaining issues and follow-ups

- Native WooCommerce webhooks are not registered automatically through the WooCommerce API. The merchant must create the webhook in WooCommerce admin with the returned URL and secret. Automatic registration would need WooCommerce write permissions.
- Full sync does not prune local objects deleted in WooCommerce while webhooks were unavailable. Deletions are handled by webhook events; a future full-sync reconciliation can prune missing IDs.
- An order webhook that arrives before its customer webhook may have `customer_id` set to null until the customer is synced. Full or incremental sync repairs the link.
- Inventory is stored as a single `default` location quantity per variant from WooCommerce stock fields; multi-location inventory is not modeled in this phase.
- Manual sync trigger checks for a running sync run, but does not take a distributed lock before the worker starts. Worker ingestion remains idempotent if duplicate jobs run.
- Phase 3 analytics and AI features were intentionally not started.
