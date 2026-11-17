import { Module } from '@nestjs/common';
import { AdminAiController, StudentAiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  controllers: [AdminAiController, StudentAiController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}

