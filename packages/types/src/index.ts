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
  | 'woocommerce_rest'
  | 'shopify_oauth'
  | 'custom_sdk';

export type WebhookEventStatus =
  | 'received'
  | 'queued'
  | 'processed'
  | 'failed'
  | 'ignored';

export type SyncType = 'full' | 'incremental';
export type SyncRunStatus = 'running' | 'completed' | 'failed';
export const COMMERCE_SYNC_RECONCILE_INTERVAL_MS = 15 * 60 * 1000;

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

export type AiMessageRole = 'system' | 'user' | 'model' | 'function' | 'tool';

export interface AiMessage {
  role: AiMessageRole;
  content: AiMessageContent[];
}

export type AiMessageContent =
  | { kind: 'text'; text: string }
  | { kind: 'toolCall'; toolName: string; args: Record<string, unknown>; toolCallId?: string }
  | { kind: 'toolResult'; toolName: string; toolCallId: string; result: string | Record<string, unknown> };

export type AiConnectionStatus = 'untested' | 'success' | 'failed';

export type AiProviderErrorCode =
  | 'invalid_api_key'
  | 'permission_denied'
  | 'model_not_found'
  | 'invalid_request'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'provider_unavailable'
  | 'network_error'
  | 'dns_error'
  | 'tls_error'
  | 'connection_timeout'
  | 'response_timeout'
  | 'invalid_response'
  | 'safety_blocked'
  | 'tool_only_response'
  | 'not_configured'
  | 'unknown';

/**
 * Safe provider error. The message is always a fixed, client-safe string.
 * Raw provider responses are never attached or logged. `causeCode` only holds
 * a safe system error code such as ENOTFOUND or CERT_HAS_EXPIRED.
 */
export class AiProviderError extends Error {
  readonly code: AiProviderErrorCode;
  readonly status?: number;
  readonly causeCode?: string;
  readonly retryAfterMs?: number;

  constructor(
    code: AiProviderErrorCode,
    message: string,
    status?: number,
    options?: { causeCode?: string; retryAfterMs?: number },
  ) {
    super(message);
    this.name = 'AiProviderError';
    this.code = code;
    this.status = status;
    this.causeCode = options?.causeCode;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface AiProviderCapabilities {
  textGeneration: boolean;
  toolCalling: boolean;
  structuredOutput: boolean;
  modelListing: boolean;
}

export interface AiProviderMetadata {
  id: AiProviderId;
  displayName: string;
  capabilities: AiProviderCapabilities;
}

export interface AiModelInfo {
  id: string;
  displayName: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}

export interface AiUsageMetadata {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cachedTokens: number | null;
  thinkingTokens: number | null;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parametersJsonSchema?: Record<string, unknown>;
}

export interface AiToolCall {
  name: string;
  args: Record<string, unknown>;
  id?: string;
}

export interface AiGenerationRequest {
  model: string;
  prompt: string;
  systemInstruction?: string;
  maxOutputTokens?: number;
  temperature?: number;
  responseJsonSchema?: Record<string, unknown>;
  tools?: AiToolDeclaration[];
}

export interface AiGenerationResult {
  text: string;
  model: string;
  finishReason: string | null;
  toolCalls: AiToolCall[];
  usage: AiUsageMetadata;
  durationMs: number;
}

export type AgentConversationStatus = 'active' | 'archived';

export type AgentMessageRole =
  | 'user'
  | 'model'
  | 'function'
  | 'system'
  | 'tool';

export type AiConnectionTestStage = 'model_access' | 'generation';

export interface AiConnectionTestResult {
  ok: boolean;
  provider: AiProviderId;
  model: string;
  errorCode: AiProviderErrorCode | null;
  httpStatus: number | null;
  message: string;
  failedStage: AiConnectionTestStage | null;
  usage: AiUsageMetadata | null;
  durationMs: number;
  testedAt: string;
}
