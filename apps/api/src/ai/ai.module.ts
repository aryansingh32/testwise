import { Module } from '@nestjs/common';
import { AdminAiController, StudentAiController } from './ai.controller';
import { AiEnrichmentService } from './ai-enrichment.service';
import { AiService } from './ai.service';

@Module({
  controllers: [AdminAiController, StudentAiController],
  providers: [AiService, AiEnrichmentService],
  exports: [AiService, AiEnrichmentService],
})
export class AiModule {}

