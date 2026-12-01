import { Module } from '@nestjs/common';
import { PayablesController } from './payables.controller';
import { PayablesService } from './payables.service';
import { RecurringBillsService } from './recurring-bills.service';

@Module({
  controllers: [PayablesController],
  providers: [PayablesService, RecurringBillsService],
})
export class PayablesModule {}
