import { Module } from '@nestjs/common';
import { IntelligenceService } from './intelligence.service';
import { PracticeController } from './practice.controller';
import { PracticeService } from './practice.service';

/** Student Question Center, 9 Practice Modes, Personal Knowledge Map, and Intelligence Engines. */
@Module({
  controllers: [PracticeController],
  providers: [PracticeService, IntelligenceService],
  exports: [PracticeService, IntelligenceService],
})
export class PracticeModule {}
