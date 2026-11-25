import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { SalesConfigController } from './sales-config.controller';
import { SalesConfigService } from './sales-config.service';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [InventoryModule],
  controllers: [SalesController, SalesConfigController],
  providers: [SalesService, SalesConfigService],
})
export class SalesModule {}
