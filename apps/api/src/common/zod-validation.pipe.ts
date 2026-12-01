import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Valida un dato con Zod. El error lista solo campo y mensaje (nada interno). Lo usan el pipe de las rutas y los servicios que
 * validan un cuerpo por su cuenta (B-19 de AUDITORIA.md: un solo formato de error).
 */
export function parseWith<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      message: 'Datos inválidos',
      errors: result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
    });
  }
  return result.data;
}

/** Valida una parte de la petición (cuerpo, query, params) con un esquema de Zod. */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    return parseWith(this.schema, value);
  }
}
