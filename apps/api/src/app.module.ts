import { Module } from '@nestjs/common';
import { InfrastructureModule } from './common/infrastructure.module';
import { AdminModule } from './modules/admin/admin.module';
import { AgentModule } from './modules/agent/agent.module';
import { AiModule } from './modules/ai/ai.module';
import { ApprovalsModule } from './modules/approvals/approvals.module';
import { BillingModule } from './modules/billing/billing.module';
import { CommerceModule } from './modules/commerce/commerce.module';
import { ForagerModule } from './modules/forager/forager.module';
import { HealthModule } from './modules/health/health.module';
import { IngestModule } from './modules/ingest/ingest.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { PairingModule } from './modules/pairing/pairing.module';
import { PublicModule } from './modules/public/public.module';
import { StoresModule } from './modules/stores/stores.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';

@Module({
  imports: [
    InfrastructureModule,
    HealthModule,
    OrganizationsModule,
    StoresModule,
    PairingModule,
    IngestModule,
    AiModule,
    AgentModule,
    CommerceModule,
    ForagerModule,
    ApprovalsModule,
    WorkspaceModule,
    BillingModule,
    PublicModule,
    AdminModule,
  ],
})
export class AppModule {}
