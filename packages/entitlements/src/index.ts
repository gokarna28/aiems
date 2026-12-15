import {
  and,
  count,
  desc,
  eq,
  gte,
  isNull,
  lte,
  sql,
  stores,
  subscriptionPlans,
  subscriptions,
  usageRecords,
  type Database,
} from '@aiem/database';
import {
  PLAN_FEATURES,
  platformFeatureKey,
  type PlanLimits,
  type StorePlatform,
  type SubscriptionPlanCode,
  type SubscriptionStatus,
} from '@aiem/types';

export const DEFAULT_GRACE_DAYS = 3;
const GRACE_MS = DEFAULT_GRACE_DAYS * 24 * 60 * 60 * 1000;
const BYTES_PER_MB = 1024 * 1024;

export type EntitlementReason =
  | 'allowed'
  | 'no_subscription'
  | 'subscription_inactive'
  | 'plan_inactive'
  | 'feature_not_included'
  | 'store_limit_reached'
  | 'usage_limit_reached';

export interface EntitlementDecision {
  allowed: boolean;
  reason: EntitlementReason;
  message: string;
  details?: Record<string, unknown>;
}

export interface SubscriptionAccess {
  hasAccess: boolean;
  inGrace: boolean;
  reason: EntitlementReason;
  accessEndsAt: Date | null;
  graceEndsAt: Date | null;
}

export interface PlanSnapshot {
  organizationId: string;
  subscriptionId: string;
  subscriptionStatus: SubscriptionStatus;
  planCode: SubscriptionPlanCode;
  planName: string;
  monthlyPriceCents: number;
  planActive: boolean;
  limits: PlanLimits;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  hasAccess: boolean;
  inGrace: boolean;
  accessReason: EntitlementReason;
  accessEndsAt: string | null;
  graceEndsAt: string | null;
}

export interface UsageSnapshot {
  periodStart: string;
  periodEnd: string;
  apiRequests: number;
  aiUnits: number;
  aiTokens: number;
  workerJobs: number;
  webhookEvents: number;
  storageBytes: number;
}

export interface UsageRecordInput {
  organizationId: string;
  storeId?: string | null;
  apiRequests?: number;
  aiRequests?: number;
  aiTokens?: number;
  workerJobs?: number;
  webhookEvents?: number;
  storageBytes?: number;
  now?: Date;
}

export type UsageMetric = 'apiRequests' | 'aiUnits' | 'storageBytes';

export interface EntitlementSummary {
  organizationId: string;
  plan: PlanSnapshot | null;
  usage: UsageSnapshot | null;
  stores: {
    current: number;
    max: number | null;
  };
  features: string[];
}

export function evaluateSubscriptionAccess(
  input: {
    status: SubscriptionStatus;
    trialEndsAt: Date | null;
    currentPeriodEnd: Date;
    planActive: boolean;
  },
  now: Date = new Date(),
): SubscriptionAccess {
  if (!input.planActive) {
    return {
      hasAccess: false,
      inGrace: false,
      reason: 'plan_inactive',
      accessEndsAt: null,
      graceEndsAt: null,
    };
  }

  const periodEnd =
    input.status === 'trial' && input.trialEndsAt
      ? input.trialEndsAt
      : input.currentPeriodEnd;
  const graceEndsAt =
    input.status === 'expired'
      ? null
      : new Date(periodEnd.getTime() + GRACE_MS);

  if (input.status === 'expired') {
    return {
      hasAccess: false,
      inGrace: false,
      reason: 'subscription_inactive',
      accessEndsAt: periodEnd,
      graceEndsAt: null,
    };
  }

  if (now.getTime() <= periodEnd.getTime()) {
    return {
      hasAccess: true,
      inGrace: false,
      reason: 'allowed',
      accessEndsAt: periodEnd,
      graceEndsAt,
    };
  }

  if (graceEndsAt && now.getTime() <= graceEndsAt.getTime()) {
    return {
      hasAccess: true,
      inGrace: true,
      reason: 'allowed',
      accessEndsAt: periodEnd,
      graceEndsAt,
    };
  }

  return {
    hasAccess: false,
    inGrace: false,
    reason: 'subscription_inactive',
    accessEndsAt: periodEnd,
    graceEndsAt,
  };
}

function featureMatches(features: string[], feature: string): boolean {
  return features.includes(PLAN_FEATURES.ALL) || features.includes(feature);
}

function percentOf(used: number, limit: number): number {
  if (limit <= 0) return used > 0 ? 100 : 0;
  return Math.round((used / limit) * 100);
}

export class UsageMeter {
  constructor(private readonly db: Database) {}

  async record(input: UsageRecordInput): Promise<void> {
    const now = input.now ?? new Date();
    const bucket = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const increments = {
      apiRequests: input.apiRequests ?? 0,
      aiRequests: input.aiRequests ?? 0,
      aiTokens: input.aiTokens ?? 0,
      workerJobs: input.workerJobs ?? 0,
      webhookEvents: input.webhookEvents ?? 0,
      storageBytes: input.storageBytes ?? 0,
    };

    if (
      increments.apiRequests === 0 &&
      increments.aiRequests === 0 &&
      increments.aiTokens === 0 &&
      increments.workerJobs === 0 &&
      increments.webhookEvents === 0 &&
      increments.storageBytes === 0
    ) {
      return;
    }

    const conditions = input.storeId
      ? [
          eq(usageRecords.organizationId, input.organizationId),
          eq(usageRecords.storeId, input.storeId),
          eq(usageRecords.periodDate, bucket),
        ]
      : [
          eq(usageRecords.organizationId, input.organizationId),
          isNull(usageRecords.storeId),
          eq(usageRecords.periodDate, bucket),
        ];

    const existing = await this.db
      .select({ id: usageRecords.id })
      .from(usageRecords)
      .where(and(...conditions))
      .limit(1);

    const existingRow = existing[0];
    if (existingRow) {
      await this.db
        .update(usageRecords)
        .set({
          apiRequests: sql`${usageRecords.apiRequests} + ${increments.apiRequests}`,
          aiRequests: sql`${usageRecords.aiRequests} + ${increments.aiRequests}`,
          aiTokens: sql`${usageRecords.aiTokens} + ${increments.aiTokens}`,
          workerJobs: sql`${usageRecords.workerJobs} + ${increments.workerJobs}`,
          webhookEvents: sql`${usageRecords.webhookEvents} + ${increments.webhookEvents}`,
          storageBytes: sql`${usageRecords.storageBytes} + ${increments.storageBytes}`,
        })
        .where(eq(usageRecords.id, existingRow.id));
      return;
    }

    await this.db.insert(usageRecords).values({
      organizationId: input.organizationId,
      storeId: input.storeId ?? null,
      periodDate: bucket,
      ...increments,
      isDemo: false,
    });
  }

  async getCurrentUsage(
    organizationId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<UsageSnapshot> {
    const rows = await this.db
      .select({
        apiRequests: sql<number>`coalesce(sum(${usageRecords.apiRequests}), 0)::int`,
        aiUnits: sql<number>`coalesce(sum(${usageRecords.aiRequests}), 0)::int`,
        aiTokens: sql<number>`coalesce(sum(${usageRecords.aiTokens}), 0)::int`,
        workerJobs: sql<number>`coalesce(sum(${usageRecords.workerJobs}), 0)::int`,
        webhookEvents: sql<number>`coalesce(sum(${usageRecords.webhookEvents}), 0)::int`,
        storageBytes: sql<number>`coalesce(sum(${usageRecords.storageBytes}), 0)::bigint`,
      })
      .from(usageRecords)
      .where(
        and(
          eq(usageRecords.organizationId, organizationId),
          eq(usageRecords.isDemo, false),
          gte(usageRecords.periodDate, periodStart),
          lte(usageRecords.periodDate, periodEnd),
        ),
      );

    const row = rows[0];
    return {
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      apiRequests: Number(row?.apiRequests ?? 0),
      aiUnits: Number(row?.aiUnits ?? 0),
      aiTokens: Number(row?.aiTokens ?? 0),
      workerJobs: Number(row?.workerJobs ?? 0),
      webhookEvents: Number(row?.webhookEvents ?? 0),
      storageBytes: Number(row?.storageBytes ?? 0),
    };
  }
}

export class EntitlementService {
  private readonly usageMeter: UsageMeter;

  constructor(
    private readonly db: Database,
    usageMeter?: UsageMeter,
  ) {
    this.usageMeter = usageMeter ?? new UsageMeter(db);
  }

  async getPlanSnapshot(
    organizationId: string,
    now: Date = new Date(),
  ): Promise<PlanSnapshot | null> {
    const rows = await this.db
      .select({
        subscriptionId: subscriptions.id,
        subscriptionStatus: subscriptions.status,
        trialEndsAt: subscriptions.trialEndsAt,
        currentPeriodStart: subscriptions.currentPeriodStart,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
        monthlyPriceCents: subscriptionPlans.monthlyPriceCents,
        planActive: subscriptionPlans.isActive,
        limits: subscriptionPlans.limitsJson,
      })
      .from(subscriptions)
      .innerJoin(
        subscriptionPlans,
        eq(subscriptions.planId, subscriptionPlans.id),
      )
      .where(eq(subscriptions.organizationId, organizationId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    const access = evaluateSubscriptionAccess(
      {
        status: row.subscriptionStatus,
        trialEndsAt: row.trialEndsAt,
        currentPeriodEnd: row.currentPeriodEnd,
        planActive: row.planActive,
      },
      now,
    );

    return {
      organizationId,
      subscriptionId: row.subscriptionId,
      subscriptionStatus: row.subscriptionStatus,
      planCode: row.planCode,
      planName: row.planName,
      monthlyPriceCents: row.monthlyPriceCents,
      planActive: row.planActive,
      limits: row.limits,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      trialEndsAt: row.trialEndsAt?.toISOString() ?? null,
      hasAccess: access.hasAccess,
      inGrace: access.inGrace,
      accessReason: access.reason,
      accessEndsAt: access.accessEndsAt?.toISOString() ?? null,
      graceEndsAt: access.graceEndsAt?.toISOString() ?? null,
    };
  }

  async getStoreCount(organizationId: string): Promise<number> {
    const rows = await this.db
      .select({ value: count() })
      .from(stores)
      .where(
        and(
          eq(stores.organizationId, organizationId),
          sql`${stores.status} <> 'disconnected'`,
        ),
      );
    return Number(rows[0]?.value ?? 0);
  }

  getUsage(organizationId: string, plan: PlanSnapshot): Promise<UsageSnapshot> {
    return this.usageMeter.getCurrentUsage(
      organizationId,
      new Date(plan.currentPeriodStart),
      new Date(plan.currentPeriodEnd),
    );
  }

  checkFeature(
    plan: PlanSnapshot,
    feature: string,
  ): EntitlementDecision {
    if (!plan.hasAccess) {
      return this.inactiveSubscriptionDecision(plan);
    }
    if (!featureMatches(plan.limits.features, feature)) {
      return {
        allowed: false,
        reason: 'feature_not_included',
        message: `The ${plan.planName} plan does not include ${feature}.`,
        details: { feature, planCode: plan.planCode },
      };
    }
    return {
      allowed: true,
      reason: 'allowed',
      message: 'Feature is included in the plan.',
      details: { feature, planCode: plan.planCode },
    };
  }

  async checkStoreRegistration(
    organizationId: string,
    platform: StorePlatform,
    now: Date = new Date(),
  ): Promise<EntitlementDecision> {
    const plan = await this.getPlanSnapshot(organizationId, now);
    if (!plan) {
      return {
        allowed: false,
        reason: 'no_subscription',
        message: 'No active subscription was found for this organization.',
      };
    }
    if (!plan.hasAccess) {
      return this.inactiveSubscriptionDecision(plan);
    }

    const feature = platformFeatureKey(platform);
    const featureDecision = this.checkFeature(plan, feature);
    if (!featureDecision.allowed) {
      return {
        ...featureDecision,
        message: `The ${plan.planName} plan does not include ${platform} stores.`,
        details: {
          ...featureDecision.details,
          platform,
          currentStores: await this.getStoreCount(organizationId),
          maxStores: plan.limits.maxStores,
        },
      };
    }

    const currentStores = await this.getStoreCount(organizationId);
    if (currentStores >= plan.limits.maxStores) {
      return {
        allowed: false,
        reason: 'store_limit_reached',
        message: `The ${plan.planName} plan allows ${plan.limits.maxStores} connected store(s).`,
        details: {
          platform,
          currentStores,
          maxStores: plan.limits.maxStores,
        },
      };
    }

    return {
      allowed: true,
      reason: 'allowed',
      message: 'Store registration is allowed by the current plan.',
      details: {
        platform,
        currentStores,
        maxStores: plan.limits.maxStores,
      },
    };
  }

  async checkUsage(
    organizationId: string,
    metric: UsageMetric,
    amount = 1,
    now: Date = new Date(),
  ): Promise<EntitlementDecision> {
    const plan = await this.getPlanSnapshot(organizationId, now);
    if (!plan) {
      return {
        allowed: false,
        reason: 'no_subscription',
        message: 'No active subscription was found for this organization.',
      };
    }
    if (!plan.hasAccess) {
      return this.inactiveSubscriptionDecision(plan);
    }

    const usage = await this.getUsage(organizationId, plan);
    const limit =
      metric === 'apiRequests'
        ? plan.limits.monthlyApiRequests
        : metric === 'aiUnits'
          ? plan.limits.monthlyAiUnits
          : plan.limits.storageMb * BYTES_PER_MB;
    const used =
      metric === 'apiRequests'
        ? usage.apiRequests
        : metric === 'aiUnits'
          ? usage.aiUnits
          : usage.storageBytes;
    const percent = percentOf(used, limit);
    const allowed = limit > 0 && used + amount <= limit;
    const label =
      metric === 'apiRequests'
        ? 'API requests'
        : metric === 'aiUnits'
          ? 'AI units'
          : 'Storage';
    const details = {
      metric,
      used,
      limit,
      remaining: Math.max(limit - used, 0),
      percent,
      warning: percent >= 80,
    };

    if (!allowed) {
      return {
        allowed: false,
        reason: 'usage_limit_reached',
        message: `${label} limit reached for the ${plan.planName} plan (${used} of ${limit}).`,
        details,
      };
    }

    return {
      allowed: true,
      reason: 'allowed',
      message:
        percent >= 80
          ? `${label} at ${percent}% of the plan limit.`
          : 'Usage is within the plan limit.',
      details,
    };
  }

  async getSummary(
    organizationId: string,
    now: Date = new Date(),
  ): Promise<EntitlementSummary> {
    const plan = await this.getPlanSnapshot(organizationId, now);
    const [storeCount, usage] = await Promise.all([
      this.getStoreCount(organizationId),
      plan ? this.getUsage(organizationId, plan) : Promise.resolve(null),
    ]);

    return {
      organizationId,
      plan,
      usage,
      stores: {
        current: storeCount,
        max: plan?.limits.maxStores ?? null,
      },
      features: plan?.limits.features ?? [],
    };
  }

  private inactiveSubscriptionDecision(plan: PlanSnapshot): EntitlementDecision {
    const message =
      plan.accessReason === 'plan_inactive'
        ? 'The subscription plan is not active.'
        : plan.subscriptionStatus === 'expired'
          ? 'The subscription is expired.'
          : 'The subscription period has ended.';
    return {
      allowed: false,
      reason: plan.accessReason,
      message,
      details: {
        subscriptionStatus: plan.subscriptionStatus,
        planCode: plan.planCode,
        currentPeriodEnd: plan.currentPeriodEnd,
        accessEndsAt: plan.accessEndsAt,
        graceEndsAt: plan.graceEndsAt,
      },
    };
  }
}
