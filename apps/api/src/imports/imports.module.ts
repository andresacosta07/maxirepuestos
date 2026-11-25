import { Module } from '@nestjs/common';
import { CatalogsModule } from '../catalogs/catalogs.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [CatalogsModule, InventoryModule, PricingModule],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
