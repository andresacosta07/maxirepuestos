import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { BulkService } from './bulk.service';
import { ExportService } from './export.service';
import { PriceHistoryController } from './price-history.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { SellerCatalogController } from './seller-catalog.controller';
import { SellerCatalogService } from './seller-catalog.service';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';

@Module({
  imports: [PricingModule],
  controllers: [ProductsController, StockController, PriceHistoryController, SellerCatalogController],
  providers: [ProductsService, StockService, BulkService, ExportService, SellerCatalogService],
  exports: [ProductsService, StockService],
})
export class InventoryModule {}
