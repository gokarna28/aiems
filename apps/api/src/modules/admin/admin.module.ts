import { Module } from '@nestjs/common';
import { AdminAuditService } from './admin-audit.service';
import { AdminController } from './admin.controller';
import { AdminOverviewController } from './admin-overview.controller';
import { AdminOverviewService } from './admin-overview.service';

@Module({
  controllers: [AdminController, AdminOverviewController],
  providers: [AdminAuditService, AdminOverviewService],
  exports: [AdminAuditService],
})
export class AdminModule {}
