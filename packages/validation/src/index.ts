import { z } from 'zod';

export const storePlatformSchema = z.enum([
  'woocommerce',
  'shopify',
  'laravel',
  'nextjs',
  'custom',
  'other',
  'sandbox',
]);

export const storeStatusSchema = z.enum([
  'pending',
  'connected',
  'syncing',
  'error',
  'disconnected',
]);

export const memberRoleSchema = z.enum(['owner', 'admin', 'staff', 'developer']);

export const platformRoleSchema = z.enum([
  'none',
  'super_admin',
  'admin',
  'support_agent',
  'technical_operator',
]);

export const adminRoleAssignableSchema = z.enum([
  'none',
  'super_admin',
  'admin',
  'support_agent',
  'technical_operator',
]);

export const merchantRegistrationStatusSchema = z.enum([
  'pending',
  'approved',
  'rejected',
  'active',
  'suspended',
  'deactivated',
]);

export const integrationRequestStatusSchema = z.enum([
  'new',
  'under_review',
  'in_progress',
  'waiting_for_merchant',
  'completed',
  'rejected',
]);

export const subscriptionPlanCodeSchema = z.enum([
  'free',
  'starter',
  'professional',
  'business',
  'enterprise',
]);

export const subscriptionStatusSchema = z.enum([
  'trial',
  'active',
  'past_due',
  'expired',
  'cancelled',
]);

export const ticketPrioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export const ticketStatusSchema = z.enum([
  'open',
  'in_progress',
  'waiting_for_response',
  'resolved',
  'closed',
]);

export const announcementCategorySchema = z.enum([
  'maintenance',
  'feature',
  'general',
]);

export const announcementTargetScopeSchema = z.enum(['all', 'selected']);

export const connectorCapabilitiesSchema = z.object({
  readProducts: z.boolean().default(true),
  readOrders: z.boolean().default(true),
  readInventory: z.boolean().default(true),
  readCustomers: z.boolean().default(false),
  writeDiscounts: z.boolean().default(false),
  writeInventory: z.boolean().default(false),
  writeOrders: z.boolean().default(false),
  webhooks: z.boolean().default(true),
});

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only'),
});

export function normalizeStoreDomain(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  let host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  if (!host) return null;
  const validHost =
    host === 'localhost' ||
    /^(\d{1,3}\.){3}\d{1,3}$/.test(host) ||
    /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host);
  return validHost ? host : null;
}

export const createStoreSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    platform: storePlatformSchema.default('woocommerce'),
    websiteUrl: z.string().trim().min(3).max(2048).optional(),
    domain: z.string().trim().min(3).max(255).optional(),
    currency: z.string().trim().length(3).toUpperCase().default('USD'),
    timezone: z.string().trim().min(2).max(64).default('UTC'),
  })
  .refine((value) => Boolean(value.websiteUrl || value.domain), {
    message: 'Store website URL is required',
    path: ['websiteUrl'],
  })
  .refine(
    (value) =>
      normalizeStoreDomain(value.websiteUrl ?? value.domain ?? '') !== null,
    { message: 'Enter a valid store website URL', path: ['websiteUrl'] },
  );

export const completePairingSchema = z.object({
  code: z.string().trim().min(8).max(64),
  siteUrl: z.string().trim().max(500).optional(),
  pluginVersion: z.string().trim().max(40).optional(),
  woocommerceVersion: z.string().trim().max(40).optional(),
});

export const canonicalProductSchema = z.object({
  externalId: z.string().min(1),
  sku: z.string().max(120).optional(),
  title: z.string().min(1).max(300),
  status: z.enum(['active', 'draft', 'archived']).default('active'),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
});

export const canonicalOrderItemSchema = z.object({
  externalProductId: z.string().min(1),
  externalVariantId: z.string().optional(),
  sku: z.string().optional(),
  title: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPriceCents: z.number().int().nonnegative(),
  totalCents: z.number().int().nonnegative(),
});

export const canonicalOrderSchema = z.object({
  externalId: z.string().min(1),
  orderNumber: z.string().min(1),
  status: z.enum([
    'pending',
    'processing',
    'completed',
    'cancelled',
    'refunded',
    'failed',
  ]),
  financialStatus: z.enum([
    'pending',
    'paid',
    'partially_refunded',
    'refunded',
    'voided',
  ]),
  totalCents: z.number().int().nonnegative(),
  currency: z.string().length(3).toUpperCase(),
  placedAt: z.string().datetime(),
  items: z.array(canonicalOrderItemSchema).min(1),
});

export const webhookEnvelopeSchema = z.object({
  eventId: z.string().min(1),
  eventType: z.enum([
    'order.created',
    'order.updated',
    'product.updated',
    'inventory.updated',
    'payment.completed',
    'shipment.updated',
  ]),
  occurredAt: z.string().datetime(),
  schemaVersion: z.string().default('2026-12-01'),
  sourceObjectId: z.string().min(1),
  payload: z.record(z.unknown()),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export const reviewMerchantSchema = z.object({
  action: z.enum(['approve', 'reject', 'activate', 'suspend', 'reactivate', 'deactivate']),
  reason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const reviewMerchantStatusSchema = z.object({
  action: z.enum(['approve', 'reject', 'suspend', 'reactivate']),
  reason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const adminMerchantListQuerySchema = paginationQuerySchema.extend({
  status: merchantRegistrationStatusSchema.optional(),
  plan: subscriptionPlanCodeSchema.optional(),
});

export const adminSubscriptionListQuerySchema = paginationQuerySchema.extend({
  status: subscriptionStatusSchema.optional(),
  plan: subscriptionPlanCodeSchema.optional(),
});

export const adminStoreListQuerySchema = paginationQuerySchema.extend({
  status: storeStatusSchema.optional(),
  platform: storePlatformSchema.optional(),
});

export const adminIntegrationRequestListQuerySchema = paginationQuerySchema.extend({
  status: integrationRequestStatusSchema.optional(),
  platform: storePlatformSchema.optional(),
});

const isoDateQuerySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)), 'Invalid date');

export const adminSupportTicketListQuerySchema = paginationQuerySchema.extend({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
});

export const adminAnnouncementListQuerySchema = paginationQuerySchema.extend({
  category: announcementCategorySchema.optional(),
  status: z.enum(['draft', 'published']).optional(),
});

export const publishAnnouncementSchema = z.object({
  published: z.boolean(),
});

export const adminUsageQuerySchema = z
  .object({
    organizationId: z.string().trim().min(1).optional(),
    plan: subscriptionPlanCodeSchema.optional(),
    from: isoDateQuerySchema.optional(),
    to: isoDateQuerySchema.optional(),
  })
  .refine(
    (value) => !value.from || !value.to || value.from <= value.to,
    { message: 'from must be before or equal to to', path: ['from'] },
  );

export const updateAdminSubscriptionSchema = z.object({
  planId: z.string().uuid().optional(),
  status: subscriptionStatusSchema.optional(),
  trialDays: z.number().int().min(0).max(90).optional(),
});

export const updateStoreStatusSchema = z.object({
  status: storeStatusSchema,
  lastErrorMessage: z.string().trim().max(500).nullable().optional(),
});

export const updateIntegrationRequestSchema = z.object({
  status: integrationRequestStatusSchema.optional(),
  assignedAdminId: z.string().nullable().optional(),
});

export const createInternalNoteSchema = z.object({
  note: z.string().trim().min(1).max(2000),
  isInternal: z.boolean().default(true),
});

export const updateSubscriptionPlanSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  monthlyPriceCents: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  limits: z
    .object({
      maxStores: z.number().int().min(1),
      monthlyAiUnits: z.number().int().nonnegative(),
      monthlyApiRequests: z.number().int().nonnegative(),
      maxUsers: z.number().int().min(1),
      storageMb: z.number().int().positive(),
      features: z.array(z.string()),
    })
    .optional(),
});

export const assignSubscriptionSchema = z.object({
  organizationId: z.string().min(1),
  planId: z.string().uuid(),
  status: subscriptionStatusSchema,
  trialDays: z.number().int().min(0).max(90).optional(),
});

export const updateSupportTicketSchema = z.object({
  status: ticketStatusSchema.optional(),
  priority: ticketPrioritySchema.optional(),
  assignedAdminId: z.string().nullable().optional(),
});

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(5000),
  category: announcementCategorySchema.default('general'),
  targetScope: announcementTargetScopeSchema.default('all'),
  targetOrganizationIds: z.array(z.string()).default([]),
  publishNow: z.boolean().default(true),
});

export const adminAuditLogListQuerySchema = paginationQuerySchema.extend({
  actorType: z.enum(['user', 'admin', 'system', 'ai', 'api_key']).optional(),
  category: z.string().trim().max(60).optional(),
});

export const updateAdminMemberSchema = z.object({
  platformRole: adminRoleAssignableSchema.optional(),
  adminStatus: z.enum(['active', 'disabled']).optional(),
});

export const updatePlatformSettingsSchema = z.object({
  settings: z.array(
    z.object({
      key: z.string().min(1).max(120),
      category: z.enum([
        'general',
        'platforms',
        'subscriptions',
        'limits',
        'notifications',
        'security',
        'admin',
      ]),
      value: z.record(z.unknown()),
    }),
  ),
});

export const aiProviderIdSchema = z.enum(['gemini']);

export const aiModelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    'Model ID can contain letters, numbers, dots, hyphens and underscores only',
  );

export const updateAiConfigSchema = z
  .object({
    provider: aiProviderIdSchema.optional(),
    model: aiModelIdSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.provider !== undefined ||
      value.model !== undefined ||
      value.enabled !== undefined,
    { message: 'Provide at least one configuration field' },
  );

export const setAiApiKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .min(8, 'API key is too short')
    .max(512, 'API key is too long'),
});

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  BETTER_AUTH_URL: z.string().url(),
  CREDENTIALS_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-character hex string (32 bytes)'),
  AI_CREDENTIALS_ENCRYPTION_KEY: z.string().optional(),
  GEMINI_DEFAULT_MODEL: z.string().trim().min(1).optional(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_URL: z.string().url().default('http://localhost:3000'),
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  FORAGER_ACCOUNT_ID: z.string().default(''),
  FORAGER_API_KEY: z.string().default(''),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type CreateStoreInput = z.infer<typeof createStoreSchema>;
export type CompletePairingInput = z.infer<typeof completePairingSchema>;
export type CanonicalProductInput = z.infer<typeof canonicalProductSchema>;
export type CanonicalOrderInput = z.infer<typeof canonicalOrderSchema>;
export type WebhookEnvelopeInput = z.infer<typeof webhookEnvelopeSchema>;
export type ReviewMerchantInput = z.infer<typeof reviewMerchantSchema>;
export type ReviewMerchantStatusInput = z.infer<typeof reviewMerchantStatusSchema>;
export type AdminMerchantListQuery = z.infer<typeof adminMerchantListQuerySchema>;
export type AdminSubscriptionListQuery = z.infer<
  typeof adminSubscriptionListQuerySchema
>;
export type AdminStoreListQuery = z.infer<typeof adminStoreListQuerySchema>;
export type UpdateStoreStatusInput = z.infer<typeof updateStoreStatusSchema>;
export type AdminIntegrationRequestListQuery = z.infer<
  typeof adminIntegrationRequestListQuerySchema
>;
export type AdminUsageQuery = z.infer<typeof adminUsageQuerySchema>;
export type AdminSupportTicketListQuery = z.infer<typeof adminSupportTicketListQuerySchema>;
export type AdminAnnouncementListQuery = z.infer<
  typeof adminAnnouncementListQuerySchema
>;
export type PublishAnnouncementInput = z.infer<
  typeof publishAnnouncementSchema
>;
export type CreateInternalNoteInput = z.infer<typeof createInternalNoteSchema>;
export type UpdateAdminSubscriptionInput = z.infer<
  typeof updateAdminSubscriptionSchema
>;
export type UpdateIntegrationRequestInput = z.infer<typeof updateIntegrationRequestSchema>;
export type AssignSubscriptionInput = z.infer<typeof assignSubscriptionSchema>;
export type UpdateSubscriptionPlanInput = z.infer<
  typeof updateSubscriptionPlanSchema
>;
export type UpdateSupportTicketInput = z.infer<typeof updateSupportTicketSchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type AdminAuditLogListQuery = z.infer<
  typeof adminAuditLogListQuerySchema
>;
export type UpdateAdminMemberInput = z.infer<typeof updateAdminMemberSchema>;
export type UpdatePlatformSettingsInput = z.infer<typeof updatePlatformSettingsSchema>;
export type UpdateAiConfigInput = z.infer<typeof updateAiConfigSchema>;
export type SetAiApiKeyInput = z.infer<typeof setAiApiKeySchema>;

export const createAgentConversationSchema = z
  .object({
    storeId: z.string().uuid(),
    title: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const listAgentConversationsQuerySchema = z.object({
  storeId: z.string().uuid().optional(),
  cursor: z.string().trim().max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateAgentConversationSchema = z
  .object({
    status: z.literal('archived'),
  })
  .strict();

export const woocommerceConnectSchema = z
  .object({
    consumerKey: z
      .string()
      .trim()
      .min(8, 'WooCommerce consumer key is too short')
      .max(255, 'WooCommerce consumer key is too long')
      .regex(/^[A-Za-z0-9_]+$/, 'WooCommerce consumer key format is invalid'),
    consumerSecret: z
      .string()
      .trim()
      .min(8, 'WooCommerce consumer secret is too short')
      .max(255, 'WooCommerce consumer secret is too long')
      .regex(/^[A-Za-z0-9_]+$/, 'WooCommerce consumer secret format is invalid'),
  })
  .strict();

export const triggerSyncSchema = z
  .object({
    syncType: z.enum(['full', 'incremental']).default('incremental'),
  })
  .strict();

export type CreateAgentConversationInput = z.infer<
  typeof createAgentConversationSchema
>;
export type ListAgentConversationsQuery = z.infer<
  typeof listAgentConversationsQuerySchema
>;
export type UpdateAgentConversationInput = z.infer<
  typeof updateAgentConversationSchema
>;
export type WooCommerceConnectInput = z.infer<
  typeof woocommerceConnectSchema
>;
export type TriggerSyncInput = z.infer<typeof triggerSyncSchema>;
