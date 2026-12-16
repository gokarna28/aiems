import { Module } from '@nestjs/common';
import { IngestController } from './ingest.controller';
import { WebhookQueueService } from './webhook-queue.service';

@Module({
  controllers: [IngestController],
  providers: [WebhookQueueService],
})
export class IngestModule {}
