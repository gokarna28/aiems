export interface WorkspacePlan {
  code: string;
  name: string;
  monthlyPriceCents: number;
  limits: {
    maxStores: number;
    monthlyAiUnits: number;
    monthlyApiRequests: number;
    maxUsers: number;
    storageMb: number;
    features: string[];
  };
}

export interface WorkspaceSubscription {
  status: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string;
  plan: WorkspacePlan;
}

export interface WorkspaceStore {
  id: string;
  name: string;
  platform: string;
  domain: string;
  status: string;
  lastSyncedAt: string | null;
  lastErrorMessage: string | null;
}

export interface WorkspaceIntegrationRequest {
  id: string;
  platform: string;
  title: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSummary {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  } | null;
  subscription: WorkspaceSubscription | null;
  stores: WorkspaceStore[];
  integrationRequests: WorkspaceIntegrationRequest[];
}

export function isStoreConnected(status: string): boolean {
  return status === 'connected' || status === 'syncing';
}

export function hasConnectedStore(
  summary: WorkspaceSummary | null,
): boolean {
  return Boolean(
    summary?.stores.some((store) => isStoreConnected(store.status)),
  );
}

export function formatMoney(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}
