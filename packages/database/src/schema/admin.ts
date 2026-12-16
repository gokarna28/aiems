import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AnnouncementCategory,
  AnnouncementTargetScope,
  IntegrationRequestStatus,
  PlanLimits,
  StorePlatform,
  SubscriptionPlanCode,
  SubscriptionStatus,
  TicketPriority,
  TicketStatus,
} from '@aiem/types';
import { organization, user } from './auth.js';
import { stores } from './stores.js';

export const subscriptionPlans = pgTable('subscription_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').$type<SubscriptionPlanCode>().notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  monthlyPriceCents: integer('monthly_price_cents').notNull().default(0),
  stripePriceId: text('stripe_price_id'),
  limitsJson: jsonb('limits_json').$type<PlanLimits>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => subscriptionPlans.id, { onDelete: 'restrict' }),
    status: text('status')
      .$type<SubscriptionStatus>()
      .notNull()
      .default('trial'),
    trialEndsAt: timestamp('trial_ends_at'),
    currentPeriodStart: timestamp('current_period_start').notNull().defaultNow(),
    currentPeriodEnd: timestamp('current_period_end').notNull(),
    stripeCustomerId: text('stripe_customer_id'),
    stripeSubscriptionId: text('stripe_subscription_id'),
    pendingPlanId: uuid('pending_plan_id').references(() => subscriptionPlans.id, {
      onDelete: 'set null',
    }),
    graceEndsAt: timestamp('grace_ends_at'),
    cancelledAt: timestamp('cancelled_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('subscriptions_org_idx').on(table.organizationId),
    index('subscriptions_status_idx').on(table.status),
  ],
);

export const integrationRequests = pgTable(
  'integration_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, {
      onDelete: 'set null',
    }),
    requestedByUserId: text('requested_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    platform: text('platform').$type<StorePlatform>().notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status')
      .$type<IntegrationRequestStatus>()
      .notNull()
      .default('new'),
    assignedAdminId: text('assigned_admin_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('integration_requests_org_status_idx').on(
      table.organizationId,
      table.status,
    ),
  ],
);

export const integrationRequestNotes = pgTable(
  'integration_request_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => integrationRequests.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    note: text('note').notNull(),
    isInternal: boolean('is_internal').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('int_req_notes_req_idx').on(table.requestId)],
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, {
      onDelete: 'set null',
    }),
    submittedByUserId: text('submitted_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    priority: text('priority')
      .$type<TicketPriority>()
      .notNull()
      .default('normal'),
    status: text('status').$type<TicketStatus>().notNull().default('open'),
    assignedAdminId: text('assigned_admin_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('support_tickets_org_status_idx').on(
      table.organizationId,
      table.status,
    ),
    index('support_tickets_priority_idx').on(table.priority),
  ],
);

export const supportTicketNotes = pgTable(
  'support_ticket_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    authorUserId: text('author_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    note: text('note').notNull(),
    isInternal: boolean('is_internal').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('support_ticket_notes_idx').on(table.ticketId)],
);

export const usageRecords = pgTable(
  'usage_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id').references(() => stores.id, {
      onDelete: 'set null',
    }),
    periodDate: timestamp('period_date').notNull(),
    apiRequests: integer('api_requests').notNull().default(0),
    aiRequests: integer('ai_requests').notNull().default(0),
    aiTokens: integer('ai_tokens').notNull().default(0),
    workerJobs: integer('worker_jobs').notNull().default(0),
    webhookEvents: integer('webhook_events').notNull().default(0),
    storageBytes: integer('storage_bytes').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('usage_records_org_period_idx').on(
      table.organizationId,
      table.periodDate,
    ),
  ],
);

export const announcements = pgTable('announcements', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category')
    .$type<AnnouncementCategory>()
    .notNull()
    .default('general'),
  targetScope: text('target_scope')
    .$type<AnnouncementTargetScope>()
    .notNull()
    .default('all'),
  targetOrganizationIds: jsonb('target_organization_ids')
    .$type<string[]>()
    .notNull()
    .default([]),
  publishedAt: timestamp('published_at'),
  createdByUserId: text('created_by_user_id').references(() => user.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  category: text('category').notNull(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedByUserId: text('updated_by_user_id').references(() => user.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
