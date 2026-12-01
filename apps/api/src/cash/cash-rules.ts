import { UnprocessableEntityException } from '@nestjs/common';
import { addDays, bogotaDay, registerClosedMessage, type RegisterAction } from '@maxi/shared';
import { readSettings, type Db } from './cash-ledger';

/**
 * Las reglas de los DÍAS de la caja que usan el cierre del día, el cierre de mes y las cuentas por pagar: qué día es hoy (Bogotá),
 * si un día se puede cerrar, si recibe movimientos y si su mes está cerrado. B-22 de AUDITORIA.md: antes vivían en cash.service.ts
 * y otros servicios importaban el servicio completo para usarlas.
 */

type Settings = Awaited<ReturnType<typeof readSettings>>;

export const today = (): string => bogotaDay(new Date());

/** Por qué un día no se puede cerrar (null = sí se puede). */
export async function closeBlock(db: Db, settings: Settings, day: string): Promise<string | null> {
  if (!settings.openingDate) return 'Primero escribe los saldos iniciales';
  if (day < settings.openingDate) return 'Ese día es anterior al inicio de los libros';
  if (day > today()) return 'Un día solo se cierra cuando ya llegó';
  const row = await db.cashDay.findUnique({ where: { day }, select: { status: true } });
  if (row?.status === 'CLOSED') return 'Ese día ya está cerrado';
  if (day > settings.openingDate) {
    const previous = await db.cashDay.findUnique({ where: { day: addDays(day, -1) }, select: { status: true } });
    if (previous?.status !== 'CLOSED') return `Cierra primero el día ${addDays(day, -1)}`;
  }
  return null;
}

/**
 * Un día de un mes CERRADO no se puede reabrir: sus cifras son parte de la utilidad y los pagos guardados del mes. Primero se
 * reabre el mes (y después el día). Devuelve el motivo, o null.
 */
export async function closedMonthOf(db: Db, day: string): Promise<string | null> {
  const month = await db.monthClose.findUnique({ where: { month: day.slice(0, 7) }, select: { status: true } });
  return month?.status === 'CLOSED' ? `El ${day} es de un mes ya cerrado (${day.slice(0, 7)}): reabre primero el cierre de ese mes` : null;
}

/**
 * Un día recibe movimientos mientras esté dentro de los libros, no sea futuro y no esté cerrado.
 * `latest`: el último día que se puede usar (hoy; el cierre de mes puede usar mañana cuando se cierra el último día del mes).
 * Devuelve el inicio de los libros (ya validado).
 */
export async function assertEditableDay(db: Db, settings: Settings, day: string, latest: string = today()): Promise<string> {
  if (!settings.openingDate) throw new UnprocessableEntityException('Primero escribe los saldos iniciales');
  if (day < settings.openingDate) throw new UnprocessableEntityException('Ese día es anterior al inicio de los libros');
  if (day > latest) throw new UnprocessableEntityException('No se pueden registrar movimientos de un día que aún no llega');
  const row = await db.cashDay.findUnique({ where: { day }, select: { status: true } });
  if (row?.status === 'CLOSED') throw new UnprocessableEntityException('Ese día está cerrado. Reábrelo para corregirlo');
  return settings.openingDate;
}

/**
 * Ventas, abonos y anulaciones solo con la caja de HOY abierta (2026-12-01, decisión del usuario; ver shared/cash/register.ts):
 * lo que se hiciera con el día ya cerrado quedaría por fuera del cierre. Debe correr dentro de la transacción que guarda.
 */
export async function assertRegisterOpen(db: Db, action: RegisterAction): Promise<void> {
  if (await isRegisterClosed(db)) throw new UnprocessableEntityException(registerClosedMessage(action));
}

/** Si la caja de hoy (día de Bogotá) ya está cerrada. */
export async function isRegisterClosed(db: Db, day: string = today()): Promise<boolean> {
  const row = await db.cashDay.findUnique({ where: { day }, select: { status: true } });
  return row?.status === 'CLOSED';
}
