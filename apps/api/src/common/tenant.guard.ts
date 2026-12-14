import {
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

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: AuthInstance,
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
    if (!sessionResult?.user?.id) {
      throw new UnauthorizedException('Authentication required');
    }

    req.userId = sessionResult.user.id;
    const activeOrgId = (
      sessionResult.session as { activeOrganizationId?: string | null }
    )?.activeOrganizationId;
    if (activeOrgId) {
      req.headers['x-session-active-org'] = activeOrgId;
    }
    return true;
  }
}

@Injectable()
export class TenantOrgGuard implements CanActivate {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: AuthInstance,
    @Inject(DRIZZLE_DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const sessionGuard = new SessionAuthGuard(this.auth);
    await sessionGuard.canActivate(context);

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = req.userId!;
    const headerOrg = req.headers['x-organization-id'];
    const requestedOrgId =
      (typeof headerOrg === 'string' && headerOrg.trim()) ||
      (typeof req.headers['x-session-active-org'] === 'string'
        ? req.headers['x-session-active-org']
        : '');

    let membershipRow;
    if (requestedOrgId) {
      const rows = await this.db
        .select()
        .from(member)
        .where(
          and(
            eq(member.userId, userId),
            eq(member.organizationId, requestedOrgId),
          ),
        )
        .limit(1);
      membershipRow = rows[0];
    } else {
      const rows = await this.db
        .select()
        .from(member)
        .where(eq(member.userId, userId))
        .limit(1);
      membershipRow = rows[0];
    }

    if (!membershipRow) {
      throw new ForbiddenException('Active organization membership required');
    }

    req.tenantContext = {
      userId,
      organizationId: membershipRow.organizationId,
      role: membershipRow.role as MemberRole,
    };
    return true;
  }
}
