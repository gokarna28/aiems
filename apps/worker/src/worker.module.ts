import { Module } from '@nestjs/common';
import { WorkerRuntimeService } from './worker.service';

@Module({
  providers: [WorkerRuntimeService],
})
export class WorkerModule {}
