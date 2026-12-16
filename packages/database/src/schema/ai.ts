import {
  boolean,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { AiConnectionStatus, AiProviderId } from '@aiem/types';
import { user } from './auth.js';

/**
 * Platform-level AI provider configuration.
 * One row per provider (primary key), so no duplicate configuration records
 * can exist. Encrypted credentials live here, separate from platform_settings.
 */
export const aiProviderConfigs = pgTable('ai_provider_configs', {
  provider: text('provider').$type<AiProviderId>().primaryKey(),
  model: text('model').notNull(),
  enabled: boolean('enabled').notNull().default(false),
  apiKeyEncrypted: text('api_key_encrypted'),
  apiKeyUpdatedAt: timestamp('api_key_updated_at'),
  connectionStatus: text('connection_status')
    .$type<AiConnectionStatus>()
    .notNull()
    .default('untested'),
  connectionError: text('connection_error'),
  lastTestedAt: timestamp('last_tested_at'),
  lastConnectedAt: timestamp('last_connected_at'),
  updatedByUserId: text('updated_by_user_id').references(() => user.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
