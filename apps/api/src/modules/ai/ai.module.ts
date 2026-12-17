import { Module } from '@nestjs/common';
import { ControlledToolRegistry } from '@aiem/ai-tools';
import { AdminModule } from '../admin/admin.module';
import { AdminAiController } from './admin-ai.controller';
import { AiController } from './ai.controller';
import { AiProviderFactory } from './ai-provider.factory';
import { AiService } from './ai.service';
import { StoreMetadataService } from './store-metadata.service';
import { createAgentToolRegistry } from './agent-tools';

@Module({
  imports: [AdminModule],
  controllers: [AiController, AdminAiController],
  providers: [
    AiProviderFactory,
    AiService,
    StoreMetadataService,
    {
      provide: ControlledToolRegistry,
      inject: [StoreMetadataService],
      useFactory: (storeMetadata: StoreMetadataService) =>
        createAgentToolRegistry(storeMetadata),
    },
  ],
  exports: [AiProviderFactory, AiService, StoreMetadataService, ControlledToolRegistry],
})
export class AiModule {}
