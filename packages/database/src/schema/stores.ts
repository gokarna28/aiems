import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  ConnectorCapabilities,
  StorePlatform,
  StoreStatus,
  SyncRunStatus,
} from '@aiem/types';
import { organization, user } from './auth.js';

export const stores = pgTable(
  'stores',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    platform: text('platform').$type<StorePlatform>().notNull(),
    domain: text('domain').notNull(),
    normalizedDomain: text('normalized_domain').notNull(),
    currency: text('currency').notNull().default('USD'),
    timezone: text('timezone').notNull().default('UTC'),
    status: text('status').$type<StoreStatus>().notNull().default('pending'),
    capabilities: jsonb('capabilities')
      .$type<ConnectorCapabilities>()
      .notNull(),
    lastSyncedAt: timestamp('last_synced_at'),
    integratedAt: timestamp('integrated_at'),
    lastErrorMessage: text('last_error_message'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('stores_org_idx').on(table.organizationId),
    uniqueIndex('stores_org_domain_uidx').on(table.organizationId, table.domain),
    uniqueIndex('stores_normalized_domain_uidx').on(table.normalizedDomain),
    uniqueIndex('stores_id_org_uidx').on(table.id, table.organizationId),
  ],
);

export const storePairingCodes = pgTable(
  'store_pairing_codes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    invalidatedAt: timestamp('invalidated_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('store_pairing_codes_code_hash_uidx').on(table.codeHash),
    index('store_pairing_codes_store_idx').on(table.storeId, table.expiresAt),
  ],
);

export const storeCredentials = pgTable(
  'store_credentials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    webhookSecretEncrypted: text('webhook_secret_encrypted').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    lastUsedAt: timestamp('last_used_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('store_credentials_org_store_idx').on(
      table.organizationId,
      table.storeId,
    ),
  ],
);

export const syncRuns = pgTable(
  'sync_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    syncType: text('sync_type').notNull(),
    status: text('status').$type<SyncRunStatus>().notNull(),
    itemsProcessed: integer('items_processed').notNull().default(0),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('sync_runs_org_store_idx').on(table.organizationId, table.storeId),
    index('sync_runs_store_started_idx').on(table.storeId, table.startedAt),
  ],
);
