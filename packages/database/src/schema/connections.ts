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
  StoreAuthMode,
  StoreConnectionStatus,
  StorePlatform,
  WebhookEventStatus,
} from '@aiem/types';
import { organization } from './auth.js';
import { stores } from './stores.js';

export const storeConnections = pgTable(
  'store_connections',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    platform: text('platform').$type<StorePlatform>().notNull(),
    authMode: text('auth_mode')
      .$type<StoreAuthMode>()
      .notNull()
      .default('manual_api_key'),
    status: text('status')
      .$type<StoreConnectionStatus>()
      .notNull()
      .default('pending'),
    externalStoreId: text('external_store_id'),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    woocommerceConsumerKeyEncrypted: text(
      'woocommerce_consumer_key_encrypted',
    ),
    woocommerceConsumerSecretEncrypted: text(
      'woocommerce_consumer_secret_encrypted',
    ),
    woocommerceKeyLastFour: text('woocommerce_key_last_four'),
    woocommerceWebhookSecretEncrypted: text(
      'woocommerce_webhook_secret_encrypted',
    ),
    woocommerceProductsSyncedAt: timestamp('woocommerce_products_synced_at'),
    woocommerceOrdersSyncedAt: timestamp('woocommerce_orders_synced_at'),
    woocommerceCustomersSyncedAt: timestamp('woocommerce_customers_synced_at'),
    connectedAt: timestamp('connected_at'),
    lastVerifiedAt: timestamp('last_verified_at'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('store_connections_store_uidx').on(table.storeId),
    index('store_connections_org_idx').on(table.organizationId),
  ],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    eventType: text('event_type').notNull(),
    schemaVersion: text('schema_version').notNull(),
    sourceObjectId: text('source_object_id').notNull(),
    occurredAt: timestamp('occurred_at').notNull(),
    receivedAt: timestamp('received_at').notNull().defaultNow(),
    status: text('status')
      .$type<WebhookEventStatus>()
      .notNull()
      .default('received'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    payloadJson: jsonb('payload_json')
      .$type<Record<string, unknown>>()
      .notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('webhook_events_store_event_uidx').on(
      table.storeId,
      table.eventId,
    ),
    index('webhook_events_org_store_status_idx').on(
      table.organizationId,
      table.storeId,
      table.status,
    ),
    index('webhook_events_received_idx').on(table.receivedAt),
  ],
);
