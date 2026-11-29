import { describe, expect, it } from 'vitest';
import {
  changePinSchema,
  isEasyPin,
  isRecentActivity,
  USER_ACTIVE_WINDOW_MS,
  lockMinutesFor,
  loginSchema,
  newPinSchema,
  setupSchema,
  userCreateSchema,
  userUpdateSchema,
  usernameSchema,
} from './schemas';

describe('bloqueo progresivo', () => {
  it('el 1.er bloqueo dura 10 minutos, el 2.º 30 y del 3.º en adelante 60', () => {
    expect([0, 1, 2, 3, 10].map(lockMinutesFor)).toEqual([10, 30, 60, 60, 60]);
  });

  it('un valor raro no acorta el bloqueo por debajo del primero', () => {
    expect(lockMinutesFor(-1)).toBe(10);
    expect(lockMinutesFor(Number.NaN)).toBe(10);
  });
});

describe('PIN', () => {
  it('acepta de 4 a 6 números', () => {
    for (const pin of ['4827', '90315', '729405']) expect(newPinSchema.safeParse(pin).success, pin).toBe(true);
  });

  it('rechaza largos incorrectos, letras y espacios', () => {
    for (const pin of ['482', '4827501', '48a7', '48 27', '', '48.2']) expect(newPinSchema.safeParse(pin).success, pin).toBe(false);
  });

  it('rechaza los PIN que cualquiera adivina: repetidos y secuencias', () => {
    for (const pin of ['0000', '1111', '999999', '1234', '2345', '123456', '4321', '9876', '654321', '0123']) {
      expect(isEasyPin(pin), pin).toBe(true);
      expect(newPinSchema.safeParse(pin).success, pin).toBe(false);
    }
    for (const pin of ['1357', '2580', '4827', '1212', '1235']) expect(isEasyPin(pin), pin).toBe(false);
  });

  it('para iniciar sesión no se exige que el PIN sea difícil (un PIN viejo debe seguir sirviendo)', () => {
    expect(loginSchema.safeParse({ username: 'ana', pin: '1234' }).success).toBe(true);
  });
});

describe('usuario', () => {
  it('se normaliza a minúsculas y solo admite letras, números, punto, guion y guion bajo', () => {
    expect(usernameSchema.parse('  Ana.Ruiz ')).toBe('ana.ruiz');
    for (const bad of ['ab', 'ana ruiz', 'ana@x', 'ñandú', 'a'.repeat(21)]) expect(usernameSchema.safeParse(bad).success, bad).toBe(false);
  });
});

describe('formularios', () => {
  it('crear usuario: nombre, usuario, rol y PIN son obligatorios y el rol solo puede ser ADMIN o VENDEDOR', () => {
    const base = { name: 'Ana Ruiz', username: 'ana', role: 'VENDEDOR', pin: '4827' };
    expect(userCreateSchema.safeParse(base).success).toBe(true);
    for (const key of Object.keys(base)) {
      const { [key]: _omitted, ...rest } = base as Record<string, string>;
      expect(userCreateSchema.safeParse(rest).success, key).toBe(false);
    }
    expect(userCreateSchema.safeParse({ ...base, role: 'BODEGA' }).success).toBe(false);
    expect(userCreateSchema.safeParse({ ...base, isAdmin: true }).success).toBe(false);
  });

  it('el primer administrador usa los mismos requisitos', () => {
    expect(setupSchema.safeParse({ name: 'Andrés', username: 'andres', pin: '4827' }).success).toBe(true);
    expect(setupSchema.safeParse({ name: 'Andrés', username: 'andres', pin: '1234' }).success).toBe(false);
  });

  it('editar usuario: al menos un campo, y nunca el PIN ni el usuario por esta vía', () => {
    expect(userUpdateSchema.safeParse({}).success).toBe(false);
    expect(userUpdateSchema.safeParse({ isActive: false }).success).toBe(true);
    expect(userUpdateSchema.safeParse({ pin: '4827' }).success).toBe(false);
    expect(userUpdateSchema.safeParse({ username: 'otro' }).success).toBe(false);
  });

  it('cambiar el propio PIN: pide el actual y el nuevo debe ser difícil', () => {
    expect(changePinSchema.safeParse({ currentPin: '4827', newPin: '9051' }).success).toBe(true);
    expect(changePinSchema.safeParse({ currentPin: '4827', newPin: '1111' }).success).toBe(false);
    expect(changePinSchema.safeParse({ newPin: '9051' }).success).toBe(false);
  });
});

describe('actividad de la persona (renovar la sesión solo con uso real)', () => {
  it('cuenta la actividad de los últimos 5 minutos', () => {
    const now = 1_000_000_000;
    expect(isRecentActivity(now - 60_000, now)).toBe(true);
    expect(isRecentActivity(now - USER_ACTIVE_WINDOW_MS + 1, now)).toBe(true);
    expect(isRecentActivity(now - USER_ACTIVE_WINDOW_MS, now)).toBe(false);
    expect(isRecentActivity(now + 1_000, now)).toBe(false); // reloj raro: no cuenta
  });
});
