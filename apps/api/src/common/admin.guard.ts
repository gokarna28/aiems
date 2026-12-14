import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  hasAdminPermission,
  isAdminRole,
  permissionsForRole,
  type AuthInstance,
} from '@aiem/auth';
import { eq, user as userTable, type Database } from '@aiem/database';
import type { AdminContext, AdminPermission, PlatformRole } from '@aiem/types';
import { BETTER_AUTH, DRIZZLE_DB } from './infrastructure.module';
import type { AuthenticatedRequest } from './request.utils';
import { SessionAuthGuard } from './tenant.guard';

export const ADMIN_PERMISSIONS_KEY = 'aiem:admin_permissions';

/**
 * Declares the permissions a platform admin route needs.
 * With no argument, any active admin role is enough.
 */
export const RequireAdminPermission = (
  ...permissions: AdminPermission[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(ADMIN_PERMISSIONS_KEY, permissions);

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: AuthInstance,
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await new SessionAuthGuard(this.auth).canActivate(context);

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = req.userId;
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }

    const rows = await this.db
      .select({
        id: userTable.id,
        email: userTable.email,
        name: userTable.name,
        platformRole: userTable.platformRole,
        adminStatus: userTable.adminStatus,
      })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new UnauthorizedException('Unknown user');
    }
    if (row.adminStatus !== 'active') {
      throw new ForbiddenException('Admin account is disabled');
    }
    const role: PlatformRole = row.platformRole;
    if (!isAdminRole(role)) {
      throw new ForbiddenException('Platform admin access required');
    }

    const required =
      this.reflector.getAllAndOverride<AdminPermission[]>(ADMIN_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    for (const permission of required) {
      if (!hasAdminPermission(role, permission)) {
        throw new ForbiddenException(`Missing permission: ${permission}`);
      }
    }

    const adminContext: AdminContext = {
      userId: row.id,
      email: row.email,
      name: row.name,
      platformRole: role,
    };
    req.adminContext = adminContext;
    req.adminPermissions = permissionsForRole(role);
    return true;
  }
}
