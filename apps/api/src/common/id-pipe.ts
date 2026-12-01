import { z } from 'zod';
import { ZodValidationPipe } from './zod-validation.pipe';

/** El `:id` de una ruta (B-19 de AUDITORIA.md: uno solo para todos los controladores): texto de 1 a 64 caracteres. */
export const idPipe = new ZodValidationPipe(z.string().trim().min(1).max(64));
