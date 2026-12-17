import {
  boolean,
  foreignKey,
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
  AgentConversationStatus,
  AgentMessageRole,
} from '@aiem/types';
import { organization, user } from './auth.js';
import { stores } from './stores.js';

export const agentConversations = pgTable(
  'agent_conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull(),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    title: text('title'),
    status: text('status')
      .$type<AgentConversationStatus>()
      .notNull()
      .default('active'),
    lastMessageAt: timestamp('last_message_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_conversations_id_org_store_uidx').on(
      table.id,
      table.organizationId,
      table.storeId,
    ),
    index('agent_conversations_org_store_updated_idx').on(
      table.organizationId,
      table.storeId,
      table.updatedAt,
    ),
    index('agent_conversations_org_creator_idx').on(
      table.organizationId,
      table.createdByUserId,
    ),
    foreignKey({
      columns: [table.storeId, table.organizationId],
      foreignColumns: [stores.id, stores.organizationId],
      name: 'agent_conversations_store_org_fk',
    }).onDelete('cascade'),
  ],
);

export const agentMessages = pgTable(
  'agent_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id').notNull(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull(),
    role: text('role').$type<AgentMessageRole>().notNull(),
    text: text('text'),
    contentJson: jsonb('content_json'),
    tokenUsageJson: jsonb('token_usage_json'),
    model: text('model'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('agent_messages_id_conv_org_store_uidx').on(
      table.id,
      table.conversationId,
      table.organizationId,
      table.storeId,
    ),
    index('agent_messages_conversation_created_idx').on(
      table.conversationId,
      table.createdAt,
    ),
    index('agent_messages_org_store_idx').on(
      table.organizationId,
      table.storeId,
    ),
    foreignKey({
      columns: [table.conversationId, table.organizationId, table.storeId],
      foreignColumns: [
        agentConversations.id,
        agentConversations.organizationId,
        agentConversations.storeId,
      ],
      name: 'agent_messages_conversation_org_store_fk',
    }).onDelete('cascade'),
  ],
);

export const agentToolRuns = pgTable(
  'agent_tool_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id').notNull(),
    messageId: uuid('message_id'),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').notNull(),
    toolName: text('tool_name').notNull(),
    argumentsJson: jsonb('arguments_json'),
    resultJson: jsonb('result_json'),
    ok: boolean('ok').notNull().default(false),
    errorCode: text('error_code'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('agent_tool_runs_conversation_created_idx').on(
      table.conversationId,
      table.createdAt,
    ),
    index('agent_tool_runs_org_store_created_idx').on(
      table.organizationId,
      table.storeId,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.conversationId, table.organizationId, table.storeId],
      foreignColumns: [
        agentConversations.id,
        agentConversations.organizationId,
        agentConversations.storeId,
      ],
      name: 'agent_tool_runs_conversation_org_store_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [
        table.messageId,
        table.conversationId,
        table.organizationId,
        table.storeId,
      ],
      foreignColumns: [
        agentMessages.id,
        agentMessages.conversationId,
        agentMessages.organizationId,
        agentMessages.storeId,
      ],
      name: 'agent_tool_runs_message_conv_org_store_fk',
    }).onDelete('no action'),
  ],
);
