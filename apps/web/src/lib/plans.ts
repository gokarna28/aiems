import { apiFetch } from '@/lib/api-client';

export interface PublicPlanLimits {
  maxStores: number;
  monthlyAiUnits: number;
  monthlyApiRequests: number;
  maxUsers: number;
  storageMb: number;
  features: string[];
}

export interface PublicPlan {
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  limits: PublicPlanLimits;
}

export const FALLBACK_PLANS: PublicPlan[] = [
  {
    code: 'free',
    name: 'Free Sandbox',
    description: 'Evaluation tier for 1 store and basic monitoring.',
    monthlyPriceCents: 0,
    limits: {
      maxStores: 1,
      monthlyAiUnits: 100,
      monthlyApiRequests: 10_000,
      maxUsers: 2,
      storageMb: 250,
      features: ['dashboard', 'alerts'],
    },
  },
  {
    code: 'starter',
    name: 'Starter',
    description: 'For single-store merchants getting started with AIEM.',
    monthlyPriceCents: 4900,
    limits: {
      maxStores: 1,
      monthlyAiUnits: 1000,
      monthlyApiRequests: 100_000,
      maxUsers: 3,
      storageMb: 1024,
      features: ['dashboard', 'alerts', 'daily_digest'],
    },
  },
  {
    code: 'professional',
    name: 'Professional',
    description: 'Inventory insights, growth recommendations, and approvals.',
    monthlyPriceCents: 14900,
    limits: {
      maxStores: 3,
      monthlyAiUnits: 5000,
      monthlyApiRequests: 500_000,
      maxUsers: 10,
      storageMb: 5120,
      features: ['dashboard', 'alerts', 'daily_digest', 'approvals', 'ai_growth'],
    },
  },
  {
    code: 'business',
    name: 'Business',
    description: 'Multi-store analytics, expanded integrations, and higher limits.',
    monthlyPriceCents: 39900,
    limits: {
      maxStores: 10,
      monthlyAiUnits: 25_000,
      monthlyApiRequests: 2_500_000,
      maxUsers: 25,
      storageMb: 20_480,
      features: [
        'dashboard',
        'alerts',
        'approvals',
        'ai_growth',
        'multi_store',
        'priority_support',
      ],
    },
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Custom limits, governance, and dedicated integrations.',
    monthlyPriceCents: 99900,
    limits: {
      maxStores: 50,
      monthlyAiUnits: 150_000,
      monthlyApiRequests: 15_000_000,
      maxUsers: 100,
      storageMb: 102_400,
      features: ['all', 'custom_sla', 'dedicated_onboarding'],
    },
  },
];

export async function fetchPublicPlans(): Promise<PublicPlan[]> {
  try {
    const res = await apiFetch<{ items: PublicPlan[] }>('/api/v1/public/plans');
    if (res.items && res.items.length > 0) {
      return res.items;
    }
  } catch {
    // The API may be down. Show the default plans instead.
  }
  return FALLBACK_PLANS;
}

export function formatPrice(cents: number): string {
  if (cents === 0) return '$0';
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function formatStorage(mb: number): string {
  if (mb >= 1024) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${mb} MB`;
}

const PLAN_FEATURE_LABELS: Record<string, string> = {
  dashboard: 'Unified dashboard',
  alerts: 'Problem alerts',
  daily_digest: 'Daily digest',
  approvals: 'Action approvals',
  ai_growth: 'AI growth insights',
  multi_store: 'Multi-store analytics',
  priority_support: 'Priority support',
  all: 'All features',
  custom_sla: 'Custom SLA',
  dedicated_onboarding: 'Dedicated onboarding',
};

export function formatFeature(code: string): string {
  return PLAN_FEATURE_LABELS[code] ?? code.replace(/_/g, ' ');
}
