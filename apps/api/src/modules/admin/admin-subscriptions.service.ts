import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  desc,
  eq,
  ilike,
  inArray,
  member,
  or,
  organization,
  sql,
  subscriptionPlans,
  subscriptions,
  user as userTable,
  type Database,
} from '@aiem/database';
import type {
  AdminContext,
  PlanLimits,
  SubscriptionStatus,
} from '@aiem/types';
import type {
  AdminSubscriptionListQuery,
  AssignSubscriptionInput,
  UpdateAdminSubscriptionInput,
  UpdateSubscriptionPlanInput,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PERIOD_DAYS = 30;
const DEFAULT_TRIAL_DAYS = 14;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * DAY_MS);
}

const COUNT = sql<number>`count(*)::int`;

export interface SubscriptionListItem {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  ownerEmail: string | null;
  planId: string;
  planCode: string;
  planName: string;
  monthlyPriceCents: number;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelledAt: string | null;
  createdAt: string;
}

export interface SubscriptionListResult {
  items: SubscriptionListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: string[];
    plans: Array<{ code: string; name: string }>;
  };
}

export interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string;
  monthlyPriceCents: number;
  limits: PlanLimits;
  isActive: boolean;
  subscriberCount: number;
  updatedAt: string;
}

@Injectable()
export class AdminSubscriptionsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(query: AdminSubscriptionListQuery): Promise<SubscriptionListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(organization.name, term),
          ilike(organization.slug, term),
          sql`exists (select 1 from member m inner join "user" u on u.id = m.user_id where m.organization_id = ${organization.id} and u.email ilike ${term})`,
        ),
      );
    }
    if (query.status) {
      conditions.push(eq(subscriptions.status, query.status));
    }
    if (query.plan) {
      conditions.push(eq(subscriptionPlans.code, query.plan));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const baseFrom = this.db
      .select({
        id: subscriptions.id,
        organizationId: subscriptions.organizationId,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        planId: subscriptions.planId,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
        monthlyPriceCents: subscriptionPlans.monthlyPriceCents,
        status: subscriptions.status,
        trialEndsAt: subscriptions.trialEndsAt,
        currentPeriodStart: subscriptions.currentPeriodStart,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelledAt: subscriptions.cancelledAt,
        createdAt: subscriptions.createdAt,
      })
      .from(subscriptions)
      .innerJoin(organization, eq(subscriptions.organizationId, organization.id))
      .innerJoin(
        subscriptionPlans,
        eq(subscriptions.planId, subscriptionPlans.id),
      );

    const countQuery = this.db
      .select({ value: COUNT })
      .from(subscriptions)
      .innerJoin(organization, eq(subscriptions.organizationId, organization.id))
      .innerJoin(
        subscriptionPlans,
        eq(subscriptions.planId, subscriptionPlans.id),
      );

    const [totalRows, rows, planRows] = await Promise.all([
      (where ? countQuery.where(where) : countQuery).then(
        (result) => result[0]?.value ?? 0,
      ),
      (where ? baseFrom.where(where) : baseFrom)
        .orderBy(desc(subscriptions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db
        .select({ code: subscriptionPlans.code, name: subscriptionPlans.name })
        .from(subscriptionPlans)
        .orderBy(subscriptionPlans.monthlyPriceCents),
    ]);

    const orgIds = rows.map((row) => row.organizationId);
    const ownerRows =
      orgIds.length === 0
        ? []
        : await this.db
            .select({
              organizationId: member.organizationId,
              role: member.role,
              email: userTable.email,
              createdAt: member.createdAt,
            })
            .from(member)
            .innerJoin(userTable, eq(member.userId, userTable.id))
            .where(inArray(member.organizationId, orgIds))
            .orderBy(member.createdAt);

    const ownerByOrg = new Map<string, (typeof ownerRows)[number]>();
    for (const row of ownerRows) {
      const current = ownerByOrg.get(row.organizationId);
      if (!current || (row.role === 'owner' && current.role !== 'owner')) {
        ownerByOrg.set(row.organizationId, row);
      }
    }

    const items: SubscriptionListItem[] = rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      organizationSlug: row.organizationSlug,
      ownerEmail: ownerByOrg.get(row.organizationId)?.email ?? null,
      planId: row.planId,
      planCode: row.planCode,
      planName: row.planName,
      monthlyPriceCents: row.monthlyPriceCents,
      status: row.status,
      trialEndsAt: row.trialEndsAt?.toISOString() ?? null,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      items,
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        statuses: ['trial', 'active', 'past_due', 'expired', 'cancelled'],
        plans: planRows,
      },
    };
  }

  async listPlans(): Promise<PlanRow[]> {
    const [planRows, countRows] = await Promise.all([
      this.db
        .select()
        .from(subscriptionPlans)
        .orderBy(subscriptionPlans.monthlyPriceCents),
      this.db
        .select({ planId: subscriptions.planId, count: COUNT })
        .from(subscriptions)
        .where(inArray(subscriptions.status, ['active', 'trial']))
        .groupBy(subscriptions.planId),
    ]);
    const counts = new Map(countRows.map((row) => [row.planId, row.count]));
    return planRows.map((plan) => ({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      monthlyPriceCents: plan.monthlyPriceCents,
      limits: plan.limitsJson,
      isActive: plan.isActive,
      subscriberCount: counts.get(plan.id) ?? 0,
      updatedAt: plan.updatedAt.toISOString(),
    }));
  }

  async assign(
    input: AssignSubscriptionInput,
    admin: AdminContext,
    ipAddress?: string,
  ) {
    const [orgRows, planRows, activeRows] = await Promise.all([
      this.db
        .select({ id: organization.id, name: organization.name })
        .from(organization)
        .where(eq(organization.id, input.organizationId))
        .limit(1),
      this.db
        .select()
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, input.planId))
        .limit(1),
      this.db
        .select({ id: subscriptions.id, status: subscriptions.status })
        .from(subscriptions)
        .where(
          and(
            eq(subscriptions.organizationId, input.organizationId),
            inArray(subscriptions.status, ['active', 'trial']),
          ),
        )
        .limit(1),
    ]);

    const org = orgRows[0];
    if (!org) {
      throw new NotFoundException('Merchant not found');
    }
    const plan = planRows[0];
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }
    if (activeRows.length > 0) {
      throw new BadRequestException(
        'Merchant already has an active or trial subscription. Change it instead.',
      );
    }
    if (input.status === 'trial' && !plan.isActive) {
      throw new BadRequestException('Cannot start a trial on an inactive plan');
    }

    const now = new Date();
    const trialDays = input.trialDays ?? DEFAULT_TRIAL_DAYS;
    const trialEndsAt =
      input.status === 'trial' ? daysFromNow(trialDays) : null;
    const periodEnd = trialEndsAt ?? daysFromNow(DEFAULT_PERIOD_DAYS);

    const inserted = await this.db
      .insert(subscriptions)
      .values({
        organizationId: input.organizationId,
        planId: plan.id,
        status: input.status,
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelledAt: input.status === 'cancelled' ? now : null,
      })
      .returning();

    const row = inserted[0];

    await this.audit.record({
      actor: admin,
      action: 'subscription.assigned',
      resourceType: 'subscription',
      resourceId: row.id,
      organizationId: org.id,
      ipAddress,
      metadata: {
        organizationId: org.id,
        organizationName: org.name,
        previous: null,
        next: {
          planCode: plan.code,
          planName: plan.name,
          status: row.status,
          trialDays: row.status === 'trial' ? trialDays : null,
        },
      },
    });

    return this.serialize(row);
  }

  async update(
    id: string,
    input: UpdateAdminSubscriptionInput,
    admin: AdminContext,
    ipAddress?: string,
  ) {
    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Subscription not found');
    }
    const rows = await this.db
      .select({
        id: subscriptions.id,
        organizationId: subscriptions.organizationId,
        planId: subscriptions.planId,
        status: subscriptions.status,
        trialEndsAt: subscriptions.trialEndsAt,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelledAt: subscriptions.cancelledAt,
        planCode: subscriptionPlans.code,
        planName: subscriptionPlans.name,
      })
      .from(subscriptions)
      .innerJoin(
        subscriptionPlans,
        eq(subscriptions.planId, subscriptionPlans.id),
      )
      .where(eq(subscriptions.id, id))
      .limit(1);
    const current = rows[0];
    if (!current) {
      throw new NotFoundException('Subscription not found');
    }

    const patch: Partial<typeof subscriptions.$inferInsert> = {};
    const nextPlan = { code: current.planCode, name: current.planName };

    if (input.planId !== undefined) {
      const planRows = await this.db
        .select({ id: subscriptionPlans.id, code: subscriptionPlans.code, name: subscriptionPlans.name, isActive: subscriptionPlans.isActive })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.id, input.planId))
        .limit(1);
      const plan = planRows[0];
      if (!plan) {
        throw new NotFoundException('Plan not found');
      }
      nextPlan.code = plan.code;
      nextPlan.name = plan.name;
      patch.planId = plan.id;
      if (
        plan.isActive === false &&
        (input.status ?? current.status) === 'trial'
      ) {
        throw new BadRequestException('Cannot run a trial on an inactive plan');
      }
    }

    const now = new Date();
    let trialDays: number | null = null;
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'cancelled') {
        patch.cancelledAt = now;
      } else {
        patch.cancelledAt = null;
      }
      if (input.status === 'trial') {
        trialDays = input.trialDays ?? DEFAULT_TRIAL_DAYS;
        const trialEnd = daysFromNow(trialDays);
        patch.trialEndsAt = trialEnd;
        patch.currentPeriodStart = now;
        patch.currentPeriodEnd = trialEnd;
      } else if (input.status === 'active' && current.status !== 'active') {
        patch.trialEndsAt = null;
        patch.currentPeriodStart = now;
        patch.currentPeriodEnd = daysFromNow(DEFAULT_PERIOD_DAYS);
      }
    }

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('No changes supplied');
    }
    patch.updatedAt = now;

    const updated = await this.db
      .update(subscriptions)
      .set(patch)
      .where(eq(subscriptions.id, id))
      .returning();
    const row = updated[0];

    await this.audit.record({
      actor: admin,
      action: 'subscription.updated',
      resourceType: 'subscription',
      resourceId: id,
      organizationId: current.organizationId,
      ipAddress,
      metadata: {
        organizationId: current.organizationId,
        previous: {
          planCode: current.planCode,
          planName: current.planName,
          status: current.status,
          currentPeriodEnd: current.currentPeriodEnd.toISOString(),
        },
        next: {
          planCode: nextPlan.code,
          planName: nextPlan.name,
          status: row.status,
          currentPeriodEnd: row.currentPeriodEnd.toISOString(),
          trialDays,
        },
      },
    });

    return this.serialize(row);
  }

  async updatePlan(
    code: string,
    input: UpdateSubscriptionPlanInput,
    admin: AdminContext,
    ipAddress?: string,
  ) {
    const rows = await this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, code as typeof subscriptionPlans.$inferSelect['code']))
      .limit(1);
    const plan = rows[0];
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }

    const patch: Partial<typeof subscriptionPlans.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.monthlyPriceCents !== undefined) {
      patch.monthlyPriceCents = input.monthlyPriceCents;
    }
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.limits !== undefined) patch.limitsJson = input.limits;
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('No changes supplied');
    }
    patch.updatedAt = new Date();

    const updated = await this.db
      .update(subscriptionPlans)
      .set(patch)
      .where(eq(subscriptionPlans.id, plan.id))
      .returning();
    const row = updated[0];

    await this.audit.record({
      actor: admin,
      action: 'subscription.plan.updated',
      resourceType: 'subscription_plan',
      resourceId: plan.id,
      ipAddress,
      metadata: {
        previous: {
          name: plan.name,
          description: plan.description,
          monthlyPriceCents: plan.monthlyPriceCents,
          isActive: plan.isActive,
          limits: plan.limitsJson,
        },
        next: patch,
      },
    });

    return {
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      monthlyPriceCents: row.monthlyPriceCents,
      limits: row.limitsJson,
      isActive: row.isActive,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private serialize(row: typeof subscriptions.$inferSelect) {
    return {
      id: row.id,
      organizationId: row.organizationId,
      planId: row.planId,
      status: row.status,
      trialEndsAt: row.trialEndsAt?.toISOString() ?? null,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
