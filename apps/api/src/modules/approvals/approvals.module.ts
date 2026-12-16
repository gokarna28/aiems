import { Module } from '@nestjs/common';
import { CommerceModule } from '../commerce/commerce.module';
import { ApprovalsController } from './approvals.controller';

@Module({
  imports: [CommerceModule],
  controllers: [ApprovalsController],
})
export class ApprovalsModule {}
