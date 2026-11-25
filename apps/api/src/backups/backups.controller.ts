import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, Res, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { backupNameSchema, restoreSchema } from '@maxi/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { BackupsService } from './backups.service';
import { IntegrityService } from './integrity.service';

const namePipe = new ZodValidationPipe(backupNameSchema);

/** Backups of the whole database (administrator only: they hold everything, PIN hashes included). */
@Controller('backups')
export class BackupsController {
  constructor(
    private readonly backups: BackupsService,
    private readonly integrity: IntegrityService,
  ) {}

  @Get()
  list() {
    return this.backups.list();
  }

  /** Checks that the data is healthy and adds up (read-only). */
  @Get('integrity')
  check() {
    return this.integrity.run();
  }

  @Post()
  create(@Req() req: Request) {
    return this.backups.create(req.ip);
  }

  @Get(':name/download')
  async download(@Param('name', namePipe) name: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const path = this.backups.pathOf(name);
    await this.backups.logDownload(name, req.ip);
    res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"` });
    return new StreamableFile(createReadStream(path));
  }

  @Delete(':name')
  remove(@Param('name', namePipe) name: string, @Req() req: Request) {
    return this.backups.remove(name, req.ip);
  }

  @Post(':name/restore')
  @HttpCode(202)
  restore(@Param('name', namePipe) name: string, @Body(new ZodValidationPipe(restoreSchema)) _body: unknown, @Req() req: Request) {
    return this.backups.restore(name, req.ip);
  }
}
