import {
  Body,
  Controller,
  Get,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import { updatePlatformSettingsSchema } from '@aiem/validation';
import { PlatformAdminGuard, RequireAdminPermission } from '../../common/admin.guard';
import {
  CurrentAdmin,
  parseWithZod,
  type AuthenticatedRequest,
} from '../../common/request.utils';
import { AdminSettingsService } from './admin-settings.service';

@Controller('api/v1/admin/settings')
@UseGuards(PlatformAdminGuard)
export class AdminSettingsController {
  constructor(private readonly settings: AdminSettingsService) {}

  @Get()
  @RequireAdminPermission('settings:read')
  list() {
    return this.settings.list();
  }

  @Patch()
  @RequireAdminPermission('settings:manage')
  update(
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updatePlatformSettingsSchema, body);
    return this.settings.update({
      input,
      admin,
      ipAddress: req.ip,
    });
  }
}
