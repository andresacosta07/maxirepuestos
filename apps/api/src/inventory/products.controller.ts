import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  bulkPricingApplySchema,
  exportQuerySchema,
  bulkPricingPreviewSchema,
  bulkStockMinSchema,
  paginationQuerySchema,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
  type BulkPricingApplyInput,
  type BulkPricingInput,
  type BulkStockMinInput,
  type PaginationQuery,
  type ProductCreateInput,
  type ProductFilter,
  type ProductListQuery,
  type ProductUpdateInput,
} from '@maxi/shared';
import type { Request, Response } from 'express';
import { idPipe } from '../common/id-pipe';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { BulkService } from './bulk.service';
import { ExportService } from './export.service';
import { ProductsService } from './products.service';
import { StockService } from './stock.service';

const pagePipe = new ZodValidationPipe(paginationQuerySchema);

@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly stock: StockService,
    private readonly bulk: BulkService,
    private readonly exporter: ExportService,
  ) {}

  @Get()
  list(@Query(new ZodValidationPipe(productListQuerySchema)) query: ProductListQuery) {
    return this.products.list(query);
  }

  @Get('export.xlsx')
  async exportXlsx(@Query(new ZodValidationPipe(exportQuerySchema)) query: ProductFilter, @Res({ passthrough: true }) res: Response) {
    const file = await this.exporter.productsToXlsx(query);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="inventario.xlsx"',
    });
    return new StreamableFile(file);
  }

  // Bulk routes are declared before ":id" so they are not mistaken for an id.
  @HttpCode(200)
  @Post('bulk-stock-min/preview')
  previewStockMin(@Body(new ZodValidationPipe(bulkStockMinSchema)) body: BulkStockMinInput) {
    return this.bulk.previewStockMin(body);
  }

  @HttpCode(200)
  @Post('bulk-stock-min')
  applyStockMin(@Body(new ZodValidationPipe(bulkStockMinSchema)) body: BulkStockMinInput, @Req() req: Request) {
    return this.bulk.applyStockMin(body, req.ip);
  }

  @HttpCode(200)
  @Post('bulk-pricing/preview')
  previewPricing(@Body(new ZodValidationPipe(bulkPricingPreviewSchema)) body: BulkPricingInput) {
    return this.bulk.previewPricing(body);
  }

  @HttpCode(200)
  @Post('bulk-pricing/apply')
  applyPricing(@Body(new ZodValidationPipe(bulkPricingApplySchema)) body: BulkPricingApplyInput, @Req() req: Request) {
    return this.bulk.applyPricing(body, req.ip);
  }

  @Get(':id')
  detail(@Param('id', idPipe) id: string) {
    return this.products.detail(id);
  }

  @Post()
  create(@Body(new ZodValidationPipe(productCreateSchema)) body: ProductCreateInput, @Req() req: Request) {
    return this.products.create(body, req.ip);
  }

  @Patch(':id')
  update(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(productUpdateSchema)) body: ProductUpdateInput, @Req() req: Request) {
    return this.products.update(id, body, req.ip);
  }

  @Get(':id/movements')
  movements(@Param('id', idPipe) id: string, @Query(pagePipe) query: PaginationQuery) {
    return this.stock.list({ ...query, productId: id });
  }

  /** Los lotes del producto (con costos: solo administrador, como toda la ruta /products). */
  @Get(':id/lots')
  lots(@Param('id', idPipe) id: string) {
    return this.stock.lots(id);
  }

  @Get(':id/price-history')
  priceHistory(@Param('id', idPipe) id: string, @Query(pagePipe) query: PaginationQuery) {
    return this.products.priceHistory(id, query);
  }
}
