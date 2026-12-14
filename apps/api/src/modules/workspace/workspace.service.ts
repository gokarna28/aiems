import { Inject, Injectable } from '@nestjs/common';
import {
  desc,
  eq,
  integrationRequests,
  organization,
  stores,
  subscriptionPlans,
  subscriptions,
  type Database,
} from '@aiem/database';
import type { PlanLimits, TenantContext } from '@aiem/types';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

export interface WorkspaceSummary {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  } | null;
  subscription: {
    status: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string;
    plan: {
      code: string;
      name: string;
      monthlyPriceCents: number;
      limits: PlanLimits;
    };
  } | null;
  stores: Array<{
    id: string;
    name: string;
    platform: string;
    domain: string;
    status: string;
    lastSyncedAt: string | null;
    lastErrorMessage: string | null;
  }>;
  integrationRequests: Array<{
    id: string;
    platform: string;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
}

@Injectable()
export class WorkspaceService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async getSummary(ctx: TenantContext): Promise<WorkspaceSummary> {
    const [orgRows, subscriptionRows, storeRows, requestRows] =
      await Promise.all([
        this.db
          .select({
            id: organization.id,
            name: organization.name,
            slug: organization.slug,
            registrationStatus: organization.registrationStatus,
          })
          .from(organization)
          .where(eq(organization.id, ctx.organizationId))
          .limit(1),
        this.db
          .select({
            status: subscriptions.status,
            trialEndsAt: subscriptions.trialEndsAt,
            currentPeriodEnd: subscriptions.currentPeriodEnd,
            planCode: subscriptionPlans.code,
            planName: subscriptionPlans.name,
            planPriceCents: subscriptionPlans.monthlyPriceCents,
            planLimits: subscriptionPlans.limitsJson,
          })
          .from(subscriptions)
          .innerJoin(
            subscriptionPlans,
            eq(subscriptions.planId, subscriptionPlans.id),
          )
          .where(eq(subscriptions.organizationId, ctx.organizationId))
          .orderBy(desc(subscriptions.createdAt))
          .limit(1),
        this.db
          .select({
            id: stores.id,
            name: stores.name,
            platform: stores.platform,
            domain: stores.domain,
            status: stores.status,
            lastSyncedAt: stores.lastSyncedAt,
            lastErrorMessage: stores.lastErrorMessage,
          })
          .from(stores)
          .where(eq(stores.organizationId, ctx.organizationId))
          .orderBy(desc(stores.createdAt)),
        this.db
          .select({
            id: integrationRequests.id,
            platform: integrationRequests.platform,
            title: integrationRequests.title,
            status: integrationRequests.status,
            createdAt: integrationRequests.createdAt,
            updatedAt: integrationRequests.updatedAt,
          })
          .from(integrationRequests)
          .where(eq(integrationRequests.organizationId, ctx.organizationId))
          .orderBy(desc(integrationRequests.createdAt))
          .limit(10),
      ]);

    const subscription = subscriptionRows[0];

    return {
      organization: orgRows[0] ?? null,
      subscription: subscription
        ? {
            status: subscription.status,
            trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
            plan: {
              code: subscription.planCode,
              name: subscription.planName,
              monthlyPriceCents: subscription.planPriceCents,
              limits: subscription.planLimits,
            },
          }
        : null,
      stores: storeRows.map((store) => ({
        ...store,
        lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
      })),
      integrationRequests: requestRows.map((request) => ({
        ...request,
        createdAt: request.createdAt.toISOString(),
        updatedAt: request.updatedAt.toISOString(),
      })),
    };
  }
}
