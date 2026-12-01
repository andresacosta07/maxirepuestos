import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  priceCheckSchema,
  saleCreateSchema,
  saleListQuerySchema,
  salePaymentCreateSchema,
  saleVoidSchema,
  type PriceCheckInput,
  type SaleCreateInput,
  type SaleListQuery,
  type SalePaymentCreateInput,
  type SalesCollectedQuery,
  type SaleVoidInput,
  salesCollectedQuerySchema,
} from '@maxi/shared';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../auth/decorators';
import { idPipe } from '../common/id-pipe';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { SalesService } from './sales.service';

/**
 * La verificación de precio muestra la utilidad (con ella se puede deducir el costo): tiene su propio límite por dirección,
 * holgado para vender (se pide de nuevo con cada precio escrito y con cada línea al revisar la venta) pero lento para recorrer el catálogo.
 */
export const PRICE_CHECKS_PER_MINUTE = 60;

/** Consulta del comprobante: solo ?download=1 (descargar en vez de mostrar); cualquier otro parámetro se rechaza (B-9). */
const receiptQuerySchema = z.object({ download: z.enum(['1']).optional() }).strict();

/** Las ventas son del vendedor y del administrador. Las respuestas nunca incluyen el costo de un repuesto. */
@Roles('ADMIN', 'VENDEDOR')
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Get('options')
  options() {
    return this.sales.options();
  }

  @Get()
  list(@Query(new ZodValidationPipe(saleListQuerySchema)) query: SaleListQuery) {
    return this.sales.list(query);
  }

  /** Lo cobrado por cuenta en un período (antes de `:id` para que «collected» no se tome como una venta). */
  @Get('collected')
  collected(@Query(new ZodValidationPipe(salesCollectedQuerySchema)) query: SalesCollectedQuery) {
    return this.sales.collected(query);
  }

  /** Si la caja de hoy está cerrada (para avisar antes de vender). Antes de `:id`. */
  @Get('register')
  register() {
    return this.sales.register();
  }

  @Throttle({ default: { limit: PRICE_CHECKS_PER_MINUTE, ttl: 60_000 } })
  @HttpCode(200)
  @Post('price-check')
  priceCheck(@Body(new ZodValidationPipe(priceCheckSchema)) body: PriceCheckInput) {
    return this.sales.priceCheck(body);
  }

  @Post()
  create(@Body(new ZodValidationPipe(saleCreateSchema)) body: SaleCreateInput, @Req() req: Request) {
    return this.sales.create(body, req.ip);
  }

  @Get(':id')
  detail(@Param('id', idPipe) id: string) {
    return this.sales.read(id);
  }

  /** Utilidad real de la venta (con el costo guardado en sus líneas): solo el administrador. */
  @Roles('ADMIN')
  @Get(':id/profit')
  profit(@Param('id', idPipe) id: string) {
    return this.sales.profit(id);
  }

  /** El PDF del comprobante, generado al pedirlo (no se guarda). ?download=1 lo descarga en vez de mostrarlo. */
  @Get(':id/receipt.pdf')
  async receipt(
    @Param('id', idPipe) id: string,
    @Query(new ZodValidationPipe(receiptQuerySchema)) query: z.infer<typeof receiptQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { file, filename } = await this.sales.receiptPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${query.download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(file);
  }

  @Post(':id/payments')
  addPayment(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(salePaymentCreateSchema)) body: SalePaymentCreateInput, @Req() req: Request) {
    return this.sales.addPayment(id, body, req.ip);
  }

  /** Solo un administrador corrige (anula) una venta. */
  @Roles('ADMIN')
  @HttpCode(200)
  @Post(':id/void')
  voidSale(@Param('id', idPipe) id: string, @Body(new ZodValidationPipe(saleVoidSchema)) body: SaleVoidInput, @Req() req: Request) {
    return this.sales.voidSale(id, body, req.ip);
  }
}
