import { Body, Controller, Get, HttpCode, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { exportQuerySchema, importConfirmQuerySchema, type ImportConfirmQuery, type ProductFilter } from '@maxi/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ImportsService } from './imports.service';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function sendXlsx(res: Response, file: Buffer, filename: string): StreamableFile {
  res.set({ 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="${filename}"` });
  return new StreamableFile(file);
}

/** The Excel travels as the raw request body (Content-Type: application/octet-stream, max 5 MB). */
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get('template.xlsx')
  async template(@Res({ passthrough: true }) res: Response) {
    return sendXlsx(res, await this.imports.template(), 'plantilla-inventario.xlsx');
  }

  /** Los productos del filtro en la plantilla, para editarlos en Excel y volver a subirlos. */
  @Get('edit.xlsx')
  async editFile(@Query(new ZodValidationPipe(exportQuerySchema)) query: ProductFilter, @Res({ passthrough: true }) res: Response) {
    return sendXlsx(res, await this.imports.editFile(query), 'inventario-para-editar.xlsx');
  }

  @HttpCode(200)
  @Post('preview')
  preview(@Body() file: unknown) {
    return this.imports.preview(file);
  }

  @HttpCode(200)
  @Post('confirm')
  confirm(@Body() file: unknown, @Query(new ZodValidationPipe(importConfirmQuerySchema)) query: ImportConfirmQuery, @Req() req: Request) {
    return this.imports.confirm(file, query, req.ip);
  }

  @HttpCode(200)
  @Post('errors.xlsx')
  async errors(@Body() file: unknown, @Res({ passthrough: true }) res: Response) {
    return sendXlsx(res, await this.imports.errorsReport(file), 'errores-importacion.xlsx');
  }
}
