import { describe, expect, it } from 'vitest';
import {
  EntitlementService,
  evaluateSubscriptionAccess,
  type PlanSnapshot,
} from '../src/index.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');

function plan(overrides: Partial<PlanSnapshot> = {}): PlanSnapshot {
  return {
    organizationId: 'org-1',
    subscriptionId: 'sub-1',
    subscriptionStatus: 'active',
    planCode: 'free',
    planName: 'Free',
    monthlyPriceCents: 0,
    planActive: true,
    limits: {
      maxStores: 1,
      monthlyAiUnits: 100,
      monthlyApiRequests: 10000,
      maxUsers: 2,
      storageMb: 250,
      features: ['dashboard', 'alerts', 'platform:woocommerce'],
    },
    currentPeriodStart: '2026-12-01T00:00:00.000Z',
    currentPeriodEnd: '2026-12-31T00:00:00.000Z',
    trialEndsAt: null,
    hasAccess: true,
    inGrace: false,
    accessReason: 'allowed',
    accessEndsAt: '2026-12-31T00:00:00.000Z',
    graceEndsAt: null,
    ...overrides,
  };
}

describe('@aiem/entitlements', () => {
  it('allows active subscriptions within the period', () => {
    const access = evaluateSubscriptionAccess(
      {
        status: 'active',
        trialEndsAt: null,
        currentPeriodEnd: new Date('2026-12-31T00:00:00.000Z'),
        planActive: true,
      },
      NOW,
    );
    expect(access.hasAccess).toBe(true);
    expect(access.inGrace).toBe(false);
  });

  it('allows access during the grace period after the period ends', () => {
    const access = evaluateSubscriptionAccess(
      {
        status: 'active',
        trialEndsAt: null,
        currentPeriodEnd: new Date('2026-12-14T00:00:00.000Z'),
        planActive: true,
      },
      NOW,
    );
    expect(access.hasAccess).toBe(true);
    expect(access.inGrace).toBe(true);
  });

  it('denies access after the grace period', () => {
    const access = evaluateSubscriptionAccess(
      {
        status: 'active',
        trialEndsAt: null,
        currentPeriodEnd: new Date('2026-12-01T00:00:00.000Z'),
        planActive: true,
      },
      NOW,
    );
    expect(access.hasAccess).toBe(false);
    expect(access.reason).toBe('subscription_inactive');
  });

  it('checks plan feature access', () => {
    const service = new EntitlementService({} as never);
    expect(service.checkFeature(plan(), 'platform:woocommerce').allowed).toBe(
      true,
    );
    expect(service.checkFeature(plan(), 'approvals').allowed).toBe(false);
    expect(
      service.checkFeature(
        plan({ limits: { ...plan().limits, features: ['all'] } }),
        'approvals',
      ).allowed,
    ).toBe(true);
  });

  it('rejects features when the subscription has no access', () => {
    const service = new EntitlementService({} as never);
    const decision = service.checkFeature(
      plan({ hasAccess: false, accessReason: 'subscription_inactive' }),
      'dashboard',
    );
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe('subscription_inactive');
  });
});
