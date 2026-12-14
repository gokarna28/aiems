import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type {
  AlertSeverity,
  AlertStatus,
  ApprovalStatus,
  AuditActorType,
} from '@aiem/types';
import { organization, user } from './auth.js';
import { stores } from './stores.js';

export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    severity: text('severity').$type<AlertSeverity>().notNull().default('info'),
    status: text('status').$type<AlertStatus>().notNull().default('open'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    evidenceJson: jsonb('evidence_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('alerts_org_store_status_idx').on(
      table.organizationId,
      table.storeId,
      table.status,
    ),
  ],
);

export const actionProposals = pgTable(
  'action_proposals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    proposedByType: text('proposed_by_type')
      .$type<AuditActorType>()
      .notNull()
      .default('ai'),
    proposedByUserId: text('proposed_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    actionType: text('action_type').notNull(),
    payloadJson: jsonb('payload_json')
      .$type<Record<string, unknown>>()
      .notNull(),
    status: text('status')
      .$type<ApprovalStatus>()
      .notNull()
      .default('pending'),
    approvedByUserId: text('approved_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at'),
    executedAt: timestamp('executed_at'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('action_proposals_org_store_status_idx').on(
      table.organizationId,
      table.storeId,
      table.status,
    ),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id').references(() => organization.id, {
      onDelete: 'set null',
    }),
    storeId: uuid('store_id').references(() => stores.id, {
      onDelete: 'set null',
    }),
    actorType: text('actor_type').$type<AuditActorType>().notNull(),
    actorRole: text('actor_role'),
    actorUserId: text('actor_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    ipAddress: text('ip_address'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_org_created_idx').on(
      table.organizationId,
      table.createdAt,
    ),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);
