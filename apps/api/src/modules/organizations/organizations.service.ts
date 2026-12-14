import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  auditLogs,
  eq,
  member,
  organization,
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
