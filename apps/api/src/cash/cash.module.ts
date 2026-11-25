import { Module } from '@nestjs/common';
import { CashController } from './cash.controller';
import { CashService } from './cash.service';
import { MonthService } from './month.service';

@Module({
  controllers: [CashController],
  providers: [CashService, MonthService],
})
export class CashModule {}
