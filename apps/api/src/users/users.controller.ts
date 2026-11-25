import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { pinResetSchema, userCreateSchema, userUpdateSchema, type PinResetInput, type UserCreateInput, type UserUpdateInput } from '@maxi/shared';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { UsersService } from './users.service';

const idPipe = new ZodValidationPipe(z.string().trim().min(1).max(64));

/** Managing people is for administrators only (the default for every route). */
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body(new ZodValidationPipe(userCreateSchema)) body: UserCreateInput, @Req() req: Request) {
    return this.users.create(body, req.ip);
  }

  @Patch(':id')
  update(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(userUpdateSchema)) body: UserUpdateInput, @Req() req: Request) {
    return this.users.update(id, body, req.ip);
  }

  @HttpCode(200)
  @Post(':id/reset-pin')
  resetPin(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(pinResetSchema)) body: PinResetInput, @Req() req: Request) {
    return this.users.resetPin(id, body, req.ip);
  }
}
