import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { CashModule } from './cash/cash.module';
import { CatalogsModule } from './catalogs/catalogs.module';
import { HealthController } from './health.controller';
import { ImportsModule } from './imports/imports.module';
import { InventoryModule } from './inventory/inventory.module';
import { PayablesModule } from './payables/payables.module';
import { BackupsModule } from './backups/backups.module';
import { FiscalModule } from './fiscal/fiscal.module';
import { PricingModule } from './pricing/pricing.module';
import { PurchasingModule } from './purchasing/purchasing.module';
import { PrismaModule } from './prisma/prisma.module';
import { SalesModule } from './sales/sales.module';

@Module({
  imports: [
    // General limit per IP per minute (THROTTLE_LIMIT in .env; 120 by default).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 120) }]),
    PrismaModule,
    AuditModule,
    AuthModule,
    PricingModule,
    CatalogsModule,
    InventoryModule,
    ImportsModule,
    PurchasingModule,
    SalesModule,
    CashModule,
    PayablesModule,
    BackupsModule,
    FiscalModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
