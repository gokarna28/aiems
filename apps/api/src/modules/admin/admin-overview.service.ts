import { Inject, Injectable } from '@nestjs/common';
import {
  auditLogs,
  desc,
  eq,
  gte,
  inArray,
  integrationRequests,
  member,
  organization,
  sql,
  stores,
  subscriptions,
  supportTickets,
  usageRecords,
  user as userTable,
  type Database,
} from '@aiem/database';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

export interface StatusCount {
  key: string;
  count: number;
}

export interface AdminOverview {
  generatedAt: string;
  merchants: {
    total: number;
    newLast7Days: number;
    newLast30Days: number;
    byStatus: StatusCount[];
  };
  stores: {
    total: number;
    byStatus: StatusCount[];
    byPlatform: StatusCount[];
  };
  subscriptions: {
    total: number;
    byStatus: StatusCount[];
  };
  support: {
    open: number;
    byStatus: StatusCount[];
  };
  integrationRequests: {
    open: number;
    byStatus: StatusCount[];
  };
  recentMerchants: Array<{
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
    businessEmail: string | null;
    createdAt: string;
    ownerEmail: string | null;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    actorType: string;
    actorRole: string | null;
    createdAt: string;
    resourceType: string;
  }>;
  failingStores: Array<{
    id: string;
    name: string;
    domain: string;
    lastErrorMessage: string | null;
  }>;
  demoUsage: {
    hasDemoData: boolean;
    apiRequests: number;
    aiRequests: number;
    webhookEvents: number;
    workerJobs: number;
  };
}

const COUNT = sql<number>`count(*)::int`;

@Injectable()
export class AdminOverviewService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async getOverview(): Promise<AdminOverview> {
    const [
      merchantStatus,
      merchantNew7,
      merchantNew30,
      storeStatus,
      storePlatform,
      subscriptionStatus,
      ticketStatus,
      requestStatus,
      recentMerchantRows,
      recentActivityRows,
      failingStoreRows,
      demoUsageRows,
    ] = await Promise.all([
      this.db
        .select({ key: organization.registrationStatus, count: COUNT })
        .from(organization)
        .groupBy(organization.registrationStatus),
      this.db
        .select({ value: COUNT })
        .from(organization)
        .where(gte(organization.createdAt, daysAgo(7)))
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({ value: COUNT })
        .from(organization)
        .where(gte(organization.createdAt, daysAgo(30)))
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({ key: stores.status, count: COUNT })
        .from(stores)
        .groupBy(stores.status),
      this.db
        .select({ key: stores.platform, count: COUNT })
        .from(stores)
        .groupBy(stores.platform),
      this.db
        .select({ key: subscriptions.status, count: COUNT })
        .from(subscriptions)
        .groupBy(subscriptions.status),
      this.db
        .select({ key: supportTickets.status, count: COUNT })
        .from(supportTickets)
        .groupBy(supportTickets.status),
      this.db
        .select({ key: integrationRequests.status, count: COUNT })
        .from(integrationRequests)
        .groupBy(integrationRequests.status),
      this.db
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          registrationStatus: organization.registrationStatus,
          businessEmail: organization.businessEmail,
          createdAt: organization.createdAt,
        })
        .from(organization)
        .orderBy(desc(organization.createdAt))
        .limit(6),
      this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorType: auditLogs.actorType,
          actorRole: auditLogs.actorRole,
          resourceType: auditLogs.resourceType,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(8),
      this.db
        .select({
          id: stores.id,
          name: stores.name,
          domain: stores.domain,
          lastErrorMessage: stores.lastErrorMessage,
        })
        .from(stores)
        .where(eq(stores.status, 'error'))
        .orderBy(desc(stores.updatedAt))
        .limit(5),
      this.db
        .select({
          apiRequests: sql<number>`coalesce(sum(${usageRecords.apiRequests}), 0)::int`,
          aiRequests: sql<number>`coalesce(sum(${usageRecords.aiRequests}), 0)::int`,
          webhookEvents: sql<number>`coalesce(sum(${usageRecords.webhookEvents}), 0)::int`,
          workerJobs: sql<number>`coalesce(sum(${usageRecords.workerJobs}), 0)::int`,
          demoRows: sql<number>`count(*) filter (where ${usageRecords.isDemo})::int`,
        })
        .from(usageRecords),
    ]);

    const ownerEmails = await this.ownerEmails(
      recentMerchantRows.map((row) => row.id),
    );

    const demoUsage = demoUsageRows[0];
    const sumWhere = (rows: StatusCount[], keys: string[]): number =>
      rows
        .filter((row) => keys.includes(row.key))
        .reduce((sum, row) => sum + row.count, 0);

    return {
      generatedAt: new Date().toISOString(),
      merchants: {
        total: merchantStatus.reduce((sum, row) => sum + row.count, 0),
        newLast7Days: merchantNew7,
        newLast30Days: merchantNew30,
        byStatus: merchantStatus,
      },
      stores: {
        total: storeStatus.reduce((sum, row) => sum + row.count, 0),
        byStatus: storeStatus,
        byPlatform: storePlatform,
      },
      subscriptions: {
        total: subscriptionStatus.reduce((sum, row) => sum + row.count, 0),
        byStatus: subscriptionStatus,
      },
      support: {
        open: sumWhere(ticketStatus, [
          'open',
          'in_progress',
          'waiting_for_response',
        ]),
        byStatus: ticketStatus,
      },
      integrationRequests: {
        open: sumWhere(requestStatus, [
          'new',
          'under_review',
          'in_progress',
          'waiting_for_merchant',
        ]),
        byStatus: requestStatus,
      },
      recentMerchants: recentMerchantRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        ownerEmail: ownerEmails.get(row.id) ?? null,
      })),
      recentActivity: recentActivityRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      failingStores: failingStoreRows,
      demoUsage: {
        hasDemoData: (demoUsage?.demoRows ?? 0) > 0,
        apiRequests: demoUsage?.apiRequests ?? 0,
        aiRequests: demoUsage?.aiRequests ?? 0,
        webhookEvents: demoUsage?.webhookEvents ?? 0,
        workerJobs: demoUsage?.workerJobs ?? 0,
      },
    };
  }

  private async ownerEmails(orgIds: string[]): Promise<Map<string, string>> {
    if (orgIds.length === 0) return new Map();
    const rows = await this.db
      .select({
        organizationId: member.organizationId,
        email: userTable.email,
      })
      .from(member)
      .innerJoin(userTable, eq(member.userId, userTable.id))
      .where(inArray(member.organizationId, orgIds));

    const map = new Map<string, string>();
    for (const row of rows) {
      if (!map.has(row.organizationId)) {
        map.set(row.organizationId, row.email);
      }
    }
    return map;
  }
}
