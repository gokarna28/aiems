import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AgentController } from './agent.controller';
import { AgentOrchestratorService } from './agent-orchestrator.service';
import { ConversationsService } from './conversations.service';

@Module({
  imports: [AiModule],
  controllers: [AgentController],
  providers: [ConversationsService, AgentOrchestratorService],
  exports: [ConversationsService, AgentOrchestratorService],
})
export class AgentModule {}
