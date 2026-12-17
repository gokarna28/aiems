import { Module } from '@nestjs/common';
import { CommerceController } from './commerce.controller';
import { CommerceService } from './commerce.service';
import { MetricsService } from './metrics.service';
import { SyncQueueService } from './sync-queue.service';
import { WooCommerceService } from './woocommerce.service';

@Module({
  controllers: [CommerceController],
  providers: [CommerceService, MetricsService, WooCommerceService, SyncQueueService],
  exports: [CommerceService, MetricsService, WooCommerceService],
})
export class CommerceModule {}