import { type ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { currentUser } from '../auth/request-context';

const MAX_MESSAGE = 300;
const firstLine = (text: string): string => (text.split('\n').find((line) => line.trim() !== '') ?? '').trim().slice(0, MAX_MESSAGE);

/**
 * One line that says WHAT failed, safe to keep in the log files: never the request body, and for database errors only their
 * code (Prisma messages can quote the query with customer data such as phones or plates).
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
 * Prisma codes that mean "the database was busy, nothing was saved, try again": P1008 operation timed out, P2024 no free
 * connection in time, P2028 the transaction could not start or expired, P2034 write conflict. SQLite allows one writer at a
 * time, so a long operation (recalculating every price, a big import) can make a sale wait past the limit.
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
 * Unexpected errors (not the HttpExceptions the services throw on purpose): logged once with the route and the person,
 * and answered with the same generic 500 as Nest's default (no stack, no SQL, no paths). Everything else is Nest's default.
 * A busy database (B-14 of AUDITORIA.md) answers 503 with a message the person can act on.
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
