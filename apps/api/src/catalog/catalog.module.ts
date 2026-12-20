import { Module } from '@nestjs/common';
import { AdminTaxonomyController, CatalogController, OptionalJwtAuthGuard } from './catalog.controller';
import { ExamHubService } from './exam-hub.service';

@Module({
  controllers: [CatalogController, AdminTaxonomyController],
  providers: [ExamHubService, OptionalJwtAuthGuard],
  exports: [ExamHubService],
})
export class CatalogModule {}
