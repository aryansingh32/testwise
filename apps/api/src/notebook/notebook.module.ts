import { Module, forwardRef } from '@nestjs/common';
import { PracticeModule } from '../practice/practice.module';
import { NotebookPdfService } from './notebook-pdf.service';
import { NotebookController } from './notebook.controller';
import { NotebookService } from './notebook.service';

/** Mistakes Notebook, cross-source mistake sync, inline revision drills, and Branded PDF Studio. */
@Module({
  imports: [forwardRef(() => PracticeModule)],
  controllers: [NotebookController],
  providers: [NotebookService, NotebookPdfService],
  exports: [NotebookService, NotebookPdfService],
})
export class NotebookModule {}
