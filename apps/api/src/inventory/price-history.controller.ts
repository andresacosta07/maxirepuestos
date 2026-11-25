import { Controller, Get, Query } from '@nestjs/common';
import { priceHistoryListQuerySchema, type PriceHistoryListQuery } from '@maxi/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { ProductsService } from './products.service';

@Controller('price-history')
export class PriceHistoryController {
  constructor(private readonly products: ProductsService) {}

  /** Every price change of every product (global history). */
  @Get()
  list(@Query(new ZodValidationPipe(priceHistoryListQuerySchema)) query: PriceHistoryListQuery) {
    return this.products.priceHistoryList(query);
  }
}
