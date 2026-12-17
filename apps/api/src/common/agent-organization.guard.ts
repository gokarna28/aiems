import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { and, eq, member, type Database } from '@aiem/database';
import type { AuthInstance } from '@aiem/auth';
import type { MemberRole } from '@aiem/types';
import { BETTER_AUTH, DRIZZLE_DB } from './infrastructure.module';
import type { AuthenticatedRequest } from './request.utils';

/**
 * Organization resolver for agent endpoints only. It never falls back to the
 * first membership. Context must come from the authenticated session and a
 * verified membership, or from an explicit header verified against memberships.
 */
@Injectable()
export class AgentOrganizationGuard implements CanActivate {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: AuthInstance,
    @Inject(DRIZZLE_DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(key, value);
      else if (Array.isArray(value) && value.length > 0) {
        headers.set(key, value.join(', '));
      }
    }

    const sessionResult = await this.auth.api.getSession({ headers });
    const userId = sessionResult?.user?.id;
    if (!userId) {
      throw new UnauthorizedException({
        code: 'unauthenticated',
        message: 'Authentication required.',
      });
    }
    req.userId = userId;

    const rawHeaderOrg = req.headers['x-organization-id'];
    const headerOrg =
      typeof rawHeaderOrg === 'string' && rawHeaderOrg.trim()
        ? rawHeaderOrg.trim()
        : null;
    const sessionActiveRaw = (
      sessionResult.session as { activeOrganizationId?: string | null }
    )?.activeOrganizationId;
    const sessionActiveOrg =
      typeof sessionActiveRaw === 'string' && sessionActiveRaw.trim()
        ? sessionActiveRaw.trim()
        : null;

    if (headerOrg && sessionActiveOrg && headerOrg !== sessionActiveOrg) {
      throw new BadRequestException({
        code: 'organization_context_ambiguous',
        message: 'Organization context is ambiguous.',
      });
    }

    const requestedOrgId = headerOrg ?? sessionActiveOrg;
    if (!requestedOrgId) {
      const memberships = await this.db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(eq(member.userId, userId));
      if (memberships.length > 1) {
        throw new BadRequestException({
          code: 'organization_context_ambiguous',
          message: 'Organization context is ambiguous.',
        });
      }
      throw new ForbiddenException({
        code: 'organization_membership_invalid',
        message: 'Organization membership is required.',
      });
    }

    const rows = await this.db
      .select({ organizationId: member.organizationId, role: member.role })
      .from(member)
      .where(
        and(
          eq(member.userId, userId),
          eq(member.organizationId, requestedOrgId),
        ),
      )
      .limit(1);
    const membership = rows[0];
    if (!membership) {
      throw new ForbiddenException({
        code: 'organization_membership_invalid',
        message: 'Organization membership is invalid.',
      });
    }

    req.tenantContext = {
      userId,
      organizationId: membership.organizationId,
      role: membership.role as MemberRole,
    };
    return true;
  }
}
