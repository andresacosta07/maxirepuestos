import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import {
  accountCreateSchema,
  accountUpdateSchema,
  mechanicCreateSchema,
  mechanicUpdateSchema,
  type AccountCreateInput,
  type AccountUpdateInput,
  type MechanicCreateInput,
  type MechanicUpdateInput,
} from '@maxi/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SalesConfigService } from './sales-config.service';

const idPipe = new ZodValidationPipe(z.string().trim().min(1).max(64));

/** Administrator only (no @Roles: denied by default to salespeople). */
@Controller('sales-config')
export class SalesConfigController {
  constructor(private readonly config: SalesConfigService) {}

  @Get('mechanics')
  mechanics() {
    return this.config.listMechanics();
  }

  @Post('mechanics')
  createMechanic(@Body(new ZodValidationPipe(mechanicCreateSchema)) body: MechanicCreateInput, @Req() req: Request) {
    return this.config.createMechanic(body, req.ip);
  }

  @Patch('mechanics/:id')
  updateMechanic(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(mechanicUpdateSchema)) body: MechanicUpdateInput, @Req() req: Request) {
    return this.config.updateMechanic(id, body, req.ip);
  }

  @Get('accounts')
  accounts() {
    return this.config.listAccounts();
  }

  @Post('accounts')
  createAccount(@Body(new ZodValidationPipe(accountCreateSchema)) body: AccountCreateInput, @Req() req: Request) {
    return this.config.createAccount(body, req.ip);
  }

  @Patch('accounts/:id')
  updateAccount(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(accountUpdateSchema)) body: AccountUpdateInput, @Req() req: Request) {
    return this.config.updateAccount(id, body, req.ip);
  }
}
