import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { eq, sql, user as userTable, type Database } from '@aiem/database';
import type { AdminContext } from '@aiem/types';
import { updateAdminMemberSchema } from '@aiem/validation';
import {
  PlatformAdminGuard,
  RequireAdminPermission,
} from '../../common/admin.guard';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import {
  CurrentAdmin,
  parseWithZod,
  type AuthenticatedRequest,
} from '../../common/request.utils';
import { AdminAuditService } from './admin-audit.service';

@Controller('api/v1/admin')
@UseGuards(PlatformAdminGuard)
export class AdminController {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  /** Identity check used by the admin portal to gate the UI. */
  @Get('me')
  @RequireAdminPermission('overview:read')
  me(
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return {
      ...admin,
      permissions: req.adminPermissions ?? [],
    };
  }

  @Get('team')
  @RequireAdminPermission('team:read')
  async listTeam(@CurrentAdmin() admin: AdminContext) {
    return this.db
      .select({
        id: userTable.id,
        email: userTable.email,
        name: userTable.name,
        platformRole: userTable.platformRole,
        adminStatus: userTable.adminStatus,
        lastLoginAt: userTable.lastLoginAt,
        createdAt: userTable.createdAt,
      })
      .from(userTable)
      .where(sql`${userTable.platformRole} <> 'none'`)
      .orderBy(userTable.createdAt)
      .then((rows) =>
        rows.map((row) => ({ ...row, isSelf: row.id === admin.userId })),
      );
  }

  /** Only roles with `team:manage` may change admin access (super_admin). */
  @Patch('team/:userId')
  @RequireAdminPermission('team:manage')
  async updateTeamMember(
    @CurrentAdmin() admin: AdminContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateAdminMemberSchema, body);
    if (userId === admin.userId) {
      throw new BadRequestException('You cannot change your own admin access');
    }

    const existing = await this.db
      .select({
        id: userTable.id,
        email: userTable.email,
        platformRole: userTable.platformRole,
        adminStatus: userTable.adminStatus,
      })
      .from(userTable)
      .where(eq(userTable.id, userId))
      .limit(1);

    const target = existing[0];
    if (!target) {
      throw new NotFoundException('User not found');
    }

    const patch: Partial<
      Pick<
        typeof userTable.$inferInsert,
        'platformRole' | 'adminStatus'
      >
    > = {};
    if (input.platformRole !== undefined) patch.platformRole = input.platformRole;
    if (input.adminStatus !== undefined) patch.adminStatus = input.adminStatus;
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('No changes supplied');
    }

    const updated = await this.db
      .update(userTable)
      .set(patch)
      .where(eq(userTable.id, userId))
      .returning({
        id: userTable.id,
        email: userTable.email,
        platformRole: userTable.platformRole,
        adminStatus: userTable.adminStatus,
      });

    await this.audit.record({
      actor: admin,
      action: 'admin.team.updated',
      resourceType: 'user',
      resourceId: userId,
      ipAddress: req.ip,
      metadata: {
        previous: {
          platformRole: target.platformRole,
          adminStatus: target.adminStatus,
        },
        next: patch,
      },
    });

    return updated[0];
  }
}
