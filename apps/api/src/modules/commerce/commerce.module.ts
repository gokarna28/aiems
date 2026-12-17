import { Module } from '@nestjs/common';
import { CommerceController } from './commerce.controller';
import { CommerceService } from './commerce.service';
import { SyncQueueService } from './sync-queue.service';
import { WooCommerceService } from './woocommerce.service';

@Module({
  controllers: [CommerceController],
  providers: [CommerceService, WooCommerceService, SyncQueueService],
  exports: [CommerceService, WooCommerceService],
})
export class CommerceModule {}
