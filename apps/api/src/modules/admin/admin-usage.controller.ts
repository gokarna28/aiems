import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { adminUsageQuerySchema } from '@aiem/validation';
import {
  PlatformAdminGuard,
  RequireAdminPermission,
} from '../../common/admin.guard';
import { parseWithZod } from '../../common/request.utils';
import { AdminUsageService } from './admin-usage.service';

@Controller('api/v1/admin/usage')
@UseGuards(PlatformAdminGuard)
export class AdminUsageController {
  constructor(private readonly usage: AdminUsageService) {}

  @Get()
  @RequireAdminPermission('usage:read')
  get(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminUsageQuerySchema, query);
    return this.usage.getUsage(input);
  }
}
