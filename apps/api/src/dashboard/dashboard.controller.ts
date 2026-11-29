import { Controller, Get, Query } from '@nestjs/common';
import { dashboardQuerySchema, type Dashboard, type DashboardQuery } from '@maxi/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { DashboardService } from './dashboard.service';

/** Tablero: SOLO ADMIN (sin @Roles, el AuthGuard global lo exige), porque muestra costos y utilidad. */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  build(@Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery): Promise<Dashboard> {
    return this.dashboard.build(query);
  }
}
