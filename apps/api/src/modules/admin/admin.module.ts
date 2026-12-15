import { Module } from '@nestjs/common';
import { AdminAnnouncementsController } from './admin-announcements.controller';
import { AdminAnnouncementsService } from './admin-announcements.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminController } from './admin.controller';
import { AdminIntegrationRequestsController } from './admin-integration-requests.controller';
import { AdminIntegrationRequestsService } from './admin-integration-requests.service';
import { AdminMerchantsController } from './admin-merchants.controller';
import { AdminMerchantsService } from './admin-merchants.service';
import { AdminOverviewController } from './admin-overview.controller';
import { AdminOverviewService } from './admin-overview.service';
import { AdminStoresController } from './admin-stores.controller';
import { AdminStoresService } from './admin-stores.service';
import { AdminSubscriptionsController } from './admin-subscriptions.controller';
import { AdminSubscriptionsService } from './admin-subscriptions.service';
import { AdminSupportTicketsController } from './admin-support-tickets.controller';
import { AdminSupportTicketsService } from './admin-support-tickets.service';
import { AdminUsageController } from './admin-usage.controller';
import { AdminUsageService } from './admin-usage.service';
import { AdminAuditLogsController } from './admin-audit-logs.controller';
import { AdminAuditLogsService } from './admin-audit-logs.service';
import { AdminSettingsController } from './admin-settings.controller';
import { AdminSettingsService } from './admin-settings.service';

@Module({
  controllers: [
    AdminController,
    AdminOverviewController,
    AdminMerchantsController,
    AdminIntegrationRequestsController,
    AdminAnnouncementsController,
    AdminStoresController,
    AdminSubscriptionsController,
    AdminSupportTicketsController,
    AdminUsageController,
    AdminAuditLogsController,
    AdminSettingsController,
  ],
  providers: [
    AdminAuditService,
    AdminOverviewService,
    AdminMerchantsService,
    AdminIntegrationRequestsService,
    AdminAnnouncementsService,
    AdminStoresService,
    AdminSubscriptionsService,
    AdminSupportTicketsService,
    AdminUsageService,
    AdminAuditLogsService,
    AdminSettingsService,
  ],
  exports: [AdminAuditService],
})
export class AdminModule {}
