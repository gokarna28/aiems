import { Module } from '@nestjs/common';
import { AdminAuditService } from './admin-audit.service';
import { AdminController } from './admin.controller';
import { AdminMerchantsController } from './admin-merchants.controller';
import { AdminMerchantsService } from './admin-merchants.service';
import { AdminOverviewController } from './admin-overview.controller';
import { AdminOverviewService } from './admin-overview.service';
import { AdminStoresController } from './admin-stores.controller';
import { AdminStoresService } from './admin-stores.service';
import { AdminSubscriptionsController } from './admin-subscriptions.controller';
import { AdminSubscriptionsService } from './admin-subscriptions.service';

@Module({
  controllers: [
    AdminController,
    AdminOverviewController,
    AdminMerchantsController,
    AdminStoresController,
    AdminSubscriptionsController,
  ],
  providers: [
    AdminAuditService,
    AdminOverviewService,
    AdminMerchantsService,
    AdminStoresService,
    AdminSubscriptionsService,
  ],
  exports: [AdminAuditService],
})
export class AdminModule {}
