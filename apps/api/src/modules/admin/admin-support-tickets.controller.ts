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
  adminSupportTicketListQuerySchema,
  createInternalNoteSchema,
  updateSupportTicketSchema,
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
import { AdminSupportTicketsService } from './admin-support-tickets.service';

@Controller('api/v1/admin/support-tickets')
@UseGuards(PlatformAdminGuard)
export class AdminSupportTicketsController {
  constructor(private readonly tickets: AdminSupportTicketsService) {}

  @Get()
  @RequireAdminPermission('support:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminSupportTicketListQuerySchema, query);
    return this.tickets.list(input);
  }

  @Get(':id')
  @RequireAdminPermission('support:read')
  get(@Param('id') id: string) {
    return this.tickets.get(id);
  }

  @Patch(':id')
  @RequireAdminPermission('support:manage')
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateSupportTicketSchema, body);
    return this.tickets.update({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }

  @Post(':id/notes')
  @RequireAdminPermission('support:manage')
  addNote(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(createInternalNoteSchema, body);
    return this.tickets.addNote({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }
}
