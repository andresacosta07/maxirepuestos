import { Controller, Get, Param, Query } from '@nestjs/common';
import { productIdParamSchema, sellerProductQuerySchema, type SellerProductQuery } from '@maxi/shared';
import { Roles } from '../auth/decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SellerCatalogService } from './seller-catalog.service';

const idPipe = new ZodValidationPipe(productIdParamSchema.shape.id);

/** Read-only product lookup for the salesperson (and the admin): no costs, discounts, VAT or profit. */
@Roles('ADMIN', 'VENDEDOR')
@Controller('catalog')
export class SellerCatalogController {
  constructor(private readonly catalog: SellerCatalogService) {}

  @Get('products')
  list(@Query(new ZodValidationPipe(sellerProductQuerySchema)) query: SellerProductQuery) {
    return this.catalog.list(query);
  }

  @Get('filters')
  filters() {
    return this.catalog.filters();
  }

  @Get('products/:id')
  detail(@Param('id', idPipe) id: string) {
    return this.catalog.detail(id);
  }
}
