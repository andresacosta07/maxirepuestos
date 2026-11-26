import { type ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { currentUser } from '../auth/request-context';

const MAX_MESSAGE = 300;
const firstLine = (text: string): string => (text.split('\n').find((line) => line.trim() !== '') ?? '').trim().slice(0, MAX_MESSAGE);

/**
 * Una línea que dice QUÉ falló, segura para guardar en los registros: nunca el cuerpo de la petición y, de los errores de base
 * de datos, solo su código (los mensajes de Prisma pueden citar la consulta con datos de clientes, como teléfonos o placas).
 */
export function describeError(error: unknown): { line: string; stack?: string } {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const model = typeof error.meta?.modelName === 'string' ? ` en ${error.meta.modelName}` : '';
    return { line: `Error de base de datos ${error.code}${model}` };
  }
  if (error instanceof Prisma.PrismaClientValidationError) return { line: 'Consulta inválida a la base de datos (PrismaClientValidationError)' };
  if (error instanceof Prisma.PrismaClientInitializationError) return { line: `No se pudo abrir la base de datos: ${firstLine(error.message)}` };
  if (error instanceof Prisma.PrismaClientUnknownRequestError || error instanceof Prisma.PrismaClientRustPanicError) {
    return { line: `Error de base de datos (${error.name})` };
  }
  if (error instanceof Error) return { line: `${error.name}: ${firstLine(error.message)}`, stack: error.stack };
  return { line: `Error: ${firstLine(String(error))}` };
}

/**
 * Códigos de Prisma que significan «la base estaba ocupada, no se guardó nada, inténtalo de nuevo»: P1008 la operación tardó
 * demasiado, P2024 no hubo conexión libre a tiempo, P2028 la transacción no pudo empezar o venció, P2034 choque de escrituras.
 * SQLite admite un solo escritor a la vez: una operación larga (recalcular todos los precios, una importación grande) puede
 * hacer esperar a una venta más allá del límite.
 */
const BUSY_CODES = new Set(['P1008', 'P2024', 'P2028', 'P2034']);
const BUSY_TEXT = /database is locked|SQLITE_BUSY|Socket timeout/i;

export const DATABASE_BUSY_MESSAGE = 'La base de datos está ocupada en este momento. No se guardó nada: espera unos segundos e inténtalo de nuevo.';

export function isDatabaseBusy(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return BUSY_CODES.has(error.code);
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return BUSY_TEXT.test(error.message);
  return false;
}

/**
 * Errores inesperados (no las HttpException que los servicios lanzan a propósito): se registran una vez con la ruta y la
 * persona, y se responde el mismo 500 genérico de Nest (sin pila, sin SQL, sin rutas). Todo lo demás sigue igual que en Nest.
 * Con la base ocupada (B-14 de AUDITORIA.md) responde 503 con un mensaje que la persona puede seguir.
 */
@Catch()
export class UnexpectedErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('Error');

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (exception instanceof HttpException || host.getType() !== 'http') {
      super.catch(exception, host);
      return;
    }
    const request = host.switchToHttp().getRequest<Request>();
    const response = host.switchToHttp().getResponse<Response>();
    const { line, stack } = describeError(exception);
    const who = currentUser()?.username ?? 'sin sesión';
    const where = `${request.method} ${request.originalUrl.split('?')[0]} · usuario ${who}`;
    if (isDatabaseBusy(exception)) {
      this.logger.warn(`${where} · base de datos ocupada (${line})`);
      if (!response.headersSent) response.status(503).json({ statusCode: 503, message: DATABASE_BUSY_MESSAGE });
      return;
    }
    this.logger.error(`${where} · ${line}`, stack);
    if (!response.headersSent) response.status(500).json({ statusCode: 500, message: 'Internal server error' });
  }
}
