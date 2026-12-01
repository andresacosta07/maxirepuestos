import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { catalogParamsSchema, type CatalogKind } from '@maxi/shared';
import type { Request } from 'express';
import { idPipe } from '../common/id-pipe';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CatalogsService } from './catalogs.service';

const kindPipe = new ZodValidationPipe(catalogParamsSchema.shape.kind);

/** Categories, brands, suppliers and locations. Bodies are validated by kind inside the service. */
@Controller('catalogs')
export class CatalogsController {
  constructor(private readonly catalogs: CatalogsService) {}

  @Get(':kind')
  list(@Param('kind', kindPipe) kind: CatalogKind) {
    return this.catalogs.list(kind);
  }

  @Post(':kind')
  create(@Param('kind', kindPipe) kind: CatalogKind, @Body() body: unknown, @Req() req: Request) {
    return this.catalogs.create(kind, body, req.ip);
  }

  @Patch(':kind/:id')
  update(@Param('kind', kindPipe) kind: CatalogKind, @Param('id', idPipe) id: string, @Body() body: unknown, @Req() req: Request) {
    return this.catalogs.update(kind, id, body, req.ip);
  }
}
