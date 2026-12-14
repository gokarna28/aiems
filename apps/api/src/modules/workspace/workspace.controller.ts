import { Controller, Get, UseGuards } from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { CurrentTenant } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { WorkspaceService } from './workspace.service';

@Controller('api/v1/workspace')
@UseGuards(TenantOrgGuard)
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  @Get('summary')
  summary(@CurrentTenant() ctx: TenantContext) {
    return this.workspace.getSummary(ctx);
  }
}
