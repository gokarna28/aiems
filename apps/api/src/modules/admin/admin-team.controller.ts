import {
  Body,
  Controller,
  Get,
  Param,
  Query,
  Post,
  Patch,
  Delete,
  UseGuards,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import { PlatformAdminGuard, RequireAdminPermission } from '../../common/admin.guard';
import { AdminTeamService } from './admin-team.service';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { CurrentAdmin, type AuthenticatedRequest } from '../../common/request.utils';
import type { Database } from '@aiem/database';

@Controller('api/v1/admin/teams')
@UseGuards(PlatformAdminGuard)
export class AdminTeamController {
  constructor(private readonly teams: AdminTeamService) {}

  @Get()
  @RequireAdminPermission('team:read')
  list(@Query() query: { organizationId: string; search?: string }) {
    return this.teams.listTeams({
      organizationId: query.organizationId,
      search: query.search,
    });
  }

  @Get(':id')
  @RequireAdminPermission('team:read')
  get(@Param('id') id: string, @Query('organizationId') organizationId: string) {
    return this.teams.getTeam(id, organizationId);
  }

  @Post()
  @RequireAdminPermission('team:manage')
  create(
    @Body() body: { organizationId: string; name: string; slug: string; description?: string; adminUserId: string },
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.teams.createTeam({
      ...body,
      adminUserId: admin.userId,
    }, { actor: admin, ipAddress: req.ip });
  }

  @Patch(':id')
  @RequireAdminPermission('team:manage')
  update(
    @Param('id') id: string,
    @Query('organizationId') organizationId: string,
    @Body() body: { name?: string; slug?: string; description?: string },
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.teams.updateTeam({
      teamId: id,
      organizationId,
      ...body,
    }, { actor: admin, ipAddress: req.ip });
  }

  @Delete(':id')
  @RequireAdminPermission('team:manage')
  delete(
    @Param('id') id: string,
    @Query('organizationId') organizationId: string,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.teams.deleteTeam(
      { teamId: id, organizationId },
      { actor: admin, ipAddress: req.ip },
    );
  }

  @Get(':id/members')
  @RequireAdminPermission('team:read')
  listMembers(
    @Param('id') teamId: string,
    @Query('organizationId') organizationId: string,
    @Query() query: { search?: string; page?: number; pageSize?: number },
  ) {
    return this.teams.listTeamMembers({
      teamId,
      organizationId,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  @Patch(':id/members/:userId/role')
  @RequireAdminPermission('team:manage')
  updateMemberRole(
    @Param('id') teamId: string,
    @Query('organizationId') organizationId: string,
    @Param('userId') userId: string,
    @Body() body: { role: string },
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.teams.updateTeamMember({
      teamId,
      organizationId,
      userId,
      role: body.role,
    }, { actor: admin, ipAddress: req.ip });
  }

  @Delete(':id/members/:userId')
  @RequireAdminPermission('team:manage')
  removeMember(
    @Param('id') teamId: string,
    @Query('organizationId') organizationId: string,
    @Param('userId') userId: string,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.teams.removeTeamMember(
      { teamId, organizationId, userId },
      { actor: admin, ipAddress: req.ip },
    );
  }
}
