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
} from '@aiem/types';
import { organization } from './auth.js';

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
    status: text('status').notNull(),
    itemsProcessed: integer('items_processed').notNull().default(0),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('sync_runs_org_store_idx').on(table.organizationId, table.storeId),
  ],
);
