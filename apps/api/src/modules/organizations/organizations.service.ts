import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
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
  private readonly logger = new Logger(OrganizationsService.name);

  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  private async resolveFreePlanId(): Promise<string> {
    const rows = await this.db
      .select({
        id: subscriptionPlans.id,
        isActive: subscriptionPlans.isActive,
      })
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.code, 'free'))
      .limit(1);

    const plan = rows[0];
    if (!plan) {
      this.logger.error(
        'Free subscription plan is missing. Organization creation is blocked.',
      );
      throw new ServiceUnavailableException(
        'Free plan is not available. Contact support.',
      );
    }
    if (!plan.isActive) {
      this.logger.error(
        'Free subscription plan is inactive. Organization creation is blocked.',
      );
      throw new ServiceUnavailableException(
        'Free plan is not available. Contact support.',
      );
    }
    return plan.id;
  }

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

    const planId = await this.resolveFreePlanId();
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

      await tx.insert(subscriptions).values({
        organizationId: orgId,
        planId,
        status: 'active',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      });

      await tx.insert(auditLogs).values({
        organizationId: orgId,
        actorType: 'user',
        actorUserId: userId,
        action: 'organization.created',
        resourceType: 'organization',
        resourceId: orgId,
        metadataJson: { slug: input.slug, planAssigned: 'free' },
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
