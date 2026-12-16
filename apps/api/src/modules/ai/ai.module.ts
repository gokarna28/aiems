import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AdminAiController } from './admin-ai.controller';
import { AiController } from './ai.controller';
import { AiProviderFactory } from './ai-provider.factory';
import { AiService } from './ai.service';

@Module({
  imports: [AdminModule],
  controllers: [AiController, AdminAiController],
  providers: [AiProviderFactory, AiService],
  exports: [AiProviderFactory, AiService],
})
export class AiModule {}
