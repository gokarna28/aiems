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
  adminIntegrationRequestListQuerySchema,
  createInternalNoteSchema,
  updateIntegrationRequestSchema,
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
import { AdminIntegrationRequestsService } from './admin-integration-requests.service';

@Controller('api/v1/admin/integration-requests')
@UseGuards(PlatformAdminGuard)
export class AdminIntegrationRequestsController {
  constructor(
    private readonly requests: AdminIntegrationRequestsService,
  ) {}

  @Get()
  @RequireAdminPermission('integration_requests:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminIntegrationRequestListQuerySchema, query);
    return this.requests.list(input);
  }

  @Get(':id')
  @RequireAdminPermission('integration_requests:read')
  get(@Param('id') id: string) {
    return this.requests.get(id);
  }

  @Patch(':id')
  @RequireAdminPermission('integration_requests:manage')
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateIntegrationRequestSchema, body);
    return this.requests.update({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }

  @Post(':id/notes')
  @RequireAdminPermission('integration_requests:manage')
  addNote(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(createInternalNoteSchema, body);
    return this.requests.addNote({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }
}
