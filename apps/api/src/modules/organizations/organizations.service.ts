import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  auditLogs,
  eq,
  member,
  organization,
  subscriptionPlans,
  subscriptions,
  type Database,
} from '@aiem/database';
import type { CreateOrganizationInput } from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

@Injectable()
export class OrganizationsService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async listForUser(userId: string) {
    return this.db
      .select({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        role: member.role,
        createdAt: organization.createdAt,
      })
      .from(member)
      .innerJoin(organization, eq(member.organizationId, organization.id))
      .where(eq(member.userId, userId));
  }

  async createOrganization(userId: string, input: CreateOrganizationInput) {
    const existing = await this.db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, input.slug))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException('Organization slug already exists');
    }

    const orgId = randomUUID();
    const memberId = randomUUID();

    const freePlanRows = await this.db
      .select({ id: subscriptionPlans.id })
      .from(subscriptionPlans)
      .where(
        and(
          eq(subscriptionPlans.code, 'free'),
          eq(subscriptionPlans.isActive, true),
        ),
      )
      .limit(1);
    let planId = freePlanRows[0]?.id;
    if (!planId) {
      const fallback = await this.db
        .select({ id: subscriptionPlans.id })
        .from(subscriptionPlans)
        .where(eq(subscriptionPlans.isActive, true))
        .orderBy(asc(subscriptionPlans.monthlyPriceCents))
        .limit(1);
      planId = fallback[0]?.id;
    }
    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    await this.db.transaction(async (tx) => {
      await tx.insert(organization).values({
        id: orgId,
        name: input.name,
        slug: input.slug,
      });

      await tx.insert(member).values({
        id: memberId,
        organizationId: orgId,
        userId,
        role: 'owner',
      });

      if (planId) {
        await tx.insert(subscriptions).values({
          organizationId: orgId,
          planId,
          status: 'active',
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
        });
      }

      await tx.insert(auditLogs).values({
        organizationId: orgId,
        actorType: 'user',
        actorUserId: userId,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: orgId,
        metadataJson: { slug: input.slug },
      });
    });

    return {
      id: orgId,
      name: input.name,
      slug: input.slug,
      role: 'owner' as const,
    };
  }
}
