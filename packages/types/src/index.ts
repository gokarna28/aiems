export type MemberRole = 'owner' | 'admin' | 'staff' | 'developer';

export type PlatformRole =
  | 'none'
  | 'super_admin'
  | 'admin'
  | 'support_agent'
  | 'technical_operator';

export type AdminAccountStatus = 'active' | 'disabled';

export type AdminPermission =
  | 'overview:read'
  | 'merchants:read'
  | 'merchants:manage'
  | 'stores:read'
  | 'stores:manage'
  | 'integration_requests:read'
  | 'integration_requests:manage'
  | 'subscriptions:read'
  | 'subscriptions:manage'
  | 'usage:read'
  | 'support:read'
  | 'support:manage'
  | 'announcements:read'
  | 'announcements:manage'
  | 'team:read'
  | 'team:manage'
  | 'audit_logs:read'
  | 'settings:read'
  | 'settings:manage';

export type MerchantRegistrationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'active'
  | 'suspended'
  | 'deactivated';

export interface TenantContext {
  userId: string;
  organizationId: string;
  role: MemberRole;
  storeId?: string;
}

export interface AdminContext {
  userId: string;
  email: string;
  name: string;
  platformRole: Exclude<PlatformRole, 'none'>;
}

export type StorePlatform =
  | 'woocommerce'
  | 'shopify'
  | 'laravel'
  | 'nextjs'
  | 'custom'
  | 'other'
  | 'sandbox';

export type StoreStatus =
  | 'pending'
  | 'connected'
  | 'syncing'
  | 'error'
  | 'disconnected';

export type StoreConnectionStatus =
  | 'pending'
  | 'connected'
  | 'disconnected'
  | 'error';

export type StoreAuthMode =
  | 'manual_api_key'
  | 'woocommerce_plugin'
  | 'shopify_oauth'
  | 'custom_sdk';
export type WebhookEventStatus =
  | 'received'
  | 'queued'
  | 'processed'
  | 'failed'
  | 'ignored';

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

export type AuditActorType = 'user' | 'admin' | 'system' | 'ai' | 'api_key';

export type IntegrationRequestStatus =
  | 'new'
  | 'under_review'
  | 'in_progress'
  | 'waiting_for_merchant'
  | 'completed'
  | 'rejected';

export type SubscriptionPlanCode =
  | 'free'
  | 'starter'
  | 'professional'
  | 'business'
  | 'enterprise';

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'past_due'
  | 'expired'
  | 'cancelled';

export interface PlanLimits {
  maxStores: number;
  monthlyAiUnits: number;
  monthlyApiRequests: number;
  maxUsers: number;
  storageMb: number;
  features: string[];
}

export const PLAN_FEATURES = {
  ALL: 'all',
  DASHBOARD: 'dashboard',
  ALERTS: 'alerts',
  DAILY_DIGEST: 'daily_digest',
  APPROVALS: 'approvals',
  AI_GROWTH: 'ai_growth',
  MULTI_STORE: 'multi_store',
  PRIORITY_SUPPORT: 'priority_support',
} as const;

export function platformFeatureKey(platform: StorePlatform): string {
  return `platform:${platform}`;
}

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_for_response'
  | 'resolved'
  | 'closed';

export type AnnouncementCategory = 'maintenance' | 'feature' | 'general';
export type AnnouncementTargetScope = 'all' | 'selected';

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const QUEUE_NAMES = {
  SYNC: 'sync',
  ANALYTICS: 'analytics',
  NOTIFICATIONS: 'notifications',
  WEBHOOKS: 'webhooks',
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export type AiProviderId = 'gemini';

export type AiConnectionStatus = 'untested' | 'success' | 'failed';
