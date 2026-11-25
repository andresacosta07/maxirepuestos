import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  orderIdParamSchema,
  orderListQuerySchema,
  purchaseOrderCreateSchema,
  purchaseOrderReceiveSchema,
  suggestionsQuerySchema,
  type OrderListQuery,
  type PurchaseOrderCreateInput,
  type PurchaseOrderReceiveInput,
  type SuggestionsQuery,
} from '@maxi/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PurchasingService } from './purchasing.service';

const idPipe = new ZodValidationPipe(orderIdParamSchema.shape.id);

@Controller()
export class PurchasingController {
  constructor(private readonly purchasing: PurchasingService) {}

  /** Products to restock, grouped by supplier. */
  @Get('replenishment/suggestions')
  suggestions(@Query(new ZodValidationPipe(suggestionsQuerySchema)) query: SuggestionsQuery) {
    return this.purchasing.suggestions(query);
  }

  @Post('purchase-orders')
  create(@Body(new ZodValidationPipe(purchaseOrderCreateSchema)) body: PurchaseOrderCreateInput, @Req() req: Request) {
    return this.purchasing.create(body, req.ip);
  }

  @Get('purchase-orders')
  list(@Query(new ZodValidationPipe(orderListQuerySchema)) query: OrderListQuery) {
    return this.purchasing.list(query);
  }

  // Declared before ":id" so "export.xlsx" paths are not read as an id.
  @Get('purchase-orders/:id/export.xlsx')
  async exportXlsx(@Param('id', idPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const { file, filename } = await this.purchasing.workbook(id);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    return new StreamableFile(file);
  }

  @Get('purchase-orders/:id')
  detail(@Param('id', idPipe) id: string) {
    return this.purchasing.detail(id);
  }

  @HttpCode(200)
  @Post('purchase-orders/:id/receive')
  receive(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(purchaseOrderReceiveSchema)) body: PurchaseOrderReceiveInput, @Req() req: Request) {
    return this.purchasing.receive(id, body, req.ip);
  }

  @HttpCode(200)
  @Post('purchase-orders/:id/cancel')
  cancel(@Param('id', idPipe) id: string, @Req() req: Request) {
    return this.purchasing.cancel(id, req.ip);
  }
}
