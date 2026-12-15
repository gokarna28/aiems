import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import {
  adminAnnouncementListQuerySchema,
  createAnnouncementSchema,
  publishAnnouncementSchema,
} from '@aiem/validation';
import {
  PlatformAdminGuard,
  RequireAdminPermission,
} from '../../common/admin.guard';
import {
  CurrentAdmin,
  parseWithZod,
  type AuthenticatedRequest,
} from '../../common/request.utils';
import { AdminAnnouncementsService } from './admin-announcements.service';

@Controller('api/v1/admin/announcements')
@UseGuards(PlatformAdminGuard)
export class AdminAnnouncementsController {
  constructor(private readonly announcements: AdminAnnouncementsService) {}

  @Get()
  @RequireAdminPermission('announcements:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminAnnouncementListQuerySchema, query);
    return this.announcements.list(input);
  }

  @Get(':id')
  @RequireAdminPermission('announcements:read')
  get(@Param('id') id: string) {
    return this.announcements.get(id);
  }

  @Post()
  @RequireAdminPermission('announcements:manage')
  create(
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(createAnnouncementSchema, body);
    return this.announcements.create(input, admin, req.ip);
  }

  @Patch(':id')
  @RequireAdminPermission('announcements:manage')
  setPublished(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(publishAnnouncementSchema, body);
    return this.announcements.setPublished({
      id,
      published: input.published,
      admin,
      ipAddress: req.ip,
    });
  }
}
