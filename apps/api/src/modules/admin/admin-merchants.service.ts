import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  auditLogs,
  desc,
  eq,
  ilike,
  inArray,
  integrationRequests,
  member,
  or,
  organization,
  sql,
  stores,
  subscriptionPlans,
  subscriptions,
  user as userTable,
  type Database,
} from '@aiem/database';
import type { AdminContext, MerchantRegistrationStatus, PlanLimits } from '@aiem/types';
import type {
  AdminMerchantListQuery,
  ReviewMerchantStatusInput,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

type MerchantAction = ReviewMerchantStatusInput['action'];

interface TransitionRule {
  from: MerchantRegistrationStatus[];
  to: MerchantRegistrationStatus;
  needsReason: boolean;
  auditAction: string;
}

const TRANSITIONS: Record<MerchantAction, TransitionRule> = {
  approve: {
    from: ['pending', 'approved'],
    to: 'active',
    needsReason: false,
    auditAction: 'merchant.approved',
  },
  reject: {
    from: ['pending', 'approved'],
    to: 'rejected',
    needsReason: true,
    auditAction: 'merchant.rejected',
  },
  suspend: {
    from: ['active', 'approved'],
    to: 'suspended',
    needsReason: true,
    auditAction: 'merchant.suspended',
  },
  reactivate: {
    from: ['suspended'],
    to: 'active',
    needsReason: false,
    auditAction: 'merchant.reactivated',
  },
};

const COUNT = sql<number>`count(*)::int`;

export interface MerchantListItem {
  id: string;
  name: string;
  slug: string | null;
  registrationStatus: MerchantRegistrationStatus;
  businessEmail: string | null;
  country: string | null;
  createdAt: string;
  ownerEmail: string | null;
  ownerName: string | null;
  planCode: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  storeCount: number;
}

export interface MerchantListResult {
  items: MerchantListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    plans: Array<{ code: string; name: string }>;
  };
}

export interface MerchantDetail {
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: MerchantRegistrationStatus;
    rejectionReason: string | null;
    businessEmail: string | null;
    websiteUrl: string | null;
    country: string | null;
    adminNotes: string | null;
    reviewedByUserId: string | null;
    reviewedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  members: Array<{
    id: string;
    userId: string;
    name: string;
    email: string;
    role: string;
    createdAt: string;
  }>;
  stores: Array<{
    id: string;
    name: string;
    platform: string;
    domain: string;
    status: string;
    lastSyncedAt: string | null;
    lastErrorMessage: string | null;
    createdAt: string;
  }>;
  subscription: {
    id: string;
    planId: string;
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
  integrationRequests: Array<{
    id: string;
    platform: string;
    title: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

@Injectable()
export class AdminMerchantsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(query: AdminMerchantListQuery): Promise<MerchantListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(organization.name, term),
          ilike(organization.slug, term),
          ilike(organization.businessEmail, term),
          sql`exists (select 1 from member m inner join "user" u on u.id = m.user_id where m.organization_id = ${organization.id} and u.email ilike ${term})`,
        ),
      );
    }
    if (query.status) {
      conditions.push(eq(organization.registrationStatus, query.status));
    }
    if (query.plan) {
      conditions.push(
        sql`exists (select 1 from subscriptions s inner join subscription_plans p on p.id = s.plan_id where s.organization_id = ${organization.id} and p.code = ${query.plan})`,
      );
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, orgRows, planRows] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(organization)
        .where(where)
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          registrationStatus: organization.registrationStatus,
          businessEmail: organization.businessEmail,
          country: organization.country,
          createdAt: organization.createdAt,
        })
        .from(organization)
        .where(where)
        .orderBy(desc(organization.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      this.db
        .select({ code: subscriptionPlans.code, name: subscriptionPlans.name })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true))
        .orderBy(subscriptionPlans.monthlyPriceCents),
    ]);

    const ids = orgRows.map((row) => row.id);
    const [ownerRows, subscriptionRows, storeCountRows] = await Promise.all([
      ids.length === 0
        ? Promise.resolve([])
        : this.db
            .select({
              organizationId: member.organizationId,
              role: member.role,
              email: userTable.email,
              name: userTable.name,
              createdAt: member.createdAt,
            })
            .from(member)
            .innerJoin(userTable, eq(member.userId, userTable.id))
            .where(inArray(member.organizationId, ids))
            .orderBy(member.createdAt),
      ids.length === 0
        ? Promise.resolve([])
        : this.db
            .select({
              organizationId: subscriptions.organizationId,
              status: subscriptions.status,
              planCode: subscriptionPlans.code,
              planName: subscriptionPlans.name,
              createdAt: subscriptions.createdAt,
            })
            .from(subscriptions)
            .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
            .where(inArray(subscriptions.organizationId, ids))
            .orderBy(desc(subscriptions.createdAt)),
      ids.length === 0
        ? Promise.resolve([])
        : this.db
            .select({ organizationId: stores.organizationId, count: COUNT })
            .from(stores)
            .where(inArray(stores.organizationId, ids))
            .groupBy(stores.organizationId),
    ]);

    const ownerByOrg = new Map<string, (typeof ownerRows)[number]>();
    for (const row of ownerRows) {
      const current = ownerByOrg.get(row.organizationId);
      if (!current || (row.role === 'owner' && current.role !== 'owner')) {
        ownerByOrg.set(row.organizationId, row);
      }
    }
    const planByOrg = new Map<string, (typeof subscriptionRows)[number]>();
    for (const row of subscriptionRows) {
      if (!planByOrg.has(row.organizationId)) {
        planByOrg.set(row.organizationId, row);
      }
    }
    const storeCountByOrg = new Map(
      storeCountRows.map((row) => [row.organizationId, row.count]),
    );

    const items: MerchantListItem[] = orgRows.map((row) => {
      const owner = ownerByOrg.get(row.id);
      const plan = planByOrg.get(row.id);
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        registrationStatus: row.registrationStatus,
        businessEmail: row.businessEmail,
        country: row.country,
        createdAt: row.createdAt.toISOString(),
        ownerEmail: owner?.email ?? null,
        ownerName: owner?.name ?? null,
        planCode: plan?.planCode ?? null,
        planName: plan?.planName ?? null,
        subscriptionStatus: plan?.status ?? null,
        storeCount: storeCountByOrg.get(row.id) ?? 0,
      };
    });

    return {
      items,
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        statuses: [
          'pending',
          'approved',
          'active',
          'suspended',
          'rejected',
          'deactivated',
        ],
        plans: planRows,
      },
    };
  }

  async get(id: string): Promise<MerchantDetail> {
    const orgRows = await this.db
      .select()
      .from(organization)
      .where(eq(organization.id, id))
      .limit(1);
    const org = orgRows[0];
    if (!org) {
      throw new NotFoundException('Merchant not found');
    }

    const [
      memberRows,
      storeRows,
      subscriptionRows,
      requestRows,
      auditRows,
    ] = await Promise.all([
      this.db
        .select({
          id: member.id,
          userId: member.userId,
          name: userTable.name,
          email: userTable.email,
          role: member.role,
          createdAt: member.createdAt,
        })
        .from(member)
        .innerJoin(userTable, eq(member.userId, userTable.id))
        .where(eq(member.organizationId, id))
        .orderBy(member.createdAt),
      this.db
        .select({
          id: stores.id,
          name: stores.name,
          platform: stores.platform,
          domain: stores.domain,
          status: stores.status,
          lastSyncedAt: stores.lastSyncedAt,
          lastErrorMessage: stores.lastErrorMessage,
          createdAt: stores.createdAt,
        })
        .from(stores)
        .where(eq(stores.organizationId, id))
        .orderBy(desc(stores.createdAt)),
      this.db
        .select({
          id: subscriptions.id,
          planId: subscriptions.planId,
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
        .where(eq(subscriptions.organizationId, id))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1),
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
        .where(eq(integrationRequests.organizationId, id))
        .orderBy(desc(integrationRequests.createdAt))
        .limit(20),
      this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorRole: auditLogs.actorRole,
          actorEmail: userTable.email,
          ipAddress: auditLogs.ipAddress,
          metadata: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(userTable, eq(auditLogs.actorUserId, userTable.id))
        .where(
          or(
            eq(auditLogs.organizationId, id),
            and(
              eq(auditLogs.resourceType, 'organization'),
              eq(auditLogs.resourceId, id),
            ),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    const subscription = subscriptionRows[0];

    return {
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        registrationStatus: org.registrationStatus,
        rejectionReason: org.rejectionReason,
        businessEmail: org.businessEmail,
        websiteUrl: org.websiteUrl,
        country: org.country,
        adminNotes: org.adminNotes,
        reviewedByUserId: org.reviewedByUserId,
        reviewedAt: org.reviewedAt?.toISOString() ?? null,
        createdAt: org.createdAt.toISOString(),
        updatedAt: org.updatedAt.toISOString(),
      },
      members: memberRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      stores: storeRows.map((row) => ({
        ...row,
        lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      subscription: subscription
        ? {
            id: subscription.id,
            planId: subscription.planId,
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
      integrationRequests: requestRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      auditLogs: auditRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async updateStatus(params: {
    id: string;
    input: ReviewMerchantStatusInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, input, admin, ipAddress } = params;
    const rule = TRANSITIONS[input.action];
    const reason = input.reason?.trim() || null;

    if (rule.needsReason && !reason) {
      throw new BadRequestException(
        `A reason is required to ${input.action} a merchant`,
      );
    }

    const existing = await this.db
      .select({
        id: organization.id,
        name: organization.name,
        registrationStatus: organization.registrationStatus,
        rejectionReason: organization.rejectionReason,
        adminNotes: organization.adminNotes,
      })
      .from(organization)
      .where(eq(organization.id, id))
      .limit(1);

    const target = existing[0];
    if (!target) {
      throw new NotFoundException('Merchant not found');
    }
    if (!rule.from.includes(target.registrationStatus)) {
      throw new BadRequestException(
        `Cannot ${input.action} a merchant with status "${target.registrationStatus}"`,
      );
    }

    const now = new Date();
    const updated = await this.db
      .update(organization)
      .set({
        registrationStatus: rule.to,
        reviewedByUserId: admin.userId,
        reviewedAt: now,
        rejectionReason: input.action === 'reject' ? reason : null,
        adminNotes: input.notes?.trim() || target.adminNotes,
        updatedAt: now,
      })
      .where(eq(organization.id, id))
      .returning({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        registrationStatus: organization.registrationStatus,
        rejectionReason: organization.rejectionReason,
        adminNotes: organization.adminNotes,
        reviewedAt: organization.reviewedAt,
        updatedAt: organization.updatedAt,
      });

    await this.audit.record({
      actor: admin,
      action: rule.auditAction,
      resourceType: 'organization',
      resourceId: id,
      ipAddress,
      metadata: {
        previous: { registrationStatus: target.registrationStatus },
        next: { registrationStatus: rule.to },
        reason,
      },
    });

    const row = updated[0];
    return {
      ...row,
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
