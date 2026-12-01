import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import {
  cashCloseSchema,
  cashDayParamSchema,
  cashEntryCreateSchema,
  cashReopenSchema,
  cashSettingsUpdateSchema,
  cashSetupSchema,
  cashTransferSchema,
  cashTransfersQuerySchema,
  cashVoidSchema,
  monthCloseSchema,
  monthParamSchema,
  type CashCloseInput,
  type CashEntryCreateInput,
  type CashSettingsUpdateInput,
  type CashSetupInput,
  type CashTransferInput,
  type CashTransfersQuery,
  type CashVoidInput,
  type MonthCloseInput,
} from '@maxi/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CashService } from './cash.service';
import { MonthService } from './month.service';

const dayPipe = new ZodValidationPipe(cashDayParamSchema);
const monthPipe = new ZodValidationPipe(monthParamSchema);
const idPipe = new ZodValidationPipe(z.string().trim().min(1).max(64));

/** The daily close is for the administrator only (no @Roles: denied by default to salespeople). */
@Controller('cash')
export class CashController {
  constructor(
    private readonly cash: CashService,
    private readonly months: MonthService,
  ) {}

  @Get()
  overview() {
    return this.cash.overview();
  }

  @Get('closes')
  closes() {
    return this.cash.closes();
  }

  /** El registro de traslados entre cuentas de un período (?from=AAAA-MM-DD&to=AAAA-MM-DD). */
  @Get('transfers')
  transfers(@Query(new ZodValidationPipe(cashTransfersQuerySchema)) query: CashTransfersQuery) {
    return this.cash.transfers(query);
  }

  @Post('setup')
  setup(@Body(new ZodValidationPipe(cashSetupSchema)) body: CashSetupInput, @Req() req: Request) {
    return this.cash.setup(body, req.ip);
  }

  @Patch('settings')
  settings(@Body(new ZodValidationPipe(cashSettingsUpdateSchema)) body: CashSettingsUpdateInput, @Req() req: Request) {
    return this.cash.updateSettings(body, req.ip);
  }

  @Get('days/:day')
  day(@Param('day', dayPipe) day: string) {
    return this.cash.dayView(day);
  }

  @HttpCode(200)
  @Post('days/:day/close')
  close(@Param('day', dayPipe) day: string, @Body(new ZodValidationPipe(cashCloseSchema)) body: CashCloseInput, @Req() req: Request) {
    return this.cash.closeDay(day, body, req.ip);
  }

  @HttpCode(200)
  @Post('days/:day/reopen')
  reopen(@Param('day', dayPipe) day: string, @Body(new ZodValidationPipe(cashReopenSchema)) body: CashVoidInput, @Req() req: Request) {
    return this.cash.reopenDay(day, body.reason, req.ip);
  }

  @Post('entries')
  createEntry(@Body(new ZodValidationPipe(cashEntryCreateSchema)) body: CashEntryCreateInput, @Req() req: Request) {
    return this.cash.createEntry(body, req.ip);
  }

  @Post('transfers')
  createTransfer(@Body(new ZodValidationPipe(cashTransferSchema)) body: CashTransferInput, @Req() req: Request) {
    return this.cash.createTransfer(body, req.ip);
  }

  @HttpCode(200)
  @Post('entries/:id/void')
  voidEntry(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(cashVoidSchema)) body: CashVoidInput, @Req() req: Request) {
    return this.cash.voidEntry(id, body.reason, req.ip);
  }

  // ---------- Month close (profit, salesperson, mechanic bonus, owners) ----------

  @Get('months')
  monthCloses() {
    return this.months.list();
  }

  @Get('months/:month')
  month(@Param('month', monthPipe) month: string) {
    return this.months.view(month);
  }

  @HttpCode(200)
  @Post('months/:month/close')
  closeMonth(@Param('month', monthPipe) month: string, @Body(new ZodValidationPipe(monthCloseSchema)) body: MonthCloseInput, @Req() req: Request) {
    return this.months.close(month, body, req.ip);
  }

  @HttpCode(200)
  @Post('months/:month/reopen')
  reopenMonth(@Param('month', monthPipe) month: string, @Body(new ZodValidationPipe(cashReopenSchema)) body: CashVoidInput, @Req() req: Request) {
    return this.months.reopen(month, body.reason, req.ip);
  }
}
