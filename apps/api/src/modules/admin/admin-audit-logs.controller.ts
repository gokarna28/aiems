import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { adminAuditLogListQuerySchema } from '@aiem/validation';
import { PlatformAdminGuard, RequireAdminPermission } from '../../common/admin.guard';
import { parseWithZod } from '../../common/request.utils';
import { AdminAuditLogsService } from './admin-audit-logs.service';

@Controller('api/v1/admin/audit-logs')
@UseGuards(PlatformAdminGuard)
export class AdminAuditLogsController {
  constructor(private readonly auditLogs: AdminAuditLogsService) {}

  @Get()
  @RequireAdminPermission('audit_logs:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminAuditLogListQuerySchema, query);
    return this.auditLogs.list(input);
  }
}
