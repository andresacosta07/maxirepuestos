import { z } from 'zod';

// ---------- Roles ----------

/** ADMIN can do everything. VENDEDOR can only use the sales module (and manage their own PIN). */
export const ROLES = ['ADMIN', 'VENDEDOR'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = { ADMIN: 'Administrador', VENDEDOR: 'Vendedor' };

// ---------- PIN ----------

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;

/** After this many wrong PINs in a row the user is locked (see lockMinutesFor). */
export const MAX_FAILED_LOGINS = 5;

/**
 * Progressive lock (2026-11-25, owner's decision): the 1st lock lasts 10 minutes, the 2nd 30, the 3rd and later 60.
 * It goes back to the start after a successful sign-in or a new PIN. Guessing a PIN by brute force becomes useless.
 */
export const LOCK_STEPS_MINUTES = [10, 30, 60] as const;
const LONGEST_LOCK_MINUTES = 60;

/** Minutes of the next lock, given how many locks in a row the account already had. */
export function lockMinutesFor(previousLocks: number): number {
  const step = Math.min(Math.max(0, Math.trunc(previousLocks) || 0), LOCK_STEPS_MINUTES.length - 1);
  return LOCK_STEPS_MINUTES[step] ?? LONGEST_LOCK_MINUTES;
}

const DIGITS = '0123456789';

/** "1111", "1234", "4321", "9876"… are the first things anyone tries. */
export function isEasyPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  // Straight runs: 0123…, 1234…, 4321…, 9876…
  return DIGITS.includes(pin) || [...DIGITS].reverse().join('').includes(pin);
}

const digitsOnly = z.string().regex(new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`), `El PIN son de ${PIN_MIN_LENGTH} a ${PIN_MAX_LENGTH} números`);

/** A PIN being chosen: digits only, 4 to 6, and not a trivial one. */
export const newPinSchema = digitsOnly.refine((pin) => !isEasyPin(pin), 'Ese PIN es muy fácil de adivinar (como 1234 o 1111). Elige otro');

/** A PIN being typed to sign in: no "easy PIN" check (old PINs must still work). */
export const pinSchema = digitsOnly;

// ---------- Users ----------

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,20}$/, 'El usuario debe tener de 3 a 20 letras minúsculas, números, punto, guion o guion bajo');

const personName = z.string().trim().min(2, 'Escribe el nombre').max(60, 'Máximo 60 caracteres');

export const loginSchema = z.object({ username: usernameSchema, pin: pinSchema }).strict();
export type LoginInput = z.infer<typeof loginSchema>;

/** The very first administrator, created when the system has no users yet. */
export const setupSchema = z.object({ name: personName, username: usernameSchema, pin: newPinSchema }).strict();
export type SetupInput = z.infer<typeof setupSchema>;

export const userCreateSchema = z.object({ name: personName, username: usernameSchema, role: z.enum(ROLES), pin: newPinSchema }).strict();
export type UserCreateInput = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = z
  .object({ name: personName.optional(), role: z.enum(ROLES).optional(), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Indica al menos un valor para cambiar');
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

/** An administrator sets a new PIN for someone (it also unlocks the account and closes its sessions). */
export const pinResetSchema = z.object({ pin: newPinSchema }).strict();
export type PinResetInput = z.infer<typeof pinResetSchema>;

/** Anyone changes their own PIN. */
export const changePinSchema = z.object({ currentPin: pinSchema, newPin: newPinSchema }).strict();
export type ChangePinInput = z.infer<typeof changePinSchema>;

/** What the API tells the web about the signed-in person (never anything secret). */
export interface SessionUser {
  id: string;
  name: string;
  username: string;
  role: Role;
}

/**
 * La web avisa con este encabezado que la persona usó la app (clic, teclado, rueda o toque) hace poco. Solo esas peticiones
 * renuevan la sesión: las actualizaciones automáticas (caja cada 30 s, avisos de facturas) NO la mantienen viva, así la sesión
 * se cierra tras 12 h SIN usar la app aunque quede una pestaña abierta (decisión del usuario 2026-11-29).
 */
export const USER_ACTIVE_HEADER = 'x-user-active';
/** Cuánto dura «hace poco»: actividad en los últimos 5 minutos. */
export const USER_ACTIVE_WINDOW_MS = 5 * 60_000;

/** Si hubo actividad de la persona dentro de la ventana (función pura, con prueba). */
export const isRecentActivity = (lastActivity: number, now: number): boolean => now - lastActivity >= 0 && now - lastActivity < USER_ACTIVE_WINDOW_MS;
