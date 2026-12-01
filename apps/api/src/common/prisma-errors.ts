import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Turns database errors into clear Spanish messages.
 * With SQLite, a trigger abort (negative stock, append-only tables) shows up as P2003:
 * services validate first, so reaching this means a business rule was violated.
 */
export function toHttpError(error: unknown, duplicateMessage = 'Ya existe un registro con esos datos'): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return new ConflictException(duplicateMessage);
    if (error.code === 'P2003') {
      return new UnprocessableEntityException('La operación viola una regla del inventario o hace referencia a datos que no existen');
    }
  }
  return error;
}

/** Runs a DB operation and maps known database errors to HTTP errors. */
export async function guarded<T>(operation: () => Promise<T>, duplicateMessage?: string): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw toHttpError(error, duplicateMessage);
  }
}
