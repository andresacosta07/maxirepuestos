/**
 * CAJA CERRADA = NO SE MUEVE PLATA DE ESE DÍA (2026-12-01, decisión del usuario). Si la caja de hoy ya se cerró, no se pueden
 * registrar ventas, abonos ni anulaciones: quedarían por fuera del cierre (la foto del día no las tendría, la mitad del mecánico
 * de una mano de obra no se registraría y la devolución de una anulación tampoco). Un administrador reabre el día en «Cierre de
 * caja», hace lo que falta y lo vuelve a cerrar. Gastos, traslados y pagos de facturas ya pedían un día abierto (assertEditableDay).
 */

export const REGISTER_ACTIONS = ['SALE', 'PAYMENT', 'VOID', 'FREIGHT'] as const;
export type RegisterAction = (typeof REGISTER_ACTIONS)[number];

const WHAT: Record<RegisterAction, string> = {
  SALE: 'registrar ventas',
  PAYMENT: 'recibir abonos',
  VOID: 'anular ventas',
  // El flete es un gasto del día (2026-12-11): con la caja cerrada quedaría por fuera de su cierre.
  FREIGHT: 'registrar un flete',
};

/** El mensaje cuando se intenta mover plata con la caja de hoy cerrada. */
export function registerClosedMessage(action: RegisterAction): string {
  return `La caja de hoy ya se cerró: no se pueden ${WHAT[action]}. Un administrador debe reabrir el día en «Cierre de caja» y cerrarlo de nuevo después.`;
}

/** `GET /sales/register`: si la caja de hoy (día de Bogotá) está cerrada, para avisar en Ventas antes de intentarlo. */
export interface RegisterStatus {
  day: string;
  closed: boolean;
}
