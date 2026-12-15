import { Module } from '@nestjs/common';
import { InfrastructureModule } from './common/infrastructure.module';
import { AdminModule } from './modules/admin/admin.module';
import { AiModule } from './modules/ai/ai.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { HealthModule } from './modules/health/health.module';
import { IngestModule } from './modules/ingest/ingest.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PublicModule } from './modules/public/public.module';
import { StoresModule } from './modules/stores/stores.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';

@Module({
  imports: [
    InfrastructureModule,
    HealthModule,
    OrganizationsModule,
    StoresModule,
    IngestModule,
    AiModule,
    ApprovalsModule,
    WorkspaceModule,
    PublicModule,
    AdminModule,
  ],
})
export class AppModule {}
