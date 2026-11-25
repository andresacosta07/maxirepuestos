import { Controller, Get, Param, Res, StreamableFile } from '@nestjs/common';
import { fiscalMonthSchema } from '@maxi/shared';
import type { Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { FiscalService } from './fiscal.service';

const monthPipe = new ZodValidationPipe(fiscalMonthSchema);

/** Libro fiscal (administrator only: it shows the business's income and purchases). */
@Controller('fiscal-book')
export class FiscalController {
  constructor(private readonly fiscal: FiscalService) {}

  @Get(':month')
  book(@Param('month', monthPipe) month: string) {
    return this.fiscal.book(month);
  }

  @Get(':month/export.xlsx')
  async export(@Param('month', monthPipe) month: string, @Res({ passthrough: true }) res: Response) {
    const file = await this.fiscal.xlsx(month);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="libro-fiscal-${month}.xlsx"`,
    });
    return new StreamableFile(file);
  }
}
