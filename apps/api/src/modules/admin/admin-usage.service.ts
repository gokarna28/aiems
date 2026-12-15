import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lte,
  organization,
  subscriptionPlans,
  subscriptions,
  stores,
  usageRecords,
  type Database,
} from '@aiem/database';
import type {
  PlanLimits,
  StoreStatus,
  SubscriptionStatus,
} from '@aiem/types';
import type { AdminUsageQuery } from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const BYTES_PER_MB = 1024 * 1024;

export interface UsageTotals {
  apiRequests: number;
  aiUnits: number;
  aiTokens: number;
  webhookEvents: number;
  workerJobs: number;
  storageBytes: number;
}

export interface UsagePercent {
  apiRequests: number | null;
  aiUnits: number | null;
  storage: number | null;
}

export interface LimitWarning {
  metric: 'apiRequests' | 'aiUnits' | 'storage';
  label: string;
  percent: number;
  level: 'warning' | 'over';
  message: string;
}

interface OrgPlan {
  status: SubscriptionStatus;
  planCode: string;
  planName: string;
  limits: PlanLimits;
}

interface MerchantAgg {
  org: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  };
  plan: OrgPlan | null;
  totals: UsageTotals;
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

interface StoreAgg {
  organizationId: string;
  organizationName: string;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  storeStatus: StoreStatus | null;
  totals: UsageTotals;
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

export interface UsageMerchantRow {
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  registrationStatus: string;
  planCode: string | null;
  planName: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  planLimits: PlanLimits | null;
  totals: UsageTotals;
  usagePercent: UsagePercent;
  limitWarnings: LimitWarning[];
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

export type UsageStoreRow = StoreAgg;

export interface UsagePlanRow {
  planCode: string | null;
  planName: string;
  merchantCount: number;
  totals: UsageTotals;
  recordCount: number;
  demoRecords: number;
  liveRecords: number;
}

export interface AdminUsageResult {
  generatedAt: string;
  range: { from: string | null; to: string | null };
  summary: {
    totals: UsageTotals;
    recordCount: number;
    demoRecords: number;
    liveRecords: number;
    hasDemoData: boolean;
  };
  byMerchant: UsageMerchantRow[];
  byStore: UsageStoreRow[];
  byPlan: UsagePlanRow[];
  filters: {
    merchants: Array<{ id: string; name: string }>;
    plans: Array<{ code: string; name: string }>;
  };
}

function emptyTotals(): UsageTotals {
  return {
    apiRequests: 0,
    aiUnits: 0,
    aiTokens: 0,
    webhookEvents: 0,
    workerJobs: 0,
    storageBytes: 0,
  };
}

function addUsage(target: UsageTotals, row: UsageTotals): void {
  target.apiRequests += row.apiRequests;
  target.aiUnits += row.aiUnits;
  target.aiTokens += row.aiTokens;
  target.webhookEvents += row.webhookEvents;
  target.workerJobs += row.workerJobs;
  target.storageBytes += row.storageBytes;
}

function percentOf(used: number, limit: number | null | undefined): number | null {
  if (limit === null || limit === undefined) return null;
  if (limit <= 0) return used > 0 ? 100 : 0;
  return Math.round((used / limit) * 100);
}

function buildWarnings(percent: UsagePercent): LimitWarning[] {
  const warnings: LimitWarning[] = [];
  const entries: Array<{
    metric: LimitWarning['metric'];
    label: string;
    percent: number | null;
  }> = [
    { metric: 'apiRequests', label: 'API requests', percent: percent.apiRequests },
    { metric: 'aiUnits', label: 'AI units', percent: percent.aiUnits },
    { metric: 'storage', label: 'Storage', percent: percent.storage },
  ];
  for (const entry of entries) {
    if (entry.percent === null) continue;
    if (entry.percent >= 80) {
      warnings.push({
        metric: entry.metric,
        label: entry.label,
        percent: entry.percent,
        level: entry.percent >= 100 ? 'over' : 'warning',
        message: `${entry.label} at ${entry.percent}% of the plan limit`,
      });
    }
  }
  return warnings;
}

@Injectable()
export class AdminUsageService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async getUsage(query: AdminUsageQuery): Promise<AdminUsageResult> {
    const [orgRows, planRows, subscriptionRows] = await Promise.all([
      this.db
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          registrationStatus: organization.registrationStatus,
        })
        .from(organization)
        .orderBy(organization.name),
      this.db
        .select({
          code: subscriptionPlans.code,
          name: subscriptionPlans.name,
        })
        .from(subscriptionPlans)
        .orderBy(subscriptionPlans.monthlyPriceCents),
      this.db
        .select({
          organizationId: subscriptions.organizationId,
          status: subscriptions.status,
          planCode: subscriptionPlans.code,
          planName: subscriptionPlans.name,
          limits: subscriptionPlans.limitsJson,
        })
        .from(subscriptions)
        .innerJoin(
          subscriptionPlans,
          eq(subscriptions.planId, subscriptionPlans.id),
        )
        .orderBy(desc(subscriptions.createdAt)),
    ]);

    const planByOrg = new Map<string, OrgPlan>();
    for (const row of subscriptionRows) {
      if (!planByOrg.has(row.organizationId)) {
        planByOrg.set(row.organizationId, {
          status: row.status,
          planCode: row.planCode,
          planName: row.planName,
          limits: row.limits,
        });
      }
    }

    const filteredOrgs = orgRows.filter((org) => {
      if (query.organizationId && org.id !== query.organizationId) return false;
      if (query.plan && planByOrg.get(org.id)?.planCode !== query.plan) {
        return false;
      }
      return true;
    });

    const fromDate = query.from
      ? new Date(`${query.from}T00:00:00.000Z`)
      : null;
    const toDate = query.to ? new Date(`${query.to}T23:59:59.999Z`) : null;
    const usageConditions = [];
    if (fromDate) usageConditions.push(gte(usageRecords.periodDate, fromDate));
    if (toDate) usageConditions.push(lte(usageRecords.periodDate, toDate));

    const orgIds = filteredOrgs.map((org) => org.id);
    const usageRows =
      orgIds.length === 0
        ? []
        : await this.db
            .select({
              organizationId: usageRecords.organizationId,
              storeId: usageRecords.storeId,
              apiRequests: usageRecords.apiRequests,
              aiRequests: usageRecords.aiRequests,
              aiTokens: usageRecords.aiTokens,
              workerJobs: usageRecords.workerJobs,
              webhookEvents: usageRecords.webhookEvents,
              storageBytes: usageRecords.storageBytes,
              isDemo: usageRecords.isDemo,
            })
            .from(usageRecords)
            .where(and(inArray(usageRecords.organizationId, orgIds), ...usageConditions));

    const storeIds = [
      ...new Set(
        usageRows
          .map((row) => row.storeId)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const storeRows =
      storeIds.length === 0
        ? []
        : await this.db
            .select({
              id: stores.id,
              name: stores.name,
              domain: stores.domain,
              status: stores.status,
            })
            .from(stores)
            .where(inArray(stores.id, storeIds));
    const storeById = new Map(storeRows.map((row) => [row.id, row]));

    const merchantMap = new Map<string, MerchantAgg>();
    for (const org of filteredOrgs) {
      merchantMap.set(org.id, {
        org,
        plan: planByOrg.get(org.id) ?? null,
        totals: emptyTotals(),
        recordCount: 0,
        demoRecords: 0,
        liveRecords: 0,
      });
    }

    const storeAggMap = new Map<string, StoreAgg>();
    const summaryTotals = emptyTotals();
    let summaryRecords = 0;
    let summaryDemo = 0;
    let summaryLive = 0;

    for (const row of usageRows) {
      const merchant = merchantMap.get(row.organizationId);
      if (!merchant) continue;
      const usage: UsageTotals = {
        apiRequests: row.apiRequests,
        aiUnits: row.aiRequests,
        aiTokens: row.aiTokens,
        webhookEvents: row.webhookEvents,
        workerJobs: row.workerJobs,
        storageBytes: row.storageBytes,
      };

      addUsage(merchant.totals, usage);
      merchant.recordCount += 1;
      if (row.isDemo) merchant.demoRecords += 1;
      else merchant.liveRecords += 1;

      addUsage(summaryTotals, usage);
      summaryRecords += 1;
      if (row.isDemo) summaryDemo += 1;
      else summaryLive += 1;

      const key = `${row.organizationId}:${row.storeId ?? 'none'}`;
      let storeAgg = storeAggMap.get(key);
      if (!storeAgg) {
        const store = row.storeId ? storeById.get(row.storeId) : null;
        storeAgg = {
          organizationId: row.organizationId,
          organizationName: merchant.org.name,
          storeId: row.storeId,
          storeName: store?.name ?? null,
          storeDomain: store?.domain ?? null,
          storeStatus: store?.status ?? null,
          totals: emptyTotals(),
          recordCount: 0,
          demoRecords: 0,
          liveRecords: 0,
        };
        storeAggMap.set(key, storeAgg);
      }
      addUsage(storeAgg.totals, usage);
      storeAgg.recordCount += 1;
      if (row.isDemo) storeAgg.demoRecords += 1;
      else storeAgg.liveRecords += 1;
    }

    const byMerchant: UsageMerchantRow[] = [...merchantMap.values()].map(
      ({ org, plan, totals, recordCount, demoRecords, liveRecords }) => {
        const usagePercent: UsagePercent = {
          apiRequests: percentOf(totals.apiRequests, plan?.limits.monthlyApiRequests),
          aiUnits: percentOf(totals.aiUnits, plan?.limits.monthlyAiUnits),
          storage: percentOf(
            totals.storageBytes / BYTES_PER_MB,
            plan?.limits.storageMb,
          ),
        };
        return {
          organizationId: org.id,
          organizationName: org.name,
          organizationSlug: org.slug,
          registrationStatus: org.registrationStatus,
          planCode: plan?.planCode ?? null,
          planName: plan?.planName ?? null,
          subscriptionStatus: plan?.status ?? null,
          planLimits: plan?.limits ?? null,
          totals,
          usagePercent,
          limitWarnings: buildWarnings(usagePercent),
          recordCount,
          demoRecords,
          liveRecords,
        };
      },
    );

    const byStore = [...storeAggMap.values()].sort((a, b) => {
      const orgCompare = a.organizationName.localeCompare(b.organizationName);
      if (orgCompare !== 0) return orgCompare;
      return (a.storeName ?? '').localeCompare(b.storeName ?? '');
    });

    const planAggMap = new Map<
      string,
      {
        planCode: string | null;
        planName: string;
        merchantCount: number;
        totals: UsageTotals;
        recordCount: number;
        demoRecords: number;
        liveRecords: number;
      }
    >();
    for (const merchant of byMerchant) {
      const key = merchant.planCode ?? '__none__';
      let agg = planAggMap.get(key);
      if (!agg) {
        agg = {
          planCode: merchant.planCode,
          planName: merchant.planName ?? 'No plan',
          merchantCount: 0,
          totals: emptyTotals(),
          recordCount: 0,
          demoRecords: 0,
          liveRecords: 0,
        };
        planAggMap.set(key, agg);
      }
      agg.merchantCount += 1;
      addUsage(agg.totals, merchant.totals);
      agg.recordCount += merchant.recordCount;
      agg.demoRecords += merchant.demoRecords;
      agg.liveRecords += merchant.liveRecords;
    }
    const byPlan: UsagePlanRow[] = planRows
      .map((plan) => planAggMap.get(plan.code))
      .filter((row): row is UsagePlanRow => Boolean(row));
    const noPlan = planAggMap.get('__none__');
    if (noPlan) byPlan.push(noPlan);

    return {
      generatedAt: new Date().toISOString(),
      range: { from: query.from ?? null, to: query.to ?? null },
      summary: {
        totals: summaryTotals,
        recordCount: summaryRecords,
        demoRecords: summaryDemo,
        liveRecords: summaryLive,
        hasDemoData: summaryDemo > 0,
      },
      byMerchant,
      byStore,
      byPlan,
      filters: {
        merchants: orgRows.map((org) => ({ id: org.id, name: org.name })),
        plans: planRows,
      },
    };
  }
}
