import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { movementListQuerySchema, stockMovementCreateSchema, type MovementListQuery, type StockMovementCreateInput } from '@maxi/shared';
import type { Request } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { StockService } from './stock.service';

@Controller('stock-movements')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Post()
  register(@Body(new ZodValidationPipe(stockMovementCreateSchema)) body: StockMovementCreateInput, @Req() req: Request) {
    return this.stock.register(body, req.ip);
  }

  @Get()
  list(@Query(new ZodValidationPipe(movementListQuerySchema)) query: MovementListQuery) {
    return this.stock.list(query);
  }
}
