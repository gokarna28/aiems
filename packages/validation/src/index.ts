import { z } from 'zod';

export const storePlatformSchema = z.enum([
  'woocommerce',
  'shopify',
  'custom',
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

export const createStoreSchema = z.object({
  name: z.string().trim().min(2).max(120),
  platform: storePlatformSchema,
  domain: z.string().trim().min(3).max(255),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
  timezone: z.string().trim().min(2).max(64).default('UTC'),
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

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(16),
  BETTER_AUTH_URL: z.string().url(),
  CREDENTIALS_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-character hex string (32 bytes)'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  WEB_URL: z.string().url().default('http://localhost:3000'),
});

export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type CreateStoreInput = z.infer<typeof createStoreSchema>;
export type CanonicalProductInput = z.infer<typeof canonicalProductSchema>;
export type CanonicalOrderInput = z.infer<typeof canonicalOrderSchema>;
export type WebhookEnvelopeInput = z.infer<typeof webhookEnvelopeSchema>;
