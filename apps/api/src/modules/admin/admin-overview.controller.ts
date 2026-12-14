import { Controller, Get, UseGuards } from '@nestjs/common';
import { PlatformAdminGuard, RequireAdminPermission } from '../../common/admin.guard';
import { AdminOverviewService } from './admin-overview.service';

@Controller('api/v1/admin/overview')
@UseGuards(PlatformAdminGuard)
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  @Get()
  @RequireAdminPermission('overview:read')
  get() {
    return this.overview.getOverview();
  }
}
