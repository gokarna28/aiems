import { Module } from '@nestjs/common';
import { InfrastructureModule } from './common/infrastructure.module';
import { AiModule } from './modules/ai/ai.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { HealthModule } from './modules/health/health.module';
import { IngestModule } from './modules/ingest/ingest.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { StoresModule } from './modules/stores/stores.module';

@Module({
  imports: [
    InfrastructureModule,
    HealthModule,
    OrganizationsModule,
    StoresModule,
    IngestModule,
    AiModule,
    ApprovalsModule,
  ],
})
export class AppModule {}
