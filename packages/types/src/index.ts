export type MemberRole = 'owner' | 'admin' | 'staff' | 'developer';

export interface TenantContext {
  userId: string;
  organizationId: string;
  role: MemberRole;
  storeId?: string;
}

export type StorePlatform = 'woocommerce' | 'shopify' | 'custom' | 'sandbox';

export type StoreStatus =
  | 'pending'
  | 'connected'
  | 'syncing'
  | 'error'
  | 'disconnected';

export interface ConnectorCapabilities {
  readProducts: boolean;
  readOrders: boolean;
  readInventory: boolean;
  readCustomers: boolean;
  writeDiscounts: boolean;
  writeInventory: boolean;
  writeOrders: boolean;
  webhooks: boolean;
}

export type ProductStatus = 'active' | 'draft' | 'archived';

export type OrderStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'cancelled'
  | 'refunded'
  | 'failed';

export type FinancialStatus =
  | 'pending'
  | 'paid'
  | 'partially_refunded'
  | 'refunded'
  | 'voided';

export type AlertSeverity = 'info' | 'warning' | 'critical';

export type AlertStatus = 'open' | 'acknowledged' | 'resolved' | 'dismissed';

export type ApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'executed'
  | 'failed';

export type AuditActorType = 'user' | 'system' | 'ai' | 'api_key';

export const QUEUE_NAMES = {
  SYNC: 'sync',
  ANALYTICS: 'analytics',
  NOTIFICATIONS: 'notifications',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];
